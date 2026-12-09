'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Check, Info } from 'lucide-react';
import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Tag, TagTone } from '@/components/ui/Tag';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet, apiPath, apiPost } from '@/lib/api-client';
import { describeApiError } from '@/lib/error-message';
import { useAuth } from '@/lib/auth-context';
import { PipelineStep, PipelineStepStatus, PipelineStepView, QuarterlyPipeline } from '@/lib/types';
import { formatDate, formatDateTime } from '@/lib/date-format';
import { displayServerText } from '@/lib/blank-value';

const POLL_INTERVAL_MS = 30_000;

/**
 * Retour client 2026-11-24 : les étapes 1 à 3 sont réalisées par la plateforme
 * (`automatic`, back `settlement-pipeline.dto.ts`) — jamais de bouton ni de note ;
 * `scheduledFor` : jour où la plateforme réalisera une étape automatique en attente.
 * (`PipelineStepView` de `lib/types.ts` sera étendu de ces deux champs lors du
 * prochain passage sur ce fichier.)
 */
export type PipelineStepWithAutomation = PipelineStepView & { automatic?: boolean; scheduledFor?: string };

const pipelineQueryKey = (quarter: string) => ['settlement', 'quarter', quarter, 'pipeline'];

function statusTone(status: PipelineStepStatus): TagTone {
  if (status === 'DONE') return 'ok';
  if (status === 'EN_COURS') return 'warn';
  return 'a';
}

function formatIsoDate(iso: string, _locale?: string): string {
  // Date seule (échéance) lue telle quelle ; horodatage converti à l'heure d'Alger (jamais tronqué en UTC).
  return formatDate(iso);
}

