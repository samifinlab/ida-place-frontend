'use client';

import { quarterHeat, useThemeTokens } from '@/lib/heat-ramp';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Download, FileText } from 'lucide-react';
import { useMemo, useState } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { FlowDiagram, FlowDiagramMode } from '@/components/settlement/FlowDiagram';
import { PipelineSection } from '@/components/settlement/PipelineSection';
import { CoChip } from '@/components/ui/CoChip';
import { Kpi, KpiRow } from '@/components/ui/Kpi';
import { Tabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { apiGet, apiGetBlob, apiPath } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { buildCsv, downloadCsv } from '@/lib/csv';
import { describeApiError } from '@/lib/error-message';
import { isCompanyActor } from '@/lib/recours-actions';
import { isAgencyScoped } from '@/lib/auth/roles';
import { saveBlob } from '@/lib/save-blob';
import { QuarterlyPipeline, SettlementQuarter, SettlementQuarterMatrix, SettlementQuarterSummary } from '@/lib/types';
import { formatDate, formatDateTime } from '@/lib/date-format';

/** Montant entier « 1 234 567 DA » (unité de la maquette ; le `Kpi` affiche « DA » en petit). */
function formatDzd(amount: number, locale: string): string {
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(amount)} DA`;
}

/** Montant signé « +1 072 850 DA » / « −269 325 DA » (colonne Position). */
function formatSignedDzd(amount: number, locale: string): string {
  if (amount === 0) return formatDzd(0, locale);
  return `${amount > 0 ? '+' : '−'}${formatDzd(Math.abs(amount), locale)}`;
}

/**
 * Montant compact de la maquette (« 5,65 M », « 757 k », « 0 ») — simple
 * mise en forme d'un montant réel de l'API ; la valeur exacte reste
 * disponible en infobulle (`title`) là où elle est utilisée.
 */
function formatCompact(amount: number, locale: string): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '−' : '';
  if (abs < 1000) return `${sign}${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(abs)}`;
  if (Math.round(abs / 1000) < 1000) return `${sign}${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(Math.round(abs / 1000))} k`;
  return `${sign}${new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(abs / 1_000_000)} M`;
}

/** Retour client 28/11 : JJ/MM/AAAA. */
function formatIsoDate(iso: string, _locale?: string): string {
  return formatDate(iso.slice(0, 10));
}

/** Les trois mois d'un trimestre `AAAA-Qn` (« juillet 2026 · août 2026 · septembre 2026 ») — formatage de dates, pas une donnée. */
function quarterMonths(quarter: string, locale: string): string {
  const m = /^(\d{4})-Q([1-4])$/.exec(quarter);
  if (!m) return '';
  const year = Number(m[1]);
  const first = (Number(m[2]) - 1) * 3;
  return [0, 1, 2]
    .map((i) => new Date(Date.UTC(year, first + i, 1)).toLocaleDateString(locale, { timeZone: 'UTC', month: 'long', year: 'numeric' }))
    .join(' · ');
}

function quarterOf(date: Date): string {
  return `${date.getFullYear()}-Q${Math.floor(date.getMonth() / 3) + 1}`;
}

/**
 * Première année proposée par le filtre d'année. Côté back (`src/settlement/`),
 * un trimestre est identifié par `AAAA-Qn` et calculé à la volée depuis les
 * dates de règlement des recours : aucune route ne liste les trimestres ou
 * années ayant des données (`GET /settlement/quarter/closures` ne liste que les
 * trimestres CLÔTURÉS). La plateforme n'a pas de données antérieures à 2025 :
 * le filtre va donc de 2025 à l'année en cours.
 */
const FIRST_YEAR = 2025;

/** Années proposées, de la plus récente à la plus ancienne (simple formatage de dates, pas une règle métier). */
function yearOptions(currentYear: number): number[] {
  const years: number[] = [];
  for (let y = currentYear; y >= Math.min(FIRST_YEAR, currentYear); y -= 1) years.push(y);
  return years;
}

/** Les quatre trimestres `AAAA-Q1` … `AAAA-Q4` d'une année. */
function quartersOf(year: number): string[] {
  return [1, 2, 3, 4].map((q) => `${year}-Q${q}`);
}

/** Un trimestre futur (postérieur au trimestre courant) n'est pas sélectionnable — `AAAA-Qn` se compare comme une chaîne. */
function isFutureQuarter(quarter: string, current: string): boolean {
  return quarter > current;
}

/**
 * Changement d'année : même numéro de trimestre dans la nouvelle année,
 * ramené au trimestre courant s'il serait futur (ex. T4 2025 → T4 2026 en
 * novembre 2026, mais T4 2025 → T2 2026 en mai 2026).
 */
function quarterForYear(year: number, quarter: string, current: string): string {
  const candidate = `${year}-Q${quarter.slice(-1)}`;
  return isFutureQuarter(candidate, current) ? current : candidate;
}

/** Libellé affiché d'un trimestre `AAAA-Qn` : « T4 2026 » en français (Trimestre), « Q4 2026 » en anglais. */
function quarterDisplay(quarter: string, abbr: string): string {
  const m = /^(\d{4})-Q([1-4])$/.exec(quarter);
  return m ? `${abbr}${m[2]} ${m[1]}` : quarter;
}

export default function QuarterPage() {
  const { t, locale } = useI18n();
  // Carte thermique : fond interpolé entre jetons, texte choisi selon la luminance du fond (clair et sombre).
  const themeTokens = useThemeTokens();
  const { me } = useAuth();
  const { toast } = useToast();
  /**
   * Trimestre COURANT sélectionné par défaut (retour client 2026-11-15).
   * Retours 26/11 : filtre par année, puis les 4 trimestres de l'année
   * choisie ; l'année affichée est celle du trimestre sélectionné (état
   * local, l'écran ne porte pas le trimestre dans l'URL).
   */
  const current = useMemo(() => quarterOf(new Date()), []);
  const years = useMemo(() => yearOptions(Number(current.slice(0, 4))), [current]);
  const [quarter, setQuarter] = useState(current);
  const year = Number(quarter.slice(0, 4));
  const pvCompanyA = isCompanyActor(me) ? me?.company : undefined;
  /**
   * Retour client 01/12 : vue AGENCE (compte limité à son agence) : ni la carte « PV de validation-règlement » (acte
   * réservé aux comptes de type Compagnie, le serveur le refusait), ni la carte « Bordereau trimestriel ».
   * Vues compagnie et place inchangées.
   */
  const agencyView = isAgencyScoped(me);
  const [pvCompanyB, setPvCompanyB] = useState('');
  /** Bascule d'affichage du diagramme de flux (section additive 2026-10-18, §11-6 — mode à confirmer par l'UAR, les deux sont calculés). */
  const [flowMode, setFlowMode] = useState<FlowDiagramMode>('multilateral');

  const quarterQuery = useQuery({
    queryKey: ['settlement', 'quarter', quarter],
    queryFn: () => apiGet<SettlementQuarter>(apiPath`/settlement/quarter/${quarter}`),
  });

  const summaryQuery = useQuery({
    queryKey: ['settlement', 'quarter', quarter, 'summary'],
    queryFn: () => apiGet<SettlementQuarterSummary>(apiPath`/settlement/quarter/${quarter}/summary`),
  });

  const matrixQuery = useQuery({
    queryKey: ['settlement', 'quarter', quarter, 'matrix'],
    queryFn: () => apiGet<SettlementQuarterMatrix>(apiPath`/settlement/quarter/${quarter}/matrix`),
  });

  /**
   * Même requête que `PipelineSection` (même `queryKey`, dédupliquée par
   * TanStack Query) — réutilisée ici UNIQUEMENT pour la carte condensée
   * "Trimestre … — en compensation" (étape en cours + limite de la
   * réunion), sans dupliquer l'appel réseau ni les actions
   * (clôture/réalisation d'étape), qui restent dans `PipelineSection`.
   */
  const pipelineQuery = useQuery({
    queryKey: ['settlement', 'quarter', quarter, 'pipeline'],
    queryFn: () => apiGet<QuarterlyPipeline>(apiPath`/settlement/quarter/${quarter}/pipeline`),
  });

  const data = quarterQuery.data;
  const summary = summaryQuery.data;
  const rawMatrix = matrixQuery.data;
  const pvPartnerCompanies = (rawMatrix?.companies ?? []).filter((c) => c !== pvCompanyA);

  /**
   * PV "Validation-Règlement" (Annexe 9, Art. 18, décision Product Owner
   * 2026-11-01) — clôture trimestrielle entre vous et une compagnie
   * partenaire précise (companyA = vous, imposé côté backend, SEC-43).
   */
  const annexe9PdfMutation = useMutation({
    mutationFn: () => apiGetBlob(apiPath`/settlement/quarter/${quarter}/annexe9/pdf?companyA=${pvCompanyA ?? ''}&companyB=${pvCompanyB}`),
    onSuccess: (blob) => saveBlob(blob, `Annexe-9-${quarter}-${pvCompanyA}-${pvCompanyB}.pdf`),
    onError: (err: unknown) => toast(describeApiError(err, t, t('quarter.toast.error')), 'ko'),
  });

  const rawAmountAt = useMemo(() => {
    const byKey = new Map<string, number>();
    for (const c of rawMatrix?.cells ?? []) byKey.set(`${c.from}|${c.to}`, c.amount);
    return (from: string, to: string) => byKey.get(`${from}|${to}`) ?? 0;
  }, [rawMatrix]);

  const rawMax = useMemo(() => Math.max(0, ...(rawMatrix?.cells.map((c) => c.amount) ?? [0])), [rawMatrix]);

  const rowTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const c of rawMatrix?.companies ?? []) {
      totals.set(c, (rawMatrix?.cells ?? []).filter((cell) => cell.from === c).reduce((s, cell) => s + cell.amount, 0));
    }
    return totals;
  }, [rawMatrix]);

  const colTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const c of rawMatrix?.companies ?? []) {
      totals.set(c, (rawMatrix?.cells ?? []).filter((cell) => cell.to === c).reduce((s, cell) => s + cell.amount, 0));
    }
    return totals;
  }, [rawMatrix]);

  /** Somme des positions nettes (ligne de pied de la table, comme la maquette) — À recevoir = À payer par construction. */
  const netTotals = useMemo(() => {
    const net = data?.net ?? [];
    return {
      receivable: net.filter((n) => n.net > 0).reduce((s, n) => s + n.net, 0),
      payable: net.filter((n) => n.net < 0).reduce((s, n) => s - n.net, 0),
      position: net.reduce((s, n) => s + n.net, 0),
    };
  }, [data]);

  const currentStep = pipelineQuery.data?.steps.find((s) => s.status === 'EN_COURS');
  const meetingStep = pipelineQuery.data?.steps.find((s) => s.step === 'SYNTHESE_GLOBALE_REUNION');
  const quarterLabel = quarterDisplay(quarter, t('quarter.abbr'));
  /** Intensité en échelle racine (« 0 → max DA (échelle racine) », maquette). */
  const intensityOf = (amount: number) => (rawMax > 0 ? Math.sqrt(amount / rawMax) : 0);

  return (
    <div className="q-screen">
      <FolioHeader
        title={t('quarter.title')}
        actions={
          <>
            <label className="q-year">
              <span>{t('quarter.year.label')}</span>
              <select value={year} onChange={(e) => setQuarter(quarterForYear(Number(e.target.value), quarter, current))}>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>
            <div className="q-seg" role="group" aria-label={t('quarter.period.label')}>
              <Tabs
                items={quartersOf(year).map((o) => ({
                  key: o,
                  label: quarterDisplay(o, t('quarter.abbr')),
                  ...(isFutureQuarter(o, current) ? { disabled: true, title: t('quarter.period.future') } : {}),
                }))}
                activeKey={quarter}
                onChange={setQuarter}
              />
            </div>
          </>
        }
      />
      {/* Retour client 29/11 (moindre privilège) : un compte « Agence » ne voit que les chiffres de SON agence ;
          retour client 30/11 : sans note explicative au-dessus du trimestre. */}

      {quarterQuery.isLoading ? (
        <p>{t('common.loading')}</p>
      ) : quarterQuery.error || !data ? (
        <div className="note ko" role="alert">
          <span>{t('common.error')}</span>
          <button type="button" onClick={() => quarterQuery.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      ) : (
        <>
          {/*
           * "Trimestre … — en compensation" — la capture de référence
           * montre une réunion avec convocation, lieu précis et ordre du
           * jour détaillé : aucune entité de planification (convocation,
           * lieu, ordre du jour) n'existe côté API pour ce module. Seules
           * les lignes alimentées par des données RÉELLES sont affichées
           * (étape en cours et limite de la réunion,
           * `/settlement/quarter/:q/pipeline`, Art. 16-18) — aucune
           * convocation ni ordre du jour inventés (voir le rapport de
           * livraison).
           */}
          <div className="sheet q-comp">
            <div className="sheet-head">
              <span>
                {t('quarter.compensation.titlePrefix')}
                {quarterLabel}
                {/* Retour client 30/11 : plus de « (en compensation) » dans le titre — l'état est déjà sur la pastille. */}
              </span>
            </div>
            <div className="sheet-body">
              <div className="q-comp-status">
                <span className={`q-status ${data.closedAt ? 'ok' : 'warn'}`}>
                  {t(data.closedAt ? 'quarter.compensation.status.CLOSED' : 'quarter.compensation.status.OPEN')}
                </span>
                <span className="q-months">{quarterMonths(quarter, locale)}</span>
              </div>
              {pipelineQuery.isLoading ? (
                <p>{t('common.loading')}</p>
              ) : pipelineQuery.error || !pipelineQuery.data ? (
                <p className="muted">{t('common.noData')}</p>
              ) : (
                <dl className="q-dl">
                  {meetingStep ? (
                    <>
                      <dt>{t('quarter.compensation.meeting.label')}</dt>
                      <dd>
                        {meetingStep.label}
                        {meetingStep.completedAt ? (
                          <span className="q-dd-sub">
                            {t('quarter.pipeline.completedAt')} <span className="mono">{formatDateTime(meetingStep.completedAt)}</span>
                          </span>
                        ) : null}
                      </dd>
                      <dt>{t('quarter.compensation.deadline.label')}</dt>
                      <dd>{formatIsoDate(meetingStep.dueDate, locale)}</dd>
                    </>
                  ) : null}
                  {currentStep ? (
                    <>
                      <dt>{t('quarter.compensation.current.label')}</dt>
                      <dd>
                        {currentStep.label}
                        <span className={`q-dd-sub${currentStep.overdue ? ' ko' : ''}`}>
                          {t('quarter.pipeline.dueDate')} : {formatIsoDate(currentStep.dueDate, locale)}
                          {currentStep.overdue ? ` · ${t('quarter.pipeline.overdue')}` : ''}
                        </span>
                      </dd>
                    </>
                  ) : null}
                </dl>
              )}
            </div>
          </div>

          {summaryQuery.isLoading ? (
            <p>{t('common.loading')}</p>
          ) : summaryQuery.error || !summary ? (
            <div className="note ko" role="alert" style={{ margin: '14px 0' }}>
              <span>{t('common.error')}</span>
              <button type="button" onClick={() => summaryQuery.refetch()}>
                {t('common.retry')}
              </button>
            </div>
          ) : (
            <KpiRow>
              <Kpi value={`${formatCompact(summary.grossTotal, locale)} DA`} label={t('quarter.kpi.grossTotal')} title={formatDzd(summary.grossTotal, locale)} />
              <Kpi value={`${formatCompact(summary.bilateralNetTotal, locale)} DA`} label={t('quarter.kpi.bilateralNetTotal')} title={formatDzd(summary.bilateralNetTotal, locale)} />
              <Kpi value={`${formatCompact(summary.multilateralNetTotal, locale)} DA`} label={t('quarter.kpi.multilateralNetTotal')} title={formatDzd(summary.multilateralNetTotal, locale)} />
              <Kpi value={`${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(summary.reductionPct)} %`} label={t('quarter.kpi.reductionPct')} />
              <Kpi value={summary.settledCount} label={t('quarter.kpi.settledCount')} />
              <Kpi value={summary.opposedCount} label={t('quarter.kpi.opposedCount')} />
            </KpiRow>
          )}

          {/* Retours 26/11 : positions nettes en PLEINE largeur (toutes les colonnes visibles, nom de compagnie renvoyé à la ligne). */}
          <div className="sheet q-net" id="quarter-positions">
            <div className="sheet-head">
              <span>{t('quarter.net.title')}</span>
              <button
                type="button"
                className="q-ghost"
                onClick={() =>
                  downloadCsv(
                    `positions-nettes-${quarter}.csv`,
                    buildCsv(['compagnie', 'position_nette'], data.net.map((n) => [n.code, n.net])),
                  )
                }
                disabled={data.net.length === 0}
                title={t('common.exportExcel.note')}
              >
                <Download size={15} strokeWidth={2} aria-hidden="true" />
                {t('common.exportExcel')}
              </button>
            </div>
            <div className="sheet-body flush">
              <div className="t-wrap">
                <table className="t q-net-t">
                  <thead>
                    <tr>
                      <th>{t('quarter.net.col.company')}</th>
                      <th className="num">{t('quarter.net.col.receivable')}</th>
                      <th className="num">{t('quarter.net.col.payable')}</th>
                      <th className="num">{t('quarter.net.col.position')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.net.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="muted" style={{ textAlign: 'center' }}>
                          {t('common.noData')}
                        </td>
                      </tr>
                    ) : (
                      data.net.map((n) => (
                        <tr key={n.code}>
                          <td>
                            <CoChip code={n.code} withName />
                          </td>
                          <td className="mono num">{n.net > 0 ? formatDzd(n.net, locale) : null}</td>
                          <td className="mono num">{n.net < 0 ? formatDzd(-n.net, locale) : null}</td>
                          <td className={`mono num q-pos ${n.net > 0 ? 'pos' : n.net < 0 ? 'neg' : ''}`}>
                            <span className="q-sr">{n.net >= 0 ? t('quarter.net.receivable') : t('quarter.net.payable')} </span>
                            {formatSignedDzd(n.net, locale)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {data.net.length > 0 ? (
                    <tfoot>
                      <tr>
                        <td>{t('quarter.net.total')}</td>
                        <td className="mono num">{formatDzd(netTotals.receivable, locale)}</td>
                        <td className="mono num">{formatDzd(netTotals.payable, locale)}</td>
                        <td className="mono num">{formatDzd(netTotals.position, locale)}</td>
                      </tr>
                    </tfoot>
                  ) : null}
                </table>
              </div>
            </div>
          </div>

          {pvCompanyA && !agencyView ? (
            <div className="sheet">
              <div className="sheet-head">
                <span>{t('quarter.pv.title')}</span>
              </div>
              <div className="sheet-body">
                <p className="st-foot">{t('quarter.pv.note')}</p>
                {pvPartnerCompanies.length === 0 ? (
                  <p className="st-foot">{t('quarter.pv.noPartners')}</p>
                ) : (
                  <div className="mo-bordereaux">
                    <label className="pi-subhead">
                      {t('quarter.pv.companyB')}
                      <select className="ex-input" value={pvCompanyB} onChange={(e) => setPvCompanyB(e.target.value)}>
                        <option value="">{t('quarter.pv.companyB.placeholder')}</option>
                        {pvPartnerCompanies.map((code) => (
                          <option key={code} value={code}>
                            {code}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      className="mo-excel"
                      onClick={() => annexe9PdfMutation.mutate()}
                      disabled={!pvCompanyB || annexe9PdfMutation.isPending}
                      title={t('quarter.pv.button.hint')}
                    >
                      <FileText size={15} strokeWidth={2} aria-hidden="true" />
                      {t('quarter.pv.button')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : null}

          <div className="sheet q-matrix">
            <div className="sheet-head">
              <span>{t('quarter.rawMatrix.title')}</span>
            </div>
            <div className="sheet-body">
              {matrixQuery.isLoading ? (
                <p>{t('common.loading')}</p>
              ) : matrixQuery.error || !rawMatrix || rawMatrix.companies.length === 0 ? (
                <p className="muted">{t('common.noData')}</p>
              ) : (
                <>
                  <div className="t-wrap">
                    <table className="q-heat" aria-label={t('quarter.rawMatrix.title')}>
                      <thead>
                        <tr>
                          <th className="q-heat-corner" scope="col">
                            {t('quarter.rawMatrix.from')}
                          </th>
                          {rawMatrix.companies.map((c) => (
                            <th key={c} scope="col" className="q-heat-code">
                              {c}
                            </th>
                          ))}
                          <th scope="col" className="q-heat-total-h">
                            {t('quarter.rawMatrix.receivableRow')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {rawMatrix.companies.map((from) => (
                          <tr key={from}>
                            <th scope="row" className="q-heat-code q-heat-row">
                              {from}
                            </th>
                            {rawMatrix.companies.map((to) => {
                              if (from === to) return <td key={to} className="q-heat-cell diag" aria-hidden="true" />;
                              const amount = rawAmountAt(from, to);
                              const intensity = intensityOf(amount);
                              return (
                                <td
                                  key={to}
                                  className="q-heat-cell"
                                  style={quarterHeat(intensity, themeTokens)}
                                  title={formatDzd(amount, locale)}
                                >
                                  <span className="mono">{formatCompact(amount, locale)}</span>
                                </td>
                              );
                            })}
                            <td className="mono q-heat-total" title={formatDzd(rowTotals.get(from) ?? 0, locale)}>
                              {formatCompact(rowTotals.get(from) ?? 0, locale)}
                            </td>
                          </tr>
                        ))}
                        <tr>
                          <th scope="row" className="q-heat-total-h q-heat-row">
                            {t('quarter.rawMatrix.payableRow')}
                          </th>
                          {rawMatrix.companies.map((c) => (
                            <td key={c} className="mono q-heat-total center" title={formatDzd(colTotals.get(c) ?? 0, locale)}>
                              {formatCompact(colTotals.get(c) ?? 0, locale)}
                            </td>
                          ))}
                          <td />
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div className="q-legend">
                    <span className="q-legend-bar" aria-hidden="true">
                      {[0.1, 0.4, 0.55, 0.8, 1].map((stop) => (
                        <span key={stop} style={{ background: quarterHeat(stop, themeTokens).background }} />
                      ))}
                    </span>
                    <span>
                      0 → {formatDzd(rawMax, locale)} {t('quarter.rawMatrix.legend.title')}
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="sheet q-flow">
            <div className="sheet-head">
              <span>
                {t('quarter.flow.titlePrefix')}
                {rawMatrix?.companies.length ?? 0}
                {t('quarter.flow.titleSuffix')}
              </span>
            </div>
            <div className="sheet-body">
              <div className="q-flow-bar">
                <div className="q-seg">
                  <Tabs
                    items={[
                      { key: 'multilateral', label: t('quarter.flow.multilateral') },
                      { key: 'bilateral', label: t('quarter.flow.bilateral') },
                    ]}
                    activeKey={flowMode}
                    onChange={(key) => setFlowMode(key as FlowDiagramMode)}
                  />
                </div>
              </div>
              <FlowDiagram
                mode={flowMode}
                net={data.net}
                positions={data.positions}
                formatAmount={(amount) => formatDzd(amount, locale)}
                emptyLabel={t('common.noData')}
                hubLabel={t('quarter.flow.hub')}
              />
            </div>
          </div>

          <PipelineSection quarter={quarter} />

          {agencyView ? null : (
            <div className="sheet q-bordereau">
              <div className="sheet-head">
                <span>{t('quarter.bordereau.title')}</span>
              </div>
              <div className="sheet-body">
                <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
                  {t('quarter.bordereau.reference')}
                </p>
                <p className="mono" style={{ fontSize: 'var(--k-fs-l)', fontWeight: 700, margin: 0 }}>
                  {data.bordereau ?? t('common.notSet')}
                </p>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
