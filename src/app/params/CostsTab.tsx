'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight, Table2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { suggestNextVersion, todayIso } from '@/components/metering/PriceGridEditor';
import { CoChip } from '@/components/ui/CoChip';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet, apiPath, apiPut } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import { useAuth } from '@/lib/auth-context';
import { buildCsv, downloadCsv } from '@/lib/csv';
import { formatDate } from '@/lib/date-format';
import { describeApiError } from '@/lib/error-message';
import { buildRecentPeriods } from '@/lib/period-options';
import { PlaceMeteringSummary, PriceGrid } from '@/lib/types';

/**
 * Retour client 30/11 — « Coûts & tarification » en facturation à l'usage (maquette) : chaque unité consommée est
 * facturée au prix unitaire, sans abonnement ni quota. Trois cartes : coûts du mois (navigation par mois, indicateurs,
 * détail par inducteur), facturation par compagnie, grille tarifaire (prix unitaires seulement ; la publication crée
 * une nouvelle version datée du jour, SEC-37, le serveur restant juge : 400/409).
 */

/** Mois courant (AAAA-MM) : la navigation ne va jamais au-delà. */
const CURRENT_PERIOD = buildRecentPeriods(1)[0];
/** Retour client 30/11 : sélecteur mois / année, sur les années récentes de la place. */
const FIRST_YEAR = Number(CURRENT_PERIOD.slice(0, 4)) - 4;

