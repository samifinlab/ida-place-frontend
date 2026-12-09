import type { TranslationKey } from '@/i18n/translations';
import { ApiError, isDisplayableServerMessage } from './api-error';
import { isCompanyRole } from './auth/roles';
import {
  ClaimRevisionView,
  ClaimView,
  MeResponse,
  RectificationFieldCategory,
  RectificationFilter,
  RECTIFICATION_FILTERS,
  RectificationItem,
  RectificationList,
  RectificationMotif,
} from './types';

/**
 * Rectification d'un dossier importé (avis de l'expert métier 2026-11-09, lots 1 et 2) — reflet, côté
 * interface, des règles du back (`claims/claim-rectification.rules.ts`). Affichage seulement : le
 * back rejoue toutes les règles et reste seul juge (409 avec `details.blocking`).
 */

/** Catégorie de chaque colonne du modèle d'import (clés de `GET /claims/import/columns/v2`). */
export const RECTIFICATION_FIELD_CATEGORY: Record<string, RectificationFieldCategory> = {
  // C1 — identité du dossier : jamais rectifiable (annulation ERREUR_SAISIE puis nouvel import).
  numEconstat: 'C1',
  compagnieA: 'C1',
  compagnieB: 'C1',
  // C2 — données de l'assuré : toujours rectifiables.
  assureAIdentite: 'C2',
  assureBIdentite: 'C2',
  telephoneAssureA: 'C2',
  observationsIda: 'C2',
  canalDeclaration: 'C2',
  lieuAccident: 'C2',
  // C3a — éligibilité.
  nombreVehicules: 'C3a',
  territoire: 'C3a',
  dommagesCorporelsDeclares: 'C3a',
  exclusions: 'C3a',
  piecesFournies: 'C3a',
  constatAmiableSigneDeuxParties: 'C3a',
  garantieA: 'C3a',
  garantieB: 'C3a',
  conducteurAEstAssure: 'C3a',
  conducteurBEstAssure: 'C3a',
  validiteADebut: 'C3a',
  validiteAFin: 'C3a',
  validiteBDebut: 'C3a',
  validiteBFin: 'C3a',
  numPoliceA: 'C3a',
  numPoliceB: 'C3a',
  vehiculeAImmobilise: 'C3a',
  vehiculeBImmobilise: 'C3a',
  // C3b — montants.
  montantEstime: 'C3b',
  montantExpertise: 'C3b',
  // C3c — responsabilités déclarées A / B (somme 100, contrôlée par le serveur).
  responsabiliteDeclareeA: 'C3c',
  responsabiliteDeclareeB: 'C3c',
  // C3d — clés d'appariement et événement.
  dateAccident: 'C3d',
  heureAccident: 'C3d',
  immatriculationA: 'C3d',
  immatriculationB: 'C3d',
  numAttestationA: 'C3d',
  numAttestationB: 'C3d',
  wilaya: 'C3d',
  commune: 'C3d',
  gpsLat: 'C3d',
  gpsLng: 'C3d',
  // C3e — dates de procédure et expertise : visa de la place et pièce toujours exigés.
  dateDeclaration: 'C3e',
  dateDemandeRecours: 'C3e',
  expertDesigne: 'C3e',
  dateExpertise: 'C3e',
  // C4 — relus au référentiel : jamais saisis.
  adversePartieAdherente: 'C4',
  adversePartieActive: 'C4',
};

/**
 * Retour client 29/11 : liste blanche des champs proposés par « Ajouter un champ », dans l'ordre du formulaire
 * de création et du canevas actuels (les colonnes retirées du formulaire le 26/11 ne se rectifient plus :
 * téléphone, observations, canal, exclusions, pièces fournies, constat signé, garanties, conducteur = assuré,
 * catégorie, circonstances, véhicule immobilisé, montant estimé, expert, date d'expertise, barème, date de
 * demande de recours, GPS). Le serveur applique la même liste (400 `CHAMP_NON_RECTIFIABLE` pour les autres).
 */
