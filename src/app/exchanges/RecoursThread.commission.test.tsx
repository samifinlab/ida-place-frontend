import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ExchangeEvent } from '@/components/shared/ExchangeThread';
import { RecoursThread } from './RecoursThread';

/** Client 06/12 : la décision de la Commission est une entrée distincte du fil (teinte « Commission »), pas une ligne système. */
describe('RecoursThread — décision de la Commission (client 06/12)', () => {
  const events: ExchangeEvent[] = [
    { key: 'commission', at: '2026-12-02T08:38:00.000Z', side: 'right', tone: 'party', companyCode: 'CASH', label: 'Transmission à la Commission', body: 'Désaccord sur le montant' },
    {
      key: 'resolution',
      at: '2026-12-06T10:00:00.000Z',
      side: 'center',
      tone: 'commission',
      authorLabel: 'Commission UAR',
      label: 'Décision de la Commission : recours accepté',
      meta: 'Montant à payer : 30 000 DA · PV PV-CSC-2026-014',
    },
  ];

  it('transmission : bulle de la partie B (auteur, motif) ; décision : entrée Commission avec auteur, montant et PV', () => {
    const { container } = render(<RecoursThread events={events} locale="fr" emptyLabel="" companyName={(c) => (c === 'CASH' ? 'CASH · Compagnie d’Assurance des Hydrocarbures' : undefined)} attachmentsLabel={(n) => `${n}`} />);
    const transmission = container.querySelector('.ex-msg.right.party');
    expect(transmission).toHaveTextContent('CASH · Compagnie d’Assurance des Hydrocarbures');
    expect(transmission).toHaveTextContent('Désaccord sur le montant');
    const decision = screen.getByTestId('ex-commission-decision');
    expect(decision).toHaveClass('ex-msg', 'center', 'commission');
    expect(decision).toHaveTextContent('Commission UAR');
    expect(decision).toHaveTextContent('Décision de la Commission : recours accepté');
    expect(decision).toHaveTextContent('PV PV-CSC-2026-014');
    expect(container.querySelector('.ex-sys')).toBeNull();
  });
});
