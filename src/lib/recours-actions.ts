import { isAgencyScoped, isCompanyRole } from './auth/roles';
import { MeResponse, RECOURS_ALLOWED_ACTIONS, RecoursAction, RecoursItem } from './types';

/** Utilisateur rattaché à une compagnie (rôle compagnie ou compagnie portée par le jeton) — jamais un acteur « place » (SEC-25). */
export function isCompanyActor(me: MeResponse | undefined): boolean {
  return !!me && (isCompanyRole(me.role) || !!me.company);
}

type RecoursParties = Pick<RecoursItem, 'from' | 'to' | 'fromAgency' | 'toAgency'>;

/** Actes de la demanderesse (créancière, `from`) et de la destinataire (débitrice, `to`). */
const CREDITOR_ACTS = new Set<RecoursAction>(['lever_opposition', 'abandonner_recours', 'contester']);
const DEBTOR_ACTS = new Set<RecoursAction>(['accepter', 'opposer', 'accepter_contestation', 'transmettre_commission']);

/**
 * Retour client 01/12 : recours entre deux agences d'une même compagnie (`from === to`), ouvert d'agence à agence.
 */
export function isInterAgencyRecours(r: Pick<RecoursItem, 'from' | 'to'>): boolean {
  return !!r.from && r.from === r.to;
}

/**
 * Côté(s) de l'utilisateur dans un recours : demanderesse (`from` : abandonner, contester) et/ou destinataire
 * (`to` : accepter, opposer, transmettre en commission). Rôle place : aucun.
 *
 * Retour client 01/12 : pour un recours inter-agences (`from === to`), un compte limité à son agence est
 * demanderesse si son agence est `fromAgency`, destinataire si c'est `toAgency` (même règle que le serveur, 403
 * sinon). Un compte « Compagnie » (sans agence) garde les deux côtés pour l'AFFICHAGE (fil
 * neutre) mais n'agit pas pour un côté tenu par une agence (avis expert 01/12, `visibleRecoursActions`). Sans
 * `fromAgency`/`toAgency` (API antérieure), la règle par compagnie s'applique.
 */
export function recoursSides(r: RecoursParties, me: MeResponse | undefined): { from: boolean; to: boolean } {
  if (!me || !isCompanyActor(me) || !me.company) return { from: false, to: false };
  const from = me.company === r.from;
  const to = me.company === r.to;
  if (from && isInterAgencyRecours(r) && isAgencyScoped(me) && (r.fromAgency || r.toAgency)) {
    const own = (me.agency ?? '').trim().toUpperCase();
    const same = (code: string | undefined) => !!own && !!code && code.trim().toUpperCase() === own;
    return { from: same(r.fromAgency), to: same(r.toAgency) };
  }
  return { from, to };
}

/**
 * Actions proposées pour un recours — miroir d'AFFICHAGE de
 * `assertActionAllowed` (back `recours.service.ts`), l'API reste seule juge :
 *  - accepter / opposer : la compagnie destinataire (`to`) seulement ;
 *  - abandonner le recours / contester : la compagnie demanderesse (`from`) seulement ;
 *    SEC-17 : ces quatre actes engagent une compagnie, un rôle place reçoit 403 ;
 *  - transmettre en commission (retour client 2026-11-12, Art. 12 al. 4) : la compagnie destinataire
 *    (`to`, celle qui a reçu la demande d'indemnisation) seulement — ni la demanderesse ni un rôle place ;
 *  - clôturer en commission : rôle place uniquement (SEC-25).
 *
 * Retour client 01/12 : recours inter-agences, côté décidé par l'agence (`recoursSides`).
 * Avis expert 01/12 : un compte « Compagnie » n'agit plus pour un côté tenu par une agence (seules les agences
 * agissent) ; demande suspendue par un litige commun (`dispute.suspended`) : aucune action des parties. La demande
 * de la partie B (volet B) suit les mêmes règles (`from` = B, `to` = A, agences servies par le serveur).
 */
export function visibleRecoursActions(
  r: Pick<RecoursItem, 'state' | 'from' | 'to' | 'fromAgency' | 'toAgency' | 'dispute'>,
  me: MeResponse | undefined,
): RecoursAction[] {
  if (!me) return [];
  const place = !isCompanyActor(me);
  const sides = recoursSides(r, me);
  // Avis expert 01/12 : seules les agences agissent. Un compte « Compagnie » (siège, sans agence) n'accomplit pas
  // l'acte d'un côté tenu par une agence (`fromAgency` pour la créancière, `toAgency` pour la débitrice) : 403
  // ACTE_RESERVE_AGENCE côté serveur.
  const head = !place && !isAgencyScoped(me);
  const heldByAgency = (action: RecoursAction) => head && ((CREDITOR_ACTS.has(action) && !!r.fromAgency) || (DEBTOR_ACTS.has(action) && !!r.toAgency));
  // Avis expert 01/12 : demande suspendue par un litige commun sur la responsabilité : aucune action des parties.
  const suspended = !!r.dispute?.suspended;
  return RECOURS_ALLOWED_ACTIONS[r.state].filter((action) => {
    if (!place && (suspended || heldByAgency(action))) return false;
    switch (action) {
      case 'accepter':
      case 'opposer':
      case 'accepter_contestation':
        return !place && sides.to;
      case 'lever_opposition':
      case 'abandonner_recours':
      case 'contester':
        return !place && sides.from;
      case 'transmettre_commission':
        return !place && sides.to;
      case 'cloturer_commission_favorable':
      case 'cloturer_commission_defavorable':
        return place;
      default:
        return false;
    }
  });
}