export const RECTIFIABLE_FIELDS: readonly string[] = [
  // Accident
  'dateAccident',
  'heureAccident',
  'dateDeclaration',
  'nombreVehicules',
  'territoire',
  'wilaya',
  'commune',
  'lieuAccident',
  'dommagesCorporelsDeclares',
  // Votre assuré (A)
  'assureAIdentite',
  'numPoliceA',
  'numAttestationA',
  'validiteADebut',
  'validiteAFin',
  'immatriculationA',
  // Partie adverse (B)
  'assureBIdentite',
  'numPoliceB',
  'numAttestationB',
  'validiteBDebut',
  'validiteBFin',
  'immatriculationB',
  // Dommages et responsabilités
  'responsabiliteDeclareeA',
  'responsabiliteDeclareeB',
  'montantExpertise',
];

/** Ordre d'affichage des catégories rectifiables dans le formulaire. */
export const RECTIFIABLE_CATEGORIES: readonly RectificationFieldCategory[] = ['C2', 'C3a', 'C3b', 'C3c', 'C3d', 'C3e'];

/**
 * États où seuls les champs C2 restent rectifiables : forclusion ou rejet (aucune rectification ne les lève). Avis
 * expert 06/12 : « Clos sans suite » aussi (seule la Commission rouvre l'affaire).
 */
const FROZEN_STATES = ['REJETE', 'FORCLOS', 'CLOS_SANS_SUITE'];

/**
 * Lot 2 — recours ouvert (`EN_RECOURS`) ou réglé (`REGLE`) : éligibilité et montants passent par une
 * DEMANDE (visa de la place, précédé de l'acceptation de l'adverse si elle lui est défavorable) ;
 * clés d'appariement (C3d) et dates de procédure (C3e) sont gelées (`CHAMP_GELE_RECOURS`).
 */
const RECOURS_STATES = ['EN_RECOURS', 'REGLE'];
// Retour client 29/11 : les responsabilités (C3c) se rectifient aussi sous recours, comme une demande (même circuit qu'un montant).
const RECOURS_REQUEST_CATEGORIES: readonly RectificationFieldCategory[] = ['C2', 'C3a', 'C3b', 'C3c'];

/** Dossier sous recours (ouvert ou réglé) : les champs substantiels deviennent une demande. */
export function isRecoursRequestState(state: string | undefined): boolean {
  return !!state && RECOURS_STATES.includes(state);
}

/** Au plus 30 champs par rectification (DTO back). */
export const MAX_RECTIFICATION_FIELDS = 30;
/** Motif « Autre » : explication d'au moins 20 caractères. */
export const MOTIF_AUTRE_MIN_LENGTH = 20;
/** Motif « Décision de la commission » : référence du PV citée. */
export const PV_REFERENCE = /PV-[A-Z0-9-]+/;

/**
 * Catégories proposées selon l'état du dossier : aucune s'il est annulé, C2 seule s'il est rejeté
 * ou forclos, C2/C3a/C3b/C3c sous recours (lot 2), toutes sinon.
 */
export function rectifiableCategories(state: string | undefined): RectificationFieldCategory[] {
  if (state === 'ANNULE') return [];
  if (state && FROZEN_STATES.includes(state)) return ['C2'];
  if (isRecoursRequestState(state)) return [...RECOURS_REQUEST_CATEGORIES];
  return [...RECTIFIABLE_CATEGORIES];
}

/** Champs rectifiables d'une catégorie (liste blanche du 29/11), dans l'ordre du formulaire. */
export function fieldsOfCategory(category: RectificationFieldCategory): string[] {
  return RECTIFIABLE_FIELDS.filter((f) => RECTIFICATION_FIELD_CATEGORY[f] === category);
}

/**
 * Bouton « Rectifier » : rôle compagnie de la compagnie déclarante, privilège `insert`, dossier non
 * annulé. La place ne rectifie jamais d'elle-même (le back répond 403).
 */
