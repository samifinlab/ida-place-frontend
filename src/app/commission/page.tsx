'use client';

import { useQuery, useQueries } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { ART24_CONCILIATION_DAYS, ConciliationListCell, PhaseBadge, PhaseBreakdown, formatDzd, shortRef } from '@/components/commission/commission-shared';
import { CellMain, CellSub } from '@/components/ui/Cell';
import { FilterSelect } from '@/components/ui/FilterSelect';
import { ListParty } from '@/components/ui/ListParty';
import { useAgencyNames } from '@/components/ui/PartyCell';
import { SearchInput } from '@/components/ui/SearchField';
import { Table, Column } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet } from '@/lib/api-client';
import { buildCsv, downloadCsv } from '@/lib/csv';
import {
  COMMISSION_CASE_STATUSES,
  CommissionCase,
  CommissionSummary,
  Paginated,
} from '@/lib/types';

const PAGE_SIZE = 6; // pagination fixe 6/p — A.5

/**
 * Onglets (retour client 2026-11-08) : « Statistiques » regroupe désormais les indicateurs qui
 * occupaient le haut de l'écran ; le rôle gagne un filtre par phase et une recherche (comme
 * l'écran Dossiers), une colonne « N° dossier », et la fiche d'une affaire s'ouvre sur sa propre
 * page (`/commission/[id]`, `CommissionCaseDetail`) au lieu d'un panneau sous le tableau.
 */
// Retour client 2026-11-12 : onglet « Sanctions » retiré — la commission examine et décide (PV), elle ne
// sanctionne pas (retour 2026-11-11). Le registre reste côté serveur (`/commission/sanctions`).
type CommissionTab = 'role' | 'stats';

