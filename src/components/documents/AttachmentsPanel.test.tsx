import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import { DocumentView, MeResponse } from '@/lib/types';
import { AttachmentsPanel } from './AttachmentsPanel';

const ME_WITH_INSERT: MeResponse = {
  user: { id: 'dev-correspondant', name: 'Correspondant IDA (dev)', email: 'correspondant@compagnie.dz' },
  role: 'CORRESPONDANT_IDA',
  privileges: ['insert'],
};

const ME_WITHOUT_INSERT: MeResponse = {
  user: { id: 'dev-auditeur', name: 'Auditeur CSA (dev)', email: 'auditeur@csa.dz' },
  role: 'AUDITEUR_CSA',
  privileges: [],
};

function doc(overrides: Partial<DocumentView> = {}): DocumentView {
  return {
    id: 'd-1',
    filename: 'annexe2-recours-r-1.pdf',
    contentType: 'application/pdf',
    sizeBytes: 204_800,
    uploadedBy: 'correspondant@compagnie.dz',
    uploadedAt: new Date('2026-10-18T09:00:00.000Z').toISOString(),
    url: 'https://storage.example/documents/d-1?sig=abc',
    ...overrides,
  };
}

/**
 * Écran AttachmentsPanel — composant transverse (QUESTIONS_UAR.md §9, décision
 * Product Owner 2026-10-18) utilisé par `/exchanges` (écran 4) et
 * `/commission` (écran 7). Ces tests couvrent le composant isolément, avec
 * `recoursId` (le cas `commissionCaseId` suit exactement le même chemin
 * côté `GET /documents`, seul le nom du paramètre de requête change).
 */
