import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import { MeResponse, RecoursItem } from '@/lib/types';
import { ExchangeDetail } from './ExchangeDetail';

/**
 * Retour client 01/12, cas 50/50 — responsabilité partagée : deux recours croisés sur le même accident
 * (CAAT → CASH 142 000 DA, CASH → CAAT 98 000 DA), présentés sur une même fiche avec un sélecteur
 * « Notre demande » / « Demande adverse » qui bascule fil, parties, décision et référence.
 */
const CAAT_AGENCY: MeResponse = {
  user: { id: 'agence-caat', name: 'Agence 1604 (CAAT)', email: 'agence@caat.test' },
  role: 'AGENCE',
  privileges: ['exchange'],
  company: 'CAAT',
};

const PLACE: MeResponse = {
  user: { id: 'operateur', name: 'Opérateur de place', email: 'op@place.test' },
  role: 'OPERATEUR_PLACE',
  privileges: [],
};

const SPLIT = { creditorPct: 50, debtorPct: 50 };

function timer(days = 10): RecoursItem['timer'] {
  return { timerType: 'SILENCE_ART10', deadlineAt: new Date(Date.now() + days * 86_400_000).toISOString(), remainingDays: days, expired: false };
}

/** Notre demande : CAAT → CASH, contestée (CAAT a contesté l'opposition de CASH). */
const OURS: RecoursItem = {
  id: 'r-ours',
  reference: 'REC-2026-00041',
  claimId: 'c-ours',
  claimRef: 'DOS-2026-00034',
  from: 'CAAT',
  to: 'CASH',
  state: 'CONTESTATION',
  requestSentAt: '2026-11-30T14:11:00.000Z',
  opposition: { raisedAt: '2026-12-01T11:52:00.000Z', reason: 'ABC', status: 'CONTESTEE', deadlineAt: new Date(Date.now() + 10 * 86_400_000).toISOString() },
  contestation: { raisedAt: '2026-12-01T11:53:00.000Z', reason: 'Le constat engage les deux conducteurs', status: 'EN_COURS' },
  amount: 142_000,
  timer: { ...timer(), timerType: 'REPONSE_CONTESTATION' },
  createdAt: '2026-11-30T14:11:00.000Z',
  crossed: { id: 'r-adverse', reference: 'REC-2026-00042', from: 'CASH', to: 'CAAT', fromAgency: 'D0305', toAgency: '1604', amount: 98_000, state: 'EN_ATTENTE' },
  responsibilitySplit: SPLIT,
};

/** Demande adverse : CASH → CAAT, en attente de la réponse de CAAT. */
const ADVERSE: RecoursItem = {
  id: 'r-adverse',
  reference: 'REC-2026-00042',
  claimId: 'c-adverse',
  claimRef: 'DOS-2026-00035',
  from: 'CASH',
  to: 'CAAT',
  state: 'EN_ATTENTE',
  requestSentAt: '2026-12-01T10:20:00.000Z',
  amount: 98_000,
  timer: timer(),
  createdAt: '2026-12-01T10:20:00.000Z',
  crossed: { id: 'r-ours', reference: 'REC-2026-00041', from: 'CAAT', to: 'CASH', fromAgency: '1604', toAgency: 'D0305', amount: 142_000, state: 'CONTESTATION' },
  responsibilitySplit: SPLIT,
};

function mockApi(me: MeResponse, items: RecoursItem[]) {
  mockFetchRouter((pathname) => {
    if (pathname === '/api/v1/me') return me;
    for (const item of items) {
      if (pathname === `/api/v1/recours/${item.id}`) return item;
      if (pathname === `/api/v1/recours/${item.id}/history`) return [];
    }
    if (pathname === '/api/v1/referential/opposition-motifs') return [];
    if (pathname === '/api/v1/documents') return [];
    return undefined;
  });
}

const h1 = () => screen.getByRole('heading', { level: 1 });

