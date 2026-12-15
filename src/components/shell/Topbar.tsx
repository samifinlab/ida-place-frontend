'use client';

import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, ChevronDown, Globe, LogOut, Moon, PanelLeft, Settings } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from '@/components/theme-provider';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { Locale, TranslationKey } from '@/i18n/translations';
import { apiGet } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { isCompanyActor } from '@/lib/recours-actions';
import { clearAllDrafts } from '@/lib/form-drafts';
import { chosenDevCompany, chosenDevRoleOnly, clearDevRole, DEV_AGENCIES, DEV_COMPANIES, DEV_COMPANY_SCOPED_ROLES, DEV_ROLES, setDevRole } from '@/lib/auth/dev-role';
import type { MeResponse, NotificationList } from '@/lib/types';
import { IdaAssuranceLogo } from './Brand';
import { homePath } from './nav-items';
import { NOTIFICATIONS_QUERY_KEY, NotificationRow, useNotificationActions } from './notifications-shared';
import { rectificationHref } from '@/lib/rectification';

/** Libellé d'un rôle (`params.role.<ROLE>`), repli sur le code brut. */
export function roleLabel(t: (k: TranslationKey) => string, role: string): string {
  const key = `params.role.${role}` as TranslationKey;
  const label = t(key);
  return label === key ? role : label;
}

/** Initiales d'un nom (« Souad Benyahia » → « SB »). */
export function initials(name: string | undefined): string {
  if (!name) return '··';
  const words = name.replace(/\(.*?\)/g, '').trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || '··';
}

/** Sélecteur de langue partagé (en-tête de l'application et page d'accueil publique). */
export const LOCALES: { value: Locale; label: string }[] = [
  { value: 'fr', label: 'FR' },
  { value: 'ar', label: 'ع' },
  { value: 'en', label: 'EN' },
];

/**
 * En-tête (A.3 ; bandeau gris-vert clair en thème clair depuis le 2026-11-09,
 * noir en thème sombre — voir `--shell-*` dans globals.css) : menu, logo IDA Assurance, badge « Démo »
 * (mode développement uniquement), rôle, alertes et avatar (menu déroulant
 * identité/langue/thème/paramétrage/déconnexion — voir `UserMenu`).
 *
 * Données réelles uniquement : le rôle et l'identité viennent de `GET /me`
 * (SEC-01) ; la pastille de la cloche est le nombre de notifications non lues
 * de l'utilisateur (`GET /notifications`, ciblées côté serveur).
 */
export function Topbar({ onToggleNav }: { onToggleNav: () => void }) {
  const { locale, setLocale, t } = useI18n();
  const { theme, toggle } = useTheme();
  const { me, mode, hasPrivilege } = useAuth();
  const queryClient = useQueryClient();
  // Retour client 2026-11-16 : notifications persistées et ciblées, pour TOUS les comptes (agence, compagnie,
  // Commission, Admin UAR) — rafraîchies en temps réel (`notification.created`, abonnement de la coque).
  const notificationsQuery = useQuery({
    queryKey: NOTIFICATIONS_QUERY_KEY,
    queryFn: () => apiGet<NotificationList>('/notifications', { limit: 30 }),
    enabled: !!me,
    refetchInterval: 60_000,
  });

  const devMode = mode === 'dev';
  const [devRole, setDevRoleState] = useState<string>('OPERATEUR_PLACE');
  const [devCompany, setDevCompanyState] = useState<string>('CAAT');
  useEffect(() => {
    if (devMode) {
      setDevRoleState(chosenDevRoleOnly() ?? me?.role ?? 'OPERATEUR_PLACE');
      setDevCompanyState(chosenDevCompany());
    }
  }, [devMode, me?.role]);

  const companyScoped = DEV_COMPANY_SCOPED_ROLES.includes(devRole);

  const onRoleChange = (role: string) => {
    setDevRoleState(role);
    const token = DEV_COMPANY_SCOPED_ROLES.includes(role) ? `${role}:${devCompany}` : role;
    setDevRole(token);
    // Nouvelle identité de démonstration : toutes les données sont rechargées sous ce rôle.
    void queryClient.resetQueries();
  };

  // Compagnie jouée par un rôle de compagnie (CORRESPONDANT_IDA, TRESORIER) : les deux parties
  // d'un recours étant chacune réservées à l'une des deux compagnies, c'est le seul moyen pour
  // un humain de tester au clic « opposer » (débiteur) PUIS « contester » (créancier).
  const onCompanyChange = (company: string) => {
    setDevCompanyState(company);
    setDevRole(`${devRole}:${company}`);
    void queryClient.resetQueries();
  };

  return (
    <header className="topbar">
      <div className="topbar-left">
        {/* Mobile seulement : ouvre le tiroir de navigation (sur grand écran, « Réduire le menu » en pied de barre latérale). */}
        <button type="button" className="tb-icon-btn tb-nav-toggle" onClick={onToggleNav} aria-label={t('shell.toggleNav')}>
          <PanelLeft size={19} strokeWidth={1.8} />
        </button>
        <Link href={homePath(isCompanyActor(me), hasPrivilege, me?.role)} className="ida-brand" aria-label={t('app.brand')}>
          <IdaAssuranceLogo height={32} />
        </Link>
        {devMode ? <span className="demo-badge">{t('shell.demo')}</span> : null}
      </div>

      <div className="topbar-right">
        {devMode ? (
          <>
            <select className="tb-pill tb-role" aria-label={t('shell.role')} value={devRole} onChange={(e) => onRoleChange(e.target.value)}>
              {DEV_ROLES.map((r) => (
                <option key={r} value={r}>
                  {roleLabel(t, r)}
                </option>
              ))}
            </select>
            {companyScoped ? (
              <select className="tb-pill tb-role" aria-label={t('shell.devCompany')} title={t('shell.devCompany')} value={devCompany} onChange={(e) => onCompanyChange(e.target.value)}>
                {DEV_COMPANIES.map((c) => (
                  <option key={c} value={c}>
                    {/* Retour client 24/11 : le rôle AGENCE joue l'agence de démonstration de la compagnie. */}
                    {devRole === 'AGENCE' && DEV_AGENCIES[c] ? `${c} · ${DEV_AGENCIES[c]}` : c}
                  </option>
                ))}
              </select>
            ) : null}
          </>
        ) : null}
        {me ? <NotificationsMenu data={notificationsQuery.data} loading={notificationsQuery.isLoading} failed={!!notificationsQuery.error && !notificationsQuery.data} /> : null}
        <span className="tb-sep" aria-hidden="true" />
        <UserMenu locale={locale} setLocale={setLocale} theme={theme} toggle={toggle} />
      </div>
    </header>
  );
}

