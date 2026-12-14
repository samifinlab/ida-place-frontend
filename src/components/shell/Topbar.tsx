'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Info, LogOut, Menu, Moon, Settings, Sun } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from '@/components/theme-provider'; 
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { Locale, TranslationKey } from '@/i18n/translations';
import { apiGet, apiPath, apiPost } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { isCompanyActor } from '@/lib/recours-actions';
import { clearAllDrafts } from '@/lib/form-drafts';
import { chosenDevCompany, chosenDevRoleOnly, clearDevRole, DEV_AGENCIES, DEV_COMPANIES, DEV_COMPANY_SCOPED_ROLES, DEV_ROLES, setDevRole } from '@/lib/auth/dev-role';
import type { NotificationList } from '@/lib/types';
import { IdaAssuranceLogo } from './Brand';
import { homePath } from './nav-items';
import { formatDateTime } from '@/lib/date-format';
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
        <button type="button" className="tb-circle" onClick={onToggleNav} aria-label={t('shell.toggleNav')}>
          <Menu size={17} strokeWidth={2} />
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
        ) : me ? (
          <span className="tb-pill tb-role">{roleLabel(t, me.role)}</span>
        ) : null}
        {me ? <NotificationsMenu data={notificationsQuery.data} loading={notificationsQuery.isLoading} failed={!!notificationsQuery.error && !notificationsQuery.data} placeUser={!me.company} /> : null}
        <UserMenu locale={locale} setLocale={setLocale} theme={theme} toggle={toggle} />
      </div>
    </header>
  );
}

export const NOTIFICATIONS_QUERY_KEY = ['notifications'] as const;

function formatNotifDate(iso: string, _locale?: string): string {
  return formatDateTime(iso);
}

/**
 * Fiche visée par une alerte : `recours-<id>` → fiche recours, `commission-<id>` → dossier de commission,
 * `rectification-<id>` → demande de rectification (retours client 30/11).
 */
export function alertHref(alertId: string): string {
  if (alertId.startsWith('recours-')) return `/exchanges/${alertId.slice('recours-'.length)}`;
  if (alertId.startsWith('commission-')) return `/commission/${alertId.slice('commission-'.length)}`;
  if (alertId.startsWith('rectification-')) return rectificationHref(alertId.slice('rectification-'.length));
  return '/cockpit';
}

/**
 * Cloche des notifications (retour client 2026-11-16) — pour tous les comptes. Pastille = nombre de
 * notifications NON LUES ; une notification non lue a un fond distinct ; un clic mène à l'élément
 * concerné (dossier, recours, bordereau…) et la marque lue (son fond redevient normal) ;
 * « Tout marquer comme lu » d'un clic. Chaque ligne : titre court, description, date et heure.
 * Fermeture au clic extérieur ou sur `Échap` (même disposition que `UserMenu`).
 */
