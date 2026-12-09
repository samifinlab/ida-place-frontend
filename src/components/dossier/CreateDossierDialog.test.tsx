import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClaimColumnDef, MeResponse } from '@/lib/types';
import { renderWithProviders } from '@/test/render';
import { CreateDossierDialog } from './CreateDossierDialog';
import { isValidDzPhone, isValidFormDate, normalizeDzPhone, stepIssues } from './create-dossier-rules';

/**
 * « Créer un dossier » (retour client 2026-11-11) : saisie en plusieurs étapes, envoyée comme UNE
 * ligne du modèle d'import à `POST /claims/import` — mêmes règles serveur qu'un import Excel.
 * Retour client 2026-11-12 : heure, wilaya/commune et listes, libellés sans A/B, contrôles à chaque
 * étape avec message sous le champ, vérification par sections avec « Modifier ».
 * Retour client 26/11 : champs retirés (et jamais envoyés), territoire « ETRANGER » sans wilaya ni commune,
 * agence B en deux listes (compagnie puis agence), « Montant réclamé », plus aucune alerte d'éligibilité.
 */

const CORRESPONDANT: MeResponse = { user: { id: 'u-c', name: 'Corr CAAT', email: 'c@caat.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['import', 'insert'], company: 'CAAT' };
/** Q4, avis expert 30/11 : compte « Agence » CAAT AG-31-01 (accident entre deux agences de sa compagnie ; retour client 01/12 : dossier IDA ordinaire). */
const AGENCE_ORAN: MeResponse = { user: { id: 'u-a', name: 'Agence Oran', email: 'a@caat.dz' }, role: 'AGENCE', privileges: ['import', 'insert'], company: 'CAAT', agency: 'AG-31-01' };

const col = (index: number, key: string, label: string, type: string, extra: Partial<ClaimColumnDef> = {}): ClaimColumnDef => ({ index, key, label, group: 'IDENTIFICATION', type, ...extra });
/** Le modèle (`columns/v2`) garde ses colonnes : le formulaire n'en propose qu'une partie. */
const COLUMNS: ClaimColumnDef[] = [
  col(1, 'numEconstat', 'N° e-constat', 'string'),
  col(2, 'dateDeclaration', 'Date de déclaration', 'date'),
  col(3, 'canalDeclaration', 'Canal de déclaration', 'enum', { enumValues: ['AGENCE', 'E_CONSTAT'] }),
  col(4, 'nombreVehicules', 'Nombre de véhicules impliqués', 'number'),
  col(5, 'territoire', 'Territoire', 'enum', { enumValues: ['ALGERIE', 'ETRANGER'] }),
  col(6, 'wilaya', 'Wilaya', 'string'),
  col(7, 'commune', 'Commune', 'string'),
  col(8, 'dateAccident', "Date de l'accident", 'date'),
  col(9, 'heureAccident', "Heure de l'accident", 'string'),
  col(10, 'lieuAccident', "Lieu de l'accident", 'string'),
  col(11, 'gpsLat', 'GPS latitude', 'number'),
  col(12, 'gpsLng', 'GPS longitude', 'number'),
  col(13, 'compagnieA', 'Compagnie A (code)', 'string'),
  col(14, 'numAttestationA', 'N° attestation A', 'string'),
  col(15, 'validiteADebut', 'Validité A début', 'date'),
  col(16, 'validiteAFin', 'Validité A fin', 'date'),
  col(17, 'garantieA', 'Garantie A', 'string'),
  col(18, 'conducteurAEstAssure', 'Conducteur A = assuré', 'boolean'),
  col(19, 'immatriculationA', 'Immatriculation A', 'string'),
  col(20, 'compagnieB', 'Agence B (code agence ou COMPAGNIE/AGENCE)', 'string'),
  col(21, 'numAttestationB', 'N° attestation B', 'string'),
  col(22, 'validiteBDebut', 'Validité B début', 'date'),
  col(23, 'validiteBFin', 'Validité B fin', 'date'),
  col(24, 'conducteurBEstAssure', 'Conducteur B = assuré', 'boolean'),
  col(25, 'immatriculationB', 'Immatriculation B', 'string'),
  col(26, 'circonstancesA', 'Circonstances A', 'circonstances'),
  col(27, 'montantEstime', 'Montant estimé (DA)', 'number'),
  col(28, 'montantExpertise', 'Montant expertisé (DA)', 'number'),
  col(29, 'dateExpertise', 'Date d’expertise', 'date'),
  col(30, 'expertDesigne', 'Expert désigné', 'string'),
  col(31, 'constatAmiableSigneDeuxParties', 'Constat amiable signé par les deux parties', 'boolean'),
  col(32, 'responsabiliteDeclareeA', 'Responsabilité déclarée A (%)', 'number'),
  col(33, 'responsabiliteDeclareeB', 'Responsabilité déclarée B (%)', 'number'),
  col(34, 'exclusions', 'Exclusions', 'string[]'),
  col(35, 'dommagesCorporelsDeclares', 'Dommages corporels déclarés', 'boolean'),
  col(36, 'baremeVersion', 'Version du barème', 'string'),
  col(37, 'baremeCode', 'Code barème Art. 14', 'string'),
  col(38, 'piecesFournies', 'Pièces fournies', 'string[]'),
  col(39, 'dateDemandeRecours', 'Date demande de recours', 'date'),
  col(40, 'observationsIda', 'Observations IDA', 'string'),
  col(42, 'numPoliceA', 'N° police A', 'string'),
  col(43, 'numPoliceB', 'N° police B', 'string'),
  col(44, 'assureAIdentite', 'Identité assuré A', 'string'),
  col(45, 'assureBIdentite', 'Identité assuré B', 'string'),
  col(46, 'telephoneAssureA', 'Téléphone assuré A', 'string'),
  col(47, 'circonstancesB', 'Circonstances B', 'circonstances'),
  col(48, 'vehiculeAImmobilise', 'Véhicule A immobilisé', 'boolean', { group: 'BAREME_ART14' }),
  col(50, 'vehiculeBImmobilise', 'Véhicule B immobilisé', 'boolean', { group: 'BAREME_ART14' }),
  col(51, 'garantieB', 'Garantie B', 'string', { group: 'BAREME_ART14' }),
  col(52, 'vehicleCategoryA', 'Catégorie véhicule A', 'string', { group: 'BAREME_ART14' }),
  col(53, 'vehicleCategoryB', 'Catégorie véhicule B', 'string', { group: 'BAREME_ART14' }),
];
/** Cellule (base 0) de la ligne envoyée pour une clé du modèle. */
const cellOf = (key: string) => COLUMNS.find((c) => c.key === key)!.index - 1;
/** Champs retirés du formulaire le 26/11 : jamais affichés, jamais envoyés. */
const REMOVED = [
  'numEconstat',
  'canalDeclaration',
  'gpsLat',
  'gpsLng',
  'telephoneAssureA',
  'garantieA',
  'garantieB',
  'conducteurAEstAssure',
  'conducteurBEstAssure',
  'vehiculeAImmobilise',
  'vehiculeBImmobilise',
  'vehicleCategoryA',
  'vehicleCategoryB',
  'circonstancesA',
  'circonstancesB',
  'montantEstime',
  'expertDesigne',
  'constatAmiableSigneDeuxParties',
  'baremeVersion',
  'baremeCode',
  'exclusions',
  'piecesFournies',
  'dateDemandeRecours',
  'observationsIda',
  'dateExpertise',
];

/** jsdom : `File.text()` n'est pas garanti — lecture par FileReader (même méthode que les autres tests). */
function readFile(file: Blob): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(file);
  });
}

/** Retour client 29/11 : réponse de `POST /claims/adverse-check` (absente : 404, la vérification laisse passer). */
type AdverseOpt = { existing: unknown } | 'down';

