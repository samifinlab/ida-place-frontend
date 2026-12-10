import { describe, expect, it } from 'vitest';
import { DIAL_CODE, isLocalPhone, toLocalPhone, withDialCode } from './phone';

describe('téléphone : indicatif +213 affiché à part, numéro local saisi', () => {
  it('toLocalPhone retire l’indicatif (+213, 00213) et le 0 initial d’un numéro enregistré', () => {
    expect(toLocalPhone('+213 5 42 75 61 04')).toBe('5 42 75 61 04');
    expect(toLocalPhone('00213 21 00 00 00')).toBe('21 00 00 00');
    expect(toLocalPhone('0550 19 97 10')).toBe('550 19 97 10');
    expect(toLocalPhone(undefined)).toBe('');
    expect(toLocalPhone('')).toBe('');
  });

  it('withDialCode remet l’indicatif à l’envoi ; champ vide : aucune valeur envoyée', () => {
    expect(DIAL_CODE).toBe('+213');
    expect(withDialCode(' 550 19 97 10 ')).toBe('+213 550 19 97 10');
    expect(withDialCode('   ')).toBeUndefined();
  });

  it('isLocalPhone : facultatif, chiffres et espaces, 8 ou 9 chiffres', () => {
    expect(isLocalPhone('')).toBe(true);
    expect(isLocalPhone(undefined)).toBe(true);
    expect(isLocalPhone('21 00 00 00')).toBe(true);
    expect(isLocalPhone('550 19 97 10')).toBe(true);
    expect(isLocalPhone('12')).toBe(false);
    expect(isLocalPhone('5501997101')).toBe(false);
    expect(isLocalPhone('550-19-97-10')).toBe(false);
    expect(isLocalPhone('+213 550 19 97 10')).toBe(false);
  });
});
