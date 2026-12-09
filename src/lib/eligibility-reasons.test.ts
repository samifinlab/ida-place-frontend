import { describe, expect, it } from 'vitest';
import { parseEligibilityReason } from './eligibility-reasons';

describe('parseEligibilityReason (retour client 28/11 : motif sans article)', () => {
  it('retire le suffixe « — Art. n » stocké en base', () => {
    const r = parseEligibilityReason('Constat amiable non signé par les deux parties — Art. 13');
    expect(r.key).toBe('constatUnsigned');
    expect(r.text).toBe('Constat amiable non signé par les deux parties');
    expect(r.text).not.toMatch(/Art\.|—/);
  });

  it('motif inconnu : texte du moteur sans article ni tiret cadratin', () => {
    expect(parseEligibilityReason('Territoire = TUNISIE (attendu : ALGERIE) — Art. 3/28').text).toBe('Territoire = TUNISIE (attendu : ALGERIE)');
    expect(parseEligibilityReason('Motif — détail libre — Art. 4').text).toBe('Motif : détail libre');
  });

  it('« forclusion, Art. 19 » : le mot forclusion reste, entre parenthèses', () => {
    const r = parseEligibilityReason('Date de demande de recours absente — forclusion, Art. 19');
    expect(r.text).toBe('Date de demande de recours absente (forclusion)');
    expect(r.key).toBe('recoursDateMissing');
  });

  it('nouveaux motifs du serveur (sans article) : reconnus, dates en JJ/MM/AAAA', () => {
    const bodily = parseEligibilityReason('Dommages corporels déclarés : IDA ne couvre que les dommages matériels');
    expect(bodily.key).toBe('bodilyDamage');
    const late = parseEligibilityReason('Recours introduit le 2027-06-01, après le délai de 6 mois (échéance 2027-05-10) : forclusion');
    expect(late.text).toBe('Recours introduit le 01/06/2027, après le délai de 6 mois (échéance 10/05/2027) : forclusion');
    expect(late.text).not.toMatch(/\d{4}-\d{2}-\d{2}|Art\.|—/);
    expect(parseEligibilityReason('Montant (estimé ou expertisé) non renseigné').key).toBe('amountMissing');
  });

  it('pièces manquantes : liste extraite, sans article', () => {
    const r = parseEligibilityReason('Pièce(s) obligatoire(s) manquante(s) : CONSTAT_AMIABLE, CARTE_GRISE — Art. 13');
    expect(r.pieces).toEqual(['CONSTAT_AMIABLE', 'CARTE_GRISE']);
  });
});

describe('Retour client 01/12 : plus de motif « même compagnie » (dossier IDA ordinaire)', () => {
  it('un ancien motif « Accident entre deux agences de la même compagnie » n’est plus reconnu : texte affiché tel quel', () => {
    const r = parseEligibilityReason('Accident entre deux agences de la même compagnie : déclaration seule, hors recours IDA');
    expect(r.key).toBeUndefined();
    expect(r.text).toBe('Accident entre deux agences de la même compagnie : déclaration seule, hors recours IDA');
  });
});
