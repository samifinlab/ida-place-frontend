import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import { MeResponse, RecoursItem } from '@/lib/types';
import { ExchangeDetail } from './ExchangeDetail';

const ME_WITH_EXCHANGE: MeResponse = {
  user: { id: 'dev-correspondant', name: 'Correspondant IDA (dev)', email: 'correspondant@compagnie.dz' },
  role: 'CORRESPONDANT_IDA',
  privileges: ['exchange'],
  // Compagnie destinataire des recours de test (to: 'SAA') : accepter/opposer lui reviennent (SEC-17).
  company: 'SAA',
};

const ME_WITHOUT_EXCHANGE: MeResponse = {
  user: { id: 'dev-auditeur', name: 'Auditeur CSA (dev)', email: 'auditeur@csa.dz' },
  role: 'AUDITEUR_CSA',
  privileges: [],
};

function recoursItem(overrides: Partial<RecoursItem> = {}): RecoursItem {
  return {
    id: 'r-1',
    reference: 'REC-2026-00296',
    claimId: 'c-1',
    from: 'CAAT',
    to: 'SAA',
    state: 'EN_ATTENTE',
    requestSentAt: new Date().toISOString(),
    amount: 150_000,
    timer: { timerType: 'SILENCE_ART10', deadlineAt: new Date(Date.now() + 5 * 86_400_000).toISOString(), remainingDays: 5, expired: false },
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

/**
 * `ExchangeDetail` fait ses propres requêtes à partir de `id` — `GET /recours/:id` — pas le
 * registre paginé. `GET /referential/opposition-motifs` et `/documents` sont mockés vides par
 * défaut (non le sujet ici, voir `opposition.test.tsx` / `AttachmentsPanel.test.tsx`).
 */
function mockItemApi(me: MeResponse, item: RecoursItem, claim?: { numEconstat?: string; accidentDate?: string; commune?: string }) {
  mockFetchRouter((pathname) => {
    if (pathname === '/api/v1/me') return me;
    if (pathname === `/api/v1/recours/${item.id}`) return item;
    if (pathname === `/api/v1/recours/${item.id}/history`) return [];
    if (pathname === '/api/v1/referential/opposition-motifs') return [];
    if (pathname === '/api/v1/documents') return [];
    if (pathname === `/api/v1/claims/${item.claimId}`) return claim;
    return undefined;
  });
}

/**
 * Fiche d'un recours (`/exchanges/[id]`) — détail, pièces, fil d'échanges
 * inter-compagnies, actions, Annexe 2/3/4, historique : tout ce qui
 * dépendait d'une ligne « sélectionnée » dans l'écran combiné d'origine,
 * déplacé ici (2026-11-04) avec sa propre route.
 */
describe('Fiche recours (/exchanges/[id])', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('ouvre le détail et propose uniquement les actions autorisées pour EN_ATTENTE (Accepter/Opposer)', async () => {
    mockItemApi(ME_WITH_EXCHANGE, recoursItem({ state: 'EN_ATTENTE' }));
    renderWithProviders(<ExchangeDetail id="r-1" />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Accepter' })).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Formuler une opposition' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lever l’opposition' })).not.toBeInTheDocument();
  });

  it("n'affiche aucune action disponible pour un dossier REGLE (terminal)", async () => {
    mockItemApi(ME_WITH_EXCHANGE, recoursItem({ state: 'REGLE', timer: { timerType: 'AUCUN', remainingDays: 0, expired: false } }));
    renderWithProviders(<ExchangeDetail id="r-1" />);

    await waitFor(() => expect(screen.getByText('Aucune action disponible dans cet état pour votre profil.')).toBeInTheDocument());
  });

  it('désactive les actions de transition pour AUDITEUR_CSA (lecture seule, B.7)', async () => {
    // Rôle place : seules les clôtures en commission lui sont ouvertes (SEC-25) — désactivées sans le privilège.
    // (Retour client 2026-11-12 : « Transmettre en commission » n'est plus un acte de la place.)
    mockItemApi(ME_WITHOUT_EXCHANGE, recoursItem({ state: 'COMMISSION' }));
    renderWithProviders(<ExchangeDetail id="r-1" />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Clôturer (favorable)' })).toBeDisabled());
  });

  it('reconstruit le fil d’échanges à partir des champs réels (Annexe 2 + Annexe 3 avec son motif)', async () => {
    mockItemApi(
      ME_WITH_EXCHANGE,
      recoursItem({
        state: 'OPPOSITION',
        opposition: { raisedAt: new Date().toISOString(), reason: 'Montant contesté', status: 'EN_COURS', deadlineAt: new Date(Date.now() + 10 * 86_400_000).toISOString() },
      }),
    );
    renderWithProviders(<ExchangeDetail id="r-1" />);

    // Le motif apparaît aussi dans la ligne « Opposition » du détail (maquette) : assertions scopées au fil.
    const thread = await screen.findByRole('region', { name: 'Fil d’échanges inter-compagnies' });
    await waitFor(() => expect(screen.getAllByText('Demande d’indemnisation')[0]).toBeInTheDocument());
    expect(thread).toHaveTextContent('Avis d’opposition motivé');
    expect(thread).toHaveTextContent('Montant contesté');
  });

  /**
   * QUESTIONS_UAR.md §9, décision Product Owner 2026-10-18 — vérifie
   * uniquement que `AttachmentsPanel` est bien monté dans le détail du
   * recours (pas sa couverture exhaustive, voir `AttachmentsPanel.test.tsx`).
   */
  it('affiche la section « Pièces jointes » dans le détail d’un recours', async () => {
    mockItemApi(ME_WITH_EXCHANGE, recoursItem());
    renderWithProviders(<ExchangeDetail id="r-1" />);

    await waitFor(() => expect(screen.getByText('Pièces jointes')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText('Aucune pièce jointe.')).toBeInTheDocument());
  });

  it('complète le détail avec le dossier lié réel (n° e-constat, date et commune de l’accident) et l’omet si l’API le refuse', async () => {
    mockItemApi(ME_WITH_EXCHANGE, recoursItem(), { numEconstat: 'EC-2026-000123', accidentDate: '2026-08-28', commune: 'Alger-Centre' });
    renderWithProviders(<ExchangeDetail id="r-1" />);

    await waitFor(() => expect(screen.getByText('EC-2026-000123')).toBeInTheDocument());
    expect(screen.getByText(/Alger-Centre/)).toBeInTheDocument();
  });

  it('« Dossier lié » : lien vers la fiche du dossier seulement quand `GET /claims/:id` a réussi', async () => {
    mockItemApi(ME_WITH_EXCHANGE, recoursItem(), { numEconstat: 'EC-2026-000123' });
    renderWithProviders(<ExchangeDetail id="r-1" />);

    const link = await screen.findByRole('link', { name: 'c-1' });
    expect(link).toHaveAttribute('href', '/dossiers/c-1');
    expect(link).toHaveAttribute('title', 'c-1');
  });

  it('garde un titre de page (h1) pendant le chargement et quand le recours est inaccessible', async () => {
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_WITH_EXCHANGE;
      return undefined;
    });
    renderWithProviders(<ExchangeDetail id="r-1" />);

    expect(screen.getByRole('heading', { level: 1, name: 'Recours' })).toBeInTheDocument();
    await screen.findByRole('alert');
    expect(screen.getByRole('heading', { level: 1, name: 'Recours' })).toBeInTheDocument();
  });

  it('omet les lignes du dossier lié quand `GET /claims/:id` échoue (pas de valeur inventée)', async () => {
    mockItemApi(ME_WITH_EXCHANGE, recoursItem());
    renderWithProviders(<ExchangeDetail id="r-1" />);

    await waitFor(() => expect(screen.getByText('Dossier lié')).toBeInTheDocument());
    expect(screen.queryByRole('link', { name: 'c-1' })).not.toBeInTheDocument();
    expect(screen.queryByText('N° e-constat')).not.toBeInTheDocument();
    expect(screen.queryByText('Accident')).not.toBeInTheDocument();
  });

  // Maquette client 2026-11-17 : le lien « Retour à la liste » devient le fil d'Ariane « Registre des recours / REC-… ».
  it('fil d’Ariane : lien vers le registre (/exchanges) puis la référence du recours (page courante)', async () => {
    mockItemApi(ME_WITH_EXCHANGE, recoursItem());
    renderWithProviders(<ExchangeDetail id="r-1" />);

    const crumbs = await screen.findByRole('navigation', { name: 'Fil d’Ariane' });
    expect(within(crumbs).getByRole('link', { name: 'Registre des recours' })).toHaveAttribute('href', '/exchanges');
    await waitFor(() => expect(within(crumbs).getByText('REC-2026-00296').closest('li')).toHaveAttribute('aria-current', 'page'));
  });

  it('carte d’en-tête : référence en titre, montant, Créancier → Débiteur, dossier lié en lien, n° e-constat du recours à défaut du dossier', async () => {
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_WITH_EXCHANGE;
      if (pathname === '/api/v1/recours/r-1') return recoursItem({ claimId: '3f1b2c4d-0000-4000-8000-000000000001', claimRef: 'ECN-CAAT-SAA-0042', amount: 151_500 });
      if (pathname === '/api/v1/referential/opposition-motifs') return [];
      if (pathname === '/api/v1/documents')
        return [{ id: 'd-1', filename: 'constat.pdf', contentType: 'application/pdf', sizeBytes: 1024, uploadedBy: 'x', uploadedAt: new Date().toISOString(), url: '/api/v1/documents/d-1/download' }];
      if (pathname === '/api/v1/referential/companies')
        return {
          page: 1,
          total: 2,
          items: [
            { code: 'CAAT', name: 'Compagnie Algérienne des Assurances' },
            { code: 'SAA', name: 'SAA Assurances' },
          ],
        };
      return undefined;
    });
    renderWithProviders(<ExchangeDetail id="r-1" />);

    expect(await screen.findByRole('heading', { level: 1, name: 'REC-2026-00296' })).toBeInTheDocument();
    expect(screen.getByText('Montant du recours').nextSibling).toHaveTextContent(/151\s500\sDA/);
    await waitFor(() => expect(screen.getByText('CAAT · Compagnie Algérienne des Assurances', { selector: '.ex-party-name' })).toBeInTheDocument());
    // Nom qui contient déjà le code : pas de « SAA — SAA Assurances ».
    expect(screen.getByText('SAA Assurances', { selector: '.ex-party-name' })).toBeInTheDocument();
    // `GET /claims/:id` refusé (non mocké → 404) : identifiant abrégé en texte simple, jamais un lien vers « Dossier introuvable ».
    expect(screen.queryByRole('link', { name: '3f1b2c4d' })).not.toBeInTheDocument();
    expect(screen.getByText('3f1b2c4d')).toHaveAttribute('title', '3f1b2c4d-0000-4000-8000-000000000001');
    expect(screen.getByText('ECN-CAAT-SAA-0042')).toBeInTheDocument();
    // Compteur des pièces dans le titre de la carte (même requête que le panneau).
    const attachments = screen.getByRole('region', { name: /Pièces jointes/ });
    await waitFor(() => expect(within(attachments).getByRole('heading', { level: 2 })).toHaveTextContent('Pièces jointes1'));
  });
});
