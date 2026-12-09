import { describe, expect, it } from 'vitest';
import { contrastRatio, LIGHT_TOKENS, quarterHeat, readableTextOn, statsHeat, ThemeTokens } from './heat-ramp';

/** Jetons du thème sombre (tokens.css) : orange clair sur fonds sombres. */
const DARK_TOKENS: ThemeTokens = {
  mint: '#3a2414',
  acc2: '#f9b27a',
  acc: '#f59a52',
  pri: '#f28c3e',
  head: '#000e08',
  ink: '#e6eaf2',
  paper: '#0f1524',
};

const STEPS = Array.from({ length: 21 }, (_, i) => i / 20);

describe('cartes thermiques : texte choisi selon la luminance du fond (retour 28/11)', () => {
  it('readableTextOn : encre sombre sur fond clair, blanc sur fond foncé', () => {
    expect(readableTextOn('#fff3e8')).toBe('#000000');
    expect(readableTextOn('#f28c3e')).toBe('#000000');
    expect(readableTextOn('#3a2414')).toBe('#ffffff');
  });

  for (const [theme, tk] of [
    ['clair', LIGHT_TOKENS],
    ['sombre', DARK_TOKENS],
  ] as const) {
    it(`thème ${theme} : chaque case de la matrice et de la carte reste lisible (≥ 4,5:1)`, () => {
      for (const s of STEPS) {
        for (const cell of [quarterHeat(s, tk), statsHeat(s, tk)]) {
          expect(contrastRatio(cell.background, cell.color)).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }

  it('thème sombre : jamais de texte blanc sur l’orange clair', () => {
    const cell = quarterHeat(0.8, DARK_TOKENS);
    expect(cell.background.toLowerCase()).toBe('#f28c3e');
    expect(cell.color).toBe('#000000');
  });
});
