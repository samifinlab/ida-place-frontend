import { describe, expect, it } from 'vitest';
import { COMPANY_HOME, homePath, visibleNavItems } from './nav-items';

describe('navigation selon le profil', () => {
  it('masque les écrans réservés à la place à un profil compagnie', () => {
    const hrefs = visibleNavItems(true).map((i) => i.href);
    expect(hrefs).not.toContain('/cockpit');
    expect(hrefs).not.toContain('/ledger');
    expect(hrefs).toContain('/matching');
    expect(hrefs).toContain('/exchanges');
  });

  it('masque un écran dont le privilège manque (paramétrage : admin)', () => {
    expect(visibleNavItems(false, () => false).map((i) => i.href)).not.toContain('/params');
    expect(visibleNavItems(false, (p) => p === 'admin').map((i) => i.href)).toContain('/params');
  });

  // Q3, avis expert 30/11 : la Supervision (Auditeur CSA) consulte les comptes en lecture seule, rien d'autre ne s'ouvre.
  it('paramétrage visible pour la Supervision sans le privilège admin ; aucun autre écran à privilège ne s’ouvre', () => {
    const auditor = visibleNavItems(false, () => false, 'AUDITEUR_CSA').map((i) => i.href);
    expect(auditor).toContain('/params');
    expect(auditor).not.toContain('/annulations');
    expect(visibleNavItems(false, () => false, 'MEMBRE_COMMISSION').map((i) => i.href)).not.toContain('/params');
  });

  // Incident 2026-11-09 : écran « Annulations » — rôle de place avec `cancelPropose` OU `cancelApprove`.
  it('écran Annulations : visible avec l’un des deux privilèges d’annulation, jamais pour une compagnie', () => {
    expect(visibleNavItems(false, () => false).map((i) => i.href)).not.toContain('/annulations');
    expect(visibleNavItems(false, (p) => p === 'cancelPropose').map((i) => i.href)).toContain('/annulations');
    expect(visibleNavItems(false, (p) => p === 'cancelApprove').map((i) => i.href)).toContain('/annulations');
    expect(visibleNavItems(true, () => true).map((i) => i.href)).not.toContain('/annulations');
  });

  // Retours client 30/11 : « Rectifications » (toutes les demandes, filtre par statut) — proposé à tout compte
  // connecté ; le serveur applique le périmètre (compagnie, agence, place) et réserve la décision à l'adverse.
  it('écran Rectifications : même libellé pour tous, compagnie avec ou sans exchange, place comprise', () => {
    for (const [company, has] of [
      [true, (p: string) => p === 'exchange'],
      [true, () => false],
      [false, () => false],
      [false, (p: string) => p === 'rectifyApprove'],
    ] as const) {
      const item = visibleNavItems(company, has).find((i) => i.href === '/rectifications');
      expect(item?.labelKey).toBe('nav.rectifications');
      expect(item?.titleKey).toBe('rectifications.title');
    }
  });

  // Retour client 2026-11-11 : suivi du paiement des assurés — compagnie et place, jamais la commission.
  it('écran Paiements assurés : assureur direct et place, fermé à la commission', () => {
    expect(visibleNavItems(true, () => false, 'CORRESPONDANT_IDA').map((i) => i.href)).toContain('/paiements');
    expect(visibleNavItems(true, () => false, 'TRESORIER').map((i) => i.href)).toContain('/paiements');
    expect(visibleNavItems(false, () => false, 'OPERATEUR_PLACE').map((i) => i.href)).toContain('/paiements');
    expect(visibleNavItems(false, () => true, 'MEMBRE_COMMISSION').map((i) => i.href)).not.toContain('/paiements');
  });

  it('retour client 01/12 : la Commission UAR ne voit que Cycle mensuel, Compensation trimestrielle et Commission', () => {
    expect(visibleNavItems(false, () => true, 'MEMBRE_COMMISSION').map((i) => i.href)).toEqual(['/monthly', '/quarter', '/commission']);
    expect(homePath(false, () => true, 'MEMBRE_COMMISSION')).toBe('/commission');
  });

  it('un rôle place voit le pilotage (cockpit fusionné, 14/12) ; une compagnie atterrit sur sa file de confrontation', () => {
    expect(visibleNavItems(false).map((i) => i.href)).toContain('/pilotage');
    expect(visibleNavItems(false).map((i) => i.href)).not.toContain('/cockpit');
    expect(homePath(true)).toBe(COMPANY_HOME);
    expect(homePath(false)).toBe('/pilotage');
  });
});

