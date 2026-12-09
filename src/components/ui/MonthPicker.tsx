'use client';

import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

/**
 * Sélecteur de mois (`AAAA-MM`) propre à l'application — retour client 2026-11-15 : « le bouton de sélection
 * de date ne fonctionne pas ». L'écran Cycle mensuel superposait un libellé à un `<input type="month">`
 * invisible : dans Chrome, un clic sur le texte ne fait que sélectionner (invisiblement) un segment — seule
 * l'icône native, cachée, ouvre le calendrier — et Firefox/Safari n'affichent pas ce type de champ. Ici :
 * un bouton qui ouvre une fenêtre (année ‹ › et 12 mois), libellés dans la langue de l'application,
 * identique dans tous les navigateurs.
 *
 * Clavier : Entrée/Espace/↓ ouvre ; flèches pour changer de mois (↑/↓ = 3 mois, une ligne de la grille),
 * PageUp/PageDown = année ; Entrée choisit ; Échap ferme et rend le focus au bouton.
 */
export function MonthPicker({
  id,
  value,
  onChange,
  locale,
  label,
  prevYearLabel,
  nextYearLabel,
}: {
  id: string;
  /** Mois choisi, `AAAA-MM`. */
  value: string;
  onChange: (value: string) => void;
  locale: string;
  /** Nom accessible du bouton (ex. « Période »). */
  label: string;
  prevYearLabel: string;
  nextYearLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [year, month] = value.split('-').map(Number);
  const [viewYear, setViewYear] = useState(year);
  const [active, setActive] = useState(month);
  const boxRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const dialogId = useId();

  const monthName = (m: number, style: 'long' | 'short') => new Date(Date.UTC(2000, m - 1, 1)).toLocaleDateString(locale, { month: style, timeZone: 'UTC' });
  const display = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });

  function openPicker() {
    setViewYear(year);
    setActive(month);
    setOpen(true);
  }

  function close(focusButton = true) {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  }

  function choose(m: number) {
    onChange(`${viewYear}-${String(m).padStart(2, '0')}`);
    close();
  }

  // Clic hors de la fenêtre : fermeture.
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  // Focus sur le mois actif à l'ouverture et à chaque déplacement au clavier.
  useEffect(() => {
    if (open) gridRef.current?.querySelector<HTMLButtonElement>(`[data-month="${active}"]`)?.focus();
  }, [open, active, viewYear]);

  function onGridKey(e: React.KeyboardEvent) {
    const move = (delta: number) => {
      e.preventDefault();
      let m = active + delta;
      let y = viewYear;
      while (m < 1) {
        m += 12;
        y -= 1;
      }
      while (m > 12) {
        m -= 12;
        y += 1;
      }
      setViewYear(y);
      setActive(m);
    };
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    if (e.key === 'ArrowRight') move(rtl ? -1 : 1);
    else if (e.key === 'ArrowLeft') move(rtl ? 1 : -1);
    else if (e.key === 'ArrowDown') move(3);
    else if (e.key === 'ArrowUp') move(-3);
    else if (e.key === 'PageUp') move(-12);
    else if (e.key === 'PageDown') move(12);
    else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  }

  return (
    <div className="mp" ref={boxRef}>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        className="mp-button"
        aria-label={`${label} : ${display}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        onClick={() => (open ? close() : openPicker())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            openPicker();
          }
        }}
      >
        <span className="mp-text">{display}</span>
        <Calendar size={14} strokeWidth={2} aria-hidden="true" />
      </button>
      {open ? (
        <div className="mp-pop" role="dialog" id={dialogId} aria-label={label}>
          <div className="mp-head">
            <button type="button" className="mp-nav" aria-label={prevYearLabel} onClick={() => setViewYear((y) => y - 1)}>
              <ChevronLeft size={16} strokeWidth={2} aria-hidden="true" />
            </button>
            <strong className="mp-year" aria-live="polite">
              {viewYear}
            </strong>
            <button type="button" className="mp-nav" aria-label={nextYearLabel} onClick={() => setViewYear((y) => y + 1)}>
              <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
          <div className="mp-grid" ref={gridRef} role="group" aria-label={String(viewYear)} onKeyDown={onGridKey}>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => {
              const selected = viewYear === year && m === month;
              return (
                <button
                  key={m}
                  type="button"
                  data-month={m}
                  className={`mp-month${selected ? ' on' : ''}`}
                  aria-pressed={selected}
                  aria-label={`${monthName(m, 'long')} ${viewYear}`}
                  tabIndex={m === active ? 0 : -1}
                  onClick={() => choose(m)}
                >
                  {monthName(m, 'short')}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
