'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { PlaceOnlyGuard } from '@/components/PlaceOnlyGuard';
import { CoChip } from '@/components/ui/CoChip';
import { Kpi, KpiRow } from '@/components/ui/Kpi';
import { Table, Column } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { Tag, TagTone } from '@/components/ui/Tag';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet, apiPath, apiPost } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import { useAuth } from '@/lib/auth-context';
import { useApiErrorMessage } from '@/lib/error-message';
import { invalidateRecoursDependents } from '@/lib/recours-dependents';
import {
  CANCELLATION_REQUEST_STATUSES,
  CancellationBlocking,
  CancellationRequestStatus,
  CancellationRequestView,
  CancellationTargets,
  Paginated,
} from '@/lib/types';
import { formatDateTime } from '@/lib/date-format';

const PAGE_SIZE = 6; // pagination fixe 6/p — A.5

const STATUS_TONE: Record<CancellationRequestStatus, TagTone> = { A_APPROUVER: 'warn', APPLIQUEE: 'ok', REJETEE: 'ko' };

type StatusFilter = '' | CancellationRequestStatus;

function formatAt(iso: string | undefined, _locale?: string): string {
  return formatDateTime(iso);
}

/** Élément(s) annulé(s) : n° e-constat des dossiers et références des recours (historique). */
function targetLabel(r: CancellationRequestView): string {
  const claims = (r.report?.claimRefs ?? []).map((c) => c.numEconstat || c.id.slice(0, 8));
  const recours = r.report?.recours ?? [];
  const all = [...claims, ...recours];
  return all.join(' · ');
}

/** Motif lisible : texte saisi pour une annulation directe, sinon motif de la liste fermée (ancien circuit). */
function reasonOf(r: CancellationRequestView, t: (k: TranslationKey) => string): string {
  if (r.motif === 'ANNULATION_DIRECTE') return r.note ?? '';
  return t(`cancellations.motif.${r.motif}` as TranslationKey);
}

/**
 * Blocages joints à un 409 `ANNULATION_BLOQUEE` — lus dans `details` s'ils y figurent (le
 * filtre d'erreurs du back ne relaie aujourd'hui que `{code, message, details}`) ; sinon la
 * fiche relue (`GET /cancellations/:id`, aperçu recalculé) les affiche.
 */
function blockingOf(err: unknown): CancellationBlocking[] | undefined {
  if (!(err instanceof ApiError) || err.code !== 'ANNULATION_BLOQUEE') return undefined;
  const d = err.details as { blocking?: unknown } | unknown[] | undefined;
  const list = Array.isArray(d) ? d : d && typeof d === 'object' && Array.isArray((d as { blocking?: unknown }).blocking) ? (d as { blocking: unknown[] }).blocking : undefined;
  return list?.filter((b): b is CancellationBlocking => !!b && typeof b === 'object' && typeof (b as CancellationBlocking).code === 'string');
}

/**
 * Écran « Annulations » — depuis les retours client du 22/11, HISTORIQUE des annulations : élément
 * annulé, personne qui l'a annulé, date et motif. On annule désormais en une étape depuis la liste
 * des dossiers ou le registre des recours (`DirectCancelDialog`). Les demandes de l'ancien circuit à
 * quatre yeux (incident 2026-11-09) restent consultables, et celles encore en attente se tranchent
 * ici. Rien n'est jamais supprimé : chaque élément reste lisible, marqué `ANNULE`.
 */
export default function AnnulationsPage() {
  return (
    <PlaceOnlyGuard titleKey="cancellations.title">
      <AnnulationsContent />
    </PlaceOnlyGuard>
  );
}

