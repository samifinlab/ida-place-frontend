'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGetBlob, apiPath, apiPost } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { useApiErrorMessage } from '@/lib/error-message';
import { isCompanyActor } from '@/lib/recours-actions';
import { CommissionCase } from '@/lib/types';
import { invalidateRecoursDependents } from '@/lib/recours-dependents';
import { saveBlob } from '@/lib/save-blob';
import { formatDateTime } from '@/lib/date-format';
import { displayServerText } from '@/lib/blank-value';
import { formatDzd } from '@/components/commission/commission-shared';

/**
 * Issues du délibéré — le classement sans suite y est fusionné (retour client 2026-11-11). Client 06/12 : exactement
 * trois issues, au sens du client (le « recours » est celui que la partie B porte devant la Commission) :
 * « Recours rejeté » (`RECOURS_FONDE`, montant réclamé dû), « Recours accepté » (`MONTANT_REVISE`, montant à payer fixé
 * par la Commission) et « Classement sans suite » (recours annulé). `RECOURS_REJETE` n'est plus proposé (lu seulement).
 */
const OUTCOMES = ['RECOURS_FONDE', 'MONTANT_REVISE', 'CLASSE_SANS_SUITE'] as const;

/** Client 06/12 — « Recours accepté » : montant saisi (virgule ou point), positif, deux décimales, au plus le montant réclamé. */
export function parseDecidedAmount(raw: string, claimed: number): number | null {
  const text = raw.replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  return value > 0 && value <= claimed ? value : null;
}

/**
 * Instruction → délibéré → prononcé (Art. 24) : `POST /commission/cases/:id/
 * deliberate` puis `/decide` (privilège `decide`, rôle place). Les
 * transitions sont validées par le backend (A_INSTRUIRE → EN_DELIBERE →
 * PRONONCE) ; l'écran ne propose que l'étape suivante de l'état réel.
 */
