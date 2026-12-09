'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowRight, Download } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { AttachmentsPanel, attachmentsQuery } from '@/components/documents/AttachmentsPanel';
import { RecoursActionsPanel } from '@/components/recours/RecoursActionsPanel';
import { CoChip } from '@/components/ui/CoChip';
import { Tag } from '@/components/ui/Tag';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet, apiGetBlob, apiPath } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { useApiErrorMessage } from '@/lib/error-message';
import { useRealtime } from '@/lib/realtime';
import { isCompanyActor, isInterAgencyRecours, recoursSides } from '@/lib/recours-actions';
import { saveBlob } from '@/lib/save-blob';
import { buildRecoursExchangeEvents } from '@/lib/recours-timeline';
import { formatDzd, shortId, StatePill, useCompanies } from '@/components/exchanges/exchanges-shared';
import { CrossedSegment, CrossedSwitch } from '@/components/exchanges/CrossedSwitch';
import { CommissionSeizure } from '@/app/exchanges/CommissionSeizure';
import { DeadlineMeter } from '@/app/exchanges/DeadlineMeter';
import { RecoursThread } from '@/app/exchanges/RecoursThread';
import { revisionsQueryKey } from '@/components/dossier/rectification-shared';
import { annexVersionCount } from '@/lib/rectification';
import { ClaimRevisionView, MeResponse, OppositionMotif, RecoursCrossed, RecoursHistoryEntry, RecoursItem, RecoursResponsibilitySplit } from '@/lib/types';
import { companyDisplayLabel } from '@/lib/company-label';
import { formatDate, formatDateTime } from '@/lib/date-format';
import { displayServerText } from '@/lib/blank-value';

/**
 * Sous-ensemble NON nominatif de `GET /claims/:id` affiché dans le détail
 * (n° e-constat, date et commune de l'accident) — le masquage des champs
 * nominatifs reste fait par l'API (SEC-26) ; rien d'autre n'est lu.
 */
interface RecoursClaimSummary {
  numEconstat?: string;
  accidentDate?: string;
  commune?: string;
  /** Retour client 25/11 : la demande va d'agence à agence — agences déclarante (A) et adverse (B). */
  company?: string;
  agency?: string | null;
  counterpartyCompany?: string;
  counterpartyAgency?: string | null;
}

/** Date « 07/09/2026 » (retour client 28/11 : un seul format de date). */
function shortDate(iso: string | undefined, _locale?: string): string {
  return formatDate(iso);
}

/**
 * Point de départ RÉEL du délai affiché (retour client 2026-11-10) : l'opposition pour l'Art. 12, la
 * contestation pour la réponse à la contestation (10 jours), la demande sinon (Art. 10, Art. 19).
 */
function timerStartAt(r: RecoursItem): string {
  if (r.timer.timerType === 'OPPOSITION_ART12' && r.opposition) return r.opposition.raisedAt;
  if (r.timer.timerType === 'REPONSE_CONTESTATION' && r.contestation) return r.contestation.raisedAt;
  return r.requestSentAt;
}

/**
 * Fiche d'un recours (`/exchanges/[id]`) — tout ce qui dépendait de
 * `selected`/`current` dans l'écran combiné d'origine (détail, pièces,
 * fil d'échanges inter-compagnies, actions d'opposition/contestation/
 * commission, Annexe 2/3/4, historique d'audit), extrait ici (2026-11-04)
 * pour que le registre (`/exchanges`) devienne une vraie liste plein écran
 * et que le détail devienne sa propre route — même logique métier, aucun
 * calcul ni requête changé. Fait ses propres requêtes à partir de `id`
 * plutôt que de dépendre d'une ligne déjà chargée par le registre
 * (`GET /recours/:id`) : le registre n'a plus besoin de charger la moindre
 * donnée de détail.
 */