function AnnulationsContent() {
  const { t, locale } = useI18n();
  const { hasPrivilege } = useAuth();
  const canPropose = hasPrivilege('cancelPropose');
  const canApprove = hasPrivilege('cancelApprove');

  const [status, setStatus] = useState<StatusFilter>('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ['cancellations', 'list', status, page],
    queryFn: () => apiGet<Paginated<CancellationRequestView>>('/cancellations', { status: status || undefined, page, pageSize: PAGE_SIZE }),
    enabled: canPropose || canApprove,
  });

  if (!canPropose && !canApprove) {
    return (
      <>
        <FolioHeader badge={t('placeOnly.badge')} title={t('cancellations.title')} />
        <div className="note warn" role="status">
          <span>{t('cancellations.forbidden')}</span>
        </div>
      </>
    );
  }

  // Retours client 2026-11-22 : l'onglet devient l'historique — élément annulé, qui l'a annulé, quand, et le motif.
  const columns: Column<CancellationRequestView>[] = [
    { key: 'reference', header: t('cancellations.col.reference'), render: (r) => <span className="mono">{r.reference}</span> },
    { key: 'target', header: t('cancellations.col.target'), render: (r) => <span className="mono">{targetLabel(r)}</span> },
    { key: 'reason', header: t('cancellations.col.reason'), render: (r) => reasonOf(r, t) },
    { key: 'status', header: t('cancellations.col.status'), render: (r) => <Tag tone={STATUS_TONE[r.status] ?? 'a'}>{t(`cancellations.status.${r.status}` as TranslationKey)}</Tag> },
    { key: 'cancelledBy', header: t('cancellations.col.cancelledBy'), render: (r) => (r.status === 'APPLIQUEE' ? r.decidedBy ?? r.proposedBy : r.proposedBy) },
    { key: 'cancelledAt', header: t('cancellations.col.cancelledAt'), render: (r) => formatAt(r.decidedAt ?? r.proposedAt, locale) },
  ];

  return (
    <div className="cm-screen">
      <FolioHeader title={t('cancellations.title')} />

      <p className="note warn" role="note" style={{ marginBottom: 'var(--s-3)' }}>
        <span>{t('cancellations.intro')}</span>
      </p>

      <Tabs
        items={[{ key: '', label: t('cancellations.filter.all') }, ...CANCELLATION_REQUEST_STATUSES.map((s) => ({ key: s, label: t(`cancellations.status.${s}` as TranslationKey) }))]}
        activeKey={status}
        onChange={(k) => {
          setStatus(k as StatusFilter);
          setPage(1);
        }}
      />

      <div className="sheet">
        <div className="sheet-head">
          <span>
            {t('cancellations.list.title')}
            {listQuery.data ? ` (${listQuery.data.total})` : ''}
          </span>
        </div>
        <div className="sheet-body flush">
          {listQuery.isLoading ? (
            <p className="pad">{t('common.loading')}</p>
          ) : listQuery.error || !listQuery.data ? (
            <div className="pad">
              <div className="note ko" role="alert">
                <span>{t('common.error')}</span>
                <button type="button" onClick={() => listQuery.refetch()}>
                  {t('common.retry')}
                </button>
              </div>
            </div>
          ) : (
            <Table
              columns={columns}
              rows={listQuery.data.items}
              page={page}
              total={listQuery.data.total}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
              onRowClick={(r) => setSelectedId(r.id)}
              getRowKey={(r) => r.id}
              selectedKey={selectedId ?? undefined}
            />
          )}
        </div>
      </div>

      {selectedId ? <CancellationDetail key={selectedId} id={selectedId} /> : null}
    </div>
  );
}

/** Compteurs et éléments visés (aperçu d'une proposition ou d'une demande en attente). */
function TargetsView({ targets }: { targets: CancellationTargets }) {
  const { t } = useI18n();
  const [claimsPage, setClaimsPage] = useState(1);
  const [recoursPage, setRecoursPage] = useState(1);

  const claimColumns: Column<CancellationTargets['claims'][number]>[] = [
    { key: 'numEconstat', header: t('cancellations.targets.col.claim'), render: (c) => <span className="mono" title={c.id}>{c.numEconstat || c.id}</span> },
    { key: 'company', header: t('cancellations.targets.col.company'), render: (c) => <CoChip code={c.company} /> },
    { key: 'state', header: t('cancellations.targets.col.state'), render: (c) => t(`dossiers.state.${c.state}` as TranslationKey) },
  ];
  const recoursColumns: Column<CancellationTargets['recours'][number]>[] = [
    { key: 'reference', header: t('cancellations.targets.col.recours'), render: (r) => <span className="mono" title={r.id}>{r.reference}</span> },
    { key: 'fromState', header: t('cancellations.targets.col.state'), render: (r) => t(`exchanges.state.${r.fromState}` as TranslationKey) },
    { key: 'keptRef', header: t('cancellations.targets.col.keptRef'), render: (r) => <span className="mono">{r.keptRef ?? ''}</span> },
    { key: 'claimCancelled', header: t('cancellations.targets.col.claimCancelled'), render: (r) => (r.claimCancelled ? t('common.yes') : t('common.no')) },
  ];

  return (
    <div style={{ marginTop: 'var(--s-3)' }}>
      <KpiRow>
        <Kpi value={targets.claims.length} label={t('cancellations.targets.claims')} />
        <Kpi value={targets.recours.length} label={t('cancellations.targets.recours')} />
        <Kpi value={targets.matchItems} label={t('cancellations.targets.matchItems')} />
        <Kpi value={targets.fraudCases} label={t('cancellations.targets.fraudCases')} />
      </KpiRow>
      {targets.claims.length > 0 ? (
        <div style={{ marginTop: 'var(--s-3)' }}>
          <Table columns={claimColumns} rows={targets.claims.slice((claimsPage - 1) * PAGE_SIZE, claimsPage * PAGE_SIZE)} page={claimsPage} total={targets.claims.length} pageSize={PAGE_SIZE} onPageChange={setClaimsPage} getRowKey={(c) => c.id} />
        </div>
      ) : null}
      {targets.recours.length > 0 ? (
        <div style={{ marginTop: 'var(--s-3)' }}>
          <Table columns={recoursColumns} rows={targets.recours.slice((recoursPage - 1) * PAGE_SIZE, recoursPage * PAGE_SIZE)} page={recoursPage} total={targets.recours.length} pageSize={PAGE_SIZE} onPageChange={setRecoursPage} getRowKey={(r) => r.id} />
        </div>
      ) : null}
    </div>
  );
}

