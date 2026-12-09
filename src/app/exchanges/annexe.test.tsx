import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MeResponse, RecoursItem } from '@/lib/types';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import { ExchangeDetail } from '@/components/exchanges/ExchangeDetail';

/**
 * Téléchargement des Annexes 2/3/4 (décision Product Owner 2026-10-26),
 * depuis la fiche recours (`/exchanges/[id]`) : Annexe 2 toujours proposée,
 * Annexe 3 seulement si une opposition existe, Annexe 4 seulement si elle a
 * été contestée — même garde-fou que le back.
 */

const ME: MeResponse = { user: { id: 'u-corr', name: 'Correspondant', email: 'c@saa.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['exchange'], company: 'SAA' };

function recours(overrides: Partial<RecoursItem> = {}): RecoursItem {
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

function mockApi(r: RecoursItem) {
  mockFetchRouter((pathname) => {
    if (pathname === '/api/v1/me') return ME;
    if (pathname === `/api/v1/recours/${r.id}`) return r;
    if (pathname === '/api/v1/referential/opposition-motifs') return [];
    if (pathname === '/api/v1/documents') return [];
    return undefined;
  });
}

describe('Téléchargement des Annexes 2/3/4 (Convention IDA)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('propose seulement le téléchargement de la demande tant qu’aucune opposition n’a été formulée', async () => {
    mockApi(recours());
    renderWithProviders(<ExchangeDetail id="r-1" />);

    expect(await screen.findByRole('button', { name: "Télécharger la demande d'indemnisation" })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Télécharger la réponse à la demande' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Télécharger la contestation' })).not.toBeInTheDocument();
  });

  it('propose le téléchargement de la réponse une fois l’opposition formulée, de la contestation une fois contestée', async () => {
    mockApi(recours({ state: 'CONTESTATION', opposition: { raisedAt: new Date().toISOString(), reasonCode: 'ACCIDENT_EXCLU', status: 'EN_COURS' }, contestation: { raisedAt: new Date().toISOString(), reason: 'Reconsidération demandée', status: 'EN_COURS' } }));
    renderWithProviders(<ExchangeDetail id="r-1" />);

    expect(await screen.findByRole('button', { name: "Télécharger la demande d'indemnisation" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Télécharger la réponse à la demande' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Télécharger la contestation' })).toBeInTheDocument();
  });

  it('télécharge le PDF via une requête authentifiée (fetch + Blob), jamais un simple lien', async () => {
    const saved: { name: string; href: string }[] = [];
    URL.createObjectURL = () => 'blob:http://localhost/annexe-2';
    URL.revokeObjectURL = () => undefined;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push({ name: this.download, href: this.href });
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.pathname === '/api/v1/me') return new Response(JSON.stringify(ME), { status: 200 });
      if (url.pathname === '/api/v1/recours/r-1') return new Response(JSON.stringify(recours()), { status: 200 });
      if (url.pathname === '/api/v1/referential/opposition-motifs') return new Response(JSON.stringify([]), { status: 200 });
      if (url.pathname === '/api/v1/documents') return new Response(JSON.stringify([]), { status: 200 });
      if (url.pathname === '/api/v1/claims/c-1/annexe/2') return new Response(new Blob(['%PDF-1.7'], { type: 'application/pdf' }), { status: 200 });
      return new Response(JSON.stringify({ code: 'NOT_FOUND', message: 'Non mocké' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<ExchangeDetail id="r-1" />);

    const button = await screen.findByRole('button', { name: "Télécharger la demande d'indemnisation" });
    fireEvent.click(button);

    await waitFor(() => expect(saved).toEqual([{ name: 'Annexe-2-REC-2026-00296.pdf', href: 'blob:http://localhost/annexe-2' }]));
    const call = fetchMock.mock.calls.find(([input]) => String(input).includes('/claims/c-1/annexe/2'));
    expect(call).toBeDefined();
    // Aucune rectification après l'envoi : ni choix de version, ni `?version=`.
    expect(screen.queryByLabelText('Version des formulaires')).not.toBeInTheDocument();
    expect(new URL(String(call![0])).searchParams.has('version')).toBe(false);
    click.mockRestore();
  });

  // Rectification lot 2 (E8) : une annexe émise puis rectifiée porte « Version n — annule et remplace », enregistrée
  // avec le suffixe `-v{n}` du back. Client 06/12 : plus de sélecteur « Version des formulaires » : la version en vigueur.
  it('lot 2 — dossier rectifié après l’envoi : version en vigueur seule, sans `?version=`, suffixe `-v{n}`', async () => {
    const sentAt = '2026-10-01T08:00:00.000Z';
    const saved: string[] = [];
    URL.createObjectURL = () => 'blob:http://localhost/annexe';
    URL.revokeObjectURL = () => undefined;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    const revisions = [
      { id: 'v2', claimId: 'c-1', status: 'APPLIQUEE', version: 2, changes: [], motif: 'RAPPORT_EXPERTISE', requestedBy: 'x', requestedByRole: 'CORRESPONDANT_IDA', requestedAt: '2026-10-02T08:00:00.000Z' },
      { id: 'v1', claimId: 'c-1', status: 'APPLIQUEE', version: 1, changes: [], motif: 'ERREUR_SAISIE', requestedBy: 'x', requestedByRole: 'CORRESPONDANT_IDA', requestedAt: '2026-09-20T08:00:00.000Z' },
    ];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.pathname === '/api/v1/me') return new Response(JSON.stringify(ME), { status: 200 });
      if (url.pathname === '/api/v1/recours/r-1') return new Response(JSON.stringify(recours({ requestSentAt: sentAt })), { status: 200 });
      if (url.pathname === '/api/v1/claims/c-1/rectifications') return new Response(JSON.stringify(revisions), { status: 200 });
      if (url.pathname === '/api/v1/referential/opposition-motifs') return new Response(JSON.stringify([]), { status: 200 });
      if (url.pathname === '/api/v1/documents') return new Response(JSON.stringify([]), { status: 200 });
      if (url.pathname === '/api/v1/claims/c-1/annexe/2') return new Response(new Blob(['%PDF-1.7'], { type: 'application/pdf' }), { status: 200 });
      return new Response(JSON.stringify({ code: 'NOT_FOUND', message: 'Non mocké' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<ExchangeDetail id="r-1" />);
    const user = userEvent.setup();

    // Une seule rectification appliquée après l'envoi : version 2 en vigueur, aucun choix de version proposé.
    const download = await screen.findByRole('button', { name: "Télécharger la demande d'indemnisation" });
    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/claims/c-1/rectifications'))).toBe(true));
    expect(screen.queryByLabelText('Version des formulaires')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();

    // Version en vigueur : sans `?version=`, nom suffixé `-v2`.
    await user.click(download);
    await waitFor(() => expect(saved).toEqual(['Annexe-2-REC-2026-00296-v2.pdf']));
    const annexCalls = () => fetchMock.mock.calls.map(([input]) => new URL(String(input))).filter((u) => u.pathname === '/api/v1/claims/c-1/annexe/2');
    expect(annexCalls()[0].searchParams.has('version')).toBe(false);
    click.mockRestore();
  });

  // Retour client 2026-11-12 : l'icône de téléchargement d'une bulle du fil télécharge son annexe.
  it('fil d’échanges : l’icône de téléchargement de la bulle « Annexe 3 » récupère l’Annexe 3 (requête authentifiée)', async () => {
    const saved: string[] = [];
    URL.createObjectURL = () => 'blob:http://localhost/annexe-3';
    URL.revokeObjectURL = () => undefined;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    const r = recours({ state: 'OPPOSITION', opposition: { raisedAt: new Date().toISOString(), reasonCode: 'ACCIDENT_EXCLU', status: 'EN_COURS' } });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.pathname === '/api/v1/me') return new Response(JSON.stringify(ME), { status: 200 });
      if (url.pathname === '/api/v1/recours/r-1') return new Response(JSON.stringify(r), { status: 200 });
      if (url.pathname === '/api/v1/referential/opposition-motifs') return new Response(JSON.stringify([]), { status: 200 });
      if (url.pathname === '/api/v1/documents') return new Response(JSON.stringify([]), { status: 200 });
      if (url.pathname === '/api/v1/claims/c-1/annexe/3') return new Response(new Blob(['%PDF-1.7'], { type: 'application/pdf' }), { status: 200 });
      return new Response(JSON.stringify({ code: 'NOT_FOUND', message: 'Non mocké' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<ExchangeDetail id="r-1" />);

    const thread = await screen.findByRole('region', { name: 'Fil d’échanges inter-compagnies' });
    const buttons = await waitFor(() => {
      const found = thread.querySelectorAll('button.ex-dl-btn');
      expect(found).toHaveLength(2); // Annexe 2 et Annexe 3 — pas d'Annexe 4 sans contestation
      return found;
    });
    fireEvent.click(buttons[1]);
    await waitFor(() => expect(saved).toEqual(['Annexe-3-REC-2026-00296.pdf']));
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/claims/c-1/annexe/3'))).toBe(true);
    click.mockRestore();
  });
});
