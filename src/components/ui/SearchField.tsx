'use client';

import { Search } from 'lucide-react';
import { useI18n } from '@/i18n/provider';

/**
 * Barre de recherche transverse `.search-field` (retour client 2026-11-08 — écrans Dossiers et
 * Commission), même rendu que les recherches déjà présentes sur Dossiers IDA / Registre des
 * recours (`.mt-search`, `.ex-search`). Le filtrage lui-même reste à l'appelant (paramètre
 * serveur `q`, jamais un filtre de la seule page chargée).
 */
export function SearchField({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel?: string;
}) {
  const { t } = useI18n();
  // Modèle de liste (16/12) : champ blanc bordé de 40px, loupe à gauche, libellé « Rechercher » visuellement masqué ;
  // le nom accessible du champ reste son `aria-label` (plus précis : ce qui est recherché).
  return (
    <label className="search-field">
      <span className="sr-only">{t('common.search')}</span>
      <Search size={16} strokeWidth={2} aria-hidden="true" />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={ariaLabel ?? placeholder} />
    </label>
  );
}

/** Nom du modèle de liste (16/12) : le même champ, partagé par toutes les listes. */
export const SearchInput = SearchField;
