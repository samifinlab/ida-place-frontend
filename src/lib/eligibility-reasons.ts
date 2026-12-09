/**
 * Retours 23/11 (« Éligibilité IDA », maquette) : les motifs Hors IDA arrivent de l'API en texte
 * libre, au format stable `<motif>[ : <détail>] — Art. <n>` (moteur d'éligibilité, backend
 * `eligibility.rules.ts`). Ce module les découpe pour l'affichage — titre, explication, pièces
 * manquantes en étiquettes, article de la convention — sans rien réinterpréter : un motif inconnu
 * garde son texte tel quel, sans l'article (retour client 28/11 : aucune référence d'article à l'écran).
 */

export type EligibilityReasonKey =
  | 'natureMissing'
  | 'bodilyDamage'
  | 'adverseNotMember'
  | 'adverseInactive'
  | 'amountMissing'
  | 'accidentDateMissing'
  | 'recoursDateMissing'
  | 'piecesMissing'
  | 'constatUnsigned';

export interface ParsedEligibilityReason {
  /** Motif reconnu (titre et explication traduits) ; absent : `text` s'affiche tel quel. */
  key?: EligibilityReasonKey;
  /** Texte du motif sans la référence d'article. */
  text: string;
  /** Référence à la convention (« Art. 13 », « Art. 3/28 »…) : conservée pour information, JAMAIS affichée (retour client 28/11). */
  article?: string;
  /** Codes des pièces obligatoires manquantes (motif `piecesMissing`). */
  pieces?: string[];
}

const ARTICLE = /\s+—\s+(?:forclusion,\s+)?(Art\.\s*[\d\s/-]+)\s*$/;

const KNOWN: Array<[RegExp, EligibilityReasonKey]> = [
  [/^Nature des dommages/, 'natureMissing'],
  [/^Dommages corporels déclarés/, 'bodilyDamage'],
  [/^Partie adverse non adhérente/, 'adverseNotMember'],
  [/^Partie adverse non active/, 'adverseInactive'],
  // Retour client 26/11 : « Montant réclamé » (libellé antérieur conservé pour les verdicts déjà stockés).
  [/^Montant (?:\(estimé ou (?:expertisé|réclamé)\)|réclamé) non renseigné/, 'amountMissing'],
  [/^Date de l'accident absente/, 'accidentDateMissing'],
  [/^Date de demande de recours absente/, 'recoursDateMissing'],
  [/^Pièce\(s\) obligatoire\(s\) manquante\(s\)/, 'piecesMissing'],
  [/^Constat amiable non signé/, 'constatUnsigned'],
  // Retour client 01/12 : plus de motif « Accident entre deux agences de la même compagnie » (dossier IDA ordinaire).
];

export function parseEligibilityReason(raw: string): ParsedEligibilityReason {
  const m = ARTICLE.exec(raw);
  const article = m ? m[1].trim() : undefined;
  // « forclusion, Art. 19 » : le mot « forclusion » reste dans le texte du motif, entre parenthèses.
  // Retour client 28/11 : aucun tiret cadratin ni article à l'écran (incise restante → « : »).
  // Les dates ISO du texte (« échéance 2027-05-10 ») s'affichent au format unique JJ/MM/AAAA.
  const base = (m ? raw.slice(0, m.index) : raw).replace(/\s+—\s+/g, ' : ').replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3/$2/$1');
  const text = m && /forclusion,/.test(m[0]) ? `${base} (forclusion)` : base;
  const key = KNOWN.find(([re]) => re.test(text))?.[1];
  if (key === 'piecesMissing') {
    const list = text.split(/\s:\s/)[1] ?? '';
    const pieces = list
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    return { key, text, article, pieces };
  }
  return { key, text, article };
}
