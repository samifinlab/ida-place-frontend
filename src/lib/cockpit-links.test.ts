import { describe, expect, it } from 'vitest';
import { alertHref } from './cockpit-links';

describe('alertHref — une alerte du cockpit ouvre sa fiche (feedback 7)', () => {
  it('recours → fiche du recours', () => {
    expect(alertHref('recours-1b2c')).toBe('/exchanges/1b2c');
  });
  it('affaire de la commission → fiche de l’affaire', () => {
    expect(alertHref('commission-9f8e')).toBe('/commission/9f8e');
  });
  it('identifiant inconnu → registre des recours', () => {
    expect(alertHref('autre-1')).toBe('/exchanges');
  });
});
