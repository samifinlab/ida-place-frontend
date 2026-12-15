'use client';

import { useQuery } from '@tanstack/react-query';
import { Calendar, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { PlaceOnlyGuard } from '@/components/PlaceOnlyGuard';
import { LineChart } from '@/components/ui/BarChart';
import { CoChip } from '@/components/ui/CoChip';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet } from '@/lib/api-client';
import { formatDate } from '@/lib/date-format';
import { PilotageOverview, PilotageOverviewCost } from '@/lib/types';

type T = (k: TranslationKey) => string;

/** Raccourcis de période (retour client 14/12) ; `custom` = dates saisies dans « Du / Au ». */
type Preset = 'all' | 'year' | 'quarter' | 'month' | 'last12' | 'custom';
interface Period {
  preset: Preset;
  from?: string;
  to?: string;
}

const PRESETS: Exclude<Preset, 'custom'>[] = ['all', 'year', 'quarter', 'month', 'last12'];

/** Date calendaire `AAAA-MM-JJ` à partir de composants LOCAUX (jamais `toISOString`, décalage UTC possible). */
function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function presetRange(preset: Exclude<Preset, 'custom'>, now: Date = new Date()): Period {
  const today = ymd(now);
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (preset) {
    case 'all':
      return { preset };
    case 'year':
      return { preset, from: `${y}-01-01`, to: today };
    case 'quarter':
      return { preset, from: ymd(new Date(y, Math.floor(m / 3) * 3, 1)), to: today };
    case 'month':
      return { preset, from: ymd(new Date(y, m, 1)), to: today };
    case 'last12':
      return { preset, from: ymd(new Date(y, m - 12, now.getDate() + 1)), to: today };
  }
}

function fill(template: string, values: Record<string, string | number>): string {
  return Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), template);
}

function periodLabel(p: Period, t: T, locale: string): string {
  const now = new Date();
  if (p.preset === 'all') return t('pilo.period.all');
  if (p.preset === 'year') return fill(t('pilo.period.yearN'), { year: now.getFullYear() });
  if (p.preset === 'quarter') return fill(t('pilo.period.quarterN'), { q: Math.floor(now.getMonth() / 3) + 1, year: now.getFullYear() });
  if (p.preset === 'month') return now.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  if (p.preset === 'last12') return t('pilo.period.last12');
  if (p.from && p.to) return fill(t('pilo.period.range'), { from: formatDate(p.from), to: formatDate(p.to) });
  if (p.from) return fill(t('pilo.period.since'), { from: formatDate(p.from) });
  if (p.to) return fill(t('pilo.period.until'), { to: formatDate(p.to) });
  return t('pilo.period.all');
}

function amount(value: number, locale: string): string {
  return Math.round(value).toLocaleString(locale, { maximumFractionDigits: 0 });
}

function pct(value: number | null, locale: string): string {
  return value === null ? '—' : `${value.toLocaleString(locale, { maximumFractionDigits: 1 })} %`;
}

