/**
 * Données héritées (retour 28/11) : d'anciennes lignes portent « — » (ou « - ») en base à la place
 * d'une valeur absente (ex. `plate_a`/`plate_b` de la file d'appariement). L'écran les traite comme
 * absentes : cellule vide dans un tableau, « Non renseigné(e) » dans une fiche.
 */
export function isBlankValue(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value !== 'string') return false;
  return /^[\s—–-]*$/.test(value);
}

/** Valeur texte du serveur, ou `undefined` quand elle est absente ou n'est qu'un tiret hérité. */
export function presentValue<T>(value: T | null | undefined): T | undefined {
  return isBlankValue(value) ? undefined : (value as T);
}

/**
 * Texte libre venant du serveur (motif, note d'historique…) : un tiret cadratin hérité utilisé comme
 * séparateur s'affiche « : » ; un tiret en tête ou en fin de texte disparaît. Le reste est intact.
 */
export function displayServerText(text: string | null | undefined): string {
  if (isBlankValue(text)) return '';
  return (text as string)
    .replace(/^\s*—\s*/, '')
    .replace(/\s*—\s*$/, '')
    .replace(/\s+—\s+/g, ' : ')
    .replace(/—/g, ', ');
}
