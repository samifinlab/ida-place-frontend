import { describe, expect, it } from 'vitest';
import { DICTIONARIES, TranslationKey } from '@/i18n/translations';
import { buildRecoursExchangeEvents } from './recours-timeline';
import { RecoursItem } from './types';

const t = (key: TranslationKey) => DICTIONARIES.fr[key];

/** Incident 2026-11-09 : un recours annulé (résolution `ANNULATION`) garde sa trace dans le fil d'échanges. */
describe('buildRecoursExchangeEvents — recours annulé', () => {
  it('affiche l’annulation comme acte de place neutre, avec sa note (motif, fiche de décision)', () => {
    const r: RecoursItem = {
      id: 'r-1',
      reference: 'REC-2026-00003',
      claimId: 'c-1',
      from: 'CAAT',
      to: 'SAA',
      state: 'ANNULE',
      requestSentAt: '2026-11-01T09:00:00.000Z',
      amount: 100_000,
      resolution: { kind: 'ANNULATION', at: '2026-11-09T10:00:00.000Z', note: 'DOUBLE_EMPLOI_RECOURS — INC-2026-11-09-01 — double emploi avec REC-2026-00002' },
      timer: { timerType: 'AUCUN', remainingDays: 0, expired: false },
      createdAt: '2026-11-01T09:00:00.000Z',
    };
    const events = buildRecoursExchangeEvents(r, { t, motifLabels: new Map(), meCompany: 'CAAT' });
    const last = events[events.length - 1];
    expect(last).toMatchObject({ key: 'resolution', side: 'center', tone: 'neutral', label: 'Recours annulé (annulation logique à quatre yeux)' });
    expect(last.companyCode).toBeUndefined();
    expect(last.body).toContain('INC-2026-11-09-01');
  });
});

/** Client 06/12 (document « feedback-commission ») : transmission de la partie B, décision de la Commission distincte. */
describe('buildRecoursExchangeEvents — transmission à la Commission et décision (client 06/12)', () => {
  const base: RecoursItem = {
    id: 'r-2',
    reference: 'REC-2026-00053',
    claimId: 'c-2',
    from: 'CAAT',
    to: 'CASH',
    state: 'COMMISSION',
    requestSentAt: '2026-12-02T08:36:00.000Z',
    amount: 50_000,
    opposition: { raisedAt: '2026-12-02T08:37:00.000Z', status: 'REJETEE', reason: 'TEST' },
    contestation: { raisedAt: '2026-12-02T08:37:30.000Z', status: 'TRANSMISE_COMMISSION', transmittedBy: 'DESTINATAIRE', transmissionReason: 'Désaccord sur le montant' },
    commissionAt: '2026-12-02T08:38:00.000Z',
    timer: { timerType: 'AUCUN', remainingDays: 0, expired: false },
    createdAt: '2026-12-02T08:36:00.000Z',
  };
  const ev = (r: RecoursItem, key: string, meCompany?: string) => buildRecoursExchangeEvents(r, { t, motifLabels: new Map(), meCompany }).find((e) => e.key === key)!;

  it('transmission par la destinataire : bulle de la partie B, de son côté, avec son motif', () => {
    // Visiteur place (Commission) : B à droite ; visiteur A : B en face (gauche, camp adverse) ; visiteur B : « nous ».
    expect(ev(base, 'commission')).toMatchObject({ side: 'right', tone: 'neutral', companyCode: 'CASH', label: 'Transmission à la Commission', body: 'Désaccord sur le montant' });
    expect(ev(base, 'commission', 'CAAT')).toMatchObject({ side: 'left', tone: 'party', companyCode: 'CASH' });
    expect(ev(base, 'commission', 'CASH')).toMatchObject({ side: 'right', tone: 'self', companyCode: 'CASH' });
  });

  it('transmission automatique, ou antérieure sans auteur connu : neutre, au centre', () => {
    const auto = ev({ ...base, contestation: { ...base.contestation!, transmittedBy: 'AUTOMATIQUE', transmissionReason: undefined } }, 'commission');
    expect(auto).toMatchObject({ side: 'center', tone: 'neutral', label: 'Transmission automatique à la Commission' });
    expect(auto.companyCode).toBeUndefined();
    expect(ev({ ...base, contestation: { raisedAt: base.contestation!.raisedAt, status: 'TRANSMISE_COMMISSION' } }, 'commission')).toMatchObject({ side: 'center', tone: 'neutral' });
  });

  it('« Recours accepté » : entrée Commission distincte, montant fixé, montant réclamé remplacé et PV', () => {
    const r: RecoursItem = {
      ...base,
      state: 'REGLE',
      amount: 30_000,
      resolution: {
        kind: 'DECISION_COMMISSION_FAVORABLE',
        at: '2026-12-06T10:00:00.000Z',
        note: 'Décision de la commission : partage ; Dossier CSC-2026-014 ; PV PV-CSC-2026-014',
        commission: { caseReference: 'CSC-2026-014', pvRef: 'PV-CSC-2026-014', outcome: 'MONTANT_REVISE', amount: 30_000, previousAmount: 50_000 },
      },
    };
    const d = ev(r, 'resolution', 'CAAT');
    expect(d).toMatchObject({ side: 'center', tone: 'commission', authorLabel: 'Commission UAR', label: 'Décision de la Commission : recours accepté' });
    expect(d.companyCode).toBeUndefined();
    expect(d.meta?.replace(/\s/g, ' ')).toBe('Montant à payer : 30 000 DA (50 000 DA réclamés) · PV PV-CSC-2026-014');
  });

  it('« Recours rejeté », classement sans suite et décision antérieure sans détail', () => {
    const decided = (commission: NonNullable<RecoursItem['resolution']>['commission'], kind = 'DECISION_COMMISSION_FAVORABLE') =>
      ev({ ...base, state: 'REGLE', resolution: { kind, at: '2026-12-06T10:00:00.000Z', commission } }, 'resolution');
    expect(decided({ outcome: 'RECOURS_FONDE', amount: 50_000, pvRef: 'PV-1' })).toMatchObject({ tone: 'commission', label: 'Décision de la Commission : recours rejeté' });
    expect(decided({ outcome: 'CLASSE_SANS_SUITE', caseReference: 'CSC-1' }, 'CLASSEMENT_COMMISSION')).toMatchObject({ tone: 'commission', label: 'Décision de la Commission : classement sans suite' });
    expect(decided(undefined, 'DECISION_COMMISSION_DEFAVORABLE')).toMatchObject({ tone: 'commission', label: 'Décision de la Commission : défavorable' });
  });
});