function NotificationsMenu({ data, loading, failed, placeUser }: { data?: NotificationList; loading: boolean; failed: boolean; placeUser: boolean }) {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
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

  // Lecture optimiste : le fond redevient normal tout de suite, la liste est relue ensuite. Une
  // relecture déjà en vol (sondage, signal temps réel) est annulée : elle ramènerait l'état « non lue ».
  const markLocally = (ids: string[] | 'all') => {
    void queryClient.cancelQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
    queryClient.setQueryData<NotificationList>(NOTIFICATIONS_QUERY_KEY, (prev) => {
      if (!prev) return prev;
      const touched = prev.items.filter((n) => !n.read && (ids === 'all' || ids.includes(n.id))).length;
      return {
        items: prev.items.map((n) => (ids === 'all' || ids.includes(n.id) ? { ...n, read: true } : n)),
        unreadCount: ids === 'all' ? 0 : Math.max(0, prev.unreadCount - touched),
      };
    });
  };
  const refresh = () => void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
  const readOne = useMutation({ mutationFn: (id: string) => apiPost<void>(apiPath`/notifications/${id}/read`), onSettled: refresh });
  // « Tout marquer comme lu » s'arrête à la plus récente notification affichée : une notification
  // arrivée entre l'affichage et le clic reste non lue.
  const readAll = useMutation({
    mutationFn: (upTo?: string) => apiPost<void>(upTo ? apiPath`/notifications/read-all?upTo=${upTo}` : '/notifications/read-all'),
    onSettled: refresh,
  });

  return (
    <div className="tb-user" ref={boxRef}>
      <button
        type="button"
        className="tb-circle tb-bell"
        aria-label={`${t('shell.notifications.title')} (${unread} ${t('shell.notifications.unread')})`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Bell size={16} strokeWidth={2} />
        {unread > 0 ? <span className="tb-bell-count">{unread > 99 ? '99+' : unread}</span> : null}
      </button>
      {open ? (
        <div className="tb-user-pop tb-notif-pop" role="dialog" aria-label={t('shell.notifications.title')}>
          <div className="tb-user-head tb-notif-head">
            <div>
              <strong>{t('shell.notifications.title')}</strong>
              <small>
                {loading ? t('common.loading') : failed ? t('common.error') : items.length === 0 ? t('shell.notifications.empty') : `${unread} ${t('shell.notifications.unread')}`}
              </small>
            </div>
            {unread > 0 ? (
              <button
                type="button"
                className="tb-notif-readall"
                disabled={readAll.isPending}
                onClick={() => {
                  markLocally('all');
                  readAll.mutate(items[0]?.createdAt);
                }}
              >
                <CheckCheck size={14} strokeWidth={2} aria-hidden="true" />
                {t('shell.notifications.markAllRead')}
              </button>
            ) : null}
          </div>
          {items.length > 0 ? (
            <ul className="tb-notif-list">
              {items.map((n) => (
                <li key={n.id}>
                  <Link
                    href={n.href}
                    className={`tb-notif-item${n.read ? '' : ' is-unread'}`}
                    onClick={() => {
                      setOpen(false);
                      if (!n.read) {
                        markLocally([n.id]);
                        readOne.mutate(n.id);
                      }
                    }}
                  >
                    {/* Nom accessible = contenu du lien (titre, description, date), précédé de « Non lue ». */}
                    {n.read ? null : <span className="tb-notif-sr">{`${t('shell.notifications.unreadOne')} : `}</span>}
                    <span className="tb-notif-desc">{n.title}</span>
                    <span className="tb-notif-body">{n.body}</span>
                    <time className="tb-notif-meta" dateTime={n.createdAt}>
                      {formatNotifDate(n.createdAt, locale)}
                    </time>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          {placeUser ? (
            <Link href="/cockpit" className="tb-user-item" onClick={() => setOpen(false)}>
              {t('shell.notifications.viewCockpit')}
            </Link>
          ) : null}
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
  const { me, mode, hasPrivilege, logout } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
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
      <button type="button" className="tb-avatar" aria-label={me?.user.name ?? t('shell.role')} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {initials(me?.user.name)}
      </button>
      {open ? (
        <div className="tb-user-pop" role="menu" aria-label={me?.user.name}>
          {me ? (
            <div className="tb-user-head">
              <strong>{me.user.name}</strong>
              <small>{roleLabel(t, me.role)}</small>
            </div>
          ) : null}
          <div className="tb-lang" role="group" aria-label={t('shell.language')}>
            {LOCALES.map((l) => (
              <button key={l.value} type="button" aria-pressed={locale === l.value} className={locale === l.value ? 'on' : undefined} onClick={() => setLocale(l.value)}>
                {l.label}
              </button>
            ))}
          </div>
          <button type="button" className="tb-user-item" onClick={toggle}>
            {theme === 'light' ? <Moon size={15} strokeWidth={1.8} aria-hidden="true" /> : <Sun size={15} strokeWidth={1.8} aria-hidden="true" />}
            {theme === 'light' ? t('theme.dark') : t('theme.light')}
          </button>
          {hasPrivilege('admin') ? (
            <Link href="/params" className="tb-user-item" onClick={() => setOpen(false)}>
              <Settings size={15} strokeWidth={1.8} aria-hidden="true" />
              {t('nav.params')}
            </Link>
          ) : null}
          <button
            type="button"
            className="tb-user-item"
            onClick={() => {
              setOpen(false);
              setAboutOpen(true);
            }}
          >
            <Info size={15} strokeWidth={1.8} aria-hidden="true" />
            {t('shell.about')}
          </button>
          <button type="button" className="tb-user-item tb-user-logout" onClick={onLogout}>
            <LogOut size={15} strokeWidth={1.8} aria-hidden="true" />
            {t('shell.logout')}
          </button>
        </div>
      ) : null}

      <Modal open={aboutOpen} title={t('shell.about')} onClose={() => setAboutOpen(false)}>
        <p style={{ marginTop: 0 }}>{t('shell.aboutText')}</p>
        <p style={{ marginBottom: 0, color: 'var(--ink-2)', fontSize: 'var(--k-fs-s)' }}>{t('shell.poweredBy')}</p>
      </Modal>
    </div>
  );
}