export function DecisionBox({ commissionCase, onUpdated }: { commissionCase: CommissionCase; onUpdated: (c: CommissionCase) => void }) {
  const { t, locale } = useI18n();
  const { me, hasPrivilege } = useAuth();
  const { toast } = useToast();
  const errorMessage = useApiErrorMessage();
  const queryClient = useQueryClient();
  const [outcome, setOutcome] = useState<(typeof OUTCOMES)[number] | ''>('');
  const [motif, setMotif] = useState('');
  const [amount, setAmount] = useState('');
  // Q3b, avis expert 30/11 : un membre déporté (sa compagnie est partie) ne délibère ni ne prononce (403 DEPORT_COMMISSION).
  const canDecide = !!me && !isCompanyActor(me) && hasPrivilege('decide') && !commissionCase.deporte;
  const decidedAmount = outcome === 'MONTANT_REVISE' ? parseDecidedAmount(amount, commissionCase.amount) : undefined;

  useEffect(() => {
    setOutcome('');
    setMotif('');
    setAmount('');
  }, [commissionCase.id]);

  function done(updated: CommissionCase, key: TranslationKey) {
    onUpdated(updated);
    invalidateRecoursDependents(queryClient);
    toast(t(key), 'ok');
  }

  const deliberate = useMutation({
    mutationFn: () => apiPost<CommissionCase>(apiPath`/commission/cases/${commissionCase.id}/deliberate`, {}),
    onSuccess: (c) => done(c, 'commission.decide.toast.deliberateOk'),
    onError: (err: unknown) => toast(errorMessage(err, t('commission.decide.toast.error')), 'ko'),
  });
  // Retour client 2026-11-11 : le classement sans suite est une issue du délibéré (même bloc), et la
  // motivation est obligatoire pour toute issue — les deux compagnies doivent en connaître la raison.
  // Client 06/12 : plus de quatre yeux — le classement est validé dans le même acte, le prononcé signe le PV.
  const decide = useMutation({
    mutationFn: () =>
      outcome === 'CLASSE_SANS_SUITE'
        ? apiPost<CommissionCase>(apiPath`/commission/cases/${commissionCase.id}/classement`, { motif: motif.trim() })
        : apiPost<CommissionCase>(apiPath`/commission/cases/${commissionCase.id}/decide`, {
            outcome,
            motif: motif.trim(),
            ...(outcome === 'MONTANT_REVISE' && typeof decidedAmount === 'number' ? { amount: decidedAmount } : {}),
          }),
    onSuccess: (c) => {
      const classed = outcome === 'CLASSE_SANS_SUITE';
      setOutcome('');
      setMotif('');
      setAmount('');
      done(c, classed ? 'commission.classement.toast.validated' : 'commission.decide.toast.decideOk');
    },
    onError: (err: unknown) => toast(errorMessage(err, t('commission.decide.toast.error')), 'ko'),
  });
  const classementPending = !!commissionCase.classement && !commissionCase.classement.validatedAt;

  const status = commissionCase.status;
  const decision = commissionCase.decision;

  const decisionNote = decision ? (
    <p className="note ok">
      <strong>{t(`commission.decide.outcome.${decision.outcome}` as TranslationKey)}</strong>
      {decision.motif && displayServerText(decision.motif) ? ` : ${displayServerText(decision.motif)}` : ''}
      {/* Client 06/12 — « Recours accepté » : montant à payer fixé par la Commission. */}
      {typeof decision.amount === 'number' ? (
        <>
          {' · '}
          {t('commission.decide.amountDecided')} : <span className="mono">{formatDzd(decision.amount, locale)}</span>
        </>
      ) : null}
    </p>
  ) : null;

  // Retour client 2026-11-08 : sans le privilège, les actions ne sont plus affichées puis bloquées —
  // seule la décision déjà rendue reste visible (information utile aux parties), sinon rien.
  // Incident 2026-11-09 : affaire classée sans suite (aucun prononcé) — pas de bloc vide.
  if (!decision && status !== 'A_INSTRUIRE' && status !== 'EN_DELIBERE') return null;

  if (!canDecide) {
    return decision ? (
      <div className="cm-box">
        <h3>{t('commission.decide.title')}</h3>
        {decisionNote}
      </div>
    ) : null;
  }

  return (
    <div className="cm-box">
      <h3>{t('commission.decide.title')}</h3>
      {decisionNote}

      {status === 'A_INSTRUIRE' ? (
        <>
          <p className="cm-hint">{t('commission.decide.deliberateHint')}</p>
          <div className="cm-actions">
            <button type="button" className="btn-primary" disabled={!canDecide || deliberate.isPending} onClick={() => deliberate.mutate()}>
              {t('commission.decide.deliberate')}
            </button>
          </div>
        </>
      ) : null}

      {status === 'EN_DELIBERE' && !classementPending ? (
        <>
          <fieldset className="cm-outcomes" disabled={!canDecide}>
            <legend>{t('commission.decide.outcome')}</legend>
            {OUTCOMES.map((o) => (
              <label key={o}>
                <input type="radio" name="decide-outcome" value={o} checked={outcome === o} onChange={() => setOutcome(o)} />
                {t(`commission.decide.outcome.${o}` as TranslationKey)}
              </label>
            ))}
          </fieldset>
          {outcome === 'CLASSE_SANS_SUITE' ? <p className="cm-hint">{t('commission.classement.hint')}</p> : null}
          {outcome === 'MONTANT_REVISE' ? (
            <div className="cm-form">
              <label htmlFor="decide-amount">{t('commission.decide.amount')}</label>
              <input
                id="decide-amount"
                className="mono"
                inputMode="decimal"
                required
                aria-required="true"
                aria-invalid={amount.trim() && decidedAmount === null ? true : undefined}
                aria-describedby="decide-amount-hint"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                disabled={!canDecide}
              />
              <p id="decide-amount-hint" className="cm-hint">
                {amount.trim() && decidedAmount === null
                  ? t('commission.decide.amount.invalid')
                  : t('commission.decide.amount.hint').replace('{amount}', formatDzd(commissionCase.amount, locale))}
              </p>
            </div>
          ) : null}
          <div className="cm-form">
            <label htmlFor="decide-motif">{t('commission.decide.motif')}</label>
            <textarea id="decide-motif" rows={3} maxLength={2000} required aria-required="true" value={motif} onChange={(e) => setMotif(e.target.value)} disabled={!canDecide} />
          </div>
          <div className="cm-actions">
            <button
              type="button"
              className="btn-primary"
              disabled={!canDecide || !outcome || !motif.trim() || (outcome === 'MONTANT_REVISE' && typeof decidedAmount !== 'number') || decide.isPending}
              onClick={() => decide.mutate()}
            >
              {t(outcome === 'CLASSE_SANS_SUITE' ? 'commission.classement.propose' : 'commission.decide.submit')}
            </button>
          </div>
        </>
      ) : null}

    </div>
  );
}

