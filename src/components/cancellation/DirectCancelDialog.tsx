'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { apiPost } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import { useApiErrorMessage } from '@/lib/error-message';
import { invalidateRecoursDependents } from '@/lib/recours-dependents';
import { CancellationRequestView } from '@/lib/types';

export type DirectCancelTarget = { kind: 'claim' | 'recours'; id: string; label: string };

/** Blocages renvoyés avec un 409 `ANNULATION_BLOQUEE` (période clôturée, commission, lien d'appariement…). */
function blockingMessages(err: unknown): string[] {
  if (!(err instanceof ApiError) || err.code !== 'ANNULATION_BLOQUEE') return [];
  const d = err.details as { blocking?: Array<{ message?: unknown }> } | undefined;
  return (d?.blocking ?? []).map((b) => (typeof b?.message === 'string' ? b.message : '')).filter(Boolean);
}

/**
 * Retours client 2026-11-22 — annulation directe d'un dossier (avec ses recours en cours) ou d'un
 * recours, depuis la liste des dossiers ou le registre des recours : une fenêtre, un motif, une
 * seule personne (administrateur ou opérateur de place, privilège `cancelPropose`), sans
 * approbation par une autre. Rien n'est supprimé : l'élément reste consultable, marqué annulé, et
 * l'onglet « Annulations » en garde l'historique (qui, quand, motif).
 */
export function DirectCancelDialog({ target, onClose }: { target: DirectCancelTarget | null; onClose: () => void }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const errorMessage = useApiErrorMessage();
  const queryClient = useQueryClient();
  const [motif, setMotif] = useState('');

  const mutation = useMutation({
    mutationFn: () =>
      apiPost<CancellationRequestView>('/cancellations/direct', target?.kind === 'claim' ? { claimId: target.id, motif: motif.trim() } : { recoursId: target?.id, motif: motif.trim() }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['cancellations'] });
      invalidateRecoursDependents(queryClient);
      toast(t(target?.kind === 'claim' ? 'cancel.done.claim' : 'cancel.done.recours'), 'ok');
      close();
    },
  });

  function close() {
    setMotif('');
    mutation.reset();
    onClose();
  }

  if (!target) return null;
  const busy = mutation.isPending;
  const blocking = blockingMessages(mutation.error);
  const action = t(target.kind === 'claim' ? 'cancel.action.claim' : 'cancel.action.recours');

  return (
    <Modal
      open
      title={action}
      onClose={busy ? () => undefined : close}
      dismissOnBackdrop={false}
      footer={
        <>
          <button type="button" className="btn-outline" onClick={close} disabled={busy}>
            {t('cancel.keep')}
          </button>
          <button type="button" className="btn-primary" onClick={() => mutation.mutate()} disabled={busy || !motif.trim()}>
            {busy ? t('cancel.saving') : action}
          </button>
        </>
      }
    >
      <div className="cx-dialog">
        <p className="note warn">
          <span>{t(target.kind === 'claim' ? 'cancel.notice.claim' : 'cancel.notice.recours').replace('{ref}', target.label)}</span>
        </p>
        <label className="cx-field">
          {t('cancel.motif')}
          <textarea value={motif} rows={4} maxLength={2000} required onChange={(e) => setMotif(e.target.value)} />
        </label>
        {mutation.error ? (
          <div className="note ko" role="alert">
            <span>
              {blocking.length > 0 ? (
                <>
                  <strong>{t('cancel.blocked')}</strong>
                  <ul>
                    {blocking.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </>
              ) : (
                errorMessage(mutation.error, t('common.error'))
              )}
            </span>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

/** Bouton « Annuler » d'une ligne de tableau : ne déclenche pas l'ouverture de la ligne. */
export function CancelRowButton({ label, onClick }: { label: string; onClick: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="btn-outline cx-row-btn"
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {t('cancel.action.short')}
    </button>
  );
}
