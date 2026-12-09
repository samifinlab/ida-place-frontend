'use client';

import { CSSProperties, useEffect, useRef, useState } from 'react';
import { useI18n } from '@/i18n/provider';
import { MeteringHistoryPoint } from '@/lib/types';

/** Pas « rond » de l'axe vertical (1, 2, 2,5, 5 × 10^n) pour 4 intervalles. */
export function niceStep(max: number, intervals = 4): number {
  if (!(max > 0)) return 1;
  const raw = max / intervals;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const ratio = raw / mag;
  const nice = ratio <= 1 ? 1 : ratio <= 2 ? 2 : ratio <= 2.5 ? 2.5 : ratio <= 5 ? 5 : 10;
  return nice * mag;
}

const W = 540;
const H = 196;
const PAD_R = 8;
const PAD_T = 8;
const PAD_B = 26;
/**
 * Retours 23/11 (chiffres et libellé du quota illisibles) : le SVG s'étire avec sa carte, ses textes
 * aussi — d'où des chiffres minuscules sur un écran étroit. Les textes gardent une taille réelle fixe
 * (`TEXT_PX`), convertie en unités du `viewBox` selon la largeur affichée ; la marge gauche suit le
 * plus long libellé de l'axe (« 150 000 » était tronqué en « 50 000 »).
 */
const TEXT_PX = 11;
/** Largeur d'un chiffre de la police mono, en fraction de la taille du texte. */
const MONO_CHAR_RATIO = 0.62;

/**
 * Unité de MESURE d'une métrique, déduite de son unité de FACTURATION (grille tarifaire) :
 * « 1 000 appels » → « appels », « 100 e-mails » → « e-mails », « Go-mois » → « Go ».
 * Retours 23/11 : la légende affichait « unité : 1 000 appels » sous un axe gradué en appels.
 */
export function measureUnit(billingUnit: string): string {
  return billingUnit.replace(/^\d[\d\s  ]*\s+/, '').replace(/-mois$/, '');
}

/** Unités physiques affichées à côté des valeurs (tuiles) — les compteurs (appels, dossiers…) gardent leur libellé seul. */
export function physicalUnit(billingUnit: string): string | undefined {
  const u = measureUnit(billingUnit);
  return /^(Go|Go·h|h vCPU)$/.test(u) ? u : undefined;
}

/**
 * Graphe « Consommation mensuelle » (écran 10, maquette r19) — 10 mois
 * d'une métrique (`GET /metering/{company}/{period}/history/{metric}`),
 * axe gradué, ligne de quota inclus en pointillés et dernier mois (en
 * cours, partiel) en barre claire. Pure mise en forme : les valeurs
 * viennent telles quelles de l'API. SVG natif (A.1 : pas de librairie
 * graphique lourde) — composant propre à l'écran, `ConsumptionHistoryChart`
 * (partagé) reste inchangé.
 */
export function MeteringChart({ points, quota, unit }: { points: MeteringHistoryPoint[]; quota: number; unit: string }) {
  const { t, locale } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [shownWidth, setShownWidth] = useState(W);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setShownWidth(entry.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Taille du texte en unités du viewBox : TEXT_PX à l'écran, bornée pour rester dans le graphe.
  const fs = Math.min(18, Math.max(9, (TEXT_PX * W) / shownWidth));
  const top = Math.max(1, quota, ...points.map((p) => Math.abs(p.value)));
  const step = niceStep(top);
  const axisMax = Math.ceil(top / step) * step;
  const ticks = Array.from({ length: Math.round(axisMax / step) + 1 }, (_, i) => i * step);
  const PAD_L = Math.max(36, Math.max(...ticks.map((v) => v.toLocaleString(locale).length)) * fs * MONO_CHAR_RATIO + 12);
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  const y = (v: number) => PAD_T + plotH - (v / axisMax) * plotH;
  const slot = plotW / Math.max(1, points.length);
  const barW = slot * 0.62;
  const lastYear = points.length > 0 ? points[points.length - 1].period.slice(0, 4) : '';

  return (
    <div className="mtr-chart" ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('metering.history.title')} style={{ '--mtr-fs': `${fs}px` } as CSSProperties}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD_L} x2={W - PAD_R} y1={y(v)} y2={y(v)} className={v === 0 ? 'mtr-axis' : 'mtr-gridline'} />
            <text x={PAD_L - 8} y={y(v) + fs / 3} textAnchor="end" className="mtr-tick">
              {v.toLocaleString(locale)}
            </text>
          </g>
        ))}
        {points.map((p, i) => {
          const h = (Math.abs(p.value) / axisMax) * plotH;
          const x = PAD_L + i * slot + (slot - barW) / 2;
          const partial = i === points.length - 1;
          return (
            <g key={p.period}>
              <rect x={x} y={PAD_T + plotH - h} width={barW} height={Math.max(1, h)} className={partial ? 'mtr-bar partial' : 'mtr-bar'}>
                <title>{`${p.period} : ${p.value.toLocaleString(locale)} ${unit}`}</title>
              </rect>
              <text x={x + barW / 2} y={H - 6} textAnchor="middle" className="mtr-tick">
                {p.period.slice(5)}
              </text>
            </g>
          );
        })}
        {quota > 0 ? (
          <>
            <line x1={PAD_L} x2={W - PAD_R} y1={y(quota)} y2={y(quota)} className="mtr-quota" />
            <text x={W - PAD_R} y={y(quota) - 4 < fs + 2 ? y(quota) + fs + 3 : y(quota) - 5} textAnchor="end" className="mtr-quota-label">
              {`${t('metering.history.quota')} ${quota.toLocaleString(locale)}`}
            </text>
          </>
        ) : null}
      </svg>
      <p className="mtr-caption">
        {lastYear} · {t('metering.history.caption')} · {t('metering.history.unitLabel')}&nbsp;: {measureUnit(unit)}
      </p>
    </div>
  );
}