describe('AttachmentsPanel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('affiche la liste des pièces jointes avec déposant et date', async () => {
    mockFetchRouter((pathname, url) => {
      if (pathname === '/api/v1/me') return ME_WITH_INSERT;
      if (pathname === '/api/v1/documents' && url.searchParams.get('recoursId') === 'r-1') return [doc()];
      return undefined;
    });
    renderWithProviders(<AttachmentsPanel recoursId="r-1" />);

    await waitFor(() => expect(screen.getByText('annexe2-recours-r-1.pdf')).toBeInTheDocument());
    expect(screen.getByText(/correspondant@compagnie\.dz/)).toBeInTheDocument();
    const link = screen.getByText('annexe2-recours-r-1.pdf').closest('a');
    expect(link).toHaveAttribute('href', 'https://storage.example/documents/d-1?sig=abc');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('SEC-10 : route API authentifiée → téléchargement avec le jeton (fetch + Blob), jamais un simple lien', async () => {
    const saved: { name: string; href: string }[] = [];
    URL.createObjectURL = () => 'blob:http://localhost/doc-1';
    URL.revokeObjectURL = () => undefined;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push({ name: this.download, href: this.href });
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.pathname === '/api/v1/me') return new Response(JSON.stringify(ME_WITH_INSERT), { status: 200 });
      if (url.pathname === '/api/v1/documents') return new Response(JSON.stringify([doc({ url: '/api/v1/documents/d-1/download' })]), { status: 200 });
      if (url.pathname === '/api/v1/documents/d-1/download') return new Response(new Blob(['%PDF-1.7'], { type: 'application/pdf' }), { status: 200 });
      return new Response(JSON.stringify({ code: 'NOT_FOUND', message: 'Non mocké' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<AttachmentsPanel recoursId="r-1" />);

    const button = await screen.findByRole('button', { name: 'Télécharger annexe2-recours-r-1.pdf' });
    expect(screen.getByText('annexe2-recours-r-1.pdf').closest('a')).toBeNull();
    fireEvent.click(button);

    await waitFor(() => expect(saved).toEqual([{ name: 'annexe2-recours-r-1.pdf', href: 'blob:http://localhost/doc-1' }]));
    const call = fetchMock.mock.calls.find(([input]) => String(input).includes('/documents/d-1/download'));
    expect(call).toBeDefined();
    expect(call![1]?.method).toBe('GET');
    click.mockRestore();
  });

  // Retour client 2026-11-12 : l'icône « œil » ouvre la pièce dans un nouvel onglet pour la consulter.
  it('consulter : ouvre un onglet puis y affiche la pièce récupérée avec le jeton, retypée au format déclaré', async () => {
    const tab = { opener: {} as unknown, closed: false, close: vi.fn(), location: { href: '' } };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    let blobType = '';
    URL.createObjectURL = (b: Blob | MediaSource) => {
      blobType = (b as Blob).type;
      return 'blob:http://localhost/view-1';
    };
    URL.revokeObjectURL = () => undefined;
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_WITH_INSERT;
      if (pathname === '/api/v1/documents') return [doc({ url: '/api/v1/documents/d-1/download' })];
      if (pathname === '/api/v1/documents/d-1/download') return new Blob(['%PDF-1.7']);
      return undefined;
    });
    renderWithProviders(<AttachmentsPanel recoursId="r-1" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Consulter annexe2-recours-r-1.pdf' }));
    expect(open).toHaveBeenCalledWith('', '_blank');
    await waitFor(() => expect(tab.location.href).toBe('blob:http://localhost/view-1'));
    expect(blobType).toBe('application/pdf');
    expect(tab.opener).toBeNull();
    open.mockRestore();
  });

  it('SEC-10 : téléchargement refusé (404 hors périmètre) → toast d’erreur, aucun fichier enregistré', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_WITH_INSERT;
      if (pathname === '/api/v1/documents') return [doc({ url: '/api/v1/documents/d-1/download' })];
      return undefined;
    });
    renderWithProviders(<AttachmentsPanel recoursId="r-1" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Télécharger annexe2-recours-r-1.pdf' }));
    expect(await screen.findByText('Non mocké: /api/v1/documents/d-1/download')).toBeInTheDocument();
    expect(click).not.toHaveBeenCalled();
    click.mockRestore();
  });

  it.each(['javascript:alert(document.domain)', 'data:text/html,<script>alert(1)</script>', 'http://evil.example/x.pdf', 'vbscript:msgbox(1)'])(
    'SEC-50 : une URL %s n’est jamais rendue en lien',
    async (url) => {
      mockFetchRouter((pathname) => {
        if (pathname === '/api/v1/me') return ME_WITH_INSERT;
        if (pathname === '/api/v1/documents') return [doc({ url })];
        return undefined;
      });
      renderWithProviders(<AttachmentsPanel recoursId="r-1" />);

      const name = await screen.findByText('annexe2-recours-r-1.pdf');
      expect(name.closest('a')).toBeNull();
      expect(document.querySelector('a[href^="javascript:"], a[href^="data:"], a[href^="vbscript:"]')).toBeNull();
    },
  );

  it('affiche un état vide explicite quand aucune pièce jointe n’existe', async () => {
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_WITH_INSERT;
      if (pathname === '/api/v1/documents') return [];
      return undefined;
    });
    renderWithProviders(<AttachmentsPanel recoursId="r-1" />);

    await waitFor(() => expect(screen.getByText('Aucune pièce jointe.')).toBeInTheDocument());
  });

  it("masque le contrôle de dépôt pour un utilisateur sans le privilège 'insert'", async () => {
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_WITHOUT_INSERT;
      if (pathname === '/api/v1/documents') return [doc()];
      return undefined;
    });
    renderWithProviders(<AttachmentsPanel recoursId="r-1" />);

    await waitFor(() => expect(screen.getByText('annexe2-recours-r-1.pdf')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Déposer la pièce' })).not.toBeInTheDocument();
  });

  it('un dépôt réussi rafraîchit la liste avec la nouvelle pièce', async () => {
    let listCallCount = 0;
    const newDoc = doc({ id: 'd-2', filename: 'annexe3-opposition.pdf' });
    mockFetchRouter((pathname, url) => {
      if (pathname === '/api/v1/me') return ME_WITH_INSERT;
      if (pathname === '/api/v1/documents' && url.searchParams.get('recoursId') === 'r-1') {
        listCallCount += 1;
        return listCallCount === 1 ? [doc()] : [doc(), newDoc];
      }
      if (pathname === '/api/v1/documents/upload') return newDoc;
      return undefined;
    });
    renderWithProviders(<AttachmentsPanel recoursId="r-1" />);

    await waitFor(() => expect(screen.getByText('annexe2-recours-r-1.pdf')).toBeInTheDocument());

    // Retour client 2026-11-05 : catégorie désormais obligatoire pour une pièce de Recours
    // (même règle que pour un Claim) — le bouton de dépôt reste désactivé tant qu'elle est vide.
    fireEvent.change(screen.getByLabelText('Catégorie de la pièce'), { target: { value: 'PV_POLICE_GENDARMERIE' } });
    const file = new File(['contenu'], 'annexe3-opposition.pdf', { type: 'application/pdf' });
    const input = screen.getByLabelText(/Ajouter une pièce/);
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Déposer la pièce' }));

    await waitFor(() => expect(screen.getByText('annexe3-opposition.pdf')).toBeInTheDocument());
  });

  it('une erreur 400/403 au dépôt affiche un toast d’erreur sans planter', async () => {
    mockFetchRouter((pathname, url) => {
      if (pathname === '/api/v1/me') return ME_WITH_INSERT;
      if (pathname === '/api/v1/documents' && url.searchParams.get('recoursId') === 'r-1') return [doc()];
      return undefined;
    });
    // Remplace le routeur par défaut pour simuler une 403 sur l'upload précisément.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(typeof input === 'string' ? input : input.toString());
        if (url.pathname === '/api/v1/me') return new Response(JSON.stringify(ME_WITH_INSERT), { status: 200, headers: { 'Content-Type': 'application/json' } });
        if (url.pathname === '/api/v1/documents') return new Response(JSON.stringify([doc()]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        if (url.pathname === '/api/v1/documents/upload') {
          return new Response(JSON.stringify({ code: 'FORBIDDEN', message: "Vous n'êtes pas partie à ce dossier." }), { status: 403, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response(JSON.stringify({ code: 'NOT_FOUND', message: 'Non mocké' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
      }),
    );
    renderWithProviders(<AttachmentsPanel recoursId="r-1" />);

    await waitFor(() => expect(screen.getByText('annexe2-recours-r-1.pdf')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Catégorie de la pièce'), { target: { value: 'AUTRE' } });
    const file = new File(['contenu'], 'virus.exe', { type: 'application/octet-stream' });
    const input = screen.getByLabelText(/Ajouter une pièce/);
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Déposer la pièce' }));

    await waitFor(() => expect(screen.getByText("Vous n'êtes pas partie à ce dossier.")).toBeInTheDocument());
    // Toujours affichée, pas de plantage du composant après l'échec.
    expect(screen.getByText('annexe2-recours-r-1.pdf')).toBeInTheDocument();
  });

  it('Annexe 5 (décision PO 2026-10-26) : le bouton n’apparaît que pour la catégorie Témoignage, télécharge un PDF authentifié', async () => {
    const saved: { name: string; href: string }[] = [];
    URL.createObjectURL = () => 'blob:http://localhost/annexe-5';
    URL.revokeObjectURL = () => undefined;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push({ name: this.download, href: this.href });
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.pathname === '/api/v1/me') return new Response(JSON.stringify(ME_WITH_INSERT), { status: 200 });
      if (url.pathname === '/api/v1/documents') return new Response(JSON.stringify([]), { status: 200 });
      if (url.pathname === '/api/v1/claims/clm-1/annexe/5') return new Response(new Blob(['%PDF-1.7'], { type: 'application/pdf' }), { status: 200 });
      return new Response(JSON.stringify({ code: 'NOT_FOUND', message: 'Non mocké' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<AttachmentsPanel claimId="clm-1" />);

    expect(screen.queryByRole('button', { name: 'Télécharger le modèle d’attestation de témoignage' })).not.toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText('Catégorie de la pièce'), { target: { value: 'TEMOIGNAGE' } });
    const button = screen.getByRole('button', { name: 'Télécharger le modèle d’attestation de témoignage' });
    fireEvent.click(button);

    await waitFor(() => expect(saved).toEqual([{ name: 'Annexe-5-temoignage.pdf', href: 'blob:http://localhost/annexe-5' }]));
    click.mockRestore();
  });

  // Retour client 2026-11-05 : liste déroulante de type de pièce, désormais aussi pour un
  // Recours (jusqu'ici réservée au Claim, décision Product Owner 2026-10-25) — remplace les
  // anciens libellés « Annexe 2/3/4 ». Le dépôt reste bloqué tant qu'aucune catégorie n'est choisie.
  it('demande une catégorie pour une pièce de Recours, l’envoie à l’upload, et masque le raccourci Annexe 5 (propre au Claim)', async () => {
    let uploadBody: FormData | null = null;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.pathname === '/api/v1/me') return new Response(JSON.stringify(ME_WITH_INSERT), { status: 200 });
      if (url.pathname === '/api/v1/documents' && url.searchParams.get('recoursId') === 'r-1') return new Response(JSON.stringify([]), { status: 200 });
      if (url.pathname === '/api/v1/documents/upload') {
        uploadBody = init?.body as FormData;
        return new Response(JSON.stringify(doc({ id: 'd-permis' })), { status: 201 });
      }
      return new Response(JSON.stringify({ code: 'NOT_FOUND', message: 'Non mocké' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<AttachmentsPanel recoursId="r-1" />);

    await waitFor(() => expect(screen.getByText('Aucune pièce jointe.')).toBeInTheDocument());

    const categorySelect = screen.getByLabelText('Catégorie de la pièce');
    const file = new File(['contenu'], 'permis.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText(/Ajouter une pièce/), { target: { files: [file] } });

    // Sans catégorie choisie : le bouton reste désactivé et gris, aucun appel réseau.
    expect(screen.getByRole('button', { name: 'Déposer la pièce' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Déposer la pièce' })).toHaveClass('tag', 'a');
    // Aucun raccourci Annexe 5 ici (propre au Claim, voir `claimId` dans AttachmentsPanel.tsx).
    expect(screen.queryByRole('button', { name: 'Télécharger le modèle d’attestation de témoignage' })).not.toBeInTheDocument();

    fireEvent.change(categorySelect, { target: { value: 'PERMIS' } });
    expect(screen.getByRole('button', { name: 'Déposer la pièce' })).not.toBeDisabled();
    // Retour client 2026-11-10 : catégorie + fichier choisis → le bouton change de couleur (plein, primaire).
    expect(screen.getByRole('button', { name: 'Déposer la pièce' })).toHaveClass('pri', 'af-upload-ready');
    fireEvent.click(screen.getByRole('button', { name: 'Déposer la pièce' }));

    await waitFor(() => expect(uploadBody).not.toBeNull());
    expect(uploadBody!.get('recoursId')).toBe('r-1');
    expect(uploadBody!.get('category')).toBe('PERMIS');
  });

  // Maquette client 2026-11-17 : zone de dépôt (glisser-déposer + « Parcourir »), fichiers choisis listés avant
  // l'envoi (retirables), limites réelles du serveur (15 Mo Recours/Commission, 5 Mo pièce de preuve d'un Claim).
  it('zone de dépôt : un fichier glissé est listé « Prêt à déposer », retirable, puis déposé avec la catégorie', async () => {
    const uploads: FormData[] = [];
    let resolveUpload: (() => void) | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.pathname === '/api/v1/me') return new Response(JSON.stringify(ME_WITH_INSERT), { status: 200 });
      if (url.pathname === '/api/v1/documents') return new Response(JSON.stringify([]), { status: 200 });
      if (url.pathname === '/api/v1/documents/upload') {
        uploads.push(init?.body as FormData);
        await new Promise<void>((resolve) => (resolveUpload = resolve));
        return new Response(JSON.stringify(doc({ id: 'd-new' })), { status: 201 });
      }
      return new Response(JSON.stringify({ code: 'NOT_FOUND', message: 'Non mocké' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<AttachmentsPanel recoursId="r-1" />);

    expect(await screen.findByText('PDF, JPEG, PNG, WEBP · 15 Mo max par fichier')).toBeInTheDocument();
    const zone = screen.getByText('Glissez vos fichiers ici').closest('.att-drop') as HTMLElement;
    const keep = new File(['%PDF'], 'constat.pdf', { type: 'application/pdf' });
    const drop = new File(['png'], 'photo.png', { type: 'image/png' });
    fireEvent.drop(zone, { dataTransfer: { files: [keep, drop] } });

    expect(screen.getByText('constat.pdf')).toBeInTheDocument();
    expect(screen.getAllByText(/Prêt à déposer/)).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Retirer photo.png' }));
    expect(screen.queryByRole('button', { name: 'Retirer photo.png' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Catégorie de la pièce'), { target: { value: 'CONSTAT_AMIABLE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Déposer la pièce' }));

    // Pendant l'envoi : état « Dépôt en cours » sur la ligne du fichier, zone de dépôt désactivée.
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Dépôt en cours…'));
    expect(screen.getByLabelText(/Ajouter une pièce/)).toBeDisabled();
    resolveUpload?.();
    await waitFor(() => expect(uploads).toHaveLength(1));
    expect((uploads[0].get('file') as File).name).toBe('constat.pdf');
    expect(uploads[0].get('category')).toBe('CONSTAT_AMIABLE');
  });

  it('envoi multiple interrompu : les fichiers déjà déposés sortent de la sélection, l’erreur reste sur le fichier en échec', async () => {
    const sentNames: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(typeof input === 'string' ? input : input.toString());
        if (url.pathname === '/api/v1/me') return new Response(JSON.stringify(ME_WITH_INSERT), { status: 200 });
        if (url.pathname === '/api/v1/documents') return new Response(JSON.stringify([]), { status: 200 });
        if (url.pathname === '/api/v1/documents/upload') {
          const name = ((init?.body as FormData).get('file') as File).name;
          sentNames.push(name);
          if (name === 'b.pdf') return new Response(JSON.stringify({ code: 'VALIDATION', message: 'Signature du fichier refusée.' }), { status: 400 });
          return new Response(JSON.stringify(doc({ id: `d-${name}`, filename: name })), { status: 201 });
        }
        return new Response(JSON.stringify({ code: 'NOT_FOUND', message: 'Non mocké' }), { status: 404 });
      }),
    );
    renderWithProviders(<AttachmentsPanel recoursId="r-1" />);

    await screen.findByText('Aucune pièce jointe.');
    const files = ['a.pdf', 'b.pdf', 'c.pdf'].map((n) => new File(['%PDF'], n, { type: 'application/pdf' }));
    fireEvent.change(screen.getByLabelText(/Ajouter une pièce/), { target: { files } });
    fireEvent.change(screen.getByLabelText('Catégorie de la pièce'), { target: { value: 'AUTRE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Déposer la pièce' }));

    // a.pdf déposé, b.pdf refusé, c.pdf jamais envoyé.
    await waitFor(() => expect(screen.getByText(/Échec du dépôt : Signature du fichier refusée\./)).toBeInTheDocument());
    expect(sentNames).toEqual(['a.pdf', 'b.pdf']);
    expect(screen.queryByRole('button', { name: 'Retirer a.pdf' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retirer b.pdf' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retirer c.pdf' })).toBeInTheDocument();
    expect(screen.getByText(/Échec du dépôt/).closest('li')).toHaveTextContent('b.pdf');

    // Nouvel essai sans b.pdf : seul c.pdf part — a.pdf n'est jamais redéposé.
    fireEvent.click(screen.getByRole('button', { name: 'Retirer b.pdf' }));
    expect(screen.queryByText(/Échec du dépôt/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Déposer la pièce' }));
    await waitFor(() => expect(sentNames).toEqual(['a.pdf', 'b.pdf', 'c.pdf']));
  });

  it('pièce de preuve d’un Claim : limite affichée de 5 Mo', async () => {
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_WITH_INSERT;
      if (pathname === '/api/v1/documents') return [];
      return undefined;
    });
    renderWithProviders(<AttachmentsPanel claimId="clm-1" />);

    expect(await screen.findByText('PDF, JPEG, PNG, WEBP · 5 Mo max par fichier')).toBeInTheDocument();
  });
});
