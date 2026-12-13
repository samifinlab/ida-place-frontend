'use client';

import { quarterHeat, useThemeTokens } from '@/lib/heat-ramp';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Download, FileText } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { CoChip } from '@/components/ui/CoChip';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { apiGet, apiGetBlob, apiPath } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { isAgencyScoped } from '@/lib/auth/roles';
import { useCompanyEntry } from '@/lib/company-directory';
import { companyNameForDisplay } from '@/lib/company-label';
import { buildCsv, downloadCsv } from '@/lib/csv';
import { describeApiError } from '@/lib/error-message';
import { isCompanyActor } from '@/lib/recours-actions';
import { saveBlob } from '@/lib/save-blob';
import { SettlementQuarter, SettlementQuarterMatrix, SettlementQuarterSummary } from '@/lib/types';

/** Montant entier sans unité : « 48 149 800 ». */
function formatAmount(amount: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(amount);
}

/** Montant signé : « +1 276 900 » / « −214 400 » / « 0 ». */
function formatSigned(amount: number, locale: string): string {
  if (amount === 0) return formatAmount(0, locale);
  return `${amount > 0 ? '+' : '−'}${formatAmount(Math.abs(amount), locale)}`;
}

/** Montant compact de la matrice (« 1,92 M », « 709 k ») ; la valeur exacte reste en infobulle. */
function formatCompact(amount: number, locale: string): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '−' : '';
  if (abs < 1000) return `${sign}${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(abs)}`;
  if (Math.round(abs / 1000) < 1000) return `${sign}${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(Math.round(abs / 1000))} k`;
  return `${sign}${new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(abs / 1_000_000)} M`;
}

function quarterOf(date: Date): string {
  return `${date.getFullYear()}-Q${Math.floor(date.getMonth() / 3) + 1}`;
}

/** La plateforme n'a pas de données antérieures à 2025 : la navigation s'arrête à T1 2025. */
const FIRST_QUARTER = '2025-Q1';

function shiftQuarter(quarter: string, delta: number): string {
  const [y, q] = [Number(quarter.slice(0, 4)), Number(quarter.slice(-1))];
  const index = y * 4 + (q - 1) + delta;
  return `${Math.floor(index / 4)}-Q${(index % 4) + 1}`;
}

/** Libellé affiché d'un trimestre `AAAA-Qn` : « T4 2026 » en français, « Q4 2026 » en anglais. */
function quarterDisplay(quarter: string, abbr: string): string {
  const m = /^(\d{4})-Q([1-4])$/.exec(quarter);
  return m ? `${abbr}${m[2]} ${m[1]}` : quarter;
}

/** Nom complet d'une compagnie, sans le préfixe « CODE — » d'un nom stocké « CAAT — Compagnie… ». */
function fullName(code: string, name?: string): string {
  if (!name) return '';
  const prefix = new RegExp(`^${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[—–·-]\\s*`, 'i');
  return companyNameForDisplay(name.replace(prefix, ''));
}

/** Logo + code en gras + nom complet en dessous (maquette), et la pastille « Vous » pour sa propre compagnie. */
function CompanyCell({ code, you, youLabel }: { code: string; you?: boolean; youLabel?: string }) {
  const entry = useCompanyEntry(code);
  const name = fullName(code, entry?.name);
  return (
    <span className="q-co">
      <CoChip code={code} />
      <span className="q-co-text">
        <span className="q-co-code">
          {code}
          {you ? <span className="q-you">{youLabel}</span> : null}
        </span>
        {name && name !== code ? <span className="q-co-name">{name}</span> : null}
      </span>
    </span>
  );
}

function CompanyOption({ code }: { code: string }) {
  const entry = useCompanyEntry(code);
  const name = fullName(code, entry?.name);
  return <option value={code}>{name && name !== code ? `${code} · ${name}` : code}</option>;
}

