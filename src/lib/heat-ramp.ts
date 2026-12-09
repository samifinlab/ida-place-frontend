'use client';

import { useSyncExternalStore } from 'react';

/**
 * Cartes thermiques (matrice trimestrielle, carte des wilayas) : le fond d'une case est interpolé
 * entre des jetons de la charte et la couleur du texte est choisie d'après la LUMINANCE RÉELLE de ce
 * fond (WCAG 2.x), en thème clair comme en thème sombre — retour 28/11 : un seuil fixe sur
 * l'intensité donnait du blanc sur orange clair en thème sombre.
 *
 * Les jetons sont relus sur `:root` (`getComputedStyle`) à chaque changement de thème : `tokens.css`
 * reste la source unique ; les valeurs de repli ci-dessous (thème clair) ne servent que là où aucune
 * feuille de style n'est chargée (rendu serveur, tests).
 */

export type ThemeTokens = Record<'mint' | 'acc2' | 'acc' | 'pri' | 'head' | 'ink' | 'paper', string>;

const TOKEN_VARS: Record<keyof ThemeTokens, string> = {
  mint: '--k-mint',
  acc2: '--k-acc-2',
  acc: '--k-acc',
  pri: '--k-pri',
  head: '--k-head',
  ink: '--ink',
  paper: '--paper',
};

export const LIGHT_TOKENS: ThemeTokens = {
  mint: '#fff3e8',
  acc2: '#fac69b',
  acc: '#f59a52',
  pri: '#de6a0c',
  head: '#000e08',
  ink: '#000e08',
  paper: '#ffffff',
};

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
}

/** Mélange sRGB de deux couleurs hexadécimales (`t` = part de `b`, 0..1). */
export function mixHex(a: string, b: string, t: number): string {
  const ca = parseHex(a) ?? [0, 0, 0];
  const cb = parseHex(b) ?? [0, 0, 0];
  const k = Math.max(0, Math.min(1, t));
  return toHex([0, 1, 2].map((i) => ca[i] + (cb[i] - ca[i]) * k) as Rgb);
}

export function relativeLuminance(hex: string): number {
  const c = parseHex(hex) ?? [0, 0, 0];
  const [r, g, b] = c.map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Texte le plus lisible sur `bg` : noir ou blanc, selon le meilleur contraste. Noir pur plutôt que
 * l'encre de charte : au pire (fond de luminance intermédiaire) le meilleur des deux reste ≥ 4,58:1.
 */
export function readableTextOn(bg: string): string {
  const dark = '#000000';
  const light = '#ffffff';
  return contrastRatio(bg, dark) >= contrastRatio(bg, light) ? dark : light;
}

function rampAt(stops: Array<[number, string]>, t: number): string {
  const x = Math.max(0, Math.min(1, t));
  for (let i = 1; i < stops.length; i++) {
    const [p0, c0] = stops[i - 1];
    const [p1, c1] = stops[i];
    if (x <= p1) return mixHex(c0, c1, p1 === p0 ? 1 : (x - p0) / (p1 - p0));
  }
  return stops[stops.length - 1][1];
}

export interface HeatCell {
  background: string;
  color: string;
}

/** Matrice des positions brutes (écran 6) : menthe → orange clair → orange → orange profond. */
export function quarterHeat(intensity: number, tk: ThemeTokens): HeatCell {
  if (intensity <= 0) return { background: tk.mint, color: readableTextOn(tk.mint) };
  const background = rampAt(
    [
      [0, tk.mint],
      [0.4, tk.acc2],
      [0.55, tk.acc],
      [0.8, tk.pri],
      [1, mixHex(tk.head, tk.pri, 0.45)],
    ],
    intensity,
  );
  return { background, color: readableTextOn(background) };
}

/** Carte des wilayas (statistiques) : menthe → orange → orange profond. */
export function statsHeat(intensity: number, tk: ThemeTokens): HeatCell {
  if (intensity <= 0) return { background: tk.mint, color: readableTextOn(tk.mint) };
  const background = rampAt(
    [
      [0, tk.mint],
      [1 / 3, tk.acc],
      [2 / 3, tk.pri],
      [1, mixHex(tk.pri, tk.head, 0.55)],
    ],
    intensity,
  );
  return { background, color: readableTextOn(background) };
}

function readTokens(): ThemeTokens {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') return LIGHT_TOKENS;
  const cs = getComputedStyle(document.documentElement);
  const out = { ...LIGHT_TOKENS };
  (Object.keys(TOKEN_VARS) as Array<keyof ThemeTokens>).forEach((k) => {
    const v = cs.getPropertyValue(TOKEN_VARS[k]).trim();
    if (parseHex(v)) out[k] = v;
  });
  return out;
}

let cachedKey = '';
let cached: ThemeTokens = LIGHT_TOKENS;

function snapshot(): ThemeTokens {
  const next = readTokens();
  const key = Object.values(next).join('|');
  if (key !== cachedKey) {
    cachedKey = key;
    cached = next;
  }
  return cached;
}

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const observer = typeof MutationObserver === 'function' ? new MutationObserver(onChange) : null;
  observer?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
  const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  mq?.addEventListener?.('change', onChange);
  return () => {
    observer?.disconnect();
    mq?.removeEventListener?.('change', onChange);
  };
}

/** Jetons de couleur du thème courant (clair au rendu serveur), mis à jour au changement de thème. */
export function useThemeTokens(): ThemeTokens {
  return useSyncExternalStore(subscribe, snapshot, () => LIGHT_TOKENS);
}
