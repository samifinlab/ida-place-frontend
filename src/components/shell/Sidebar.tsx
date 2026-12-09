'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useI18n } from '@/i18n/provider';
import { useAuth } from '@/lib/auth-context';
import { isCompanyActor } from '@/lib/recours-actions';
import { useRealtime } from '@/lib/realtime';
import { visibleNavItems } from './nav-items';

/**
 * Barre latérale (A.3) : écrans avec icône ; retour client 06/12 : plus aucune pastille de compteur. Retour client 2026-11-05 : le pied
 * d'identité (utilisateur, cycle mensuel, échéance Art. 16, indicateur
 * temps réel, « À propos », déconnexion, « Propulsé par ») a été retiré —
 * l'identité, la langue, le thème, « À propos » et la déconnexion restent
 * accessibles via le menu de l'avatar (`Topbar`/`UserMenu`), seul point
 * d'identité désormais.
 */
export function Sidebar({ collapsed, onNavigate }: { collapsed: boolean; onNavigate: () => void }) {
  const pathname = usePathname();
  const { t } = useI18n();
  const { me, hasPrivilege } = useAuth();

  // Abonnement temps réel au niveau de la coque : invalide les requêtes de
  // tous les écrans (indépendant de tout affichage — l'indicateur visuel a
  // été retiré du pied de la barre latérale, voir ci-dessus).
  useRealtime(['claim.ingested', 'match.updated', 'recours.timer', 'metering.tick', 'ledger.appended', 'notification.created']);

  return (
    <aside className={`sidebar${collapsed ? ' collapsed' : ''}`} aria-label={t('shell.navigation')}>
      <nav className="side-nav">
        {visibleNavItems(isCompanyActor(me), hasPrivilege, me?.role).map((item) => {
          const active = !!pathname?.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`side-item${active ? ' active' : ''}`}
              aria-current={active ? 'page' : undefined}
              title={collapsed ? t(item.labelKey) : undefined}
              onClick={onNavigate}
            >
              <Icon className="side-icon" size={18} strokeWidth={1.7} aria-hidden="true" />
              <span className="side-label">{t(item.labelKey)}</span>
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
