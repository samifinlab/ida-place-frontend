'use client';

import { useQuery } from '@tanstack/react-query';
import { ReactNode, useCallback, useMemo } from 'react';
import { CoChip } from '@/components/ui/CoChip';
import { apiGet } from '@/lib/api-client';
import { useCompanyEntry } from '@/lib/company-directory';
import { companyNameForDisplay } from '@/lib/company-label';
import { fetchAllPages } from '@/lib/paginate';
import { AgencyView, CompanyListItem, Paginated } from '@/lib/types';

/** Nom d'une compagnie sans son code en tête (« SAA · Société… » → « Société… »), pour la ligne sous le code. */
export function companyLongName(code: string, name: string | undefined): string | undefined {
  if (!name) return undefined;
  const display = companyNameForDisplay(name);
  const stripped = display.replace(new RegExp(`^${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(·|-|:)?\\s*`, 'i'), '').trim();
  return stripped && stripped.toUpperCase() !== code.toUpperCase() ? stripped : undefined;
}

/**
 * Noms des agences lisibles par l'appelant (la place : toutes ; une compagnie : les siennes), par compagnie et code.
 * Une agence illisible (agence d'une compagnie partenaire) n'a pas de nom : la cellule affiche alors son code.
 */
export function useAgencyNames(enabled = true): (company: string, agency?: string) => string | undefined {
  const companies = useQuery({
    queryKey: ['referential', 'companies', 'first-100'],
    queryFn: () => apiGet<Paginated<CompanyListItem>>('/referential/companies', { page: 1, pageSize: 100 }),
    enabled,
    staleTime: 5 * 60_000,
  });
  const agencies = useQuery({
    queryKey: ['referential', 'agencies', 'all'],
    queryFn: () => fetchAllPages<AgencyView>('/referential/agencies', {}),
    enabled,
    staleTime: 5 * 60_000,
  });
  const names = useMemo(() => {
    const codeById = new Map((companies.data?.items ?? []).map((c) => [c.id, c.code]));
    const map = new Map<string, string>();
    for (const a of agencies.data?.items ?? []) {
      const code = codeById.get(a.companyId);
      if (code) map.set(`${code}|${a.code}`, a.name);
    }
    return map;
  }, [companies.data, agencies.data]);
  return useCallback((company: string, agency?: string) => (agency ? names.get(`${company}|${agency}`) : undefined), [names]);
}

/**
 * Créancier / débiteur d'un recours dans un tableau (maquette « Synthèse mensuelle », 10/12) : logo, nom de l'agence
 * (à défaut celui de la compagnie), puis « CODE · agence » en petit dessous ; `children` : une ligne de plus (ex.
 * immatriculation et date de l'accident, écran Dossiers IDA).
 */
export function PartyCell({ company, agency, agencyName, children }: { company: string; agency?: string; agencyName?: string; children?: ReactNode }) {
  const entry = useCompanyEntry(company);
  const main = agencyName ?? (agency ? undefined : companyLongName(company, entry?.name)) ?? agency ?? company;
  return (
    <span className="party">
      <CoChip code={company} />
      <span className="party-text">
        <span className="party-name">{main}</span>
        <span className="party-sub mono">
          {company}
          {agency ? ` · ${agency}` : ''}
        </span>
        {children ? <span className="party-extra">{children}</span> : null}
      </span>
    </span>
  );
}
