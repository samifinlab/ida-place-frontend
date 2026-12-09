'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet, apiPath, apiPost } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import { useAuth } from '@/lib/auth-context';
import { useApiErrorMessage } from '@/lib/error-message';
import { visibleRecoursActions } from '@/lib/recours-actions';
import { OppositionMotif, OppositionMotifCategory, RecoursAction, RecoursItem, RecoursTransitionResult } from '@/lib/types';
import { invalidateRecoursDependents } from '@/lib/recours-dependents';

/** Retour client 2026-11-11 : actions d'acceptation (issue favorable) en couleur primaire (vert). « Abandonner
 *  le recours » (2026-11-12) reste un bouton à contour : renoncer n'est pas une issue favorable. */
// Retour client 2026-11-17 : « Abandonner le recours » devient « Accepter l’opposition », en vert (même action,
// proposée seulement en état OPPOSITION).
const PRIMARY_ACTIONS = new Set<RecoursAction>(['accepter', 'accepter_contestation', 'abandonner_recours']);

/**
 * Avis expert 01/12 : actes qui tranchent le litige commun sur la responsabilité, portés par la demande « lead » ; ils
 * peuvent fixer la part de responsabilité de A retenue (`decidedResponsabiliteA`, facultative).
 */
const DECIDING_ACTIONS = new Set<RecoursAction>(['accepter_contestation', 'abandonner_recours', 'cloturer_commission_favorable', 'cloturer_commission_defavorable']);

/** Part de A saisie : vide (rien n'est envoyé) ou un pourcentage entre 0 et 100, deux décimales au plus. */
function parseShare(value: string): number | null | undefined {
  const v = value.trim();
  if (!v) return undefined;
  if (!/^\d{1,3}([.,]\d{1,2})?$/.test(v)) return null;
  const n = Number(v.replace(',', '.'));
  return n >= 0 && n <= 100 ? n : null;
}

/** Ordre d'affichage des 4 blocs de l'Annexe 3 (Art. 11) — reprend l'ordre du formulaire officiel. */
const OPPOSITION_MOTIF_CATEGORY_ORDER: OppositionMotifCategory[] = ['NON_GARANTIE_NON_IDENTIFICATION', 'INAPPLICATION_CONVENTION', 'DESACCORD_BAREME', 'AUTRES_MOTIFS'];

/**
 * Actions de l'utilisateur sur un recours (accepter, opposer, lever, contester,
 * transmettre/clôturer en commission) — fiche d'un recours (/exchanges) ; client
 * 06/12 : la réponse à un recours se fait seulement dans l'onglet « Recours »
 * (plus depuis « Dossiers IDA »). À monter avec `key={recours.id}` : changer de
 * recours repart d'une saisie vierge.
 *
 * « Opposer » (Annexe 3) et « contester » (Annexe 4) exigent un motif du
 * catalogue de l'Annexe 3 (l'Annexe 4 n'en définit aucun propre) : tant
 * qu'aucun motif admis n'existe, motif libre + attestation « pas une
 * non-déclaration » ; le motif interdit reste visible mais grisé.
 */
