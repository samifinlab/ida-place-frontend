/**
 * Téléphones algériens saisis dans les formulaires : l'indicatif « +213 » est affiché devant le champ, l'utilisateur
 * ne saisit que le numéro national sans le 0 initial (8 chiffres pour un fixe, 9 pour un mobile, espaces libres).
 * Enregistré sous la forme « +213 5 50 12 34 56 ».
 */
export const DIAL_CODE = '+213';

/** Valeur enregistrée → partie saisie (« +213 5 50… », « 0550… » → « 5 50… »). */
export function toLocalPhone(stored: string | undefined): string {
  if (!stored) return '';
  return stored
    .trim()
    .replace(/^\+213\s*/, '')
    .replace(/^00213\s*/, '')
    .replace(/^0/, '');
}

/** Partie saisie → valeur enregistrée (vide : `undefined`). */
export function withDialCode(local: string): string | undefined {
  const v = local.trim();
  return v ? `${DIAL_CODE} ${v}` : undefined;
}

/** Numéro national valide : 8 ou 9 chiffres, espaces autorisés. */
export function isLocalPhone(local: string | undefined): boolean {
  if (!local?.trim()) return true;
  return /^[0-9 ]+$/.test(local) && /^\d{8,9}$/.test(local.replace(/\s/g, ''));
}
