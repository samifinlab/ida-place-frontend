'use client';

import { useI18n } from '@/i18n/provider';
import { apiDelete, apiPath } from '@/lib/api-client';
import { AgencyView } from '@/lib/types';
import { DeleteConfirmDialog } from './DeleteConfirmDialog';

/** Suppression d'une agence, confirmée par son code (409 côté API si un dossier, un compte ou une entité rattachée la désigne). */
export function DeleteAgencyDialog({ agency, onClose }: { agency: Pick<AgencyView, 'id' | 'code' | 'name'> | null; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <DeleteConfirmDialog
      open={!!agency}
      title={t('referential.agency.delete.title')}
      warning={agency ? t('referential.agency.delete.body').replace('{name}', agency.name) : ''}
      code={agency?.code ?? ''}
      remove={() => apiDelete<void>(apiPath`/referential/agencies/${agency!.id}`)}
      successMessage={t('referential.agency.toast.deleted')}
      // « Mes agences » : liste issue des statistiques par agence.
      invalidate={[['stats', 'agencies']]}
      onClose={onClose}
    />
  );
}