/** Date et heure d'un acte (« 09/11/2026 10:42 », retour client 28/11) ; absente : vide. */
function actAt(iso: string | undefined, _locale?: string): string {
  return formatDateTime(iso);
}

/**
 * Classement sans suite (incident 2026-11-09, INC-2026-11-09-01) — affaire sans objet (ex. recours
 * en double emploi), avant le prononcé. Client 06/12 : un seul acte (`POST /commission/cases/:id/classement`,
 * depuis « Délibéré et décision »), validé par son auteur, recours annulé. Ce bloc montre l'affaire classée, et
 * la validation d'un classement proposé AVANT le 06/12 (`POST …/classement/validate`, sans règle des quatre yeux).
 */
export function ClassementBox({ commissionCase, onUpdated }: { commissionCase: CommissionCase; onUpdated: (c: CommissionCase) => void }) {
  const { t, locale } = useI18n();
  const { me, hasPrivilege } = useAuth();
  const { toast } = useToast();
  const errorMessage = useApiErrorMessage();
  const queryClient = useQueryClient();
  const [motif, setMotif] = useState('');
  // Q3b, avis expert 30/11 : un membre déporté ne propose ni ne valide.
  const place = !!me && !isCompanyActor(me) && !commissionCase.deporte;
  const canPropose = place && hasPrivilege('decide');
  const canValidate = place && hasPrivilege('pvSign');

  useEffect(() => setMotif(''), [commissionCase.id]);

  function done(updated: CommissionCase, key: TranslationKey) {
    onUpdated(updated);
    invalidateRecoursDependents(queryClient);
    toast(t(key), 'ok');
  }

  const propose = useMutation({
    mutationFn: () => apiPost<CommissionCase>(apiPath`/commission/cases/${commissionCase.id}/classement`, { motif: motif.trim() }),
    onSuccess: (c) => {
      setMotif('');
      done(c, 'commission.classement.toast.validated');
    },
    onError: (err: unknown) => toast(errorMessage(err, t('commission.classement.toast.error')), 'ko'),
  });
  const validate = useMutation({
    mutationFn: () => apiPost<CommissionCase>(apiPath`/commission/cases/${commissionCase.id}/classement/validate`, {}),
    onSuccess: (c) => done(c, 'commission.classement.toast.validated'),
    onError: (err: unknown) => toast(errorMessage(err, t('commission.classement.toast.error')), 'ko'),
  });
  // Avis expert 06/12 : le classement validé a son PV signé (`PV-<affaire>`), téléchargeable des parties.
  const pvDownload = useMutation({
    mutationFn: () => apiGetBlob(apiPath`/commission/cases/${commissionCase.id}/pv.pdf`),
    onSuccess: (blob) => saveBlob(blob, `PV-${commissionCase.reference}.pdf`),
    onError: (err: unknown) => toast(errorMessage(err, t('commission.pv.downloadError')), 'ko'),
  });

  const { status, classement } = commissionCase;

  // Affaire classée : l'acte reste visible de tous (motif, proposant, validateur).
  if (status === 'CLASSE_SANS_SUITE') {
    return (
      <div className="cm-box">
        <h3>{t('commission.classement.title')}</h3>
        <p className="note ok">
          <span>
            <strong>{t('commission.classement.done')}</strong>
            {classement && displayServerText(classement.motif) ? ` : ${displayServerText(classement.motif)}` : ''}
          </span>
        </p>
        {classement ? (
          <dl className="cm-dl">
            <Item label={t('commission.act.proposedBy')}>
              {classement.proposedBy} · {actAt(classement.proposedAt, locale)}
            </Item>
            <Item label={t('commission.classement.validatedBy')}>
              {classement.validatedBy ?? t('common.notSet')} · {actAt(classement.validatedAt, locale)}
            </Item>
          </dl>
        ) : null}
        {classement?.validatedAt ? (
          <div className="cm-actions">
            <button type="button" className="btn-outline" disabled={pvDownload.isPending} onClick={() => pvDownload.mutate()}>
              {t('commission.classement.pv')}
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  if (status !== 'A_INSTRUIRE' && status !== 'EN_DELIBERE') return null;
  const pending = !!classement && !classement.validatedAt;
  // Retour client 2026-11-11 : la PROPOSITION de classement se fait dans « Délibéré et décision »
  // (`DecisionBox`) ; ce bloc ne montre plus que la proposition en attente de validation (4 yeux).
  if (!pending) return null;
  // Retour client 2026-11-08 : un bloc d'action est masqué (et non affiché puis bloqué) sans le privilège.
  if (!canPropose && !canValidate) return null;

  return (
    <div className="cm-box">
      <h3>{t('commission.classement.title')}</h3>
      {pending ? (
        <>
          <p className="note warn">
            <span>
              <strong>{t('commission.classement.pending')}</strong> : {displayServerText(classement.motif)}
            </span>
          </p>
          <dl className="cm-dl">
            <Item label={t('commission.act.proposedBy')}>{classement.proposedBy}</Item>
            <Item label={t('commission.act.proposedAt')}>{actAt(classement.proposedAt, locale)}</Item>
          </dl>
          {canValidate ? (
            <>
              <div className="cm-actions">
                <button type="button" className="btn-primary" disabled={validate.isPending} onClick={() => validate.mutate()}>
                  {t('commission.classement.validate')}
                </button>
              </div>
            </>
          ) : null}
        </>
      ) : (
        <>
          <p className="cm-hint">{t('commission.classement.hint')}</p>
          <div className="cm-form">
            <label htmlFor="classement-motif">{t('commission.act.motif')}</label>
            <textarea id="classement-motif" rows={3} maxLength={2000} value={motif} onChange={(e) => setMotif(e.target.value)} />
          </div>
          <div className="cm-actions">
            <button type="button" className="btn-outline" disabled={!motif.trim() || propose.isPending} onClick={() => propose.mutate()}>
              {t('commission.classement.propose')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * PV rectificatif (incident 2026-11-09) — rapporte un prononcé dont le PV est signé, sans jamais
 * modifier le PV initial : proposition `POST /commission/cases/:id/rapport` (privilège `decide`),
 * puis signature par un AUTRE membre `POST …/rapport/sign` (privilège `pvSign`, 409 FOUR_EYES
 * sinon). L'affaire passe à `RAPPORTE` et ses pénalités à `RAPPORTEE` ; le PV rectificatif signé
 * se télécharge (`GET …/pv-rectificatif.pdf`), le PV initial reste téléchargeable (mention « rapporté »).
 */
export function RapportBox({ commissionCase, onUpdated }: { commissionCase: CommissionCase; onUpdated: (c: CommissionCase) => void }) {
  const { t, locale } = useI18n();
  const { me, hasPrivilege } = useAuth();
  const { toast } = useToast();
  const errorMessage = useApiErrorMessage();
  const queryClient = useQueryClient();
  const [motif, setMotif] = useState('');
  // Q3b, avis expert 30/11 : un membre déporté ne propose ni ne signe.
  const place = !!me && !isCompanyActor(me) && !commissionCase.deporte;
  const canPropose = place && hasPrivilege('decide');
  const canSign = place && hasPrivilege('pvSign');

  useEffect(() => setMotif(''), [commissionCase.id]);

  function done(updated: CommissionCase, key: TranslationKey) {
    onUpdated(updated);
    invalidateRecoursDependents(queryClient);
    toast(t(key), 'ok');
  }

  // Avis expert 06/12 : sur une affaire classée sans suite, le PV rectificatif est une RÉOUVERTURE (demande motivée).
  const reopening = commissionCase.status === 'CLASSE_SANS_SUITE';
  const propose = useMutation({
    mutationFn: () => apiPost<CommissionCase>(apiPath`/commission/cases/${commissionCase.id}/rapport`, { motif: motif.trim() }),
    onSuccess: (c) => {
      setMotif('');
      done(c, reopening ? 'commission.reouverture.toast.proposed' : 'commission.rapport.toast.proposed');
    },
    onError: (err: unknown) => toast(errorMessage(err, t('commission.rapport.toast.error')), 'ko'),
  });
  const sign = useMutation({
    mutationFn: () => apiPost<CommissionCase>(apiPath`/commission/cases/${commissionCase.id}/rapport/sign`, {}),
    onSuccess: (c) => done(c, c.rapport?.reouverture ? 'commission.reouverture.toast.signed' : 'commission.rapport.toast.signed'),
    onError: (err: unknown) => toast(errorMessage(err, t('commission.rapport.toast.error')), 'ko'),
  });
  // Même modèle que « Télécharger le PV (PDF) » : GET authentifié, enregistré sous la référence du PV rectificatif.
  const download = useMutation({
    mutationFn: () => apiGetBlob(apiPath`/commission/cases/${commissionCase.id}/pv-rectificatif.pdf`),
    onSuccess: (blob) => saveBlob(blob, `${commissionCase.rapport?.ref ?? 'PV-rectificatif'}.pdf`),
    onError: (err: unknown) => toast(errorMessage(err, t('commission.rapport.downloadError')), 'ko'),
  });

  const { status, rapport } = commissionCase;

  // Prononcé rapporté : l'acte reste visible de tous, avec le téléchargement du PV rectificatif.
  if (status === 'RAPPORTE') {
    return (
      <div className="cm-box">
        <h3>{t('commission.rapport.title')}</h3>
        <p className="note ok">
          <span>
            <strong>{t('commission.rapport.done')}</strong>
            {rapport?.ref ? ` (${rapport.ref})` : ''}
            {rapport && displayServerText(rapport.motif) ? ` : ${displayServerText(rapport.motif)}` : ''}
          </span>
        </p>
        {rapport ? (
          <dl className="cm-dl">
            <Item label={t('commission.act.proposedBy')}>
              {rapport.proposedBy} · {actAt(rapport.proposedAt, locale)}
            </Item>
            <Item label={t('commission.rapport.signedBy')}>
              {rapport.signedBy ?? t('common.notSet')} · {actAt(rapport.signedAt, locale)}
            </Item>
            {rapport.sanctionsRapportees?.length ? <Item label={t('commission.rapport.sanctions')}>{rapport.sanctionsRapportees.length}</Item> : null}
          </dl>
        ) : null}
        <div className="cm-actions">
          <button type="button" className="btn-outline" disabled={download.isPending} onClick={() => download.mutate()}>
            {t('commission.rapport.download')}
          </button>
        </div>
      </div>
    );
  }

  // Avis expert 06/12 : affaire rouverte par PV rectificatif signé (de nouveau à l'instruction) — l'acte reste visible.
  if (rapport?.reouverture && rapport.signedAt && !reopening) {
    return (
      <div className="cm-box">
        <h3>{t('commission.reouverture.title')}</h3>
        <p className="note ok">
          <span>
            <strong>{t('commission.reouverture.done')}</strong>
            {rapport.ref ? ` (${rapport.ref})` : ''}
            {displayServerText(rapport.motif) ? ` : ${displayServerText(rapport.motif)}` : ''}
          </span>
        </p>
        <dl className="cm-dl">
          <Item label={t('commission.act.proposedBy')}>
            {rapport.proposedBy} · {actAt(rapport.proposedAt, locale)}
          </Item>
          <Item label={t('commission.rapport.signedBy')}>
            {rapport.signedBy ?? t('common.notSet')} · {actAt(rapport.signedAt, locale)}
          </Item>
        </dl>
        <div className="cm-actions">
          <button type="button" className="btn-outline" disabled={download.isPending} onClick={() => download.mutate()}>
            {t('commission.reouverture.download')}
          </button>
        </div>
      </div>
    );
  }

  if (reopening ? !commissionCase.classement?.validatedAt : status !== 'PRONONCE' || !commissionCase.pv) return null;
  const pending = !!rapport && !rapport.signedAt;
  if (!canPropose && !canSign) return null;
  if (!pending && !canPropose) return null;
  // Réouverture : demande reçue au plus tard à la date limite (six mois après la validation du classement).
  const deadline = commissionCase.reouvertureJusquau;
  const reopeningClosed = reopening && !!deadline && new Date(deadline).getTime() < Date.now();
  if (reopening && reopeningClosed && !pending) {
    return (
      <div className="cm-box">
        <h3>{t('commission.reouverture.title')}</h3>
        <p className="cm-hint">{t('commission.reouverture.closed').replace('{date}', actAt(deadline, locale))}</p>
      </div>
    );
  }

  return (
    <div className="cm-box">
      <h3>{t(reopening ? 'commission.reouverture.title' : 'commission.rapport.title')}</h3>
      {pending ? (
        <>
          <p className="note warn">
            <span>
              <strong>{t(reopening ? 'commission.reouverture.pending' : 'commission.rapport.pending')}</strong> : {displayServerText(rapport.motif)}
            </span>
          </p>
          <dl className="cm-dl">
            <Item label={t('commission.act.proposedBy')}>{rapport.proposedBy}</Item>
            <Item label={t('commission.act.proposedAt')}>{actAt(rapport.proposedAt, locale)}</Item>
          </dl>
          {canSign ? (
            <>
              <div className="cm-actions">
                <button type="button" className="btn-primary" disabled={sign.isPending} onClick={() => sign.mutate()}>
                  {t(reopening ? 'commission.reouverture.sign' : 'commission.rapport.sign')}
                </button>
              </div>
              <p className="cm-hint">{t('commission.act.fourEyesHint')}</p>
            </>
          ) : null}
        </>
      ) : (
        <>
          <p className="cm-hint">{reopening ? t('commission.reouverture.hint').replace('{date}', actAt(deadline, locale)) : t('commission.rapport.hint')}</p>
          <div className="cm-form">
            <label htmlFor="rapport-motif">{t('commission.act.motif')}</label>
            <textarea id="rapport-motif" rows={3} maxLength={2000} value={motif} onChange={(e) => setMotif(e.target.value)} />
          </div>
          <div className="cm-actions">
            <button type="button" className="btn-outline" disabled={!motif.trim() || propose.isPending} onClick={() => propose.mutate()}>
              {t(reopening ? 'commission.reouverture.propose' : 'commission.rapport.propose')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