function mockApi(report: unknown, opts: { hangImport?: boolean; agenciesDown?: boolean; adverse?: AdverseOpt; adverseChecks?: unknown[]; me?: MeResponse; ownAgencies?: boolean; regional?: boolean } = {}) {
  const uploads: { query: string; fileName: string; csv: string }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      if (url.pathname === '/api/v1/me') return json(opts.me ?? CORRESPONDANT);
      if (url.pathname === '/api/v1/claims/import/columns/v2') return json(COLUMNS);
      if (url.pathname === '/api/v1/referential/wilayas') return json([{ code: '09', name: 'Blida' }, { code: '16', name: 'Alger' }]);
      if (url.pathname === '/api/v1/referential/wilayas/16/communes') return json([{ code: '1601', name: 'Alger Centre' }, { code: '1602', name: "Sidi M'Hamed" }]);
      if (url.pathname === '/api/v1/referential/companies')
        return json({
          page: 1,
          total: 5,
          items: [
            { id: 'co-caat', code: 'CAAT', name: 'Compagnie Algérienne des Assurances', status: 'ACTIF' },
            { id: 'co-saa', code: 'SAA', name: 'Société Nationale d’Assurance', status: 'ACTIF' },
            { id: 'co-caar', code: 'CAAR', name: 'Compagnie Algérienne d’Assurance et de Réassurance', status: 'ACTIF' },
            { id: 'co-trust', code: 'TRUST', name: 'Trust Algeria', status: 'ACTIF' },
            { id: 'co-old', code: 'OLD', name: 'Compagnie suspendue', status: 'SUSPENDU' },
          ],
        });
      if (url.pathname === '/api/v1/referential/agencies/adverses') {
        if (opts.agenciesDown) return json({ code: 'INTERNAL', message: 'indisponible' }, 500);
        return json([
          { company: 'CAAR', companyName: 'Compagnie Algérienne d’Assurance et de Réassurance', code: 'CAAR-01', name: 'CAAR Blida', wilaya: '09' },
          { company: 'SAA', companyName: 'Société Nationale d’Assurance', code: '1101', name: 'EL KHETTABI', wilaya: '16' },
          { company: 'SAA', companyName: 'Société Nationale d’Assurance', code: '1105', name: 'BEN MHIDI', wilaya: '16' },
          // Retour client 01/12 : Directions régionales (`type: 'DR'`) proposées comme les agences.
          ...(opts.regional ? [{ company: 'SAA', companyName: 'Société Nationale d’Assurance', code: '160', name: 'SAA Succursale Est', wilaya: '25', type: 'DR' }] : []),
          // Q4 : autres entités de sa propre compagnie (l'agence déclarante elle-même est écartée aussi côté écran ; une
          // DG, que le serveur n'envoie jamais, est écartée par précaution).
          ...(opts.ownAgencies
            ? [
                { company: 'CAAT', companyName: 'Compagnie Algérienne des Assurances', code: 'AG-31-01', name: 'CAAT Oran Centre', wilaya: '31', type: 'AG' },
                { company: 'CAAT', companyName: 'Compagnie Algérienne des Assurances', code: 'AG-16-02', name: 'CAAT Alger Est', wilaya: '16', type: 'AG' },
                { company: 'CAAT', companyName: 'Compagnie Algérienne des Assurances', code: '100', name: 'Succursale Alger', wilaya: '16', type: 'DR' },
                { company: 'CAAT', companyName: 'Compagnie Algérienne des Assurances', code: '000', name: 'CAAT Direction générale', wilaya: '16', type: 'DG' },
              ]
            : []),
        ]);
      }
      if (url.pathname === '/api/v1/claims/adverse-check' && init?.method === 'POST' && opts.adverse) {
        opts.adverseChecks?.push(JSON.parse(String(init.body)));
        if (opts.adverse === 'down') return json({ code: 'INTERNAL', message: 'indisponible' }, 500);
        return json(opts.adverse);
      }
      if (url.pathname === '/api/v1/claims/import' && init?.method === 'POST' && opts.hangImport) return new Promise<Response>(() => undefined);
      if (url.pathname === '/api/v1/claims/import' && init?.method === 'POST') {
        const file = (init.body as FormData).get('file') as File;
        uploads.push({ query: url.search, fileName: file.name, csv: await readFile(file) });
        return json(report);
      }
      return json({ code: 'NOT_FOUND', message: `Non mocké: ${url.pathname}` }, 404);
    }),
  );
  return uploads;
}

const CREATED = {
  fileName: 'saisie-manuelle.csv',
  importedAt: '2026-11-11T10:00:00Z',
  totalRows: 1,
  eligibleCount: 1,
  ineligibleCount: 0,
  rejectedCount: 0,
  company: 'CAAT',
  warnings: [],
  rows: [{ rowNumber: 1, verdict: 'ELIGIBLE_IDA', reasons: [], data: {}, claimId: 'clm-new' }],
};

type Dialog = HTMLElement;
type User = ReturnType<typeof userEvent.setup>;
const next = (d: Dialog) => within(d).getByRole('button', { name: /^(Suivant|Revenir à la vérification)$/ });
const set = (d: Dialog, label: string | RegExp, value: string) => fireEvent.change(within(d).getByLabelText(label), { target: { value } });
const companySelect = (d: Dialog) => within(d).getByLabelText(/Compagnie de l.assureur adverse/);
const agencyBox = (d: Dialog) => within(d).getByRole('combobox', { name: /Agence de l.assureur adverse/ });

/** Cellules de la ligne envoyée. */
function sentCells(csv: string): string[] {
  const [, row] = csv.split('\r\n');
  return row.split(';').map((c) => c.replace(/^"|"$/g, ''));
}

async function fillAccident(d: Dialog) {
  await within(d).findByLabelText(/Date de l.accident/);
  set(d, /Date de l.accident/, '2026-11-05');
}

async function chooseCompanyB(d: Dialog, user: User, code: string) {
  await within(companySelect(d)).findByRole('option', { name: new RegExp(`^${code} · `) });
  await user.selectOptions(companySelect(d), code);
}

/** Agence B : la compagnie dans la première liste, puis l'agence dans la seconde (retour client 26/11). */
async function pickAgencyB(d: Dialog, user: User, code = 'SAA', agency = 'EL KHETTABI') {
  await chooseCompanyB(d, user, code);
  await waitFor(() => expect(agencyBox(d)).toBeEnabled());
  await user.type(agencyBox(d), agency.toLowerCase());
  await user.click(await screen.findByRole('option', { name: new RegExp(`^${agency} \\(`) }));
}

async function fillPartyB(d: Dialog, user: User) {
  await pickAgencyB(d, user);
  set(d, /Nom et prénom ou raison sociale/, 'Karim Adverse');
  set(d, /Immatriculation du véhicule/, '54321 214 31');
  set(d, /N° de police/, 'POL-B-1');
}

function fillPartyA(d: Dialog) {
  set(d, /Nom et prénom ou raison sociale/, 'Sami Hamaizi');
  set(d, /N° de police/, 'POL-145');
  set(d, /Début de validité/, '2026-01-01');
  set(d, /Fin de validité/, '2026-12-31');
  set(d, /Immatriculation du véhicule/, '12345 116 16');
}

function fillDamages(d: Dialog) {
  set(d, /Montant réclamé/, '151500');
  set(d, /Responsabilité de votre assuré/, '0');
  set(d, /Responsabilité de la partie adverse/, '100');
}

async function openDialog() {
  const d = await screen.findByRole('dialog', { name: 'Créer un dossier' });
  await within(d).findByLabelText(/Date de l.accident/);
  return d;
}

