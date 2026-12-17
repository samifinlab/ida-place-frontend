import { ReactNode } from 'react';

/**
 * Deux niveaux de texte d'une cellule de tableau (modèle de tableau 15/12) : ligne principale (14px, demi-gras,
 * encre) et ligne secondaire (12.5px, encre secondaire). Styles `.cell-main` / `.cell-sub` dans globals.css.
 */
export function CellMain({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={className ? `cell-main ${className}` : 'cell-main'}>{children}</span>;
}

export function CellSub({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={className ? `cell-sub ${className}` : 'cell-sub'}>{children}</span>;
}
