import type { LucideIcon } from 'lucide-react';
import { Plus } from 'lucide-react';

/**
 * État vide transverse : icône dans un cercle, titre, explication courte et, au besoin, un appel à l'action
 * (ex. « Créer votre première agence »). À afficher à la place d'une liste qui n'a encore AUCUN élément —
 * pas pour un filtre sans résultat, qui garde son propre message dans la liste.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  /** Bouton principal ; `disabledReason` le désactive et l'affiche en infobulle. */
  action?: { label: string; onClick: () => void; disabledReason?: string };
}) {
  return (
    <div className="empty-state" role="status">
      <span className="empty-state-icon" aria-hidden="true">
        <Icon size={28} strokeWidth={1.8} />
      </span>
      <p className="empty-state-title">{title}</p>
      {description ? <p className="empty-state-text">{description}</p> : null}
      {action ? (
        <button type="button" className="btn-primary" onClick={action.onClick} disabled={!!action.disabledReason} title={action.disabledReason}>
          <Plus size={15} strokeWidth={2} aria-hidden="true" />
          {action.label}
        </button>
      ) : null}
    </div>
  );
}
