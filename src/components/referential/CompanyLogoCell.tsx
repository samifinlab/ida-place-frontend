'use client';

import { ImageIcon } from 'lucide-react';
import { bundledCompanyLogo } from '@/components/ui/CoChip';
import { useCompanyLogoUrl } from '@/lib/company-logo';

/** Colonne « Logo » du tableau des compagnies : logo déposé, sinon logo fourni avec l'application, sinon pictogramme neutre. */
export function CompanyLogoCell({ id, code, name, logoUpdatedAt }: { id: string; code: string; name: string; logoUpdatedAt?: string }) {
  const uploaded = useCompanyLogoUrl(id, logoUpdatedAt);
  const src = uploaded ?? bundledCompanyLogo(code);
  return (
    <span className="rf-logo-cell">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- URL locale (blob:) ou fichier statique, hors optimiseur next/image
        <img src={src} alt={name} />
      ) : (
        <ImageIcon size={16} aria-hidden="true" />
      )}
    </span>
  );
}