/** Sélecteur de période : raccourcis + « Du / Au », appliqué seulement sur « Appliquer » (maquette 14/12). */
function PeriodPicker({ value, onChange, t, locale }: { value: Period; onChange: (p: Period) => void; t: T; locale: string }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Period>(value);
  const boxRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dialogId = useId();
  const invalid = !!draft.from && !!draft.to && draft.from > draft.to;

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const presetLabel: Record<Exclude<Preset, 'custom'>, TranslationKey> = {
    all: 'pilo.period.all',
    year: 'pilo.period.year',
    quarter: 'pilo.period.quarter',
    month: 'pilo.period.month',
    last12: 'pilo.period.last12',
  };

  return (
    <div className="pi-pp" ref={boxRef}>
      <button
        ref={buttonRef}
        type="button"
        className="pi-pp-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        aria-label={`${t('pilo.period.label')} : ${periodLabel(value, t, locale)}`}
        onClick={() => {
          setDraft(value);
          setOpen((o) => !o);
        }}
      >
        <Calendar size={16} aria-hidden="true" />
        <span>{periodLabel(value, t, locale)}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open ? (
        <div className="pi-pp-pop" role="dialog" id={dialogId} aria-label={t('pilo.period.label')}>
          <div className="pi-pp-presets">
            {PRESETS.map((p) => (
              <button key={p} type="button" className="pi-pp-chip" aria-pressed={draft.preset === p} onClick={() => setDraft(presetRange(p))}>
                {t(presetLabel[p])}
              </button>
            ))}
          </div>
          <div className="pi-pp-dates">
            <label>
              <span>{t('pilo.period.from')}</span>
              <input type="date" value={draft.from ?? ''} max={draft.to} onChange={(e) => setDraft({ preset: 'custom', from: e.target.value || undefined, to: draft.to })} />
            </label>
            <label>
              <span>{t('pilo.period.to')}</span>
              <input type="date" value={draft.to ?? ''} min={draft.from} onChange={(e) => setDraft({ preset: 'custom', from: draft.from, to: e.target.value || undefined })} />
            </label>
          </div>
          {invalid ? (
            <p className="pi-pp-error" role="alert">
              {t('pilo.period.invalid')}
            </p>
          ) : null}
          <div className="pi-pp-foot">
            <button type="button" className="pi-pp-reset" onClick={() => setDraft(presetRange('year'))}>
              {t('pilo.period.reset')}
            </button>
            <button
              type="button"
              className="btn-primary pi-pp-apply"
              disabled={invalid}
              onClick={() => {
                onChange(draft);
                setOpen(false);
                buttonRef.current?.focus();
              }}
            >
              {t('pilo.period.apply')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function CompensationColumn({ kind, rows, max, t, locale }: { kind: 'receive' | 'pay'; rows: { code: string; net: number }[]; max: number; t: T; locale: string }) {
  const total = rows.reduce((s, r) => s + Math.abs(r.net), 0);
  return (
    <div className={`pi-comp-col ${kind}`}>
      <p className="pi-comp-head">
        <strong>{t(kind === 'receive' ? 'pilo.comp.receive' : 'pilo.comp.pay')}</strong>
        <span>{fill(t('pilo.comp.summary'), { count: rows.length, amount: `${amount(total, locale)} DA` })}</span>
      </p>
      <ul className="pi-comp-list">
        {rows.map((r) => (
          <li key={r.code} title={`${r.code} : ${amount(r.net, locale)} DA`}>
            <span className="pi-comp-co">
              <CoChip code={r.code} />
              <b>{r.code}</b>
            </span>
            <span className="pi-comp-track" aria-hidden="true">
              <span style={{ width: `${(Math.abs(r.net) / max) * 100}%` }} />
            </span>
            <span className="pi-comp-amount">
              {kind === 'receive' ? '+' : '−'}
              {amount(Math.abs(r.net), locale)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CostList({ items, t, locale, withName }: { items: PilotageOverviewCost[]; t: T; locale: string; withName?: boolean }) {
  if (items.length === 0) return <p className="pi-muted">{t('pilo.cost.none')}</p>;
  const max = Math.max(1, ...items.map((i) => i.avgAmount));
  return (
    <ul className="pi-cost-list">
      {items.slice(0, 6).map((i) => (
        <li key={i.code} title={`${i.count} dossier(s)`}>
          <span className="pi-cost-name">{withName && i.name ? `${i.code} · ${i.name}` : i.code}</span>
          <span className="pi-cost-track" aria-hidden="true">
            <span style={{ width: `${(i.avgAmount / max) * 100}%` }} />
          </span>
          <span className="pi-cost-amount">{amount(i.avgAmount, locale)} DA</span>
        </li>
      ))}
    </ul>
  );
}

/** Mois abrégé (« nov. »), avec l'année quand la période couvre plusieurs années. */
function monthTick(month: string, locale: string, withYear: boolean): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1, 1));
  return d.toLocaleDateString(locale, withYear ? { month: 'short', year: '2-digit', timeZone: 'UTC' } : { month: 'short', timeZone: 'UTC' });
}

function Overview({ data, label, t, locale }: { data: PilotageOverview; label: string; t: T; locale: string }) {
  const receive = data.compensation.positions.filter((p) => p.net > 0).sort((a, b) => b.net - a.net);
  const pay = data.compensation.positions.filter((p) => p.net < 0).sort((a, b) => a.net - b.net);
  const maxNet = Math.max(1, ...data.compensation.positions.map((p) => Math.abs(p.net)));
  const multiYear = new Set(data.monthlyDeclarations.map((m) => m.month.slice(0, 4))).size > 1;
  const chip = <span className="pi-chip">{label}</span>;

  return (
    <>
      <section className="sheet pi-kpis" aria-label={t('pilotage.title')}>
        <div className="pi-kpi">
          <div className="pi-kpi-value">{data.kpis.recoursEnCours.toLocaleString(locale)}</div>
          <div className="pi-kpi-label">{t('pilo.kpi.recoursEnCours')}</div>
        </div>
        <div className="pi-kpi">
          <div className="pi-kpi-value">{data.kpis.delaisDepasses.toLocaleString(locale)}</div>
          <div className="pi-kpi-label">{t('pilo.kpi.delaisDepasses')}</div>
        </div>
        <div className="pi-kpi">
          <div className="pi-kpi-value">{data.kpis.dossiers.toLocaleString(locale)}</div>
          <div className="pi-kpi-label">{t('pilo.kpi.dossiers')}</div>
        </div>
        <div className="pi-kpi">
          <div className="pi-kpi-value">{data.kpis.dossiersIda.toLocaleString(locale)}</div>
          <div className="pi-kpi-label">{t('pilo.kpi.dossiersIda')}</div>
        </div>
        <div className="pi-kpi">
          <div className="pi-kpi-value">
            {data.kpis.eligibiliteRatePct === null ? '—' : data.kpis.eligibiliteRatePct.toLocaleString(locale, { maximumFractionDigits: 1 })}
            {data.kpis.eligibiliteRatePct === null ? null : <small> %</small>}
          </div>
          <div className="pi-kpi-label">{t('pilo.kpi.eligibilite')}</div>
        </div>
      </section>

      <section className="sheet pi-card" aria-labelledby="pi-comp-title">
        <div className="pi-card-head">
          <h2 id="pi-comp-title">{t('pilo.comp.title')}</h2>
          {chip}
        </div>
        {receive.length === 0 && pay.length === 0 ? (
          <p className="pi-muted pi-pad">{t('pilo.comp.empty')}</p>
        ) : (
          <div className="pi-comp">
            <CompensationColumn kind="receive" rows={receive} max={maxNet} t={t} locale={locale} />
            <CompensationColumn kind="pay" rows={pay} max={maxNet} t={t} locale={locale} />
          </div>
        )}
      </section>

      <div className="pi-pair">
        <section className="sheet pi-card" aria-labelledby="pi-match-title">
          <div className="pi-card-head">
            <h2 id="pi-match-title">{t('pilo.match.title')}</h2>
          </div>
          <div className="pi-card-body">
            <div className="pi-big">{pct(data.appariement.tauxAppariementPct, locale)}</div>
            <div className="pi-big-label">{t('pilo.match.rate')}</div>
            <div className="pi-progress" aria-hidden="true">
              <span style={{ width: `${Math.max(0, Math.min(100, data.appariement.tauxAppariementPct ?? 0))}%` }} />
            </div>
            <dl className="pi-rows">
              <div>
                <dt>{t('pilo.match.auto')}</dt>
                <dd>{pct(data.appariement.tauxAutoPct, locale)}</dd>
              </div>
              <div>
                <dt>{t('pilo.match.pending')}</dt>
                <dd>{data.appariement.enAttente.toLocaleString(locale)}</dd>
              </div>
              <div>
                <dt>{t('pilo.match.delay')}</dt>
                <dd>{data.appariement.delaiMoyenJours === null ? '—' : `${data.appariement.delaiMoyenJours.toLocaleString(locale)} j`}</dd>
              </div>
              <div>
                <dt>{t('pilo.match.horsIda')}</dt>
                <dd>{pct(data.appariement.tauxHorsIdaPct, locale)}</dd>
              </div>
            </dl>
          </div>
        </section>

        <section className="sheet pi-card" aria-labelledby="pi-actors-title">
          <div className="pi-card-head">
            <h2 id="pi-actors-title">{t('pilo.actors.title')}</h2>
          </div>
          <div className="pi-card-body">
            <table className="pi-actors">
              <thead>
                <tr>
                  <th scope="col">{t('pilo.actors.role')}</th>
                  <th scope="col">{t('pilo.actors.active')}</th>
                  <th scope="col">{t('pilo.actors.suspended')}</th>
                </tr>
              </thead>
              <tbody>
                {data.acteurs.map((a) => (
                  <tr key={a.profile}>
                    <th scope="row">{t(`pilo.actors.${a.profile}` as TranslationKey)}</th>
                    <td className="strong">{a.active.toLocaleString(locale)}</td>
                    <td>{a.suspended.toLocaleString(locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div className="pi-pair pi-pair-wide">
        <section className="sheet pi-card" aria-labelledby="pi-monthly-title">
          <div className="pi-card-head">
            <h2 id="pi-monthly-title">{t('pilo.monthly.title')}</h2>
            {chip}
          </div>
          <div className="pi-card-body">
            {data.monthlyDeclarations.length === 0 ? (
              <p className="pi-muted">{t('pilo.monthly.empty')}</p>
            ) : (
              <LineChart
                height={200}
                ariaLabel={t('pilo.monthly.title')}
                points={data.monthlyDeclarations.map((m) => ({ label: monthTick(m.month, locale, multiYear), value: m.declarations }))}
              />
            )}
            {data.topWilayas.length > 0 ? (
              <p className="pi-note">
                {t('pilo.monthly.topWilayas')} : <strong>{data.topWilayas.map((w) => w.name).join(', ')}</strong>
              </p>
            ) : null}
          </div>
        </section>

        <section className="sheet pi-card" aria-labelledby="pi-cost-title">
          <div className="pi-card-head">
            <h2 id="pi-cost-title">{t('pilo.cost.title')}</h2>
          </div>
          <div className="pi-card-body">
            <div className="pi-big">
              {data.coutMoyen.global === null ? '—' : amount(data.coutMoyen.global, locale)}
              {data.coutMoyen.global === null ? null : <small> DA</small>}
            </div>
            <div className="pi-big-label pi-rule">{t('pilo.cost.scope')}</div>
            <div className="pi-cost-cols">
              <div>
                <h3 className="pi-subhead">{t('pilo.cost.byWilaya')}</h3>
                <CostList items={data.coutMoyen.parWilaya} t={t} locale={locale} withName />
              </div>
              <div>
                <h3 className="pi-subhead">{t('pilo.cost.byVehicle')}</h3>
                <CostList items={data.coutMoyen.parCategorieVehicule} t={t} locale={locale} />
              </div>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}

function PilotageContent() {
  const { t, locale } = useI18n();
  const [period, setPeriod] = useState<Period>(() => presetRange('year'));
  const label = periodLabel(period, t, locale);

  const query = useQuery({
    queryKey: ['cockpit', 'overview', period.from ?? null, period.to ?? null],
    queryFn: () => {
      const params = new URLSearchParams();
      if (period.from) params.set('from', period.from);
      if (period.to) params.set('to', period.to);
      const qs = params.toString();
      return apiGet<PilotageOverview>(`/cockpit/overview${qs ? `?${qs}` : ''}`);
    },
    refetchInterval: 30_000,
  });

  return (
    <div className="pi-screen">
      <FolioHeader title={t('pilotage.title')} actions={<PeriodPicker value={period} onChange={setPeriod} t={t} locale={locale} />} />
      {query.isLoading ? (
        <p>{t('common.loading')}</p>
      ) : query.error || !query.data ? (
        <div className="note ko" role="alert">
          <span>{t('common.error')}</span>
          <button type="button" onClick={() => query.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      ) : (
        <Overview data={query.data} label={label} t={t} locale={locale} />
      )}
    </div>
  );
}

/** Retour client 14/12 : « Pilotage » = cockpit de place et pilotage fusionnés, réservé aux rôles de la place. */
export default function PilotagePage() {
  return (
    <PlaceOnlyGuard titleKey="pilotage.title" redirectCompany>
      <PilotageContent />
    </PlaceOnlyGuard>
  );
}
