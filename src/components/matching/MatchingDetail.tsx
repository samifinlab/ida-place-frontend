'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, MessageSquareText, Minus, X } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { PartiesBlock, SameCompanyAgencies } from '@/components/matching/PartiesBlock';
import { dossierNumber, ScoreMeter, StatusPill, useRecoursByClaim } from '@/components/matching/matching-shared';
import { apiErrorMessage } from '@/components/referential/fields';
import { CoChip } from '@/components/ui/CoChip';
import { AttachmentsPanel } from '@/components/documents/AttachmentsPanel';
import { DossierStepper } from '@/components/dossier/DossierStepper';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet, apiPath, apiPost } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import { formatDateTime } from '@/lib/date-format';
import { useAuth } from '@/lib/auth-context';
import { dossierStage, readyForAnnexe2 } from '@/lib/dossier-stage';
import { isCompanyActor } from '@/lib/recours-actions';
import { invalidateRecoursDependents } from '@/lib/recours-dependents';
import {
  MATCH_TERMINAL_STATUSES,
  MatchCriteria,
  MatchDecisionAction,
  MatchDecisionHistoryEntry,
  MatchDecisionResult,
  MatchItemDetail,
  MatchThresholds,
  OppositionMotif,
  RecoursItem,
  VoletBEligibility,
  VoletBRequest,
} from '@/lib/types';

/**
 * Critères pondérés du score d'appariement (B.5) — libellés + poids
 * **d'affichage uniquement**. Le score final (`row.score`) vient toujours
 * de l'API ; rien n'est recalculé ici (règle d'or C.1). `sub` (2026-10-18) :
 * sous-description concordant/discordant — un simple constat booléen (pas de
 * distance/pourcentage inventés, l'algorithme réel n'a jamais été graduel,
 * voir `matching.scoring.ts` back : chaque critère pondéré donne son poids
 * plein ou zéro, jamais une valeur partielle). Les tolérances (± 60 min,
 * 2 km…) sont paramétrables côté back et ne sont pas exposées par l'API :
 * elles ne figurent donc pas dans les libellés.
 */
const CRITERIA_WEIGHTS: {
  key: keyof MatchCriteria;
  label: TranslationKey;
  weight: number;
  sub: { ok: TranslationKey; ko: TranslationKey };
}[] = [
  {
    key: 'econstatPartage',
    label: 'matching.criteria.econstatPartage',
    weight: 0,
    sub: { ok: 'matching.criteria.econstatPartage.ok', ko: 'matching.criteria.econstatPartage.ko' },
  },
  {
    key: 'plaquesCroisees',
    label: 'matching.criteria.plaquesCroisees',
    weight: 35,
    sub: { ok: 'matching.criteria.plaquesCroisees.ok', ko: 'matching.criteria.plaquesCroisees.ko' },
  },
  {
    key: 'policeCroisee',
    label: 'matching.criteria.policeCroisee',
    weight: 15,
    sub: { ok: 'matching.criteria.policeCroisee.ok', ko: 'matching.criteria.policeCroisee.ko' },
  },
  {
    key: 'compagniesCroisees',
    label: 'matching.criteria.compagniesCroisees',
    weight: 10,
    sub: { ok: 'matching.criteria.compagniesCroisees.ok', ko: 'matching.criteria.compagniesCroisees.ko' },
  },
  {
    key: 'dateHeure',
    label: 'matching.criteria.dateHeure',
    weight: 15,
    sub: { ok: 'matching.criteria.dateHeure.ok', ko: 'matching.criteria.dateHeure.ko' },
  },
  {
    key: 'gps',
    label: 'matching.criteria.gps',
    weight: 10,
    sub: { ok: 'matching.criteria.gps.ok', ko: 'matching.criteria.gps.ko' },
  },
];

const ACTION_LABEL: Record<MatchDecisionAction, TranslationKey> = {
  confirm: 'matching.history.action.confirm',
  reject: 'matching.history.action.reject',
  complement: 'matching.history.action.complement',
  link: 'matching.history.action.link',
};

/**
 * Sous-ensemble de `GET /claims/:id` utile pour préparer un recours — même
 * forme que `ClaimForRecours` (NewRecoursDialog.tsx) : chaque écran qui
 * prépare une Annexe 2 ne lit que les champs dont il a besoin, jamais
 * l'entité `Claim` entière (ARCHITECTURE.md §1).
 */
interface ClaimForRecoursDraft {
  id: string;
  company: string;
  counterpartyCompany?: string;
  estimatedAmount?: number;
  expertAmount?: number;
  eligibilityVerdict?: string;
  /** Part de responsabilité déclarée de NOTRE assuré (%, barème Art. 14) — 100 : aucune demande possible. */
  responsabiliteDeclareeA?: number;
}

/** Montant réclamable d'un dossier : expertisé, à défaut estimé (même règle que `ClaimsService.openRecours`). */
function claimAmount(c: ClaimForRecoursDraft): number | undefined {
  const amount = c.expertAmount ?? c.estimatedAmount;
  return typeof amount === 'number' && Number.isFinite(amount) && amount > 0 ? amount : undefined;
}

