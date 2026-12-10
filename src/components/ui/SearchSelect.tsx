'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search, X } from 'lucide-react';
import { useI18n } from '@/i18n/provider';

export interface SearchSelectOption {
  value: string;
  /** Texte de l'option (affiché si `content` est absent, et lu par la recherche). */
  label: string;
  /** Mots supplémentaires trouvés par la recherche (ex. code compagnie, numéro de wilaya). */
  searchText?: string;
  /** Rendu riche de l'option (ex. logo + nom), dans la liste comme sur le bouton. */
  content?: React.ReactNode;
}

/** Largeur minimale de la liste ouverte (px). */
const POPUP_MIN_WIDTH = 400;

/** Minuscules sans accents (« setif » trouve « Sétif »). */
function fold(v: string): string {
  return v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * Liste déroulante avec recherche : un bouton montre la valeur choisie ; ouvert, un champ « Rechercher… » filtre
 * les options en mémoire (insensible à la casse et aux accents). La liste est rendue dans un portail en
 * `position: fixed` (comme `Combobox`), pour ne pas être coupée par une fenêtre qui défile.
 *
 * Clavier : ↓/↑/Entrée/Espace ouvrent ; dans la recherche, ↓/↑ parcourent, Entrée choisit, Échap ferme et rend le
 * focus au bouton. Rôles `combobox` (champ de recherche) + `listbox`.
 *
 * `emptyLabel` ajoute en tête une option de valeur `''` (ex. « Toutes les compagnies », « Aucune ») ; `placeholder`
 * s'affiche quand rien n'est choisi sans option vide. `variant` : `pill` (barre de filtres) ou `field` (formulaire,
 * même cadre que `.ff-control`).
 */
export function SearchSelect({
  id,
  value,
  onChange,
  options,
  emptyLabel,
  placeholder,
  ariaLabel,
  variant = 'pill',
  disabled,
  invalid,
  describedBy,
  required,
  name,
  onBlur,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: SearchSelectOption[];
  emptyLabel?: string;
  placeholder?: string;
  ariaLabel?: string;
  variant?: 'pill' | 'field';
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  required?: boolean;
  name?: string;
  onBlur?: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const generatedId = useId();
  const baseId = id ?? generatedId;
  const listId = `${baseId}-listbox`;

  const selected = options.find((o) => o.value === value);
  const items = useMemo(() => {
    const q = fold(query.trim());
    return q ? options.filter((o) => fold(`${o.label} ${o.searchText ?? ''}`).includes(q)) : options;
  }, [options, query]);
  // Valeur vide (« Toutes les compagnies », « Aucune ») : libellé du bouton, jamais une ligne de la liste ; on y revient
  // par la croix « Effacer », affichée quand une valeur est choisie.
  const clearable = emptyLabel !== undefined && value !== '' && !disabled;

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node;
      if (buttonRef.current?.contains(target) || popRef.current?.contains(target)) return;
      close(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    function measure() {
      const el = buttonRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const spaceBelow = window.innerHeight - r.bottom;
      const openUp = spaceBelow < 260 && r.top > spaceBelow;
      // Plus large que le bouton si besoin (noms complets des compagnies), sans dépasser la fenêtre.
      const width = Math.min(Math.max(r.width, POPUP_MIN_WIDTH), window.innerWidth - 16);
      setPos({
        left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
        width,
        top: openUp ? undefined : r.bottom + 4,
        bottom: openUp ? window.innerHeight - r.top + 4 : undefined,
      });
    }
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open]);

  // Le champ de recherche prend le focus dès que la liste est placée.
  useEffect(() => {
    if (open && pos) searchRef.current?.focus();
  }, [open, pos]);

  // L'option active reste visible quand on parcourt la liste au clavier.
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    document.getElementById(`${baseId}-opt-${activeIndex}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, activeIndex, baseId]);

  function openList() {
    if (disabled) return;
    setQuery('');
    setActiveIndex(
      Math.max(
        0,
        options.findIndex((o) => o.value === value),
      ),
    );
    setOpen(true);
  }

  function close(refocus: boolean) {
    setOpen(false);
    setQuery('');
    if (refocus) buttonRef.current?.focus();
    else onBlur?.();
  }

  function pick(option: SearchSelectOption) {
    onChange(option.value);
    close(true);
  }

  function onButtonKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (!open && ['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
      e.preventDefault();
      openList();
    }
  }

  function onSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') setActiveIndex((i) => Math.min(i + 1, items.length - 1));
    else if (e.key === 'ArrowUp') setActiveIndex((i) => Math.max(i - 1, 0));
    else if (e.key === 'Enter') {
      if (activeIndex >= 0 && activeIndex < items.length) pick(items[activeIndex]);
    } else if (e.key === 'Escape') close(true);
    else if (e.key === 'Tab') {
      close(true);
      return;
    } else return;
    e.preventDefault();
  }

  const triggerClass = `${variant === 'field' ? `ff-control csel csel-field${invalid ? ' is-invalid' : ''}` : 'csel csel-pill'}${clearable ? ' csel-clearable' : ''}`;

  return (
    <span className={variant === 'field' ? 'csel-wrap csel-wrap-field' : 'csel-wrap'}>
      <button
        id={baseId}
        ref={buttonRef}
        type="button"
        name={name}
        className={triggerClass}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-required={required || undefined}
        aria-describedby={describedBy}
        disabled={disabled}
        onClick={() => (open ? close(true) : openList())}
        onKeyDown={onButtonKeyDown}
        onBlur={() => {
          if (!open) onBlur?.();
        }}
      >
        <span className="csel-value">
          {selected ? (
            (selected.content ?? <span className="csel-text">{selected.label}</span>)
          ) : (
            <span className={emptyLabel !== undefined ? 'csel-text' : 'csel-placeholder'}>{emptyLabel ?? placeholder ?? ''}</span>
          )}
        </span>
        <ChevronDown size={16} className="csel-chevron" aria-hidden="true" />
      </button>
      {clearable ? (
        <button
          type="button"
          className="csel-clear"
          aria-label={ariaLabel ? `${t('select.clear')} : ${ariaLabel}` : t('select.clear')}
          title={t('select.clear')}
          onClick={() => {
            onChange('');
            buttonRef.current?.focus();
          }}
        >
          <X size={14} aria-hidden="true" />
        </button>
      ) : null}
      {open && pos
        ? createPortal(
            <div ref={popRef} className="csel-pop" style={{ position: 'fixed', left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom }}>
              <div className="csel-search">
                <Search size={15} aria-hidden="true" />
                <input
                  ref={searchRef}
                  type="text"
                  role="combobox"
                  aria-expanded="true"
                  aria-controls={listId}
                  aria-autocomplete="list"
                  aria-activedescendant={activeIndex >= 0 && activeIndex < items.length ? `${baseId}-opt-${activeIndex}` : undefined}
                  aria-label={ariaLabel ? `${ariaLabel} : ${t('select.search.placeholder')}` : t('select.search.placeholder')}
                  autoComplete="off"
                  placeholder={t('select.search.placeholder')}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                  onKeyDown={onSearchKeyDown}
                />
              </div>
              <ul id={listId} role="listbox" aria-label={ariaLabel} className="csel-list">
                {items.length === 0 ? (
                  <li className="cb-empty">{t('select.noResults')}</li>
                ) : (
                  items.map((it, i) => {
                    const isSelected = it.value === value;
                    return (
                      <li
                        key={it.value || '__empty'}
                        id={`${baseId}-opt-${i}`}
                        role="option"
                        aria-selected={isSelected}
                        className={`cb-option csel-option${i === activeIndex ? ' active' : ''}${isSelected ? ' selected' : ''}`}
                        onMouseEnter={() => setActiveIndex(i)}
                        onMouseDown={(e) => {
                          e.preventDefault(); // pas de perte de focus avant le choix
                          pick(it);
                        }}
                      >
                        {it.content ?? <span className="csel-text">{it.label}</span>}
                      </li>
                    );
                  })
                )}
              </ul>
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}
