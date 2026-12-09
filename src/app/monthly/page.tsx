'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CircleCheck, CircleSlash, Download, FileText } from 'lucide-react';
import { useMemo, useState } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { CoChip } from '@/components/ui/CoChip';
import { Kpi, KpiRow } from '@/components/ui/Kpi';
import { MonthPicker } from '@/components/ui/MonthPicker';
import { Table, Column } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { TruncationNote } from '@/components/ui/TruncationNote';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { apiGet, apiGetBlob, apiPath, apiPost } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { isAgencyScoped } from '@/lib/auth/roles';
import { isCompanyActor } from '@/lib/recours-actions';
import { buildCsv, downloadCsv } from '@/lib/csv';
import { formatDate, formatDateTime } from '@/lib/date-format';
import { titleWithPeriod } from '@/lib/period-title';
import { describeApiError } from '@/lib/error-message';
import { fetchAllPages } from '@/lib/paginate';
import { saveBlob } from '@/lib/save-blob';
import {
  RecoursItem,
  SettlementMonthly,
  SettlementMonthlyAnnexe7,
  SettlementMonthlyAnnexe7Pair,
  SettlementMonthlyCompany,
  SettlementMonthlySummary,
} from '@/lib/types';

const PAGE_SIZE = 6; // pagination fixe 6/p — A.5

