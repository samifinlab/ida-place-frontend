'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface ComboboxOption {
  id: string;
  label: string;
  /** Texte réellement filtré — par défaut `label` en minuscules ; utile pour inclure des mots-clés absents du libellé affiché. */
  searchText?: string;
}

/**
 * Combobox transverse `.cb-*` (retour client 2026-11-05) — remplace un
 * `<select>` natif quand la liste est trop longue pour être parcourue
 * visuellement (ex. choix d'un dossier) : un champ texte filtre EN MÉMOIRE
 * les `options` déjà chargées (aucun nouvel appel réseau, le filtrage
 * serveur reste la responsabilité de l'appelant s'il y en a un).
 *
 * Accessible au clavier (↓/↑/Entrée/Échap) et via `role="combobox"` +
 * `aria-expanded`/`aria-controls`/`aria-activedescendant` — même esprit que
 * les menus déjà présents dans l'appli (`Topbar`/`UserMenu`).
 */
/** Minuscules sans accents, pour comparer une saisie à un libellé. */
function foldText(v: string): string {
  return v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function Combobox({
  id,
  options,
  value,
  onChange,
  placeholder,
  emptyLabel,
  loading,
  loadingLabel,
  disabled,
  ariaLabel,
  invalid,
  describedBy,
  required,
}: {
  id: string;
  options: ComboboxOption[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
  emptyLabel: string;
  loading?: boolean;
  loadingLabel?: string;
  disabled?: boolean;
  ariaLabel?: string;
  /** Champ en erreur (formulaire « Créer un dossier », retour client 2026-11-12) : `aria-invalid` + message lié. */
  invalid?: boolean;
  describedBy?: string;
  /** Champ obligatoire (l'astérisque visuel est masqué aux lecteurs d'écran) : `aria-required`. */
  required?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  // Retour client 2026-11-05 : la liste s'affichait mal (coupée/invisible) à l'intérieur d'un
  // `.popin`/`.dlg` scrollable (`overflow: auto`) — un `position: absolute` classique reste
  // CONTENU par cet ancêtre. Rendue dans un portail (`document.body`) avec des coordonnées
  // `position: fixed` recalculées depuis le champ, elle échappe à ce clip ; `placement` bascule
  // au-dessus du champ quand la place manque en dessous (ex. champ proche du bas du dialogue).
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number } | null>(null);

  const selected = options.find((o) => o.id === value);
  // Le champ affiche le libellé sélectionné au repos, et la saisie en cours pendant la recherche.
  const displayValue = open ? query : (selected?.label ?? '');

  const filtered = useMemo(() => {
    // Retour client 2026-11-12 : recherche insensible aux accents (« bejaia » trouve « Béjaïa »).
    const q = foldText(query.trim());
    if (!q) return options;
    return options.filter((o) => foldText(o.searchText ?? o.label).includes(q));
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node;
      // La liste est désormais portée hors de `boxRef` (voir `pos` ci-dessus) : un clic dedans
      // (ex. sur `.cb-empty`, qui n'a pas de `onMouseDown` propre) ne doit pas compter comme « en
      // dehors » et fermer la liste avant qu'une option ait pu être choisie.
      if (boxRef.current?.contains(target)) return;
      if (listRef.current?.contains(target)) return;
      setOpen(false);
      setQuery('');
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    function measure() {
      const el = inputRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const spaceBelow = window.innerHeight - r.bottom;
      const spaceAbove = r.top;
      const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;
      setPos({
        left: r.left,
        width: r.width,
        top: openUp ? undefined : r.bottom + 4,
        bottom: openUp ? window.innerHeight - r.top + 4 : undefined,
      });
    }
    measure();
    // `capture: true` : un défilement à l'intérieur du dialogue (`.dlg { overflow: auto }`) ne
    // "bubble" pas jusqu'à `window`, mais est bien vu en phase de capture.
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open]);

  // La liste rouvre sur une sélection déjà faite si les options changent (ex. recherche change de compagnie) : on la referme pour ne pas pointer vers une option disparue.
  useEffect(() => {
    setOpen(false);
    setQuery('');
    setActiveIndex(-1);
  }, [options]);

  function openList() {
    if (disabled) return;
    setOpen(true);
    setQuery('');
    setActiveIndex(-1);
  }

  function pick(opt: ComboboxOption) {
    onChange(opt.id);
    setOpen(false);
    setQuery('');
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        openList();
        e.preventDefault();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      setActiveIndex((i) => Math.min(i + 1, filtered.length - 1));
      e.preventDefault();
    } else if (e.key === 'ArrowUp') {
      setActiveIndex((i) => Math.max(i - 1, 0));
      e.preventDefault();
    } else if (e.key === 'Enter') {
      if (activeIndex >= 0 && filtered[activeIndex]) pick(filtered[activeIndex]);
      e.preventDefault();
    } else if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
      e.preventDefault();
    }
  }

  const listId = `${id}-listbox`;

  return (
    <div className="cb-box" ref={boxRef}>
      <input
        id={id}
        ref={inputRef}
        className="ex-new-field cb-input"
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && activeIndex >= 0 ? `${id}-opt-${activeIndex}` : undefined}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-required={required || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        disabled={disabled}
        value={displayValue}
        placeholder={loading ? loadingLabel : placeholder}
        onFocus={openList}
        onClick={openList}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActiveIndex(-1);
        }}
        onKeyDown={onKeyDown}
      />
      {open && pos
        ? createPortal(
            <ul
              id={listId}
              role="listbox"
              className="cb-list"
              ref={listRef}
              style={{ position: 'fixed', left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom }}
            >
              {filtered.length === 0 ? (
                <li className="cb-empty">{emptyLabel}</li>
              ) : (
                filtered.map((opt, i) => (
                  <li
                    key={opt.id}
                    id={`${id}-opt-${i}`}
                    role="option"
                    aria-selected={opt.id === value}
                    className={`cb-option${i === activeIndex ? ' active' : ''}${opt.id === value ? ' selected' : ''}`}
                    onMouseEnter={() => setActiveIndex(i)}
                    onMouseDown={(e) => {
                      e.preventDefault(); // garde le focus sur l'input, évite un blur qui fermerait la liste avant le clic
                      pick(opt);
                    }}
                  >
                    {opt.label}
                  </li>
                ))
              )}
            </ul>,
            document.body,
          )
        : null}
    </div>
  );
}