describe('CreateDossierDialog — saisie d’un dossier sans fichier Excel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it('parcours complet : champs du 26/11, deux listes pour l’agence B, aucune alerte d’éligibilité, ligne du modèle envoyée', async () => {
    const uploads = mockApi(CREATED);
    const onOpenClaim = vi.fn();
    renderWithProviders(<CreateDossierDialog open onClose={() => undefined} onOpenClaim={onOpenClaim} />);
    const user = userEvent.setup();
    const d = await openDialog();

    // Étape 1 — Accident : n° e-constat, canal et GPS retirés ; « Dommages corporels déclarés » y arrive.
    for (const gone of [/N° e-constat/, /Canal de déclaration/, /GPS latitude/, /GPS longitude/]) expect(within(d).queryByLabelText(gone)).not.toBeInTheDocument();
    expect(within(d).getByLabelText('Dommages corporels déclarés')).toBeInTheDocument();
    // Plus d'icône « i » ni de mention « hors IDA » (retour client 26/11).
    expect(within(d).queryByRole('button', { name: /^Information/ })).not.toBeInTheDocument();
    expect(d).not.toHaveTextContent(/hors IDA/);
    // Dates futures non sélectionnables dans le calendrier.
    expect(within(d).getByLabelText(/Date de l.accident/)).toHaveAttribute('max', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    // « Suivant » sur une étape vide : message sous le seul champ obligatoire.
    await user.click(next(d));
    expect(within(d).getAllByText('Ce champ est obligatoire.')).toHaveLength(1);
    expect(within(d).getByLabelText(/Date de l.accident/)).toHaveAttribute('aria-invalid', 'true');
    // Compagnie A : jamais saisie (imposée par le jeton, SEC-02).
    expect(within(d).queryByLabelText(/Compagnie A/)).not.toBeInTheDocument();

    await fillAccident(d);
    // Ni le nombre de véhicules ≠ 2, ni la déclaration tardive, ni les dommages corporels ne sont signalés.
    set(d, /Date de déclaration/, '2026-11-20');
    set(d, /Nombre de véhicules/, '3');
    await user.selectOptions(within(d).getByLabelText('Dommages corporels déclarés'), 'oui');
    expect(within(d).getByLabelText(/Heure de l.accident/)).toHaveAttribute('type', 'time');
    set(d, /Heure de l.accident/, '10:30');
    set(d, 'Territoire', 'ALGERIE');
    expect(within(d).getByLabelText('Commune')).toBeDisabled();
    await user.type(within(d).getByLabelText('Wilaya'), 'alg');
    await user.click(await screen.findByRole('option', { name: '16 · Alger' }));
    await user.type(await within(d).findByRole('combobox', { name: 'Commune' }), 'centre');
    await user.click(await screen.findByRole('option', { name: 'Alger Centre' }));
    expect(d.querySelector('.cd-msg-warn')).toBeNull();
    await user.click(next(d));

    // Étape 2 — Votre assuré : téléphone, garantie, conducteur, véhicule immobilisé, catégorie, circonstances retirés.
    expect(within(d).queryByText('Identité assuré A')).not.toBeInTheDocument();
    for (const gone of [/Téléphone/, /Garantie/, /conducteur/i, /immobilisé/, /Catégorie/, /Circonstances/]) expect(within(d).queryByLabelText(gone)).not.toBeInTheDocument();
    fillPartyA(d);
    await user.click(next(d));

    // Étape 3 — Partie adverse : mêmes retraits ; agence B en deux listes.
    for (const gone of [/Garantie/, /conducteur/i, /immobilisé/, /Catégorie/, /Circonstances/]) expect(within(d).queryByLabelText(gone)).not.toBeInTheDocument();
    expect(within(d).getByLabelText(/N° de police/)).not.toHaveAttribute('aria-invalid');
    // Liste 1 : toutes les compagnies adhérentes actives sauf la sienne (CAAT) — y compris une compagnie sans agence.
    await chooseCompanyB(d, user, 'SAA');
    const names = within(companySelect(d))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(names).toEqual(['Choisir la compagnie', 'SAA · Société Nationale d’Assurance', 'CAAR · Compagnie Algérienne d’Assurance et de Réassurance', 'Trust Algeria']  /* nom déjà préfixé du code : « CODE · nom » (retour 28/11) */);
    // Liste 2 : les agences de la compagnie choisie, et elles seules.
    await waitFor(() => expect(agencyBox(d)).toBeEnabled());
    await user.click(agencyBox(d));
    expect(within(await screen.findByRole('listbox')).getAllByRole('option').map((o) => o.textContent)).toEqual(['EL KHETTABI (1101)', 'BEN MHIDI (1105)']);
    await user.type(agencyBox(d), 'el k');
    await user.click(await screen.findByRole('option', { name: 'EL KHETTABI (1101)' }));
    set(d, /Immatriculation du véhicule/, '54321 214 31');
    set(d, /N° de police/, 'POL-B-1');
    set(d, /Début de validité/, '2026-11-10'); // contrat adverse ne couvrant pas l'accident : plus signalé
    set(d, /Fin de validité/, '2026-12-31');
    await user.click(next(d));
    expect(within(d).getByLabelText(/Nom et prénom ou raison sociale/)).toHaveAttribute('aria-invalid', 'true');
    set(d, /Nom et prénom ou raison sociale/, 'Karim Adverse');
    expect(d.querySelector('.cd-msg-warn')).toBeNull();
    await user.click(next(d));

    // Étape 4 — seuls « Montant réclamé (DA) » et les responsabilités restent.
    expect(within(d).getByLabelText(/Montant réclamé \(DA\)/)).not.toHaveAttribute('aria-invalid');
    expect(within(d).queryByLabelText(/expertis/i)).not.toBeInTheDocument();
    for (const gone of [/Montant estimé/, /Expert désigné/, /Constat amiable/, /Version du barème/, /Code barème/, /Exclusions/, /Pièces fournies/, /Date demande de recours/, /Observations IDA/]) {
      expect(within(d).queryByLabelText(gone)).not.toBeInTheDocument();
    }
    set(d, /Responsabilité de votre assuré/, '100');
    set(d, /Responsabilité de la partie adverse/, '0');
    await user.click(next(d));
    expect(within(d).getByLabelText(/Montant réclamé/)).toHaveAttribute('aria-invalid', 'true');
    // Format : montant > 0, deux décimales ; responsabilités totalisant 100 %.
    set(d, /Montant réclamé/, '12.345');
    await user.click(next(d));
    expect(within(d).getByText('Deux décimales au plus.')).toBeInTheDocument();
    set(d, /Montant réclamé/, '900000'); // au-delà du plafond : plus signalé pendant la saisie
    set(d, /Responsabilité de votre assuré/, '60');
    set(d, /Responsabilité de la partie adverse/, '30');
    await user.click(next(d));
    expect(within(d).getByText('Les deux responsabilités doivent totaliser 100 % (actuellement 90 %).')).toBeInTheDocument();
    set(d, /Responsabilité de votre assuré/, '100'); // 100 % : plus d'avertissement « aucun recours »
    set(d, /Responsabilité de la partie adverse/, '0');
    expect(d.querySelector('.cd-msg-warn')).toBeNull();
    await user.click(next(d));

    // Étape 5 — sections, « Compagnie — Agence », aucun aperçu IDA / hors IDA ni « points à vérifier ».
    for (const title of ['Accident', 'Votre assuré (A)', 'Partie adverse (B)', 'Dommages et responsabilités']) {
      expect(within(d).getByRole('heading', { name: title })).toBeInTheDocument();
    }
    expect(within(d).getByText('16 · Alger')).toBeInTheDocument();
    expect(within(d).getByText('SAA · Société Nationale d’Assurance · EL KHETTABI (1101)')).toBeInTheDocument();
    expect(within(d).queryByText('SAA/1101')).not.toBeInTheDocument();
    expect(within(d).getByText('Montant réclamé (DA)')).toBeInTheDocument();
    expect(within(d).queryByText(/Points à vérifier/)).not.toBeInTheDocument();
    expect(d).not.toHaveTextContent(/hors IDA|éligib/i);
    await user.click(within(d).getByRole('button', { name: 'Modifier : Partie adverse (B)' }));
    expect(companySelect(d)).toHaveValue('SAA');
    expect(agencyBox(d)).toHaveValue('EL KHETTABI (1101)');
    await user.click(next(d)); // « Revenir à la vérification »
    await user.click(within(d).getByRole('button', { name: 'Créer le dossier' }));

    await waitFor(() => expect(uploads).toHaveLength(1));
    expect(uploads[0].query).toBe(''); // rôle compagnie : aucune compagnie passée, le jeton fait foi
    expect(uploads[0].csv.split('\r\n')[0].split(';')).toHaveLength(53);
    const cells = sentCells(uploads[0].csv);
    expect(cells[cellOf('wilaya')]).toBe('16'); // wilaya : code (la base n'accepte que 2 caractères)
    expect(cells[cellOf('commune')]).toBe('Alger Centre');
    expect(cells[cellOf('heureAccident')]).toBe('10:30');
    expect(cells[cellOf('dommagesCorporelsDeclares')]).toBe('oui');
    expect(cells[cellOf('compagnieA')]).toBe('');
    expect(cells[cellOf('compagnieB')]).toBe('SAA/1101'); // colonne 20 : l'agence B, adressée directement
    expect(cells[cellOf('montantExpertise')]).toBe('900000');
    for (const k of REMOVED) expect(cells[cellOf(k)], k).toBe('');

    expect(await within(d).findByText(/Dossier créé/)).toBeInTheDocument();
    await user.click(within(d).getByRole('button', { name: 'Ouvrir le dossier' }));
    expect(onOpenClaim).toHaveBeenCalledWith('clm-new');
  });

  it('territoire « Étranger » : wilaya et commune vidées, désactivées et expliquées ; rien n’est envoyé pour elles', async () => {
    const uploads = mockApi(CREATED);
    renderWithProviders(<CreateDossierDialog open onClose={() => undefined} />);
    const user = userEvent.setup();
    const d = await openDialog();
    await fillAccident(d);
    set(d, 'Territoire', 'ALGERIE');
    await user.type(within(d).getByLabelText('Wilaya'), 'alg');
    await user.click(await screen.findByRole('option', { name: '16 · Alger' }));
    await user.type(await within(d).findByRole('combobox', { name: 'Commune' }), 'centre');
    await user.click(await screen.findByRole('option', { name: 'Alger Centre' }));

    set(d, 'Territoire', 'ETRANGER');
    const wilaya = within(d).getByLabelText('Wilaya');
    const commune = within(d).getByLabelText('Commune');
    expect(wilaya).toBeDisabled();
    expect(wilaya).toHaveValue('');
    expect(commune).toBeDisabled();
    expect(commune).toHaveValue('');
    expect(wilaya).toHaveAccessibleDescription('Accident à l’étranger : ni wilaya ni commune.');
    expect(commune).toHaveAccessibleDescription('Accident à l’étranger : ni wilaya ni commune.');
    // Aucune alerte « hors IDA » pour un accident à l'étranger.
    expect(d).not.toHaveTextContent(/hors IDA|Art\. 4/);

    // Retour en Algérie : les deux champs redeviennent utilisables, vides.
    set(d, 'Territoire', 'ALGERIE');
    expect(within(d).getByLabelText('Wilaya')).toBeEnabled();
    expect(within(d).getByLabelText('Wilaya')).toHaveValue('');
    set(d, 'Territoire', 'ETRANGER');

    await user.click(next(d));
    fillPartyA(d);
    await user.click(next(d));
    await fillPartyB(d, user);
    await user.click(next(d));
    fillDamages(d);
    await user.click(next(d));
    expect(within(d).queryByText('16 · Alger')).not.toBeInTheDocument();
    await user.click(within(d).getByRole('button', { name: 'Créer le dossier' }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    const cells = sentCells(uploads[0].csv);
    expect(cells[cellOf('territoire')]).toBe('ETRANGER');
    expect(cells[cellOf('wilaya')]).toBe('');
    expect(cells[cellOf('commune')]).toBe('');
  });

  it('agence B : changer de compagnie vide l’agence ; une compagnie sans agence est adressée telle quelle', async () => {
    const uploads = mockApi(CREATED);
    renderWithProviders(<CreateDossierDialog open onClose={() => undefined} />);
    const user = userEvent.setup();
    const d = await openDialog();
    await fillAccident(d);
    await user.click(next(d));
    fillPartyA(d);
    await user.click(next(d));

    // Sans compagnie, la liste des agences est inactive et le dit.
    await within(companySelect(d)).findByRole('option', { name: /^SAA · / });
    expect(agencyBox(d)).toBeDisabled();
    expect(agencyBox(d)).toHaveAttribute('placeholder', 'Choisissez d’abord la compagnie');
    // « Suivant » sans compagnie : l'erreur est portée par la liste des compagnies, qui reçoit le focus.
    set(d, /Nom et prénom ou raison sociale/, 'Karim Adverse');
    set(d, /Immatriculation du véhicule/, '54321 214 31');
    set(d, /N° de police/, 'POL-B-1');
    await user.click(next(d));
    expect(companySelect(d)).toHaveAttribute('aria-invalid', 'true');
    expect(companySelect(d)).toHaveAccessibleDescription('Ce champ est obligatoire.');
    await waitFor(() => expect(companySelect(d)).toHaveFocus());

    await pickAgencyB(d, user, 'SAA', 'BEN MHIDI');
    expect(agencyBox(d)).toHaveValue('BEN MHIDI (1105)');
    // Autre compagnie : l'agence de SAA n'a plus cours.
    await user.selectOptions(companySelect(d), 'CAAR');
    await waitFor(() => expect(agencyBox(d)).toHaveValue(''));
    await user.click(agencyBox(d));
    expect(within(await screen.findByRole('listbox')).getAllByRole('option').map((o) => o.textContent)).toEqual(['CAAR Blida (CAAR-01)']);
    await user.click(next(d));
    // Compagnie choisie, agence manquante : l'erreur passe sur la liste des agences.
    expect(companySelect(d)).not.toHaveAttribute('aria-invalid');
    expect(agencyBox(d)).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(agencyBox(d)).toHaveFocus());

    // Compagnie sans agence au référentiel : la seconde liste est inactive, expliquée, et non exigée.
    await user.selectOptions(companySelect(d), 'TRUST');
    expect(agencyBox(d)).toBeDisabled();
    expect(agencyBox(d)).toHaveAccessibleDescription('Cette compagnie n’a encore aucune agence enregistrée : la déclaration lui sera adressée sans agence.');
    expect(agencyBox(d)).not.toHaveAttribute('aria-required');
    await user.click(next(d));
    fillDamages(d);
    await user.click(next(d));
    expect(within(d).getByText('Trust Algeria · sans agence')).toBeInTheDocument();
    await user.click(within(d).getByRole('button', { name: 'Créer le dossier' }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    expect(sentCells(uploads[0].csv)[cellOf('compagnieB')]).toBe('TRUST');
  });

  it('retour client 01/12 : sa propre compagnie est proposée avec toutes ses AUTRES entités (agences et DR, jamais la DG) ; plus de note « déclaration seule »', async () => {
    const uploads = mockApi(CREATED, { me: AGENCE_ORAN, ownAgencies: true });
    renderWithProviders(<CreateDossierDialog open onClose={() => undefined} />);
    const user = userEvent.setup();
    const d = await openDialog();
    await fillAccident(d);
    await user.click(next(d));
    fillPartyA(d);
    await user.click(next(d));

    await chooseCompanyB(d, user, 'CAAT');
    expect(within(d).queryByText(/déclaration seule/)).not.toBeInTheDocument();
    expect(within(d).queryByRole('note')).not.toBeInTheDocument();
    await waitFor(() => expect(agencyBox(d)).toBeEnabled());
    await user.click(agencyBox(d));
    // L'agence déclarante (AG-31-01) et la DG ne sont jamais proposées ; la DR l'est, signalée comme telle.
    expect(within(await screen.findByRole('listbox')).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'CAAT Alger Est (AG-16-02)',
      'Succursale Alger (100) · Direction régionale',
    ]);
    await user.click(await screen.findByRole('option', { name: /^CAAT Alger Est \(/ }));
    set(d, /Nom et prénom ou raison sociale/, 'Karim Collègue');
    set(d, /Immatriculation du véhicule/, '54321 214 31');
    set(d, /N° de police/, 'POL-B-1');
    await user.click(next(d));
    fillDamages(d);
    await user.click(next(d));
    await user.click(within(d).getByRole('button', { name: 'Créer le dossier' }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    expect(sentCells(uploads[0].csv)[cellOf('compagnieB')]).toBe('CAAT/AG-16-02');
  });

  it('retour client 01/12 : une autre compagnie propose ses agences ET ses DR (recherche par code) ; sans autre entité, sa propre compagnie n’est pas proposée', async () => {
    const uploads = mockApi(CREATED, { me: AGENCE_ORAN, regional: true });
    renderWithProviders(<CreateDossierDialog open onClose={() => undefined} />);
    const user = userEvent.setup();
    const d = await openDialog();
    await fillAccident(d);
    await user.click(next(d));
    fillPartyA(d);
    await user.click(next(d));
    expect(within(companySelect(d)).queryByRole('option', { name: /^CAAT · / })).not.toBeInTheDocument();
    await chooseCompanyB(d, user, 'SAA');
    await waitFor(() => expect(agencyBox(d)).toBeEnabled());
    await user.click(agencyBox(d));
    expect(within(await screen.findByRole('listbox')).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'EL KHETTABI (1101)',
      'BEN MHIDI (1105)',
      'SAA Succursale Est (160) · Direction régionale',
    ]);
    await user.type(agencyBox(d), '160');
    await user.click(await screen.findByRole('option', { name: /^SAA Succursale Est \(/ }));
    set(d, /Nom et prénom ou raison sociale/, 'Karim Adverse');
    set(d, /Immatriculation du véhicule/, '54321 214 31');
    set(d, /N° de police/, 'POL-B-1');
    await user.click(next(d));
    fillDamages(d);
    await user.click(next(d));
    await user.click(within(d).getByRole('button', { name: 'Créer le dossier' }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    expect(sentCells(uploads[0].csv)[cellOf('compagnieB')]).toBe('SAA/160');
  });

  it('retour client 01/12 : une date « 20129-01-02 » (année sur 5 chiffres) bloque « Suivant », erreur sous le champ', async () => {
    mockApi(CREATED);
    renderWithProviders(<CreateDossierDialog open onClose={() => undefined} />);
    const user = userEvent.setup();
    const d = await openDialog();
    await fillAccident(d);
    await user.click(next(d));
    fillPartyA(d);
    await user.click(next(d));
    await fillPartyB(d, user);
    set(d, /Début de validité/, '20129-01-02');
    set(d, /Fin de validité/, '2026-12-31');
    const start = within(d).getByLabelText(/Début de validité/);
    expect(start).toHaveAttribute('aria-invalid', 'true');
    expect(start).toHaveAccessibleDescription('Date invalide : saisissez une date réelle, année sur 4 chiffres entre 1950 et 2100.');
    await user.click(next(d));
    expect(within(d).getByRole('listitem', { current: 'step' })).toHaveTextContent('Partie adverse (B)');
    // Corrigée mais postérieure à la fin : la fin est en erreur à son tour, puis la saisie passe.
    set(d, /Début de validité/, '2027-01-02');
    expect(start).not.toHaveAttribute('aria-invalid');
    expect(within(d).getByLabelText(/Fin de validité/)).toHaveAttribute('aria-invalid', 'true');
    set(d, /Début de validité/, '2026-01-02');
    await user.click(next(d));
    await waitFor(() => expect(within(d).getByRole('listitem', { current: 'step' })).not.toHaveTextContent('Partie adverse (B)'));
  });

  it('brouillon enregistré avant le 26/11 : les champs retirés ne sont ni repris ni envoyés', async () => {
    window.localStorage.setItem(
      'ida-place.draft.create-dossier.u-c',
      JSON.stringify({
        savedAt: Date.now(),
        value: {
          step: 4,
          company: '',
          values: {
            numEconstat: 'ECN-OLD-1',
            canalDeclaration: 'AGENCE',
            gpsLat: '36.7',
            gpsLng: '3.05',
            dateAccident: '2026-11-05',
            territoire: 'ETRANGER',
            wilaya: '16',
            commune: 'Alger Centre',
            assureAIdentite: 'Sami Hamaizi',
            telephoneAssureA: '0797697011',
            numPoliceA: 'POL-145',
            validiteADebut: '2026-01-01',
            validiteAFin: '2026-12-31',
            garantieA: 'TOUS_RISQUES',
            immatriculationA: '12345 116 16',
            circonstancesA: '4|9',
            compagnieB: 'SAA/1101',
            assureBIdentite: 'Karim Adverse',
            numPoliceB: 'POL-B-1',
            immatriculationB: '54321 214 31',
            vehicleCategoryB: 'TOURISME',
            montantEstime: '158000',
            montantExpertise: '151500',
            dateExpertise: '2026-11-08',
            responsabiliteDeclareeA: '0',
            responsabiliteDeclareeB: '100',
            piecesFournies: 'PV',
            constatAmiableSigneDeuxParties: 'oui',
            dateDemandeRecours: '2026-11-09',
            observationsIda: 'RAS',
          },
        },
      }),
    );
    const uploads = mockApi(CREATED);
    renderWithProviders(<CreateDossierDialog open onClose={() => undefined} />);
    const user = userEvent.setup();
    const d = await screen.findByRole('dialog', { name: 'Créer un dossier' });
    expect(await within(d).findByText('Votre saisie en cours a été reprise.')).toBeInTheDocument();
    expect(await within(d).findByText('SAA · Société Nationale d’Assurance · EL KHETTABI (1101)')).toBeInTheDocument();
    for (const gone of ['ECN-OLD-1', '0797697011', '158000', 'RAS', 'Alger Centre']) expect(within(d).queryByText(gone)).not.toBeInTheDocument();
    await user.click(within(d).getByRole('button', { name: 'Créer le dossier' }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    const cells = sentCells(uploads[0].csv);
    for (const k of [...REMOVED, 'wilaya', 'commune']) expect(cells[cellOf(k)], k).toBe('');
    expect(cells[cellOf('compagnieB')]).toBe('SAA/1101');
    expect(cells[cellOf('montantExpertise')]).toBe('151500');
    expect(JSON.stringify(window.localStorage)).not.toContain('ECN-OLD-1');
  });

  // Relecture 2026-11-12 : une modification depuis la vérification peut invalider une AUTRE étape —
  // l'envoi revérifie tout et rouvre la première étape fautive, rien n'est envoyé.
  it('envoi : toutes les étapes sont revérifiées, la première étape fautive est rouverte', async () => {
    const uploads = mockApi(CREATED);
    renderWithProviders(<CreateDossierDialog open onClose={() => undefined} />);
    const user = userEvent.setup();
    const d = await openDialog();
    await fillAccident(d);
    await user.click(next(d));
    fillPartyA(d);
    await user.click(next(d));
    await fillPartyB(d, user);
    await user.click(next(d));
    fillDamages(d);
    set(d, /Montant réclamé/, '10000.30'); // deux décimales : accepté malgré l'arrondi flottant
    await user.click(next(d));
    expect(within(d).getByRole('heading', { name: 'Accident' })).toBeInTheDocument();

    // Accident déplacé avant le début du contrat de l'assuré : c'est l'étape « Votre assuré » qui devient fautive.
    await user.click(within(d).getByRole('button', { name: 'Modifier : Accident' }));
    set(d, /Date de l.accident/, '2025-12-15');
    await user.click(next(d)); // « Revenir à la vérification »
    await user.click(within(d).getByRole('button', { name: 'Créer le dossier' }));
    expect(uploads).toHaveLength(0);
    expect(within(d).getByText('Le contrat de votre assuré ne couvre pas la date de l’accident.')).toBeInTheDocument();
    expect(within(d).getByLabelText(/Fin de validité/)).toHaveAttribute('aria-invalid', 'true');
  });

  it('annuaire des agences indisponible : la compagnie reste choisie, la déclaration lui est adressée', async () => {
    const uploads = mockApi(CREATED, { agenciesDown: true });
    renderWithProviders(<CreateDossierDialog open onClose={() => undefined} />);
    const user = userEvent.setup();
    const d = await openDialog();
    await fillAccident(d);
    await user.click(next(d));
    fillPartyA(d);
    await user.click(next(d));
    await chooseCompanyB(d, user, 'SAA');
    await waitFor(() => expect(agencyBox(d)).toHaveAccessibleDescription('Liste des agences indisponible : la déclaration sera adressée à la compagnie.'));
    expect(agencyBox(d)).toBeDisabled();
    set(d, /Nom et prénom ou raison sociale/, 'Karim Adverse');
    set(d, /Immatriculation du véhicule/, '54321 214 31');
    set(d, /N° de police/, 'POL-B-1');
    await user.click(next(d));
    fillDamages(d);
    await user.click(next(d));
    await user.click(within(d).getByRole('button', { name: 'Créer le dossier' }));
    await waitFor(() => expect(uploads).toHaveLength(1));
    expect(sentCells(uploads[0].csv)[cellOf('compagnieB')]).toBe('SAA');
  });

  it('dossier refusé par les règles d’import (doublon) : motif affiché, retour à la saisie possible', async () => {
    mockApi({
      ...CREATED,
      eligibleCount: 0,
      ineligibleCount: 1,
      rejectedCount: 1,
      rows: [{ rowNumber: 1, verdict: 'HORS_IDA', reasons: ['Ligne refusée : dossier déjà déclaré par CAAT.', 'Recours introduit le 2027-06-01 — forclusion, Art. 19'], data: {}, rejected: true }],
    });
    renderWithProviders(<CreateDossierDialog open onClose={() => undefined} />);
    const user = userEvent.setup();
    const d = await openDialog();
    await fillAccident(d);
    await user.click(next(d));
    fillPartyA(d);
    await user.click(next(d));
    await fillPartyB(d, user);
    await user.click(next(d));
    fillDamages(d);
    await user.click(next(d));
    await user.click(within(d).getByRole('button', { name: 'Créer le dossier' }));

    expect(await within(d).findByText('Dossier refusé : aucun dossier n’a été créé.')).toBeInTheDocument();
    expect(within(d).getByText(/déjà déclaré par CAAT/)).toBeInTheDocument();
    // Motif du moteur : sans article, date au format JJ/MM/AAAA (retour 28/11).
    expect(within(d).getByText('Recours introduit le 01/06/2027 (forclusion)')).toBeInTheDocument();
    await user.click(within(d).getByRole('button', { name: 'Corriger la saisie' }));
    expect(within(d).getByRole('button', { name: 'Créer le dossier' })).toBeInTheDocument();
  });

  // Retour client 29/11 : le premier dossier déclaré fait foi ; la partie adverse est envoyée vers le dossier existant.
  describe('même accident déjà déclaré par la partie adverse', () => {
    const EXISTING = { claimId: 'clm-0002', reference: 'DOS-2026-000123', company: 'SAA', agency: '0002', accidentDate: '2026-11-05' };

    it('bloqué à l’étape « Partie adverse (B) » : encart, pas d’étape suivante ; « Ouvrir le dossier » ferme, efface le brouillon et ouvre le dossier', async () => {
      const checks: unknown[] = [];
      const uploads = mockApi(CREATED, { adverse: { existing: EXISTING }, adverseChecks: checks });
      const onClose = vi.fn();
      const onOpenClaim = vi.fn();
      function Harness() {
        const [open, setOpen] = useState(true);
        return (
          <CreateDossierDialog
            open={open}
            onClose={() => {
              onClose();
              setOpen(false);
            }}
            onOpenClaim={onOpenClaim}
          />
        );
      }
      renderWithProviders(<Harness />);
      const user = userEvent.setup();
      const d = await openDialog();
      await fillAccident(d);
      await user.click(next(d));
      fillPartyA(d);
      await user.click(next(d));
      await fillPartyB(d, user);
      expect(window.localStorage.length).toBeGreaterThan(0);
      await user.click(next(d));

      // Vérification demandée avec les clés de l'accident saisies.
      await waitFor(() => expect(checks).toHaveLength(1));
      expect(checks[0]).toEqual({
        dateAccident: '2026-11-05',
        immatriculationA: '12345 116 16',
        immatriculationB: '54321 214 31',
        numPoliceA: 'POL-145',
        numPoliceB: 'POL-B-1',
        compagnieB: 'SAA/1101',
      });
      const notice = await within(d).findByRole('alert');
      expect(notice).toHaveTextContent('Cet accident a déjà été déclaré par l’agence 0002 (compagnie SAA) : dossier DOS-2026-000123.');
      // Toujours sur l'étape « Partie adverse (B) » : aucune étape suivante.
      expect(within(d).getByRole('listitem', { current: 'step' })).toHaveTextContent('Partie adverse (B)');
      expect(within(d).queryByLabelText(/Montant réclamé/)).not.toBeInTheDocument();
      // « Suivant » revérifie et reste bloqué.
      await user.click(next(d));
      await waitFor(() => expect(checks).toHaveLength(2));
      expect(within(d).getByRole('listitem', { current: 'step' })).toHaveTextContent('Partie adverse (B)');

      await user.click(within(notice).getByRole('button', { name: 'Ouvrir le dossier' }));
      expect(onClose).toHaveBeenCalled();
      expect(onOpenClaim).toHaveBeenCalledWith('clm-0002');
      expect(window.localStorage.length).toBe(0);
      expect(uploads).toHaveLength(0);
    });

    it('donnée de rapprochement modifiée depuis la vérification (« Modifier ») : nouveau contrôle avant l’envoi, même encart bloquant', async () => {
      const checks: unknown[] = [];
      // Réponse lue à chaque appel : aucun dossier au premier contrôle, un dossier ensuite.
      const adverse: { existing: unknown } = { existing: null };
      const uploads = mockApi(CREATED, { adverse, adverseChecks: checks });
      renderWithProviders(<CreateDossierDialog open onClose={() => undefined} />);
      const user = userEvent.setup();
      const d = await openDialog();
      await fillAccident(d);
      await user.click(next(d));
      fillPartyA(d);
      await user.click(next(d));
      await fillPartyB(d, user);
      await user.click(next(d));
      await waitFor(() => expect(checks).toHaveLength(1));
      fillDamages(d);
      await user.click(next(d));

      // Depuis la vérification : la date de l'accident est modifiée, puis retour direct à la vérification.
      await user.click(within(d).getByRole('button', { name: 'Modifier : Accident' }));
      set(d, /Date de l.accident/, '2026-11-04');
      await user.click(next(d)); // « Revenir à la vérification »
      expect(checks).toHaveLength(1);
      adverse.existing = EXISTING;
      await user.click(within(d).getByRole('button', { name: 'Créer le dossier' }));

      await waitFor(() => expect(checks).toHaveLength(2));
      expect(checks[1]).toMatchObject({ dateAccident: '2026-11-04' });
      const notice = await within(d).findByRole('alert');
      expect(notice).toHaveTextContent('Cet accident a déjà été déclaré par l’agence 0002 (compagnie SAA) : dossier DOS-2026-000123.');
      expect(within(notice).getByRole('button', { name: 'Ouvrir le dossier' })).toBeInTheDocument();
      expect(uploads).toHaveLength(0);
    });

    it('données de rapprochement inchangées depuis le dernier contrôle : envoi sans nouveau contrôle', async () => {
      const checks: unknown[] = [];
      const uploads = mockApi(CREATED, { adverse: { existing: null }, adverseChecks: checks });
      renderWithProviders(<CreateDossierDialog open onClose={() => undefined} />);
      const user = userEvent.setup();
      const d = await openDialog();
      await fillAccident(d);
      await user.click(next(d));
      fillPartyA(d);
      await user.click(next(d));
      await fillPartyB(d, user);
      await user.click(next(d));
      fillDamages(d);
      await user.click(next(d));
      await user.click(within(d).getByRole('button', { name: 'Créer le dossier' }));
      await waitFor(() => expect(uploads).toHaveLength(1));
      expect(checks).toHaveLength(1);
    });

    it('avis expert 30/11 : un dossier PROCHE est signalé sans bloquer (saisie continue, envoi possible)', async () => {
      const checks: unknown[] = [];
      const uploads = mockApi(CREATED, { adverse: { existing: null, near: [{ ...EXISTING, accidentDate: '2026-11-04' }] } as never, adverseChecks: checks });
      renderWithProviders(<CreateDossierDialog open onClose={() => undefined} />);
      const user = userEvent.setup();
      const d = await openDialog();
      await fillAccident(d);
      await user.click(next(d));
      fillPartyA(d);
      await user.click(next(d));
      await fillPartyB(d, user);
      await user.click(next(d));
      // Étape suivante atteinte ; l'avertissement est affiché, avec le lien vers le dossier proche.
      expect(await within(d).findByLabelText(/Montant réclamé/)).toBeInTheDocument();
      const warning = within(d).getByText(/Un dossier proche existe : DOS-2026-000123 déclaré par l’agence 0002 \(compagnie SAA\)/);
      expect(warning).toBeInTheDocument();
      expect(within(d).getByRole('link', { name: 'Ouvrir ce dossier' })).toHaveAttribute('href', '/dossiers/clm-0002');
      expect(within(d).queryByRole('alert')).not.toBeInTheDocument();
      fillDamages(d);
      await user.click(next(d));
      expect(within(d).getByText(/Un dossier proche existe/)).toBeInTheDocument();
      await user.click(within(d).getByRole('button', { name: 'Créer le dossier' }));
      await waitFor(() => expect(uploads).toHaveLength(1));
      expect(checks).toHaveLength(1);
    });

    it('aucun dossier adverse (ou vérification en échec) : la saisie continue', async () => {
      for (const adverse of [{ existing: null }, 'down'] as const) {
        const checks: unknown[] = [];
        mockApi(CREATED, { adverse, adverseChecks: checks });
        const view = renderWithProviders(<CreateDossierDialog open onClose={() => undefined} />);
        const user = userEvent.setup();
        const d = await openDialog();
        await fillAccident(d);
        await user.click(next(d));
        fillPartyA(d);
        await user.click(next(d));
        await fillPartyB(d, user);
        await user.click(next(d));
        expect(await within(d).findByLabelText(/Montant réclamé/)).toBeInTheDocument();
        expect(checks).toHaveLength(1);
        expect(within(d).queryByText(/déjà été déclaré/)).not.toBeInTheDocument();
        view.unmount();
        window.localStorage.clear();
        vi.unstubAllGlobals();
      }
    });

    it('rôle de place : la vérification porte la compagnie déclarante (`?company=`)', async () => {
      const seen: string[] = [];
      mockApi(CREATED, { adverse: { existing: null } });
      const base = globalThis.fetch;
      vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        if (url.pathname === '/api/v1/me') return new Response(JSON.stringify({ user: { id: 'u-op', name: 'Op', email: 'op@uar.dz' }, role: 'OPERATEUR_PLACE', privileges: ['import'] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        if (url.pathname === '/api/v1/claims/adverse-check') seen.push(url.search);
        return base(input, init);
      });
      renderWithProviders(<CreateDossierDialog open onClose={() => undefined} />);
      const user = userEvent.setup();
      const d = await openDialog();
      await user.selectOptions(await within(d).findByLabelText(/Compagnie déclarante|Compagnie au nom de laquelle/), 'CAAT');
      await fillAccident(d);
      await user.click(next(d));
      fillPartyA(d);
      await user.click(next(d));
      await fillPartyB(d, user);
      await user.click(next(d));
      await waitFor(() => expect(seen).toEqual(['?company=CAAT']));
    });

    it('résultat de l’envoi : bilan « déjà déclaré par la partie adverse », aucun dossier créé, lien vers le dossier existant', async () => {
      mockApi({
        ...CREATED,
        eligibleCount: 0,
        ineligibleCount: 1,
        rejectedCount: 1,
        rows: [{ rowNumber: 1, verdict: 'HORS_IDA', reasons: ['Accident déjà déclaré par l’agence 0002 de la compagnie SAA : dossier DOS-2026-000123 ; traitez-le depuis ce dossier.'], data: {}, rejected: true }],
        alreadyDeclared: [{ rowNumber: 1, ...EXISTING }],
      });
      const onOpenClaim = vi.fn();
      renderWithProviders(<CreateDossierDialog open onClose={() => undefined} onOpenClaim={onOpenClaim} />);
      const user = userEvent.setup();
      const d = await openDialog();
      await fillAccident(d);
      await user.click(next(d));
      fillPartyA(d);
      await user.click(next(d));
      await fillPartyB(d, user);
      await user.click(next(d));
      fillDamages(d);
      await user.click(next(d));
      await user.click(within(d).getByRole('button', { name: 'Créer le dossier' }));

      const report = await within(d).findByRole('region', { name: '1 accident déjà déclaré par la partie adverse : aucun dossier créé' });
      expect(report).toHaveTextContent('déclaré par l’agence 0002 (compagnie SAA)');
      expect(within(d).queryByRole('button', { name: 'Corriger la saisie' })).not.toBeInTheDocument();
      await user.click(within(report).getByRole('button', { name: 'DOS-2026-000123' }));
      expect(onOpenClaim).toHaveBeenCalledWith('clm-0002');
    });
  });

  // Retour client 2026-11-17 : « j'ai cliqué par erreur en dehors de la modale, elle s'est fermée et j'ai
  // perdu toutes les données saisies ».
  it('saisie conservée : un clic à côté ne ferme pas, le brouillon revient après fermeture, « Recommencer » l’efface', async () => {
    mockApi(CREATED);
    const onClose = vi.fn();
    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            rouvrir
          </button>
          <CreateDossierDialog
            open={open}
            onClose={() => {
              onClose();
              setOpen(false);
            }}
          />
        </>
      );
    }
    renderWithProviders(<Harness />);
    const user = userEvent.setup();
    const d = await openDialog();
    await fillAccident(d);
    await user.click(next(d));
    set(d, /Nom et prénom ou raison sociale/, 'Sami Hamaizi');

    await user.click(d.parentElement!); // fond assombri
    expect(onClose).not.toHaveBeenCalled();

    await user.click(within(d).getByRole('button', { name: 'Fermer' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'rouvrir' }));

    const d2 = await screen.findByRole('dialog', { name: 'Créer un dossier' });
    expect(await within(d2).findByText('Votre saisie en cours a été reprise.')).toBeInTheDocument();
    expect(within(d2).getByLabelText(/Nom et prénom ou raison sociale/)).toHaveValue('Sami Hamaizi');
    expect(JSON.stringify(window.localStorage)).toContain('Sami Hamaizi');

    await user.click(within(d2).getByRole('button', { name: 'Recommencer' }));
    expect(within(d2).getByLabelText(/Date de l.accident/)).toHaveValue('');
    expect(JSON.stringify(window.localStorage)).not.toContain('Sami Hamaizi');
  });

  // Revue 2026-11-17 : rien n'empêche côté serveur un second dossier identique — une saisie dont l'envoi n'a
  // pas abouti (fenêtre fermée, page rechargée) ne doit pas être renvoyée à l'aveugle.
  it('envoi en cours : la fenêtre ne se ferme pas ; après rechargement, le brouillon signale l’envoi déjà lancé', async () => {
    mockApi(CREATED, { hangImport: true });
    const onClose = vi.fn();
    const first = renderWithProviders(<CreateDossierDialog open onClose={onClose} />);
    const user = userEvent.setup();
    const d = await openDialog();
    await fillAccident(d);
    await user.click(next(d));
    fillPartyA(d);
    await user.click(next(d));
    await fillPartyB(d, user);
    // Compagnie et agence B : obligatoires aussi pour les lecteurs d'écran.
    expect(companySelect(d)).toHaveAttribute('aria-required', 'true');
    expect(agencyBox(d)).toHaveAttribute('aria-required', 'true');
    await user.click(next(d));
    fillDamages(d);
    await user.click(next(d));
    await user.click(within(d).getByRole('button', { name: 'Créer le dossier' }));
    await within(d).findByRole('button', { name: 'Envoi…' });

    await user.click(within(d).getByRole('button', { name: 'Fermer' }));
    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();

    first.unmount(); // rechargement de la page pendant l'envoi
    renderWithProviders(<CreateDossierDialog open onClose={onClose} />);
    const d2 = await screen.findByRole('dialog', { name: 'Créer un dossier' });
    expect(await within(d2).findByText(/Cette saisie a déjà été envoyée/)).toBeInTheDocument();
    expect(within(d2).queryByText('Votre saisie en cours a été reprise.')).not.toBeInTheDocument();
  });
});

describe('Règles de saisie (create-dossier-rules)', () => {
  const ctx = { today: '2026-11-12', declarant: 'CAAT' };

  it('téléphone algérien : mobiles et fixes, avec ou sans +213 ; stocké en +213…', () => {
    for (const ok of ['0797697011', '+213 797 69 70 11', '00213555123456', '021 23 45 67']) expect(isValidDzPhone(ok)).toBe(true);
    for (const ko of ['079769701009494', '0897697011', '12345']) expect(isValidDzPhone(ko)).toBe(false);
    expect(normalizeDzPhone('07 97 69 70 11')).toBe('+213797697011');
    expect(normalizeDzPhone('021234567')).toBe('+21321234567');
  });

  it('champs vides : seules les erreurs « obligatoire » / « police ou attestation », marquées « missing »', () => {
    const b = stepIssues('partyB', {}, ctx);
    expect(b.find((i) => i.field === 'numPoliceB')).toMatchObject({ level: 'error', message: 'dossiers.create.err.policeOrAttestation', missing: true });
    expect(b.find((i) => i.field === 'assureBIdentite')).toMatchObject({ level: 'error', missing: true });
    const dmg = stepIssues('damages', {}, ctx);
    expect(dmg.find((i) => i.field === 'montantExpertise')).toMatchObject({ level: 'error', missing: true });
    // Plus de « non renseigné : hors IDA » (territoire, nombre de véhicules, constat, pièces, date de recours).
    for (const s of ['accident', 'partyA', 'partyB', 'damages'] as const) expect(stepIssues(s, {}, ctx).filter((i) => i.level === 'warn')).toEqual([]);
  });

  it('accident : date future et heure invalide bloquent ; ni véhicules ≠ 2, ni étranger, ni déclaration tardive signalés', () => {
    const issues = stepIssues('accident', { dateAccident: '2026-12-01', heureAccident: '25:00', nombreVehicules: '3', territoire: 'ETRANGER', dommagesCorporelsDeclares: 'oui' }, ctx);
    expect(issues).toEqual([
      expect.objectContaining({ field: 'dateAccident', level: 'error', message: 'dossiers.create.err.future' }),
      expect.objectContaining({ field: 'heureAccident', level: 'error', message: 'dossiers.create.err.time' }),
    ]);
    expect(stepIssues('accident', { dateAccident: '2026-01-02', dateDeclaration: '2026-03-01' }, ctx)).toEqual([]);
    expect(stepIssues('accident', { dateAccident: '2026-01-02', dateDeclaration: '2026-01-01' }, ctx)).toEqual([
      expect.objectContaining({ field: 'dateDeclaration', message: 'dossiers.create.err.beforeAccident' }),
    ]);
    expect(stepIssues('accident', { dateAccident: '2026-01-02', nombreVehicules: '1.5' }, ctx)).toEqual([expect.objectContaining({ field: 'nombreVehicules', level: 'error' })]);
  });

  it('Q4, avis expert 30/11 : sa propre compagnie seulement avec une AUTRE agence (ni compagnie seule, ni agence déclarante)', () => {
    const agence = { ...ctx, declarantAgency: 'AG-31-01' };
    const b = (compagnieB: string, c: typeof agence | typeof ctx = agence) => stepIssues('partyB', { compagnieB }, c).find((i) => i.field === 'compagnieB');
    expect(b('CAAT')).toMatchObject({ level: 'error', message: 'dossiers.create.err.ownCompanyAgency' });
    expect(b('CAAT/AG-31-01')).toMatchObject({ level: 'error', message: 'dossiers.create.err.sameAgency' });
    expect(b('caat/ag-31-01')).toMatchObject({ message: 'dossiers.create.err.sameAgency' });
    expect(b('CAAT/AG-16-02')).toBeUndefined();
    // Compte « Compagnie » (sans agence) : toute agence de sa compagnie.
    expect(b('CAAT/AG-31-01', ctx)).toBeUndefined();
    // Deux compagnies distinctes : inchangé.
    expect(b('SAA/1101')).toBeUndefined();
    expect(b('TRUST')).toBeUndefined();
  });

  it('retour client 01/12 : dates réelles AAAA-MM-JJ, année sur 4 chiffres entre 1950 et 2100', () => {
    for (const ok of ['2026-01-02', '1950-01-01', '2100-12-31', '2024-02-29']) expect(isValidFormDate(ok)).toBe(true);
    for (const ko of ['20129-01-02', '202601-01', '1949-12-31', '2101-01-01', '2026-02-30', '2025-02-29', '2026-13-01', '2026-00-10', '02/01/2026', '', undefined]) expect(isValidFormDate(ko)).toBe(false);
  });

  it('retour client 01/12 : chaque date du formulaire est contrôlée à son étape ; fin ≥ début pour les deux validités', () => {
    const bad = (step: 'accident' | 'partyA' | 'partyB', v: Record<string, string>) =>
      stepIssues(step, v, ctx)
        .filter((i) => i.message === 'dossiers.create.err.dateInvalid')
        .map((i) => i.field);
    expect(bad('accident', { dateAccident: '20129-01-02', dateDeclaration: '1900-01-01' })).toEqual(['dateAccident', 'dateDeclaration']);
    expect(bad('partyA', { validiteADebut: '20129-01-02', validiteAFin: '2026-02-30' })).toEqual(['validiteADebut', 'validiteAFin']);
    expect(bad('partyB', { validiteBDebut: '20129-01-02', validiteBFin: '2026-12-31' })).toEqual(['validiteBDebut']);
    // Une date invalide n'est pas aussi « dans le futur » : un seul message, le bon.
    expect(stepIssues('accident', { dateAccident: '20129-01-02' }, ctx)).toEqual([expect.objectContaining({ field: 'dateAccident', level: 'error', message: 'dossiers.create.err.dateInvalid' })]);
    // Fin antérieure au début : bloquant pour A comme pour B ; égalité admise.
    expect(stepIssues('partyB', { validiteBDebut: '2026-06-01', validiteBFin: '2026-05-31' }, ctx).find((i) => i.field === 'validiteBFin')).toMatchObject({ level: 'error', message: 'dossiers.create.err.validityOrder' });
    expect(stepIssues('partyA', { validiteADebut: '2026-06-01', validiteAFin: '2026-05-31' }, ctx).find((i) => i.field === 'validiteAFin')).toMatchObject({ level: 'error', message: 'dossiers.create.err.validityOrder' });
    expect(stepIssues('partyB', { validiteBDebut: '2026-06-01', validiteBFin: '2026-06-01' }, ctx).find((i) => i.field === 'validiteBFin')).toBeUndefined();
  });

  it('votre assuré : le contrat doit couvrir l’accident (bloquant) ; pour la partie adverse, plus rien n’est signalé', () => {
    const base = { dateAccident: '2026-11-05', validiteADebut: '2026-11-10', validiteAFin: '2026-12-31', validiteBDebut: '2026-11-10', validiteBFin: '2026-12-31' };
    expect(stepIssues('partyA', base, ctx).find((i) => i.field === 'validiteAFin')).toMatchObject({ level: 'error', message: 'dossiers.create.err.notCovered' });
    expect(stepIssues('partyB', base, ctx).find((i) => i.field === 'validiteBFin')).toBeUndefined();
  });

  it('montant réclamé : deux décimales acceptées malgré l’arrondi flottant, trois refusées, aucun plafond signalé', () => {
    const base = { responsabiliteDeclareeA: '0', responsabiliteDeclareeB: '100' };
    for (const ok of ['10000.30', '10000.05', '151500', '5000000']) expect(stepIssues('damages', { ...base, montantExpertise: ok }, ctx)).toEqual([]);
    expect(stepIssues('damages', { ...base, montantExpertise: '10.123' }, ctx)).toEqual([expect.objectContaining({ field: 'montantExpertise', message: 'dossiers.create.err.amountDecimals' })]);
    expect(stepIssues('damages', { ...base, montantExpertise: '0' }, ctx)).toEqual([expect.objectContaining({ field: 'montantExpertise', message: 'dossiers.create.err.amount' })]);
  });

  it('responsabilités : 0 à 100 et total de 100 % exigés ; 100 % ou 25 % ne sont plus signalés', () => {
    const v = (a: string, b: string) => stepIssues('damages', { montantExpertise: '1000', responsabiliteDeclareeA: a, responsabiliteDeclareeB: b }, ctx);
    expect(v('100', '0')).toEqual([]);
    expect(v('25', '75')).toEqual([]);
    expect(v('60', '30')).toEqual([expect.objectContaining({ field: 'responsabiliteDeclareeB', message: 'dossiers.create.err.percentSum', params: { n: 90 } })]);
    expect(v('120', '-20').map((i) => i.message)).toEqual(['dossiers.create.err.percent', 'dossiers.create.err.percent']);
  });
});
