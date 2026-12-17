'use client';

/**
 * Liste déroulante d'une barre de filtres (modèle de liste, retour client 16/12) : libellé au-dessus, champ de 40px
 * bordé. Styles `.filter-select` dans globals.css (classes, pas de style en ligne, pour rester réglables par écran).
 */
export function FilterSelect({
  label,
  value,
  onChange,
  options,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
}) {
  return (
    <label className="filter-select">
      <span className="filter-select-label">{label}</span>
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