export function RecoursActionsPanel({ recours }: { recours: RecoursItem }) {
  const { t } = useI18n();
  const { me, hasPrivilege } = useAuth();
  const { toast } = useToast();
  const errorMessage = useApiErrorMessage();
  const queryClient = useQueryClient();

  const canTransition = hasPrivilege('exchange');
  const actions = visibleRecoursActions(recours, me);

  const [reason, setReason] = useState('');
  const [motifAction, setMotifAction] = useState<'opposer' | 'contester' | null>(null);
  const [reasonCode, setReasonCode] = useState('');
  const [attested, setAttested] = useState(false);
  /** Décision 2026-11-12 : accepter l'opposition (« abandonner le recours ») le clôt (REJETE, état final) — confirmation demandée. */
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  /** Client 06/12 : « Transmettre le dossier à la commission » ouvre un motif FACULTATIF, transmis avec l'acte. */
  const [transmitOpen, setTransmitOpen] = useState(false);
  const [transmitMotif, setTransmitMotif] = useState('');
  /** Avis expert 01/12 : demande qui porte le litige commun, non encore tranché — part de A retenue (facultative). */
  const disputeLead = !!recours.dispute && recours.dispute.leadRecoursId === recours.id && !recours.dispute.releasedAt;
  const [decidedShare, setDecidedShare] = useState('');
  const decidedShareValue = disputeLead ? parseShare(decidedShare) : undefined;
  const decidedShareInvalid = decidedShareValue === null;

  const motifsQuery = useQuery({
    queryKey: ['referential', 'opposition-motifs'],
    queryFn: () => apiGet<OppositionMotif[]>('/referential/opposition-motifs'),
  });
  // Catalogue indisponible (erreur) : même repli que le catalogue vide — motif libre + attestation.
  const motifs = motifsQuery.data ?? [];
  // Décision PO (2026-10-19) : seul un motif validé UAR peut fonder une opposition.
  const isAdmitted = (m: OppositionMotif) => !m.forbidden && m.status === 'VALIDE_UAR';
  const hasAdmittedMotifs = motifs.some(isAdmitted);
  // Un motif sans catégorie (ex. NON_DECLARATION, origine pédagogique UAR) reste hors groupe.
  const motifsByCategory = useMemo(() => {
    const groups = new Map<OppositionMotifCategory, OppositionMotif[]>();
    const ungrouped: OppositionMotif[] = [];
    for (const m of motifs) {
      if (!m.category) {
        ungrouped.push(m);
        continue;
      }
      const list = groups.get(m.category) ?? [];
      list.push(m);
      groups.set(m.category, list);
    }
    return { groups, ungrouped };
  }, [motifs]);
  // Précision écrite exigée par ce motif (date, argumentation, « Autre ») — comme sur le formulaire papier.
  const motifRequiresText = hasAdmittedMotifs && !!motifs.find((m) => m.code === reasonCode)?.requiresText;

  function resetMotif() {
    setMotifAction(null);
    setReasonCode('');
    setAttested(false);
    setReason('');
  }

  const transitionMutation = useMutation({
    mutationFn: ({ action, reason: r, reasonCode: code }: { action: RecoursAction; reason?: string; reasonCode?: string }) =>
      apiPost<RecoursTransitionResult>(apiPath`/recours/${recours.id}/transition`, {
        action,
        reason: r || undefined,
        reasonCode: code || undefined,
        // Client 06/12 : plus d'« Objet de l'opposition » (aucun `disputeScope` envoyé). Avis expert 01/12 : part de A
        // retenue par la demande « lead ».
        ...(DECIDING_ACTIONS.has(action) && typeof decidedShareValue === 'number' ? { decidedResponsabiliteA: decidedShareValue } : {}),
      }),
    onSuccess: () => {
      setReason('');
      resetMotif();
      setConfirmAbandon(false);
      setTransmitOpen(false);
      setTransmitMotif('');
      setDecidedShare('');
      toast(t('exchanges.detail.transition.toast.ok'), 'ok');
      invalidateRecoursDependents(queryClient);
    },
    onError: (err: unknown) => {
      // Code métier traduit (CONFLIT_CONCURRENT, DECISION_COMMISSION_REQUISE…), sinon message du backend.
      toast(errorMessage(err, t('exchanges.detail.transition.toast.error')), 'ko');
      // 409 « modifié entre-temps » : la fiche est relue pour repartir de l'état réel.
      if (err instanceof ApiError && err.status === 409) void queryClient.invalidateQueries({ queryKey: ['recours'] });
    },
  });

  return (
    <>
      {!canTransition ? <p className="note warn ex-gap">{t('common.forbidden')}</p> : null}

      <div className="ex-block">
        {/* Retour client 2026-11-05 : titre « Faire transiter vers » retiré (redondant avec
            les boutons d'action juste en dessous) ; le champ Motif (libre, optionnel, utilisé
            pour TOUTES les actions ci-dessous) n'a plus de raison d'être affiché quand aucune
            action n'est disponible pour ce profil sur ce recours (`exchanges.action.none`
            juste en dessous) — il reste affiché dès qu'au moins une action existe. */}
        {/* Retour client 2026-11-08 : ce champ libre (« Motif (optionnel) ») faisait doublon avec la
            liste déroulante du motif d'opposition/contestation, et y devenait en fait obligatoire.
            Il reste une simple note facultative pour les autres actions, et disparaît dès que le
            formulaire de motif est ouvert : la précision écrite est alors saisie DANS ce formulaire. */}
        {/* Retour client 2026-11-11 : plus de champ « Motif (optionnel) » général — un motif n'est
            demandé que pour formuler une opposition (Annexe 3) ou contester (Annexe 4), dans leur
            formulaire dédié ouvert par le bouton. Les actions d'acceptation sont en couleur primaire. */}
        {/* Avis expert 01/12 : la demande « lead » d'un litige commun fixe, si besoin, la répartition unique. Client 06/12 :
            information seulement, les montants saisis ne sont jamais recalculés. */}
        {disputeLead && canTransition && actions.some((a) => DECIDING_ACTIONS.has(a)) ? (
          <label className="ex-label ex-label-col ex-decided-share">
            {t('exchanges.decidedShare.label')}
            <input
              className="ex-input mono"
              inputMode="decimal"
              value={decidedShare}
              aria-invalid={decidedShareInvalid ? true : undefined}
              aria-describedby="ex-decided-share-hint"
              onChange={(e) => setDecidedShare(e.target.value)}
            />
            <span id="ex-decided-share-hint" className={decidedShareInvalid ? 'ex-field-err' : 'ex-hint'}>
              {decidedShareInvalid ? t('exchanges.decidedShare.invalid') : t('exchanges.decidedShare.hint')}
            </span>
          </label>
        ) : null}
        <div className="ex-actions">
          {actions.map((action) => (
            <button
              key={action}
              type="button"
              className={`${PRIMARY_ACTIONS.has(action) ? 'btn-primary' : 'btn-outline'} ex-action`}
              disabled={!canTransition || transitionMutation.isPending || (decidedShareInvalid && DECIDING_ACTIONS.has(action))}
              aria-expanded={
                action === 'opposer' || action === 'contester' ? motifAction === action : action === 'abandonner_recours' ? confirmAbandon : action === 'transmettre_commission' ? transmitOpen : undefined
              }
              onClick={() =>
                action === 'opposer' || action === 'contester'
                  ? setMotifAction(action)
                  : action === 'abandonner_recours'
                    ? setConfirmAbandon(true)
                    : action === 'transmettre_commission'
                      ? setTransmitOpen(true)
                      : transitionMutation.mutate({ action })
              }
            >
              {t(`exchanges.action.${action}` as TranslationKey)}
            </button>
          ))}
          {actions.length === 0 ? <span className="ex-none">{t('exchanges.action.none')}</span> : null}
        </div>

        {confirmAbandon && canTransition && actions.includes('abandonner_recours') ? (
          <div role="alertdialog" aria-labelledby="abandon-title" className="ex-oppose">
            <strong id="abandon-title">{t('exchanges.abandon.title')}</strong>
            <p className="ex-label">{t('exchanges.abandon.confirmText').replace('{company}', recours.to)}</p>
            <div className="ex-actions">
              <button type="button" className="btn-primary ex-action" disabled={transitionMutation.isPending || decidedShareInvalid} onClick={() => transitionMutation.mutate({ action: 'abandonner_recours' })}>
                {t('exchanges.action.abandonner_recours')}
              </button>
              <button type="button" className="btn-soft" onClick={() => setConfirmAbandon(false)}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        ) : null}

        {/* Client 06/12 : motif facultatif de la transmission, scellé avec l'acte et affiché dans le fil et sur l'affaire. */}
        {transmitOpen && canTransition && actions.includes('transmettre_commission') ? (
          <div role="group" aria-label={t('exchanges.action.transmettre_commission')} className="ex-oppose">
            <label className="ex-label ex-label-col">
              {t('exchanges.transmission.motif.label')}
              <textarea className="ex-input ex-textarea" rows={3} maxLength={1000} value={transmitMotif} onChange={(e) => setTransmitMotif(e.target.value)} />
            </label>
            <div className="ex-actions">
              <button
                type="button"
                className="btn-primary ex-action"
                disabled={transitionMutation.isPending || decidedShareInvalid}
                onClick={() => transitionMutation.mutate({ action: 'transmettre_commission', reason: transmitMotif.trim() || undefined })}
              >
                {t('exchanges.transmission.confirm')}
              </button>
              <button
                type="button"
                className="btn-soft"
                onClick={() => {
                  setTransmitOpen(false);
                  setTransmitMotif('');
                }}
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        ) : null}

        {motifAction && canTransition && actions.includes(motifAction) ? (
          <div role="group" aria-label={t(`exchanges.action.${motifAction}` as TranslationKey)} className="ex-oppose">
            {motifsQuery.isLoading ? (
              <p className="muted">{t('common.loading')}</p>
            ) : hasAdmittedMotifs ? (
              <>
                <label className="ex-label ex-label-col">
                  {t(motifAction === 'contester' ? 'exchanges.contestation.motif.label' : 'exchanges.opposition.motif.label')}
                  <select className="ex-input" required value={reasonCode} onChange={(e) => setReasonCode(e.target.value)}>
                    <option value="" disabled>
                      {t('exchanges.opposition.motif.placeholder')}
                    </option>
                    {motifsByCategory.ungrouped.map((m) => (
                      <option key={m.code} value={m.code} disabled={!isAdmitted(m)}>
                        {m.forbidden
                          ? `${m.label} (${t('referential.oppositionMotifs.forbidden')})`
                          : isAdmitted(m)
                            ? m.label
                            : `${m.label} (${t('exchanges.opposition.motif.pending')})`}
                      </option>
                    ))}
                    {OPPOSITION_MOTIF_CATEGORY_ORDER.filter((cat) => motifsByCategory.groups.has(cat)).map((cat) => (
                      <optgroup key={cat} label={t(`exchanges.opposition.category.${cat}` as TranslationKey)}>
                        {(motifsByCategory.groups.get(cat) ?? []).map((m) => (
                          <option key={m.code} value={m.code} disabled={!isAdmitted(m)}>
                            {isAdmitted(m) ? m.label : `${m.label} (${t('exchanges.opposition.motif.pending')})`}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                {/* Précision écrite (date, argumentation, « Autre motif »…) : affichée seulement quand le
                    motif choisi l'exige, en zone de texte. */}
                {motifRequiresText ? (
                  <label className="ex-label ex-label-col">
                    {t('exchanges.opposition.motif.requiresText')}
                    <textarea className="ex-input ex-textarea" rows={3} required value={reason} onChange={(e) => setReason(e.target.value)} />
                  </label>
                ) : null}
              </>
            ) : (
              <>
                <p className="ex-label">{t(motifAction === 'contester' ? 'exchanges.contestation.noCatalog' : 'exchanges.opposition.noCatalog')}</p>
                <label className="ex-label ex-label-col">
                  {t('exchanges.opposition.motif.freeText')}
                  <textarea className="ex-input ex-textarea" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
                </label>
                <label className="ex-attest">
                  <input type="checkbox" required checked={attested} onChange={(e) => setAttested(e.target.checked)} />
                  <span>{t(motifAction === 'contester' ? 'exchanges.contestation.attest' : 'exchanges.opposition.attest')}</span>
                </label>
              </>
            )}
            <div className="ex-actions">
              <button
                type="button"
                className="btn-primary ex-action"
                disabled={
                  transitionMutation.isPending ||
                  motifsQuery.isLoading ||
                  (hasAdmittedMotifs ? !reasonCode || (motifRequiresText && !reason.trim()) : !attested)
                }
                onClick={() => transitionMutation.mutate({ action: motifAction, reason, reasonCode: hasAdmittedMotifs ? reasonCode : undefined })}
              >
                {t(motifAction === 'contester' ? 'exchanges.contestation.confirm' : 'exchanges.opposition.confirm')}
              </button>
              <button type="button" className="btn-soft" onClick={resetMotif}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}
