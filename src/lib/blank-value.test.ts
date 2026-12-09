import { describe, expect, it } from 'vitest';
import { displayServerText, isBlankValue, presentValue } from './blank-value';

describe('valeurs héritées « — » (retour 28/11)', () => {
  it('isBlankValue : absent, vide, ou tiret seul', () => {
    for (const v of [undefined, null, '', '  ', '—', ' — ', '-', '–']) expect(isBlankValue(v)).toBe(true);
    for (const v of ['16-984-761', 'A', 0, '— x']) expect(isBlankValue(v)).toBe(false);
    expect(presentValue('—')).toBeUndefined();
    expect(presentValue('16-984-761')).toBe('16-984-761');
  });

  it('displayServerText : « — » séparateur → « : », tirets en bord supprimés', () => {
    expect(displayServerText('Décision favorable — pièces probantes')).toBe('Décision favorable : pièces probantes');
    expect(displayServerText('— note —')).toBe('note');
    expect(displayServerText('—')).toBe('');
    expect(displayServerText('Montant 12-3')).toBe('Montant 12-3');
  });
});
