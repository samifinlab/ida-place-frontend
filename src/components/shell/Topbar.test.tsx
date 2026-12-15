import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '@/components/theme-provider';
import { MeResponse, NotificationList } from '@/lib/types';
import { FetchRequest, mockFetchRequests, renderWithProviders } from '@/test/render';
import { alertHref, Topbar } from './Topbar';

/**
 * Retour client 2026-11-16 — notifications pour tous les comptes : pastille du nombre de NON LUES,
 * fond distinct pour une non lue, clic → élément concerné + lue, « Tout marquer comme lu »,
 * titre / description / date et heure.
 */

const MEMBRE: MeResponse = { user: { id: 'u-m', name: 'Membre', email: 'm@uar.dz' }, role: 'MEMBRE_COMMISSION', privileges: ['decide'] };
const AGENCE: MeResponse = { user: { id: 'u-o', name: 'Agent Oran', email: 'o@caat.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['insert'], company: 'CAAT', agency: 'AG-31-01' };

function list(): NotificationList {
  return {
    unreadCount: 1,
    items: [
      { id: 'n-1', type: 'COMMISSION_SAISINE', title: 'Nouveau dossier transmis à la Commission — à instruire', body: 'CSC-2026-008 · REC-2026-00018 · SAA → CAAT', href: '/commission/cc-8', createdAt: '2026-11-11T09:30:00Z', read: false },
      { id: 'n-2', type: 'ECHEANCE', title: 'Échéance proche — Commission', body: 'Dossier CSC-2026-004 : 2 jour(s) avant la fin du délai.', href: '/commission/cc-4', createdAt: '2026-11-10T08:00:00Z', read: true },
    ],
  };
}

/** Serveur simulé avec état : une lecture reste lue au rechargement de la liste. */
function render(me: MeResponse, data: NotificationList = list()) {
  const calls: FetchRequest[] = [];
  const read = new Set(data.items.filter((n) => n.read).map((n) => n.id));
  mockFetchRequests((req) => {
    calls.push(req);
    if (req.pathname === '/api/v1/me') return { body: me };
    if (req.pathname === '/api/v1/notifications') {
      const items = data.items.map((n) => ({ ...n, read: read.has(n.id) }));
      return { body: { items, unreadCount: items.filter((n) => !n.read).length } };
    }
    if (req.pathname === '/api/v1/notifications/read-all') {
      data.items.forEach((n) => read.add(n.id));
      return { body: null };
    }
    const m = /^\/api\/v1\/notifications\/(.+)\/read$/.exec(req.pathname);
    if (m) {
      read.add(m[1]);
      return { body: null };
    }
    return undefined;
  });
  renderWithProviders(
    <ThemeProvider>
      <Topbar onToggleNav={() => undefined} />
    </ThemeProvider>,
  );
  return calls;
}

describe('Topbar — cloche des notifications', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('pastille = non lues ; chaque notification : titre, description, date et heure ; non lue sur fond distinct', async () => {
    render(MEMBRE);
    const bell = await screen.findByRole('button', { name: 'Notifications (1 non lue(s))' });
    expect(bell).toHaveTextContent('1');
    fireEvent.click(bell);
    const panel = screen.getByRole('dialog', { name: 'Notifications' });
    const unread = within(panel).getByRole('link', { name: /^Non lue : Nouveau dossier transmis/ });
    expect(unread).toHaveAttribute('href', '/commission/cc-8');
    expect(unread).toHaveClass('is-unread');
    expect(unread).toHaveTextContent('CSC-2026-008 · REC-2026-00018 · SAA → CAAT');
    // Nom accessible complet : « Non lue », titre, description et date (pas le titre seul).
    expect(unread).toHaveAccessibleName(expect.stringContaining('CSC-2026-008 · REC-2026-00018 · SAA → CAAT'));
    expect(unread.querySelector('time')).toHaveAttribute('dateTime', '2026-11-11T09:30:00Z');
    expect(unread.querySelector('time')?.textContent).toMatch(/2026/);
    const read = within(panel).getByRole('link', { name: /^Échéance proche — Commission Dossier CSC-2026-004/ });
    expect(read).not.toHaveClass('is-unread');
    expect(within(panel).getByRole('link', { name: 'Voir toutes les notifications' })).toHaveAttribute('href', '/notifications');
  });

  it('clic sur une notification : marquée lue (fond normal, pastille à 0) et appel au serveur', async () => {
    const calls = render(MEMBRE);
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications (1 non lue(s))' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Notifications' })).getByRole('link', { name: /Nouveau dossier transmis/ }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.pathname === '/api/v1/notifications/n-1/read')).toBe(true));
    const bell = await screen.findByRole('button', { name: 'Notifications (0 non lue(s))' });
    expect(bell.querySelector('.tb-bell-count')).toBeNull();
    fireEvent.click(bell);
    expect(within(screen.getByRole('dialog', { name: 'Notifications' })).getByRole('link', { name: /Nouveau dossier transmis/ })).not.toHaveClass('is-unread');
  });

  it('« Tout marquer comme lu » en un clic', async () => {
    const calls = render(MEMBRE);
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications (1 non lue(s))' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Notifications' })).getByRole('button', { name: 'Tout marquer comme lu' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.pathname === '/api/v1/notifications/read-all')).toBe(true));
    // Jusqu'à la plus récente affichée seulement : une notification arrivée après le clic reste non lue.
    expect(calls.find((c) => c.pathname === '/api/v1/notifications/read-all')?.url.searchParams.get('upTo')).toBe('2026-11-11T09:30:00Z');
    expect(within(screen.getByRole('dialog', { name: 'Notifications' })).queryByRole('link', { name: /^Non lue/ })).not.toBeInTheDocument();
  });

  it('compte « Agence » : la cloche est là (tous les comptes), sans lien vers le cockpit de place', async () => {
    render(AGENCE, { unreadCount: 0, items: [] });
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications (0 non lue(s))' }));
    const panel = screen.getByRole('dialog', { name: 'Notifications' });
    expect(await within(panel).findByText('Aucune notification.')).toBeInTheDocument();
    expect(within(panel).queryByRole('link', { name: 'Voir le cockpit de place' })).not.toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Notifications' })).not.toBeInTheDocument();
  });

  // Retours client 30/11 : une demande de rectification notifiée à l'adverse ouvre la page de la demande.
  it('notification RECTIFICATION_DEMANDEE : lien vers /rectifications/<id>, marquée lue au clic', async () => {
    const calls = render(AGENCE, {
      unreadCount: 1,
      items: [
        {
          id: 'n-r',
          type: 'RECTIFICATION_DEMANDEE',
          title: 'Demande de rectification à traiter',
          body: 'Dossier ECO-2026-001 : demande de CAAT, réponse attendue avant le 05/12/2026.',
          href: '/rectifications/rev-1',
          createdAt: '2026-11-30T09:00:00Z',
          read: false,
        },
      ],
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications (1 non lue(s))' }));
    const panel = screen.getByRole('dialog', { name: 'Notifications' });
    const link = within(panel).getByRole('link', { name: /^Non lue : Demande de rectification à traiter/ });
    expect(link).toHaveAttribute('href', '/rectifications/rev-1');
    fireEvent.click(link);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.pathname === '/api/v1/notifications/n-r/read')).toBe(true));
  });

  it('alertHref : recours → fiche recours, commission → dossier de commission, sinon pilotage', () => {
    expect(alertHref('recours-abc')).toBe('/exchanges/abc');
    expect(alertHref('commission-xyz')).toBe('/commission/xyz');
    expect(alertHref('rectification-rev-1')).toBe('/rectifications/rev-1');
    expect(alertHref('autre')).toBe('/pilotage');
  });
});

describe('Topbar — logo', () => {
  afterEach(() => vi.unstubAllGlobals());

  // Retours client 30/11 : même logo que la page d'accueil publique, sans masque.
  // Retour client 15/12 : une version claire du logo pour le thème sombre ; le CSS n'en affiche qu'une.
  it('logo de l’en-tête : celui de la page d’accueil en clair, sa version claire en sombre', async () => {
    render(MEMBRE, { unreadCount: 0, items: [] });
    await screen.findAllByRole('img', { name: 'IDA Assurance' });
    const logos = screen.getAllByRole('img', { name: 'IDA Assurance' });
    expect(logos.find((l) => l.classList.contains('idaa-logo-light'))).toHaveAttribute('src', '/landing/site/ida-assurance.webp');
    expect(logos.find((l) => l.classList.contains('idaa-logo-dark'))).toHaveAttribute('src', '/ida-assurance-logo-dark.png');
  });
});
