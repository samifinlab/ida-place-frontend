import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { isLandingPath } from '@/lib/landing';
import { setUnauthorizedHandler } from '@/lib/auth/session';
import { LandingPage } from './LandingPage';

// Site fourni par le client le 22/11/2026 (ida-place-landing.zip), repris à l'identique.
describe('Page d’accueil publique', () => {
  afterEach(() => window.localStorage.clear()); // la langue choisie est mémorisée

  it('visiteur : sections, menu, 13 compagnies liées à leur site, connexion', async () => {
    const onLogin = vi.fn();
    renderWithProviders(<LandingPage onLogin={onLogin} />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/Indemnisez l'assuré,\s*compensez entre compagnies\./);
    for (const id of ['ida', 'membres', 'convention', 'fonctionnalites', 'documents', 'contact']) {
      expect(document.getElementById(id)).toBeInTheDocument();
    }
    const nav = screen.getByRole('navigation', { name: 'Navigation principale' });
    expect(within(nav).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#ida', '#membres', '#convention', '#fonctionnalites', '#documents', '#contact']);

    const members = screen.getByRole('group', { name: 'Les treize compagnies adhérentes' });
    const links = within(members).getAllByRole('link');
    // 13 compagnies + le logo central Algeria FinLab (retour client 23/11).
    expect(links).toHaveLength(14);
    const finlab = within(members).getByRole('link', { name: /^Algeria FinLab/ });
    expect(finlab).toHaveAttribute('href', 'https://algeriafinlab.dz/');
    expect(finlab).toHaveAttribute('target', '_blank');
    expect(within(members).getByRole('link', { name: /^CAAT/ })).toHaveAttribute('href', 'https://www.caat.dz/');
    const saa = within(members).getByRole('link', { name: /^SAA/ });
    expect(saa).toHaveAttribute('href', 'https://www.saa.dz/');
    expect(saa).toHaveAttribute('target', '_blank');
    expect(saa).toHaveAttribute('rel', 'noopener noreferrer');

    // Images servies depuis /public (plus d'images intégrées en base64)
    for (const img of document.querySelectorAll('img')) expect(img.getAttribute('src')).toMatch(/^\/landing\/site\/[\w-]+\.webp$/);

    const login = screen.getAllByRole('link', { name: 'Se connecter' });
    expect(login).toHaveLength(2); // en-tête + bandeau
    for (const b of login) await userEvent.click(b);
    expect(onLogin).toHaveBeenCalledTimes(2);
  });

  it('utilisateur connecté : « Accéder à mon espace »', async () => {
    const onEnter = vi.fn();
    renderWithProviders(<LandingPage signedIn onEnter={onEnter} />);
    const enter = screen.getAllByRole('link', { name: 'Accéder à mon espace' });
    expect(enter).toHaveLength(2);
    await userEvent.click(enter[0]);
    expect(onEnter).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('link', { name: 'Se connecter' })).not.toBeInTheDocument();
  });

  it('langue : le menu change la langue de la page (arabe, de droite à gauche)', async () => {
    renderWithProviders(<LandingPage onLogin={() => {}} />);
    await userEvent.click(screen.getByLabelText('Langue : Français'));
    await userEvent.click(screen.getByRole('menuitem', { name: /العربية/ }));
    const root = document.getElementById('top')!;
    expect(root).toHaveAttribute('dir', 'rtl');
    expect(root).toHaveClass('lx-rtl');
    expect(screen.getByRole('menuitem', { name: /العربية/ })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('heading', { level: 1 }).textContent).not.toContain('Indemnisez');
  });

  it('fonctionnalités : les onglets défilent seuls, puis s’arrêtent au premier choix', async () => {
    vi.useFakeTimers();
    try {
      renderWithProviders(<LandingPage onLogin={() => {}} />);
      const tabs = screen.getAllByRole('tab');
      expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
      act(() => vi.advanceTimersByTime(3500));
      expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
      fireEvent.click(tabs[2]);
      expect(tabs[2]).toHaveAttribute('aria-selected', 'true');
      act(() => vi.advanceTimersByTime(10_000));
      expect(tabs[2]).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('table')).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  // Retour client 24/11 : « Envoyer » transmet le message à l'API (`POST /api/v1/contact`), qui le fait suivre au support.
  describe('contact : envoi par l’API', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      setUnauthorizedHandler(null);
    });

    /**
     * Réponse simulée de `POST /api/v1/contact` (les autres appels — `GET /me` du fournisseur d'authentification
     * de test — répondent 404) ; `hold` retient la réponse jusqu'à l'appel de `release`.
     */
    function stubContactApi(status: number, body: unknown, hold = false) {
      let release: () => void = () => undefined;
      const all = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
        if (!String(input).endsWith('/api/v1/contact')) return new Response('{"code":"NOT_FOUND"}', { status: 404 });
        if (hold) await new Promise<void>((r) => (release = r));
        return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      });
      vi.stubGlobal('fetch', all);
      const fetchFn = { get mock() { return { calls: all.mock.calls.filter(([input]) => String(input).endsWith('/api/v1/contact')) }; } };
      return { fetchFn, release: () => release() };
    }

    function fillContact(section: HTMLElement, values: { name?: string; company?: string; email?: string; message?: string } = {}) {
      fireEvent.change(within(section).getByLabelText('Nom'), { target: { value: values.name ?? 'Amina Haddad' } });
      fireEvent.change(within(section).getByLabelText('Compagnie'), { target: { value: values.company ?? 'SAA' } });
      fireEvent.change(within(section).getByLabelText('E-mail professionnel'), { target: { value: values.email ?? 'amina@exemple.dz' } });
      fireEvent.change(within(section).getByLabelText('Message'), { target: { value: values.message ?? 'Bonjour' } });
    }

    function sentBody(fetchFn: ReturnType<typeof stubContactApi>['fetchFn']) {
      return JSON.parse(String(fetchFn.mock.calls[0][1]?.body));
    }

    it('formulaire nom / compagnie / e-mail / message ; « Envoi… » pendant l’envoi, puis confirmation et formulaire vidé', async () => {
      const { fetchFn, release } = stubContactApi(202, { ok: true }, true);
      renderWithProviders(<LandingPage onLogin={() => {}} />);
      const section = document.getElementById('contact')!;
      expect(within(section).getByLabelText('Nom')).toBeRequired();
      expect(within(section).getByLabelText('Compagnie')).not.toBeRequired();
      expect(within(section).getByLabelText('E-mail professionnel')).toHaveAttribute('type', 'email');
      expect(within(section).getByLabelText('Message')).toBeRequired();
      // Plus de brouillon à ouvrir dans une messagerie.
      expect(within(section).queryByRole('link', { name: /Gmail|Outlook/ })).not.toBeInTheDocument();

      fillContact(section, { name: ' Amina Haddad ', message: 'Bonjour, nos accès SVP.' });
      fireEvent.click(within(section).getByRole('button', { name: 'Envoyer' }));

      const busy = await within(section).findByRole('button', { name: 'Envoi…' });
      expect(busy).toBeDisabled();
      expect(busy).toHaveAttribute('aria-busy', 'true');
      expect(fetchFn.mock.calls).toHaveLength(1);
      const [url, init] = fetchFn.mock.calls[0];
      expect(String(url)).toMatch(/\/api\/v1\/contact$/);
      expect(init).toMatchObject({ method: 'POST', credentials: 'omit' });
      expect((init?.headers as Record<string, string>)['Content-Type']).toBe('application/json');
      expect((init?.headers as Record<string, string>).Authorization).toBeUndefined();
      expect(sentBody(fetchFn)).toEqual({ name: 'Amina Haddad', company: 'SAA', email: 'amina@exemple.dz', message: 'Bonjour, nos accès SVP.', website: '' });

      act(() => release());
      const ok = await within(section).findByRole('status');
      expect(ok).toHaveTextContent('Message envoyé.');
      expect(ok).toHaveTextContent('L’équipe IDA Place vous répondra par e-mail.');
      expect(within(section).queryByRole('alert')).not.toBeInTheDocument();
      for (const label of ['Nom', 'Compagnie', 'E-mail professionnel', 'Message']) expect(within(section).getByLabelText(label)).toHaveValue('');
      const send = within(section).getByRole('button', { name: 'Envoyer' });
      expect(send).toBeEnabled();
      expect(send).toHaveAttribute('aria-busy', 'false');
    });

    it('compagnie vide : non transmise ; piège à robots invisible, hors du clavier, sa valeur est transmise', async () => {
      const { fetchFn } = stubContactApi(202, { ok: true });
      renderWithProviders(<LandingPage onLogin={() => {}} />);
      const section = document.getElementById('contact')!;
      const trap = section.querySelector<HTMLInputElement>('input[name="website"]')!;
      expect(trap).toHaveAttribute('tabindex', '-1');
      expect(trap).toHaveAttribute('autocomplete', 'off');
      expect(trap.closest('[aria-hidden="true"]')).not.toBeNull();
      expect(within(section).queryByRole('textbox', { name: /website/i })).not.toBeInTheDocument();

      fillContact(section, { company: '  ' });
      fireEvent.change(trap, { target: { value: 'https://spam.example' } });
      fireEvent.click(within(section).getByRole('button', { name: 'Envoyer' }));
      await within(section).findByRole('status');
      const body = sentBody(fetchFn);
      expect(body.website).toBe('https://spam.example');
      expect(body).not.toHaveProperty('company');
    });

    it('429 : « trop de messages », champs conservés', async () => {
      stubContactApi(429, { code: 'TOO_MANY_REQUESTS' });
      renderWithProviders(<LandingPage onLogin={() => {}} />);
      const section = document.getElementById('contact')!;
      fillContact(section);
      fireEvent.click(within(section).getByRole('button', { name: 'Envoyer' }));
      const alert = await within(section).findByRole('alert');
      expect(alert).toHaveTextContent('Trop de messages envoyés : réessayez plus tard.');
      expect(within(section).queryByRole('status')).not.toBeInTheDocument();
      expect(within(section).getByLabelText('Nom')).toHaveValue('Amina Haddad');
      expect(within(section).getByLabelText('Message')).toHaveValue('Bonjour');
      expect(within(section).getByRole('button', { name: 'Envoyer' })).toBeEnabled();
    });

    // Un cas par réponse : trois rendus de la page entière dans un même test dépassaient le délai sous charge.
    it.each(['503', 'network', '401'] as const)('%s : « envoi impossible », adresse du support en lien, aucune reconnexion', async (reply) => {
      const onUnauthorized = vi.fn();
      setUnauthorizedHandler(onUnauthorized);
      if (reply === 'network') vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (String(input).endsWith('/api/v1/contact') ? Promise.reject(new TypeError('Failed to fetch')) : new Response('{}', { status: 404 }))));
      else stubContactApi(Number(reply), { code: reply === '503' ? 'CONTACT_INDISPONIBLE' : 'UNAUTHORIZED' });
      renderWithProviders(<LandingPage onLogin={() => {}} />);
      const section = document.getElementById('contact')!;
      fillContact(section);
      fireEvent.click(within(section).getByRole('button', { name: 'Envoyer' }));
      const alert = await within(section).findByRole('alert');
      expect(alert).toHaveTextContent('Envoi impossible pour le moment. Écrivez directement à support.ida@algeriafinlab.dz');
      expect(within(alert).getByRole('link', { name: 'support.ida@algeriafinlab.dz' })).toHaveAttribute('href', 'mailto:support.ida@algeriafinlab.dz');
      expect(within(section).getByLabelText('E-mail professionnel')).toHaveValue('amina@exemple.dz');
      expect(onUnauthorized).not.toHaveBeenCalled();
    });

    it('400 : message refusé, champs conservés', async () => {
      stubContactApi(400, { code: 'VALIDATION' });
      renderWithProviders(<LandingPage onLogin={() => {}} />);
      const section = document.getElementById('contact')!;
      fillContact(section);
      fireEvent.click(within(section).getByRole('button', { name: 'Envoyer' }));
      expect(await within(section).findByRole('alert')).toHaveTextContent('Message refusé');
      expect(within(section).getByLabelText('Compagnie')).toHaveValue('SAA');
    });
  });

  it('pied de page : coordonnées du support et réseaux d’Algeria FinLab', () => {
    renderWithProviders(<LandingPage onLogin={() => {}} />);
    const footer = document.querySelector('footer')!;
    expect(within(footer).getByRole('link', { name: 'support.ida@algeriafinlab.dz' })).toHaveAttribute('href', 'mailto:support.ida@algeriafinlab.dz');
    expect(within(footer).getByRole('link', { name: '+213 20 07 09 74' })).toHaveAttribute('href', 'tel:+21320070974');
    expect(within(footer).getByRole('link', { name: 'LinkedIn' })).toHaveAttribute('href', 'https://www.linkedin.com/company/gie-algeria-finlab/posts/?feedView=all');
    expect(within(footer).getByRole('link', { name: 'Facebook' })).toHaveAttribute('href', 'https://www.facebook.com/share/1XxfVPnw3z/');
    expect(within(footer).getByRole('link', { name: 'algeriafinlab.dz' })).toHaveAttribute('href', 'https://algeriafinlab.dz/');
    // Aucun lien mort (« # » seul) sur la page
    expect([...document.querySelectorAll('a')].filter((a) => a.getAttribute('href') === '#')).toEqual([]);
  });

  it('chemins publics : « / » et « /accueil » seulement', () => {
    expect(isLandingPath('/')).toBe(true);
    expect(isLandingPath('/accueil')).toBe(true);
    expect(isLandingPath('/cockpit')).toBe(false);
    expect(isLandingPath('/auth/callback')).toBe(false);
  });
});
