'use client';

import { useMemo } from 'react';
import { CoChip } from '@/components/ui/CoChip';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { companyNameForDisplay } from '@/lib/company-label';

export interface CompanySelectOption {
  /** Valeur renvoyée à l'appelant (identifiant ou code, au choix de l'écran). */
  value: string;
  code: string;
  name?: string;
  color?: string;
}

/**
 * Liste des compagnies avec leur logo et recherche par code ou nom (`SearchSelect`) : un `<select>` natif ne peut
 * afficher ni image ni champ de recherche.
 */
export function CompanySelect({
  options,
  ...props
}: Omit<React.ComponentProps<typeof SearchSelect>, 'options'> & {
  options: CompanySelectOption[];
}) {
  const items = useMemo(
    () =>
      options.map((o) => {
        const label = o.name ? companyNameForDisplay(o.name) : o.code;
        return {
          value: o.value,
          label,
          searchText: o.code,
          content: (
            <span className="csel-company">
              <CoChip code={o.code} color={o.color} name={o.name} />
              <span className="csel-text">{label}</span>
            </span>
          ),
        };
      }),
    [options],
  );
  return <SearchSelect {...props} options={items} />;
}
