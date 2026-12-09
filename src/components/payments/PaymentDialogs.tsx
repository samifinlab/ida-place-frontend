'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LabeledCheckbox, LabeledInput } from '@/components/referential/fields';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { apiPost, apiPath } from '@/lib/api-client';
import { describeApiError } from '@/lib/error-message';
import { PaymentRow } from '@/lib/types';
import { formatDay, formatDzd } from './format';

const DAY_MS = 86_400_000;
const diffDays = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS);

function Recap({ row }: { row: PaymentRow }) {
  const { t, locale } = useI18n();
  const items: Array<[string, React.ReactNode]> = [
    [t('payments.col.claim'), <span key="c" className="mono">{row.claimRef ?? t('common.notSet')}</span>],
    [t('payments.col.client'), row.clientName ?? t('payments.client.unknown')],
    [t('payments.col.amount'), <span key="a" className="mono">{formatDzd(row.amount, locale)}</span>],
    [t('payments.col.settledAt'), formatDay(row.settledOn, locale)],
    [t('payments.confirm.dueOn'), formatDay(row.dueOn, locale)],
  ];
  return (
    <dl className="py-recap">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * « Marquer payé » (retour client 2026-11-11, avis UI/UX) : récapitulatif, date effective
 * (bornée du règlement à aujourd'hui, heure d'Alger), référence facultative, confirmation
 * explicite du règlement effectif. Pas de mise à jour optimiste : c'est une attestation.
 */
export function MarkPaidDialog({ row, today, onClose }: { row: PaymentRow | null; today: string; onClose: () => void }) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState('');
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    if (row) {
      setPaidOn(today);
      setReference('');
      setConfirmed(false);
    }
  }, [row, today]);

  const mutation = useMutation({
    mutationFn: () => apiPost<PaymentRow>(apiPath`/payments/${row!.recoursId}/paid`, { paidOn, reference: reference.trim() || undefined }),
    onSuccess: () => {
      toast(t('payments.toast.ok'), 'ok');
      void queryClient.invalidateQueries({ queryKey: ['payments'] });
      onClose();
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: ['payments'] }),
  });

  useEffect(() => {
    if (row) mutation.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row]);

  if (!row) return null;
  const dateOk = !!paidOn && !!row.settledOn && paidOn >= row.settledOn && paidOn <= today;
  const late = dateOk && row.dueOn ? Math.max(0, diffDays(paidOn, row.dueOn)) : 0;
  const busy = mutation.isPending;

  return (
    <Modal
      open
      title={t('payments.confirm.title')}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <button type="button" className="btn-outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn-primary" onClick={() => mutation.mutate()} disabled={busy || !dateOk || !confirmed}>
            {busy ? t('payments.confirm.saving') : t('payments.confirm.submit')}
          </button>
        </>
      }
    >
      <div className="py-dialog">
        <Recap row={row} />
        <LabeledInput label={t('payments.confirm.paidAt')} type="date" lang={locale} value={paidOn} min={row.settledOn} max={today} required onChange={setPaidOn} />
        {!dateOk && paidOn ? (
          <p className="note ko" role="alert">
            {t('payments.confirm.dateRange')}
          </p>
        ) : null}
        <LabeledInput label={t('payments.confirm.reference')} value={reference} maxLength={64} placeholder="VIR-… / CHQ-…" onChange={setReference} />
        {late > 0 ? <p className="note warn">{t('payments.confirm.lateNotice').replace('{n}', String(late))}</p> : null}
        <LabeledCheckbox label={t('payments.confirm.check')} checked={confirmed} onChange={setConfirmed} />
        {mutation.error ? (
          <p className="note ko" role="alert">
            {describeApiError(mutation.error, t, t('common.error'))}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

/** Annulation d'un paiement enregistré (chèque impayé, virement rejeté, erreur de saisie) — motif obligatoire. */
export function CancelPaymentDialog({ row, onClose }: { row: PaymentRow | null; onClose: () => void }) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [motif, setMotif] = useState('');

  useEffect(() => {
    if (row) setMotif('');
  }, [row]);

  const mutation = useMutation({
    mutationFn: () => apiPost<PaymentRow>(apiPath`/payments/${row!.recoursId}/cancel`, { motif: motif.trim() }),
    onSuccess: () => {
      toast(t('payments.toast.cancelled'), 'ok');
      void queryClient.invalidateQueries({ queryKey: ['payments'] });
      onClose();
    },
  });

  useEffect(() => {
    if (row) mutation.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row]);

  if (!row) return null;
  const busy = mutation.isPending;
  const motifOk = motif.trim().length >= 10;

  return (
    <Modal
      open
      title={t('payments.cancel.title')}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <button type="button" className="btn-outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn-primary" onClick={() => mutation.mutate()} disabled={busy || !motifOk}>
            {busy ? t('payments.confirm.saving') : t('payments.cancel.submit')}
          </button>
        </>
      }
    >
      <div className="py-dialog">
        <Recap row={row} />
        <p className="muted">
          {t('payments.delay.paidOn').replace('{date}', formatDay(row.paidOn, locale))}
          {row.paymentReference ? ` · ${row.paymentReference}` : ''}
        </p>
        <label className="py-field">
          {t('payments.cancel.motif')}
          <textarea value={motif} rows={3} maxLength={500} onChange={(e) => setMotif(e.target.value)} />
        </label>
        {mutation.error ? (
          <p className="note ko" role="alert">
            {describeApiError(mutation.error, t, t('common.error'))}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