/** « Agence · CAAT-001 » : rôle, puis agence (à défaut compagnie) de rattachement ; le rôle seul pour la place. */
export function scopeLabel(t: (k: TranslationKey) => string, me: MeResponse): string {
  const scope = me.agency ?? me.company;
  return scope ? `${roleLabel(t, me.role)} · ${scope}` : roleLabel(t, me.role);
}

export { NOTIFICATIONS_QUERY_KEY };

/**
 * Notifications affichées dans le menu de la cloche (retour client 15/12 : les 10 dernières, la liste défile) ; la
 * page « Notifications » les montre toutes.
 */
const MENU_NOTIFICATIONS = 10;

/**
 * Fiche visée par une alerte : `recours-<id>` → fiche recours, `commission-<id>` → dossier de commission,
 * `rectification-<id>` → demande de rectification (retours client 30/11).
 */
export function alertHref(alertId: string): string {
  if (alertId.startsWith('recours-')) return `/exchanges/${alertId.slice('recours-'.length)}`;
  if (alertId.startsWith('commission-')) return `/commission/${alertId.slice('commission-'.length)}`;
  if (alertId.startsWith('rectification-')) return rectificationHref(alertId.slice('rectification-'.length));
  return '/pilotage';
}

/**
 * Cloche des notifications (retour client 2026-11-16) — pour tous les comptes. Pastille = nombre de
 * notifications NON LUES. Refonte UX 14/12 : en-tête « Notifications » / « Tout marquer comme lu », les
 * cinq plus récentes (point orange si non lue, titre, description, date relative), puis « Voir toutes
 * les notifications » (page `/notifications`). Un clic mène à l'élément concerné et la marque lue.
 * Fermeture au clic extérieur ou sur `Échap` (même disposition que `UserMenu`).
 */