/**
 * Retour client 24/11 (convention IDA : la confrontation se fait par les AGENCES) : le rôle AGENCE fait le
 * travail opérationnel, le correspondant IDA supervise (« Mes agences », dossiers en lecture, statistiques,
 * création des comptes d'agence) ; la place est inchangée.
 */
describe('navigation — agences (retour 24/11)', () => {
  const AGENCE_PRIVS = ['matchDecide', 'exchange', 'insert', 'import', 'remind'];
  const CORRESPONDANT_PRIVS = ['accountCreate', 'refedit', 'synth'];
  const has = (privs: string[]) => (p: string) => privs.includes(p);

  it('AGENCE : menu opérationnel (confrontation, dossiers, recours), sans « Mes agences » ni paramétrage', () => {
    const items = visibleNavItems(true, has(AGENCE_PRIVS), 'AGENCE');
    const hrefs = items.map((i) => i.href);
    expect(hrefs).toEqual(expect.arrayContaining(['/matching', '/dossiers', '/exchanges', '/rectifications', '/stats']));
    expect(hrefs).not.toContain('/agences');
    expect(hrefs).not.toContain('/params');
    expect(hrefs).not.toContain('/cockpit');
    expect(homePath(true, has(AGENCE_PRIVS), 'AGENCE')).toBe('/matching');
    // Agence privée de `matchDecide` (dérogation) : ses dossiers, jamais « Mes agences ».
    expect(homePath(true, has(['insert']), 'AGENCE')).toBe('/dossiers');
  });

  it('CORRESPONDANT_IDA : supervision — « Mes agences » en tête, dossiers, statistiques, paramétrage ; ni file de confrontation ni registre des recours', () => {
    const items = visibleNavItems(true, has(CORRESPONDANT_PRIVS), 'CORRESPONDANT_IDA');
    const hrefs = items.map((i) => i.href);
    expect(hrefs[0]).toBe('/agences');
    expect(items[0].labelKey).toBe('nav.agencies');
    expect(items[0].titleKey).toBe('agencies.title');
    expect(hrefs).toEqual(expect.arrayContaining(['/agences', '/dossiers', '/stats', '/params', '/monthly']));
    expect(hrefs).not.toContain('/matching');
    expect(hrefs).not.toContain('/exchanges');
    // Retours client 30/11 : le correspondant consulte les rectifications de sa compagnie.
    expect(hrefs).toContain('/rectifications');
    expect(homePath(true, has(CORRESPONDANT_PRIVS), 'CORRESPONDANT_IDA')).toBe('/agences');
  });

  it('place : file de confrontation et registre inchangés (sans privilège) ; « Agences des compagnies » retiré du menu Admin (15/12)', () => {
    const items = visibleNavItems(false, () => false, 'OPERATEUR_PLACE');
    const hrefs = items.map((i) => i.href);
    expect(hrefs).toEqual(expect.arrayContaining(['/pilotage', '/matching', '/exchanges', '/dossiers']));
    expect(hrefs).not.toContain('/agences');
    expect(visibleNavItems(false, () => false, 'ADMIN_UAR').map((i) => i.href)).not.toContain('/agences');
    // La Supervision garde l'entrée « Agences des compagnies ».
    expect(visibleNavItems(false, () => false, 'AUDITEUR_CSA').find((i) => i.href === '/agences')?.labelKey).toBe('nav.agencies.place');
    expect(homePath(false, () => false, 'OPERATEUR_PLACE')).toBe('/pilotage');
  });
});

describe('retour client 29/11 — moindre privilège du compte Agence', () => {
  it('Métrologie & facturation est fermé au compte Agence, ouvert au correspondant', () => {
    const agence = visibleNavItems(true, () => true, 'AGENCE').map((i) => i.href);
    expect(agence).not.toContain('/metering');
    expect(agence).toContain('/quarter');
    const correspondant = visibleNavItems(true, () => true, 'CORRESPONDANT_IDA').map((i) => i.href);
    expect(correspondant).toContain('/metering');
  });

  it('retour client 30/11 : Monitoring assureurs retiré de toute interface compagnie, gardé pour la place', () => {
    for (const role of ['CORRESPONDANT_IDA', 'TRESORIER', 'AGENCE']) {
      expect(visibleNavItems(true, () => true, role).map((i) => i.href)).not.toContain('/monitoring');
    }
    expect(visibleNavItems(false, () => true, 'OPERATEUR_PLACE').map((i) => i.href)).toContain('/monitoring');
  });
});
