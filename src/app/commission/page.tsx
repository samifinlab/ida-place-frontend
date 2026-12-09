'use client';

import { useQuery, useQueries } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { ConciliationCell, PhaseTag, formatDzd, shortRef } from '@/components/commission/commission-shared';
import { LabeledSelect } from '@/components/referential/fields';
import { CoChip } from '@/components/ui/CoChip';
import { Kpi, KpiRow } from '@/components/ui/Kpi';
import { SearchField } from '@/components/ui/SearchField';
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
  CompanyView,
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

  /** Noms/couleurs réels des compagnies (SEC-26/SEC-50). */
  const companiesQuery = useQuery({
    queryKey: ['referential', 'companies', 'all'],
    queryFn: () => apiGet<Paginated<CompanyView>>('/referential/companies', { page: 1, pageSize: 100 }),
  });
  const companyByCode = useMemo(() => new Map((companiesQuery.data?.items ?? []).map((c) => [c.code, c])), [companiesQuery.data]);

  const columns: Column<CommissionCase>[] = useMemo(
    () => [
      {
        key: 'case',
        header: t('commission.col.case'),
        render: (r) => (
          <span className="cm-ref">
            <span className="mono" title={r.id}>
              {r.reference}
            </span>
            <span className="mono cm-ref-sub" title={r.recoursId}>
              {r.recoursReference ?? shortRef(r.recoursId)}
            </span>
          </span>
        ),
      },
      // Retour client 2026-11-08 : n° de dossier métier (n° e-constat) de l'affaire.
      {
        key: 'claim',
        header: t('commission.col.claim'),
        render: (r) => (
          <span className="mono" title={r.claimId}>
            {r.claimRef ?? shortRef(r.claimId)}
          </span>
        ),
      },
      {
        key: 'parties',
        header: t('commission.col.parties'),
        render: (r) => (
          <span className="cm-parties">
            <CoChip code={r.companyA} color={companyByCode.get(r.companyA)?.color} name={companyByCode.get(r.companyA)?.name} />
            <span aria-hidden="true">/</span>
            <CoChip code={r.companyB} color={companyByCode.get(r.companyB)?.color} name={companyByCode.get(r.companyB)?.name} />
          </span>
        ),
      },
      { key: 'amount', header: t('commission.col.amount'), render: (r) => <span className="mono cm-amount">{formatDzd(r.amount, locale)}</span> },
      { key: 'status', header: t('commission.col.status'), render: (r) => <PhaseTag status={r.status} label={t(`commission.status.${r.status}` as TranslationKey)} /> },
      { key: 'conciliation', header: t('commission.col.conciliation'), render: (r) => <ConciliationCell row={r} t={t} locale={locale} /> },
    ],
    [t, locale, companyByCode],
  );

  return (
    <div className="cm-screen">
      <FolioHeader title={t('commission.title')} />

      <Tabs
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
            <KpiRow>
              <Kpi value={summaryQuery.data.pendingCount} label={t('commission.kpi.pendingCount')} />
              <Kpi value={summaryQuery.data.overdue15dCount} label={t('commission.kpi.overdue15dCount')} />
              <Kpi value={summaryQuery.data.recoursFondesCount} label={t('commission.kpi.recoursFondesCount')} />
              <Kpi value={summaryQuery.data.oppositionsFondeesCount} label={t('commission.kpi.oppositionsFondeesCount')} />
            </KpiRow>
            <div className="sheet" style={{ marginTop: 'var(--s-3)' }}>
              <div className="sheet-head">
                <span>{t('commission.stats.byPhase')}</span>
              </div>
              <div className="sheet-body">
                <KpiRow>
                  {COMMISSION_CASE_STATUSES.map((s, i) => (
                    <Kpi key={s} value={phaseCounts[i]?.data?.total ?? ''} label={t(`commission.status.${s}` as TranslationKey)} />
                  ))}
                </KpiRow>
              </div>
            </div>
          </>
        )
      ) : (
        <>
          {/* Retour client 2026-11-08 : filtre par phase et recherche, comme l'écran Dossiers. */}
          <div className="sheet">
            <div className="sheet-body" style={{ display: 'flex', gap: 'var(--s-3)', flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <SearchField
                value={search}
                onChange={(v) => {
                  setSearch(v);
                  setPage(1);
                }}
                placeholder={t('commission.search.placeholder')}
              />
              <div style={{ minWidth: 200 }}>
                <LabeledSelect
                  label={t('commission.filter.status')}
                  value={status}
                  onChange={(v) => {
                    setStatus(v);
                    setPage(1);
                  }}
                  options={[{ value: '', label: t('commission.filter.status.all') }, ...COMMISSION_CASE_STATUSES.map((s) => ({ value: s, label: t(`commission.status.${s}` as TranslationKey) }))]}
                />
              </div>
            </div>
          </div>

          <div className="sheet cm-role" style={{ marginTop: 'var(--s-3)' }}>
            <div className="sheet-head">
              <span>{t('commission.role.title')}</span>
              <span className="cm-head-actions">
                <button
                  type="button"
                  className="cm-ghost"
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
                  <Download size={15} strokeWidth={2} aria-hidden="true" />
                  {t('common.exportExcel')}
                </button>
              </span>
            </div>
            <div className="sheet-body flush">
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
