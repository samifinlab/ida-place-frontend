import { TranslationKey } from '@/i18n/translations';

/**
 * « Créer un dossier » — contrôles de saisie étape par étape (retour client 2026-11-12 : « la validation des
 * données doit se faire à chaque étape, avant de passer à la suivante », messages lisibles).
 *
 *  - `error` : bloque le passage à l'étape suivante (donnée impossible, incohérente ou exigée par l'Art. 9) ;
 *  - `warn`  : signale sans bloquer (format inhabituel).
 *
 * Retour client 26/11 : plus AUCUNE alerte sur l'éligibilité pendant la saisie (plafond, dommages corporels,
 * nombre de véhicules, territoire, délais, constat, pièces…) — l'utilisateur crée le dossier, l'application le
 * classe ensuite IDA ou hors IDA (mêmes règles qu'un import). Ne restent que les contrôles de format et de
 * cohérence de la saisie.
 */

export type StepKey = 'accident' | 'partyA' | 'partyB' | 'damages' | 'review';

export interface FieldIssue {
  /** Champ concerné (clé du modèle d'import) — l'erreur s'affiche sous ce champ. */
  field: string;
  level: 'error' | 'warn';
  message: TranslationKey;
  params?: Record<string, string | number>;
  /**
   * Retour client 2026-11-17 : constat d'un champ resté VIDE (« obligatoire », « police ou attestation »).
   * Rien n'est reproché à l'utilisateur à l'ouverture d'une étape : une erreur `missing` n'apparaît
   * qu'après « Suivant ».
   */
  missing?: boolean;
}

export interface RulesContext {
  /** Date du jour, AAAA-MM-JJ (heure locale). */
  today: string;
  /** Compagnie déclarante (jeton, ou compagnie choisie par un rôle de la place). */
  declarant?: string;
  /** Q4, avis expert 30/11 : agence déclarante (compte « Agence ») ; jamais désignable comme agence B. */
  declarantAgency?: string;
}

/**
 * Champs exigés par étape (Art. 9 : parties, police, date d'effet et échéance « obligatoirement » identifiées).
 * Retour client 2026-11-17 : le nom de l'assuré adverse et le montant (désormais « réclamé ») sont exigés.
 */
export const REQUIRED_BY_STEP: Record<StepKey, string[]> = {
  accident: ['dateAccident'],
  partyA: ['assureAIdentite', 'numPoliceA', 'validiteADebut', 'validiteAFin', 'immatriculationA'],
  partyB: ['compagnieB', 'assureBIdentite', 'immatriculationB'],
  damages: ['montantExpertise', 'responsabiliteDeclareeA', 'responsabiliteDeclareeB'],
  review: [],
};

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Mobile 05/06/07 + 8 chiffres, ou fixe 0 + indicatif 2x/3x/4x + 6 chiffres ; préfixe +213 ou 00213 admis. */
const DZ_PHONE_RE = /^(?:\+213|00213|0)(?:[567]\d{8}|[234]\d{7})$/;
/** Plaque algérienne : 5 ou 6 chiffres, 3 chiffres (genre + année), 2 chiffres de wilaya — séparateurs libres. */
const DZ_PLATE_RE = /^\d{5,6}[\s-]?\d{3}[\s-]?\d{2}$/;

/** Retire espaces, points, tirets, parenthèses et un « (0) » ; `''` si vide. */
export function compactPhone(raw: string): string {
  return raw.replace(/\(0\)/g, '').replace(/[\s.\-()]/g, '');
}

export function isValidDzPhone(raw: string): boolean {
  return DZ_PHONE_RE.test(compactPhone(raw));
}

/** Format de stockage : `+213XXXXXXXXX` (Q4). Valeur rendue telle quelle si elle n'est pas un numéro valide. */
export function normalizeDzPhone(raw: string): string {
  const c = compactPhone(raw);
  if (!DZ_PHONE_RE.test(c)) return raw.trim();
  return `+213${c.replace(/^(?:\+213|00213|0)/, '')}`;
}

