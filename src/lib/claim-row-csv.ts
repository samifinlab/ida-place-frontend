import { ClaimColumnDef } from './types';

/**
 * « Créer un dossier » (retour client 2026-11-11) — la saisie du formulaire multi-étapes devient UNE
 * ligne du modèle d'import (53 colonnes, `GET /claims/import/columns/v2`), envoyée à `POST
 * /claims/import` comme un CSV d'une ligne. Le dossier passe donc EXACTEMENT par les mêmes règles
 * qu'un import Excel (verdict d'éligibilité, anti-doublon du n° e-constat, compagnie déclarante issue
 * du jeton — SEC-02 —, adhésion/activité de la partie adverse lues au référentiel — SEC-27 —,
 * neutralisation des formules — SEC-39 —, appariement), sans nouvelle route ni règle côté serveur.
 *
 * Format accepté par le parseur (`claim-parser.ts`) : ligne 1 = en-tête positionnel (au moins 47
 * cellules non vides), puis une ligne de valeurs dans l'ordre des colonnes ; délimiteur `;` (détecté
 * sur l'en-tête), champs entre guillemets avec `""` pour un guillemet. Le parseur découpe les lignes
 * AVANT de lire les guillemets : un saut de ligne dans une valeur est remplacé par une espace.
 */

/** Colonnes jamais saisies : compagnie A imposée par le jeton (SEC-02), statut adverse lu au référentiel (SEC-27). */
export const SERVER_OWNED_KEYS = new Set(['compagnieA', 'adversePartieAdherente', 'adversePartieActive']);

function cell(value: string): string {
  const flat = value.replace(/\r\n|\r|\n/g, ' ').trim();
  return `"${flat.replace(/"/g, '""')}"`;
}

/** CSV d'une ligne (en-tête positionnel `C1;…;Cn` + valeurs dans l'ordre des colonnes du modèle). */
export function buildSingleRowCsv(columns: ClaimColumnDef[], values: Record<string, string>): string {
  const ordered = [...columns].sort((a, b) => a.index - b.index);
  const width = ordered.length ? ordered[ordered.length - 1].index : 0;
  const header = Array.from({ length: width }, (_, i) => `C${i + 1}`).join(';');
  const row: string[] = Array.from({ length: width }, () => cell(''));
  for (const col of ordered) {
    if (SERVER_OWNED_KEYS.has(col.key)) continue;
    row[col.index - 1] = cell(values[col.key] ?? '');
  }
  return `${header}\r\n${row.join(';')}\r\n`;
}