export function canRectify(me: MeResponse | null | undefined, claim: Pick<ClaimView, 'company' | 'state'>): boolean {
  if (!me || !isCompanyRole(me.role) || !me.company) return false;
  if (me.company !== claim.company) return false;
  if (!me.privileges.includes('insert')) return false;
  return claim.state !== 'ANNULE';
}

/** Raisons de visa prévisibles avant l'envoi (les autres dépendent de l'état réel, connu du back seul). */
export function expectedVisaReasons(fields: string[], motif: RectificationMotif | ''): Array<'C3e' | 'AUTRE'> {
  const reasons: Array<'C3e' | 'AUTRE'> = [];
  if (fields.some((f) => RECTIFICATION_FIELD_CATEGORY[f] === 'C3e')) reasons.push('C3e');
  if (motif === 'AUTRE') reasons.push('AUTRE');
  return reasons;
}

/** Colonne d'import → champ de la fiche (`ClaimView`) qui en porte la valeur, quand il existe. */
const CLAIM_VIEW_FIELD: Partial<Record<string, keyof ClaimView>> = {
  dateAccident: 'accidentDate',
  heureAccident: 'accidentTime',
  wilaya: 'wilaya',
  commune: 'commune',
  gpsLat: 'gpsLat',
  gpsLng: 'gpsLng',
  immatriculationA: 'plateA',
  immatriculationB: 'plateB',
  nombreVehicules: 'nombreVehicules',
  territoire: 'territoire',
  dommagesCorporelsDeclares: 'dommagesCorporelsDeclares',
  constatAmiableSigneDeuxParties: 'constatAmiableSigneDeuxParties',
  montantEstime: 'estimatedAmount',
  montantExpertise: 'expertAmount',
  dateDeclaration: 'dateDeclaration',
  dateDemandeRecours: 'dateDemandeRecours',
  canalDeclaration: 'canalDeclaration',
  assureAIdentite: 'assureIdentite',
};

/**
 * Valeur actuelle d'un champ : la dernière version appliquée qui l'a modifié (historique, du plus
 * récent au plus ancien), sinon la fiche du dossier ; `undefined` si aucune des deux ne l'expose.
 */
export function currentValueOf(field: string, claim: ClaimView, revisions: ClaimRevisionView[] | undefined): unknown {
  for (const rev of revisions ?? []) {
    if (rev.status !== 'APPLIQUEE') continue;
    const change = rev.changes.find((ch) => ch.field === field && !ch.masked);
    if (change) return change.after;
  }
  const key = CLAIM_VIEW_FIELD[field];
  return key ? claim[key] : undefined;
}

/** Valeur au format d'une cellule d'import (même règle que le rejeu du back). */
export function asCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.join(';');
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  return String(v);
}

/** Valeur lisible d'une version (avant / après). */
export function formatRevisionValue(v: unknown, yes: string, no: string, empty = ''): string {
  // Retour client 28/11 : valeur absente = « Non renseigné » passé par l'appelant (jamais un tiret cadratin).
  if (v === null || v === undefined || v === '') return empty;
  if (Array.isArray(v)) return v.length > 0 ? v.join(' ; ') : empty;
  if (typeof v === 'boolean') return v ? yes : no;
  return String(v);
}

export interface RectificationIssue {
  code: string;
  /** Message serveur, seulement s'il est affichable tel quel (SEC-50). */
  message?: string;
}

/** `details.blocking` d'un 409 de rectification, élément par élément (un élément mal formé est ignoré). */
export function rectificationBlocking(err: unknown): RectificationIssue[] {
  if (!(err instanceof ApiError) || err.status !== 409 || !err.details || typeof err.details !== 'object') return [];
  const list = (err.details as { blocking?: unknown }).blocking;
  if (!Array.isArray(list)) return [];
  return list.flatMap((b): RectificationIssue[] => {
    if (!b || typeof b !== 'object' || typeof (b as { code?: unknown }).code !== 'string') return [];
    const { code, message } = b as { code: string; message?: unknown };
    return [{ code, message: isDisplayableServerMessage(message) ? message : undefined }];
  });
}

