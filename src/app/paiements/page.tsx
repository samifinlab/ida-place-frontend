'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { CircleCheck, Timer, TriangleAlert, Undo2 } from 'lucide-react';
import { FolioHeader } from '@/components/FolioHeader';
import { CancelPaymentDialog, MarkPaidDialog } from '@/components/payments/PaymentDialogs';
import { formatDay, formatDzd } from '@/components/payments/format';
import { LabeledSelect } from '@/components/referential/fields';
import { CoChip } from '@/components/ui/CoChip';
import { Kpi, KpiRow } from '@/components/ui/Kpi';
import { SearchField } from '@/components/ui/SearchField';
import { Column, Table } from '@/components/ui/Table';
import { Tag } from '@/components/ui/Tag';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { AGENCY_ROLE, isCompanyRole } from '@/lib/auth/roles';
import { PaymentList, PaymentRow } from '@/lib/types';

const PAGE_SIZE = 6; // pagination fixe 6/p — A.5
const FILTERS = ['TOUS', 'NON_PAYE', 'EN_RETARD', 'PAYE'] as const;
type Filter = (typeof FILTERS)[number];

/** Délai restant / retard / payé le — calculé par le serveur ; texte + icône, jamais la seule couleur. */
function DelayCell({ row }: { row: PaymentRow }) {
  const { t, locale } = useI18n();
  if (row.status === 'PAYE') {
    return (
      <span className="py-paid">
        {t('payments.delay.paidOn').replace('{date}', formatDay(row.paidOn, locale))}
        {row.paidLateDays ? <span className="py-paid-late"> {t('payments.delay.paidLate').replace('{n}', String(row.paidLateDays))}</span> : null}
      </span>
    );
  }
  if (row.tone === 'INCONNU') return <Tag tone="a">{t('payments.delay.unknown')}</Tag>;
  if (row.tone === 'RETARD') {
    return (
      <Tag tone="ko">
        <TriangleAlert size={12} aria-hidden="true" />
        {row.overdueDays} {t('exchanges.countdown.overdue')}
      </Tag>
    );
  }
  if (row.remainingDays === 0) {
    return (
      <Tag tone="warn">
        <TriangleAlert size={12} aria-hidden="true" />
        {t('payments.delay.today')}
      </Tag>
    );
  }
  return (
    <Tag tone={row.tone === 'BIENTOT' ? 'warn' : 'a'}>
      {row.tone === 'BIENTOT' ? <TriangleAlert size={12} aria-hidden="true" /> : <Timer size={12} aria-hidden="true" />}
      {row.remainingDays} {t('exchanges.countdown.remaining')}
    </Tag>
  );
}

/**
 * Suivi du paiement des assurés (retour client 2026-11-11, avis des experts métier et UI/UX).
 * Une ligne par dossier RÉGLÉ : date de règlement, n° de dossier, assuré, montant du recours,
 * état du paiement, délai de 10 jours calendaires (puis jours de retard), et l'action
 * « Marquer payé » avec la date effective. Retour client 29/11 : enregistrer ou annuler un paiement est le
 * privilège de l'AGENCE (celle qui a déclaré le dossier) ; le correspondant IDA (compagnie mère) et la place
 * consultent seulement, sans colonne « Action » (le serveur refuse aussi : 403 `PAIEMENT_RESERVE_AGENCE`).
 * Les retards sont en rouge (liseré + fond teinté + badge « N j de retard »).
 */
