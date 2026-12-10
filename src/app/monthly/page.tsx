'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, Download, FileText } from 'lucide-react';
import { useMemo, useState } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { CoChip } from '@/components/ui/CoChip';
import { CompanySelect } from '@/components/ui/CompanySelect';
import { MonthPicker } from '@/components/ui/MonthPicker';
import { SearchField } from '@/components/ui/SearchField';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { Column, SortOrder, Table } from '@/components/ui/Table';
import { TruncationNote } from '@/components/ui/TruncationNote';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet, apiGetBlob, apiPath, apiPost } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { isAgencyScoped } from '@/lib/auth/roles';
import { useCompanyAgencies } from '@/lib/company-agencies';
import { useCompanyEntry } from '@/lib/company-directory';
import { companyNameForDisplay } from '@/lib/company-label';
import { buildCsv, downloadCsv } from '@/lib/csv';
import { formatDate } from '@/lib/date-format';
import { describeApiError } from '@/lib/error-message';
import { fetchAllPages } from '@/lib/paginate';
import { isCompanyActor } from '@/lib/recours-actions';
import { saveBlob } from '@/lib/save-blob';
import { AgencyView, CompanyListItem, Paginated, RecoursItem, SettlementMonthly } from '@/lib/types';

const PAGE_SIZE = 6; // pagination fixe 6/p — A.5

type SortKey = 'createdAt' | 'settledAt' | 'amount';
type Direction = 'receive' | 'pay';

/** Montant + unité « DA » (maquette) — le nombre reste formaté par `Intl` (séparateurs de la langue). */
function formatDzd(amount: number, locale: string): string {
  return `${formatNumber(amount, locale)} DA`;
}

function formatNumber(amount: number, locale: string, signed = false): string {
  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0, signDisplay: signed ? 'exceptZero' : 'auto' }).format(amount);
  } catch {
    return `${signed && amount > 0 ? '+' : ''}${amount.toLocaleString()}`;
  }
}

