'use client';

import { Info } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/**
 * Icône « i » à côté d'un libellé : au clic, une infobulle donne l'explication (retour client 2026-11-17 —
 * les textes d'aide permanents sous les champs chargeaient le formulaire). Le texte reste l'aide accessible
 * du champ (`id` à relier par `aria-describedby`), qu'il soit affiché ou non.
 */
export function InfoTip({ id, text, label }: { id: string; text: string; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  return (
    <span className="info-tip" ref={ref}>
      <button
        type="button"
        className="info-tip-btn"
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      >
        <Info size={14} aria-hidden="true" />
      </button>
      <span id={id} role="tooltip" className="info-tip-pop" hidden={!open}>
        {text}
      </span>
    </span>
  );
}
