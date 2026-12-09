import { describe, expect, it } from 'vitest';
import { buildSingleRowCsv } from './claim-row-csv';
import { ClaimColumnDef } from './types';

const COLS: ClaimColumnDef[] = [
  { index: 1, key: 'numEconstat', label: 'N° e-constat', group: 'IDENTIFICATION', type: 'string' },
  { index: 13, key: 'compagnieA', label: 'Compagnie A (code)', group: 'IDENTIFICATION', type: 'string' },
  { index: 20, key: 'compagnieB', label: 'Agence B (code agence ou COMPAGNIE/AGENCE)', group: 'IDENTIFICATION', type: 'string' },
  { index: 34, key: 'observationsIda', label: 'Observations IDA', group: 'ELIGIBILITE', type: 'string' },
  { index: 36, key: 'adversePartieAdherente', label: 'Partie adverse adhérente IDA', group: 'ELIGIBILITE', type: 'boolean' },
  { index: 53, key: 'vehicleCategoryB', label: 'Catégorie véhicule B', group: 'BAREME_ART14', type: 'string' },
];

/** Même découpe que le parseur back (`splitCsvLine`), pour vérifier l'aller-retour. */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ';') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

describe('buildSingleRowCsv — saisie manuelle → une ligne du modèle d’import', () => {
  it('en-tête positionnel sur toute la largeur du modèle (≥ 47 cellules non vides), délimiteur `;`', () => {
    const [header] = buildSingleRowCsv(COLS, {}).split('\r\n');
    const cells = header.split(';');
    expect(cells).toHaveLength(53);
    expect(cells.every((c) => c.length > 0)).toBe(true);
    expect(header.split(',').length).toBeLessThan(header.split(';').length);
  });

  it('place chaque valeur à sa colonne, avec guillemets, `;` et sauts de ligne neutralisés', () => {
    const csv = buildSingleRowCsv(COLS, { numEconstat: 'ECN-1', compagnieB: 'SAA', observationsIda: 'Choc "arrière"; vitre\nbrisée', vehicleCategoryB: 'VP' });
    const lines = csv.split('\r\n').filter(Boolean);
    expect(lines).toHaveLength(2);
    const row = splitCsvLine(lines[1]);
    expect(row).toHaveLength(53);
    expect(row[0]).toBe('ECN-1');
    expect(row[19]).toBe('SAA');
    expect(row[33]).toBe('Choc "arrière"; vitre brisée');
    expect(row[52]).toBe('VP');
  });

  it('ne transmet jamais la compagnie A ni le statut de la partie adverse (imposés par le serveur)', () => {
    const row = splitCsvLine(buildSingleRowCsv(COLS, { compagnieA: 'CAAT', adversePartieAdherente: 'oui' }).split('\r\n')[1]);
    expect(row[12]).toBe('');
    expect(row[35]).toBe('');
  });
});