function shiftPeriod(period: string, months: number): string {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + months, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Espace fine insécable (séparateur `fr`) remplacée par une espace insécable ordinaire, plus lisible en Urbanist. */
const NARROW_NBSP = new RegExp(String.fromCharCode(0x202f), 'g');
const NBSP = String.fromCharCode(0xa0);

function num(value: number, locale: string, digits: { min?: number; max: number }): string {
  try {
    return new Intl.NumberFormat(locale, { minimumFractionDigits: digits.min ?? 0, maximumFractionDigits: digits.max }).format(value).replace(NARROW_NBSP, NBSP);
  } catch {
    return String(value);
  }
}

/** Montant au centime : « 954,73 DA ». */
export function formatDa(amount: number, locale: string): string {
  return `${num(amount, locale, { min: 2, max: 2 })}${NBSP}DA`;
}

/** Quantité consommée : entiers pour les compteurs, jusqu'au millième pour le stockage (« 0,014 »). */
function formatQty(value: number, locale: string): string {
  return num(value, locale, { max: 3 });
}

/** « Novembre 2026 ». */
function monthLabel(period: string, locale: string): string {
  const [y, m] = period.split('-').map(Number);
  const s = new Date(Date.UTC(y, (m || 1) - 1, 1)).toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return s.charAt(0).toLocaleUpperCase(locale) + s.slice(1);
}

/** Libellé d'une quantité consommée : « Appels API », « Stockage documentaire (Go-mois) » (unité entre parenthèses sauf tranche « 1 000 … »). */
function quantityLabel(label: string, unit: string): string {
  return /^\d/.test(unit) ? label : `${label} (${unit})`;
}

/** Nom affiché d'une compagnie (maquette) : sans le préfixe « CODE — » d'un nom stocké « CAAT — Compagnie… ». */
function companyName(code: string, name: string): string {
  const prefix = new RegExp(`^${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[—–·-]\\s*`, 'i');
  return name.trim().replace(prefix, '') || code;
}

type Translate = (key: TranslationKey) => string;

/** Libellés courts d'un inducteur (maquette : « Stockage (Go-mois) », « Montant API ») ; libellés génériques à défaut. */
function metricLabels(t: Translate, m: { metric: string; label: string; unit: string }): { qty: string; amount: string } {
  const qtyKey = `params.billing.qty.${m.metric}` as TranslationKey;
  const amountKey = `params.billing.amountOf.${m.metric}` as TranslationKey;
  const qty = t(qtyKey);
  const amount = t(amountKey);
  return {
    qty: qty === qtyKey ? quantityLabel(m.label, m.unit) : qty,
    amount: amount === amountKey ? `${t('params.billing.col.amount')} ${m.label}` : amount,
  };
}

type Summary = PlaceMeteringSummary;

export function CostsTab() {
  const { t, locale } = useI18n();
  const { hasPrivilege } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState(CURRENT_PERIOD);

  const summaryQuery = useQuery({
    queryKey: ['metering', 'place-summary', period],
    queryFn: () => apiGet<Summary>(apiPath`/metering/place-summary/${period}`),
  });
  const gridQuery = useQuery({ queryKey: ['pricing', 'grid'], queryFn: () => apiGet<PriceGrid>('/pricing/grid') });
  const saveGrid = useMutation({
    mutationFn: (next: PriceGrid) => apiPut<PriceGrid>('/pricing/grid', next),
    onSuccess: (next) => {
      void queryClient.invalidateQueries({ queryKey: ['pricing', 'grid'] });
      void queryClient.invalidateQueries({ queryKey: ['metering'] });
      toast(`${t('metering.toast.gridSaved')} ${next.version}, ${t('metering.grid.effectiveFrom')} ${formatDate(next.effectiveFrom)}`, 'ok');
    },
    onError: (err: unknown) => toast(describeApiError(err, t, t('metering.toast.gridError')), 'ko'),
  });

  const summary = summaryQuery.data;
  const month = monthLabel(period, locale);
  const companies = summary?.companies ?? [];
  const metrics = summary?.lines ?? [];

  function exportCsv() {
    if (!summary) return;
    const header = [t('params.billing.col.company'), ...metrics.flatMap((m) => [metricLabels(t, m).qty, metricLabels(t, m).amount]), t('params.billing.total')];
    const rows = companies.map((c) => [companyName(c.code, c.name), ...metrics.flatMap((m) => {
      const l = c.lines.find((x) => x.metric === m.metric);
      return [l?.measured ?? 0, l?.amountHT ?? 0];
    }), c.totalHT]);
    rows.push([t('params.billing.totalRow'), ...metrics.flatMap((m) => [m.measured, m.amountHT]), summary.revenueTotal]);
    downloadCsv(`facturation-${summary.period}.csv`, buildCsv(header, rows));
  }

  const failed = summaryQuery.error;
  const retryable = !(failed instanceof ApiError && failed.status >= 400 && failed.status < 500);

  return (
    <div className="pb">
      <section className="sheet pb-card" aria-labelledby="pb-usage-title">
        <header className="pb-head">
          <div>
            <h2 id="pb-usage-title" className="pb-title">{t('params.billing.title')}</h2>
            <p className="pb-sub">{t('params.billing.subtitle').replace('{period}', month.toLocaleLowerCase(locale))}</p>
          </div>
          <div className="pb-actions">
            <div className="pb-month" role="group" aria-label={t('metering.selector.period')}>
              <button type="button" className="pb-month-btn" aria-label={t('params.billing.prev')} title={t('params.billing.prev')} disabled={period <= `${FIRST_YEAR}-01`} onClick={() => setPeriod((p) => shiftPeriod(p, -1))}>
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <MonthPicker period={period} label={month} onPick={setPeriod} />
              <button type="button" className="pb-month-btn" aria-label={t('params.billing.next')} title={t('params.billing.next')} disabled={period >= CURRENT_PERIOD} onClick={() => setPeriod((p) => shiftPeriod(p, 1))}>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
            <button type="button" className="btn-outline" onClick={exportCsv} disabled={!summary} title={t('common.exportExcel.note')}>
              <Table2 size={16} aria-hidden="true" />
              {t('params.export')}
            </button>
          </div>
        </header>

        {summaryQuery.isLoading ? (
          <p className="pb-pad">{t('common.loading')}</p>
        ) : failed || !summary ? (
          <div className="note ko pb-pad-note" role="alert">
            <span>{describeApiError(failed, t, t('common.error'))}</span>
            {retryable ? (
              <button type="button" onClick={() => summaryQuery.refetch()}>
                {t('common.retry')}
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <div className="pb-kpis">
              <div className="pb-kpi">
                <span className="pb-kpi-value">{formatDa(summary.revenueTotal, locale)}</span>
                <span className="pb-kpi-label">{t('params.billing.kpi.total')}</span>
                <span className="pb-kpi-note">{t('params.billing.kpi.totalNote')}</span>
              </div>
              {metrics.map((m) => (
                <div className="pb-kpi" key={m.metric}>
                  <span className="pb-kpi-value">{formatQty(m.measured, locale)}</span>
                  <span className="pb-kpi-label">{metricLabels(t, m).qty}</span>
                  <span className="pb-kpi-note">{formatDa(m.amountHT, locale)}</span>
                </div>
              ))}
              <div className="pb-kpi">
                <span className="pb-kpi-value">{summary.billedCount ?? companies.filter((c) => c.totalHT > 0).length}</span>
                <span className="pb-kpi-label">{t('params.billing.kpi.companies')}</span>
              </div>
            </div>

            <div className="t-wrap">
              <table className="t pb-table">
                <thead>
                  <tr>
                    <th scope="col">{t('params.billing.col.metric')}</th>
                    <th scope="col">{t('params.billing.col.unit')}</th>
                    <th scope="col" className="pb-end">{t('params.billing.col.consumed')}</th>
                    <th scope="col" className="pb-end">{t('params.billing.col.unitPrice')}</th>
                    <th scope="col" className="pb-end">{t('params.billing.col.amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.map((m) => (
                    <tr key={m.metric}>
                      <th scope="row" className="pb-strong">{m.label}</th>
                      <td className="pb-muted">{m.unit}</td>
                      <td className="mono pb-end">{formatQty(m.measured, locale)}</td>
                      <td className="mono pb-end">{m.unitPrice !== undefined ? `${num(m.unitPrice, locale, { max: 2 })}${NBSP}DA` : ''}</td>
                      <td className="mono pb-end">{formatDa(m.amountHT, locale)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="pb-total">
                    <th scope="row" colSpan={4}>{t('params.billing.total')}</th>
                    <td className="mono pb-end">{formatDa(summary.revenueTotal, locale)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </section>

      {summary ? (
        <section className="sheet pb-card" aria-labelledby="pb-companies-title">
          <header className="pb-head">
            <div>
              <h2 id="pb-companies-title" className="pb-title">{t('params.billing.byCompany.title')}</h2>
              <p className="pb-sub">
                {t('params.billing.byCompany.subtitle').replace('{n}', String(summary.adherentCount)).replace('{period}', month.toLocaleLowerCase(locale))}
              </p>
            </div>
          </header>
          {companies.length === 0 ? (
            <p className="pb-pad pb-muted">{t('params.billing.byCompany.empty')}</p>
          ) : (
            <div className="t-wrap">
              <table className="t pb-table pb-companies">
                <thead>
                  <tr>
                    <th scope="col">{t('params.billing.col.company')}</th>
                    {metrics.flatMap((m) => [
                      <th scope="col" className="pb-end" key={`${m.metric}-q`}>{metricLabels(t, m).qty}</th>,
                      <th scope="col" className="pb-end" key={`${m.metric}-a`}>{metricLabels(t, m).amount}</th>,
                    ])}
                    <th scope="col" className="pb-end">{t('params.billing.total')}</th>
                  </tr>
                </thead>
                <tbody>
                  {companies.map((c) => (
                    <tr key={c.code}>
                      <th scope="row">
                        <span className="pb-company">
                          <CoChip code={c.code} name={companyName(c.code, c.name)} />
                          <span className="pb-company-name">{companyName(c.code, c.name)}</span>
                        </span>
                      </th>
                      {metrics.flatMap((m) => {
                        const l = c.lines.find((x) => x.metric === m.metric);
                        return [
                          <td className="mono pb-end" key={`${m.metric}-q`}>{formatQty(l?.measured ?? 0, locale)}</td>,
                          <td className="mono pb-end" key={`${m.metric}-a`}>{formatDa(l?.amountHT ?? 0, locale)}</td>,
                        ];
                      })}
                      <td className="mono pb-end pb-strong">{formatDa(c.totalHT, locale)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="pb-total">
                    <th scope="row">{t('params.billing.totalRow')}</th>
                    {metrics.flatMap((m) => [
                      <td className="mono pb-end" key={`${m.metric}-q`}>{formatQty(m.measured, locale)}</td>,
                      <td className="mono pb-end" key={`${m.metric}-a`}>{formatDa(m.amountHT, locale)}</td>,
                    ])}
                    <td className="mono pb-end">{formatDa(summary.revenueTotal, locale)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {gridQuery.data ? (
        <UsagePriceGrid grid={gridQuery.data} canEdit={hasPrivilege('grid')} saving={saveGrid.isPending} onPublish={(next) => saveGrid.mutateAsync(next)} />
      ) : gridQuery.isLoading ? (
        <p>{t('common.loading')}</p>
      ) : (
        <div className="note ko" role="alert">
          <span>{t('common.error')}</span>
          <button type="button" onClick={() => gridQuery.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Retour client 30/11 : un clic sur le mois ouvre un sélecteur mois / année (année ‹ › et grille des 12 mois) ;
 * les mois futurs sont grisés. Échap ou un clic à l'extérieur le ferme ; le focus revient sur le bouton.
 */
function MonthPicker({ period, label, onPick }: { period: string; label: string; onPick: (period: string) => void }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(Number(period.slice(0, 4)));
  /** Position (fixe) du sélecteur sous le bouton : il échappe ainsi au rognage de la carte et de la pilule. */
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const currentYear = Number(CURRENT_PERIOD.slice(0, 4));

  useEffect(() => {
    if (!open) return;
    setYear(Number(period.slice(0, 4)));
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
    wrap.current?.querySelector<HTMLButtonElement>('.pb-mp-month[aria-pressed="true"], .pb-mp-month:not(:disabled)')?.focus();
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, period]);

  const months = Array.from({ length: 12 }, (_, i) => {
    const p = `${year}-${String(i + 1).padStart(2, '0')}`;
    const name = new Date(Date.UTC(year, i, 1)).toLocaleDateString(locale, { month: 'short', timeZone: 'UTC' });
    return { p, name: name.charAt(0).toLocaleUpperCase(locale) + name.slice(1) };
  });

  return (
    <div className="pb-mp" ref={wrap}>
      <button
        type="button"
        ref={trigger}
        className="pb-month-label"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t('params.billing.pickMonth')}
        onClick={() => setOpen((v) => !v)}
      >
        <CalendarDays size={15} aria-hidden="true" />
        <span aria-live="polite">{label}</span>
      </button>
      {open ? (
        <div className="pb-mp-pop" role="dialog" aria-label={t('params.billing.pickMonth')} style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden' }}>
          <div className="pb-mp-year">
            <button type="button" className="pb-month-btn" aria-label={t('params.billing.prevYear')} disabled={year <= FIRST_YEAR} onClick={() => setYear((y) => y - 1)}>
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <span className="pb-mp-year-label">{year}</span>
            <button type="button" className="pb-month-btn" aria-label={t('params.billing.nextYear')} disabled={year >= currentYear} onClick={() => setYear((y) => y + 1)}>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="pb-mp-grid">
            {months.map((m) => (
              <button
                key={m.p}
                type="button"
                className="pb-mp-month"
                aria-pressed={m.p === period}
                disabled={m.p > CURRENT_PERIOD}
                onClick={() => {
                  onPick(m.p);
                  setOpen(false);
                  trigger.current?.focus();
                }}
              >
                {m.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Grille à l'usage : prix unitaire par inducteur, rien d'autre (ni abonnement ni quota). Publier crée la version
 * suivante (`TARIF-AAAA.NN`) datée du jour ; abonnement et quotas sont envoyés à 0 (inopérants depuis le 30/11).
 */
function UsagePriceGrid({ grid, canEdit, saving, onPublish }: { grid: PriceGrid; canEdit: boolean; saving: boolean; onPublish: (next: PriceGrid) => Promise<unknown> }) {
  const { t } = useI18n();
  const initial = useMemo(() => Object.fromEntries(grid.metrics.map((m) => [m.metric, String(m.unitPrice)])), [grid]);
  const [prices, setPrices] = useState<Record<string, string>>(initial);
  useEffect(() => setPrices(initial), [initial]);

  const raw = grid.metrics.map((m) => (prices[m.metric] ?? '').trim());
  const parsed = raw.map((r) => Number(r.replace(',', '.')));
  const dirty = grid.metrics.some((m, i) => raw[i] !== String(m.unitPrice));
  const invalid = parsed.map((p, i) => raw[i] === '' || !Number.isFinite(p) || p < 0);
  const anyInvalid = invalid.some(Boolean);
  const priceHeader = t('params.billing.grid.col.price');

  async function publish() {
    if (!dirty || anyInvalid) return;
    try {
      await onPublish({
        version: suggestNextVersion(grid.version),
        effectiveFrom: todayIso(),
        subscription: { label: grid.subscription.label, monthly: 0 },
        metrics: grid.metrics.map((m, i) => ({ ...m, includedQuota: 0, unitPrice: parsed[i] })),
      });
    } catch {
      // le parent affiche déjà l'erreur ; la saisie est conservée.
    }
  }

  return (
    <section className="sheet pb-card" aria-labelledby="pb-grid-title">
      <header className="pb-head">
        <div>
          <h2 id="pb-grid-title" className="pb-title">{t('params.billing.grid.title')}</h2>
          <p className="pb-sub">{t('params.billing.grid.subtitle')}</p>
        </div>
      </header>
      {!canEdit ? <p className="pb-pad pb-muted">{t('metering.grid.readonly')}</p> : null}
      <div className="t-wrap">
        <table className="t pb-table pb-grid">
          <thead>
            <tr>
              <th scope="col">{t('params.billing.grid.col.metric')}</th>
              <th scope="col">{t('params.billing.col.unit')}</th>
              <th scope="col" className="pb-end">{priceHeader}</th>
            </tr>
          </thead>
          <tbody>
            {grid.metrics.map((m, i) => (
              <tr key={m.metric}>
                <th scope="row" className="pb-strong">{m.label}</th>
                <td className="pb-muted">{m.unit}</td>
                <td className="pb-end">
                  <input
                    type="text"
                    inputMode="decimal"
                    className="pb-price"
                    aria-label={`${m.label} : ${priceHeader}`}
                    aria-invalid={invalid[i] || undefined}
                    value={prices[m.metric] ?? ''}
                    disabled={!canEdit || saving}
                    onChange={(e) => setPrices((p) => ({ ...p, [m.metric]: e.target.value }))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer className="pb-grid-foot">
        <p className="pb-muted">{t('params.billing.grid.note')}</p>
        {canEdit ? (
          <div className="pb-grid-actions">
            <button type="button" className="btn-outline" disabled={!dirty || saving} onClick={() => setPrices(initial)}>
              {t('common.cancel')}
            </button>
            <button type="button" className="btn-primary" disabled={!dirty || anyInvalid || saving} onClick={() => void publish()}>
              {t('params.billing.grid.publish')}
            </button>
          </div>
        ) : null}
      </footer>
      {dirty && anyInvalid ? <p className="pb-pad pb-err" role="alert">{t('params.billing.grid.invalid')}</p> : null}
    </section>
  );
}
