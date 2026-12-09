import { describe, expect, it } from 'vitest';
import { DICTIONARIES, TranslationKey } from '@/i18n/translations';
import { ApiError } from './api-error';
import { describeIssueCode, describeRectificationCode, describeRectificationError } from './error-message';
import {
  annexVersionCount,
  asCell,
  canRectify,
  counterpartCompany,
  currentValueOf,
  expectedVisaReasons,
  fieldsOfCategory,
  isAdverseDeadlineSoon,
  isRecoursRequestState,
  normalizeRectificationList,
  parseRectificationFilter,
  RECTIFIABLE_FIELDS,
  rectifiableCategories,
  rectificationBlocking,
  rectificationHref,
  rectificationSignalLabel,
  rectificationValueErrors,
} from './rectification';
import { ClaimRevisionView, ClaimView, MeResponse } from './types';

const t = (key: TranslationKey) => DICTIONARIES.fr[key] ?? key;

const CORRESPONDANT: MeResponse = { user: { id: 'u1', name: 'Correspondant CAAT', email: 'c@caat.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['insert', 'exchange'], company: 'CAAT' };

/** Rectification d'un dossier importé (avis de l'expert métier 2026-11-09, lot 1) — règles d'affichage. */
describe('rectification — règles d’affichage', () => {
  it('catégories proposées selon l’état : C2 seule si rejeté ou forclos, aucune si annulé, sinon C2/C3a/C3b/C3c/C3d/C3e', () => {
    expect(rectifiableCategories('A_APPARIER')).toEqual(['C2', 'C3a', 'C3b', 'C3c', 'C3d', 'C3e']);
    expect(rectifiableCategories('HORS_IDA')).toEqual(['C2', 'C3a', 'C3b', 'C3c', 'C3d', 'C3e']);
    for (const s of ['REJETE', 'FORCLOS']) expect(rectifiableCategories(s)).toEqual(['C2']);
    expect(rectifiableCategories('ANNULE')).toEqual([]);
  });

  // Lot 2 : sous recours (ouvert ou réglé), éligibilité et montants deviennent une demande ; clés et dates de procédure gelées.
  it('lot 2, dossier en recours ou réglé : C2, C3a, C3b et C3c (demande, retour 29/11), jamais C3d ni C3e', () => {
    for (const s of ['EN_RECOURS', 'REGLE']) {
      expect(rectifiableCategories(s)).toEqual(['C2', 'C3a', 'C3b', 'C3c']);
      expect(isRecoursRequestState(s)).toBe(true);
    }
    for (const s of ['A_APPARIER', 'REJETE', 'FORCLOS', undefined]) expect(isRecoursRequestState(s)).toBe(false);
  });

  it('retour client 29/11 : « Ajouter un champ » ne propose que les champs du formulaire et du canevas actuels', () => {
    const offered = rectifiableCategories('A_APPARIER').flatMap(fieldsOfCategory);
    expect([...offered].sort()).toEqual([...RECTIFIABLE_FIELDS].sort());
    expect(RECTIFIABLE_FIELDS).toEqual([
      'dateAccident',
      'heureAccident',
      'dateDeclaration',
      'nombreVehicules',
      'territoire',
      'wilaya',
      'commune',
      'lieuAccident',
      'dommagesCorporelsDeclares',
      'assureAIdentite',
      'numPoliceA',
      'numAttestationA',
      'validiteADebut',
      'validiteAFin',
      'immatriculationA',
      'assureBIdentite',
      'numPoliceB',
      'numAttestationB',
      'validiteBDebut',
      'validiteBFin',
      'immatriculationB',
      'responsabiliteDeclareeA',
      'responsabiliteDeclareeB',
      'montantExpertise',
    ]);
    // Plus proposés : colonnes retirées du formulaire le 26/11 ; jamais l'identité (C1) ni le référentiel (C4).
    for (const f of [
      'telephoneAssureA',
      'observationsIda',
      'canalDeclaration',
      'exclusions',
      'piecesFournies',
      'constatAmiableSigneDeuxParties',
      'garantieA',
      'garantieB',
      'conducteurAEstAssure',
      'conducteurBEstAssure',
      'vehiculeAImmobilise',
      'vehiculeBImmobilise',
      'montantEstime',
      'expertDesigne',
      'dateExpertise',
      'dateDemandeRecours',
      'gpsLat',
      'gpsLng',
      'numEconstat',
      'compagnieA',
      'compagnieB',
      'adversePartieAdherente',
    ]) {
      expect(offered).not.toContain(f);
    }
    expect(fieldsOfCategory('C3e')).toEqual(['dateDeclaration']);
    expect(fieldsOfCategory('C3c')).toEqual(['responsabiliteDeclareeA', 'responsabiliteDeclareeB']);
  });

  it('bouton « Rectifier » : compagnie déclarante, privilège insert, dossier non annulé', () => {
    expect(canRectify(CORRESPONDANT, { company: 'CAAT', state: 'A_APPARIER' })).toBe(true);
    expect(canRectify(CORRESPONDANT, { company: 'SAA', state: 'A_APPARIER' })).toBe(false);
    expect(canRectify(CORRESPONDANT, { company: 'CAAT', state: 'ANNULE' })).toBe(false);
    expect(canRectify({ ...CORRESPONDANT, privileges: ['exchange'] }, { company: 'CAAT', state: 'A_APPARIER' })).toBe(false);
    expect(canRectify({ ...CORRESPONDANT, role: 'OPERATEUR_PLACE', company: undefined }, { company: 'CAAT', state: 'A_APPARIER' })).toBe(false);
    expect(canRectify(null, { company: 'CAAT', state: 'A_APPARIER' })).toBe(false);
  });

  it('raisons de visa prévisibles : date de procédure, motif « Autre »', () => {
    expect(expectedVisaReasons(['montantExpertise'], 'ERREUR_SAISIE')).toEqual([]);
    expect(expectedVisaReasons(['dateExpertise'], 'AUTRE')).toEqual(['C3e', 'AUTRE']);
  });

  it('valeur actuelle : dernière version appliquée, sinon la fiche ; format de cellule', () => {
    const claim = { id: 'c', numEconstat: 'E', company: 'CAAT', expertAmount: 120000, dommagesCorporelsDeclares: false } as ClaimView;
    const revs = [
      { status: 'A_VALIDER', changes: [{ field: 'montantExpertise', category: 'C3b', after: 999 }] },
      { status: 'APPLIQUEE', changes: [{ field: 'montantExpertise', category: 'C3b', before: 100000, after: 140000 }] },
    ] as ClaimRevisionView[];
    expect(currentValueOf('montantExpertise', claim, revs)).toBe(140000);
    expect(currentValueOf('montantExpertise', claim, [])).toBe(120000);
    expect(currentValueOf('garantieA', claim, [])).toBeUndefined();
    expect(asCell(false)).toBe('non');
    expect(asCell(['A', 'B'])).toBe('A;B');
  });

  it('blocages d’un 409 et erreurs de valeur d’un 400 lus dans `details`', () => {
    const conflict = new ApiError(409, { code: 'RECTIFICATION_GELEE', message: 'Gelée.', details: { blocking: [{ code: 'RECTIFICATION_GELEE', message: 'Un recours est ouvert.' }, { bad: true }] } });
    expect(rectificationBlocking(conflict)).toEqual([{ code: 'RECTIFICATION_GELEE', message: 'Un recours est ouvert.' }]);
    const invalid = new ApiError(400, { code: 'VALEUR_INVALIDE', message: 'x', details: { errors: ['Date invalide : 31/02/2026.'] } });
    expect(rectificationValueErrors(invalid)).toEqual(['Date invalide : 31/02/2026.']);
    expect(rectificationBlocking(invalid)).toEqual([]);
  });
});

describe('rectification lot 2 — adverse, annexes, signaux, codes', () => {
  it('échéance de l’adverse « proche » : moins de deux jours restants ou déjà passée', () => {
    const now = new Date('2026-11-09T12:00:00.000Z');
    expect(isAdverseDeadlineSoon('2026-11-11T11:00:00.000Z', now)).toBe(true);
    expect(isAdverseDeadlineSoon('2026-11-08T12:00:00.000Z', now)).toBe(true);
    expect(isAdverseDeadlineSoon('2026-11-11T13:00:00.000Z', now)).toBe(false);
    expect(isAdverseDeadlineSoon(undefined, now)).toBe(false);
    expect(isAdverseDeadlineSoon('pas une date', now)).toBe(false);
  });

  it('version des annexes : 1 + rectifications appliquées après l’envoi de la demande (date de décision, sinon de demande)', () => {
    const sent = '2026-10-01T08:00:00.000Z';
    const revs = [
      { status: 'APPLIQUEE', requestedAt: '2026-09-30T08:00:00.000Z' }, // avant l'envoi
      { status: 'APPLIQUEE', requestedAt: '2026-09-30T08:00:00.000Z', decidedAt: '2026-10-02T08:00:00.000Z' }, // visée après
      { status: 'APPLIQUEE', requestedAt: '2026-10-03T08:00:00.000Z' }, // directe après
      { status: 'A_VALIDER', requestedAt: '2026-10-04T08:00:00.000Z' },
      { status: 'REFUSEE_ADVERSE', requestedAt: '2026-10-05T08:00:00.000Z' },
    ] as ClaimRevisionView[];
    expect(annexVersionCount(revs, sent)).toBe(3);
    expect(annexVersionCount([], sent)).toBe(1);
    expect(annexVersionCount(undefined, sent)).toBe(1);
    expect(annexVersionCount(revs, undefined)).toBe(1);
  });

  it('libellés des signaux d’alerte (code brut si inconnu)', () => {
    expect(rectificationSignalLabel('BASCULE_ELIGIBLE', t)).toBe('Bascule vers l’éligibilité IDA');
    expect(rectificationSignalLabel('RAFALE', t)).toBe('Rafale de rectifications');
    expect(rectificationSignalLabel('INCONNU', t)).toBe('INCONNU');
  });

  it('nouveaux codes d’erreur : libellés propres à la rectification', () => {
    expect(describeRectificationCode('CHAMP_GELE_RECOURS', t)).toMatch(/gelé tant que le recours est ouvert/);
    expect(describeRectificationCode('DESISTEMENT_REQUIS', t)).toMatch(/désistement du recours/);
    expect(describeRectificationCode('DECISION_COMMISSION_REQUISE', t)).toMatch(/seule une décision de la commission permet la rectification/);
    expect(describeRectificationCode('PERIODE_CLOTUREE', t)).toMatch(/période clôturée : le règlement est définitif et se régularise/);
    expect(describeRectificationCode('ACCEPTATION_ADVERSE_REQUISE', t)).toMatch(/acceptée par la compagnie adverse/);
    const conflict = new ApiError(409, { code: 'ACCEPTATION_ADVERSE_REQUISE', message: 'x' });
    expect(describeRectificationError(conflict, t, 'repli')).toBe(DICTIONARIES.fr['error.code.ACCEPTATION_ADVERSE_REQUISE']);
    // Hors rectification, DECISION_COMMISSION_REQUISE garde le libellé de la clôture de commission.
    expect(describeIssueCode('DECISION_COMMISSION_REQUISE', t)).toMatch(/La clôture exige une décision de commission/);
  });
});

describe('écran Rectifications (retours client 30/11)', () => {
  it('normalizeRectificationList : enveloppe paginée, simple tableau, réponse inattendue', () => {
    const one = { id: 'r1' } as never;
    expect(normalizeRectificationList({ page: 2, total: 9, items: [one], counts: { RECUES: 3 } })).toEqual({ page: 2, total: 9, items: [one], pageSize: undefined, counts: { RECUES: 3 } });
    expect(normalizeRectificationList([one, one], 1)).toEqual({ page: 1, total: 2, items: [one, one] });
    expect(normalizeRectificationList(null)).toEqual({ page: 1, total: 0, items: [] });
  });

  it('parseRectificationFilter : valeur connue, sinon TOUTES', () => {
    expect(parseRectificationFilter('RECUES')).toBe('RECUES');
    expect(parseRectificationFilter('autre')).toBe('TOUTES');
    expect(parseRectificationFilter(null)).toBe('TOUTES');
  });

  it('counterpartCompany : adverse pour une envoyée, demandeuse pour une reçue, les deux pour la place', () => {
    expect(counterpartCompany({ direction: 'ENVOYEE', requesterCompany: 'SAA', adverseCompany: 'CAAT' })).toBe('CAAT');
    expect(counterpartCompany({ direction: 'RECUE', requesterCompany: 'CAAT', adverseCompany: 'SAA' })).toBe('CAAT');
    expect(counterpartCompany({ requestedForCompany: 'CAAT', adverseCompany: 'SAA' })).toBe('CAAT → SAA');
    expect(counterpartCompany({ requesterCompany: 'CAAT' })).toBe('CAAT');
  });

  it('rectificationHref : page de détail, identifiant encodé', () => {
    expect(rectificationHref('rev 1')).toBe('/rectifications/rev%201');
  });
});