/** Motifs de refus du volet B (`POST /claims/:id/volet-b`), jamais affichés à la partie B (client 06/12). */
const VOLET_B_REFUSALS = new Set(['DOSSIER_NON_CONFIRME', 'PART_A_NULLE', 'PART_RESPONSABILITE_INCONNUE', 'RECOURS_EXISTANT', 'NON_PARTIE_ADVERSE', 'DOSSIER_ANNULE', 'DOSSIER_HORS_IDA', 'ACTE_RESERVE_AGENCE']);

/** Montant saisi valide : positif, deux décimales au plus, plafonné à `max` s'il est connu. */
function draftAmountOk(raw: string, max: number | undefined): boolean {
  const value = Number(raw.replace(',', '.'));
  return raw.trim() !== '' && Number.isFinite(value) && value > 0 && /^\d+([.,]\d{1,2})?$/.test(raw.trim()) && (max === undefined || value <= max);
}

/**
 * Fiche d'un dossier IDA (`/matching/[id]`) — tout ce qui dépendait de
 * `selected`/`selectedId` dans l'écran combiné d'origine (score, étapes,
 * décision, brouillon de recours, pièces, Art. 14), extrait ici (2026-11-04)
 * pour que la file (`/matching`) devienne une vraie liste plein écran et que
 * le détail devienne sa propre route — même logique métier, aucun calcul ni
 * requête changé. Fait ses propres requêtes à partir de `id` plutôt que de
 * dépendre d'une ligne déjà chargée par la file (`GET /matching/:id`,
 * `MatchItemDetail`) : la file n'a plus besoin
 * de charger la moindre donnée de détail.
 */
