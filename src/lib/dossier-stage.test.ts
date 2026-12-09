import { describe, expect, it } from 'vitest';
import { dossierStage, readyForAnnexe2 } from './dossier-stage';

describe('dossierStage — parcours unique du dossier', () => {
  it('paire réelle à confirmer : étape Appariement', () => {
    expect(dossierStage({ status: 'A_CONFIRMER', refB: 'EC-B' })).toEqual({ step: 1, key: 'A_CONFIRMER', done: false });
  });

  it('sans déclaration adverse : rien à confirmer, Annexe 2 présentable', () => {
    const s = dossierStage({ status: 'A_CONFIRMER', refB: undefined });
    expect(s).toEqual({ step: 2, key: 'SANS_ADVERSE', done: false });
    expect(readyForAnnexe2(s)).toBe(true);
  });

  it('appariement confirmé sans recours : Annexe 2 à présenter', () => {
    expect(readyForAnnexe2(dossierStage({ status: 'CONFIRME_MANUEL', refB: 'EC-B' }))).toBe(true);
    expect(readyForAnnexe2(dossierStage({ status: 'AUTO_CONFIRME', refB: 'EC-B' }))).toBe(true);
  });

  it('appariement rejeté : aucune demande possible', () => {
    const s = dossierStage({ status: 'REJETE', refB: 'EC-B' });
    expect(s.key).toBe('REJETE');
    expect(readyForAnnexe2(s)).toBe(false);
  });

  it('le recours fixe l’étape, quel que soit le statut d’appariement', () => {
    expect(dossierStage({ status: 'CONFIRME_MANUEL', refB: 'EC-B' }, { state: 'EN_ATTENTE' })).toEqual({ step: 3, key: 'REC_EN_ATTENTE', done: false });
    expect(dossierStage({ status: 'A_CONFIRMER', refB: undefined }, { state: 'OPPOSITION' })).toEqual({ step: 4, key: 'REC_OPPOSITION', done: false });
    expect(dossierStage({ status: 'CONFIRME_MANUEL', refB: 'EC-B' }, { state: 'COMMISSION' }).step).toBe(4);
    expect(dossierStage({ status: 'CONFIRME_MANUEL', refB: 'EC-B' }, { state: 'REGLE' })).toEqual({ step: 5, key: 'REC_REGLE', done: true });
    expect(readyForAnnexe2(dossierStage({ status: 'CONFIRME_MANUEL', refB: 'EC-B' }, { state: 'EN_ATTENTE' }))).toBe(false);
  });
});
