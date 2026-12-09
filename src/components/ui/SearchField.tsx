'use client';

import { Search } from 'lucide-react';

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
  return (
    <label className="search-field">
      <Search size={15} strokeWidth={2} aria-hidden="true" />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={ariaLabel ?? placeholder} />
    </label>
  );
}
