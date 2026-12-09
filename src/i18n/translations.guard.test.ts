import { describe, expect, it } from 'vitest';
import { DICTIONARIES, LOCALES } from './translations';

/**
 * Garde-fou du retour client « wording » (28/11) : aucun libellé affiché (FR, AR, EN) ne doit contenir
 * de tiret cadratin, de référence d'article de la convention, de mention « Annexe n » (remplacée par
 * le nom du document) ni de code interne de règle (« RG-06 »). Les PDF officiels générés côté serveur
 * gardent, eux, leurs titres « Annexe n » et leurs articles : ils ne passent pas par ce dictionnaire.
 */
const FORBIDDEN: Array<[string, RegExp]> = [
  ['tiret cadratin', /—/],
  ['article (Art. n)', /\bArt\.?\s*\d|\bArt\d|\bArticles?\s+\d/i],
  ['article (AR, المادة n)', /المادة\s*\d|المادت(?:ان|ين)|المواد\s*\d/],
  ['annexe numérotée', /\bAnnex(?:e|es)?\s*\d|\bAppendix\s*\d|\bA[2-9]\b/i],
  ['annexe (AR, الملحق)', /ملحق|ملاحق/],
  ['code interne de règle', /\bRG-\d/],
];

/**
 * Exceptions explicites et justifiées (clé → raison). Vide à ce jour : aucun libellé de l'interface ne
 * nomme un PDF officiel par son numéro d'annexe (les noms de fichiers téléchargés ne sont pas des libellés).
 */
const EXCEPTIONS: Record<string, string> = {};

describe('translations : libellés sans tiret cadratin, article, annexe numérotée ni code de règle', () => {
  for (const locale of LOCALES) {
    it(`${locale} : aucune valeur interdite`, () => {
      const offenders: string[] = [];
      for (const [key, value] of Object.entries(DICTIONARIES[locale])) {
        if (key in EXCEPTIONS) continue;
        for (const [label, re] of FORBIDDEN) {
          if (re.test(value)) offenders.push(`${key} (${label}) : ${value}`);
        }
      }
      expect(offenders).toEqual([]);
    });
  }

  it('libellés clés du retour client (FR)', () => {
    const fr = DICTIONARIES.fr;
    expect(fr['matching.queue.title']).toBe('File des déclarations');
    expect(fr['matching.export.button']).toBe('Télécharger la liste');
    expect(fr['common.exportExcel']).toBe('Télécharger la liste');
    expect(fr['monthly.tab.lot']).toBe('Recours');
    expect(fr['monthly.kpi.excludedOppositionCount']).toBe('Exclus (oppositions)');
    expect(fr['monthly.annexe7.pdf']).toBe("Télécharger la synthèse mensuelle de l'agence (PDF)");
    expect(fr['exchanges.detail.timeline.annexe2']).toBe('Demande d’indemnisation');
    expect(fr['exchanges.detail.timeline.annexe3']).toBe('Avis d’opposition motivé');
    expect(fr['exchanges.detail.timeline.annexe4']).toBe('Contestation de l’opposition');
    expect(fr['monthly.bordereaux.annexe6']).toBe('Recours inter-agences (PDF)');
    expect(fr['monthly.bordereaux.annexe7agence']).toBe('Synthèse mensuelle agence (PDF)');
    expect(fr['monthly.bordereaux.annexe8']).toBe('Recours inter-compagnies (PDF)');
    expect(fr['quarter.pv.title']).toBe('PV de validation-règlement');
    expect(fr['fraude.col.plate']).toBe('Immatriculation');
    expect(fr['matching.col.ref']).toMatch(/^N° [Dd]ossier$/);
  });
});