export default function PaiementsPage() {
  const { t, locale } = useI18n();
  const { me } = useAuth();
  const companyRole = isCompanyRole(me?.role);
  /** Seule l'agence enregistre ou annule un paiement ; `canRecord` (serveur) affine ligne à ligne. */
  const canRecordPayments = me?.role === AGENCY_ROLE;
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<Filter>('TOUS');
  const [search, setSearch] = useState('');
  const [paying, setPaying] = useState<PaymentRow | null>(null);
  const [cancelling, setCancelling] = useState<PaymentRow | null>(null);

  const query = useQuery({
    queryKey: ['payments', 'list', page, filter, search],
    queryFn: () => apiGet<PaymentList>('/payments', { page, pageSize: PAGE_SIZE, status: filter, q: search.trim() || undefined }),
  });
  const data = query.data;
  const counters = data?.counters;
  const today = data?.today ?? new Date().toISOString().slice(0, 10);

  const filterLabel = (f: Filter): string => {
    const label = t(`payments.filter.${f}` as TranslationKey);
    if (!counters) return label;
    const n = f === 'TOUS' ? counters.total : f === 'NON_PAYE' ? counters.unpaid : f === 'EN_RETARD' ? counters.overdue : counters.paid;
    return `${label} (${n})`;
  };

  const actionColumn: Column<PaymentRow> = {
    key: 'action',
    header: t('payments.col.action'),
    align: 'center',
    render: (r) =>
      !r.canRecord ? null : r.status === 'PAYE' ? (
        <button type="button" className="btn-outline py-action" onClick={() => setCancelling(r)} aria-label={`${t('payments.action.cancel')} ${r.claimRef ?? ''}`}>
          <Undo2 size={14} aria-hidden="true" />
          {t('payments.action.cancel')}
        </button>
      ) : (
        <button type="button" className="btn-primary py-action" onClick={() => setPaying(r)} aria-label={`${t('payments.action.markPaid')} ${r.claimRef ?? ''}`}>
          <CircleCheck size={14} aria-hidden="true" />
          {t('payments.action.markPaid')}
        </button>
      ),
  };

  const columns: Column<PaymentRow>[] = [
    { key: 'settledOn', header: t('payments.col.settledAt'), render: (r) => <span className="mono">{formatDay(r.settledOn, locale)}</span> },
    {
      key: 'claimRef',
      header: t('payments.col.claim'),
      render: (r) => (
        <Link className="mono py-link" href={`/dossiers/${encodeURIComponent(r.claimId)}`}>
          {r.claimRef ?? r.recoursReference}
        </Link>
      ),
    },
    {
      key: 'client',
      header: t('payments.col.client'),
      render: (r) => (r.clientName ? <span className="py-client" title={r.clientName}>{r.clientName}</span> : <span className="muted">{t('payments.client.unknown')}</span>),
    },
    ...(!companyRole ? [{ key: 'company', header: t('payments.col.company'), render: (r: PaymentRow) => <CoChip code={r.company} /> }] : []),
    { key: 'amount', header: t('payments.col.amount'), align: 'right', render: (r) => <span className="mono">{formatDzd(r.amount, locale)}</span> },
    {
      key: 'status',
      header: t('payments.col.status'),
      align: 'center',
      render: (r) => <Tag tone={r.status === 'PAYE' ? 'ok' : r.tone === 'RETARD' ? 'ko' : 'warn'}>{t(`payments.status.${r.status}` as TranslationKey)}</Tag>,
    },
    { key: 'delay', header: t('payments.col.delay'), align: 'center', render: (r) => <DelayCell row={r} /> },
    ...(canRecordPayments ? [actionColumn] : []),
  ];

  return (
    <div className="py-screen">
      <FolioHeader title={t('payments.title')} subtitle={t('payments.subtitle')} />
      {companyRole && !canRecordPayments ? (
        <p className="note py-readonly" role="status">
          {t('payments.readOnly.agency')}
        </p>
      ) : null}

      {counters ? (
        <KpiRow>
          <Kpi value={String(counters.unpaid)} label={t('payments.kpi.toPay')} extra={formatDzd(counters.unpaidAmount, locale)} />
          <Kpi value={String(counters.overdue)} label={t('payments.kpi.overdue')} />
          <Kpi value={String(counters.dueSoon)} label={t('payments.kpi.dueSoon')} />
          <Kpi value={String(counters.paidThisMonth)} label={t('payments.kpi.paidMonth')} />
        </KpiRow>
      ) : null}

      <div className="sheet">
        <div className="sheet-body py-toolbar">
          <SearchField
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder={t('payments.search.placeholder')}
          />
          <div style={{ minWidth: 220 }}>
            <LabeledSelect
              label={t('payments.filter.status')}
              value={filter}
              onChange={(v) => {
                setFilter(v as Filter);
                setPage(1);
              }}
              options={FILTERS.map((f) => ({ value: f, label: filterLabel(f) }))}
            />
          </div>
        </div>
      </div>

      <div className="sheet" style={{ marginTop: 'var(--s-3)' }}>
        <div className="sheet-body flush">
          {query.isLoading ? (
            <p className="pad">{t('common.loading')}</p>
          ) : query.error || !data ? (
            <div className="note ko pad" role="alert">
              <span>{t('common.error')}</span>
              <button type="button" onClick={() => query.refetch()}>
                {t('common.retry')}
              </button>
            </div>
          ) : (
            <Table
              columns={columns}
              rows={data.items}
              page={page}
              total={data.total}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
              getRowKey={(r) => r.recoursId}
              getRowClassName={(r) => (r.status === 'NON_PAYE' && r.tone === 'RETARD' ? 'py-late' : undefined)}
              emptyLabel={search.trim() ? t('payments.empty.search') : filter === 'PAYE' ? t('payments.empty.paid') : t('payments.empty.unpaid')}
            />
          )}
        </div>
      </div>

      <MarkPaidDialog row={paying} today={today} onClose={() => setPaying(null)} />
      <CancelPaymentDialog row={cancelling} onClose={() => setCancelling(null)} />
    </div>
  );
}