describe('Fiche recours : recours croisés, responsabilité partagée (retour client 01/12, cas 50/50)', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/exchanges/r-ours');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('affiche le badge de répartition et les deux demandes (notre demande sélectionnée, puces d’état)', async () => {
    mockApi(CAAT_AGENCY, [OURS, ADVERSE]);
    renderWithProviders(<ExchangeDetail id="r-ours" />);

    const tabs = await screen.findAllByRole('tab');
    expect(screen.getByRole('tablist', { name: 'Demandes croisées sur le même accident' })).toBeInTheDocument();
    expect(tabs).toHaveLength(2);
    expect(tabs[0]).toHaveAccessibleName(expect.stringContaining('Notre demande'));
    expect(tabs[0]).toHaveTextContent('CAAT → CASH');
    expect(tabs[0]).toHaveTextContent('142');
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[1]).toHaveAccessibleName(expect.stringContaining('Demande adverse'));
    expect(tabs[1]).toHaveTextContent('CASH → CAAT');
    expect(tabs[1]).toHaveAttribute('aria-selected', 'false');
    // Puces d'état : libellés existants des états de recours.
    expect(within(tabs[1]).getByText('En attente')).toBeInTheDocument();

    expect(h1()).toHaveTextContent('REC-2026-00041');
    expect(screen.getByText('Responsabilité partagée · 50 % / 50 %')).toBeInTheDocument();
    // Client 06/12 : montant saisi, jamais divisé : « Montant », sans pourcentage.
    expect(screen.getByText('Montant')).toBeInTheDocument();
    expect(screen.queryByText('Montant (50 %)')).not.toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'ex-switch-tab-r-ours');
  });

  it('bascule fil, décision, référence et URL sur la demande adverse (clic), puis revient (clavier)', async () => {
    mockApi(CAAT_AGENCY, [OURS, ADVERSE]);
    renderWithProviders(<ExchangeDetail id="r-ours" />);

    await screen.findAllByRole('tab');
    // Notre demande (contestée) : CAAT, demanderesse, n'a ni à accepter ni à s'opposer.
    await waitFor(() => expect(screen.getByText('Avis d’opposition motivé')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Formuler une opposition' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Demande adverse/ }));

    await waitFor(() => expect(h1()).toHaveTextContent('REC-2026-00042'));
    expect(screen.getByRole('tab', { name: /Demande adverse/ })).toHaveAttribute('aria-selected', 'true');
    expect(window.location.pathname).toBe('/exchanges/r-adverse');
    // Demande adverse : CAAT est destinataire, elle répond (accepter / s'opposer) ; le fil est celui de CASH.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Formuler une opposition' })).toBeInTheDocument());
    expect(screen.queryByText('Avis d’opposition motivé')).not.toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'ex-switch-tab-r-adverse');

    const active = screen.getByRole('tab', { name: /Demande adverse/ });
    active.focus();
    fireEvent.keyDown(active, { key: 'ArrowLeft' });
    await waitFor(() => expect(h1()).toHaveTextContent('REC-2026-00041'));
    expect(window.location.pathname).toBe('/exchanges/r-ours');
    expect(screen.getByRole('tab', { name: /Notre demande/ })).toHaveFocus();
    expect(screen.getByRole('tab', { name: /Notre demande/ })).toHaveAttribute('tabindex', '0');
  });

  it('place : chaque demande est nommée par son sens', async () => {
    mockApi(PLACE, [OURS, ADVERSE]);
    renderWithProviders(<ExchangeDetail id="r-ours" />);

    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((tab) => tab.querySelector('.ex-switch-title')?.textContent)).toEqual(['Demande CAAT → CASH', 'Demande CASH → CAAT']);
    expect(screen.queryByText('Notre demande')).not.toBeInTheDocument();
  });

  it('sans recours croisé : aucune bascule, mais le badge reste si la responsabilité est partagée', async () => {
    mockApi(CAAT_AGENCY, [{ ...OURS, crossed: null }]);
    renderWithProviders(<ExchangeDetail id="r-ours" />);

    await waitFor(() => expect(h1()).toHaveTextContent('REC-2026-00041'));
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByText('Responsabilité partagée · 50 % / 50 %')).toBeInTheDocument();
  });

  it('sans recours croisé ni partage : la fiche reste telle quelle (ni bascule ni badge)', async () => {
    mockApi(CAAT_AGENCY, [{ ...OURS, crossed: null, responsibilitySplit: null }]);
    renderWithProviders(<ExchangeDetail id="r-ours" />);

    await waitFor(() => expect(h1()).toHaveTextContent('REC-2026-00041'));
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByText(/Responsabilité partagée/)).not.toBeInTheDocument();
  });
});
