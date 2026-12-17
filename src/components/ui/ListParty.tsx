'use client';

import { ReactNode } from 'react';
import { CellMain, CellSub } from '@/components/ui/Cell';
import { CoChip } from '@/components/ui/CoChip';
import { companyLongName } from '@/components/ui/PartyCell';
import { useI18n } from '@/i18n/provider';
import { useCompanyEntry } from '@/lib/company-directory';

/**
 * Compagnie d'une ligne de liste (modèle de liste 16/12) : cartouche logo, nom de l'agence (à défaut celui de la
 * compagnie), « CODE · agence », puis une ligne de plus (`children`, ex. immatriculation). Même choix du nom que
 * `PartyCell`. Taille du cartouche et écart : réglés par l'écran (`.list-party`). `you` : étiquette « Vous » après
 * le nom (agence de l'utilisateur connecté).
 */
export function ListParty({ company, agency, agencyName, you, children }: { company: string; agency?: string; agencyName?: string; you?: boolean; children?: ReactNode }) {
  const { t } = useI18n();
  const entry = useCompanyEntry(company);
  const main = agencyName ?? (agency ? undefined : companyLongName(company, entry?.name)) ?? agency ?? company;
  return (
    <span className="list-party">
      <CoChip code={company} />
      <span className="list-party-text" title={main}>
        <CellMain>
          {main}
          {you ? <span className="list-you">{t('list.you')}</span> : null}
        </CellMain>
        <CellSub>
          {company}
          {agency ? ` · ${agency}` : ''}
        </CellSub>
        {children ? <CellSub>{children}</CellSub> : null}
      </span>
    </span>
  );
}