function BlockingList({ blocking }: { blocking: CancellationBlocking[] | undefined }) {
  const { t } = useI18n();
  if (!blocking) return null;
  if (blocking.length === 0) {
    return (
      <p className="note ok" role="status" style={{ marginTop: 'var(--s-3)' }}>
        <span>{t('cancellations.blocking.none')}</span>
      </p>
    );
  }
  return (
    <div className="note ko" role="alert" style={{ marginTop: 'var(--s-3)' }}>
      <div>
        <strong style={{ display: 'block', marginBottom: 4 }}>
          {t('cancellations.blocking.title')} ({blocking.length})
        </strong>
        <ul style={{ margin: 0, paddingInlineStart: 18 }}>
          {blocking.map((b, i) => (
            <li key={`${b.code}-${i}`}>
              <span className="mono">{b.code}</span> : {b.message}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Fiche d'une demande : aperçu (en attente) ou compte rendu (appliquée), décision à quatre yeux. */
function CancellationDetail({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const { me, hasPrivilege } = useAuth();
  const { toast } = useToast();
  const errorMessage = useApiErrorMessage();
  const queryClient = useQueryClient();
  const [rejectReason, setRejectReason] = useState('');
  const [errorBlocking, setErrorBlocking] = useState<CancellationBlocking[] | undefined>(undefined);

  const detailQuery = useQuery({
    queryKey: ['cancellations', 'detail', id],
    queryFn: () => apiGet<CancellationRequestView>(apiPath`/cancellations/${id}`),
  });
  const d = detailQuery.data;

  useEffect(() => setErrorBlocking(undefined), [d?.blocking]);

  function decided(key: TranslationKey) {
    void queryClient.invalidateQueries({ queryKey: ['cancellations'] });
    // Dossiers, recours, lignes d'appariement, commission, tableaux et alertes fraude suivent l'annulation.
    invalidateRecoursDependents(queryClient);
    void queryClient.invalidateQueries({ queryKey: ['fraud'] });
    toast(t(key), 'ok');
  }

  const approve = useMutation({
    mutationFn: () => apiPost<CancellationRequestView>(apiPath`/cancellations/${id}/approve`, {}),
    onSuccess: () => decided('cancellations.toast.approved'),
    onError: (err: unknown) => {
      toast(errorMessage(err, t('cancellations.toast.decideError')), 'ko');
      const blocking = blockingOf(err);
      if (err instanceof ApiError && err.code === 'ANNULATION_BLOQUEE') {
        setErrorBlocking(blocking && blocking.length > 0 ? blocking : undefined);
        // L'aperçu recalculé sur l'état réel porte la liste des blocages.
        void detailQuery.refetch();
      }
    },
  });
  const reject = useMutation({
    mutationFn: () => apiPost<CancellationRequestView>(apiPath`/cancellations/${id}/reject`, { reason: rejectReason.trim() }),
    onSuccess: () => {
      setRejectReason('');
      decided('cancellations.toast.rejected');
    },
    onError: (err: unknown) => toast(errorMessage(err, t('cancellations.toast.decideError')), 'ko'),
  });

  // Quatre yeux : la personne qui a proposé ne décide pas (le back refuse de toute façon, 409 FOUR_EYES).
  const isProposer = !!d && !!me && me.user.name === d.proposedBy;
  const canDecide = hasPrivilege('cancelApprove') && !!d && d.status === 'A_APPROUVER' && !isProposer;
  const blocking = errorBlocking ?? d?.blocking;
  const direct = d?.motif === 'ANNULATION_DIRECTE';

  return (
    <div className="sheet cm-detail" style={{ marginTop: 'var(--s-3)' }}>
      <div className="sheet-head">
        <span>
          {t('cancellations.detail.title')} {d ? <span className="mono">{d.reference}</span> : null}
        </span>
        {d ? <Tag tone={STATUS_TONE[d.status] ?? 'a'}>{t(`cancellations.status.${d.status}` as TranslationKey)}</Tag> : null}
      </div>
      <div className="sheet-body">
        {detailQuery.isLoading ? (
          <p className="muted">{t('common.loading')}</p>
        ) : !d ? (
          <div className="note ko" role="alert">
            <span>{t('common.error')}</span>
            <button type="button" onClick={() => detailQuery.refetch()}>
              {t('common.retry')}
            </button>
          </div>
        ) : (
          <>
            <dl className="cm-dl">
              <Field label={t('cancellations.col.motif')}>{reasonOf(d, t)}</Field>
              {d.report?.claims || d.report?.recours.length ? (
                <Field label={t('cancellations.col.target')}>
                  <span className="mono">{targetLabel(d)}</span>
                </Field>
              ) : null}
              {direct ? null : (
                <Field label={t('cancellations.col.decisionRef')}>
                  <span className="mono">{d.decisionRef}</span>
                </Field>
              )}
              <Field label={t('cancellations.col.proposedBy')}>
                {d.proposedBy} · {formatAt(d.proposedAt, locale)}
              </Field>
              {d.decidedBy ? (
                <Field label={t('cancellations.detail.decidedBy')}>
                  {d.decidedBy} · {formatAt(d.decidedAt, locale)}
                </Field>
              ) : null}
              {d.note && !direct ? <Field label={t('cancellations.form.note')}>{d.note}</Field> : null}
              {d.archiveSha256 ? (
                <Field label={t('cancellations.detail.archive')}>
                  <span className="mono" style={{ wordBreak: 'break-all' }}>
                    {d.archiveSha256}
                  </span>
                </Field>
              ) : null}
            </dl>

            {d.status === 'REJETEE' && d.rejectReason ? (
              <p className="note ko">
                <span>
                  <strong>{t('cancellations.detail.rejectReason')}</strong> : {d.rejectReason}
                </span>
              </p>
            ) : null}

            {d.status === 'APPLIQUEE' && d.report ? (
              <section aria-label={t('cancellations.report.title')}>
                <h3>{t('cancellations.report.title')}</h3>
                <KpiRow>
                  <Kpi value={d.report.claims} label={t('cancellations.targets.claims')} />
                  <Kpi value={d.report.recours.length} label={t('cancellations.targets.recours')} />
                  <Kpi value={d.report.matchItems} label={t('cancellations.targets.matchItems')} />
                  <Kpi value={d.report.fraudCases} label={t('cancellations.targets.fraudCases')} />
                  <Kpi value={d.report.claimsRestored} label={t('cancellations.report.claimsRestored')} />
                </KpiRow>
                {d.report.recours.length > 0 ? (
                  <p className="cm-hint" style={{ marginTop: 'var(--s-2)' }}>
                    {t('cancellations.targets.recours')} : <span className="mono">{d.report.recours.join(' · ')}</span>
                  </p>
                ) : null}
                <p className="note ok" style={{ marginTop: 'var(--s-2)' }}>
                  <span>{t('cancellations.report.nothingDeleted')}</span>
                </p>
              </section>
            ) : null}

            {d.status === 'A_APPROUVER' ? (
              <section aria-label={t('cancellations.preview.title')}>
                <h3>{t('cancellations.preview.title')}</h3>
                {d.targets ? <TargetsView targets={d.targets} /> : null}
                <BlockingList blocking={blocking} />

                {canDecide ? (
                  <div className="cm-box" style={{ marginTop: 'var(--s-3)' }}>
                    <p className="note warn">
                      <span>{t('cancellations.approve.notice')}</span>
                    </p>
                    <div className="cm-actions">
                      <button type="button" className="btn-primary" disabled={approve.isPending || (blocking?.length ?? 0) > 0} onClick={() => approve.mutate()}>
                        {t('cancellations.approve')}
                      </button>
                    </div>
                    <div className="cm-form">
                      <label htmlFor="cancel-reject-reason">{t('cancellations.reject.reason')}</label>
                      <textarea id="cancel-reject-reason" rows={2} maxLength={2000} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
                    </div>
                    <div className="cm-actions">
                      <button type="button" className="btn-outline" disabled={!rejectReason.trim() || reject.isPending} onClick={() => reject.mutate()}>
                        {t('cancellations.reject')}
                      </button>
                    </div>
                  </div>
                ) : isProposer && hasPrivilege('cancelApprove') ? (
                  <p className="cm-hint" style={{ marginTop: 'var(--s-3)' }}>
                    {t('cancellations.fourEyes.proposer')}
                  </p>
                ) : !hasPrivilege('cancelApprove') ? (
                  <p className="cm-hint" style={{ marginTop: 'var(--s-3)' }}>
                    {t('cancellations.awaitingApproval')}
                  </p>
                ) : null}
              </section>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
