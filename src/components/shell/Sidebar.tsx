'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useI18n } from '@/i18n/provider';
import { useAuth } from '@/lib/auth-context';
import { isCompanyActor } from '@/lib/recours-actions';
import { useRealtime } from '@/lib/realtime';
import { groupNavItems, NAV_GROUP_LABELS, visibleNavItems } from './nav-items';

/**
 * Barre latérale (A.3). Refonte UX 14/12 : écrans regroupés par rubrique, sans pastille de compteur (retours
 * client 06/12 et 14/12), écran courant marqué d'un filet orange, et « Réduire le menu » en pied. Retour client
 * 2026-11-05 : l'identité, la langue, le thème, « À propos » et la déconnexion restent dans le menu de l'avatar
 * (`Topbar`/`UserMenu`), seul point d'identité.
 */
export function Sidebar({ collapsed, onNavigate, onToggleCollapse }: { collapsed: boolean; onNavigate: () => void; onToggleCollapse: () => void }) {
  const pathname = usePathname();
  const { t } = useI18n();
  const { me, hasPrivilege } = useAuth();

  // Abonnement temps réel au niveau de la coque : invalide les requêtes de tous les écrans.
  useRealtime(['claim.ingested', 'match.updated', 'recours.timer', 'metering.tick', 'ledger.appended', 'notification.created']);

  const items = visibleNavItems(isCompanyActor(me), hasPrivilege, me?.role);

  return (
    <aside className={`sidebar${collapsed ? ' collapsed' : ''}`} aria-label={t('shell.navigation')}>
      <nav className="side-nav">
        {groupNavItems(items).map(({ group, items: groupItems }) => {
          const headingId = `side-group-${group}`;
          return (
            <div key={group} className="side-group" role="group" aria-labelledby={headingId}>
              <div id={headingId} className="side-group-title">
                {t(NAV_GROUP_LABELS[group])}
              </div>
              {groupItems.map((item) => {
                const active = !!pathname?.startsWith(item.href);
                const Icon = item.icon;
                const label = t(item.labelKey);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`side-item${active ? ' active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    title={collapsed ? label : undefined}
                    onClick={onNavigate}
                  >
                    <Icon className="side-icon" size={18} strokeWidth={1.7} aria-hidden="true" />
                    <span className="side-label">{label}</span>
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>
      <div className="side-foot">
        <button type="button" className="side-link side-collapse" onClick={onToggleCollapse} aria-label={collapsed ? t('shell.expandNav') : t('shell.collapseNav')} title={collapsed ? t('shell.expandNav') : undefined}>
          {collapsed ? <PanelLeftOpen size={18} strokeWidth={1.7} aria-hidden="true" /> : <PanelLeftClose size={18} strokeWidth={1.7} aria-hidden="true" />}
          <span className="side-label">{t('shell.collapseNav')}</span>
        </button>
      </div>
    </aside>
  );
}
