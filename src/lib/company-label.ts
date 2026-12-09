/**
 * Libellé « code · nom » d'une compagnie (listes déroulantes, en-têtes, combobox…).
 *
 * - Retour client 2026-11-05 : certains noms réels du référentiel embarquent déjà le code en préfixe
 *   (ex. « CAAT — Compagnie Algérienne des Assurances »), ce qui doublait le code partout où ce
 *   libellé était construit par simple concaténation. Ce préfixe déjà présent est détecté
 *   (insensible à la casse, sur une frontière de mot : « SAA » dans « SAAD Technologies » n'est
 *   jamais un préfixe) et le code n'apparaît qu'une seule fois.
 * - Retour client 28/11 (« wording ») : plus aucun tiret cadratin à l'écran. Le séparateur code/nom
 *   est le point médian (« SAA · Société Nationale d'Assurance »), y compris quand le nom stocké
 *   au référentiel porte lui-même « CODE — nom » (normalisé à l'affichage).
 */
const DASH_SEPARATOR = /\s+[—–]\s+/g;

/** Nom de compagnie tel qu'affiché : tirets cadratins/demi-cadratins séparateurs remplacés par « · ». */
export function companyNameForDisplay(name: string): string {
  return name.trim().replace(DASH_SEPARATOR, ' · ');
}

export function companyDisplayLabel(code: string, name?: string): string {
  const trimmedName = name?.trim();
  if (!trimmedName) return code;
  const upperName = trimmedName.toUpperCase();
  const upperCode = code.trim().toUpperCase();
  if (upperName === upperCode) return trimmedName;
  const escaped = upperCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Nom stocké « CODE — reste » ou « CODE - reste » : normalisé en « CODE · reste ».
  const dashed = new RegExp(`^(${escaped})\\s*[—–-]\\s*(.+)$`, 'i').exec(trimmedName);
  if (dashed) return `${dashed[1]} · ${companyNameForDisplay(dashed[2])}`;
  // Nom qui commence déjà par le code suivi d'un espace (« CAAT Assurance ») : gardé tel quel.
  if (new RegExp(`^${escaped}\\s`, 'i').test(upperName)) return companyNameForDisplay(trimmedName);
  return `${code} · ${companyNameForDisplay(trimmedName)}`;
}