export function ExchangeDetail({ id: routeId }: { id: string }) {
  const { t, locale } = useI18n();
  /**
   * Retour client 01/12, cas 50/50 : le sélecteur « Notre demande / Demande adverse » bascule TOUTE la fiche (fil,
   * parties, délai, décision, pièces) sur le recours croisé sans quitter la page ; l'URL suit (`replaceState`, lien
   * partageable). Une navigation vers une autre fiche (`routeId`) reprend la main.
   */
  const [id, setId] = useState(routeId);
  const [seenRouteId, setSeenRouteId] = useState(routeId);
  if (seenRouteId !== routeId) {
    setSeenRouteId(routeId);
    setId(routeId);
  }
  const { me } = useAuth();
  const { toast } = useToast();
  const errorMessage = useApiErrorMessage();
  // SEC-17 : l'historique d'audit des transitions est réservé aux rôles place.
  const placeUser = !!me && !isCompanyActor(me);

  const { companyByCode } = useCompanies();

  // SEC-07 : l'événement invalide les requêtes `['recours', …]` (dont cette fiche) — rechargées par l'API.
  useRealtime(['recours.timer']);

  const detailQuery = useQuery({
    queryKey: ['recours', 'detail', id],
    queryFn: () => apiGet<RecoursItem>(apiPath`/recours/${id}`),
  });
  const current = detailQuery.data;
  const crossed = current?.crossed ?? null;

  // Retour client 01/12, cas 50/50 : fiche du recours croisé chargée d'avance (même clé que sa propre fiche) —
  // la bascule du sélecteur est immédiate, sans écran de chargement.
  useQuery({
    queryKey: ['recours', 'detail', crossed?.id],
    queryFn: () => apiGet<RecoursItem>(apiPath`/recours/${crossed!.id}`),
    enabled: !!crossed,
  });

  const selectRecours = (next: string) => {
    setId(next);
    if (typeof window !== 'undefined') {
      // Lien partageable : `/exchanges/<id>` (dernier segment remplacé, préfixe éventuel conservé).
      const path = window.location.pathname.replace(/[^/]+\/?$/, encodeURIComponent(next));
      window.history.replaceState(window.history.state, '', `${path}${window.location.search}`);
    }
  };

  const historyQuery = useQuery({
    queryKey: ['recours', 'history', id],
    queryFn: () => apiGet<RecoursHistoryEntry[]>(apiPath`/recours/${id}/history`),
    enabled: placeUser,
  });

  // Dossier lié (lecture seule, facultatif) : en cas d'erreur/refus, les lignes correspondantes sont simplement omises.
  const claimQuery = useQuery({
    queryKey: ['claims', 'detail', current?.claimId],
    queryFn: () => apiGet<RecoursClaimSummary>(apiPath`/claims/${current!.claimId}`),
    enabled: !!current?.claimId,
    retry: false,
  });
  const claim = claimQuery.data;
  /**
   * Agence d'une partie de la demande : déclarante si c'est la compagnie du dossier, adverse sinon. Retour client
   * 01/12 : recours inter-agences (`from === to`) : `fromAgency`/`toAgency` du recours, à défaut agence déclarante
   * (demanderesse) et agence adverse du dossier (destinataire).
   */
  const agencyOf = (r: RecoursItem, role: 'from' | 'to'): string | undefined => {
    const explicit = role === 'from' ? r.fromAgency : r.toAgency;
    if (explicit) return explicit;
    if (isInterAgencyRecours(r)) return (role === 'from' ? claim?.agency : claim?.counterpartyAgency) ?? undefined;
    const code = role === 'from' ? r.from : r.to;
    return (code === claim?.company ? claim?.agency : code === claim?.counterpartyCompany ? claim?.counterpartyAgency : undefined) ?? undefined;
  };

  const motifsQuery = useQuery({
    queryKey: ['referential', 'opposition-motifs'],
    queryFn: () => apiGet<OppositionMotif[]>('/referential/opposition-motifs'),
  });
  // Libellés des motifs (fiche et fil d'échanges) ; la saisie elle-même vit dans `RecoursActionsPanel`.
  const motifs = motifsQuery.data ?? [];
  const motifLabels = useMemo(() => new Map(motifs.map((m) => [m.code, m.label])), [motifs]);

  // Rectification lot 2 (E8) : une annexe émise puis concernée par une rectification porte
  // « Version n — annule et remplace ». Le nombre de versions se déduit de l'historique des rectifications du dossier
  // (déjà en cache sous `['claims', id, 'rectifications']`) — sans lui, la version en vigueur seule. Client 06/12 :
  // plus de sélecteur « Version des formulaires » : seule la version en vigueur se télécharge (nom suffixé `-v{n}`).
  const revisionsQuery = useQuery({
    queryKey: revisionsQueryKey(current?.claimId ?? ''),
    queryFn: () => apiGet<ClaimRevisionView[]>(apiPath`/claims/${current!.claimId}/rectifications`),
    enabled: !!current?.claimId,
    retry: false,
  });
  const annexVersions = annexVersionCount(revisionsQuery.data, current?.requestSentAt);

  // Téléchargement des Annexes 2/3/4 (décision Product Owner 2026-10-26) — GET authentifié
  // (le jeton doit accompagner la requête, jamais un simple lien), enregistré par son nom réel.
  const annexeMutation = useMutation({
    mutationFn: ({ claimId, n }: { claimId: string; n: 2 | 3 | 4 }) => apiGetBlob(apiPath`/claims/${claimId}/annexe/${n}`),
    // Même nom que le back : suffixe `-v{n}` (version en vigueur) dès que l'annexe a été rectifiée après l'envoi.
    onSuccess: (blob, { n }) => saveBlob(blob, `Annexe-${n}-${current!.reference}${annexVersions > 1 ? `-v${annexVersions}` : ''}.pdf`),
    onError: (err: unknown) => {
      toast(errorMessage(err, t('exchanges.detail.annexe.toast.error')), 'ko');
    },
  });

  const remainingLabel = ({ remainingDays, overdue }: { remainingDays: number; overdue: boolean }) =>
    `${remainingDays} ${overdue ? t('exchanges.countdown.overdue') : t('exchanges.countdown.remaining')}`;
  const timerLabel = (r: RecoursItem) => (r.timer.timerType === 'AUCUN' ? '' : t(`exchanges.timer.${r.timer.timerType}` as TranslationKey));

  const threadEvents = useMemo(
    () =>
      current
        ? buildRecoursExchangeEvents(current, {
            t,
            motifLabels,
            meCompany: isCompanyActor(me) ? me?.company : undefined,
            // Retour client 01/12 : recours inter-agences, « nous » = le côté de l'agence de l'utilisateur.
            meSide: singleSide(current, me),
            amountLabel: formatDzd(current.amount, locale),
            // Client 06/12 : montants de la décision de la Commission dans le fil.
            locale,
          })
        : [],
    [current, t, motifLabels, me, locale],
  );

  // Pièces du recours : même requête (et même cache) que le panneau `AttachmentsPanel`, pour le compteur du titre.
  const attachmentsCountQuery = useQuery({ ...attachmentsQuery({ recoursId: id }), enabled: !!current });
  const attachmentsCount = attachmentsCountQuery.data?.length;

  /** « SAA · Société Nationale d'Assurance » (retour client 28/11) ; le code n'est jamais doublé. */
  const companyLabel = (code: string) => companyDisplayLabel(code, companyByCode.get(code)?.name);

  // Annexes téléchargeables (Convention IDA) — Annexe 2 dès l'ouverture du recours, Annexe 3 une fois
  // l'opposition formulée, Annexe 4 une fois contestée (même garde-fou que le back, qui refuse sinon —
  // décision PO 2026-10-26). Chacune se télécharge depuis le bouton rond de SA bulle du fil ; une annexe
  // sans bulle (cas non prévu par `buildRecoursExchangeEvents`, garde-fou) garde un bouton dans une ligne discrète.
  const availableAnnexes: (2 | 3 | 4)[] = current ? [2, ...(current.opposition ? [3 as const] : []), ...(current.contestation ? [4 as const] : [])] : [];
  const annexesInThread = new Set(threadEvents.filter((ev) => ev.key in THREAD_ANNEXE).map((ev) => THREAD_ANNEXE[ev.key]));
  const orphanAnnexes = availableAnnexes.filter((n) => !annexesInThread.has(n));
  const downloadAnnexe = (n: 2 | 3 | 4) => {
    if (current) annexeMutation.mutate({ claimId: current.claimId, n });
  };
  const annexeDownloading = (n: 2 | 3 | 4) => annexeMutation.isPending && annexeMutation.variables?.n === n;

  const econstat = claim?.numEconstat ?? current?.claimRef;

  // Retour client 01/12, cas 50/50 : badge de répartition (en-tête) et sélecteur des deux demandes croisées.
  const split = current?.responsibilitySplit ?? null;
  const splitBadge = split ? <SplitBadge split={split} t={t} /> : null;
  const segments = current && crossed ? crossedSegments(current, crossed, me, t, locale) : [];

  /** Créancier → Débiteur (cartes des parties, agences du dossier). */
  const renderParties = (r: RecoursItem) => (
    <>
      {/* Retour client 01/12 : recours entre deux agences d'une même compagnie. */}
      {isInterAgencyRecours(r) ? (
        <p className="ex-interagency">
          <Tag tone="info">{t('exchanges.interAgency')}</Tag>
        </p>
      ) : null}
      <div className="ex-parties">
        <div className="ex-party">
          <CoChip code={r.from} color={companyByCode.get(r.from)?.color} name={companyByCode.get(r.from)?.name} />
          <div className="ex-party-text">
            <span className="ex-party-role">{t('exchanges.detail.from')}</span>
            <span className="ex-party-name">{companyLabel(r.from)}</span>
            {agencyOf(r, 'from') ? (
              <span className="ex-party-agency">
                {t('exchanges.detail.agency')} <span className="mono">{agencyOf(r, 'from')}</span>
              </span>
            ) : null}
          </div>
        </div>
        <ArrowRight className="ex-parties-arrow" size={20} strokeWidth={1.8} aria-hidden="true" />
        <div className="ex-party">
          <CoChip code={r.to} color={companyByCode.get(r.to)?.color} name={companyByCode.get(r.to)?.name} />
          <div className="ex-party-text">
            <span className="ex-party-role">{t('exchanges.detail.to')}</span>
            <span className="ex-party-name">{companyLabel(r.to)}</span>
            {agencyOf(r, 'to') ? (
              <span className="ex-party-agency">
                {t('exchanges.detail.agency')} <span className="mono">{agencyOf(r, 'to')}</span>
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );

  /**
   * Métadonnées du recours ; `withAmount` : montant parmi elles (maquette du cas 50/50). Client 06/12 : le montant est
   * celui saisi par la partie, jamais divisé par la part de responsabilité : libellé « Montant », sans pourcentage.
   */
  const renderMeta = (r: RecoursItem, withAmount: boolean) => (
    <dl className="ex-meta">
      <div>
        <dt>{t('exchanges.detail.claim')}</dt>
        {/* Identifiant technique abrégé (valeur complète en infobulle). Lien vers la fiche du dossier
            SEULEMENT si `GET /claims/:id` a réussi : un dossier refusé à ce profil mènerait à « Dossier introuvable ». */}
        {claimQuery.isSuccess && claim ? (
          <dd>
            <Link href={`/dossiers/${encodeURIComponent(r.claimId)}`} className="mono ex-meta-link" title={r.claimId}>
              {shortId(r.claimId)}
            </Link>
          </dd>
        ) : (
          <dd className="mono" title={r.claimId}>
            {shortId(r.claimId)}
          </dd>
        )}
      </div>
      {econstat ? (
        <div>
          <dt>{t('exchanges.detail.constat')}</dt>
          <dd className="mono">{econstat}</dd>
        </div>
      ) : null}
      {claim?.accidentDate ? (
        <div>
          <dt>{t('exchanges.detail.accident')}</dt>
          <dd>{[shortDate(claim.accidentDate, locale), claim.commune].filter(Boolean).join(' · ')}</dd>
        </div>
      ) : null}
      <div>
        <dt>{t('exchanges.detail.sentAt')}</dt>
        <dd>{shortDate(r.requestSentAt, locale)}</dd>
      </div>
      {withAmount ? (
        <div>
          <dt>{t('exchanges.detail.amountFact')}</dt>
          <dd className="mono">
            <bdi>{formatDzd(r.amount, locale)}</bdi>
          </dd>
        </div>
      ) : null}
    </dl>
  );

  /**
   * Avis expert 01/12 : litige commun sur la responsabilité — demande suspendue (actions des parties masquées), ou
   * demande qui porte le litige des deux demandes ; une fois tranché, part de A retenue.
   */
  const renderDispute = (r: RecoursItem) => {
    const d = r.dispute;
    if (!d) return null;
    if (d.releasedAt) {
      return (
        <p className="note ex-dispute" role="status">
          {d.decidedResponsabiliteA !== undefined ? t('exchanges.dispute.released').replace('{pct}', String(d.decidedResponsabiliteA)) : t('exchanges.dispute.releasedNoPct')}
        </p>
      );
    }
    const otherId = d.leadRecoursId === r.id ? (r.crossed?.id ?? r.linkedRecoursId) : d.leadRecoursId;
    const otherRef = otherId ? (r.crossed?.id === otherId ? r.crossed.reference : shortId(otherId)) : '';
    return (
      <p className={d.suspended ? 'note warn ex-dispute' : 'note ex-dispute'} role="status">
        {(d.suspended ? t('exchanges.dispute.suspended') : t('exchanges.dispute.lead')).replace('{ref}', otherRef)}
      </p>
    );
  };

  /** Délai conventionnel en cours (absent sans échéance). */
  const renderDeadline = (r: RecoursItem) =>
    r.timer.deadlineAt ? (
      <div className="ex-hero-deadline">
        <DeadlineMeter
          label={timerLabel(r) || t('exchanges.detail.deadline')}
          startAt={timerStartAt(r)}
          deadlineAt={r.timer.deadlineAt}
          locale={locale}
          remainingLabel={remainingLabel}
          dueOnLabel={t('exchanges.deadline.dueOn')}
        />
      </div>
    ) : null;

  /** Fil d'échanges de la demande affichée (bulles, annexes téléchargeables). */
  const threadContent = (
    <>
      <RecoursThread
        events={threadEvents}
        locale={locale}
        emptyLabel={t('exchanges.thread.empty')}
        companyName={companyLabel}
        attachmentsLabel={(n) => (n === 1 ? t('exchanges.thread.attachments.one') : t('exchanges.thread.attachments.n').replace('{n}', String(n)))}
        download={{
          canDownload: (ev) => ev.key in THREAD_ANNEXE,
          onDownload: (ev) => downloadAnnexe(THREAD_ANNEXE[ev.key]),
          isDownloading: (ev) => annexeDownloading(THREAD_ANNEXE[ev.key]),
          labelFor: (ev) => t(`exchanges.detail.annexe.download.${THREAD_ANNEXE[ev.key]}` as TranslationKey),
        }}
      />
      {orphanAnnexes.length > 0 ? (
        <div className="ex-annexe-others">
          <span>{t('exchanges.detail.annexe.other')}</span>
          {orphanAnnexes.map((n) => (
            <button key={n} type="button" className="btn-soft ex-annexe-action" disabled={annexeDownloading(n)} onClick={() => downloadAnnexe(n)}>
              <Download size={14} strokeWidth={2} aria-hidden="true" />
              {t(`exchanges.detail.annexe.download.${n}` as TranslationKey)}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );

  /*
    QUESTIONS_UAR.md §9, décision Product Owner 2026-10-18 : pièces
    manuelles attachées à CE recours — jamais à un CommissionCase depuis
    cet écran (voir `AttachmentsPanel`).
  */
  const renderAttachments = (r: RecoursItem) => (
    <section className="sheet ex-card ex-area-side" aria-labelledby="ex-att-title">
      <div className="ex-card-head">
        <h2 id="ex-att-title" className="ex-card-title">
          {t('exchanges.detail.attachments')}
          {attachmentsCount !== undefined ? <span className="ex-count">{attachmentsCount}</span> : null}
        </h2>
      </div>
      <AttachmentsPanel recoursId={r.id} />
    </section>
  );

  const auditHistory = placeUser ? (
    <div className="ex-area-main">
      <RecoursAuditHistory query={historyQuery} locale={locale} t={t} />
    </div>
  ) : null;

  return (
    <div className="ex-fiche">
      {/* Retour client 2026-11-17 (maquette) : fil d'Ariane « Registre des recours / REC-… » à la place de l'en-tête de page. */}
      <nav className="ex-crumbs" aria-label={t('exchanges.detail.breadcrumb')}>
        <ol>
          <li>
            <Link href="/exchanges">{t('exchanges.title')}</Link>
          </li>
          {current ? (
            <li aria-current="page">
              <span className="mono">{current.reference}</span>
            </li>
          ) : null}
        </ol>
      </nav>

      {detailQuery.isLoading ? (
        <div className="sheet ex-card">
          {/* Titre de page conservé pendant le chargement et en erreur (la référence n'est pas encore connue). */}
          <h1 className="ex-hero-ref ex-hero-ref-pending">{t('exchanges.detail.titlePrefix')}</h1>
          <p className="muted">{t('common.loading')}</p>
        </div>
      ) : !current ? (
        <div className="sheet ex-card">
          <h1 className="ex-hero-ref ex-hero-ref-pending">{t('exchanges.detail.titlePrefix')}</h1>
          <div className="note ko" role="alert">
            <span>{t('common.error')}</span>
            <button type="button" onClick={() => detailQuery.refetch()}>
              {t('common.retry')}
            </button>
          </div>
        </div>
      ) : (
        <>
          {crossed && segments.length === 2 ? (
            <>
              {/*
                Retour client 01/12, cas 50/50 (maquette) : référence + badge « Responsabilité partagée », puis une carte
                « Fil d'échanges » dont le sélecteur bascule entre les deux demandes croisées ; sous lui, la demande
                choisie : parties, métadonnées, délai, fil et décision. Pièces jointes à droite, comme ailleurs.
              */}
              <header className="ex-title-row">
                <h1 id="ex-hero-ref" className="ex-hero-ref" title={current.id}>
                  {current.reference}
                </h1>
                {splitBadge}
                {crossed?.sameClaim ? <Tag tone="info">{t('exchanges.crossed.sameClaim')}</Tag> : null}
              </header>
              <div className="ex-layout">
                <section className="sheet ex-card ex-area-thread ex-crossed" aria-labelledby="ex-thread-title">
                  <div className="ex-card-head">
                    <h2 id="ex-thread-title" className="ex-card-title">
                      {t('exchanges.detail.timeline')}
                    </h2>
                  </div>
                  <CrossedSwitch segments={segments} activeId={current.id} onSelect={selectRecours} label={t('exchanges.crossed.switch')} panelId="ex-crossed-panel" />
                  {/* Client 06/12 : plus de « Solde net indicatif » sous le sélecteur. */}
                  <div id="ex-crossed-panel" role="tabpanel" aria-labelledby={`ex-switch-tab-${current.id}`} className="ex-crossed-panel">
                    {renderDispute(current)}
                    {renderParties(current)}
                    {renderMeta(current, true)}
                    {renderDeadline(current)}
                    <div className="ex-crossed-thread">{threadContent}</div>
                    {current.state === 'COMMISSION' ? <CommissionSeizure recours={current} /> : null}
                    <section className="ex-crossed-decision ex-decision" aria-labelledby="ex-decision-title">
                      <h3 id="ex-decision-title" className="ex-card-title">
                        {t('exchanges.detail.decision')}
                      </h3>
                      <RecoursActionsPanel key={current.id} recours={current} />
                    </section>
                  </div>
                </section>
                {renderAttachments(current)}
                {auditHistory}
              </div>
            </>
          ) : (
            <>
              {/* Carte d'en-tête : référence + état, montant, parties, métadonnées et délai conventionnel. */}
              <section className="sheet ex-card ex-hero" aria-labelledby="ex-hero-ref">
                <div className="ex-hero-top">
                  <div className="ex-hero-id">
                    <span className="ex-kicker">{t('exchanges.detail.titlePrefix')}</span>
                    <div className="ex-hero-ref-line">
                      <h1 id="ex-hero-ref" className="ex-hero-ref" title={current.id}>
                        {current.reference}
                      </h1>
                      <StatePill state={current.state} label={t(`exchanges.state.${current.state}` as TranslationKey)} />
                      {/* Retour client 01/12, cas 50/50 : badge aussi sans recours croisé visible. */}
                      {splitBadge}
                    </div>
                  </div>
                  <div className="ex-hero-amount">
                    <span className="ex-kicker">{t('exchanges.detail.amountLabel')}</span>
                    <span className="ex-hero-amount-value">
                      {/* Isolé : « 151 500 DA » garde son ordre dans une page arabe (RTL). */}
                      <bdi>{formatDzd(current.amount, locale)}</bdi>
                    </span>
                    {/* Avis expert 06/12 : demande classée sans suite par la Commission, le montant réclamé n'est pas dû. */}
                    {current.state === 'ANNULE' && current.resolution?.kind === 'CLASSEMENT_COMMISSION' ? (
                      <span className="ex-kicker">{t('exchanges.detail.amount.notDue')}</span>
                    ) : null}
                  </div>
                </div>

                {renderDispute(current)}
                {/* Avis expert 01/12 (volet B) : étiquette de la demande de la partie B sur le dossier de A. */}
                {current.side === 'B' ? (
                  <p className="ex-interagency">
                    <Tag tone="info">{t('voletB.recours.tag')}</Tag>
                  </p>
                ) : null}
                {renderParties(current)}
                {renderMeta(current, false)}
                {renderDeadline(current)}
              </section>

              {/*
                Deux colonnes (maquette) : fil d'échanges puis décision à gauche, pièces jointes à droite.
                Ordre du DOM (lecture, clavier, une colonne sur mobile) : fil → pièces → saisine → décision →
                historique — retour client 2026-11-11 : on décide une fois les éléments lus.
              */}
              <div className="ex-layout">
                <section className="sheet ex-card ex-area-thread" aria-labelledby="ex-thread-title">
                  <div className="ex-card-head">
                    <h2 id="ex-thread-title" className="ex-card-title">
                      {t('exchanges.detail.timeline')}
                    </h2>
                  </div>
                  {threadContent}
                </section>

                {renderAttachments(current)}

                {current.state === 'COMMISSION' ? (
                  <div className="ex-area-main">
                    <CommissionSeizure recours={current} />
                  </div>
                ) : null}

                <section className="sheet ex-card ex-area-main ex-decision" aria-labelledby="ex-decision-title">
                  <h2 id="ex-decision-title" className="ex-card-title">
                    {t('exchanges.detail.decision')}
                  </h2>
                  <RecoursActionsPanel key={current.id} recours={current} />
                </section>

                {auditHistory}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Retour client 01/12, cas 50/50 : badge « Responsabilité partagée · 50 % / 50 % » (part de l'assuré de la
 * créancière, puis de la débitrice), servi par l'API (`responsibilitySplit`) seulement si la responsabilité est partagée.
 */
function SplitBadge({ split, t }: { split: RecoursResponsibilitySplit; t: (key: TranslationKey) => string }) {
  return (
    <span className="ex-split-badge" title={t('exchanges.split.hint')}>
      {t('exchanges.split.badge').replace('{creditor}', String(split.creditorPct)).replace('{debtor}', String(split.debtorPct))}
    </span>
  );
}

/**
 * Retour client 01/12, cas 50/50 : les deux segments du sélecteur. Compte de compagnie : « Notre demande » (sa
 * compagnie est créancière) puis « Demande adverse » (elle est débitrice). Place, commission : chaque demande est
 * nommée par son sens (« Demande CAAT → CASH »), dans l'ordre des références (stable d'une fiche à l'autre).
 */
function crossedSegments(
  current: RecoursItem,
  crossed: RecoursCrossed,
  me: MeResponse | undefined,
  t: (key: TranslationKey) => string,
  locale: string,
): CrossedSegment[] {
  // Retour client 01/12 : côté décidé par l'agence pour un recours inter-agences (`recoursSides`).
  const rank = (r: RecoursCrossed | RecoursItem) => {
    const side = singleSide(r, me);
    return side === 'from' ? 0 : side === 'to' ? 1 : undefined;
  };
  const both = [current, crossed].map((r) => {
    const role = rank(r);
    return {
      role,
      reference: r.reference,
      segment: {
        id: r.id,
        title:
          role === 0
            ? t('exchanges.crossed.ours')
            : role === 1
              ? t('exchanges.crossed.adverse')
              : t('exchanges.crossed.direction').replace('{from}', r.from).replace('{to}', r.to),
        detail: `${r.from} → ${r.to} · ${formatDzd(r.amount, locale)}`,
        state: r.state,
        stateLabel: t(`exchanges.state.${r.state}` as TranslationKey),
      },
    };
  });
  const byRole = both.every((b) => b.role !== undefined) && both[0].role !== both[1].role;
  both.sort((a, b) => (byRole ? (a.role as number) - (b.role as number) : a.reference.localeCompare(b.reference)));
  return both.map((b) => b.segment);
}

/**
 * Retour client 01/12 : côté UNIQUE de l'utilisateur dans un recours (demanderesse `from` ou destinataire `to`) ;
 * aucun pour la place, ni pour un compte « Compagnie » qui tient les deux côtés d'un recours inter-agences.
 */
function singleSide(r: Pick<RecoursItem, 'from' | 'to' | 'fromAgency' | 'toAgency'>, me: MeResponse | undefined): 'from' | 'to' | undefined {
  const sides = recoursSides(r, me);
  return sides.from && !sides.to ? 'from' : sides.to && !sides.from ? 'to' : undefined;
}

/** Bulles du fil qui portent une annexe téléchargeable (clé d'évènement de `buildRecoursExchangeEvents` → n° d'annexe). */
const THREAD_ANNEXE: Record<string, 2 | 3 | 4> = { annexe2: 2, annexe3: 3, annexe4: 4 };

/** Libellés des actions de l'historique : actions manuelles, création et transitions automatiques (timers Art. 10/12/19). */
const HISTORY_ACTION_LABEL: Record<string, TranslationKey> = {
  creation: 'exchanges.history.action.creation',
  automatique: 'exchanges.history.action.automatique',
  annulation: 'exchanges.history.action.annulation',
  // Rectification lot 2 (E5) : montant du recours ramené au montant du dossier rectifié.
  rectification: 'exchanges.history.action.rectification',
  accepter: 'exchanges.action.accepter',
  opposer: 'exchanges.action.opposer',
  lever_opposition: 'exchanges.action.lever_opposition',
  abandonner_recours: 'exchanges.action.abandonner_recours',
  contester: 'exchanges.action.contester',
  accepter_contestation: 'exchanges.action.accepter_contestation',
  transmettre_commission: 'exchanges.action.transmettre_commission',
  cloturer_commission_favorable: 'exchanges.action.cloturer_commission_favorable',
  cloturer_commission_defavorable: 'exchanges.action.cloturer_commission_defavorable',
};

/** SEC-17 — historique d'audit des transitions (`GET /recours/:id/history`), rôles place uniquement. */
function RecoursAuditHistory({
  query,
  locale,
  t,
}: {
  query: { data?: RecoursHistoryEntry[]; isLoading: boolean; error: unknown; refetch: () => unknown };
  locale: string;
  t: (key: TranslationKey) => string;
}) {
  const entries = query.data ?? [];
  return (
    <section aria-labelledby="ex-history-title" className="sheet ex-card ex-history-card">
      <h2 id="ex-history-title" className="ex-card-title">
        {t('exchanges.history.title')}
      </h2>
      {query.isLoading ? (
        <p className="muted">{t('common.loading')}</p>
      ) : query.error ? (
        <div className="note ko" role="alert">
          <span>{t('common.error')}</span>
          <button type="button" onClick={() => query.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      ) : entries.length === 0 ? (
        <p className="ex-none">{t('exchanges.history.empty')}</p>
      ) : (
        <ol className="ex-history">
          {entries.map((h, i) => (
            <li key={`${h.at}-${i}`}>
              <div className="ex-history-head">
                <strong>{HISTORY_ACTION_LABEL[h.action] ? t(HISTORY_ACTION_LABEL[h.action]) : h.action}</strong>
                <span className="mono">{formatDateTime(h.at)}</span>
              </div>
              <div className="mono">
                {h.fromState ? `${h.fromState} → ` : ''}{h.toState}
              </div>
              <div>
                {t('exchanges.history.actor')} {h.actorRole}
                {h.onBehalfOf ? ` · ${t('exchanges.history.onBehalfOf')} ${h.onBehalfOf}` : ''}
                {h.pvRef ? ` · ${h.pvRef}` : ''}
                {h.decisionRef ? ` · ${h.decisionRef}` : ''}
              </div>
              {displayServerText(h.reason) ? <div>{displayServerText(h.reason)}</div> : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
