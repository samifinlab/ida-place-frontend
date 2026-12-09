import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MeResponse } from '@/lib/types';
import { renderWithProviders } from '@/test/render';
import MonitoringPage from './page';

/**
 * Retour client 30/11 : « Monitoring assureurs » est retiré de l'interface de la compagnie. Un profil compagnie
 * qui ouvre l'adresse voit « Accès réservé » (et est renvoyé vers son accueil) : le classement n'est même pas
 * demandé au serveur. (Remplace SEC-26 : classement sans détail des autres compagnies.)
 */

const CORRESPONDANT: MeResponse = { user: { id: 'u-c', name: 'Corr.', email: 'c@caat.dz' }, role: 'CORRESPONDANT_IDA', privileges: [], company: 'CAAT' };

describe('Monitoring assureurs fermé au profil compagnie (retour client 30/11)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('correspondant : « Accès réservé », aucun appel au classement', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(typeof input === 'string' ? input : input.toString());
        calls.push(url.pathname);
        const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
        if (url.pathname === '/api/v1/me') return json(CORRESPONDANT);
        return json({ code: 'FORBIDDEN', message: 'Accès hors périmètre' }, 403);
      }),
    );
    renderWithProviders(<MonitoringPage />);

    expect(await screen.findByText('Accès réservé')).toBeInTheDocument();
    expect(calls).not.toContain('/api/v1/monitoring/scores');
  });
});
