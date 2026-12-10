'use client';

import { useI18n } from '@/i18n/provider';
import { apiDelete, apiPath } from '@/lib/api-client';
import { companyNameForDisplay } from '@/lib/company-label';
import { CompanyListItem } from '@/lib/types';
import { DeleteConfirmDialog } from './DeleteConfirmDialog';

/** Suppression d'une compagnie, confirmée par son code (409 côté API si elle a des dossiers ou des recours). */
export function DeleteCompanyDialog({ company, onClose }: { company: CompanyListItem | null; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <DeleteConfirmDialog
      open={!!company}
      title={t('referential.company.delete.title')}
      warning={company ? t('referential.company.delete.body').replace('{name}', companyNameForDisplay(company.name)) : ''}
      code={company?.code ?? ''}
      remove={() => apiDelete<void>(apiPath`/referential/companies/${company!.id}`)}
      successMessage={t('referential.company.toast.deleted')}
      onClose={onClose}
    />
  );
}
