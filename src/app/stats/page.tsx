'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { Kpi, KpiRow } from '@/components/ui/Kpi';
import { Tabs } from '@/components/ui/Tabs';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { isAgencyScoped } from '@/lib/auth/roles';
import { currentUtcYear } from '@/lib/iso-date';
import { MonthlyActivity, StatsSummary, WilayaStat } from '@/lib/types';
import { LineChart, LineSeries } from './charts';
import { statsHeat, useThemeTokens } from '@/lib/heat-ramp';

type MeasureKey = 'declarations' | 'montants';

const MEASURES: { key: MeasureKey; label: TranslationKey }[] = [
  { key: 'declarations', label: 'stats.measure.declarations' },
  { key: 'montants', label: 'stats.measure.montants' },
  // Retour client 30/11 : la mesure « Pour 100 000 hab. » est retirée de l'écran (onglet et note d'indisponibilité).
];

const MONTHLY_SERIES: { key: keyof Pick<MonthlyActivity, 'declarations' | 'annexes2' | 'oppositions' | 'indemnises'>; label: TranslationKey; color: string; dashed?: boolean }[] = [
  { key: 'declarations', label: 'stats.monthly.declarations', color: 'var(--ink)' },
  { key: 'annexes2', label: 'stats.monthly.annexes2', color: 'var(--k-pri-2)' },
  { key: 'oppositions', label: 'stats.monthly.oppositions', color: 'var(--ko)', dashed: true },
  { key: 'indemnises', label: 'stats.monthly.indemnises', color: 'var(--k-acc-2)' },
];

const TOP_WILAYAS_COUNT = 5;
/** Fenêtre affichée de l'activité mensuelle (maquette : une année glissante). */
const MONTHS_SHOWN = 12;
/** Paliers de la légende d'échelle de couleur (0, ¼, ½, ¾, max de la mesure active). */
const SCALE_STEPS = [0, 0.25, 0.5, 0.75, 1];

