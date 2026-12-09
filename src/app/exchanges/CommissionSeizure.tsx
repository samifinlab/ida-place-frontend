'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { fetchAllPages } from '@/lib/paginate';
import { CommissionCase, RecoursItem } from '@/lib/types';

/** Relecture tant que le dossier de commission n'est pas encore visible (ouverture faite par le serveur). */
const PENDING_REFETCH_MS = 4_000;

/**
 * Saisine de la Commission (Art. 24) d'un recours transmis en commission.
 *
 * Retour client 2026-11-11 — « le dossier a été transmis à la commission mais ce formulaire est quand
 * même affiché » : la transmission (manuelle, ou automatique après 10 jours sans réponse à la
 * contestation) OUVRE désormais le dossier de commission côté serveur (`CommissionService.
 * openCaseOnTransmission`). Plus de formulaire de saisine ici : la fiche affiche le dossier ouvert
 * (référence, phase, lien vers sa fiche) ; dans l'intervalle d'ouverture, un message d'attente.
 */
export function CommissionSeizure({ recours }: { recours: RecoursItem }) {
  const { t } = useI18n();

  const casesQuery = useQuery({
    queryKey: ['commission', 'cases', 'all-for-recours'],
    queryFn: () => fetchAllPages<CommissionCase>('/commission/cases'),
    refetchInterval: (query) => (query.state.data?.items.some((c) => c.recoursId === recours.id) ? false : PENDING_REFETCH_MS),
  });
  const existing = casesQuery.data?.items.find((c) => c.recoursId === recours.id);

  return (
    // Carte de la fiche recours (maquette 2026-11-17), entre le fil d'échanges et la décision.
    <section className="sheet ex-card ex-commission" aria-labelledby={`ex-commission-${recours.id}`}>
      <h2 id={`ex-commission-${recours.id}`} className="ex-card-title">
        {t('exchanges.commission.title')}
      </h2>
      {casesQuery.isLoading ? (
        <p className="muted">{t('common.loading')}</p>
      ) : existing ? (
        <p className="note ok">
          {t('exchanges.commission.existing')} <span className="mono">{existing.reference}</span> ({t(`commission.status.${existing.status}` as TranslationKey)}).{' '}
          <Link href={`/commission/${existing.id}`}>{t('exchanges.commission.open')}</Link>
        </p>
      ) : (
        <p className="note" role="status">
          {t('exchanges.commission.opening')}
        </p>
      )}
    </section>
  );
}
