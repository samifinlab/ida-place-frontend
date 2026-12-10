'use client';

import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Élément réellement atteignable au clavier : ni lui ni un ancêtre (jusqu'au dialogue) masqué. */
function isShown(el: HTMLElement, root: HTMLElement): boolean {
  for (let n: HTMLElement | null = el; n && n !== root; n = n.parentElement) {
    if (n.hidden || getComputedStyle(n).display === 'none' || getComputedStyle(n).visibility === 'hidden') return false;
  }
  return true;
}

/** Fenêtres ouvertes, de la plus ancienne à la plus récente : Échap ne ferme que la dernière (24/11 :
 *  une confirmation ouverte par-dessus « Détail utilisateur » fermait les deux fenêtres). */
const openStack: symbol[] = [];

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => isShown(el, root));
}

/**
 * Composant transverse `modal(o)` (A.3) : overlay `.ovl` + dialogue `.dlg`.
 * Accessibilité (retour client 2026-11-17) : à l'ouverture, le focus va au premier élément
 * focalisable du contenu (sinon au dialogue) ; Tab / Maj+Tab restent dans la fenêtre ; à la
 * fermeture, le focus revient à l'élément qui l'avait avant l'ouverture.
 */
export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  dismissOnBackdrop = true,
}: {
  open: boolean;
  title: string;
  /** Phrase sous le titre (ex. « Ajoutez une compagnie à la convention IDA. »). */
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Retour client 2026-11-17 : un formulaire long ne se ferme pas sur un clic à côté (saisie perdue). */
  dismissOnBackdrop?: boolean;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  // `onClose` lu par référence : l'effet ne dépend que de `open`, pour que la fenêtre garde sa place dans
  // la pile même quand le parent recrée sa fonction de fermeture à chaque rendu.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const id = Symbol('modal');
    openStack.push(id);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openStack[openStack.length - 1] === id) onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const i = openStack.indexOf(id);
      if (i >= 0) openStack.splice(i, 1);
    };
  }, [open]);

  // Focus à l'ouverture, rendu à la fermeture (ou au démontage) — dépend de `open` seul, pour ne pas
  // déplacer le focus à chaque rendu du contenu.
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    if (dialog) {
      const body = dialog.querySelector<HTMLElement>('.dlg-body');
      const first = (body && focusables(body)[0]) ?? focusables(dialog)[0];
      (first ?? dialog).focus();
    }
    return () => {
      if (previous && previous.isConnected) previous.focus();
    };
  }, [open]);

  function trapTab(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const items = focusables(dialogRef.current);
    if (items.length === 0) {
      e.preventDefault();
      dialogRef.current.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    const inside = active instanceof Node && dialogRef.current.contains(active);
    if (e.shiftKey && (active === first || !inside || active === dialogRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !inside)) {
      e.preventDefault();
      first.focus();
    }
  }

  if (!open) return null;

  return (
    <div className="ovl" role="presentation" onClick={dismissOnBackdrop ? onClose : undefined}>
      <div ref={dialogRef} className="dlg" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onKeyDown={trapTab} onClick={(e) => e.stopPropagation()}>
        <div className="dlg-head">
          <div className="dlg-title">
            <strong>{title}</strong>
            {subtitle ? <p className="dlg-subtitle">{subtitle}</p> : null}
          </div>
          <button type="button" aria-label="Fermer" onClick={onClose} className="dlg-close">
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        <div className="dlg-body">{children}</div>
        {footer ? <div className="dlg-foot">{footer}</div> : null}
      </div>
    </div>
  );
}