function formatDzd(amount: number, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: 'DZD', maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${amount.toLocaleString()} DA`;
  }
}

/** Montant compact de la tuile KPI (« 8,22 M DA »), le montant exact reste en infobulle. */
function formatCompactDa(amount: number, locale: string): string {
  try {
    return `${new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 2 }).format(amount)} DA`;
  } catch {
    return `${amount.toLocaleString()} DA`;
  }
}

/** « 2026-03 » → « mars » (UTC : le mois vient de l'API, aucune dépendance au fuseau du poste). */
function monthLabel(month: string, locale: string): string {
  const [y, m] = month.split('-').map(Number);
  try {
    return new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
  } catch {
    return month.slice(5);
  }
}

/**
 * Série mensuelle continue entre le premier et le dernier mois renvoyés :
 * le back n'émet un mois que s'il compte au moins un événement, un mois
 * absent vaut donc 0 sur toutes les séries (agrégat sur l'ensemble des
 * dossiers et recours — voir `StatsService.computeMonthly`). Rien n'est
 * extrapolé au-delà du dernier mois reçu.
 */
function continuousMonths(monthly: MonthlyActivity[]): MonthlyActivity[] {
  const valid = monthly.filter((m) => /^\d{4}-\d{2}$/.test(m.month)).sort((a, b) => a.month.localeCompare(b.month));
  if (valid.length === 0) return [];
  const byMonth = new Map(valid.map((m) => [m.month, m]));
  const [y0, m0] = valid[0].month.split('-').map(Number);
  const [y1, m1] = valid[valid.length - 1].month.split('-').map(Number);
  const out: MonthlyActivity[] = [];
  for (let y = y0, m = m0; y < y1 || (y === y1 && m <= m1); m === 12 ? ((y += 1), (m = 1)) : (m += 1)) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    out.push(byMonth.get(key) ?? { month: key, declarations: 0, econstat: 0, autresCanaux: 0, annexes2: 0, oppositions: 0, indemnises: 0 });
  }
  return out.slice(-MONTHS_SHOWN);
}

function measureValue(w: WilayaStat, measure: MeasureKey): number {
  return w[measure];
}

export default function StatsPage() {
  const { t, locale } = useI18n();
  // Carte des wilayas : texte choisi selon la luminance du fond (clair et sombre).
  const themeTokens = useThemeTokens();
  const [measure, setMeasure] = useState<MeasureKey>('declarations');
  /** Année étudiée — '' = toutes les années. */
  const [year, setYear] = useState('');
  /**
   * Retour client 29/11 (moindre privilège) : un compte « Agence » ne voit pas la carte des wilayas de toute la
   * place ni les zones à forte sinistralité ; ni la carte ni ses requêtes. Les autres profils les gardent.
   */
  const { me } = useAuth();
  const agencyScoped = isAgencyScoped(me);
  const showMap = !!me && !agencyScoped;

  const summaryQuery = useQuery({
    queryKey: ['stats', 'summary'],
    queryFn: () => apiGet<StatsSummary>('/stats/summary'),
  });

  const wilayasQuery = useQuery({
    queryKey: ['stats', 'wilayas', year],
    queryFn: () => apiGet<WilayaStat[]>('/stats/wilayas', { year: year || undefined }),
    enabled: showMap,
  });

  const monthlyQuery = useQuery({
    queryKey: ['stats', 'monthly'],
    queryFn: () => apiGet<MonthlyActivity[]>('/stats/monthly'),
  });

  const wilayas = useMemo(() => wilayasQuery.data ?? [], [wilayasQuery.data]);
  const monthly = useMemo(() => monthlyQuery.data ?? [], [monthlyQuery.data]);
  const summary = summaryQuery.data;

  const activeMeasure = measure;

  // Année courante lue après le montage seulement : la page est pré-rendue au
  // build, une année calculée au rendu pourrait différer à l'hydratation.
  const [thisYear, setThisYear] = useState<number | null>(null);
  useEffect(() => setThisYear(currentUtcYear()), []);

  const yearOptions = useMemo(() => {
    const years = new Set<number>(monthly.map((m) => Number(m.month.slice(0, 4))).filter((y) => Number.isInteger(y) && y > 0));
    if (thisYear !== null) years.add(thisYear);
    return [...years].sort((a, b) => b - a);
  }, [monthly, thisYear]);

  // Intensité de tuile (0..1) : simple normalisation d'affichage par rapport
  // au maximum de la mesure sélectionnée — aucune règle métier, juste une
  // échelle de couleur. Position = `col`/`row` du référentiel.
  const scaleMax = useMemo(() => Math.max(0, ...wilayas.map((w) => measureValue(w, activeMeasure))), [wilayas, activeMeasure]);

  const topWilayas = useMemo(
    () =>
      wilayas
        .map((w) => ({ w, value: measureValue(w, activeMeasure) }))
        .filter((x) => x.value > 0)
        .sort((a, b) => b.value - a.value)
        .slice(0, TOP_WILAYAS_COUNT),
    [wilayas, activeMeasure],
  );

  const months = useMemo(() => continuousMonths(monthly), [monthly]);
  const monthLabels = months.map((m) => monthLabel(m.month, locale));
  const lineSeries: LineSeries[] = MONTHLY_SERIES.map((s) => ({ key: s.key, label: t(s.label), color: s.color, dashed: s.dashed, values: months.map((m) => m[s.key]) }));

  // Client 06/12 : la carte « Adoption e-constat » est retirée de l'écran (les champs `econstat`/`autresCanaux`
  // de `/stats/monthly` restent servis : l'écran Pilotage les utilise).

  return (
    <>
      <FolioHeader title={t('stats.title')} />

      {summaryQuery.isLoading ? (
        <p>{t('common.loading')}</p>
      ) : summaryQuery.error || !summary ? (
        <div className="note ko" role="alert">
          <span>{t('common.error')}</span>
          <button type="button" onClick={() => summaryQuery.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      ) : (
        <div className="st-kpis">
          <KpiRow>
            <Kpi
              value={summary.declarations.toLocaleString(locale)}
              label={t('stats.kpi.declarations')}
              // Q4, avis expert 30/11 : déclarations entre deux agences d'une même compagnie, comptées dans la sinistralité.
              // Retour client 01/12 : décompte informatif (dossiers IDA ordinaires), libellé sans « hors recours ».
              extra={summary.sameCompanyDeclarations ? t('stats.kpi.declarations.sameCompany').replace('{n}', summary.sameCompanyDeclarations.toLocaleString(locale)) : undefined}
            />
            {/* Retour client 01/12 : une valeur indisponible s'affiche en texte court atténué, jamais rognée ; unité à côté de la valeur. */}
            <Kpi
              value={summary.avgSettlementDays === null ? t('common.notAvailable') : summary.avgSettlementDays.toLocaleString(locale)}
              unit={summary.avgSettlementDays === null ? undefined : 'j'}
              unavailable={summary.avgSettlementDays === null}
              label={t('stats.kpi.avgSettlementDays')}
              title={t('stats.kpi.avgSettlementDays.definition')}
            />
            <Kpi value={formatCompactDa(summary.settledAmount, locale)} label={t('stats.kpi.settledAmount')} title={formatDzd(summary.settledAmount, locale)} />
            <Kpi value={summary.oppositionRatePct.toLocaleString(locale)} unit="%" label={t('stats.kpi.oppositionRate')} />
          </KpiRow>
        </div>
      )}

      <div className={showMap ? 'grid st-top' : 'grid st-top st-top-solo'}>
        {showMap ? (
          <section className="sheet st-map-card" aria-labelledby="st-map-title">
            <div className="sheet-head">
              <span id="st-map-title">
                {t('stats.map.title')}
                {wilayas.length > 0 ? ` (${t('stats.map.tiles')} ${wilayas.length} ${t('stats.map.wilayas')})` : null}
              </span>
            </div>
            <div className="sheet-body">
              <div className="st-tabs">
                <select className="st-year" aria-label={t('stats.year.label')} title={t('stats.year.label')} value={year} onChange={(e) => setYear(e.target.value)}>
                    <option value="">{t('stats.year.all')}</option>
                    {yearOptions.map((y) => (
                      <option key={y} value={String(y)}>
                        {y}
                      </option>
                    ))}
                </select>
                <Tabs
                  items={MEASURES.map((m) => ({ key: m.key, label: t(m.label) }))}
                  activeKey={activeMeasure}
                  onChange={(k) => setMeasure(k as MeasureKey)}
                />
              </div>

              {wilayasQuery.isLoading ? (
                <p>{t('common.loading')}</p>
              ) : wilayasQuery.error || wilayas.length === 0 ? (
                <div className="note warn" role="status">
                  <span>{t('stats.empty')}</span>
                </div>
              ) : (
                <>
                  <div className="st-tiles">
                    {wilayas.map((w) => {
                      const value = measureValue(w, activeMeasure);
                      const pos = { gridColumn: w.col + 1, gridRow: w.row + 1 };
                      const intensity = scaleMax > 0 ? value / scaleMax : 0;
                      return (
                        <div
                          key={w.code}
                          className="st-tile"
                          title={`${w.code} · ${w.name} : ${value}`}
                          style={{ ...pos, ...statsHeat(intensity, themeTokens) }}
                        >
                          <span className="st-tile-code">{w.code}</span>
                          <span className="st-tile-name">{w.name}</span>
                        </div>
                      );
                    })}
                  </div>
                  <p className="st-caption">{t('stats.map.caption')}</p>
                </>
              )}

              <div className="st-map-foot">
                {wilayas.length > 0 ? (
                  <div className="st-scale" aria-label={t('stats.map.scale')}>
                    {SCALE_STEPS.map((s) => (
                      <span key={s}>
                        <i aria-hidden="true" style={{ background: statsHeat(s, themeTokens).background }} />
                        {(Math.round(scaleMax * s * 100) / 100).toLocaleString(locale)}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span />
                )}
                <section className="st-top-zones" aria-labelledby="st-top-title">
                  <h3 id="st-top-title">{t('stats.topWilayas.title')}</h3>
                  {topWilayas.length === 0 ? (
                    <p className="st-empty">{t('stats.empty')}</p>
                  ) : (
                    <ol>
                      {topWilayas.map(({ w, value }) => (
                        <li key={w.code}>
                          {w.name} <span className="st-top-val">{value.toLocaleString(locale)}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              </div>
            </div>
          </section>
        ) : null}

        {/*
         * Colonne droite : activité mensuelle puis heures de sinistralité, empilées
         * (retours 26/11 : les widgets e-constat, barème Art. 14, catégories,
         * délais avant/après IDA et activité par compagnie sont retirés).
         */}
        <div className="st-side">
          <div className="sheet st-activity">
            <div className="sheet-head">
              <span>{t('stats.monthly.title')}</span>
            </div>
            <div className="sheet-body">
              {monthlyQuery.isLoading ? (
                <p>{t('common.loading')}</p>
              ) : monthlyQuery.error || months.length === 0 ? (
                <p className="st-empty">{t('stats.empty')}</p>
              ) : (
                <>
                  <LineChart labels={monthLabels} series={lineSeries} ariaLabel={t('stats.monthly.title')} />
                  <p className="st-foot">* {t('stats.monthly.partial')}</p>
                </>
              )}
            </div>
          </div>

          <section className="sheet st-card" aria-labelledby="st-hours-title">
            <div className="sheet-head">
              <span id="st-hours-title">{t('stats.hours.title')}</span>
            </div>
            <div className="sheet-body">
              <AccidentHours data={summary?.accidentHours} />
            </div>
          </section>
        </div>
      </div>
    </>
  );
}

/** Retours 22/11 — « Heures de sinistralité » : 24 barres (dossiers par heure de l'accident). */
function AccidentHours({ data }: { data?: { hours: number[]; unknown: number } }) {
  const { t } = useI18n();
  const known = data ? data.hours.reduce((s, n) => s + n, 0) : 0;
  if (!data || known === 0) return <p className="st-empty st-empty-box">{t('stats.hours.empty')}</p>;
  const max = Math.max(...data.hours, 1);
  return (
    <>
      <ol className="st-hours" aria-label={t('stats.hours.title')}>
        {data.hours.map((n, h) => {
          const label = t('stats.hours.bar').replace('{h}', String(h)).replace('{n}', String(n));
          return (
            <li key={h} title={label} aria-label={label}>
              <span className="st-hour-bar" style={{ height: `${(n / max) * 100}%` }} />
              <span className="st-hour-lab" aria-hidden="true">
                {h % 6 === 0 ? h : ''}
              </span>
            </li>
          );
        })}
      </ol>
      {data.unknown > 0 ? <p className="st-empty">{t('stats.hours.unknown').replace('{n}', String(data.unknown))}</p> : null}
    </>
  );
}