export function PipelineSection({ quarter }: { quarter: string }) {
  const { t, locale } = useI18n();
  const { hasPrivilege } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [confirmClose, setConfirmClose] = useState(false);

  const canComplete = hasPrivilege('closeQuarter');

  const pipelineQuery = useQuery({
    queryKey: pipelineQueryKey(quarter),
    queryFn: () => apiGet<QuarterlyPipeline>(apiPath`/settlement/quarter/${quarter}/pipeline`),
    refetchInterval: POLL_INTERVAL_MS,
  });

  const completeMutation = useMutation({
    mutationFn: (step: PipelineStep) => apiPost<QuarterlyPipeline>(apiPath`/settlement/quarter/${quarter}/pipeline/${step}/complete`, { note: note.trim() || undefined }),
    onSuccess: () => {
      setNote('');
      toast(t('quarter.pipeline.toast.ok'), 'ok');
      void queryClient.invalidateQueries({ queryKey: pipelineQueryKey(quarter) });
    },
    onError: (err: unknown) => toast(describeApiError(err, t, t('quarter.pipeline.toast.error')), 'ko'),
  });

  const closeMutation = useMutation({
    mutationFn: () => apiPost(apiPath`/settlement/quarter/${quarter}/close`, {}),
    onSuccess: () => {
      setConfirmClose(false);
      toast(t('quarter.pipeline.close.ok'), 'ok');
      void queryClient.invalidateQueries({ queryKey: ['settlement'] });
    },
    // 409 PERIODE_NON_ECHUE (SEC-19) : trimestre non échu, message traduit.
    onError: (err: unknown) => toast(describeApiError(err, t, t('quarter.pipeline.close.error')), 'ko'),
  });

  const steps: PipelineStepWithAutomation[] = pipelineQuery.data?.steps ?? [];
  const doneCount = steps.filter((s) => s.status === 'DONE').length;

  return (
    <div className="sheet" style={{ marginTop: 'var(--s-5)' }}>
      <div className="sheet-head qp-sheet-head">
        <span>{t('quarter.pipeline.title')}</span>
        {pipelineQuery.data ? (
          <span className="qp-count">
            {doneCount} {t('quarter.pipeline.progress.of')} {steps.length} {t('quarter.pipeline.progress.done')}
          </span>
        ) : null}
      </div>
      <div className="sheet-body">
        {pipelineQuery.isLoading ? (
          <p>{t('common.loading')}</p>
        ) : pipelineQuery.error || !pipelineQuery.data ? (
          <div className="note ko" role="alert">
            <span>{t('common.error')}</span>
            <button type="button" onClick={() => pipelineQuery.refetch()}>
              {t('common.retry')}
            </button>
          </div>
        ) : (
          <>
            {/* Retour client 2026-11-16 (maquette « Avancement du lot ») : compteur, barre segmentée, frise verticale. */}
            <div className="qp-bar" aria-hidden="true">
              {steps.map((s) => (
                <span key={s.step} className={`qp-bar-seg${s.status === 'DONE' ? ' is-done' : ''}`} />
              ))}
            </div>
            <ol className="qp-steps" aria-label={t('quarter.pipeline.title')}>
              {steps.map((s, i) => {
                const automatic = s.automatic === true;
                // Étape 5 : réalisée par la clôture trimestrielle ; étape 4 : seule étape marquée à la main.
                const closureStep = s.step === 'PV_REGLEMENT';
                const manual = !automatic && !closureStep;
                return (
                  <li key={s.step} data-testid={`pipeline-step-${s.step}`} className={`qp-step is-${s.status}`}>
                    <div className="qp-rail" aria-hidden="true">
                      <span className="qp-dot">{s.status === 'DONE' ? <Check size={16} strokeWidth={2.5} /> : i + 1}</span>
                      {i < steps.length - 1 ? <span className="qp-line" /> : null}
                    </div>
                    <div className="qp-body">
                      <div className="qp-head">
                        <strong className="qp-label">{s.label}</strong>
                        <span className="qp-tags">
                          {automatic ? <Tag tone="info">{t('quarter.pipeline.automatic.badge')}</Tag> : null}
                          {s.overdue && !automatic ? <Tag tone="ko">{t('quarter.pipeline.overdue')}</Tag> : null}
                          <Tag tone={statusTone(s.status)}>{t(`quarter.pipeline.status.${s.status}` as TranslationKey)}</Tag>
                        </span>
                      </div>
                      <p className="qp-meta">
                        <CalendarDays size={14} strokeWidth={2} aria-hidden="true" />
                        <span>
                          {t('quarter.pipeline.dueDate')} : <b>{formatIsoDate(s.dueDate, locale)}</b>
                        </span>
                        {automatic ? (
                          <span data-testid={`pipeline-auto-${s.step}`}>
                            {s.status === 'DONE' && s.completedAt
                              ? `${t('quarter.pipeline.automatic.done')} · ${formatDateTime(s.completedAt)}`
                              : `${t('quarter.pipeline.automatic.scheduled')} ${formatIsoDate(s.scheduledFor ?? s.dueDate, locale)}`}
                          </span>
                        ) : s.completedAt ? (
                          <span>
                            {/* SEC-26 : auteur et note absents pour un rôle compagnie — seule la date est publiée. */}
                            {s.completedBy ? `${t('quarter.pipeline.completedBy')} ${s.completedBy} · ` : `${t('quarter.pipeline.completedAt')} `}
                            {formatDateTime(s.completedAt)}
                          </span>
                        ) : null}
                        {displayServerText(s.note) && !automatic ? <span>· {displayServerText(s.note)}</span> : null}
                      </p>
                      {closureStep ? (
                        <p className="qp-hint">
                          <Info size={14} strokeWidth={2} aria-hidden="true" />
                          {t('quarter.pipeline.closureStep')}
                        </p>
                      ) : null}
                      {closureStep && s.status === 'EN_COURS' && canComplete ? (
                        <div className="qp-action">
                          <button type="button" className="btn-primary" onClick={() => setConfirmClose(true)}>
                            {t('quarter.pipeline.close.button')}
                          </button>
                        </div>
                      ) : null}
                      {manual && s.status === 'EN_COURS' && canComplete ? (
                        <div className="qp-action">
                          <label htmlFor="pipeline-note" className="qp-note">
                            {t('quarter.pipeline.note.label')} <span>{t('quarter.pipeline.note.optional')}</span>
                          </label>
                          <div className="qp-action-row">
                            <input
                              id="pipeline-note"
                              type="text"
                              className="qp-input"
                              placeholder={t('quarter.pipeline.note.placeholder')}
                              value={note}
                              onChange={(e) => setNote(e.target.value)}
                            />
                            <button type="button" className="btn-primary" disabled={completeMutation.isPending} onClick={() => completeMutation.mutate(s.step)}>
                              <Check size={16} strokeWidth={2.5} aria-hidden="true" />
                              {t('quarter.pipeline.complete')}
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </div>
      <Modal
        open={confirmClose}
        title={t('quarter.pipeline.close.title')}
        onClose={() => setConfirmClose(false)}
        footer={
          <>
            <button type="button" className="tag" style={{ border: 'none', cursor: 'pointer' }} onClick={() => setConfirmClose(false)}>
              {t('quarter.pipeline.close.cancel')}
            </button>
            <button
              type="button"
              className="tag ok"
              style={{ border: 'none', cursor: closeMutation.isPending ? 'not-allowed' : 'pointer' }}
              disabled={closeMutation.isPending}
              onClick={() => closeMutation.mutate()}
            >
              {t('quarter.pipeline.close.confirm')}
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>{t('quarter.pipeline.close.warning')}</p>
      </Modal>
    </div>
  );
}
