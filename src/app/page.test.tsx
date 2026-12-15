import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import { MeResponse } from '@/lib/types';
import RootPage from './page';

const replace = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), replace, back: vi.fn() }),
}));

beforeEach(() => replace.mockClear());
afterEach(() => vi.unstubAllGlobals());

function mockMe(me: MeResponse): void {
  mockFetchRouter((pathname) => (pathname === '/api/v1/me' ? me : undefined));
}

describe('Accueil (/)', () => {
  it('envoie une agence (matchDecide) vers sa file de confrontation', async () => {
    mockMe({ user: { id: 'a-1', name: 'Agent', email: 'agent@caat.dz' }, role: 'AGENCE', privileges: ['matchDecide', 'exchange', 'insert', 'import', 'remind'], company: 'CAAT', agency: 'AG-31-01' });
    renderWithProviders(<RootPage />);

    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/matching'));
  });

  // Retour client 24/11 : le correspondant IDA devient un rôle de supervision — accueil « Mes agences ».
  it('envoie un correspondant (supervision, sans matchDecide) vers « Mes agences »', async () => {
    mockMe({ user: { id: 'c-1', name: 'Nadia', email: 'nadia@caat.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['accountCreate', 'refedit', 'synth'], company: 'CAAT' });
    renderWithProviders(<RootPage />);

    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/agences'));
  });

  it('envoie un rôle place vers le pilotage (cockpit fusionné, 14/12)', async () => {
    mockMe({ user: { id: 'op-1', name: 'Souad', email: 'souad@finlab.dz' }, role: 'OPERATEUR_PLACE', privileges: ['admin'] });
    renderWithProviders(<RootPage />);

    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/pilotage'));
  });
});