export function MatchingDetail({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const { hasPrivilege, me } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const meCompany = isCompanyActor(me) ? me?.company : undefined;
  const canOpenRecours = hasPrivilege('insert');
  const canDecide = hasPrivilege('matchDecide');

  const [rejectReason, setRejectReason] = useState('');
  // Fusion appariement → recours (amélioration UX/métier) : montant de la
  // demande d'indemnisation proposée, pré-rempli depuis le dossier mais
  // modifiable sans étape de validation supplémentaire.
  const [draftAmount, setDraftAmount] = useState('');

  const thresholdsQuery = useQuery({
    queryKey: ['matching', 'thresholds'],
    queryFn: () => apiGet<MatchThresholds>('/matching/thresholds'),
  });
  const thresholds = thresholdsQuery.data;

  const itemQuery = useQuery({
    queryKey: ['matching', 'item', id],
    queryFn: () => apiGet<MatchItemDetail>(apiPath`/matching/${id}`),
  });
  const selected = itemQuery.data;

  // SEC-28 : revenir sur une décision déjà prise exige un motif (400 MOTIF_REQUIS).
  const reasonRequired = !!selected && MATCH_TERMINAL_STATUSES.includes(selected.status);
  const reasonMissing = reasonRequired && rejectReason.trim() === '';

  const decisionsQuery = useQuery({
    queryKey: ['matching', 'decisions', id],
    queryFn: () => apiGet<MatchDecisionHistoryEntry[]>(apiPath`/matching/${id}/decisions`),
  });

  // Parcours unique appariement → demande d'indemnisation → réponse → litige → clôture : le
  // dossier est relié à son recours par le dossier (`claimId`) — voir `useRecoursByClaim`.
  const { recoursQuery, recoursOf } = useRecoursByClaim();

  // L'Annexe 2 reste un acte volontaire de l'assureur créancier : seule la compagnie de
  // l'utilisateur (jamais un rôle place) présente la demande sur SON dossier. Seul
  // CORRESPONDANT_IDA cumule `matchDecide` et `insert` (roles-privileges.ts).
  const mySide = selected && meCompany ? (meCompany === selected.companyA ? 'A' : meCompany === selected.companyB ? 'B' : null) : null;
  const myClaimId = selected ? (mySide === 'A' ? selected.claimAId : mySide === 'B' ? selected.claimBId : undefined) : undefined;
  const selectedRecours = selected ? recoursOf(selected) : undefined;
  const selectedStage = selected ? dossierStage(selected, selectedRecours) : undefined;
  const draftActive = !!selectedStage && readyForAnnexe2(selectedStage) && !!myClaimId && canOpenRecours && !recoursQuery.isLoading;

  const myClaimQuery = useQuery({
    queryKey: ['claims', 'for-recours-draft', myClaimId],
    queryFn: () => apiGet<ClaimForRecoursDraft>(apiPath`/claims/${myClaimId!}`),
    enabled: draftActive,
  });

  const draftClaim = myClaimQuery.data;
  const draftMax = draftClaim ? claimAmount(draftClaim) : undefined;

  // Montant proposé : repart du montant du dossier à chaque changement de
  // dossier — reste ensuite librement modifiable (décision produit :
  // pas d'étape de validation supplémentaire avant l'envoi).
  useEffect(() => {
    setDraftAmount(draftMax !== undefined ? String(draftMax) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myClaimId, draftMax]);

  const draftNumericAmount = Number(draftAmount.replace(',', '.'));
  const draftAmountValid = draftAmountOk(draftAmount, draftMax);

  const createRecoursMutation = useMutation({
    mutationFn: () => apiPost<RecoursItem>('/recours', { claimId: myClaimId, from: meCompany, to: draftClaim!.counterpartyCompany, amount: draftNumericAmount }),
    onSuccess: (created) => {
      // Le dossier reste à l'écran et passe à l'étape « Réponse adverse ».
      toast(t('matching.recoursDraft.toast.ok').replace('{ref}', created.reference), 'ok');
      invalidateRecoursDependents(queryClient);
    },
    onError: (err) => {
      toast(apiErrorMessage(err, t('matching.recoursDraft.toast.error'), t), 'ko');
    },
  });

  // Avis expert 30/11 : la partie B désignée confirme la déclaration seule de A, ou s'y oppose (motif du catalogue).
  const adverseMode = !!selected?.adverseDecision;
  const [objectMotif, setObjectMotif] = useState('');
  const [objectPrecision, setObjectPrecision] = useState('');
  /** Dernière tentative de la partie B (indices de saisie affichés seulement après un clic). */
  const [objectTried, setObjectTried] = useState<'confirm' | 'reject' | null>(null);
  /**
   * Client 06/12 : seuls « Confirmer » et « S'opposer » sont affichés ; « S'opposer » (ou « Confirmer » quand un motif
   * est exigé, SEC-28) ouvre le formulaire (motif, précision) avec « Annuler » et « Envoyer ».
   */
  const [adverseForm, setAdverseForm] = useState<'confirm' | 'reject' | null>(null);
  /** Client 06/12 : une fois la décision de la partie B prise, le bloc disparaît (elle reste dans l'historique). */
  const adverseDecided = selected?.status === 'CONFIRME_MANUEL' || selected?.status === 'REJETE';
  const motifsQuery = useQuery({
    queryKey: ['referential', 'opposition-motifs'],
    queryFn: () => apiGet<OppositionMotif[]>('/referential/opposition-motifs'),
    enabled: adverseMode,
  });
  // Même règle que l'opposition à un recours : seul un motif validé UAR, jamais interdit, peut fonder l'opposition.
  const admittedMotifs = (motifsQuery.data ?? []).filter((m) => !m.forbidden && m.status === 'VALIDE_UAR');
  const chosenMotif = admittedMotifs.find((m) => m.code === objectMotif);

  const decideMutation = useMutation({
    mutationFn: ({ action, reason, reasonCode }: { action: MatchDecisionAction; reason?: string; reasonCode?: string }) =>
      apiPost<MatchDecisionResult>(apiPath`/matching/${id}/decide`, { action, reason, ...(reasonCode ? { reasonCode } : {}) }),
    onSuccess: (_result, variables) => {
      const toneByAction: Record<MatchDecisionAction, 'ok' | 'ko' | 'warn'> = {
        confirm: 'ok',
        reject: 'ko',
        complement: 'warn',
        link: 'ok',
      };
      const msgByAction: Record<MatchDecisionAction, TranslationKey> = {
        confirm: 'matching.toast.confirmed',
        reject: 'matching.toast.rejected',
        complement: 'matching.toast.complement',
        link: 'matching.toast.confirmed',
      };
      toast(adverseMode ? t(variables.action === 'reject' ? 'matching.adverse.toast.objected' : 'matching.adverse.toast.confirmed') : t(msgByAction[variables.action]), toneByAction[variables.action]);
      setRejectReason('');
      resetAdverseForm();
      // Le dossier reste affiché (même route) : la ligne se recharge avec son nouveau statut
      // via l'invalidation ci-dessous (`['matching','item',id]` partage le préfixe `matching`).
      void queryClient.invalidateQueries({ queryKey: ['matching'] });
      // Client 06/12 : les conditions du volet B (`['claims', id, 'volet-b']`), lues avant la confirmation (ex. depuis la
      // fiche du recours), sont relues : sinon un refus « dossier non confirmé » périmé masquait la demande de B.
      void queryClient.invalidateQueries({ queryKey: ['claims'] });
    },
    onError: (err) => {
      toast(apiErrorMessage(err, t('matching.toast.error'), t), 'ko');
    },
  });

  const decisionDisabled = !canDecide || decideMutation.isPending || reasonMissing;

  function resetAdverseForm() {
    setAdverseForm(null);
    setObjectMotif('');
    setObjectPrecision('');
    setObjectTried(null);
  }

  /** « Confirmer » : envoi direct, sauf quand revenir sur une décision exige un motif (formulaire de précision). */
  function confirmAsAdverse() {
    if (reasonRequired) setAdverseForm('confirm');
    else decideAsAdverse('confirm');
  }

  /** Partie B désignée : confirmer, ou s'opposer avec un motif (et sa précision quand le motif l'exige). */
  function decideAsAdverse(action: 'confirm' | 'reject') {
    if (!selected || !canDecide || decideMutation.isPending) return;
    const precision = objectPrecision.trim() || undefined;
    if (action === 'reject') {
      setObjectTried('reject');
      if (!chosenMotif || (chosenMotif.requiresText && !precision)) return;
      decideMutation.mutate({ action, reasonCode: chosenMotif.code, reason: precision });
      return;
    }
    // Revenir sur une décision déjà prise exige un motif (SEC-28) : la précision le porte.
    if (reasonRequired && !precision) {
      setObjectTried('confirm');
      return;
    }
    decideMutation.mutate({ action, reason: precision });
  }

  const decide = useCallback(
    (action: MatchDecisionAction) => {
      if (!selected || !canDecide || decideMutation.isPending || reasonMissing) return;
      // Pas de déclaration adverse : rien à confirmer ni rejeter.
      if (!selected.refB && (action === 'confirm' || action === 'reject')) return;
      decideMutation.mutate({ action, reason: rejectReason.trim() || undefined });
    },
    [selected, canDecide, decideMutation, rejectReason, reasonMissing],
  );

  // Retour client 01/12 : plus de raccourcis clavier C/R (ils n'étaient annoncés que dans la « Vue de confrontation », retirée).

  // Avis expert 01/12 (volet B) : la partie B (agence ou siège, le serveur tranche) peut présenter sa propre demande
  // sur le dossier de A une fois confirmé ; jamais la partie A, ni la place. Client 06/12 : même widget que la partie
  // déclarante, dans « Prochaine étape » ; aucun message de refus (rien n'est affiché quand B ne peut pas présenter).
  // Seulement sur un dossier confirmé, et quand B n'a pas sa propre déclaration (sinon : sa demande ordinaire).
  const viewerSide = selected?.parties?.viewerSide;
  const dossierConfirmed = selected ? (selected.parties?.confirmed ?? (selected.status === 'AUTO_CONFIRME' || selected.status === 'CONFIRME_MANUEL')) : false;
  const voletBClaimId =
    selected &&
    meCompany &&
    dossierConfirmed &&
    selected.claimAId &&
    !(mySide === 'B' && selected.claimBId) &&
    viewerSide !== 'A' &&
    (viewerSide === 'B' || meCompany !== selected.companyA)
      ? selected.claimAId
      : undefined;

  // Même clé que les dépendants d'un recours (`['claims', …]`) : relue après la présentation de la demande.
  const voletBQuery = useQuery({
    queryKey: ['claims', voletBClaimId, 'volet-b'],
    queryFn: () => apiGet<VoletBEligibility>(apiPath`/claims/${voletBClaimId!}/volet-b`),
    enabled: !!voletBClaimId && canOpenRecours,
    retry: false,
    // Toujours relue à l'ouverture de la fiche (jamais une réponse en cache d'avant la confirmation).
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const voletB = voletBClaimId && canOpenRecours && voletBQuery.data?.allowed ? voletBQuery.data : undefined;
  // Client 06/12 : le montant réclamé est celui saisi par la partie B, comme pour A (jamais multiplié ni divisé).
  const [voletBAmount, setVoletBAmount] = useState('');
  const voletBAmountValid = draftAmountOk(voletBAmount, undefined);
  const voletBMutation = useMutation({
    mutationFn: () => apiPost<RecoursItem>(apiPath`/claims/${voletBClaimId!}/volet-b`, { amount: Number(voletBAmount.replace(',', '.')) } satisfies VoletBRequest),
    onSuccess: (created) => {
      toast(t('matching.recoursDraft.toast.ok').replace('{ref}', created.reference), 'ok');
      setVoletBAmount('');
      invalidateRecoursDependents(queryClient);
    },
    onError: (err) => {
      // Client 06/12 : jamais de motif de refus du volet B affiché à la partie B (cas d'une condition perdue entre
      // l'affichage et l'envoi) : message générique, et le widget disparaît à la relecture des conditions.
      const refused = err instanceof ApiError && VOLET_B_REFUSALS.has(err.code);
      toast(refused ? t('matching.recoursDraft.toast.error') : apiErrorMessage(err, t('matching.recoursDraft.toast.error'), t), 'ko');
      if (refused) void queryClient.invalidateQueries({ queryKey: ['claims', voletBClaimId, 'volet-b'] });
    },
  });

  // Pièces de preuve : celles de SON dossier pour une compagnie ; celles de la déclaration A pour la place.
  const evidenceClaimId = selected ? (meCompany ? myClaimId : selected.claimAId) : undefined;

  const draftPanel = (
    <RecoursDraftPanel
      loading={myClaimQuery.isLoading}
      claim={draftClaim}
      amount={draftAmount}
      onAmountChange={setDraftAmount}
      amountValid={draftAmountValid}
      max={draftMax}
      onSubmit={() => createRecoursMutation.mutate()}
      pending={createRecoursMutation.isPending}
      t={t}
      locale={locale}
    />
  );

  // Partie B (volet B) : même widget ; conditions servies par le serveur (dossier éligible et confirmé, part de A > 0 %).
  const voletBPanel =
    voletB && selected ? (
      <RecoursDraftPanel
        loading={false}
        claim={{
          id: selected.claimAId,
          company: meCompany ?? '',
          counterpartyCompany: selected.companyA,
          eligibilityVerdict: 'ELIGIBLE_IDA',
          // Part de NOTRE assuré (B) : complément de celle de A, pour information.
          ...(voletB.shareA !== undefined ? { responsabiliteDeclareeA: Math.round((100 - voletB.shareA) * 100) / 100 } : {}),
        }}
        amount={voletBAmount}
        onAmountChange={setVoletBAmount}
        amountValid={voletBAmountValid}
        freeAmount
        onSubmit={() => voletBMutation.mutate()}
        pending={voletBMutation.isPending}
        t={t}
        locale={locale}
      />
    ) : null;

  return (
    <div className="mt-screen">
      <FolioHeader
        title={t('matching.title')}
        actions={
          <Link href="/matching" className="mt-back-link">
            <ArrowLeft size={16} strokeWidth={2.2} aria-hidden="true" />
            {t('matching.detail.back')}
          </Link>
        }
      />

      <aside className="sheet mt-panel" aria-label={t('matching.panel.title')}>
        <div className="sheet-head">
          <span>
            {t('matching.panel.titleFor')}
            {selected ? (
              <>
                {' '}
                <span className="mt-panel-id" title={selected.id}>
                  {dossierNumber(selected)}
                </span>
              </>
            ) : null}
          </span>
        </div>
        <div className="sheet-body">
          {itemQuery.isLoading ? (
            <p className="mt-muted">{t('common.loading')}</p>
          ) : !selected ? (
            <div className="note ko" role="alert">
              <span>{t('common.error')}</span>
              <button type="button" onClick={() => itemQuery.refetch()}>
                {t('common.retry')}
              </button>
            </div>
          ) : (
            <>
              <div className="mt-panel-score">
                <ScoreMeter score={selected.score} thresholds={thresholds} t={t} wide pending={!selected.refB} />
                <StatusPill row={selected} recours={selectedRecours} t={t} />
              </div>

              {/* Avis expert 01/12 : sur une ligne entre deux agences d'une même compagnie, quelle agence est A et laquelle est B. */}
              <SameCompanyAgencies row={selected} className="mt-agencies-detail" />

              {selectedStage ? <DossierStepper stage={selectedStage} noAdverse={!selected.refB} t={t} /> : null}

              {/* Avis expert 01/12 : bloc « Parties au sinistre » (absent : lecteur non habilité, ex. Commission non saisie). */}
              {selected.parties ? <PartiesBlock parties={selected.parties} /> : null}

              {/* Client 06/12 : plus de variante « recours » (référence, étape, montant, délai, actions, lien) : la réponse à
                  un recours se fait seulement dans l'onglet « Recours ». Restent la demande d'indemnisation à présenter
                  (partie A, ou partie B au volet B avec le même widget) et l'indication de l'étape. */}
              {selectedStage && (voletBPanel || !selectedRecours) ? (
                <section className="mt-next" aria-label={t('matching.dossier.next')}>
                  <strong className="mt-next-title">{t('matching.dossier.next')}</strong>
                  {voletBPanel ? (
                    voletBPanel
                  ) : draftActive ? (
                    <>
                      {selectedStage.key === 'SANS_ADVERSE' ? (
                        <p className="note mt-note" role="note">
                          {t('matching.dossier.noAdverseAnnexe2')}
                        </p>
                      ) : null}
                      {draftPanel}
                    </>
                  ) : (
                    <p className="mt-next-text">{t(`matching.dossier.hint.${selectedStage.key}` as TranslationKey)}</p>
                  )}
                </section>
              ) : null}

              {selected.masked ? (
                <p className="note mt-note" role="note">
                  {t('matching.masked.note')}
                </p>
              ) : null}
              {selected.withheld && selected.withheld.length > 0 ? (
                <p className="note mt-note" role="note">
                  {t('matching.withheld.note')}
                </p>
              ) : null}

              {/* Revue UI/UX 2026-11-02 : sans déclaration B, AUCUN des 6 critères n'a pu être
                  comparé — répéter 6 fois la même ligne grisée « Pas de déclaration adverse à
                  comparer » n'apporte rien, un seul message clair remplace la liste entière.
                  Dès qu'une déclaration B existe, chaque critère redevient individuellement
                  pertinent (concordant/discordant) et la liste complète réapparaît. */}
              {!selected.refB ? (
                // Avis expert 30/11 : la partie B désignée ne déclare pas de second dossier — pas d'attente de « déclaration adverse » à lui afficher.
                meCompany && meCompany !== selected.companyA ? null : (
                  <p className="note mt-note" role="status">
                    {t('matching.criteria.noAdverse')}
                  </p>
                )
              ) : (
                <ul className="mt-crit" aria-label={t('matching.panel.criteria')}>
                  {CRITERIA_WEIGHTS.map((c) => {
                    const ok = selected.criteria[c.key];
                    const state = ok ? 'ok' : 'ko';
                    return (
                      <li key={c.key} className={`mt-crit-item is-${state}`}>
                        <span className="mt-crit-icon" aria-hidden="true">
                          {ok ? <Check size={15} strokeWidth={2.2} /> : <X size={15} strokeWidth={2.2} />}
                        </span>
                        <span className="mt-crit-body">
                          <span className="mt-crit-label">{t(c.label)}</span>
                          <span className="mt-crit-sub">{t(ok ? c.sub.ok : c.sub.ko)}</span>
                        </span>
                        {/* Critère pondéré (B.5) — fraction réelle poids/poids (ou 0/poids) : l'algorithme
                            réel n'accorde jamais de crédit partiel (voir `MATCH_WEIGHTS`, matching.scoring.ts back).
                            e-constat partagé : poids 0, c'est la clé exacte (score 100 d'office). */}
                        <span className="mt-crit-val">{c.weight === 0 ? t('matching.criteria.exactKey') : `${ok ? c.weight : 0}/${c.weight}`}</span>
                      </li>
                    );
                  })}
                </ul>
              )}

              {selected.status === 'REJETE' && selected.rejectReason ? (
                <p className="note ko mt-note">
                  {t('matching.rejectReason')}: {selected.rejectReason}
                </p>
              ) : null}

              {selected.confirmedBy ? (
                <p className="mt-decided">
                  <span>
                    {t('matching.decidedBy')}: {selected.confirmedBy}
                  </span>
                  {selected.confirmedByCompany && selected.confirmedByCompany !== 'PLACE' ? <CoChip code={selected.confirmedByCompany} /> : null}
                  {selected.confirmedAt ? <span>({formatDateTime(selected.confirmedAt)})</span> : null}
                </p>
              ) : null}

              {adverseMode ? (
                adverseDecided ? null : (
                  <section className="mt-adverse" aria-label={t('matching.adverse.title').replace('{company}', selected.companyA)}>
                    <strong className="mt-next-title">{t('matching.adverse.title').replace('{company}', selected.companyA)}</strong>
                    <p className="mt-next-text">{t('matching.adverse.hint')}</p>
                    {!canDecide ? <p className="note warn mt-note">{t('common.forbidden')}</p> : null}
                    {adverseForm === null ? (
                      <div className="mt-actions">
                        <button type="button" className="btn-primary mt-btn" disabled={!canDecide || decideMutation.isPending} onClick={confirmAsAdverse}>
                          <Check size={16} strokeWidth={2.2} aria-hidden="true" />
                          {t('matching.adverse.confirm')}
                        </button>
                        <button type="button" className="mt-btn mt-btn-danger" disabled={!canDecide || decideMutation.isPending} onClick={() => setAdverseForm('reject')}>
                          <X size={16} strokeWidth={2.2} aria-hidden="true" />
                          {t('matching.adverse.object')}
                        </button>
                      </div>
                    ) : (
                      <div role="group" aria-label={t(adverseForm === 'reject' ? 'matching.adverse.object' : 'matching.adverse.confirm')}>
                        {adverseForm === 'reject' ? (
                          <>
                            <label htmlFor="adverse-motif" className="mt-reason-label">
                              {t('matching.adverse.motif')}
                            </label>
                            <select
                              id="adverse-motif"
                              className="mt-reason"
                              value={objectMotif}
                              disabled={!canDecide || decideMutation.isPending}
                              aria-invalid={objectTried === 'reject' && !chosenMotif ? true : undefined}
                              onChange={(e) => setObjectMotif(e.target.value)}
                            >
                              <option value="">{t('matching.adverse.motif.placeholder')}</option>
                              {admittedMotifs.map((m) => (
                                <option key={m.code} value={m.code}>
                                  {m.label}
                                </option>
                              ))}
                            </select>
                          </>
                        ) : null}
                        <label htmlFor="adverse-precision" className="mt-reason-label">
                          {(adverseForm === 'reject' && chosenMotif?.requiresText) || (adverseForm === 'confirm' && reasonRequired) ? t('matching.adverse.precision.required') : t('matching.adverse.precision')}
                        </label>
                        <input
                          id="adverse-precision"
                          className="mt-reason"
                          type="text"
                          value={objectPrecision}
                          maxLength={500}
                          disabled={!canDecide || decideMutation.isPending}
                          onChange={(e) => setObjectPrecision(e.target.value)}
                        />
                        {objectTried === 'reject' && !chosenMotif ? <p className="mt-reason-hint">{t('matching.adverse.motifMissing')}</p> : null}
                        {(objectTried === 'reject' && chosenMotif?.requiresText && !objectPrecision.trim()) || (objectTried === 'confirm' && reasonRequired && !objectPrecision.trim()) ? (
                          <p className="mt-reason-hint">{objectTried === 'confirm' ? t('matching.reason.requiredHint') : t('matching.adverse.precisionMissing')}</p>
                        ) : null}
                        <div className="mt-actions">
                          <button type="button" className="mt-btn mt-btn-soft" disabled={decideMutation.isPending} onClick={resetAdverseForm}>
                            {t('common.cancel')}
                          </button>
                          <button type="button" className="btn-primary mt-btn" disabled={!canDecide || decideMutation.isPending} onClick={() => decideAsAdverse(adverseForm)}>
                            {t('matching.adverse.send')}
                          </button>
                        </div>
                      </div>
                    )}
                  </section>
                )
              ) : selected.refB ? (
                <>
                  {!canDecide ? <p className="note warn mt-note">{t('common.forbidden')}</p> : null}

                  <label htmlFor="reject-reason" className="mt-reason-label">
                    {reasonRequired ? t('matching.action.reasonRequired') : t('matching.action.reason')}
                  </label>
                  <input
                    id="reject-reason"
                    className="mt-reason"
                    type="text"
                    value={rejectReason}
                    maxLength={500}
                    required={reasonRequired}
                    aria-required={reasonRequired}
                    onChange={(e) => setRejectReason(e.target.value)}
                    disabled={!canDecide}
                  />
                  {reasonMissing && canDecide ? <p className="mt-reason-hint">{t('matching.reason.requiredHint')}</p> : null}

                  <div className="mt-actions">
                    <button type="button" className="btn-primary mt-btn" disabled={decisionDisabled} onClick={() => decide('confirm')}>
                      <Check size={16} strokeWidth={2.2} aria-hidden="true" />
                      {t('matching.action.confirmMatch')}
                    </button>
                    <button type="button" className="mt-btn mt-btn-danger" disabled={decisionDisabled} onClick={() => decide('reject')}>
                      <X size={16} strokeWidth={2.2} aria-hidden="true" />
                      {t('matching.action.reject')}
                    </button>
                    <button type="button" className="mt-btn mt-btn-soft" disabled={decisionDisabled} onClick={() => decide('complement')}>
                      <MessageSquareText size={16} strokeWidth={2} aria-hidden="true" />
                      {t('matching.action.requestComplement')}
                    </button>
                  </div>
                </>
              ) : (
                // Rien à confirmer ni rejeter : la ligne s'appariera d'elle-même à l'arrivée de la déclaration adverse.
                <p className="note mt-note" role="note">
                  {t('matching.dossier.noAdverseDecision')}
                </p>
              )}

              <DecisionHistory query={decisionsQuery} locale={locale} t={t} />

              {evidenceClaimId ? (
                <section className="mt-history" aria-label={t('matching.dossier.evidence')}>
                  <strong className="mt-history-title">{t('matching.dossier.evidence')}</strong>
                  <AttachmentsPanel key={evidenceClaimId} claimId={evidenceClaimId} />
                </section>
              ) : null}
            </>
          )}
        </div>
      </aside>

      {/* Retour client 01/12 : la section « Vue de confrontation » (confrontation champ par champ, véhicules A/B,
          raccourcis clavier) est retirée ; la décision se prend dans le panneau du dossier ci-dessus. */}

      {/* Client 06/12 : la carte « Responsabilité » (déclarations A/B : circonstances, cas du barème, catégorie de
          véhicule, taux déclaré) est retirée de la fiche. */}
    </div>
  );
}

/** SEC-28 — historique des décisions d'une ligne (`GET /matching/:id/decisions`), ordre chronologique. */
function DecisionHistory({
  query,
  locale,
  t,
}: {
  query: { data?: MatchDecisionHistoryEntry[]; isLoading: boolean; error: unknown; refetch: () => unknown };
  locale: string;
  t: (key: TranslationKey) => string;
}) {
  const entries = query.data ?? [];
  return (
    <section aria-label={t('matching.history.title')} className="mt-history">
      <strong className="mt-history-title">{t('matching.history.title')}</strong>
      {query.isLoading ? (
        <p className="mt-history-empty">{t('common.loading')}</p>
      ) : query.error ? (
        <div className="note ko" role="alert">
          <span>{t('common.error')}</span>
          <button type="button" onClick={() => query.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      ) : entries.length === 0 ? (
        <p className="mt-history-empty">{t('matching.history.empty')}</p>
      ) : (
        <ol className="mt-history-list">
          {entries.map((d) => (
            <li key={d.id}>
              <div className="mt-history-row">
                <strong>{ACTION_LABEL[d.action] ? t(ACTION_LABEL[d.action]) : d.action}</strong>
                <span className="mono">
                  {d.previousStatus} → {d.newStatus}
                </span>
              </div>
              <div>
                {formatDateTime(d.decidedAt)} · {t('matching.history.by')} {d.decidedBy}
                {d.decidedByCompany ? ` (${d.decidedByCompany})` : ''}
              </div>
              {d.reason ? (
                <div>
                  {t('matching.history.reason')} : {d.reason}
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/**
 * Étape « Demande d'indemnisation (Annexe 2) » de la fiche dossier, pour la
 * compagnie créancière : liste de contrôle des conditions RÉELLES du dossier
 * (éligibilité IDA, partie tierce, montant, responsabilité déclarée de notre
 * assuré), montant pré-rempli (expertisé, sinon estimé) modifiable sans étape
 * de validation supplémentaire, puis un seul clic pour présenter l'Annexe 2.
 * Le backend reste seul juge (mêmes règles, `ClaimsService.openRecours`).
 */
function RecoursDraftPanel({
  loading,
  claim,
  amount,
  onAmountChange,
  amountValid,
  max,
  freeAmount = false,
  onSubmit,
  pending,
  t,
  locale,
}: {
  loading: boolean;
  claim?: ClaimForRecoursDraft;
  amount: string;
  onAmountChange: (value: string) => void;
  amountValid: boolean;
  max?: number;
  /** Client 06/12 (volet B) : la partie B saisit son montant, sans montant de dossier à reprendre ni plafond. */
  freeAmount?: boolean;
  onSubmit: () => void;
  pending: boolean;
  t: (key: TranslationKey) => string;
  locale: string;
}) {
  if (loading || !claim) return <p className="mt-history-empty">{t('common.loading')}</p>;

  const eligible = claim.eligibilityVerdict === 'ELIGIBLE_IDA';
  const resp = claim.responsabiliteDeclareeA;
  const ownFault = resp === 100;
  const checks: { ok: boolean | null; label: string }[] = [
    { ok: eligible, label: eligible ? t('matching.recoursDraft.check.eligible') : t('matching.recoursDraft.check.ineligible') },
    { ok: !!claim.counterpartyCompany, label: claim.counterpartyCompany ? `${t('matching.recoursDraft.check.counterparty')} ${claim.counterpartyCompany}` : t('matching.recoursDraft.check.noCounterparty') },
    ...(freeAmount
      ? []
      : [{ ok: max !== undefined, label: max !== undefined ? `${t('matching.recoursDraft.check.amount')} ${max.toLocaleString(locale)} DA` : t('matching.recoursDraft.check.noAmount') }]),
    {
      ok: resp === undefined ? null : !ownFault,
      label: resp === undefined ? t('matching.recoursDraft.check.respUnknown') : ownFault ? t('matching.recoursDraft.check.respFull') : t('matching.recoursDraft.check.resp').replace('{n}', String(resp)),
    },
  ];
  const blocked = !eligible || !claim.counterpartyCompany || (!freeAmount && max === undefined) || ownFault;

  return (
    <section className="mt-history" aria-label={t('matching.recoursDraft.title')}>
      <strong className="mt-history-title">{t('matching.recoursDraft.title')}</strong>
      <ul className="mt-checks" aria-label={t('matching.recoursDraft.checks')}>
        {checks.map((c) => (
          <li key={c.label} className={`mt-check is-${c.ok === null ? 'pending' : c.ok ? 'ok' : 'ko'}`}>
            <span className="mt-crit-icon" aria-hidden="true">
              {c.ok === null ? <Minus size={14} strokeWidth={2.2} /> : c.ok ? <Check size={14} strokeWidth={2.2} /> : <X size={14} strokeWidth={2.2} />}
            </span>
            <span>{c.label}</span>
          </li>
        ))}
      </ul>
      {blocked || !claim.counterpartyCompany ? (
        <p className="note warn mt-note" role="status">
          {ownFault ? t('matching.recoursDraft.blockedOwnFault') : t('matching.recoursDraft.notEligible')}
        </p>
      ) : (
        <RecoursDraftForm counterparty={claim.counterpartyCompany} amount={amount} onAmountChange={onAmountChange} amountValid={amountValid} max={max} onSubmit={onSubmit} pending={pending} t={t} locale={locale} />
      )}
    </section>
  );
}

function RecoursDraftForm({
  counterparty,
  amount,
  onAmountChange,
  amountValid,
  max,
  onSubmit,
  pending,
  t,
  locale,
}: {
  counterparty: string;
  amount: string;
  onAmountChange: (value: string) => void;
  amountValid: boolean;
  max?: number;
  onSubmit: () => void;
  pending: boolean;
  t: (key: TranslationKey) => string;
  locale: string;
}) {
  return (
    <>
      <p className="mt-history-empty">{t('matching.recoursDraft.intro')}</p>
      <div className="mt-decided">
        <span>{t('matching.recoursDraft.to')}</span>
        <CoChip code={counterparty} />
      </div>
      <label htmlFor="recours-draft-amount" className="mt-reason-label">
        {t('matching.recoursDraft.amount')}
      </label>
      <input
        id="recours-draft-amount"
        className="mt-reason mono"
        inputMode="decimal"
        value={amount}
        aria-invalid={!amountValid}
        aria-describedby="recours-draft-amount-hint"
        onChange={(e) => onAmountChange(e.target.value)}
      />
      <p id="recours-draft-amount-hint" className="mt-reason-hint">
        {max !== undefined ? t('matching.recoursDraft.amountHint').replace('{max}', `${max.toLocaleString(locale)} DA`) : t('matching.recoursDraft.amountHint.free')}
      </p>
      <div className="mt-actions">
        <button type="button" className="btn-primary mt-btn" disabled={!amountValid || pending} onClick={onSubmit}>
          {pending ? t('common.loading') : t('matching.recoursDraft.submit')}
        </button>
      </div>
    </>
  );
}