function num(v: string | undefined): number | undefined {
  if (v === undefined || v.trim() === '') return undefined;
  const n = Number(v.replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

/** Dates qui ne peuvent pas être dans le futur (bloquées aussi dans le calendrier : `max`). */
export const NO_FUTURE_DATES = ['dateAccident', 'dateDeclaration'];

/**
 * Retour client 01/12 : une date « 20129-01-02 » (année sur 5 chiffres) passait le formulaire et n'était signalée
 * qu'après la création (« Validité B début : date invalide »). Toutes les dates du formulaire sont donc contrôlées
 * à leur étape, sur la valeur BRUTE du champ (un champ date natif peut laisser passer une année sur 5 ou 6 chiffres) :
 * date réelle au format AAAA-MM-JJ, année sur 4 chiffres comprise entre 1950 et 2100 (même borne que le serveur).
 */
export const DATE_FIELDS_BY_STEP: Record<StepKey, string[]> = {
  accident: ['dateAccident', 'dateDeclaration'],
  partyA: ['validiteADebut', 'validiteAFin'],
  partyB: ['validiteBDebut', 'validiteBFin'],
  damages: [],
  review: [],
};
/** Bornes admises pour une date du formulaire (retour client 01/12). */
export const DATE_MIN = '1950-01-01';
export const DATE_MAX = '2100-12-31';
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Retour client 01/12 : date réelle AAAA-MM-JJ (année sur 4 chiffres, entre 1950 et 2100) ? */
export function isValidFormDate(raw: string | undefined): boolean {
  const m = ISO_DATE_RE.exec((raw ?? '').trim());
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1950 || y > 2100 || mo < 1 || mo > 12 || d < 1) return false;
  // Dernier jour du mois (29 février des années bissextiles compris).
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** Contrôles d'UNE étape. Les champs restés vides sont marqués `missing` (voir `FieldIssue.missing`). */
export function stepIssues(step: StepKey, v: Record<string, string>, ctx: RulesContext): FieldIssue[] {
  const out: FieldIssue[] = [];
  const has = (k: string) => !!v[k]?.trim();
  const err = (field: string, message: TranslationKey, params?: FieldIssue['params']) => out.push({ field, level: 'error', message, params });
  const warn = (field: string, message: TranslationKey) => out.push({ field, level: 'warn', message });
  const missingErr = (field: string, message: TranslationKey) => out.push({ field, level: 'error', message, missing: true });

  for (const k of REQUIRED_BY_STEP[step]) if (!has(k)) missingErr(k, 'dossiers.create.err.required');

  // Retour client 01/12 : toute date saisie de l'étape doit être une date réelle, année sur 4 chiffres entre 1950 et
  // 2100 ; les comparaisons qui suivent (futur, ordre, couverture) ne portent que sur des dates valides.
  for (const k of DATE_FIELDS_BY_STEP[step]) if (has(k) && !isValidFormDate(v[k])) err(k, 'dossiers.create.err.dateInvalid');
  const date = (k: string): string | undefined => (has(k) && isValidFormDate(v[k]) ? v[k].trim() : undefined);

  if (step === 'accident') {
    const acc = date('dateAccident');
    if (acc && acc > ctx.today) err('dateAccident', 'dossiers.create.err.future');
    if (has('heureAccident') && !TIME_RE.test(v.heureAccident)) err('heureAccident', 'dossiers.create.err.time');
    const decl = date('dateDeclaration');
    if (decl) {
      if (decl > ctx.today) err('dateDeclaration', 'dossiers.create.err.future');
      else if (acc && decl < acc) err('dateDeclaration', 'dossiers.create.err.beforeAccident');
    }
    const n = num(v.nombreVehicules);
    if (n !== undefined && (Number.isNaN(n) || n < 1 || !Number.isInteger(n))) err('nombreVehicules', 'dossiers.create.err.integer');
  }

  if (step === 'partyA' || step === 'partyB') {
    const s = step === 'partyA' ? 'A' : 'B';
    // Retour client 01/12 : fin ≥ début pour chaque paire de validité (A et B), sur des dates valides.
    const start = date(`validite${s}Debut`);
    const end = date(`validite${s}Fin`);
    const acc = date('dateAccident');
    if (start && end && start > end) err(`validite${s}Fin`, 'dossiers.create.err.validityOrder');
    // Le contrat de VOTRE assuré doit couvrir l'accident (cohérence de la saisie).
    else if (s === 'A' && start && end && acc && (acc < start || acc > end)) err('validiteAFin', 'dossiers.create.err.notCovered');
    const plate = v[`immatriculation${s}`];
    if (plate?.trim() && !DZ_PLATE_RE.test(plate.trim())) warn(`immatriculation${s}`, 'dossiers.create.warn.plate');
  }

  if (step === 'partyB') {
    // Q4, avis expert 30/11 : sa propre compagnie est admise (accident entre deux de ses agences ; retour client 01/12 :
    // dossier IDA ordinaire), mais seulement avec une AUTRE entité (agence ou DR) : ni la compagnie seule, ni
    // l'agence déclarante.
    if (has('compagnieB') && ctx.declarant && isOwnCompanyB(v.compagnieB, ctx.declarant)) {
      const agencyB = v.compagnieB.slice(v.compagnieB.indexOf('/') + 1).trim().toUpperCase();
      if (!v.compagnieB.includes('/') || !agencyB) err('compagnieB', 'dossiers.create.err.ownCompanyAgency');
      else if (ctx.declarantAgency && agencyB === ctx.declarantAgency.trim().toUpperCase()) err('compagnieB', 'dossiers.create.err.sameAgency');
    }
    // Retour client 2026-11-17 : n'était pas soumis au « après Suivant » et s'affichait dès l'arrivée sur l'étape.
    if (!has('numPoliceB') && !has('numAttestationB')) missingErr('numPoliceB', 'dossiers.create.err.policeOrAttestation');
    const norm = (p?: string) => (p ?? '').replace(/[\s-]/g, '').toUpperCase();
    if (has('immatriculationB') && has('immatriculationA') && norm(v.immatriculationA) === norm(v.immatriculationB)) err('immatriculationB', 'dossiers.create.err.samePlate');
  }

  if (step === 'damages') {
    const amount = num(v.montantExpertise);
    if (amount !== undefined) {
      if (Number.isNaN(amount) || amount <= 0) err('montantExpertise', 'dossiers.create.err.amount');
      // Même tolérance que le serveur (`isValidAmount`) : 10 000,30 n'est pas « plus de deux décimales ».
      else if (Math.abs(Math.round(amount * 100) - amount * 100) > 1e-6) err('montantExpertise', 'dossiers.create.err.amountDecimals');
    }
    const ra = num(v.responsabiliteDeclareeA);
    const rb = num(v.responsabiliteDeclareeB);
    for (const [k, n] of [['responsabiliteDeclareeA', ra], ['responsabiliteDeclareeB', rb]] as const) {
      if (n !== undefined && (Number.isNaN(n) || n < 0 || n > 100)) err(k, 'dossiers.create.err.percent');
    }
    if (ra !== undefined && rb !== undefined && !Number.isNaN(ra) && !Number.isNaN(rb) && ra >= 0 && rb >= 0 && ra <= 100 && rb <= 100 && ra + rb !== 100) {
      err('responsabiliteDeclareeB', 'dossiers.create.err.percentSum', { n: ra + rb });
    }
  }

  return out;
}

/**
 * Q4, avis expert 30/11 : la partie B (`COMPAGNIE` ou `COMPAGNIE/AGENCE`) est-elle la compagnie déclarante ?
 * Retour client 01/12 : sert au seul contrôle de l'agence B (plus de note « déclaration seule » à l'écran).
 */
export function isOwnCompanyB(compagnieB: string | undefined, declarant: string | undefined): boolean {
  return !!compagnieB?.trim() && !!declarant && compagnieB.split('/')[0].trim().toUpperCase() === declarant.trim().toUpperCase();
}

/** Erreurs bloquantes d'une étape. */
export function blockingIssues(step: StepKey, v: Record<string, string>, ctx: RulesContext): FieldIssue[] {
  return stepIssues(step, v, ctx).filter((i) => i.level === 'error');
}