function currentPeriod(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** Mois voisin d'une période « AAAA-MM » (flèches ‹ › du sélecteur). */
function shiftPeriod(period: string, delta: number): string {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Dernier jour calendaire de la période "AAAA-MM" — formatage pur (jour 0 du mois suivant). */
function lastDayOfPeriodIso(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/**
 * Premier jour où la clôture est acceptée : le lendemain du dernier jour du mois — même règle que le back
 * (`isPeriodElapsed` : aujourd'hui UTC > dernier jour), sinon 409 PERIODE_NON_ECHUE.
 */
function closableFromIso(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
}

function isPeriodElapsed(period: string): boolean {
  return new Date().toISOString().slice(0, 10) > lastDayOfPeriodIso(period);
}

/**
 * Un recours réglé appartient-il au mois `period` (comparaison UTC année/mois) ? Même convention que
 * `isIsoDateInMonth` (back `settlement.rules.ts`) : date de règlement, à défaut date d'envoi.
 */
function isInPeriod(iso: string, period: string): boolean {
  const d = new Date(iso);
  const [y, m] = period.split('-').map(Number);
  return d.getUTCFullYear() === y && d.getUTCMonth() + 1 === m;
}

/** Minuscules sans accents (« setif » trouve « Sétif »). */
function fold(v: string): string {
  return v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Nom d'une compagnie sans son code en tête (« SAA — Société… » → « Société… »), pour la ligne sous le code. */
function companyLongName(code: string, name: string | undefined): string | undefined {
  if (!name) return undefined;
  const display = companyNameForDisplay(name);
  const stripped = display.replace(new RegExp(`^${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(·|-|:)?\\s*`, 'i'), '').trim();
  return stripped && stripped.toUpperCase() !== code.toUpperCase() ? stripped : undefined;
}

/**
 * Le recours concerne-t-il la compagnie `company` (et, si donnée, son agence `agency`) — comme créancière ou
 * comme débitrice ? Filtre « Compagnie / Agence » de l'en-tête.
 */
function involves(r: RecoursItem, company: string, agency: string): boolean {
  if (!company) return true;
  const asCreditor = r.from === company && (!agency || r.fromAgency === agency);
  const asDebtor = r.to === company && (!agency || r.toAgency === agency);
  return asCreditor || asDebtor;
}

interface CompanyPosition {
  code: string;
  receive: number;
  pay: number;
}

function lotRowsCsv(rows: RecoursItem[]): string {
  return buildCsv(
    ['recours', 'creancier', 'agence_creanciere', 'debiteur', 'agence_debitrice', 'cree_le', 'regle_le', 'montant'],
    rows.map((r) => [r.reference, r.from, r.fromAgency ?? '', r.to, r.toAgency ?? '', r.createdAt, r.settledAt ?? '', r.amount]),
  );
}

function positionsCsv(positions: CompanyPosition[]): string {
  return buildCsv(
    ['compagnie', 'a_recevoir', 'a_payer', 'solde_net'],
    positions.map((p) => [p.code, p.receive, p.pay, p.receive - p.pay]),
  );
}

/** Créancier / débiteur d'une ligne : logo, nom de l'agence (à défaut celui de la compagnie), « CODE · agence ». */
function PartyCell({ company, agency, agencyName }: { company: string; agency?: string; agencyName?: string }) {
  const entry = useCompanyEntry(company);
  const main = agencyName ?? (agency ? undefined : companyLongName(company, entry?.name)) ?? agency ?? company;
  return (
    <span className="mo-party">
      <CoChip code={company} />
      <span className="mo-party-text">
        <span className="mo-party-name">{main}</span>
        <span className="mo-party-sub mono">
          {company}
          {agency ? ` · ${agency}` : ''}
        </span>
      </span>
    </span>
  );
}

/** Compagnie de la synthèse : logo, code, raison sociale. */
function CompanyCell({ code }: { code: string }) {
  const entry = useCompanyEntry(code);
  const longName = companyLongName(code, entry?.name);
  return (
    <span className="mo-party">
      <CoChip code={code} />
      <span className="mo-party-text">
        <span className="mo-co-code">{code}</span>
        {longName ? <span className="mo-co-name">{longName}</span> : null}
      </span>
    </span>
  );
}

/** Ligne d'un bordereau téléchargeable (icône, nom, état « PDF · prête » ou raison d'indisponibilité). */
function BordereauItem({ title, status, hint, ready, pending, onClick }: { title: string; status: string; hint: string; ready: boolean; pending: boolean; onClick: () => void }) {
  return (
    <li>
      <button type="button" className="mo-doc" disabled={!ready || pending} onClick={onClick} title={hint} aria-label={`${title} : ${status}`}>
        <span className="mo-doc-icon" aria-hidden="true">
          <FileText size={18} strokeWidth={2} />
        </span>
        <span className="mo-doc-text">
          <span className="mo-doc-title">{title}</span>
          <span className="mo-doc-status">{status}</span>
        </span>
        <Download size={16} strokeWidth={2} className="mo-doc-dl" aria-hidden="true" />
      </button>
    </li>
  );
}

/**
 * Écran « Synthèse mensuelle » (ex-« Cycle mensuel », maquette 10/12) : recours RÉGLÉS du mois, filtrables par
 * compagnie puis agence, avec leur total, la position de chaque compagnie (à recevoir / à payer / solde net) et
 * les bordereaux du mois.
 *
 * Les recours viennent de `GET /recours` (déjà scopé par compagnie, SEC-43, et par agence pour un compte
 * « Agence ») : un rôle de compagnie voit ceux où elle est créancière ET ceux où elle est débitrice, d'où le
 * « à recevoir / à payer ». Le filtre Compagnie / Agence, la recherche, le tri et les totaux sont calculés ici,
 * sur ces mêmes recours (le serveur n'offre pas ces filtres) : le total affiché est toujours la somme des lignes.
 */
export default function MonthlyPage() {
  const { t, locale } = useI18n();
  const { me, hasPrivilege } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const live = !!me;

  const ownCompany = isCompanyActor(me) ? me?.company : undefined;
  const agencyUser = isAgencyScoped(me);
  const placeUser = !ownCompany;
  const canClose = hasPrivilege('synth');

  const [period, setPeriod] = useState(currentPeriod);
  // Filtre de l'en-tête : la place choisit compagnie puis agence ; un compte « Compagnie » choisit seulement une de ses
  // agences (sa compagnie est imposée) ; un compte « Agence » n'a aucun filtre (tout est déjà limité à son agence).
  const [pickedCompany, setCompany] = useState('');
  const [pickedAgency, setAgency] = useState('');
  const company = ownCompany ?? pickedCompany;
  const agency = agencyUser ? (me?.agency ?? '') : pickedAgency;
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; order: SortOrder }>({ key: 'settledAt', order: 'desc' });
  const [lotPage, setLotPage] = useState(1);

  const elapsed = isPeriodElapsed(period);

  function changePeriod(next: string) {
    setPeriod(next);
    setLotPage(1);
  }

  // --- Référentiels : compagnies (filtre) et agences (noms des agences dans le tableau) ---
  const companiesQuery = useQuery({
    queryKey: ['referential', 'companies', 'monthly-filter'],
    queryFn: () => apiGet<Paginated<CompanyListItem>>('/referential/companies', { page: 1, pageSize: 100 }),
    enabled: live,
  });
  const companyList = companiesQuery.data?.items ?? [];
  const companyCodeById = useMemo(() => new Map(companyList.map((c) => [c.id, c.code])), [companyList]);

  // Toutes les agences lisibles (la place : toutes ; une compagnie : les siennes) — les autres restent affichées par leur code.
  const agenciesQuery = useQuery({
    queryKey: ['referential', 'agencies', 'all'],
    queryFn: () => fetchAllPages<AgencyView>('/referential/agencies', {}),
    enabled: live,
    staleTime: 5 * 60_000,
  });
  const agencyNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agenciesQuery.data?.items ?? []) {
      const code = companyCodeById.get(a.companyId);
      if (code) map.set(`${code}|${a.code}`, a.name);
    }
    return map;
  }, [agenciesQuery.data, companyCodeById]);
  const agencyName = (co: string, ag?: string) => (ag ? agencyNames.get(`${co}|${ag}`) : undefined);

  const filterAgenciesQuery = useCompanyAgencies(company || undefined, live);

  // --- Recours du mois ---
  const regleQuery = useQuery({
    queryKey: ['recours', 'list', 'REGLE', 'all'],
    queryFn: () => fetchAllPages<RecoursItem>('/recours', { filter: 'REGLE' }),
  });
  const oppositionQuery = useQuery({
    queryKey: ['recours', 'list', 'OPPOSITION', 'all'],
    queryFn: () => fetchAllPages<RecoursItem>('/recours', { filter: 'OPPOSITION' }),
  });

  const monthRows = useMemo(
    () => (regleQuery.data?.items ?? []).filter((r) => isInPeriod(r.settledAt ?? r.requestSentAt, period)),
    [regleQuery.data, period],
  );
  const scopedRows = useMemo(() => monthRows.filter((r) => involves(r, company, agency)), [monthRows, company, agency]);
  // Exclus : recours actuellement en opposition (hors circuit, toutes périodes, RG-06), même filtre Compagnie / Agence.
  const excludedCount = useMemo(() => (oppositionQuery.data?.items ?? []).filter((r) => involves(r, company, agency)).length, [oppositionQuery.data, company, agency]);
  const totalAmount = scopedRows.reduce((sum, r) => sum + r.amount, 0);

  // Point de vue : sa compagnie (rôle de compagnie) ou la compagnie choisie (place), et son agence s'il y en a une ;
  // sans compagnie choisie, la place n'a pas de point de vue (position de chaque compagnie, pas de « à recevoir »).
  const viewer = ownCompany ?? (company || undefined);
  const viewerAgency = agencyUser ? me?.agency : viewer && company === viewer ? agency || undefined : undefined;

  // Client 10/12 — bascule « À recevoir / À payer » : recours présentés par le point de vue (créancier) ou reçus (débiteur).
  const [direction, setDirection] = useState<Direction>('receive');
  const receiveRows = useMemo(
    () => (viewer ? scopedRows.filter((r) => r.from === viewer && (!viewerAgency || r.fromAgency === viewerAgency)) : []),
    [scopedRows, viewer, viewerAgency],
  );
  const payRows = useMemo(
    () => (viewer ? scopedRows.filter((r) => r.to === viewer && (!viewerAgency || r.toAgency === viewerAgency)) : []),
    [scopedRows, viewer, viewerAgency],
  );
  const receiveTotal = receiveRows.reduce((sum, r) => sum + r.amount, 0);
  const payTotal = payRows.reduce((sum, r) => sum + r.amount, 0);
  const directionRows = viewer ? (direction === 'receive' ? receiveRows : payRows) : scopedRows;

  const tableRows = useMemo(() => {
    const q = fold(search.trim());
    const hits = q
      ? directionRows.filter((r) =>
          fold([r.reference, r.from, r.to, r.fromAgency, r.toAgency, agencyName(r.from, r.fromAgency), agencyName(r.to, r.toAgency)].filter(Boolean).join(' ')).includes(q),
        )
      : directionRows;
    const value = (r: RecoursItem): string | number => (sort.key === 'amount' ? r.amount : sort.key === 'createdAt' ? r.createdAt : (r.settledAt ?? r.requestSentAt));
    const dir = sort.order === 'asc' ? 1 : -1;
    return [...hits].sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      return (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb))) * dir;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [directionRows, search, sort, agencyNames]);
  const tableTotal = tableRows.reduce((sum, r) => sum + r.amount, 0);
  const pageRows = tableRows.slice((lotPage - 1) * PAGE_SIZE, lotPage * PAGE_SIZE);

  // --- Synthèse par compagnie (même point de vue ; sans point de vue, la position de chaque compagnie) ---

  // Clôture par compagnie (rôle de la place) : `POST /settlement/monthly/:period/close` {company}, 409 si déjà clôturée.
  const monthlyQuery = useQuery({
    queryKey: ['settlement', 'monthly', period],
    queryFn: () => apiGet<SettlementMonthly>(apiPath`/settlement/monthly/${period}`),
    enabled: live && placeUser,
  });
  const closureByCode = useMemo(() => new Map((monthlyQuery.data?.companies ?? []).map((c) => [c.code, c])), [monthlyQuery.data]);
  const showClosure = placeUser && !viewer;

  const positions: CompanyPosition[] = useMemo(() => {
    const map = new Map<string, CompanyPosition>();
    const at = (code: string) => {
      let p = map.get(code);
      if (!p) map.set(code, (p = { code, receive: 0, pay: 0 }));
      return p;
    };
    for (const r of scopedRows) {
      if (viewer) {
        if (r.from === viewer && (!viewerAgency || r.fromAgency === viewerAgency)) at(r.to).receive += r.amount;
        if (r.to === viewer && (!viewerAgency || r.toAgency === viewerAgency)) at(r.from).pay += r.amount;
      } else {
        at(r.from).receive += r.amount;
        at(r.to).pay += r.amount;
      }
    }
    // Vue de la place : les compagnies sans recours ce mois restent listées (leur clôture reste possible).
    if (!viewer) for (const c of monthlyQuery.data?.companies ?? []) at(c.code);
    return [...map.values()].sort((a, b) => b.receive - b.pay - (a.receive - a.pay) || a.code.localeCompare(b.code));
  }, [scopedRows, viewer, viewerAgency, monthlyQuery.data]);
  const positionTotals = positions.reduce((acc, p) => ({ receive: acc.receive + p.receive, pay: acc.pay + p.pay }), { receive: 0, pay: 0 });

  const closeMutation = useMutation({
    mutationFn: (code: string) => apiPost(apiPath`/settlement/monthly/${period}/close`, { company: code }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['settlement', 'monthly', period] });
      toast(t('monthly.toast.generated'), 'ok');
    },
    onError: (err: unknown) => toast(describeApiError(err, t, t('monthly.toast.error')), 'ko'),
  });

  // --- Bordereaux du mois (PDF, GET authentifié enregistré sous son nom réel) ---
  const download = (path: string, filename: string) => apiGetBlob(path).then((blob) => saveBlob(blob, filename));
  const onDownloadError = (err: unknown) => toast(describeApiError(err, t, t('monthly.toast.error')), 'ko');

  /*
   * Client 10/12 — bordereaux de l'agence (compte « Agence » : la sienne ; compte « Compagnie » et place : l'agence
   * choisie dans l'en-tête) :
   *  - synthèse mensuelle agence et recours inter-agences (émis et reçus) : une agence est nécessaire ;
   *  - recours inter-compagnies : totaux par compagnie partenaire ; toutes les agences de la compagnie, ou l'agence choisie.
   * Place sans compagnie choisie : la synthèse mensuelle de toutes les compagnies.
   */
  const allCompaniesSynthesis = placeUser && !company;
  const agencySuffix = agency ? `-${agency}` : '';
  const synthPdf = useMutation({
    mutationFn: () =>
      allCompaniesSynthesis
        ? download(apiPath`/settlement/monthly/${period}/annexe7/pdf`, `Annexe-7-${period}.pdf`)
        : download(apiPath`/settlement/monthly/${period}/annexe7-agence/pdf?company=${company}&agency=${agency}`, `Annexe-7-agence-${period}-${company}${agencySuffix}.pdf`),
    onError: onDownloadError,
  });
  const interAgencyPdf = useMutation({
    mutationFn: () => download(apiPath`/settlement/monthly/${period}/annexe6/pdf?companyA=${company}&agency=${agency}`, `Annexe-6-${period}-${company}${agencySuffix}.pdf`),
    onError: onDownloadError,
  });
  const interCompanyPdf = useMutation({
    mutationFn: () =>
      agency
        ? download(apiPath`/settlement/monthly/${period}/annexe8-totals/pdf?company=${company}&agency=${agency}`, `Annexe-8-${period}-${company}${agencySuffix}.pdf`)
        : download(apiPath`/settlement/monthly/${period}/annexe8-totals/pdf?company=${company}`, `Annexe-8-${period}-${company}.pdf`),
    onError: onDownloadError,
  });

  const ready = t('monthly.doc.ready');
  const agencyDocStatus = !company ? t('monthly.doc.pickCompany') : !agency ? t('monthly.doc.pickAgency') : ready;
  const synthReady = allCompaniesSynthesis || (!!company && !!agency);
  const interAgencyReady = !!company && !!agency;
  const interCompanyReady = !!company;

  // --- Libellés de l'en-tête ---
  const selectedCompany = companyList.find((c) => c.code === company);
  const scopeLabel = company
    ? [companyNameForDisplay(selectedCompany?.name ?? company), agency ? (agencyName(company, agency) ?? agency) : undefined].filter(Boolean).join(' · ')
    : t('monthly.filter.company.all');

  const agencyOptions = useMemo(() => {
    if (!company) return [];
    const known = (filterAgenciesQuery.data ?? []).map((a) => ({ value: a.code, label: `${a.name} · ${a.code}`, searchText: a.code }));
    // Agences d'une compagnie partenaire (non lisibles dans le référentiel) : celles vues dans les recours du mois.
    const seen = new Set(known.map((o) => o.value));
    for (const r of monthRows) {
      for (const [co, ag] of [
        [r.from, r.fromAgency],
        [r.to, r.toAgency],
      ] as const) {
        if (co === company && ag && !seen.has(ag)) {
          seen.add(ag);
          known.push({ value: ag, label: agencyName(co, ag) ? `${agencyName(co, ag)} · ${ag}` : ag, searchText: ag });
        }
      }
    }
    return known;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company, filterAgenciesQuery.data, monthRows, agencyNames]);

  const lotColumns: Column<RecoursItem>[] = [
    { key: 'ref', header: t('monthly.lot.col.ref'), render: (r) => <span className="mono mo-ref" title={r.id}>{r.reference}</span> },
    { key: 'creditor', header: t('monthly.lot.col.creditor'), render: (r) => <PartyCell company={r.from} agency={r.fromAgency} agencyName={agencyName(r.from, r.fromAgency)} /> },
    { key: 'debtor', header: t('monthly.lot.col.debtor'), render: (r) => <PartyCell company={r.to} agency={r.toAgency} agencyName={agencyName(r.to, r.toAgency)} /> },
    { key: 'createdAt', header: t('monthly.lot.col.createdAt'), sortable: true, render: (r) => <span className="mono">{formatDate(r.createdAt)}</span> },
    { key: 'settledAt', header: t('monthly.lot.col.settledAt'), sortable: true, render: (r) => <span className="mono">{formatDate(r.settledAt ?? r.requestSentAt)}</span> },
    { key: 'amount', header: t('monthly.lot.col.amount'), sortable: true, align: 'right', render: (r) => <span className="mono">{formatDzd(r.amount, locale)}</span> },
  ];

  const activeCompanyOptions = companyList.filter((c) => c.status === 'ACTIF').map((c) => ({ value: c.code, code: c.code, name: c.name, color: c.color }));

  const lotLoading = regleQuery.isLoading || oppositionQuery.isLoading;
  const lotError = regleQuery.error || oppositionQuery.error;
  const positionsSubtitle: TranslationKey = !viewer ? 'monthly.companies.subtitle.place' : ownCompany ? 'monthly.companies.subtitle.own' : 'monthly.companies.subtitle.selected';

  return (
    <div className="mo-screen">
      <FolioHeader
        title={t('monthly.title')}
        subtitle={`${scopeLabel} · ${t('monthly.subtitle')}`}
        actions={
          <div className="mo-filters">
            {placeUser ? (
              <div className="mo-filter">
                <span className="mo-filter-label">{t('monthly.filter.company')}</span>
                <CompanySelect
                  ariaLabel={t('monthly.filter.company')}
                  value={company}
                  emptyLabel={t('monthly.filter.company.all')}
                  options={activeCompanyOptions}
                  onChange={(v) => {
                    setCompany(v);
                    setAgency('');
                    setLotPage(1);
                  }}
                />
              </div>
            ) : null}
            {agencyUser ? null : (
              <div className="mo-filter">
                <span className="mo-filter-label">{t('monthly.filter.agency')}</span>
                <SearchSelect
                  ariaLabel={t('monthly.filter.agency')}
                  value={agency}
                  disabled={!company}
                  emptyLabel={company ? t('monthly.filter.agency.all') : undefined}
                  placeholder={t('monthly.filter.agency.pickCompany')}
                  options={agencyOptions}
                  onChange={(v) => {
                    setAgency(v);
                    setLotPage(1);
                  }}
                />
              </div>
            )}
            <div className="mo-month">
              <button type="button" className="mo-month-nav" aria-label={t('monthly.period.prevMonth')} onClick={() => changePeriod(shiftPeriod(period, -1))}>
                <ChevronLeft size={16} strokeWidth={2} aria-hidden="true" />
              </button>
              {/* Retour client 2026-11-15 : sélecteur de mois de l'application (clic sur le mois : grille des 12 mois). */}
              <MonthPicker
                id="monthly-period"
                value={period}
                locale={locale}
                label={t('monthly.period.label')}
                prevYearLabel={t('monthly.period.prevYear')}
                nextYearLabel={t('monthly.period.nextYear')}
                onChange={changePeriod}
              />
              <button type="button" className="mo-month-nav" aria-label={t('monthly.period.nextMonth')} onClick={() => changePeriod(shiftPeriod(period, 1))}>
                <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          </div>
        }
      />

      <div className={`sheet mo-kpis${viewer ? ' mo-kpis-4' : ''}`}>
        {viewer ? (
          <>
            <div className="mo-kpi">
              <div className="mo-kpi-value mo-plus">
                {lotLoading ? '…' : formatNumber(receiveTotal, locale)}
                <span className="mo-kpi-unit">DA</span>
              </div>
              <div className="mo-kpi-label">
                {t('monthly.kpi.receive')} · {receiveRows.length} {t('monthly.lot.recoursUnit')}
              </div>
            </div>
            <div className="mo-kpi">
              <div className="mo-kpi-value mo-minus">
                {lotLoading ? '…' : formatNumber(payTotal, locale)}
                <span className="mo-kpi-unit">DA</span>
              </div>
              <div className="mo-kpi-label">
                {t('monthly.kpi.pay')} · {payRows.length} {t('monthly.lot.recoursUnit')}
              </div>
            </div>
            <div className="mo-kpi">
              <div className="mo-kpi-value">
                {lotLoading ? '…' : formatNumber(receiveTotal - payTotal, locale, true)}
                <span className="mo-kpi-unit">DA</span>
              </div>
              <div className="mo-kpi-label">{t('monthly.kpi.net')}</div>
            </div>
          </>
        ) : (
          <div className="mo-kpi">
            <div className="mo-kpi-value">
              {lotLoading ? '…' : formatNumber(totalAmount, locale)}
              <span className="mo-kpi-unit">DA</span>
            </div>
            <div className="mo-kpi-label">
              {t('monthly.kpi.totalSettled')} · {scopedRows.length} {t('monthly.lot.recoursUnit')}
            </div>
          </div>
        )}
        <div className="mo-kpi">
          <div className="mo-kpi-value">{lotLoading ? '…' : excludedCount}</div>
          <div className="mo-kpi-label">{t('monthly.kpi.excludedOppositionCount')}</div>
        </div>
      </div>

      <div className="sheet mo-lot-card">
        <div className="mo-card-head">
          <div>
            <h2 className="mo-card-title">{t('monthly.lot.title')}</h2>
            <p className="mo-card-sub">
              {scopedRows.length} {t('monthly.lot.included')} · {excludedCount} {t(excludedCount > 1 ? 'monthly.lot.excludedMany' : 'monthly.lot.excludedOne')}
            </p>
          </div>
          <div className="mo-card-actions">
            <SearchField
              value={search}
              onChange={(v) => {
                setSearch(v);
                setLotPage(1);
              }}
              placeholder={t('monthly.lot.search')}
            />
            <button
              type="button"
              className="mo-dl"
              onClick={() => downloadCsv(`recours-du-lot-${period}${viewer ? `-${direction === 'receive' ? 'a-recevoir' : 'a-payer'}` : ''}.csv`, lotRowsCsv(tableRows))}
              disabled={tableRows.length === 0}
              title={t('common.exportExcel.note')}
            >
              <Download size={15} strokeWidth={2} aria-hidden="true" />
              {t('common.exportExcel')}
            </button>
          </div>
        </div>
        {lotLoading ? (
          <p className="pad muted">{t('common.loading')}</p>
        ) : lotError ? (
          <div className="pad">
            <div className="note ko" role="alert">
              <span>{t('common.error')}</span>
              <button
                type="button"
                onClick={() => {
                  void regleQuery.refetch();
                  void oppositionQuery.refetch();
                }}
              >
                {t('common.retry')}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="pad mo-trunc">
              <TruncationNote truncated={regleQuery.data?.truncated} shown={regleQuery.data?.items.length ?? 0} total={regleQuery.data?.total ?? 0} />
            </div>
            {viewer ? (
              <div className="mo-switch" role="group" aria-label={t('monthly.lot.title')}>
                {(
                  [
                    ['receive', t('monthly.kpi.receive'), receiveRows.length, receiveTotal],
                    ['pay', t('monthly.kpi.pay'), payRows.length, payTotal],
                  ] as const
                ).map(([key, label, count, amount]) => (
                  <button
                    key={key}
                    type="button"
                    className={`mo-switch-btn${direction === key ? ' on' : ''}`}
                    aria-pressed={direction === key}
                    onClick={() => {
                      setDirection(key);
                      setLotPage(1);
                    }}
                  >
                    <span className="mo-switch-label">
                      {label}
                      <span className="mo-switch-count">{count}</span>
                    </span>
                    <span className="mono mo-switch-amount">{formatDzd(amount, locale)}</span>
                  </button>
                ))}
              </div>
            ) : null}
            <div className="mo-table mo-lot">
              <Table
                columns={lotColumns}
                rows={pageRows}
                page={lotPage}
                total={tableRows.length}
                pageSize={PAGE_SIZE}
                onPageChange={setLotPage}
                getRowKey={(r) => r.id}
                sort={sort}
                onSortChange={(key) => {
                  const k = key as SortKey;
                  setSort((prev) => (prev.key === k ? { key: k, order: prev.order === 'asc' ? 'desc' : 'asc' } : { key: k, order: 'desc' }));
                  setLotPage(1);
                }}
                emptyLabel={t('monthly.lot.empty')}
              />
              {tableRows.length > 0 ? (
                <div className={`mo-total${viewer ? ` ${direction}` : ''}`}>
                  <span>
                    {t(!viewer ? 'monthly.lot.total' : direction === 'receive' ? 'monthly.lot.total.receive' : 'monthly.lot.total.pay')} · {tableRows.length} {t('monthly.lot.recoursUnit')}
                  </span>
                  <strong className="mono">{formatDzd(tableTotal, locale)}</strong>
                </div>
              ) : null}
            </div>
          </>
        )}
      </div>

      <div className="mo-bottom">
        <div className="sheet">
          <div className="mo-card-head">
            <div>
              <h2 className="mo-card-title">{t('monthly.companies.title')}</h2>
              <p className="mo-card-sub">{t(positionsSubtitle).split('{company}').join(viewer ?? '')}</p>
            </div>
            <div className="mo-card-actions">
              <button
                type="button"
                className="mo-dl"
                onClick={() => downloadCsv(`synthese-par-compagnie-${period}.csv`, positionsCsv(positions))}
                disabled={positions.length === 0}
                title={t('common.exportExcel.note')}
              >
                <Download size={15} strokeWidth={2} aria-hidden="true" />
                {t('common.exportExcel')}
              </button>
            </div>
          </div>
          <div className="t-wrap mo-table mo-positions">
            <table className="t">
              <thead>
                <tr>
                  <th>{t('monthly.companies.col.company')}</th>
                  <th>{t('monthly.companies.col.receive')}</th>
                  <th>{t('monthly.companies.col.pay')}</th>
                  <th>{t('monthly.companies.col.net')}</th>
                  {showClosure ? <th>{t('monthly.companies.col.closure')}</th> : null}
                </tr>
              </thead>
              <tbody>
                {positions.length === 0 ? (
                  <tr>
                    <td colSpan={showClosure ? 5 : 4} className="mo-empty">
                      {lotLoading ? t('common.loading') : t('monthly.lot.empty')}
                    </td>
                  </tr>
                ) : (
                  positions.map((p) => {
                    const closure = closureByCode.get(p.code);
                    return (
                      <tr key={p.code}>
                        <td>
                          <CompanyCell code={p.code} />
                        </td>
                        <td className="mono mo-plus">{p.receive ? `${formatNumber(p.receive, locale, true)} DA` : '0 DA'}</td>
                        <td className="mono mo-minus">{p.pay ? `${formatNumber(-p.pay, locale, true)} DA` : '0 DA'}</td>
                        <td className="mono mo-net">{formatNumber(p.receive - p.pay, locale, true)} DA</td>
                        {showClosure ? (
                          <td>
                            {closure?.status === 'CLOTURE' ? (
                              <span className="tag ok mo-status" title={closure.bordereauRef}>
                                <Check size={12} strokeWidth={2.5} aria-hidden="true" />
                                {t('monthly.status.CLOTURE')}
                              </span>
                            ) : closure ? (
                              <span className="mo-action-wrap">
                                <button type="button" className="btn-soft mo-action" disabled={!canClose || !elapsed || closeMutation.isPending} onClick={() => closeMutation.mutate(p.code)}>
                                  {t('monthly.action.close')}
                                </button>
                                {/* Accessibilité : la raison d'un bouton désactivé reste visible sans survol. */}
                                {!canClose ? (
                                  <span className="mo-action-hint">{t('common.forbidden')}</span>
                                ) : !elapsed ? (
                                  <span className="mo-action-hint">
                                    {t('monthly.progress.step2.deadlineLabel')} {formatDate(closableFromIso(period))}
                                  </span>
                                ) : null}
                              </span>
                            ) : null}
                          </td>
                        ) : null}
                      </tr>
                    );
                  })
                )}
              </tbody>
              {positions.length > 0 ? (
                <tfoot>
                  <tr className="mo-tfoot">
                    <td>{t('monthly.companies.total')}</td>
                    <td className="mono mo-plus">{formatNumber(positionTotals.receive, locale, true)} DA</td>
                    <td className="mono mo-minus">{formatNumber(-positionTotals.pay, locale, true)} DA</td>
                    <td className="mono mo-net">{formatNumber(positionTotals.receive - positionTotals.pay, locale, true)} DA</td>
                    {showClosure ? <td /> : null}
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
        </div>

        <div className="sheet">
          <div className="mo-card-head">
            <h2 className="mo-card-title">{t('monthly.bordereaux.title')}</h2>
          </div>
          <ul className="mo-docs">
            <BordereauItem
              title={t('monthly.doc.synthesis')}
              status={synthReady ? ready : agencyDocStatus}
              hint={allCompaniesSynthesis ? t('monthly.bordereaux.annexe7.allHint') : t('monthly.bordereaux.annexe7agence.hint')}
              ready={synthReady}
              pending={synthPdf.isPending}
              onClick={() => synthPdf.mutate()}
            />
            <BordereauItem
              title={t('monthly.doc.interAgency')}
              status={agencyDocStatus}
              hint={t('monthly.bordereaux.annexe6.hint')}
              ready={interAgencyReady}
              pending={interAgencyPdf.isPending}
              onClick={() => interAgencyPdf.mutate()}
            />
            <BordereauItem
              title={t('monthly.doc.interCompany')}
              status={interCompanyReady ? ready : t('monthly.doc.pickCompany')}
              hint={t('monthly.bordereaux.annexe8.hint')}
              ready={interCompanyReady}
              pending={interCompanyPdf.isPending}
              onClick={() => interCompanyPdf.mutate()}
            />
          </ul>
        </div>
      </div>
    </div>
  );
}
