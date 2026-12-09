import { describe, expect, it } from 'vitest';
import { displaySourceRef } from './source-ref';

describe('displaySourceRef (retour client 28/11 : ni article ni annexe à l’écran)', () => {
  it('retire « Annexe n » et l’article entre parenthèses', () => {
    expect(displaySourceRef('Convention IDA, Annexe 3 (Art. 11)')).toBe('Convention IDA');
    expect(displaySourceRef('Guide pédagogique UAR, diapo 10 (Art. 10)')).toBe('Guide pédagogique UAR, diapo 10');
  });

  it('retire un article en fin de texte et laisse une source neutre intacte', () => {
    expect(displaySourceRef('Barème UAR 2024, Art. 14')).toBe('Barème UAR 2024');
    expect(displaySourceRef('Décret exécutif n° 24-123')).toBe('Décret exécutif n° 24-123');
    expect(displaySourceRef(undefined)).toBe('');
    // « art » au milieu d'un mot n'est pas un article () : « Départ 3 » reste intact.
    expect(displaySourceRef('Circulaire UAR, Départ 3')).toBe('Circulaire UAR, Départ 3');
  });
});
