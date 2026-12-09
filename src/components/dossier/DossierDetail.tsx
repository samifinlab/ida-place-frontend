'use client';

import { useIsMutating, useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, PencilLine } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ReactNode, useEffect, useState } from 'react';
import { AttachmentsPanel } from '@/components/documents/AttachmentsPanel';
import { Tag, TagTone } from '@/components/ui/Tag';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet, apiGetBlob, apiPath } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import { useAuth } from '@/lib/auth-context';
import { isCompanyRole } from '@/lib/auth/roles';
import { useApiErrorMessage } from '@/lib/error-message';
import { canRectify } from '@/lib/rectification';
import { saveBlob } from '@/lib/save-blob';
import { ClaimClassement, ClaimRevisionView, ClaimView } from '@/lib/types';
import { ClaimAgencyCell } from './ClaimAgencies';
import { formatDate, formatDateTime } from '@/lib/date-format';
import { EligibilityCard } from './EligibilityCard';
import { listHref, readListState } from './list-state';
import { rectifyMutationKey, RectificationDialog, RectificationOutcome, RevisionHistory, useRevisionHistory } from './RectificationPanel';

export function claimStateTone(state: string | undefined): TagTone {
  if (state === 'REGLE') return 'ok';
  if (state === 'HORS_IDA' || state === 'FORCLOS' || state === 'REJETE' || state === 'ANNULE') return 'ko';
  if (state === 'EN_RECOURS' || state === 'A_APPARIER') return 'warn';
  // Avis expert 06/12 : « Clos sans suite » (classement par la Commission), teinte neutre, comme les états non qualifiés.
  return 'a';
}

/** Montant + unité « DA » — le nombre reste formaté par `Intl` (séparateurs de la langue), même idiome que `/monthly`. */
export function formatDzd(amount: number | undefined, locale: string, signed = false): string {
  // Retour client 28/11 : montant absent = case vide (pas de tiret cadratin).
  if (amount === undefined) return '';
  try {
    return `${typographicMinus(new Intl.NumberFormat(locale, { maximumFractionDigits: 0, signDisplay: signed ? 'exceptZero' : 'auto' }).format(amount))} DA`;
  } catch {
    return `${amount.toLocaleString()} DA`;
  }
}

/** Signe moins typographique (« −6 500 DA », maquette) plutôt que le trait d'union d'`Intl`. */
function typographicMinus(s: string): string {
  return s.replace(/-/g, '−');
}

/** Date d'un dossier affichée JJ/MM/AAAA (retour client 28/11) ; absente : chaîne vide (case vide). */
export function formatClaimDate(iso: string | undefined, _locale?: string): string {
  return formatDate(iso);
}

function formatPct(ratio: number, locale: string): string {
  try {
    return typographicMinus(new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1, minimumFractionDigits: 1, signDisplay: 'exceptZero' }).format(ratio));
  } catch {
    return `${(ratio * 100).toFixed(1)} %`;
  }
}

/**
 * Fiche d'un dossier en page entière (`/dossiers/[id]`, retour client 2026-11-17, maquette
 * `dossier-detail.png`) — remplace la fenêtre ouverte depuis la liste. Même scission que
 * `/exchanges/[id]` et `/matching/[id]` : la page fait sa propre requête (`GET /claims/:id`).
 *
 * Toutes les informations déjà renvoyées par l'API (B.3/B.5, barème Art. 14, SEC-26/27) restent
 * affichées : en-tête (n°, état, éligibilité, création, canal, montants), parties et responsabilité
 * (avec les agences du dossier), accident, historique des versions, éligibilité IDA, pièces de
 * preuve (`AttachmentsPanel claimId`, décision Product Owner 2026-10-25) ; l'annulation logique
 * (incident 2026-11-09) et le masquage SEC-26 sont signalés en tête de page.
 */