/** Montant + unité « DA » (maquette) — le nombre reste formaté par `Intl` (séparateurs de la langue). */
function formatDzd(amount: number, locale: string): string {
  try {
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(amount)} DA`;
  } catch {
    return `${amount.toLocaleString()} DA`;
  }
}

/**
 * KPI « Montant de la synthèse » en notation compacte à partir du million
 * (« 1,62 M DA », maquette) — simple mise en forme du total renvoyé par
 * `/summary` ; le montant exact reste lisible en infobulle (`title`).
 */
function compactDzd(amount: number, locale: string): string {
  if (Math.abs(amount) < 1_000_000) return formatDzd(amount, locale);
  try {
    return `${new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount / 1_000_000)} M DA`;
  } catch {
    return formatDzd(amount, locale);
  }
}

/** Date calendaire « AAAA-MM-JJ » (ou ISO) affichée JJ/MM/AAAA (retour client 28/11 : un seul format de date). */
function isoDate(iso: string, _locale?: string): string {
  return formatDate(iso);
}

/** Horodatage « 06/10/2026 09:39 ». */
function dateTime(iso: string, _locale?: string): string {
  return formatDateTime(iso);
}

/** « octobre 2026 » pour la période « AAAA-MM » (titre, comme la maquette). */
function periodLabel(period: string, locale: string): string {
  const [y, m] = period.split('-').map(Number);
  if (!y || !m) return period;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Position d'affichage d'une échéance entre deux dates déjà connues (même
 * calcul que `CountdownBar`) — purement présentationnel, ne tranche aucune
 * règle Art. 16.
 */
function meterInfo(startAt: string, deadlineAt: string, now: Date = new Date()) {
  const start = new Date(startAt.length === 10 ? `${startAt}T00:00:00Z` : startAt).getTime();
  const end = new Date(deadlineAt.length === 10 ? `${deadlineAt}T00:00:00Z` : deadlineAt).getTime();
  const span = Math.max(1, end - start);
  const elapsed = Math.min(span, Math.max(0, now.getTime() - start));
  const percent = Math.round((elapsed / span) * 100);
  const remainingMs = end - now.getTime();
  const overdue = remainingMs <= 0;
  const remainingDays = Math.ceil(Math.abs(remainingMs) / (24 * 60 * 60 * 1000));
  const tone = overdue ? 'ko' : percent >= 75 ? 'warn' : 'pri';
  return { percent, overdue, remainingDays, tone };
}

function currentPeriod(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** Premier jour calendaire de la période "AAAA-MM" — formatage pur, même convention que `computeInsertionDeadline` (back). */
function firstDayOfPeriodIso(period: string): string {
  return `${period}-01`;
}

/** Dernier jour calendaire de la période "AAAA-MM" — formatage pur (jour 0 du mois suivant), aucune règle métier inventée. */
function lastDayOfPeriodIso(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/**
 * Premier jour où la clôture est acceptée : le lendemain du dernier jour du
 * mois — même règle que le back (`isPeriodElapsed` : aujourd'hui UTC >
 * dernier jour), sinon 409 PERIODE_NON_ECHUE.
 */
function closableFromIso(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
}

function isPeriodElapsed(period: string): boolean {
  return new Date().toISOString().slice(0, 10) > lastDayOfPeriodIso(period);
}

/**
 * Un recours réglé appartient-il au mois `period` (comparaison UTC
 * année/mois) ? Même convention que `isIsoDateInMonth` (back
 * `settlement.rules.ts`) — reproduite ici UNIQUEMENT pour regrouper
 * l'affichage des recours déjà renvoyés par `/recours` (jamais pour
 * recalculer un KPI : les totaux affichés restent ceux de
 * `/settlement/monthly/:period/summary`).
 */
function isInPeriod(iso: string, period: string): boolean {
  const d = new Date(iso);
  const [y, m] = period.split('-').map(Number);
  return d.getUTCFullYear() === y && d.getUTCMonth() + 1 === m;
}

type LotRow = RecoursItem & { included: boolean };

function lotRowsCsv(rows: LotRow[]): string {
  return buildCsv(
    ['recours', 'creancier', 'debiteur', 'regle_le', 'insere_le', 'montant', 'etat'],
    rows.map((r) => [r.id, r.from, r.to, r.settledAt ?? '', r.createdAt, r.amount, r.included ? 'INTEGRE' : 'EXCLU_OPPOSITION']),
  );
}

function annexe7Csv(pairs: SettlementMonthlyAnnexe7Pair[]): string {
  return buildCsv(
    ['creancier', 'debiteur', 'nombre', 'montant'],
    pairs.map((p) => [p.from, p.to, p.count, p.totalAmount]),
  );
}

function companiesCsv(companies: SettlementMonthlyCompany[]): string {
  return buildCsv(
    ['compagnie', 'recours_regles', 'montant_total', 'etat', 'cloture_le', 'bordereau'],
    companies.map((c) => [c.code, c.claimsCount, c.totalAmount, c.status, c.closedAt ?? '', c.bordereauRef ?? '']),
  );
}

export default function MonthlyPage() {
  const { t, locale } = useI18n();
  const { me, hasPrivilege } = useAuth();
  const { toast } = useToast();
  const lotCompany = isCompanyActor(me) ? me?.company : undefined;
  // Retour client 2026-11-16 : un compte « Agence » n'a pas l'Annexe 8 (synthèse de toutes les agences de la compagnie).
  const agencyAccount = lotCompany ? me?.agency : undefined;
  const queryClient = useQueryClient();

  const [period, setPeriod] = useState(currentPeriod);
  const [page, setPage] = useState(1);
  const [lotPage, setLotPage] = useState(1);
  const [annexe7Page, setAnnexe7Page] = useState(1);
  // Écran découpé en onglets (2026-11-02, demande utilisateur « pages trop longues ») : une seule
  // section visible à la fois. « Complétude » par défaut (vue la plus consultée : qui a clôturé).
  type MonthlyTab = 'progress' | 'bordereaux' | 'completeness' | 'lot';
  const [chosenTab, setActiveTab] = useState<MonthlyTab | undefined>(undefined);

  const canGenerate = hasPrivilege('synth');
  // Retour client 25/11 : la clôture du mois et le bordereau mensuel relèvent du correspondant de la compagnie —
  // un compte « Agence » n'a ni bouton grisé ni message d'erreur.
  const agencyUser = isAgencyScoped(me);
  // Retour client 01/12 : un compte « Agence » n'a pas l'onglet « Avancement » (frise du lot et indicateurs) ; il
  // arrive sur « Bordereaux », et un onglet « Avancement » demandé retombe sur « Bordereaux ».
  const defaultTab: MonthlyTab = agencyUser ? 'bordereaux' : 'completeness';
  const activeTab: MonthlyTab = !chosenTab || (agencyUser && chosenTab === 'progress') ? defaultTab : chosenTab;
  const elapsed = isPeriodElapsed(period);

  const monthlyQuery = useQuery({
    queryKey: ['settlement', 'monthly', period],
    queryFn: () => apiGet<SettlementMonthly>(apiPath`/settlement/monthly/${period}`),
  });

  // Compléments additifs (`/summary`, `/annexe7`) — voir HANDOFF.md et
  // `src/lib/types.ts` : `SettlementMonthly` ci-dessus reste le contrat figé
  // inchangé, ces deux endpoints vivent sur des routes séparées.
  const summaryQuery = useQuery({
    queryKey: ['settlement', 'monthly', period, 'summary'],
    queryFn: () => apiGet<SettlementMonthlySummary>(apiPath`/settlement/monthly/${period}/summary`),
  });

  const annexe7Query = useQuery({
    queryKey: ['settlement', 'monthly', period, 'annexe7'],
    queryFn: () => apiGet<SettlementMonthlyAnnexe7>(apiPath`/settlement/monthly/${period}/annexe7`),
  });

  // Téléchargement de l'Annexe 7 (décision Product Owner 2026-10-27) — GET
  // authentifié (le jeton doit accompagner la requête, même principe que
  // les Annexes 2/3/4/5 côté `/exchanges`), enregistré par son nom réel.
  const annexe7PdfMutation = useMutation({
    mutationFn: () => apiGetBlob(apiPath`/settlement/monthly/${period}/annexe7/pdf`),
    onSuccess: (blob) => saveBlob(blob, `Annexe-7-${period}.pdf`),
    onError: (err: unknown) => toast(describeApiError(err, t, t('monthly.toast.error')), 'ko'),
  });

  /**
   * Bordereaux Annexes 6/7(agence)/8 (décision Product Owner 2026-11-01,
   * lecture du modèle officiel — Art. 16/17) : lignes de dossier entre DEUX
   * compagnies précises (6/8) ou synthèse interne tous partenaires (7
   * agence). `companyA` = sa propre compagnie pour un rôle compagnie
   * (imposé côté backend, SEC-43) ; `companyB` choisie dans la liste des
   * partenaires déjà connus du mois (mêmes compagnies que le tableau de
   * complétude ci-dessous — jamais une compagnie inventée).
   */
  const [bordereauCompanyB, setBordereauCompanyB] = useState('');
  const bordereauCompanyA = lotCompany ?? '';

  /**
   * Retour client 01/12 : pour un compte « Agence », l'Annexe 6 sans `companyB` couvre TOUS les recours réglés du mois
   * de son agence, émis (créancière) comme reçus (débitrice), tous partenaires, avec le sens de chacun ; jamais de
   * `companyB=` vide dans l'URL. Compte « Compagnie » : inchangé (partenaire choisi).
   */
  const annexe6PartnerB = agencyUser ? '' : bordereauCompanyB;
  const annexe6PdfMutation = useMutation({
    mutationFn: () =>
      apiGetBlob(
        annexe6PartnerB
          ? apiPath`/settlement/monthly/${period}/annexe6/pdf?companyA=${bordereauCompanyA}&companyB=${annexe6PartnerB}`
          : apiPath`/settlement/monthly/${period}/annexe6/pdf?companyA=${bordereauCompanyA}`,
      ),
    onSuccess: (blob) => saveBlob(blob, annexe6PartnerB ? `Annexe-6-${period}-${bordereauCompanyA}-${annexe6PartnerB}.pdf` : `Annexe-6-${period}-${bordereauCompanyA}.pdf`),
    onError: (err: unknown) => toast(describeApiError(err, t, t('monthly.toast.error')), 'ko'),
  });
  const annexe7AgencePdfMutation = useMutation({
    mutationFn: () => apiGetBlob(apiPath`/settlement/monthly/${period}/annexe7-agence/pdf?company=${bordereauCompanyA}`),
    onSuccess: (blob) => saveBlob(blob, `Annexe-7-agence-${period}-${bordereauCompanyA}.pdf`),
    onError: (err: unknown) => toast(describeApiError(err, t, t('monthly.toast.error')), 'ko'),
  });
  const annexe8PdfMutation = useMutation({
    mutationFn: () => apiGetBlob(apiPath`/settlement/monthly/${period}/annexe8/pdf?companyA=${bordereauCompanyA}&companyB=${bordereauCompanyB}`),
    onSuccess: (blob) => saveBlob(blob, `Annexe-8-${period}-${bordereauCompanyA}-${bordereauCompanyB}.pdf`),
    onError: (err: unknown) => toast(describeApiError(err, t, t('monthly.toast.error')), 'ko'),
  });

  /**
   * "Recours du lot" (section additive, fidélité à la capture écran 5) —
   * réutilise `GET /recours` (RecoursModule, déjà scopé par compagnie
   * SEC-43) plutôt qu'un nouvel endpoint : les recours RÉGLÉS du mois
   * (filtrés côté client sur `settledAt`, même convention que le KPI
   * `summary.settledCount`) UNIS aux recours actuellement en OPPOSITION
   * (`summary.excludedOppositionCount`, toutes périodes). `fetchAllPages`
   * (déjà utilisé par `/exchanges`) : jamais un `pageSize` géant refusé par
   * l'API (SEC-13).
   */
  const lotRegleQuery = useQuery({
    queryKey: ['recours', 'list', 'REGLE', 'all'],
    queryFn: () => fetchAllPages<RecoursItem>('/recours', { filter: 'REGLE' }),
  });
  const lotOppositionQuery = useQuery({
    queryKey: ['recours', 'list', 'OPPOSITION', 'all'],
    queryFn: () => fetchAllPages<RecoursItem>('/recours', { filter: 'OPPOSITION' }),
  });

  // Clôture par compagnie — forme réelle : `POST /settlement/monthly/:period/close`
  // avec `{company}` (idempotent, 409 si déjà clôturée), pas un bordereau
  // global pour toute la place.
  const closeMutation = useMutation({
    mutationFn: (company: string) => apiPost(apiPath`/settlement/monthly/${period}/close`, { company }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['settlement', 'monthly', period] });
      toast(t('monthly.toast.generated'), 'ok');
    },
    // 409 PERIODE_NON_ECHUE (mois non échu) ou déjà clôturé : message traduit / du backend.
    onError: (err: unknown) => toast(describeApiError(err, t, t('monthly.toast.error')), 'ko'),
  });

  const companies = monthlyQuery.data?.companies ?? [];
  // Partenaires réels du mois pour le picker Annexes 6/8 : `monthlyQuery.companies` est scopé à SA
  // PROPRE compagnie (SEC-43), donc toujours vide pour un rôle compagnie — les paires de l'Annexe 7
  // (elles, exposent le "to" du recours même scopées) donnent la vraie liste des compagnies avec
  // lesquelles un recours a été réglé ce mois-ci.
  const partnerCompanies = Array.from(new Set((annexe7Query.data?.pairs ?? []).filter((p) => p.from === bordereauCompanyA).map((p) => p.to)));
  const pageRows = companies.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const closedCount = companies.filter((c) => c.status === 'CLOTURE').length;

  const lotRows: LotRow[] = useMemo(() => {
    // Même périmètre que `summary.settledCount` (back `monthlySummary`) : une
    // compagnie ne saisit au titre de l'Art. 16 que les recours dont elle est
    // CRÉANCIÈRE ; ceux où elle est débitrice figurent dans la synthèse de
    // l'autre partie, pas dans son propre lot.
    const settled = (lotRegleQuery.data?.items ?? [])
      .filter((r) => isInPeriod(r.settledAt ?? r.requestSentAt, period) && (!lotCompany || r.from === lotCompany))
      .map((r) => ({ ...r, included: true as const }));
    const excluded = (lotOppositionQuery.data?.items ?? []).map((r) => ({ ...r, included: false as const }));
    return [...settled, ...excluded].sort((a, b) => (b.settledAt ?? b.createdAt).localeCompare(a.settledAt ?? a.createdAt));
  }, [lotRegleQuery.data, lotOppositionQuery.data, period, lotCompany]);
  const lotPageRows = lotRows.slice((lotPage - 1) * PAGE_SIZE, lotPage * PAGE_SIZE);

  const annexe7Pairs = annexe7Query.data?.pairs ?? [];
  const annexe7PageRows = annexe7Pairs.slice((annexe7Page - 1) * PAGE_SIZE, annexe7Page * PAGE_SIZE);

  const columns: Column<SettlementMonthlyCompany>[] = useMemo(
    () => [
      {
        key: 'company',
        header: t('monthly.col.company'),
        render: (r) => <CoChip code={r.code} withName />,
      },
      { key: 'claimsCount', header: t('monthly.col.claimsCount'), render: (r) => <span className="mono">{r.claimsCount}</span> },
      { key: 'totalAmount', header: t('monthly.col.totalAmount'), render: (r) => <span className="mono">{formatDzd(r.totalAmount, locale)}</span> },
      {
        key: 'status',
        header: t('monthly.col.status'),
        render: (r) =>
          r.status === 'CLOTURE' ? (
            <span className="tag ok mo-status">
              <Check size={12} strokeWidth={2.5} aria-hidden="true" />
              {t('monthly.status.CLOTURE')}
            </span>
          ) : (
            <span className="tag warn mo-status">{t('monthly.status.EN_COURS')}</span>
          ),
      },
      {
        key: 'closedAt',
        header: t('monthly.col.closedAt'),
        render: (r) => (r.closedAt ? <span className="mono mo-date">{dateTime(r.closedAt, locale)}</span> : null),
      },
      {
        key: 'action',
        header: '',
        render: (r) =>
          r.status === 'CLOTURE' ? (
            <span className="mono mo-ref">{r.bordereauRef}</span>
          ) : agencyUser ? null : (
            <span className="mo-action-wrap">
              <button
                type="button"
                className="btn-soft mo-action"
                disabled={!canGenerate || !elapsed || closeMutation.isPending}
                onClick={() => closeMutation.mutate(r.code)}
              >
                <FileText size={14} strokeWidth={2} aria-hidden="true" />
                {t('monthly.action.generateBordereau')}
              </button>
              {/* Accessibilité : la raison d'un bouton désactivé doit rester visible sans survol
                  souris (clavier, tactile, lecteur d'écran) — jamais seulement dans un `title`. */}
              {!canGenerate ? (
                <span className="mo-action-hint">{t('common.forbidden')}</span>
              ) : !elapsed ? (
                <span className="mo-action-hint">
                  {t('monthly.progress.step2.deadlineLabel')} {isoDate(closableFromIso(period), locale)}
                </span>
              ) : null}
            </span>
          ),
      },
    ],
    [t, locale, canGenerate, closeMutation, elapsed, period, agencyUser],
  );

  const lotColumns: Column<LotRow>[] = useMemo(
    () => [
      { key: 'ref', header: t('monthly.lot.col.ref'), render: (r) => <span className="mono" title={r.id}>{r.reference}</span> },
      {
        key: 'pair',
        header: t('monthly.lot.col.pair'),
        render: (r) => (
          <span className="mo-pair">
            <CoChip code={r.from} />
            <span aria-hidden="true" className="mo-arrow">
              →
            </span>
            <CoChip code={r.to} />
          </span>
        ),
      },
      { key: 'settledAt', header: t('monthly.lot.col.settledAt'), render: (r) => (r.settledAt ? <span className="mono">{formatDate(r.settledAt)}</span> : null) },
      { key: 'insertedAt', header: t('monthly.lot.col.insertedAt'), render: (r) => <span className="mono">{formatDate(r.createdAt)}</span> },
      { key: 'amount', header: t('monthly.lot.col.amount'), render: (r) => <span className="mono">{formatDzd(r.amount, locale)}</span> },
      {
        key: 'state',
        header: t('monthly.lot.col.state'),
        // Icône compacte (la maquette n'a qu'une colonne d'icône), libellé conservé pour les lecteurs d'écran et en infobulle.
        render: (r) => {
          const label = t(r.included ? 'monthly.lot.state.included' : 'monthly.lot.state.excluded');
          return (
            <span className={`mo-lot-state ${r.included ? 'ok' : 'warn'}`} title={label}>
              {r.included ? <CircleCheck size={16} strokeWidth={2} aria-hidden="true" /> : <CircleSlash size={16} strokeWidth={2} aria-hidden="true" />}
              <span className="mo-sr">{label}</span>
            </span>
          );
        },
      },
    ],
    [t, locale],
  );

  const annexe7Columns: Column<SettlementMonthlyAnnexe7Pair>[] = useMemo(
    () => [
      { key: 'creditor', header: t('monthly.annexe7.col.creditor'), render: (p) => <CoChip code={p.from} withName /> },
      { key: 'debtor', header: t('monthly.annexe7.col.debtor'), render: (p) => <CoChip code={p.to} withName /> },
      { key: 'count', header: t('monthly.annexe7.col.count'), render: (p) => <span className="mono">{p.count}</span> },
      { key: 'amount', header: t('monthly.annexe7.col.amount'), render: (p) => <span className="mono">{formatDzd(p.totalAmount, locale)}</span> },
    ],
    [t, locale],
  );

  const summary = summaryQuery.data;
  const allClosed = companies.length > 0 && closedCount === companies.length;
  const closurePct = companies.length > 0 ? Math.round((closedCount / companies.length) * 100) : 0;
  const saisieMeter = summary ? meterInfo(firstDayOfPeriodIso(period), summary.insertionDeadline) : null;

  return (
    <>
      <FolioHeader
        title={titleWithPeriod(t('monthly.titleWithPeriod'), periodLabel(period, locale))}
        actions={
          <div className="mo-period">
            {/* Retour client 2026-11-15 : sélecteur de mois de l'application (le champ natif invisible
                n'ouvrait rien au clic dans Chrome, et Firefox/Safari ne l'affichent pas). */}
            <MonthPicker
              id="monthly-period"
              value={period}
              locale={locale}
              label={t('monthly.period.label')}
              prevYearLabel={t('monthly.period.prevYear')}
              nextYearLabel={t('monthly.period.nextYear')}
              onChange={(next) => {
                setPeriod(next);
                setPage(1);
                setLotPage(1);
              }}
            />
          </div>
        }
      />

      {/* Retour client 01/12 : plus de note explicative pour un compte « Agence ». */}
      {!agencyUser && !canGenerate ? <p className="note warn mo-forbidden">{t('common.forbidden')}</p> : null}

      <Tabs
        items={[
          ...(agencyUser ? [] : [{ key: 'progress', label: t('monthly.tab.progress') }]),
          ...(lotCompany || companies.length > 0 ? [{ key: 'bordereaux', label: t('monthly.tab.bordereaux') }] : []),
          { key: 'completeness', label: t('monthly.tab.completeness') },
          { key: 'lot', label: t('monthly.tab.lot') },
        ]}
        activeKey={activeTab}
        onChange={(key) => setActiveTab(key as MonthlyTab)}
      />

      {activeTab === 'progress' ? (
      <>
      {/*
       * Avancement du lot — la capture de référence montre une frise à 5
       * étapes (Annexe 8, transmission tiers + Commission, scellement
       * définitif) qui sont en réalité celles du Diagramme 2 du lot
       * TRIMESTRIEL (voir `quarter.compensation.gap.note` et le rapport de
       * livraison) : le cycle MENSUEL n'a pas cette entité pipeline côté
       * API. Seules deux étapes sont réelles ici : l'échéance de saisie
       * (`summary.insertionDeadline`) et la clôture par compagnie
       * (`companies[].status`) — jamais une date fabriquée pour les
       * étapes manquantes (règle d'or du projet). L'état visuel d'une
       * étape ne découle QUE de `companies[].status` (toutes clôturées =
       * réalisée), jamais d'une règle de calendrier recalculée ici.
       */}
      <div className="sheet">
        <div className="sheet-head">
          <span>{t('monthly.progress.title')}</span>
        </div>
        <div className="sheet-body">
          <div className="mo-steps">
            <div className={`mo-step ${allClosed ? 'done' : 'current'}`}>
              <span className="mo-step-badge">{allClosed ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : null}</span>
              <div className="mo-step-body">
                <div className="mo-step-kicker">1</div>
                <div className="mo-step-title">{t('monthly.step.saisie')}</div>
                <div className="mo-step-meta">{summary ? isoDate(summary.insertionDeadline, locale) : null}</div>
              </div>
            </div>
            <div className={`mo-step ${allClosed ? 'done' : closedCount > 0 ? 'current' : ''}`}>
              <span className="mo-step-badge">{allClosed ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : null}</span>
              <div className="mo-step-body">
                <div className="mo-step-kicker">2</div>
                <div className="mo-step-title">{t('monthly.step.cloture')}</div>
                <div className="mo-step-meta">{isoDate(lastDayOfPeriodIso(period), locale)}</div>
              </div>
            </div>
          </div>

          <div className="mo-meters">
            <div className={`mo-meter ${saisieMeter?.tone ?? ''}`}>
              <div className="mo-meter-top">
                <span className="mo-meter-label">{t('monthly.progress.step1.label')}</span>
                {saisieMeter ? (
                  <span className="mo-meter-right mono">
                    {saisieMeter.remainingDays} {t(saisieMeter.overdue ? 'exchanges.countdown.overdue' : 'exchanges.countdown.remaining')}
                  </span>
                ) : null}
              </div>
              {summary && saisieMeter ? (
                <>
                  <div className="mo-meter-track">
                    <div className="mo-meter-fill" style={{ width: `${Math.max(0, Math.min(100, saisieMeter.percent))}%` }} />
                  </div>
                  <div className="mo-meter-dates mono">
                    <span>{isoDate(firstDayOfPeriodIso(period), locale)}</span>
                    <span>
                      {t('monthly.meter.dueOn')} {isoDate(summary.insertionDeadline, locale)}
                    </span>
                  </div>
                </>
              ) : (
                <p className="muted">{t('common.loading')}</p>
              )}
            </div>

            <div className={`mo-meter ${allClosed ? 'ok' : 'pri'}`}>
              <div className="mo-meter-top">
                <span className="mo-meter-label">{t('monthly.progress.step2.label')}</span>
                <span className="mo-meter-right mono">
                  {closedCount}/{companies.length} {t('monthly.progress.step2.closedSuffix')}
                </span>
              </div>
              <div className="mo-meter-track">
                <div className="mo-meter-fill" style={{ width: `${closurePct}%` }} />
              </div>
              <div className="mo-meter-dates mono">
                <span>{isoDate(firstDayOfPeriodIso(period), locale)}</span>
                <span>
                  {t('monthly.progress.step2.deadlineLabel')} {isoDate(closableFromIso(period), locale)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
      </>
      ) : null}

      {/* Retour client 01/12 : les indicateurs du lot accompagnent l'« Avancement », absent pour un compte « Agence ». */}
      {agencyUser ? null : summaryQuery.isLoading ? (
        <p className="muted mo-kpi-state">{t('common.loading')}</p>
      ) : summaryQuery.error || !summary ? (
        <div className="note ko mo-kpi-state" role="alert">
          <span>{t('common.error')}</span>
          <button type="button" onClick={() => summaryQuery.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      ) : (
        <KpiRow>
          <Kpi value={summary.settledCount} label={t('monthly.kpi.settledCount')} />
          <Kpi value={compactDzd(summary.totalAmount, locale)} title={formatDzd(summary.totalAmount, locale)} label={t('monthly.kpi.totalAmount')} />
          <Kpi value={summary.excludedOppositionCount} label={t('monthly.kpi.excludedOppositionCount')} />
          <Kpi value={isoDate(summary.insertionDeadline, locale)} label={t('monthly.kpi.insertionDeadline')} extra={t('monthly.kpi.insertionDeadline.extra')} />
        </KpiRow>
      )}

      {activeTab === 'bordereaux' && (lotCompany || companies.length > 0) ? (
        <div className="sheet">
          <div className="sheet-head">
            <span>{t('monthly.bordereaux.title')}</span>
          </div>
          <div className="sheet-body">
            {/* Retour client 01/12 : vue Agence, ni liste des partenaires ni note « entre compagnies » (Annexe 8 absente). */}
            {lotCompany && !agencyUser && partnerCompanies.length === 0 ? <p className="st-foot">{t('monthly.bordereaux.noPartners')}</p> : null}
            {/* Retour client 2026-11-15 : les bordereaux sont des documents de compagnie (Annexe 8 réservée aux
                comptes « Compagnie ») ; un rôle de la place n'avait ici que des listes grisées et des boutons
                inactifs — il voit désormais d'où viennent ces bordereaux. */}
            {!lotCompany ? (
              <p className="note mo-bordereaux-place">{t('monthly.bordereaux.placeNote')}</p>
            ) : (
            <div className="mo-bordereaux">
              {/* Retour client 01/12 : compte « Agence » : pas de compagnie partenaire à choisir (les partenaires des
                  recours reçus ne sont pas connus ici) ; l'Annexe 6 couvre tous ses recours du mois. */}
              {agencyUser ? null : (
                <label className="pi-subhead">
                  {t('monthly.bordereaux.companyB')}
                  <select className="ex-input" value={bordereauCompanyB} onChange={(e) => setBordereauCompanyB(e.target.value)}>
                    <option value="">{t('monthly.bordereaux.companyB.placeholder')}</option>
                    {partnerCompanies.map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="mo-head-actions">
                <button
                  type="button"
                  className="mo-excel"
                  onClick={() => annexe6PdfMutation.mutate()}
                  disabled={!bordereauCompanyA || (!agencyUser && !bordereauCompanyB) || annexe6PdfMutation.isPending}
                  title={agencyUser ? t('monthly.bordereaux.annexe6.hintAgency') : t('monthly.bordereaux.annexe6.hint')}
                >
                  <FileText size={15} strokeWidth={2} aria-hidden="true" />
                  {t('monthly.bordereaux.annexe6')}
                </button>
                <button
                  type="button"
                  className="mo-excel"
                  onClick={() => annexe7AgencePdfMutation.mutate()}
                  disabled={!bordereauCompanyA || annexe7AgencePdfMutation.isPending}
                  title={t('monthly.bordereaux.annexe7agence.hint')}
                >
                  <FileText size={15} strokeWidth={2} aria-hidden="true" />
                  {t('monthly.bordereaux.annexe7agence')}
                </button>
                {agencyAccount || agencyUser ? null : (
                  <button
                    type="button"
                    className="mo-excel"
                    onClick={() => annexe8PdfMutation.mutate()}
                    // Retour client 01/12 : partenaire = sa propre compagnie (recours inter-agences) : pas d'Annexe 8
                    // inter-compagnies (le serveur refuse companyA = companyB).
                    disabled={!bordereauCompanyA || !bordereauCompanyB || bordereauCompanyB === bordereauCompanyA || annexe8PdfMutation.isPending}
                    title={bordereauCompanyB && bordereauCompanyB === bordereauCompanyA ? t('monthly.bordereaux.annexe8.sameCompany') : t('monthly.bordereaux.annexe8.hint')}
                  >
                    <FileText size={15} strokeWidth={2} aria-hidden="true" />
                    {t('monthly.bordereaux.annexe8')}
                  </button>
                )}
              </div>
            </div>
            )}
          </div>
        </div>
      ) : null}

      {activeTab === 'completeness' ? (
      <div className="sheet">
        <div className="sheet-head">
          <span>{t('monthly.completeness.title')}</span>
          <span className="mo-head-actions">
            <button
              type="button"
              className="mo-excel"
              onClick={() => downloadCsv(`completude-saisie-${period}.csv`, companiesCsv(companies))}
              disabled={companies.length === 0}
              title={t('common.exportExcel.note')}
            >
              <Download size={15} strokeWidth={2} aria-hidden="true" />
              {t('common.exportExcel')}
            </button>
          </span>
        </div>
        <div className="sheet-body flush">
          {monthlyQuery.isLoading ? (
            <p className="pad muted">{t('common.loading')}</p>
          ) : monthlyQuery.error ? (
            <div className="pad">
              <div className="note ko" role="alert">
                <span>{t('common.error')}</span>
                <button type="button" onClick={() => monthlyQuery.refetch()}>
                  {t('common.retry')}
                </button>
              </div>
            </div>
          ) : (
            <div className="mo-table mo-completeness">
              <Table columns={columns} rows={pageRows} page={page} total={companies.length} pageSize={PAGE_SIZE} onPageChange={setPage} getRowKey={(r) => r.code} />
            </div>
          )}
        </div>
      </div>
      ) : null}

      {activeTab === 'lot' ? (
      <div className="mo-grid">
        <div className="sheet">
          <div className="sheet-head">
            <span>{t('monthly.lot.title')}</span>
            <button
              type="button"
              className="mo-excel"
              onClick={() => downloadCsv(`recours-du-lot-${period}.csv`, lotRowsCsv(lotRows))}
              disabled={lotRows.length === 0}
              title={t('common.exportExcel.note')}
            >
              <Download size={15} strokeWidth={2} aria-hidden="true" />
              {t('common.exportExcel')}
            </button>
          </div>
          <div className="sheet-body flush">
            {lotRegleQuery.isLoading || lotOppositionQuery.isLoading ? (
              <p className="pad muted">{t('common.loading')}</p>
            ) : lotRegleQuery.error || lotOppositionQuery.error ? (
              <div className="pad">
                <div className="note ko" role="alert">
                  <span>{t('common.error')}</span>
                </div>
              </div>
            ) : (
              <>
                <div className="pad mo-trunc">
                  <TruncationNote truncated={lotRegleQuery.data?.truncated || lotOppositionQuery.data?.truncated} shown={lotRows.length} total={(lotRegleQuery.data?.total ?? 0) + (lotOppositionQuery.data?.total ?? 0)} />
                </div>
                <div className="mo-table mo-lot">
                  <Table columns={lotColumns} rows={lotPageRows} page={lotPage} total={lotRows.length} pageSize={PAGE_SIZE} onPageChange={setLotPage} getRowKey={(r) => r.id} />
                  {summary ? (
                    <div className="mo-total">
                      <span>
                        {t('monthly.lot.total')} ({summary.settledCount} {t('monthly.lot.recoursUnit')})
                      </span>
                      <strong className="mono">{formatDzd(summary.totalAmount, locale)}</strong>
                    </div>
                  ) : null}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="sheet">
          <div className="sheet-head mo-head-wrap">
            <span>{t('monthly.annexe7.title')}</span>
            <span className="mo-head-actions">
              <button
                type="button"
                className="mo-excel"
                onClick={() => annexe7PdfMutation.mutate()}
                disabled={annexe7Pairs.length === 0 || annexe7PdfMutation.isPending}
                title={t('monthly.annexe7.pdf.note')}
              >
                <FileText size={15} strokeWidth={2} aria-hidden="true" />
                {t('monthly.annexe7.pdf')}
              </button>
              <button
                type="button"
                className="mo-excel"
                onClick={() => downloadCsv(`annexe7-${period}.csv`, annexe7Csv(annexe7Pairs))}
                disabled={annexe7Pairs.length === 0}
                title={t('common.exportExcel.note')}
              >
                <Download size={15} strokeWidth={2} aria-hidden="true" />
                {t('common.exportExcel')}
              </button>
            </span>
          </div>
          <div className="sheet-body flush">
            {annexe7Query.isLoading ? (
              <p className="pad muted">{t('common.loading')}</p>
            ) : annexe7Query.error || !annexe7Query.data ? (
              <div className="pad">
                <div className="note ko" role="alert">
                  <span>{t('common.error')}</span>
                  <button type="button" onClick={() => annexe7Query.refetch()}>
                    {t('common.retry')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="mo-table mo-annexe7">
                <Table columns={annexe7Columns} rows={annexe7PageRows} page={annexe7Page} total={annexe7Pairs.length} pageSize={PAGE_SIZE} onPageChange={setAnnexe7Page} getRowKey={(p) => `${p.from}|${p.to}`} />
              </div>
            )}
          </div>
        </div>
      </div>
      ) : null}
    </>
  );
}