function NotificationsMenu({ data, loading, failed }: { data?: NotificationList; loading: boolean; failed: boolean }) {
  const { t } = useI18n();
  const actions = useNotificationActions(NOTIFICATIONS_QUERY_KEY);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const items = data?.items ?? [];
  const unread = data?.unreadCount ?? 0;

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="tb-user" ref={boxRef}>
      <button
        type="button"
        className="tb-icon-btn tb-bell"
        aria-label={`${t('shell.notifications.title')} (${unread} ${t('shell.notifications.unread')})`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Bell size={19} strokeWidth={1.8} />
        {unread > 0 ? <span className="tb-bell-count">{unread > 99 ? '99+' : unread}</span> : null}
      </button>
      {open ? (
        <div className="tb-user-pop tb-notif-pop" role="dialog" aria-label={t('shell.notifications.title')}>
          <div className="tb-notif-head">
            <strong>{t('shell.notifications.title')}</strong>
            {unread > 0 ? (
              <button type="button" className="tb-notif-readall" disabled={actions.readingAll} onClick={() => actions.readAll(items)}>
                {t('shell.notifications.markAllRead')}
              </button>
            ) : null}
          </div>
          {loading || failed || items.length === 0 ? (
            <p className="tb-notif-status">{loading ? t('common.loading') : failed ? t('common.error') : t('shell.notifications.empty')}</p>
          ) : (
            <ul className="tb-notif-list">
              {items.slice(0, MENU_NOTIFICATIONS).map((n) => (
                <li key={n.id}>
                  <NotificationRow
                    n={n}
                    onOpen={(row) => {
                      setOpen(false);
                      actions.open(row);
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
          <Link href="/notifications" className="tb-notif-all" onClick={() => setOpen(false)}>
            {t('shell.notifications.viewAll')}
          </Link>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Menu déroulant de l'avatar : identité (lecture seule), langue, thème,
 * paramétrage (réservé au privilège `admin`) et déconnexion. Fermeture au
 * clic extérieur ou sur `Échap` (même disposition que l'ancienne recherche
 * d'écran, retirée de la barre).
 */
function UserMenu({ locale, setLocale, theme, toggle }: { locale: Locale; setLocale: (l: Locale) => void; theme: 'light' | 'dark'; toggle: () => void }) {
  const { t } = useI18n();
  const { me, mode, logout } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const onLogout = () => {
    setOpen(false);
    // Retour client 2026-11-13 : en mode « bff », la déconnexion tombait dans la branche de développement (aucune
    // session fermée). Seul le mode dev simule ; tout autre mode ferme réellement la session (BFF puis Keycloak).
    if (mode !== 'dev') {
      logout();
      return;
    }
    // Mode développement : aucune session à fermer — on revient à l'identité configurée.
    clearDevRole();
    clearAllDrafts();
    void queryClient.resetQueries();
    toast(t('shell.devLogout'), 'ok');
  };

  return (
    <div className="tb-user" ref={boxRef}>
      {/* Refonte UX 14/12 : avatar, nom et rôle, chevron ; menu en trois blocs (identité, préférences, actions). */}
      <button type="button" className="tb-account" aria-label={me?.user.name ?? t('shell.role')} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="tb-avatar" aria-hidden="true">
          {initials(me?.user.name)}
        </span>
        {me ? (
          <span className="tb-account-text">
            <strong>{me.user.name}</strong>
            <small>{roleLabel(t, me.role)}</small>
          </span>
        ) : null}
        <ChevronDown className={`tb-account-chevron${open ? ' open' : ''}`} size={16} strokeWidth={2} aria-hidden="true" />
      </button>
      {open ? (
        <div className="tb-user-pop tb-account-pop" role="menu" aria-label={me?.user.name}>
          {me ? (
            <div className="tb-account-head">
              <span className="tb-avatar tb-avatar-lg" aria-hidden="true">
                {initials(me.user.name)}
              </span>
              <span className="tb-account-id">
                <strong>{me.user.name}</strong>
                {me.user.email ? <small>{me.user.email}</small> : null}
                <span className="tb-scope-chip">{scopeLabel(t, me)}</span>
              </span>
            </div>
          ) : null}
          <div className="tb-account-section">
            <div className="tb-account-row">
              <Globe size={17} strokeWidth={1.8} aria-hidden="true" />
              <span>{t('shell.language')}</span>
              <div className="tb-lang" role="group" aria-label={t('shell.language')}>
                {LOCALES.map((l) => (
                  <button key={l.value} type="button" aria-pressed={locale === l.value} className={locale === l.value ? 'on' : undefined} onClick={() => setLocale(l.value)}>
                    {l.label}
                  </button>
                ))}
              </div>
            </div>
            <button type="button" role="menuitemcheckbox" aria-checked={theme === 'dark'} className="tb-account-row tb-account-toggle" onClick={toggle}>
              <Moon size={17} strokeWidth={1.8} aria-hidden="true" />
              <span>{t('theme.darkMode')}</span>
              <span className={`tb-switch${theme === 'dark' ? ' on' : ''}`} aria-hidden="true" />
            </button>
          </div>
          <div className="tb-account-section">
            {/* Refonte UX 15/12 : « Paramètres » pour tout compte — page de son propre compte (`/compte`). */}
            <Link href="/compte" role="menuitem" className="tb-user-item" onClick={() => setOpen(false)}>
              <Settings size={17} strokeWidth={1.8} aria-hidden="true" />
              {t('account.menu')}
            </Link>
            <button type="button" role="menuitem" className="tb-user-item tb-user-logout" onClick={onLogout}>
              <LogOut size={17} strokeWidth={1.8} aria-hidden="true" />
              {t('shell.logout')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