export default function QuarterPage() {
  const { t, locale } = useI18n();
  const themeTokens = useThemeTokens();
  const { me } = useAuth();
  const { toast } = useToast();
  const current = useMemo(() => quarterOf(new Date()), []);
  const [quarter, setQuarter] = useState(current);
  const myCompany = me?.company || undefined;
  const pvCompanyA = isCompanyActor(me) ? me?.company : undefined;
  /** Retour client 01/12 : un compte « Agence » n'a pas le PV de validation-règlement (acte des comptes Compagnie). */
  const agencyView = isAgencyScoped(me);
  /** Rôles de la place (admin, opérateur, commission) : seuls à voir les positions de toutes les compagnies. */
  const placeView = !!me && !isCompanyActor(me);
  const [pvCompanyB, setPvCompanyB] = useState('');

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

  const data = quarterQuery.data;
  const summary = summaryQuery.data;
  const rawMatrix = matrixQuery.data;
  const companies = useMemo(() => rawMatrix?.companies ?? [], [rawMatrix]);
  const pvPartnerCompanies = companies.filter((c) => c !== pvCompanyA);

  const annexe9PdfMutation = useMutation({
    mutationFn: () => apiGetBlob(apiPath`/settlement/quarter/${quarter}/annexe9/pdf?companyA=${pvCompanyA ?? ''}&companyB=${pvCompanyB}`),
    onSuccess: (blob) => saveBlob(blob, `Annexe-9-${quarter}-${pvCompanyA}-${pvCompanyB}.pdf`),
    onError: (err: unknown) => toast(describeApiError(err, t, t('quarter.toast.error')), 'ko'),
  });

  const amountAt = useMemo(() => {
    const byKey = new Map<string, number>();
    for (const c of rawMatrix?.cells ?? []) byKey.set(`${c.from}|${c.to}`, c.amount);
    return (from: string, to: string) => byKey.get(`${from}|${to}`) ?? 0;
  }, [rawMatrix]);
  const rawMax = useMemo(() => Math.max(0, ...(rawMatrix?.cells.map((c) => c.amount) ?? [0])), [rawMatrix]);

  /** À recevoir = total de la ligne (créancier), à payer = total de la colonne (débiteur). */
  const totals = useMemo(() => {
    const receivable = new Map<string, number>();
    const payable = new Map<string, number>();
    for (const c of rawMatrix?.cells ?? []) {
      receivable.set(c.from, (receivable.get(c.from) ?? 0) + c.amount);
      payable.set(c.to, (payable.get(c.to) ?? 0) + c.amount);
    }
    return { receivable: (c: string) => receivable.get(c) ?? 0, payable: (c: string) => payable.get(c) ?? 0 };
  }, [rawMatrix]);

  /** Positions nettes, de la plus créditrice à la plus débitrice (maquette). */
  const positions = useMemo(
    () => companies.map((code) => ({ code, receivable: totals.receivable(code), payable: totals.payable(code), net: totals.receivable(code) - totals.payable(code) })).sort((a, b) => b.net - a.net),
    [companies, totals],
  );
  const maxAbsNet = Math.max(0, ...positions.map((p) => Math.abs(p.net)));
  const grandTotal = positions.reduce((s, p) => s + p.receivable, 0);

  const myNet = myCompany ? totals.receivable(myCompany) - totals.payable(myCompany) : 0;
  const bilateral = useMemo(() => {
    if (!myCompany) return [];
    return companies
      .filter((c) => c !== myCompany)
      .map((code) => ({ code, owesYou: amountAt(myCompany, code), youOwe: amountAt(code, myCompany) }))
      .map((r) => ({ ...r, balance: r.owesYou - r.youOwe }))
      .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
  }, [companies, myCompany, amountAt]);
  const bilateralCount = bilateral.filter((r) => r.balance !== 0).length;

  const quarterLabel = quarterDisplay(quarter, t('quarter.abbr'));
  const subtitle = [
    `${t(data?.closedAt ? 'quarter.sub.closed' : 'quarter.sub.open')} ${quarterLabel}`,
    `${companies.length} ${t('quarter.sub.companies')}`,
    summary ? `${summary.settledCount} ${t('quarter.sub.settled')}` : null,
    summary ? `${summary.opposedCount} ${t('quarter.sub.opposed')}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const intensityOf = (amount: number) => (rawMax > 0 ? Math.sqrt(amount / rawMax) : 0);
  const pct = (value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);

  return (
    <div className="q-screen">
      <FolioHeader
        title={t('quarter.title')}
        subtitle={subtitle}
        actions={
          <div className="q-nav" role="group" aria-label={t('quarter.period.label')}>
            <button type="button" className="q-nav-btn" aria-label={t('quarter.nav.prev')} disabled={quarter <= FIRST_QUARTER} onClick={() => setQuarter((q) => shiftQuarter(q, -1))}>
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <QuarterPicker quarter={quarter} current={current} label={quarterLabel} onPick={setQuarter} />
            <button type="button" className="q-nav-btn" aria-label={t('quarter.nav.next')} disabled={quarter >= current} onClick={() => setQuarter((q) => shiftQuarter(q, 1))}>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        }
      />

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
          {summaryQuery.error ? (
            <div className="note ko" role="alert">
              <span>{t('common.error')}</span>
              <button type="button" onClick={() => summaryQuery.refetch()}>
                {t('common.retry')}
              </button>
            </div>
          ) : summary ? (
            <div className="sheet q-kpis">
              <div className="q-kpi">
                <span className="q-kpi-value">
                  {formatAmount(summary.grossTotal, locale)} <small>DA</small>
                </span>
                <span className="q-kpi-label">{t('quarter.kpi.grossTotal')}</span>
              </div>
              <div className="q-kpi">
                <span className="q-kpi-value">
                  {formatAmount(summary.bilateralNetTotal, locale)} <small>DA</small>
                </span>
                <span className="q-kpi-label">{t('quarter.kpi.bilateralNetTotal')}</span>
              </div>
              <div className="q-kpi">
                <span className="q-kpi-value">
                  {formatAmount(summary.multilateralNetTotal, locale)} <small>DA</small>
                </span>
                <span className="q-kpi-label">{t('quarter.kpi.multilateralNetTotal')}</span>
                {summary.grossTotal > 0 ? (
                  <span className="q-kpi-badge">
                    −{pct(summary.reductionPct)} % {t('quarter.kpi.ofFlows')}
                  </span>
                ) : null}
              </div>
              {myCompany ? (
                <div className="q-kpi">
                  <span className={`q-kpi-value ${myNet > 0 ? 'pos' : myNet < 0 ? 'neg' : ''}`}>
                    {formatSigned(myNet, locale)} <small>DA</small>
                  </span>
                  <span className="q-kpi-label">
                    {t('quarter.kpi.myNet')} · {t(myNet >= 0 ? 'quarter.net.receivable' : 'quarter.net.payable').toLocaleLowerCase(locale)}
                  </span>
                </div>
              ) : (
                <div className="q-kpi">
                  <span className="q-kpi-value">{summary.settledCount}</span>
                  <span className="q-kpi-label">{t('quarter.kpi.settledCount')}</span>
                </div>
              )}
            </div>
          ) : null}

          {myCompany || (pvCompanyA && !agencyView) ? (
            <div className="q-pair">
              {myCompany ? (
                <section className="sheet q-card" aria-labelledby="q-multi-title">
                  <header className="q-card-head">
                    <h2 id="q-multi-title">{t('quarter.multi.title')}</h2>
                    <p>{t('quarter.multi.subtitle')}</p>
                  </header>
                  <div className="q-card-body q-multi-wrap">
                    {myNet === 0 ? (
                      <p className="muted">{t('quarter.multi.none')}</p>
                    ) : (
                      <div className={`q-multi ${myNet > 0 ? 'pos' : 'neg'}`}>
                        <span className="q-multi-end">{myNet > 0 ? t('quarter.flow.hub') : <CompanyEnd code={myCompany} />}</span>
                        <span className="q-multi-arrow">
                          <span className="q-multi-amount">{formatAmount(Math.abs(myNet), locale)} DA</span>
                          <span className="q-multi-line" aria-hidden="true" />
                          <span className="q-multi-dir">{t(myNet > 0 ? 'quarter.net.receivable' : 'quarter.net.payable')}</span>
                        </span>
                        <span className="q-multi-end">{myNet > 0 ? <CompanyEnd code={myCompany} /> : t('quarter.flow.hub')}</span>
                      </div>
                    )}
                  </div>
                </section>
              ) : null}

              {pvCompanyA && !agencyView ? (
                <section className="sheet q-card" aria-labelledby="q-pv-title">
                  <header className="q-card-head">
                    <h2 id="q-pv-title">{t('quarter.pv.title')}</h2>
                  </header>
                  <div className="q-card-body">
                    <p className="q-pv-note">{t('quarter.pv.note')}</p>
                    {pvPartnerCompanies.length === 0 ? (
                      <p className="q-pv-note">{t('quarter.pv.noPartners')}</p>
                    ) : (
                      <>
                        <label className="q-pv-label" htmlFor="q-pv-select">
                          {t('quarter.pv.companyB')}
                        </label>
                        <span className="q-select">
                          <select id="q-pv-select" value={pvCompanyB} onChange={(e) => setPvCompanyB(e.target.value)}>
                            <option value="">{t('quarter.pv.companyB.placeholder')}</option>
                            {pvPartnerCompanies.map((code) => (
                              <CompanyOption key={code} code={code} />
                            ))}
                          </select>
                          <ChevronDown size={16} aria-hidden="true" />
                        </span>
                        <button
                          type="button"
                          className="q-pv-doc"
                          onClick={() => annexe9PdfMutation.mutate()}
                          disabled={!pvCompanyB || annexe9PdfMutation.isPending}
                          title={t('quarter.pv.button.hint')}
                        >
                          <span className="q-pv-icon">
                            <FileText size={16} aria-hidden="true" />
                          </span>
                          <span className="q-pv-text">
                            <span>{t('quarter.pv.doc')}</span>
                            <small>{pvCompanyB ? `${pvCompanyA} ↔ ${pvCompanyB} · PDF` : t('quarter.pv.doc.pick')}</small>
                          </span>
                          <ChevronRight size={16} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}

          {/* Positions de toute la place : réservées aux rôles de la place (admin, commission) — une compagnie ne voit
              pas les positions des autres compagnies (le détail de ses propres règlements est dans « Règlements bilatéraux »). */}
          {placeView ? (
            <section className="sheet q-card" aria-labelledby="q-net-title">
              <header className="q-card-head q-card-head-row">
                <div>
                  <h2 id="q-net-title">{t('quarter.net.title')}</h2>
                  <p>
                    {companies.length} {t('quarter.sub.companies')} · {t('quarter.net.subtitle')}
                  </p>
                </div>
                <button
                  type="button"
                  className="q-ghost"
                  onClick={() =>
                    downloadCsv(
                      `positions-nettes-${quarter}.csv`,
                      buildCsv(
                        ['compagnie', 'a_recevoir', 'a_payer', 'position_nette'],
                        positions.map((p) => [p.code, p.receivable, p.payable, p.net]),
                      ),
                    )
                  }
                  disabled={positions.length === 0}
                  title={t('common.exportExcel.note')}
                >
                  <Download size={15} strokeWidth={2} aria-hidden="true" />
                  {t('quarter.net.download')}
                </button>
              </header>
              {matrixQuery.isLoading ? (
                <p className="q-card-body">{t('common.loading')}</p>
              ) : positions.length === 0 ? (
                <p className="q-card-body muted">{t('common.noData')}</p>
              ) : (
                <div className="t-wrap">
                  <table className="t q-table">
                    <thead>
                      <tr>
                        <th scope="col">{t('quarter.net.col.company')}</th>
                        <th scope="col" className="num">
                          {t('quarter.net.col.receivable')}
                        </th>
                        <th scope="col" className="num">
                          {t('quarter.net.col.payable')}
                        </th>
                        <th scope="col" className="num">
                          {t('quarter.net.col.position')}
                        </th>
                        <th scope="col" className="q-bar-col">
                          <span className="q-sr">{t('quarter.net.col.position')}</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {positions.map((p) => {
                        const width = maxAbsNet > 0 ? (Math.abs(p.net) / maxAbsNet) * 50 : 0;
                        return (
                          <tr key={p.code} className={p.code === myCompany ? 'is-you' : undefined}>
                            <th scope="row">
                              <CompanyCell code={p.code} you={p.code === myCompany} youLabel={t('quarter.you')} />
                            </th>
                            <td className="num">{formatAmount(p.receivable, locale)}</td>
                            <td className="num">{formatAmount(p.payable, locale)}</td>
                            <td className={`num q-strong ${p.net > 0 ? 'pos' : p.net < 0 ? 'neg' : ''}`}>
                              <span className="q-sr">{p.net >= 0 ? t('quarter.net.receivable') : t('quarter.net.payable')} </span>
                              {formatSigned(p.net, locale)}
                            </td>
                            <td className="q-bar-col" aria-hidden="true">
                              <span className="q-bar">{p.net !== 0 ? <span className={`q-bar-fill ${p.net > 0 ? 'pos' : 'neg'}`} style={{ width: `${Math.max(width, 1.5)}%` }} /> : null}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th scope="row">{t('quarter.net.total')}</th>
                        <td className="num">{formatAmount(grandTotal, locale)}</td>
                        <td className="num">{formatAmount(grandTotal, locale)}</td>
                        <td className="num">
                          {formatAmount(
                            positions.reduce((s, p) => s + p.net, 0),
                            locale,
                          )}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </section>
          ) : null}

          {myCompany && bilateral.length > 0 ? (
            <section className="sheet q-card" aria-labelledby="q-bi-title">
              <header className="q-card-head">
                <h2 id="q-bi-title">{t('quarter.bi.title')}</h2>
                <p>{t('quarter.bi.subtitle').replace('{n}', String(bilateralCount))}</p>
              </header>
              <div className="t-wrap">
                <table className="t q-table">
                  <thead>
                    <tr>
                      <th scope="col">{t('quarter.bi.col.partner')}</th>
                      <th scope="col" className="num">
                        {t('quarter.bi.col.owesYou')}
                      </th>
                      <th scope="col" className="num">
                        {t('quarter.bi.col.youOwe')}
                      </th>
                      <th scope="col" className="num">
                        {t('quarter.bi.col.balance')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {bilateral.map((r) => (
                      <tr key={r.code}>
                        <th scope="row">
                          <CompanyCell code={r.code} />
                        </th>
                        <td className="num">{r.owesYou ? formatAmount(r.owesYou, locale) : <span className="q-dash">—</span>}</td>
                        <td className="num">{r.youOwe ? formatAmount(r.youOwe, locale) : <span className="q-dash">—</span>}</td>
                        <td className="num">
                          {r.balance === 0 ? (
                            <span className="q-dash">—</span>
                          ) : (
                            <span className="q-balance">
                              <span className={`q-strong ${r.balance > 0 ? 'pos' : 'neg'}`}>{formatSigned(r.balance, locale)}</span>
                              <span className={`q-tag ${r.balance > 0 ? 'pos' : 'neg'}`}>{t(r.balance > 0 ? 'quarter.bi.toReceive' : 'quarter.bi.toPay')}</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row">{t('quarter.bi.total')}</th>
                      <td className="num">
                        {formatAmount(
                          bilateral.reduce((s, r) => s + r.owesYou, 0),
                          locale,
                        )}
                      </td>
                      <td className="num">
                        {formatAmount(
                          bilateral.reduce((s, r) => s + r.youOwe, 0),
                          locale,
                        )}
                      </td>
                      <td className={`num q-strong ${myNet > 0 ? 'pos' : myNet < 0 ? 'neg' : ''}`}>{formatSigned(myNet, locale)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          ) : null}

          <section className="sheet q-card" aria-labelledby="q-matrix-title">
            <header className="q-card-head q-card-head-row">
              <div>
                <h2 id="q-matrix-title">{t('quarter.rawMatrix.title')}</h2>
                <p>{t('quarter.rawMatrix.subtitle')}</p>
              </div>
              <span className="q-legend" aria-hidden="true">
                {t('quarter.rawMatrix.less')}
                <span className="q-legend-bar">
                  {[0.1, 0.4, 0.55, 0.8, 1].map((stop) => (
                    <span key={stop} style={{ background: quarterHeat(stop, themeTokens).background }} />
                  ))}
                </span>
                {t('quarter.rawMatrix.more')}
              </span>
            </header>
            <div className="q-card-body">
              {matrixQuery.isLoading ? (
                <p>{t('common.loading')}</p>
              ) : matrixQuery.error || companies.length === 0 ? (
                <p className="muted">{t('common.noData')}</p>
              ) : (
                <div className="t-wrap">
                  <table className="q-heat" aria-label={t('quarter.rawMatrix.title')}>
                    <thead>
                      <tr>
                        <th scope="col" className="q-heat-corner">
                          <span className="q-sr">{t('quarter.rawMatrix.from')}</span>
                        </th>
                        {companies.map((c) => (
                          <th key={c} scope="col" className={`q-heat-code${c === myCompany ? ' is-you' : ''}`}>
                            {c}
                          </th>
                        ))}
                        <th scope="col" className="q-heat-total-h">
                          {t('quarter.net.col.receivable')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {companies.map((from) => (
                        <tr key={from}>
                          <th scope="row" className={`q-heat-row${from === myCompany ? ' is-you' : ''}`}>
                            {from}
                          </th>
                          {companies.map((to) => {
                            if (from === to) return <td key={to} className="q-heat-cell diag" aria-hidden="true" />;
                            const amount = amountAt(from, to);
                            if (amount === 0) {
                              return (
                                <td key={to} className="q-heat-cell empty" title={`${from} → ${to} : 0 DA`}>
                                  —
                                </td>
                              );
                            }
                            return (
                              <td key={to} className="q-heat-cell" style={quarterHeat(intensityOf(amount), themeTokens)} title={`${from} → ${to} : ${formatAmount(amount, locale)} DA`}>
                                {formatCompact(amount, locale)}
                              </td>
                            );
                          })}
                          <td className="q-heat-total" title={`${formatAmount(totals.receivable(from), locale)} DA`}>
                            {formatCompact(totals.receivable(from), locale)}
                          </td>
                        </tr>
                      ))}
                      <tr>
                        <th scope="row" className="q-heat-row q-heat-foot">
                          {t('quarter.net.col.payable')}
                        </th>
                        {companies.map((c) => (
                          <td key={c} className="q-heat-total center" title={`${formatAmount(totals.payable(c), locale)} DA`}>
                            {formatCompact(totals.payable(c), locale)}
                          </td>
                        ))}
                        <td />
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

/**
 * Clic sur le trimestre : sélecteur année (‹ ›) et les quatre trimestres de l'année ; les trimestres futurs sont
 * grisés. Échap ou un clic à l'extérieur le ferme ; le focus revient sur le bouton.
 */
function QuarterPicker({ quarter, current, label, onPick }: { quarter: string; current: string; label: string; onPick: (quarter: string) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(Number(quarter.slice(0, 4)));
  /** Position (fixe) sous le bouton : le panneau échappe au rognage de la pilule. */
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const firstYear = Number(FIRST_QUARTER.slice(0, 4));
  const currentYear = Number(current.slice(0, 4));

  useEffect(() => {
    if (!open) return;
    setYear(Number(quarter.slice(0, 4)));
    const place = () => {
      const r = trigger.current?.getBoundingClientRect();
      if (r) setPos({ top: r.bottom + 8, left: r.left + r.width / 2 });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    const onDown = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    wrap.current?.querySelector<HTMLButtonElement>('.q-qp-item[aria-pressed="true"], .q-qp-item:not(:disabled)')?.focus();
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, quarter]);

  return (
    <div className="q-qp" ref={wrap}>
      <button type="button" ref={trigger} className="q-nav-label" aria-haspopup="dialog" aria-expanded={open} title={t('quarter.nav.pick')} onClick={() => setOpen((v) => !v)}>
        <CalendarDays size={15} aria-hidden="true" />
        <span aria-live="polite">{label}</span>
      </button>
      {open ? (
        <div className="q-qp-pop" role="dialog" aria-label={t('quarter.nav.pick')} style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden' }}>
          <div className="q-qp-year">
            <button type="button" className="q-nav-btn" aria-label={t('quarter.nav.prevYear')} disabled={year <= firstYear} onClick={() => setYear((y) => y - 1)}>
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <span className="q-qp-year-label">{year}</span>
            <button type="button" className="q-nav-btn" aria-label={t('quarter.nav.nextYear')} disabled={year >= currentYear} onClick={() => setYear((y) => y + 1)}>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="q-qp-grid">
            {[1, 2, 3, 4].map((n) => {
              const q = `${year}-Q${n}`;
              return (
                <button
                  key={q}
                  type="button"
                  className="q-qp-item"
                  aria-pressed={q === quarter}
                  disabled={q > current || q < FIRST_QUARTER}
                  title={q > current ? t('quarter.period.future') : undefined}
                  onClick={() => {
                    onPick(q);
                    setOpen(false);
                    trigger.current?.focus();
                  }}
                >
                  {quarterDisplay(q, t('quarter.abbr')).split(' ')[0]}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Extrémité « compagnie » du règlement multilatéral : logo + code. */
function CompanyEnd({ code }: { code: string }) {
  return (
    <span className="q-multi-co">
      <CoChip code={code} />
      <b>{code}</b>
    </span>
  );
}