/** Lot 2 — échéance de l'adverse « proche » : moins de deux jours restants (ou déjà passée). */
export const ADVERSE_DEADLINE_SOON_MS = 2 * 86_400_000;

export function isAdverseDeadlineSoon(deadline: string | undefined, now: Date = new Date()): boolean {
  if (!deadline) return false;
  const t = new Date(deadline).getTime();
  return !Number.isNaN(t) && t - now.getTime() < ADVERSE_DEADLINE_SOON_MS;
}

/**
 * Lot 2 (E8) — version en vigueur des Annexes 2/3/4 d'un recours : 1 + rectifications appliquées
 * APRÈS l'envoi de la demande (même calcul que `annexVersion` du back : date de décision, sinon
 * de demande, comparée en ISO à `requestSentAt`). Une version antérieure se télécharge avec
 * `?version=`.
 */
export function annexVersionCount(revisions: ClaimRevisionView[] | undefined, requestSentAt: string | undefined): number {
  if (!requestSentAt) return 1;
  return 1 + (revisions ?? []).filter((r) => r.status === 'APPLIQUEE' && (r.decidedAt ?? r.requestedAt) > requestSentAt).length;
}

/** Libellé d'un signal d'alerte de rectification (`rectification.signal.*`), sinon le code brut. */
export function rectificationSignalLabel(code: string, t: (key: TranslationKey) => string): string {
  const key = `rectification.signal.${code}` as TranslationKey;
  const label = t(key);
  return label === key ? code : label;
}

/** `details.errors` d'un 400 `VALEUR_INVALIDE` (messages affichables seulement). */
export function rectificationValueErrors(err: unknown): string[] {
  if (!(err instanceof ApiError) || err.status !== 400 || !err.details || typeof err.details !== 'object') return [];
  const list = (err.details as { errors?: unknown }).errors;
  if (!Array.isArray(list)) return [];
  return list.filter((e): e is string => isDisplayableServerMessage(e));
}

/**
 * Retours client 30/11 — réponse de `GET /rectifications` ramenée à `{ items, total, page, counts }` :
 * enveloppe paginée (forme attendue), ou simple tableau (tolérance, total = longueur).
 */
export function normalizeRectificationList(data: unknown, page = 1): RectificationList {
  if (Array.isArray(data)) return { items: data as RectificationItem[], total: data.length, page };
  if (!data || typeof data !== 'object') return { items: [], total: 0, page };
  const d = data as Partial<RectificationList>;
  const items = Array.isArray(d.items) ? d.items : [];
  const counts = d.counts && typeof d.counts === 'object' ? d.counts : undefined;
  return { items, total: typeof d.total === 'number' ? d.total : items.length, page: typeof d.page === 'number' ? d.page : page, pageSize: d.pageSize, counts };
}

/** Filtre lu d'une chaîne (URL, mémoire de session) ; `TOUTES` par défaut. */
export function parseRectificationFilter(v: string | null | undefined): RectificationFilter {
  return (RECTIFICATION_FILTERS as readonly string[]).includes(v ?? '') ? (v as RectificationFilter) : 'TOUTES';
}

/**
 * Compagnie affichée dans la liste : l'autre partie du point de vue de l'appelant (adverse pour une
 * demande envoyée, demandeuse pour une demande reçue) ; pour la place, « demandeuse → adverse ».
 */
export function counterpartCompany(r: Pick<RectificationItem, 'direction' | 'requesterCompany' | 'requestedForCompany' | 'adverseCompany'>): string {
  const requester = r.requesterCompany ?? r.requestedForCompany ?? '';
  if (r.direction === 'RECUE') return requester;
  if (r.direction === 'ENVOYEE') return r.adverseCompany ?? '';
  return [requester, r.adverseCompany].filter(Boolean).join(' → ');
}

/** Page de détail d'une demande de rectification (liste, notifications). */
export function rectificationHref(id: string): string {
  return `/rectifications/${encodeURIComponent(id)}`;
}
