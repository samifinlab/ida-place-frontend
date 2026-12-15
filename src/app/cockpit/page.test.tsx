import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import CockpitRedirect from './page';

const replace = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/cockpit',
  useRouter: () => ({ push: vi.fn(), replace, back: vi.fn() }),
}));

beforeEach(() => replace.mockClear());
afterEach(() => vi.unstubAllGlobals());

/**
 * Retour client 14/12 : le cockpit de place est fusionné dans « Pilotage » (`/pilotage`). L'ancienne adresse reste
 * valable (liens, favoris, notifications) et redirige, sans appeler l'API de l'ancien écran.
 */
describe('Cockpit de place (/cockpit) — fusionné dans Pilotage', () => {
  it('redirige vers /pilotage sans charger l’ancien résumé', async () => {
    const calls: string[] = [];
    mockFetchRouter((pathname) => {
      calls.push(pathname);
      return pathname === '/api/v1/me' ? { user: { id: 'op', name: 'Op', email: 'op@finlab.dz' }, role: 'OPERATEUR_PLACE', privileges: ['admin'] } : undefined;
    });
    renderWithProviders(<CockpitRedirect />);

    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/pilotage'));
    expect(calls).not.toContain('/api/v1/cockpit/summary');
  });
});