export function DossierDetail({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const { me } = useAuth();
  const [rectOpen, setRectOpen] = useState(false);
  // Lot 2 : issue de la dernière demande envoyée (appliquée, visa de la place, ou acceptation de l'adverse).
  const [outcome, setOutcome] = useState<ClaimRevisionView | null>(null);

  // Clé partagée avec l'ancienne fiche : après une rectification, l'invalidation de `['claims']` la relit.
  const query = useQuery({
    queryKey: ['claims', 'detail', id],
    queryFn: () => apiGet<ClaimView>(apiPath`/claims/${id}`),
  });
  const history = useRevisionHistory(id);
  // Envoi en cours (rectification ou pièce jointe) : « Rectifier » reste inactif jusqu'à son issue.
  const sending = useIsMutating({ mutationKey: rectifyMutationKey(id) }) > 0;
  const c = query.data;

  // « Retour aux dossiers » : la liste telle qu'on l'a laissée. Ouverte depuis la liste, la fiche revient en
  // arrière dans l'historique (filtres, page et défilement retrouvés) ; sinon, lien vers les derniers
  // paramètres connus de la liste. Lu après le montage (stockage de session, jamais côté serveur).
  const router = useRouter();
  const [backQuery, setBackQuery] = useState('');
  const [fromList, setFromList] = useState(false);
  useEffect(() => {
    const stored = readListState();
    if (!stored) return;
    setBackQuery(stored.query);
    if (stored.openedId === id) setFromList(true);
  }, [id]);

  const back = (
    <Link
      href={listHref(backQuery)}
      className="dd-back"
      onClick={(e) => {
        if (!fromList || window.history.length <= 1 || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        router.back();
      }}
    >
      <ArrowLeft size={16} strokeWidth={2} aria-hidden="true" />
      {t('dossiers.detail.back')}
    </Link>
  );

  if (!c) {
    // 400 : identifiant mal formé (`/dossiers/abc`, l'API attend un UUID) — même message qu'un dossier absent.
    const notFound = query.error instanceof ApiError && [400, 403, 404].includes(query.error.status);
    return (
      <div className="dd-screen">
        {back}
        <h1 className="dd-title dd-title-pending">{t('dossiers.title')}</h1>
        {query.isLoading ? (
          <p className="dd-empty">{t('common.loading')}</p>
        ) : (
          <div className="note ko" role="alert">
            <span>{notFound ? t('dossiers.detail.notFound') : t('common.error')}</span>
            {notFound ? null : (
              <button type="button" onClick={() => query.refetch()}>
                {t('common.retry')}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  const notSet = <span className="dd-muted">{t('common.notSet')}</span>;
  // Retour client 2026-11-11 : les pièces de preuve d'un dossier sont réservées à la compagnie
  // déclarante et aux rôles de place (décision PO 2026-10-25, `DocumentsService.assertClaimEvidenceAccess`,
  // 404 sinon) : la partie adverse voit ce que la règle dit, sans appel ni formulaire.
  // Accès direct à la page : tant que le profil (`GET /me`) n'est pas chargé, rien n'est demandé à l'API.
  const evidenceAllowed = !!me && (!isCompanyRole(me.role) || me.company === c.company);
  // Avis expert 30/11 : la partie adverse désignée lit une partie des pièces (constat ; expertise, PV et témoignages
  // après recours), sans rien déposer — le tri est fait par l'API.
  const evidenceAdverse = !!me && isCompanyRole(me.role) && me.company !== c.company && me.company === c.counterpartyCompany;
  // Avis expert 30/11 : champs non communiqués au lecteur (partie adverse avant recours) — « Non communiqué ».
  const withheld = new Set(c.withheld ?? []);
  const withheldNode = <span className="dd-muted">{t('common.withheld')}</span>;
  const shownUnless = (field: string, node: ReactNode) => (withheld.has(field) ? withheldNode : node);
  const allowed = canRectify(me, c);
  const yesNo = (v: boolean | undefined) => (v === undefined ? notSet : v ? t('common.yes') : t('common.no'));
  const list = (v: number[] | undefined) => (v && v.length > 0 ? v.join(', ') : notSet);
  const pct = (v: number | undefined) => (v === undefined ? notSet : `${v} %`);
  const mono = (v: string | undefined) => (v ? <span className="mono">{v}</span> : notSet);

  // Retour client 26/11 : le montant estimé n'est plus saisi — l'API renvoie 0 pour « absent » ; sans montant estimé,
  // seul le montant réclamé s'affiche (ni 0 DA, ni écart calculé contre 0).
  const estimated = c.estimatedAmount !== undefined && c.estimatedAmount > 0 ? c.estimatedAmount : undefined;
  const gap = estimated !== undefined && c.expertAmount !== undefined ? c.expertAmount - estimated : undefined;
  const gapRatio = gap !== undefined && estimated ? gap / estimated : undefined;

  const parties: Array<{ label: string; a: ReactNode; b: ReactNode; strong?: boolean }> = [
    { label: t('dossiers.detail.parties.company'), a: <strong>{c.company}</strong>, b: c.counterpartyCompany ? <strong>{c.counterpartyCompany}</strong> : notSet },
    { label: t('dossiers.detail.parties.agency'), a: <ClaimAgencyCell claim={c} field="agency" />, b: <ClaimAgencyCell claim={c} field="counterpartyAgency" /> },
    { label: t('dossiers.detail.parties.identity'), a: c.assureIdentite ?? notSet, b: c.assureBIdentite ?? notSet },
    { label: t('dossiers.detail.parties.plate'), a: mono(c.plateA), b: mono(c.plateB) },
    { label: t('dossiers.detail.parties.police'), a: mono(c.policeA), b: mono(c.policeB) },
    {
      label: t('dossiers.detail.parties.validity'),
      a: c.validiteADebut || c.validiteAFin ? `${formatClaimDate(c.validiteADebut, locale) || '?'} / ${formatClaimDate(c.validiteAFin, locale) || '?'}` : notSet,
      b: notSet,
    },
    { label: t('dossiers.detail.parties.vehicleCategory'), a: shownUnless('vehicleCategoryA', c.vehicleCategoryA ?? notSet), b: shownUnless('vehicleCategoryB', c.vehicleCategoryB ?? notSet) },
    { label: t('dossiers.detail.parties.circonstances'), a: list(c.circonstancesA), b: list(c.circonstancesB) },
    {
      label: t('dossiers.detail.parties.responsabilite'),
      a: shownUnless('responsabiliteDeclareeA', pct(c.responsabiliteDeclareeA)),
      b: shownUnless('responsabiliteDeclareeB', pct(c.responsabiliteDeclareeB)),
      strong: true,
    },
  ];

  const accident: Array<{ label: string; value: ReactNode }> = [
    { label: t('dossiers.detail.field.accidentDate'), value: c.accidentDate ? formatClaimDate(c.accidentDate, locale) : notSet },
    { label: t('dossiers.detail.field.accidentTime'), value: c.accidentTime ?? notSet },
    { label: t('dossiers.detail.field.lieuAccident'), value: c.lieuAccident ?? notSet },
    { label: t('dossiers.detail.field.commune'), value: c.commune ?? notSet },
    { label: t('dossiers.detail.field.wilaya'), value: c.wilaya ?? notSet },
    { label: t('dossiers.detail.field.territoire'), value: c.territoire ? t(`dossiers.territoire.${c.territoire}` as TranslationKey) : notSet },
    { label: t('dossiers.detail.field.nombreVehicules'), value: c.nombreVehicules ?? notSet },
    { label: t('dossiers.detail.field.dateDeclaration'), value: c.dateDeclaration ? formatClaimDate(c.dateDeclaration, locale) : notSet },
    { label: t('dossiers.detail.field.dateDemandeRecours'), value: shownUnless('dateDemandeRecours', c.dateDemandeRecours ? formatClaimDate(c.dateDemandeRecours, locale) : notSet) },
    { label: t('dossiers.detail.field.dommagesCorporels'), value: yesNo(c.dommagesCorporelsDeclares) },
    { label: t('dossiers.detail.field.constatSigne'), value: yesNo(c.constatAmiableSigneDeuxParties) },
  ];

  // Retour client 01/12 : accident entre deux agences d'une même compagnie = dossier IDA ordinaire (plus de badge dédié).
  const eligibilityTag = c.eligibilityVerdict ? <Tag tone={c.eligibilityVerdict === 'ELIGIBLE_IDA' ? 'ok' : 'ko'}>{t(`dossiers.eligibility.${c.eligibilityVerdict}` as TranslationKey)}</Tag> : null;

  return (
    <div className="dd-screen">
      {back}

      {/* Dossier annulé logiquement (annulation directe, ou quatre yeux avant le 22/11) — jamais supprimé, il reste lisible. */}
      {c.state === 'ANNULE' ? (
        <div className="note ko" role="status">
          <div>
            <strong className="dd-note-title">{t('dossiers.cancelled.title')}</strong>
            {c.cancellation?.motif === 'ANNULATION_DIRECTE' ? (
              // Retours 22/11 : annulation directe — une seule personne, motif saisi.
              <span>
                {t('dossiers.cancelled.motif')} : {c.cancellation.reason ?? t('common.notSet')} · {t('dossiers.cancelled.by')} : {c.cancellation.approvedBy} · {t('dossiers.cancelled.at')} :{' '}
                {formatClaimDate(c.cancellation.at, locale)}
              </span>
            ) : c.cancellation ? (
              <span>
                {t('dossiers.cancelled.motif')} : {t(`cancellations.motif.${c.cancellation.motif}` as TranslationKey)} · {t('dossiers.cancelled.decisionRef')} :{' '}
                <span className="mono">{c.cancellation.decisionRef}</span> · {t('dossiers.cancelled.proposedBy')} : {c.cancellation.proposedBy} · {t('dossiers.cancelled.approvedBy')} :{' '}
                {c.cancellation.approvedBy} · {t('dossiers.cancelled.at')} : {formatClaimDate(c.cancellation.at, locale)}
                {c.cancellation.keptRef ? (
                  <>
                    {' '}
                    · {t('dossiers.cancelled.keptRef')} : <span className="mono">{c.cancellation.keptRef}</span>
                  </>
                ) : null}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
      {c.masked ? (
        <p className="note warn" role="status">
          {t('dossiers.detail.masked')}
        </p>
      ) : null}
      {withheld.size > 0 ? (
        <p className="note" role="status">
          {t('dossiers.detail.withheld')}
        </p>
      ) : null}

      <section className="dd-card dd-head" aria-labelledby="dd-title">
        <div className="dd-head-top">
          <div className="dd-head-id">
            {/* Sans n° e-constat, le titre est la plaque de l'assuré déclarant : le surtitre le dit. */}
            <p className="dd-kicker">{t(!c.numEconstat && c.plateA ? 'dossiers.detail.kickerPlate' : 'dossiers.detail.kicker')}</p>
            <h1 id="dd-title" className="dd-title">
              {c.numEconstat || c.plateA || t('common.notSet')}
            </h1>
            <div className="dd-pills">
              {c.state ? <Tag tone={claimStateTone(c.state)}>{t(`dossiers.state.${c.state}` as TranslationKey)}</Tag> : null}
              {eligibilityTag}
            </div>
            <p className="dd-meta">
              {t('dossiers.detail.field.createdAt')} {formatClaimDate(c.createdAt, locale)} · {t('dossiers.detail.field.canalDeclaration')} :{' '}
              {c.canalDeclaration ? t(`dossiers.canal.${c.canalDeclaration}` as TranslationKey) : t('common.notSet')}
            </p>
          </div>
          {allowed ? (
            <button
              type="button"
              className="btn-outline dd-rectify"
              disabled={sending}
              onClick={() => {
                setOutcome(null);
                setRectOpen(true);
              }}
            >
              <PencilLine size={16} strokeWidth={2} aria-hidden="true" />
              {t('rectification.action')}
            </button>
          ) : null}
        </div>

        {outcome ? <RectificationOutcome rev={outcome} /> : null}

        <div className="dd-amounts">
          {estimated !== undefined ? (
            <>
              <div className="dd-amount">
                <span className="dd-amount-label">{t('dossiers.detail.field.estimatedAmount')}</span>
                <span className="dd-amount-value">{formatDzd(estimated, locale)}</span>
                <span className="dd-amount-hint">{t('dossiers.detail.amount.estimatedHint')}</span>
              </div>
              <ArrowRight className="dd-amount-arrow" size={20} strokeWidth={2} aria-hidden="true" />
            </>
          ) : null}
          <div className="dd-amount dd-amount-main">
            <span className="dd-amount-label">{t('dossiers.detail.field.expertAmount')}</span>
            <span className="dd-amount-value">{c.expertAmount !== undefined ? formatDzd(c.expertAmount, locale) : withheld.has('expertAmount') ? withheldNode : notSet}</span>
            {/* Avis expert 06/12 : dossier clos sans suite par la Commission, le montant réclamé n'est pas dû. */}
            {c.expertAmount !== undefined ? (
              <span className="dd-amount-hint">{t(c.state === 'CLOS_SANS_SUITE' ? 'dossiers.detail.amount.notDueHint' : 'dossiers.detail.amount.expertHint')}</span>
            ) : null}
          </div>
          {gap !== undefined ? (
            <div className="dd-amount">
              <span className="dd-amount-label">{t('dossiers.detail.amount.gap')}</span>
              <span className="dd-amount-value">{formatDzd(gap, locale, true)}</span>
              {gapRatio !== undefined ? <span className="dd-amount-hint">{t('dossiers.detail.amount.gapHint').replace('{pct}', formatPct(gapRatio, locale))}</span> : null}
            </div>
          ) : null}
        </div>
      </section>

      {c.classementsCommission?.length ? <ClassementsCard classements={c.classementsCommission} /> : null}

      <div className="dd-grid">
        <div className="dd-col">
          <section className="dd-card" aria-labelledby="dd-parties">
            <h2 id="dd-parties" className="dd-card-title">
              {t('dossiers.detail.card.parties')}
            </h2>
            <div className="dd-table-wrap">
              <table className="dd-parties">
                <thead>
                  <tr>
                    <td />
                    <th scope="col">{t('dossiers.detail.parties.declarant')}</th>
                    <th scope="col">{t('dossiers.detail.parties.tiers')}</th>
                  </tr>
                </thead>
                <tbody>
                  {parties.map((p) => (
                    <tr key={p.label} className={p.strong ? 'dd-strong' : undefined}>
                      <th scope="row">{p.label}</th>
                      <td>{p.a}</td>
                      <td>{p.b}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="dd-card" aria-labelledby="dd-accident">
            <h2 id="dd-accident" className="dd-card-title">
              {t('dossiers.detail.section.accident')}
            </h2>
            <dl className="dd-facts">
              {accident.map((f) => (
                <div key={f.label}>
                  <dt>{f.label}</dt>
                  <dd>{f.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          {/* Avis de l'expert métier 2026-11-09 (lot 1) : historique des versions, dans sa propre carte. */}
          <RevisionHistory claimId={c.id} createdAt={c.createdAt} />
        </div>

        <div className="dd-col">
          <EligibilityCard claim={c} verdictTag={eligibilityTag} notSet={notSet} />

          <section className="dd-card" aria-labelledby="dd-evidence">
            <h2 id="dd-evidence" className="dd-card-title">
              {t('dossiers.detail.evidence.title')}
            </h2>
            <p className="dd-card-sub">{t('dossiers.detail.evidence.subtitle')}</p>
            {!me ? (
              <p className="dd-empty">{t('common.loading')}</p>
            ) : evidenceAllowed ? (
              <AttachmentsPanel claimId={c.id} />
            ) : evidenceAdverse ? (
              <>
                <p className="note" role="note">
                  {t('dossiers.detail.attachments.adverse')}
                </p>
                <AttachmentsPanel claimId={c.id} readOnly />
              </>
            ) : (
              <p className="note" role="note">
                {t('dossiers.detail.attachments.reserved')}
              </p>
            )}
          </section>
        </div>
      </div>

      {rectOpen && allowed ? (
        <RectificationDialog
          claim={c}
          revisions={history.data}
          onClose={() => setRectOpen(false)}
          onDone={(rev) => {
            setOutcome(rev);
            setRectOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * Avis expert 06/12 (validé par le client) — demande du dossier classée sans suite par la Commission : affaire, motif,
 * PV de classement signé (téléchargeable par les deux agences et leurs sièges), montant réclamé « non dû ». Aucune
 * nouvelle demande de ce côté ; seule la Commission rouvre l'affaire (PV rectificatif).
 */
function ClassementsCard({ classements }: { classements: ClaimClassement[] }) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const errorMessage = useApiErrorMessage();
  const download = useMutation({
    mutationFn: (c: ClaimClassement) => apiGetBlob(apiPath`/commission/cases/${c.caseId ?? ''}/pv.pdf`),
    onSuccess: (blob, c) => saveBlob(blob, `${c.pvRef ?? 'PV-classement'}.pdf`),
    onError: (err: unknown) => toast(errorMessage(err, t('dossiers.classement.pvError')), 'ko'),
  });
  return (
    <section className="dd-card dd-classement" aria-labelledby="dd-classement">
      <h2 id="dd-classement" className="dd-card-title">
        {t('dossiers.classement.title')}
      </h2>
      {classements.map((c) => (
        <div key={c.recoursId} className="dd-classement-item">
          <p className="dd-classement-side">{t(`dossiers.classement.side.${c.side}` as TranslationKey)}</p>
          <dl className="dd-facts">
            <div>
              <dt>{t('dossiers.classement.case')}</dt>
              <dd className="mono">{c.caseReference ?? t('common.notSet')}</dd>
            </div>
            <div>
              <dt>{t('dossiers.classement.recours')}</dt>
              <dd className="mono">{c.recoursReference}</dd>
            </div>
            <div>
              <dt>{t('dossiers.classement.motif')}</dt>
              <dd>{c.motif ?? t('common.notSet')}</dd>
            </div>
            <div>
              <dt>{t('dossiers.classement.signedBy')}</dt>
              <dd>
                {c.validatedBy ?? t('common.notSet')}
                {c.validatedAt ? ` · ${formatDateTime(c.validatedAt)}` : ''}
                {c.pvRef ? (
                  <>
                    {' · '}
                    <span className="mono">{c.pvRef}</span>
                  </>
                ) : null}
              </dd>
            </div>
            <div>
              <dt>{t('dossiers.classement.amount')}</dt>
              <dd>
                <s>{formatDzd(c.amount, locale)}</s> <Tag tone="a">{t('dossiers.classement.notDue')}</Tag>
              </dd>
            </div>
          </dl>
          {c.caseId && c.pvRef ? (
            <div className="dd-classement-actions">
              <button type="button" className="btn-outline" disabled={download.isPending} onClick={() => download.mutate(c)}>
                {t('dossiers.classement.pv')}
              </button>
            </div>
          ) : null}
        </div>
      ))}
      <p className="note" role="note">
        {t('dossiers.classement.hint')}
      </p>
    </section>
  );
}
