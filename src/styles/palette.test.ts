import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '@/lib/heat-ramp';

/**
 * Palette orange (retour client 28/11) : contrôles de lisibilité et de distinction des teintes, lus
 * directement dans les feuilles de style (source unique de vérité).
 */
const css = (rel: string) => readFileSync(join(process.cwd(), 'src', 'styles', rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = css('tokens.css');
const globals = css('globals.css');

function block(source: string, selector: string): string {
  const i = source.indexOf(`${selector} {`);
  if (i < 0) throw new Error(`règle absente : ${selector}`);
  return source.slice(i, source.indexOf('}', i));
}

function tokenValues(scope: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of scope.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]] = m[2];
  return out;
}

const light = tokenValues(block(tokens, ':root'));
const dark = { ...light, ...tokenValues(block(tokens, ":root[data-theme='dark']")) };

function hue(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

const hueGap = (a: string, b: string) => {
  const d = Math.abs(hue(a) - hue(b));
  return Math.min(d, 360 - d);
};

describe('palette : lisibilité AA et teintes distinctes (clair et sombre)', () => {
  for (const [theme, tk] of [
    ['clair', light],
    ['sombre', dark],
  ] as const) {
    it(`${theme} : texte sur fond plein orange / ambre lisible`, () => {
      // Retour client 30/11 : orange exact du logo #DE6A0C imposé ; texte blanc dessus en clair = 3,4:1
      // (seuil AA des libellés en gras / composants d'interface, 3:1), encre sombre en thème sombre (≥ 4,5:1).
      expect(tk['--k-pri'].toLowerCase()).toBe('#de6a0c');
      expect(contrastRatio(tk['--k-on-pri'], tk['--k-pri'])).toBeGreaterThanOrEqual(theme === 'clair' ? 3 : 4.5);
      expect(contrastRatio(tk['--on-warn'], tk['--warn'])).toBeGreaterThanOrEqual(4.5);
    });

    it(`${theme} : « En attente » (ambre) et « Contestation » (violet) lisibles et nettement distincts de l'orange`, () => {
      expect(contrastRatio(tk['--warn'], tk['--warn-soft'])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(tk['--contest'], tk['--contest-soft'])).toBeGreaterThanOrEqual(4.5);
      expect(hueGap(tk['--warn'], tk['--contest'])).toBeGreaterThan(60);
      expect(hueGap(tk['--contest'], tk['--k-pri'])).toBeGreaterThan(60);
      expect(hueGap(tk['--warn'], tk['--k-pri'])).toBeGreaterThan(20);
    });
  }

  it('états sur fond orange : texte en --k-on-pri ; pastille ambre en --on-warn ; contestation en violet', () => {
    expect(block(globals, ".tab[aria-selected='true'] .tab-count")).toContain('color: var(--k-on-pri)');
    expect(block(globals, '.cal-cell.today .cal-num')).toContain('color: var(--k-on-pri)');
    expect(block(globals, '.cycle-step.done .cycle-step-badge')).toContain('color: var(--k-on-pri)');
    expect(block(css('screens/monthly.css'), '.mo-step.done .mo-step-badge')).toContain('color: var(--k-on-pri)');
    expect(block(globals, '.side-badge.matching')).toContain('color: var(--on-warn)');
    expect(block(globals, '.tag.amber')).toContain('color: var(--contest)');
  });

  it('interrupteur « Actif » coché : vert sémantique, pas l’orange principal', () => {
    expect(block(css('screens/params.css'), '.pa-ud-switch input:checked + .pa-ud-switch-track')).toContain('background: var(--ok)');
  });
});
