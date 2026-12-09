/**
 * En-tête de page `.folio-h` (A.3) : badge optionnel + titre + sous-titre + actions.
 *
 * `badge` est désormais optionnel (2026-11-02, demande utilisateur) : les
 * références documentaires internes (« Module X · §Y », « B.3/B.7»...) ont
 * été retirées de tous les écrans — seul `/cockpit` garde un badge (date du
 * jour + mode démo), qui n'est pas une référence de module. Rendu
 * conditionnel pour ne laisser aucun espace vide quand `badge` est absent
 * (même principe que `subtitle`).
 */
export function FolioHeader({
  badge,
  title,
  subtitle,
  actions,
}: {
  badge?: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="folio-h">
      <div>
        {badge ? <span className="folio-badge">{badge}</span> : null}
        <h1>{title}</h1>
        {subtitle ? <p className="folio-sub">{subtitle}</p> : null}
      </div>
      {actions ? <div className="folio-actions">{actions}</div> : null}
    </div>
  );
}
