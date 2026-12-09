import { describe, expect, it } from 'vitest';
import { companyDisplayLabel, companyNameForDisplay } from './company-label';

/**
 * Retour client 2026-11-05 : certains noms réels du référentiel embarquent
 * déjà le code compagnie en préfixe (ex. "CAAT — Compagnie Algérienne des
 * Assurances"), ce qui doublait le code partout où le libellé était
 * construit par simple concaténation.
 * Retour client 28/11 : séparateur « · » (point médian), plus aucun tiret cadratin.
 */
describe('companyDisplayLabel', () => {
  it('ne double pas le code quand le nom l’embarque déjà, et remplace le tiret cadratin par « · »', () => {
    expect(companyDisplayLabel('CAAT', 'CAAT — Compagnie Algérienne des Assurances')).toBe('CAAT · Compagnie Algérienne des Assurances');
    expect(companyDisplayLabel('CAAT', 'CAAT - Compagnie Algérienne des Assurances')).toBe('CAAT · Compagnie Algérienne des Assurances');
  });

  it('ne double pas le code quand le nom l’embarque déjà, suivi d’un simple espace', () => {
    expect(companyDisplayLabel('CAAT', 'CAAT Assurance')).toBe('CAAT Assurance');
  });

  it('insensible à la casse', () => {
    expect(companyDisplayLabel('caat', 'CAAT — Compagnie Algérienne des Assurances')).toBe('CAAT · Compagnie Algérienne des Assurances');
  });

  it('concatène avec un point médian quand le nom ne contient pas déjà le code', () => {
    expect(companyDisplayLabel('SAA', 'Société Nationale d’Assurance')).toBe('SAA · Société Nationale d’Assurance');
  });

  it('un code strictement inclus dans un autre mot (ex. "SAA" dans "SAAD") n’est jamais traité comme un préfixe', () => {
    expect(companyDisplayLabel('SAA', 'SAAD Technologies')).toBe('SAA · SAAD Technologies');
  });

  it('nom absent : renvoie le seul code', () => {
    expect(companyDisplayLabel('CAAT', undefined)).toBe('CAAT');
    expect(companyDisplayLabel('CAAT', '')).toBe('CAAT');
  });

  it('nom strictement égal au code (insensible à la casse)', () => {
    expect(companyDisplayLabel('CAAT', 'caat')).toBe('caat');
  });

  it('jamais de tiret cadratin dans le libellé produit', () => {
    for (const [code, name] of [
      ['SAA', 'SAA — Société Nationale d’Assurance'],
      ['CNMA', 'Caisse Nationale — Mutualité Agricole'],
    ]) expect(companyDisplayLabel(code, name)).not.toContain('—');
    expect(companyNameForDisplay('CNMA — Mutualité Agricole')).toBe('CNMA · Mutualité Agricole');
  });
});
