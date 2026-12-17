'use client';

export interface TabItem {
  key: string;
  label: string;
  count?: number;
  /** Onglet visible mais inactivable (ex. mesure indisponible) ; `title` en donne la raison. */
  disabled?: boolean;
  title?: string;
}

/** Composant transverse `.tabs[role=tablist]` (A.3), avec compteurs par onglet. */
export function Tabs({
  items,
  activeKey,
  onChange,
  ariaLabel,
  variant,
}: {
  items: TabItem[];
  activeKey: string;
  onChange: (key: string) => void;
  ariaLabel?: string;
  /** Modèle de liste (16/12) : `pill` = pastilles de filtre bordées avec compteur (classe `.tabs-pill`). */
  variant?: 'pill';
}) {
  return (
    <div className={variant === 'pill' ? 'tabs tabs-pill' : 'tabs'} role="tablist" aria-label={ariaLabel}>
      {items.map((item) => (
        <button
          key={item.key}
          role="tab"
          type="button"
          className="tab"
          aria-selected={item.key === activeKey}
          disabled={item.disabled}
          title={item.title}
          onClick={() => onChange(item.key)}
        >
          {item.label}
          {item.count !== undefined ? <span className="tab-count">{item.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