export default function CommissionPage() {
  const { t, locale } = useI18n();
  const router = useRouter();

  const [tab, setTab] = useState<CommissionTab>('role');
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');

  // KPI de synthèse (`GET /commission/summary`) — affichés dans l'onglet « Statistiques ».
  const summaryQuery = useQuery({
    queryKey: ['commission', 'summary'],
    queryFn: () => apiGet<CommissionSummary>('/commission/summary'),
  });

  const casesQuery = useQuery({
    queryKey: ['commission', 'cases', page, status, search],
    queryFn: () =>
      apiGet<Paginated<CommissionCase>>('/commission/cases', {
        page,
        pageSize: PAGE_SIZE,
        status: status || undefined,
        q: search.trim() || undefined,
      }),
  });
  const pageRows = casesQuery.data?.items ?? [];

  /** Répartition réelle par phase (onglet Statistiques) — total de chaque filtre serveur, une ligne lue par requête. */
  const phaseCounts = useQueries({
    queries: COMMISSION_CASE_STATUSES.map((s) => ({
      queryKey: ['commission', 'cases', 'count', s],
      queryFn: () => apiGet<Paginated<CommissionCase>>('/commission/cases', { page: 1, pageSize: 1, status: s }),
      enabled: tab === 'stats',
    })),
  });

  // Noms des agences des parties A et B (à défaut, leur code).
  const agencyName = useAgencyNames();

  const columns: Column<CommissionCase>[] = useMemo(
    () => [
      // Modèle de liste 16/12 : n° de recours et n° de dossier sous la référence de l'affaire (la recherche serveur les couvre toujours).
      {
        key: 'case',
        header: t('commission.col.case'),
        render: (r) => (
          <>
            <CellMain>{r.reference}</CellMain>
            <CellSub>
              {r.recoursReference ?? shortRef(r.recoursId)} · {r.claimRef ?? shortRef(r.claimId)}
            </CellSub>
          </>
        ),
      },
      {
        key: 'partyA',
        header: t('matching.col.partyA'),
        render: (r) => <ListParty company={r.companyA} agency={r.agencyA} agencyName={agencyName(r.companyA, r.agencyA)} />,
      },
      {
        key: 'partyB',
        header: t('matching.col.partyB'),
        render: (r) => <ListParty company={r.companyB} agency={r.agencyB} agencyName={agencyName(r.companyB, r.agencyB)} />,
      },
      { key: 'amount', header: t('commission.col.amount'), align: 'right', render: (r) => <CellMain>{formatDzd(r.amount, locale)}</CellMain> },
      { key: 'status', header: t('commission.col.status'), render: (r) => <PhaseBadge status={r.status} label={t(`commission.status.${r.status}` as TranslationKey)} /> },
      {
        key: 'conciliation',
        header: t('commission.col.conciliation').replace('{days}', String(ART24_CONCILIATION_DAYS)),
        render: (r) => <ConciliationListCell row={r} t={t} />,
      },
    ],
    [t, locale, agencyName],
  );

  return (
    <div className={`cm-screen list-screen${tab === 'stats' ? ' is-stats' : ''}`}>
      <FolioHeader title={t('commission.title')} />

      <Tabs
        variant="pill"
        items={[
          // Client 06/12 : plus de compteur dans l'onglet « Rôle des affaires » (le menu latéral garde le sien).
          { key: 'role', label: t('commission.tab.role') },
          { key: 'stats', label: t('commission.tab.stats') },
          // Retour client 2026-11-11 : onglet « Adhésions & retraits » retiré — ces démarches se font à l'UAR.
        ]}
        activeKey={tab}
        onChange={(next) => setTab(next as CommissionTab)}
      />

      {tab === 'stats' ? (
        summaryQuery.isLoading ? (
          <p>{t('common.loading')}</p>
        ) : summaryQuery.error || !summaryQuery.data ? (
          <div className="note ko" role="alert">
            <span>{t('common.error')}</span>
            <button type="button" onClick={() => summaryQuery.refetch()}>
              {t('common.retry')}
            </button>
          </div>
        ) : (
          <>
            {/* Modèle 16/12 : une carte, quatre cellules séparées par un filet. */}
            <div className="cm-kpis">
              {(
                [
                  [String(summaryQuery.data.pendingCount), 'commission.kpi.pendingCount', 'commission.kpi.pendingCount.detail'],
                  [String(summaryQuery.data.overdue15dCount), 'commission.kpi.overdue15dCount', 'commission.kpi.overdue15dCount.detail'],
                  [String(summaryQuery.data.recoursFondesCount), 'commission.kpi.recoursFondesCount', 'commission.kpi.recoursFondesCount.detail'],
                  [String(summaryQuery.data.oppositionsFondeesCount), 'commission.kpi.oppositionsFondeesCount', 'commission.kpi.oppositionsFondeesCount.detail'],
                ] as const
              ).map(([value, label, detail]) => (
                <div key={label} className="cm-kpi">
                  <span className="cm-kpi-value">{value}</span>
                  <span className="cm-kpi-label">{t(label).replace('{days}', String(ART24_CONCILIATION_DAYS))}</span>
                  <span className="cm-kpi-detail">{t(detail)}</span>
                </div>
              ))}
            </div>
            <PhaseBreakdown counts={COMMISSION_CASE_STATUSES.map((s, i) => ({ status: s, label: t(`commission.status.${s}` as TranslationKey), count: phaseCounts[i]?.data?.total ?? 0 }))} />
          </>
        )
      ) : (
        <>
          {/* Retour client 2026-11-08 : filtre par phase et recherche, comme l'écran Dossiers. */}
          <div className="sheet list-filters">
            <SearchInput
              value={search}
              onChange={(v) => {
                setSearch(v);
                setPage(1);
              }}
              placeholder={t('commission.search.placeholder')}
            />
            <FilterSelect
              label={t('commission.filter.status')}
              value={status}
              onChange={(v) => {
                setStatus(v);
                setPage(1);
              }}
              options={[{ value: '', label: t('commission.filter.status.all') }, ...COMMISSION_CASE_STATUSES.map((s) => ({ value: s, label: t(`commission.status.${s}` as TranslationKey) }))]}
            />
          </div>

          <div className="sheet list-card cm-role">
            <div className="list-card-head">
              <h2 className="list-card-title">
                {t('commission.role.title')}
                <span className="list-count">{casesQuery.data?.total ?? 0}</span>
              </h2>
              <span className="cm-head-actions">
                <button
                  type="button"
                  className="lbtn lbtn-secondary"
                  disabled={pageRows.length === 0}
                  title={t('common.exportExcel.note')}
                  onClick={() =>
                    downloadCsv(
                      `role-commission-p${page}.csv`,
                      buildCsv(
                        ['affaire', 'reference', 'recours', 'reference_recours', 'n_dossier', 'compagnie_a', 'compagnie_b', 'enjeu', 'phase', 'saisine', 'seance_prevue'],
                        pageRows.map((r) => [r.id, r.reference, r.recoursId, r.recoursReference ?? '', r.claimRef ?? '', r.companyA, r.companyB, r.amount, r.status, r.createdAt, r.scheduledAt]),
                      ),
                    )
                  }
                >
                  <Download size={16} strokeWidth={2} aria-hidden="true" />
                  {t('common.exportExcel')}
                </button>
              </span>
            </div>
            <div>
              {casesQuery.isLoading ? (
                <p className="pad">{t('common.loading')}</p>
              ) : casesQuery.error ? (
                <div className="pad">
                  <div className="note ko" role="alert">
                    <span>{t('common.error')}</span>
                    <button type="button" onClick={() => casesQuery.refetch()}>
                      {t('common.retry')}
                    </button>
                  </div>
                </div>
              ) : (
                <Table
                  variant="list"
                  columns={columns}
                  rows={pageRows}
                  page={page}
                  total={casesQuery.data?.total ?? 0}
                  pageSize={PAGE_SIZE}
                  onPageChange={setPage}
                  onRowClick={(r) => router.push(`/commission/${r.id}`)}
                  getRowKey={(r) => r.id}
                />
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
