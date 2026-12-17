'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { CircleCheck, Undo2 } from 'lucide-react';
import { FolioHeader } from '@/components/FolioHeader';
import { CancelPaymentDialog, MarkPaidDialog } from '@/components/payments/PaymentDialogs';
import { formatDay, formatDzd } from '@/components/payments/format';
import { CellMain, CellSub } from '@/components/ui/Cell';
import { CoChip } from '@/components/ui/CoChip';
import { FilterSelect } from '@/components/ui/FilterSelect';
import { SearchInput } from '@/components/ui/SearchField';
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

/**
 * Délai restant (modèle de liste 16/12), calculé par le serveur : « 8 jours » sur « avant le JJ/MM/AAAA » ; en retard,
 * « En retard de N jours » en rouge ; payé : « — » (la date du paiement reste en infobulle).
 */
function DelayCell({ row }: { row: PaymentRow }) {
  const { t, locale } = useI18n();
  if (row.status === 'PAYE') {
    const paid = row.paidOn ? t('payments.delay.paidOn').replace('{date}', formatDay(row.paidOn, locale)) : undefined;
    return (
      <span className="py-none" title={paid}>
        —{paid ? <span className="sr-only"> {paid}</span> : null}
      </span>
    );
  }
  if (row.tone === 'INCONNU') return <CellMain className="is-date py-muted">{t('payments.delay.unknown')}</CellMain>;
  if (row.tone === 'RETARD') {
    const n = row.overdueDays ?? 0;
    return <CellMain className="is-date py-overdue">{(n === 1 ? t('payments.delay.lateOne') : t('payments.delay.late')).replace('{n}', String(n))}</CellMain>;
  }
  const n = row.remainingDays ?? 0;
  return (
    <>
      <CellMain className="is-date">{n === 0 ? t('payments.delay.today') : (n === 1 ? t('payments.delay.dayOne') : t('payments.delay.days')).replace('{n}', String(n))}</CellMain>
      {row.dueOn ? <CellSub>{t('payments.delay.before').replace('{date}', formatDay(row.dueOn, locale))}</CellSub> : null}
    </>
  );
}

/** « Décembre 2026 » : mois en cours (jour du serveur, à Alger), première lettre en capitale. */
function monthLabel(today: string, locale: string): string {
  const d = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  const label = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
  return label.charAt(0).toLocaleUpperCase(locale) + label.slice(1);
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
    // Modèle de liste 16/12 : « Tous » sans compteur.
    if (!counters || f === 'TOUS') return label;
    const n = f === 'NON_PAYE' ? counters.unpaid : f === 'EN_RETARD' ? counters.overdue : counters.paid;
    return `${label} (${n})`;
  };

  const actionColumn: Column<PaymentRow> = {
    key: 'action',
    header: t('payments.col.action'),
    headerHidden: true,
    align: 'right',
    // « Marquer payé » : bouton secondaire, absent d'une ligne payée (où reste « Annuler le paiement »).
    render: (r) =>
      !r.canRecord ? null : r.status === 'PAYE' ? (
        <button type="button" className="py-btn" onClick={() => setCancelling(r)} aria-label={`${t('payments.action.cancel')} ${r.claimRef ?? ''}`}>
          <Undo2 size={16} aria-hidden="true" />
          {t('payments.action.cancel')}
        </button>
      ) : (
        <button type="button" className="py-btn py-btn-pay" onClick={() => setPaying(r)} aria-label={`${t('payments.action.markPaid')} ${r.claimRef ?? ''}`}>
          <CircleCheck size={16} aria-hidden="true" />
          {t('payments.action.markPaid')}
        </button>
      ),
  };

  const columns: Column<PaymentRow>[] = [
    { key: 'settledOn', header: t('payments.col.settledAt'), render: (r) => <CellMain className="is-date">{formatDay(r.settledOn, locale)}</CellMain> },
    {
      key: 'claimRef',
      header: t('payments.col.claim'),
      render: (r) => (
        <Link className="py-link" href={`/dossiers/${encodeURIComponent(r.claimId)}`}>
          {r.claimRef ?? r.recoursReference}
        </Link>
      ),
    },
    {
      key: 'client',
      header: t('payments.col.client'),
      render: (r) =>
        r.clientName ? (
          <CellMain className="is-date py-client">{r.clientName}</CellMain>
        ) : (
          <CellMain className="is-date py-muted">{t('payments.client.unknown')}</CellMain>
        ),
    },
    ...(!companyRole ? [{ key: 'company', header: t('payments.col.company'), render: (r: PaymentRow) => <CoChip code={r.company} /> }] : []),
    { key: 'amount', header: t('payments.col.amount'), align: 'right', render: (r) => <CellMain className="py-amount">{formatDzd(r.amount, locale)}</CellMain> },
    {
      key: 'status',
      header: t('payments.col.status'),
      render: (r) =>
        r.status === 'PAYE' ? (
          <Tag tone="ok">{t('payments.status.PAYE')}</Tag>
        ) : r.tone === 'RETARD' ? (
          <Tag tone="ko">{t('payments.status.EN_RETARD')}</Tag>
        ) : (
          <Tag tone="warn">{t('payments.status.NON_PAYE')}</Tag>
        ),
    },
    { key: 'delay', header: t('payments.col.delay'), render: (r) => <DelayCell row={r} /> },
    ...(canRecordPayments ? [actionColumn] : []),
  ];

  return (
    <div className="py-screen list-screen">
      <FolioHeader title={t('payments.title')} subtitle={t('payments.subtitle')} />
      {companyRole && !canRecordPayments ? (
        <p className="note py-readonly" role="status">
          {t('payments.readOnly.agency')}
        </p>
      ) : null}

      {counters ? (
        <div className="list-kpis">
          <ListKpi value={counters.unpaid} label={t('payments.kpi.toPay')} detail={t('payments.kpi.toPay.detail').replace('{amount}', formatDzd(counters.unpaidAmount, locale))} />
          <ListKpi value={counters.overdue} label={t('payments.kpi.overdue')} detail={t('payments.kpi.overdue.detail')} />
          <ListKpi value={counters.dueSoon} label={t('payments.kpi.dueSoon')} detail={t('payments.kpi.dueSoon.detail')} />
          <ListKpi value={counters.paidThisMonth} label={t('payments.kpi.paidMonth')} detail={monthLabel(today, locale)} />
        </div>
      ) : null}

      <div className="sheet list-filters">
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder={t('payments.search.placeholder')}
          />
          <FilterSelect
            label={t('payments.filter.status')}
            value={filter}
            onChange={(v) => {
              setFilter(v as Filter);
              setPage(1);
            }}
            options={FILTERS.map((f) => ({ value: f, label: filterLabel(f) }))}
          />
      </div>

      <div className="sheet list-card">
        <div className="list-card-head">
          <h2 className="list-card-title">
            {t('payments.list.title')}
            {data ? <span className="list-count">{data.total.toLocaleString(locale)}</span> : null}
          </h2>
        </div>
        <div>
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
              variant="list"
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

/** Carte de synthèse du modèle de liste (16/12) : valeur, libellé, ligne de détail. */
function ListKpi({ value, label, detail }: { value: number; label: string; detail?: string }) {
  const { locale } = useI18n();
  return (
    <div className="list-kpi">
      <span className="list-kpi-value">{value.toLocaleString(locale)}</span>
      <span className="list-kpi-label">{label}</span>
      {detail ? <span className="list-kpi-detail">{detail}</span> : null}
    </div>
  );
}
