/**
 * Retour client 28/11 : aucune référence d'article ni « Annexe n » à l'écran. Certaines références de
 * source stockées en base en contiennent (ex. motifs d'opposition : « Convention IDA, Annexe 3 (Art. 11) »,
 * « Guide pédagogique UAR, diapo 10 (Art. 10) ») : l'affichage en tableau les retire, la donnée stockée
 * reste intacte (le formulaire d'édition montre toujours la valeur brute).
 */
export function displaySourceRef(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .replace(/\s*\((?:\bArt(?:icle)?s?\.?)\s*[^)]*\)/gi, '')
    .replace(/,?\s*\bAnnexes?\s*\d+(?:\s*(?:[/,]|et)\s*\d+)*/gi, '')
    .replace(/,?\s*\bArt(?:icle)?s?\.?\s*\d+(?:\s*[/,-]\s*\d+)*/gi, '')
    .replace(/\s*—\s*/g, ' ')
    .replace(/[\s,;:·]+$/, '')
    .trim();
}
