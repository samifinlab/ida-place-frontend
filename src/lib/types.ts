/**
 * Types partagés — reflet manuel des DTO Swagger du back-end
 * (B.11/C.4). TODO(frontend-agent) : générer ces types depuis le schéma
 * OpenAPI (`openapi-typescript http://localhost:3001/api/docs-json`) dès
 * que l'équipe veut une garantie automatique de synchronisation avec le
 * contrat réel plutôt que cette copie à la main (voir HANDOFF.md).
 */

export interface Paginated<T> {
  page: number;
  total: number;
  items: T[];
}

export interface MeResponse {
  user: { id: string; name: string; email: string };
  role: string;
  privileges: string[];
  company?: string;
  /** Retour client 2026-11-16 — compte de type « Agence » : code de l'agence de rattachement (absent : compte « Compagnie »). */
  agency?: string;
  /** Périmètre du rôle (place ou compagnie). */
  roleScope?: 'PLACE' | 'COMPAGNIE';
  /** Q3, avis expert 30/11 : rôle métier présenté (Admin, Compagnie, Agence, Commission, Supervision). */
  roleFamily?: 'ADMIN' | 'COMPAGNIE' | 'AGENCE' | 'COMMISSION' | 'SUPERVISION';
  /** Q3b, avis expert 30/11 — membre de la Commission : compagnie représentée, ou `UAR` (déport). */
  representedCompany?: string;
  /** Refonte UX 15/12 : le mot de passe se change dans l'application (`POST /me/password`). */
  passwordManaged?: boolean;
}

/** Notification (retour client 2026-11-16) — `GET /notifications`. */
export interface NotificationView {
  id: string;
  type: string;
  title: string;
  body: string;
  href: string;
  createdAt: string;
  read: boolean;
}

export interface NotificationList {
  items: NotificationView[];
  unreadCount: number;
  /** Nombre total de notifications (pagination de la page « Notifications »). */
  total?: number;
}

export type CompanyKind = 'INSURER' | 'MUTUAL' | 'SUBSIDIARY';
export type FeedMode = 'ERP' | 'ECONSTAT' | 'IMPORT' | 'API';
export type CompanyStatus = 'ACTIF' | 'SUSPENDU' | 'EN_RETRAIT' | 'EXCLU';

export interface CompanyView {
  id: string;
  code: string;
  name: string;
  nameAr?: string;
  color: string;
  kind: CompanyKind;
  feedMode: FeedMode;
  status: CompanyStatus;
  apiKeyMasked: string;
  delayOverrides?: Record<string, unknown>;
  /** Date d'adhésion (écran 12) — additif, réutilise `Company.createdAt` (back). */
  createdAt: string;
  correspondentName?: string;
  correspondentPhone?: string;
  correspondentEmail?: string;
  /** Répartition réelle des agences par type (DG/DR/AG) — additif, écran 12 ("1 DG · 3 DR · 8 agences"). */
  agencyCounts: { DG: number; DR: number; AG: number };
  /** Date du logo déposé (absente : aucun logo) — image servie par `GET /referential/companies/:id/logo`. */
  logoUpdatedAt?: string;
}

export type AgencyType = 'DG' | 'DR' | 'AG';

/** Retour client 25/11 — annuaire des agences adverses (`GET /referential/agencies/adverses`). */
export interface AdverseAgency {
  company: string;
  companyName: string;
  code: string;
  name: string;
  wilaya?: string;
  /**
   * Retour client 01/12 : niveau de l'entité — agence (`AG`) ou Direction régionale (`DR`, ex. « Succursales » CAAT) ;
   * jamais `DG` (écartée par précaution côté écran). Absent d'une API antérieure (agence).
   */
  type?: AgencyType;
}

export interface AgencyView {
  id: string;
  companyId: string;
  code: string;
  name: string;
  type: AgencyType;
  parentId?: string;
  wilayaCode?: string;
  manager?: string;
  phone?: string;
  email?: string;
  address?: string;
  status: CompanyStatus;
}

/**
 * Retour client 24/11 (convention IDA : confrontation par les agences) — `GET /stats/agencies` :
 * activité par agence d'une compagnie (la sienne pour un rôle de compagnie, `?company=` pour la place).
 */
export interface AgencyActivity {
  code: string;
  name: string;
  type: AgencyType;
  wilaya?: string;
  status: string;
  /** Comptes rattachés à l'agence (dont actifs). */
  accounts: number;
  activeAccounts: number;
  claims: number;
  claimsEligible: number;
  claimsLast30d: number;
  matched: number;
  recoursOpen: number;
  recoursClosed: number;
  /** Montant réclamé (DA). */
  amountClaimed: number;
  lastActivityAt?: string;
}

export interface AgencyStatsResponse {
  company: string;
  generatedAt: string;
  agencies: AgencyActivity[];
  /** Dossiers sans agence (antérieurs à la gestion par agence). */
  unassigned: { claims: number; claimsEligible: number };
}

export type ExpertStatus = 'ACTIF' | 'SUSPENDU' | 'RADIE';

export interface ExpertView {
  id: string;
  name: string;
  firm?: string;
  agrement?: string;
  wilayas: string[];
  specialties: string[];
  /** SEC-26 : pour un rôle compagnie, seulement sa propre compagnie. */
  companies: string[];
  status: ExpertStatus;
  /** SEC-14 : RIB masqué (4 derniers caractères), rôles place uniquement — jamais renvoyé en clair. */
  ribMasked?: string;
}

/**
 * SEC-26 — `GET /referential/companies` renvoie à un rôle compagnie la
 * projection PUBLIQUE de ses concurrentes : identité et statut seulement
 * (ni correspondant, ni contacts, ni délais, ni mode d'alimentation, ni
 * réseau d'agences, ni clé API).
 */
export type CompanyListItem = Pick<CompanyView, 'id' | 'code' | 'name' | 'nameAr' | 'color' | 'kind' | 'status'> & Partial<CompanyView>;

/** SEC-04 — demande de changement de gouvernance d'une compagnie (`/referential/companies/:id/governance-changes`). */
export type GovernanceChangeStatus = 'EN_ATTENTE' | 'VALIDEE' | 'REJETEE';

export interface GovernancePatch {
  status?: CompanyStatus;
  delayOverrides?: Record<string, number>;
  kind?: CompanyKind;
  feedMode?: FeedMode;
}

export interface GovernanceChange {
  id: string;
  companyId: string;
  companyCode: string;
  patch: GovernancePatch;
  reason: string;
  status: GovernanceChangeStatus;
  requestedById: string;
  requestedBy: string;
  requestedAt: string;
  decidedById?: string;
  decidedBy?: string;
  decidedAt?: string;
}

/**
 * Paramètres de la convention / calendrier ouvré / barème des motifs
 * (écran 12, "Référentiel de place") — additif, forme exacte de
 * `ConventionParams`/`PublicHoliday`/`EligibilityMotif` (back
 * `referential-reference-data.ts`), `GET /referential/convention|
 * calendar|motifs`.
 */
export interface ConventionParams {
  version: string;
  silenceDays: number;
  oppositionDays: number;
  forclusionMonths: number;
  maxAmountDA: number;
}

export interface PublicHoliday {
  date: string;
  label: string;
}

export interface PlaceCalendar {
  weekendDays: string[];
  fixedHolidays: PublicHoliday[];
  /** Union fériés fixes + mobiles (prévisionnels et confirmés), bornée par `?from&to` (décision PO §2). */
  holidays: CalendarHoliday[];
}

export interface EligibilityMotif {
  article: string;
  label: string;
}

/* ===================== Référentiels de place, décisions PO §1 à §4 (écran 12) ===================== */
/*
 * Forme exacte des vues back `convention-referential.service.ts` et
 * `place-metrics-referential.service.ts` (`GET /referential/...`).
 */

export type MobileHolidayKind = 'AWAL_MOHARRAM' | 'ACHOURA' | 'MAWLID_ENNABAOUI' | 'AID_EL_FITR' | 'AID_EL_ADHA';
export type MobileHolidayStatus = 'PREVISIONNEL' | 'CONFIRME';

export interface MobileHolidayKindOption {
  kind: MobileHolidayKind;
  label: string;
}

export interface MobileHoliday {
  id: string;
  date: string;
  kind: MobileHolidayKind;
  label: string;
  hijriYear?: number;
  status: MobileHolidayStatus;
  sourceRef?: string;
  createdBy: string;
  createdAt: string;
  confirmedBy?: string;
  confirmedAt?: string;
  /** SEC-30 : révision lue, renvoyée à la confirmation (409 REVISION_PERIMEE si elle a changé). */
  revision?: number;
}

export interface CalendarHoliday {
  date: string;
  label: string;
  type: 'FIXE' | 'MOBILE';
  kind?: MobileHolidayKind;
  status: 'LEGAL' | MobileHolidayStatus;
  sourceRef?: string;
}

export type ConstatCircumstanceStatus = 'STANDARD_A_CONFIRMER' | 'VALIDE_UAR';

export interface ConstatCircumstance {
  number: number;
  labelFr: string;
  labelAr?: string;
  status: ConstatCircumstanceStatus;
  createdBy: string;
  updatedBy?: string;
  validatedBy?: string;
  validatedAt?: string;
  /** SEC-30 : révision lue, renvoyée à la validation (409 REVISION_PERIMEE si elle a changé). */
  revision?: number;
}

export type OppositionMotifStatus = 'SAISI' | 'VALIDE_UAR';

/** Les 4 blocs du formulaire Annexe 3 (Avis d'opposition, Art. 11). */
export type OppositionMotifCategory = 'NON_GARANTIE_NON_IDENTIFICATION' | 'INAPPLICATION_CONVENTION' | 'DESACCORD_BAREME' | 'AUTRES_MOTIFS';

export interface OppositionMotif {
  code: string;
  label: string;
  /** Vrai : ne peut jamais motiver une opposition (non-déclaration, Art. 10). */
  forbidden: boolean;
  sourceRef?: string;
  status: OppositionMotifStatus;
  createdBy: string;
  createdAt: string;
  updatedBy?: string;
  validatedBy?: string;
  validatedAt?: string;
  /** SEC-30 : révision lue, renvoyée à la validation. */
  revision?: number;
  /** Bloc du formulaire Annexe 3 — absent pour un motif hors Annexe 3 (ex. non-déclaration, origine pédagogique UAR). */
  category?: OppositionMotifCategory;
  /** `true` : une précision écrite (`reason`) est exigée, comme sur le formulaire papier (date, argumentation, « Autre »). */
  requiresText: boolean;
}

/** `GET /referential/wilayas` — seuls les champs utiles à la saisie des populations. */
export interface WilayaRef {
  code: string;
  name: string;
}

export type PopulationSourceType = 'RECENSEMENT_RGPH' | 'ESTIMATION_ONS' | 'AUTRE';

export interface WilayaPopulation {
  id: string;
  wilayaCode: string;
  referenceYear: number;
  population: number;
  sourceType: PopulationSourceType;
  sourceRef: string;
  createdBy: string;
  createdAt: string;
  /** Faux si l'année précède le périmètre actuel de la wilaya : jamais utilisée dans un calcul. */
  valid: boolean;
  invalidReason?: string;
  /** Wilaya mère (2026-11-12) : population antérieure au détachement d'une fille, utilisée jusqu'à cette année étudiée. */
  appliesUntilYear?: number;
  detachedWilaya?: string;
}

export interface PopulationImportRow {
  line: number;
  status: 'ACCEPTEE' | 'REJETEE';
  reason?: string;
  wilayaCode?: string;
  referenceYear?: number;
  population?: number;
}

/** Rapport d'import CSV des populations — tout ou rien : `written` est faux dès qu'une ligne est rejetée. */
export interface PopulationImportReport {
  fileName: string;
  totalRows: number;
  acceptedCount: number;
  rejectedCount: number;
  written: boolean;
  writtenCount: number;
  rows: PopulationImportRow[];
}

export interface PopulationReference {
  population: number;
  referenceYear: number;
  sourceType: PopulationSourceType;
  sourceRef: string;
}

export type IrsamIndicator = 'DELAI_MOYEN_REGLEMENT_RECOURS_JOURS';
export type IrsamStatus = 'SAISI' | 'VALIDE_UAR' | 'ARCHIVE';

export interface IrsamMeasureDefinition {
  startEvent: string;
  endEvent: string;
  scope: string;
}

export interface IrsamBenchmark {
  id: string;
  indicator: IrsamIndicator;
  value: number;
  periodFrom: string;
  periodTo: string;
  measureDefinition: IrsamMeasureDefinition;
  sourceRef: string;
  status: IrsamStatus;
  createdBy: string;
  createdAt: string;
  validatedBy?: string;
  validatedAt?: string;
}

/* ===================== Barème Art. 14 et catégories de véhicule (décision PO §5) ===================== */

export type BaremeVersionStatus = 'BROUILLON' | 'VALIDE_UAR' | 'ARCHIVE';

export interface BaremeCase {
  code: string;
  label: string;
  /** Parts de responsabilité en % ; partA + partB = 100. */
  partA: number;
  partB: number;
  createdBy: string;
  createdAt: string;
  updatedBy?: string;
}

export interface BaremeVersion {
  id: string;
  label: string;
  status: BaremeVersionStatus;
  sourceRef?: string;
  createdBy: string;
  createdAt: string;
  updatedBy?: string;
  validatedBy?: string;
  validatedAt?: string;
  cases: BaremeCase[];
  /** SEC-30 : révision lue, renvoyée à la validation. */
  revision?: number;
}

export type VehicleCategoryStatus = 'SAISI' | 'VALIDE_UAR';

export interface VehicleCategory {
  code: string;
  label: string;
  status: VehicleCategoryStatus;
  createdBy: string;
  createdAt: string;
  updatedBy?: string;
  validatedBy?: string;
  validatedAt?: string;
  /** SEC-30 : révision lue, renvoyée à la validation. */
  revision?: number;
}

/** Parts du cas couvrant le code déclaré, dans une version `VALIDE_UAR`. */
export interface TauxSelonBareme {
  baremeVersionId: string;
  versionLabel: string;
  partA: number;
  partB: number;
}

/** Saisie Art. 14 d'une déclaration : A = son assuré, B = la partie adverse. */
export interface DeclarationResponsabilite {
  circonstancesA?: number[];
  circonstancesB?: number[];
  baremeVersionId?: string;
  baremeCode?: string;
  vehicleCategoryA?: string;
  vehicleCategoryB?: string;
  responsabiliteDeclareeA?: number;
  responsabiliteDeclareeB?: number;
  tauxSelonBareme?: TauxSelonBareme;
}

/**
 * `ClaimView` — reflet exact de `ClaimViewDto` (back `claims/dto/claim.dto.ts`),
 * réponse de `GET /claims` et `GET /claims/:id`. Les champs ci-dessous hors du
 * premier bloc (identification minimale, déjà utilisée par FraudModule) sont
 * tous OPTIONNELS côté back (B.3/B.5, barème Art. 14, SEC-26/27) : présents
 * seulement une fois le dossier enrichi (appariement, responsabilité, etc.) —
 * jamais une valeur substituée côté front.
 */
export interface ClaimView {
  id: string;
  numEconstat: string;
  company: string;
  counterpartyCompany?: string;
  /** Retour client 2026-11-16 — agence gestionnaire chez la compagnie déclarante. */
  agency?: string;
  /** Retour client 2026-11-16 — agence de la partie adverse chez `counterpartyCompany`. */
  counterpartyAgency?: string;
  accidentDate?: string;
  wilaya?: string;
  estimatedAmount?: number;
  expertAmount?: number;
  /** Avis expert 06/12 : `CLOS_SANS_SUITE` — demande classée sans suite par la Commission (état final, sans effet financier). */
  state?: 'RECU' | 'A_APPARIER' | 'APPARIE' | 'ELIGIBLE' | 'HORS_IDA' | 'EN_RECOURS' | 'REGLE' | 'REJETE' | 'FORCLOS' | 'ANNULE' | 'CLOS_SANS_SUITE';
  createdAt?: string;
  commune?: string;
  accidentTime?: string;
  plateA?: string;
  plateB?: string;
  policeA?: string;
  policeB?: string;
  gpsLat?: number;
  gpsLng?: number;
  eligibilityVerdict?: 'ELIGIBLE_IDA' | 'HORS_IDA';
  eligibilityReasons?: string[];
  dateDemandeRecours?: string;
  dateDeclaration?: string;
  canalDeclaration?: 'ERP' | 'ECONSTAT' | 'IMPORT' | 'API';
  /** Identité de l'assuré (colonne 44, B.4) — affichage uniquement, lue depuis `Claim.raw`. */
  assureIdentite?: string;
  /** Identité de l'assuré B telle que déclarée par la compagnie A (colonne 45), lue depuis `Claim.raw`. */
  assureBIdentite?: string;
  circonstancesA?: number[];
  circonstancesB?: number[];
  baremeVersionId?: string;
  baremeCode?: string;
  vehicleCategoryA?: string;
  vehicleCategoryB?: string;
  constatAmiableSigneDeuxParties?: boolean;
  responsabiliteDeclareeA?: number;
  responsabiliteDeclareeB?: number;
  /** SEC-27 : critères d'éligibilité déclarés (non nominatifs). */
  nombreVehicules?: number;
  territoire?: 'ALGERIE' | 'ETRANGER';
  dommagesCorporelsDeclares?: boolean;
  /** SEC-26 : vrai si les champs nominatifs (plaque, police, assuré) d'une autre compagnie sont masqués (« •••• »). */
  masked?: boolean;
  /** Incident 2026-11-09 : présent si le dossier est `ANNULE` (annulation logique à quatre yeux). */
  cancellation?: CancellationStamp;
  /** Avis expert 30/11 : validité de la police A et lieu de l'accident (colonnes 15, 16, 10). */
  validiteADebut?: string;
  validiteAFin?: string;
  lieuAccident?: string;
  /** Avis expert 30/11 : champs non communiqués au lecteur (partie adverse avant recours) — affichés « Non communiqué ». */
  withheld?: string[];
  /** Avis expert 06/12 : demandes du dossier classées sans suite par la Commission (fiche seule). */
  classementsCommission?: ClaimClassement[];
}

/** Avis expert 06/12 — demande classée sans suite par la Commission : affaire, motif, PV signé, montant « non dû ». */
export interface ClaimClassement {
  recoursId: string;
  recoursReference: string;
  side: 'A' | 'B';
  from: string;
  to: string;
  /** Montant réclamé, non dû. */
  amount: number;
  caseId?: string;
  caseReference?: string;
  motif?: string;
  validatedBy?: string;
  validatedAt?: string;
  /** PV de classement signé (`GET /commission/cases/:caseId/pv.pdf`). */
  pvRef?: string;
}

/* ===================== Annulation logique à quatre yeux (incident 2026-11-09, INC-2026-11-09-01) =====================
 * Forme exacte de `CancellationStamp`/`FraudClosure` (back `common/cancellation/cancellation-stamp.ts`)
 * et de `CancellationRequestView` (back `cancellation/dto/cancellation.dto.ts`). Jamais de
 * suppression physique : l'élément annulé reste lisible, avec son motif et les deux personnes.
 */

/**
 * `ERREUR_SAISIE` (avis de l'expert métier 2026-11-09) : voie de correction d'un champ d'identité
 * (n° e-constat, compagnies), jamais rectifiable — annulation à quatre yeux puis nouvel import.
 * `DESISTEMENT_HORS_IDA` (lot 2) : une rectification rendrait hors IDA un dossier en recours — la
 * voie est le désistement (annulation du recours à quatre yeux), jamais la rectification.
 */
export const CANCELLATION_MOTIFS = ['DOUBLON_IMPORT', 'DONNEES_DE_RECETTE', 'DOUBLE_EMPLOI_RECOURS', 'ERREUR_SAISIE', 'DESISTEMENT_HORS_IDA'] as const;
/** Retours 22/11 : `ANNULATION_DIRECTE` — annulation en une étape, motif libre dans `note` / `reason`. */
export type CancellationMotif = (typeof CANCELLATION_MOTIFS)[number] | 'ANNULATION_DIRECTE';

/** Trace posée sur un dossier ou une ligne d'appariement annulé. */
export interface CancellationStamp {
  motif: CancellationMotif;
  /** Référence de la fiche de décision (ex. INC-2026-11-09-01). */
  decisionRef: string;
  /** Annulation directe : motif saisi par la personne qui annule. */
  reason?: string;
  /** Id de la demande d'annulation. */
  requestId: string;
  proposedBy: string;
  approvedBy: string;
  at: string;
  /** Recours conservé dont l'élément annulé faisait double emploi, le cas échéant. */
  keptRef?: string;
}

/** Clôture qualifiée d'une alerte fraude : son contenu (preuve) n'est jamais modifié. */
export interface FraudClosure {
  qualification: string;
  decisionRef: string;
  requestId: string;
  proposedBy: string;
  approvedBy: string;
  at: string;
}

export const CANCELLATION_REQUEST_STATUSES = ['A_APPROUVER', 'APPLIQUEE', 'REJETEE'] as const;
export type CancellationRequestStatus = (typeof CANCELLATION_REQUEST_STATUSES)[number];

export interface CancellationBlocking {
  code: string;
  message: string;
}

/** Éléments visés par une demande, tels qu'affichés à l'approbateur (aperçu). */
export interface CancellationTargets {
  claims: { id: string; company: string; numEconstat?: string; state: string }[];
  recours: { id: string; reference: string; fromState: string; keptRef?: string; claimCancelled: boolean }[];
  matchItems: number;
  fraudCases: number;
}

/** Compte rendu d'une demande appliquée. */
export interface CancellationReport {
  claims: number;
  /** Dossiers annulés (demandes appliquées depuis le 22/11). */
  claimRefs?: Array<{ id: string; numEconstat?: string; company: string }>;
  recours: string[];
  matchItems: number;
  fraudCases: number;
  claimsRestored: number;
}

export interface CancellationRequestView {
  id: string;
  reference: string;
  motif: CancellationMotif;
  decisionRef: string;
  note?: string;
  archiveSha256?: string;
  status: CancellationRequestStatus;
  proposedBy: string;
  proposedAt: string;
  decidedBy?: string;
  decidedAt?: string;
  rejectReason?: string;
  /** Aperçu recalculé sur l'état réel (demande `A_APPROUVER`) — absent dans la liste. */
  targets?: CancellationTargets;
  blocking?: CancellationBlocking[];
  report?: CancellationReport;
}

/** Corps de `POST /cancellations/preview` et `POST /cancellations`. */
export interface CancellationProposal {
  motif: CancellationMotif;
  /** `^[A-Z0-9][A-Z0-9-]{2,63}$` */
  decisionRef: string;
  note?: string;
  /** 64 caractères hexadécimaux. */
  archiveSha256?: string;
  claimIds: string[];
  recours: { id: string; keptRef?: string }[];
  fraudCaseIds?: string[];
  includeFraudCasesOfClaims?: boolean;
  fraudQualification?: string;
}

export interface CancellationPreview {
  targets: CancellationTargets;
  blocking: CancellationBlocking[];
}

/* ===================== Rectification d'un dossier importé (avis de l'expert métier 2026-11-09, lot 1) =====================
 * Forme exacte de `ClaimRevisionView` et de `RectifyClaimDto` (back `claims/claim-rectification.service.ts`,
 * `claims/dto/claim-rectification.dto.ts`). Versions immuables ; seule la compagnie adverse accepte ou refuse (plus de visa de la place, 16/12).
 */

export const RECTIFICATION_MOTIFS = ['ERREUR_SAISIE', 'PIECE_RECUE', 'RAPPORT_EXPERTISE', 'DEMANDE_ASSURE', 'CORRECTION_REFERENTIEL', 'DECISION_COMMISSION', 'AUTRE'] as const;
export type RectificationMotif = (typeof RECTIFICATION_MOTIFS)[number];

/**
 * Lot 2 : `A_ACCEPTER_ADVERSE` (recours ouvert, demande défavorable à l'adverse : acceptation
 * expresse dans le délai, puis visa), `REFUSEE_ADVERSE` (refus exprès) et `EXPIREE` (silence de
 * l'adverse au-delà du délai = refus).
 */
export const CLAIM_REVISION_STATUSES = ['A_ACCEPTER_ADVERSE', 'A_VALIDER', 'APPLIQUEE', 'REJETEE', 'REFUSEE_ADVERSE', 'EXPIREE'] as const;
export type ClaimRevisionStatus = (typeof CLAIM_REVISION_STATUSES)[number];

/** Catégories de champs du modèle d'import (back `claim-rectification.rules.ts`). */
export type RectificationFieldCategory = 'C1' | 'C2' | 'C3a' | 'C3b' | 'C3c' | 'C3d' | 'C3e' | 'C4';

/** Un champ modifié ; pour la compagnie adverse, un champ C2 arrive `{ field, category, masked: true }`, sans valeur. */
export interface ClaimRevisionChange {
  field: string;
  category: string;
  before?: unknown;
  after?: unknown;
  masked?: boolean;
}

export interface ClaimRevisionView {
  id: string;
  claimId: string;
  /** Numéro de version — attribué seulement quand la rectification est appliquée. */
  version?: number;
  status: ClaimRevisionStatus;
  changes: ClaimRevisionChange[];
  motif: RectificationMotif;
  motifText?: string;
  /** Pièce justificative déjà déposée sur le dossier. */
  documentId?: string;
  verdictBefore?: string;
  verdictAfter?: string;
  stateBefore?: string;
  stateAfter?: string;
  requestedBy: string;
  requestedByRole: string;
  /** Lot 2 — compagnie déclarante qui a demandé la rectification. */
  requestedForCompany?: string;
  requestedAt: string;
  decidedAt?: string;
  rejectReason?: string;
  /** Lot 2 — compagnie adverse (débitrice du recours) appelée à accepter une demande qui lui est défavorable. */
  adverseCompany?: string;
  /** Lot 2 — échéance (ISO) de la réponse de l'adverse ; le silence au-delà vaut refus (`EXPIREE`). */
  adverseDeadline?: string;
  adverseResponse?: AdverseResponse;
  adverseDecidedBy?: string;
  adverseDecidedAt?: string;
  /** Motif du refus exprès de l'adverse. */
  adverseReason?: string;
  /** Lot 2 — signaux d'alerte fraude levés à l'application (codes, `RECTIFICATION_SIGNALS`) ; vue complète seulement. */
  signals?: string[];
}

/** Réponse de la compagnie adverse à une demande de rectification (lot 2). */
export type AdverseResponse = 'ACCEPTEE' | 'REFUSEE' | 'EXPIREE';

/**
 * Retours client 30/11 — écran « Rectifications » (`GET /rectifications?filter=`) : filtre par statut,
 * du point de vue de l'appelant (envoyées par sa compagnie ou son agence, reçues comme adverse).
 */
export const RECTIFICATION_FILTERS = ['TOUTES', 'ENVOYEES', 'RECUES', 'ACCEPTEES', 'REFUSEES'] as const;
export type RectificationFilter = (typeof RECTIFICATION_FILTERS)[number];

/** Sens d'une demande pour l'appelant : envoyée (sa compagnie l'a demandée) ou reçue (sa compagnie est l'adverse). */
export type RectificationDirection = 'ENVOYEE' | 'RECUE';

/** Élément de `GET /rectifications` et réponse de `GET /rectifications/:id` (mêmes règles de masquage que l'historique). */
export interface RectificationItem extends ClaimRevisionView {
  /** N° de dossier (e-constat) ; vide si le dossier n'en a pas. */
  claimRef?: string;
  requesterCompany?: string;
  /** Absent pour la place (ni envoyée ni reçue). */
  direction?: RectificationDirection;
  /** Vrai si l'appelant peut accepter ou refuser la demande maintenant. */
  canDecide?: boolean;
}

export interface RectificationList extends Paginated<RectificationItem> {
  pageSize?: number;
  /** Compteurs par filtre, s'ils sont fournis par le serveur. */
  counts?: Partial<Record<RectificationFilter, number>>;
}

/**
 * Signaux d'alerte propres aux rectifications (lot 2, règle L3 — back `rectificationSignals`) :
 * `details.signal` d'un cas fraude `RECTIFICATION` et `ClaimRevisionView.signals`.
 */
export const RECTIFICATION_SIGNALS = [
  'BASCULE_ELIGIBLE',
  'MONTANT_SOUS_PLAFOND',
  'MONTANT_PROCHE_PLAFOND',
  'DATE_DANS_VALIDITE',
  'CLE_APRES_APPARIEMENT',
  'DOMMAGES_RETIRES',
  'VEHICULES_REDUITS',
  'RECTIFICATION_REACTIVE',
  'RAFALE',
] as const;

/** Corps de `POST /claims/:id/rectifications`. */
export interface RectificationRequest {
  /** `{ champ: valeur }` au format des cellules d'import, 30 champs au plus. */
  changes: Record<string, string>;
  motif: RectificationMotif;
  motifText?: string;
  documentId?: string;
}

/* ===================== Cockpit (écran 1, Module I) — B.11/HANDOFF ===================== */

/**
 * Complément additif (2026-10-18, rapprochement du guide illustré, écran 1,
 * §6.8-6.10) — reflet exact de `CockpitController.computeSummary` (back
 * `cockpit.module.ts`). Les 10 tuiles "Indicateurs de place" ; chaque champ
 * `*Pct`/`delaiMoyenAppariementJours` peut être `null` (pas encore de
 * donnée pour calculer un taux/une moyenne) — jamais une valeur inventée,
 * rendre un repère "non disponible" côté affichage (voir `formatPct`/
 * `formatDays`, même idiome que `/monitoring`).
 */
export interface CockpitIndicateursDePlace {
  declarationsDuMois: number;
  tauxAppariementPct: number | null;
  enAttenteAppariement: number;
  tauxHorsIdaPct: number | null;
  delaiMoyenAppariementJours: number | null;
  recoursForclos: number;
  compensationNetteT3: number;
  penalitesDeRetard: number;
  expertsActifs: number;
  expertsSuspendus: number;
  adherentsActifs: number;
  adherentsSuspendus: number;
}

/**
 * Positions nettes trimestrielles (additif) — remplace `barresNettes`
 * (conservé ci-dessous pour compatibilité) par la VRAIE compensation
 * trimestrielle (`SettlementModule`), plus précise qu'un proxy basé sur les
 * montants de dossiers. `positions` réutilise exactement `SettlementNet`
 * (même forme que `/settlement/quarter`, back `settlement.service.ts`).
 */
export interface CockpitPositionsNettesQuarter {
  quarter: string;
  positions: SettlementNet[];
  grossTotal: number;
  reductionPct: number;
}

export interface CockpitMonthlyDeclaration {
  month: string;
  declarations: number;
}

export interface CockpitTopWilaya {
  code: string;
  name: string;
  declarations: number;
}

/**
 * "Cycle conventionnel en cours" (additif) — SEULEMENT 3 étapes RÉELLES
 * (`saisie`/`synthese_annexe7`/`cloture_trimestre`) : le guide illustré en
 * montre 5, mais "Réunion UAR" (convocation Art.17) et "Règlements sous 8j"
 * (exécution Art.18) ne sont trackées par AUCUNE entité de ce backend (pas
 * de date de convocation, pas de suivi d'exécution des virements) — jamais
 * inventées pour coller au compte de la capture. Voir doc de classe
 * `CockpitController` (back) et HANDOFF.md.
 */
export interface CockpitCycleStep {
  key: string;
  label: string;
  article: string;
  done: boolean;
  detail?: string;
}

export interface CockpitCycleConventionnel {
  period: string;
  quarter: string;
  steps: CockpitCycleStep[];
}

/**
 * Alertes dérivées des VRAIS dépassements (`RecoursItem.timer.expired` et
 * dossiers de commission en dépassement Art.24) — jamais une alerte
 * inventée. `id` est l'identifiant réel préfixé par le back
 * (`recours-{id}`/`commission-{id}`), pas une référence formatée à part.
 */
export interface CockpitAlerteConventionnelle {
  id: string;
  /** Référence métier lisible de l'objet en alerte (`REC-…` ou `CSC-…`). */
  reference: string;
  from: string;
  to: string;
  description: string;
  article: string;
  detectedAt: string;
}

/** Retour client 14/12 — `GET /cockpit/overview?from=&to=` (écran « Pilotage », cockpit fusionné). */
export interface PilotageOverviewCost {
  code: string;
  name?: string;
  count: number;
  avgAmount: number;
}

export interface PilotageOverview {
  period: { from: string | null; to: string | null };
  kpis: { recoursEnCours: number; delaisDepasses: number; declarations: number; declarations24h: number; dossiers: number; dossiersIda: number; eligibiliteRatePct: number | null };
  compensation: { positions: { code: string; net: number }[] };
  appariement: { tauxAppariementPct: number | null; tauxAutoPct: number | null; enAttente: number; delaiMoyenJours: number | null; tauxHorsIdaPct: number | null };
  acteurs: { profile: 'ADMIN' | 'COMPAGNIE' | 'AGENCE' | 'COMMISSION'; active: number; suspended: number }[];
  monthlyDeclarations: { month: string; declarations: number }[];
  topWilayas: { code: string; name: string; declarations: number }[];
  coutMoyen: { global: number | null; parWilaya: PilotageOverviewCost[]; parCategorieVehicule: PilotageOverviewCost[] };
  updatedAt: string;
}

export interface CockpitSummary {
  kpis: {
    dossiersDuJour: number;
    aApparier: number;
    enRetard: number;
    compensationAVenir: number;
    recoursEnCours: number;
    delaisDepasses: number;
    appariementAutoPct: number | null;
    volumeBrutT3: number;
    reductionNettingPct: number;
  };
  sparklineDeclarations: number[];
  barresNettes: { company: string; net: number }[];
  indicateursDePlace: CockpitIndicateursDePlace;
  positionsNettesQuarter: CockpitPositionsNettesQuarter;
  monthlyDeclarations: CockpitMonthlyDeclaration[];
  topWilayas: CockpitTopWilaya[];
  cycleConventionnel: CockpitCycleConventionnel;
  alertesConventionnelles: CockpitAlerteConventionnelle[];
  commissionOverdue15dCount: number;
  updatedAt: string;
}

/* ===================== Matching (écran 2, Module A §6.3) — B.5/B.11 ===================== */

export type MatchLevel = 'AUTO' | 'MANUEL' | 'NON';
/** `ANNULE` (incident 2026-11-09) : ligne annulée logiquement — jamais renvoyée par la file. */
export type MatchStatus = 'A_CONFIRMER' | 'AUTO_CONFIRME' | 'CONFIRME_MANUEL' | 'REJETE' | 'COMPLEMENT' | 'ANNULE';
export type MatchFilter = 'TOUS' | 'AUTO' | 'A_CONFIRMER' | 'NON_APPARIES' | 'REGLES';
export type MatchDecisionAction = 'confirm' | 'reject' | 'complement' | 'link';

export interface MatchCriteria {
  econstatPartage: boolean;
  plaquesCroisees: boolean;
  policeCroisee: boolean;
  dateHeure: boolean;
  compagniesCroisees: boolean;
  gps: boolean;
}

export interface MatchQueueItem {
  id: string;
  /** Référence métier immuable de la ligne (`MAT-AAMMJJ-NNN`). */
  reference: string;
  refA: string;
  companyA: string;
  plateA: string;
  refB?: string;
  companyB?: string;
  plateB?: string;
  score: number;
  level: MatchLevel;
  status: MatchStatus;
  econstatShared: boolean;
  criteria: MatchCriteria;
  /** Auteur de la dernière décision — SEC-26 : « Compagnie X » ou « Opérateur de place » pour un lecteur d'une autre compagnie. */
  confirmedBy?: string;
  /** SEC-28 : compagnie de l'auteur de la dernière décision (`PLACE` pour un rôle place). */
  confirmedByCompany?: string;
  confirmedAt?: string;
  rejectReason?: string;
  at: string;
  /**
   * Champs additifs (2026-10-18, écran 2 "Vue de confrontation") — une
   * valeur par déclaration (A/B), forme exacte de `MatchQueueItemDto` (back
   * `matching.dto.ts`) : affichage uniquement, n'entrent dans aucun calcul
   * de score/niveau (toujours renvoyés par l'API, jamais recalculés ici —
   * règle d'or C.1). Volontairement PAS de "Conducteur"/modèle de
   * véhicule/point de choc/schéma d'accident : aucun de ces champs
   * n'existe dans le modèle 47 colonnes (voir HANDOFF.md).
   */
  accidentDateA?: string;
  accidentDateB?: string;
  wilayaA?: string;
  wilayaB?: string;
  assureAIdentite?: string;
  assureBIdentite?: string;
  canalDeclarationA?: FeedMode;
  canalDeclarationB?: FeedMode;
  /** N° police/attestation "soi-même" de chaque déclaration (même convention que `plateA`/`plateB`). */
  policeA?: string;
  policeB?: string;
  responsabiliteA?: DeclarationResponsabilite;
  responsabiliteB?: DeclarationResponsabilite;
  /** Vrai si A et B portent chacune un code de barème et que ces codes diffèrent. */
  divergence: boolean;
  /** SEC-03 : vrai si les champs nominatifs de l'autre compagnie sont masqués (« •••• ») tant que l'appariement n'est pas confirmé. */
  masked?: boolean;
  /** Dossier de la déclaration A — absent quand il appartient à une autre compagnie et que la ligne est masquée (SEC-03). */
  claimAId?: string;
  /** Dossier de la déclaration B — absent tant que rien n'est apparié, ou masqué pour l'autre compagnie (SEC-03). */
  claimBId?: string;
  /** Avis expert 30/11 : compagnie désignée comme partie adverse par la déclaration A (elle voit la déclaration seule). */
  adverseCompany?: string;
  /** Avis expert 30/11 : blocs non communiqués au lecteur avant recours (`responsabiliteA` / `responsabiliteB` : barème, taux, catégories). */
  withheld?: string[];
  /**
   * Avis expert 01/12 : agences A et B, servies seulement sur une ligne entre deux agences d'une MÊME compagnie
   * (`companyA === adverseCompany` ou `companyB`) : elles disent quelle agence est A et laquelle est B.
   */
  agencyA?: string;
  agencyB?: string;
  /** Retour client 16/12 : immatriculation du véhicule B telle que la déclaration A la donne. */
  declaredPlateB?: string;
}

/**
 * Avis expert 01/12 : une partie au sinistre (bloc « Parties au sinistre » de la fiche « Dossiers IDA »). Le serveur
 * applique la visibilité : un champ retenu est listé dans `withheld` (« Non communiqué ») ; jamais d'adresse, de
 * téléphone, d'e-mail, de RIB ni de date de naissance.
 */
export interface MatchParty {
  /** Code de l'assureur. */
  company?: string;
  /** Code agence. */
  agency?: string;
  agencyName?: string;
  /** Nom de l'assuré. */
  assureIdentite?: string;
  /** N° de police / attestation. */
  police?: string;
  /** Immatriculation. */
  plate?: string;
  /** Canal de déclaration. */
  canal?: FeedMode;
  /** Côté B : données telles que déclarées par A (B n'a pas de déclaration propre). */
  declaredByA?: boolean;
  /** Champs non communiqués au lecteur : `assureIdentite` | `police` | `plate`. */
  withheld?: string[];
}

/** Avis expert 01/12 : parties au sinistre (`GET /matching/:id`), absent quand le lecteur n'y a pas droit. */
export interface MatchParties {
  /** Dossier confirmé par B (ligne `AUTO_CONFIRME` / `CONFIRME_MANUEL`). */
  confirmed: boolean;
  /** Côté du lecteur (`null` : place, commission). */
  viewerSide?: 'A' | 'B' | null;
  a: MatchParty;
  b: MatchParty;
}

/** `GET /matching/:id` (`MatchItemDetailDto`) : la ligne + les id des dossiers, cible de `PATCH /claims/:id/responsabilite`. */
export interface MatchItemDetail extends MatchQueueItem {
  /** Vide (`''`) quand la déclaration A est celle d'une autre compagnie et que la ligne est masquée (SEC-03). */
  claimAId: string;
  /** Absent tant que rien n'est apparié, ou quand la ligne est masquée pour l'autre compagnie (SEC-03). */
  claimBId?: string;
  /** Avis expert 30/11 : le lecteur est la partie adverse désignée d'une déclaration seule et peut la confirmer ou s'y opposer. */
  adverseDecision?: boolean;
  /** Avis expert 01/12 : bloc « Parties au sinistre » (absent : lecteur non habilité, ex. Commission non saisie). */
  parties?: MatchParties;
}

/** Avis expert 01/12 (volet B) : motifs de refus de `GET /claims/:claimId/volet-b`. */
export type VoletBReason =
  | 'DOSSIER_NON_CONFIRME'
  | 'PART_A_NULLE'
  | 'PART_RESPONSABILITE_INCONNUE'
  | 'RECOURS_EXISTANT'
  | 'NON_PARTIE_ADVERSE'
  | 'DOSSIER_ANNULE'
  | 'DOSSIER_HORS_IDA'
  | 'ACTE_RESERVE_AGENCE';

/**
 * Avis expert 01/12 (volet B) — `GET /claims/:claimId/volet-b` : la partie B peut-elle présenter sa propre demande
 * d'indemnisation sur le dossier de A (dossier confirmé, part de responsabilité de A > 0 %) ?
 */
export interface VoletBEligibility {
  allowed: boolean;
  reason?: VoletBReason | string;
  message?: string;
  /** Part de responsabilité de A (%), information seulement (client 06/12 : le montant saisi n'est jamais divisé). */
  shareA?: number;
  /** Cas du barème du dossier. */
  baremeCode?: string;
  /** `RECOURS_EXISTANT` : demande de B déjà présentée. */
  existingRecoursId?: string;
  /** Demande de A liée (même dossier). */
  linkedRecoursId?: string;
}

/** Avis expert 01/12 (volet B) : corps de `POST /claims/:claimId/volet-b`. Client 06/12 : `amount` = montant réclamé saisi. */
export interface VoletBRequest {
  amount: number;
  expertiseRef?: string;
  reason?: string;
}

/** SEC-28 — `GET /matching/:id/decisions` : une décision de l'historique (ordre chronologique). */
export interface MatchDecisionHistoryEntry {
  id: string;
  action: MatchDecisionAction;
  previousStatus: MatchStatus;
  newStatus: MatchStatus;
  reason?: string;
  linkDeclId?: string;
  /** Auteur — « Compagnie X » / « Opérateur de place » pour un lecteur d'une autre compagnie. */
  decidedBy: string;
  decidedByRole: string;
  decidedByCompany?: string;
  decidedAt: string;
}

/** Statuts déjà tranchés : revenir dessus exige un motif (400 MOTIF_REQUIS, SEC-28). */
export const MATCH_TERMINAL_STATUSES: readonly MatchStatus[] = ['CONFIRME_MANUEL', 'REJETE', 'COMPLEMENT'];

export interface MatchCounters {
  TOUS: number;
  AUTO: number;
  A_CONFIRMER: number;
  NON_APPARIES: number;
  /** Retour client 2026-11-11 : dossiers dont le recours est réglé (absent d'une API antérieure). */
  REGLES?: number;
}

export interface MatchThresholds {
  autoThreshold: number;
  confirmThreshold: number;
}

export interface MatchDecisionResult {
  id: string;
  status: MatchStatus;
  decidedAt: string;
  decidedBy: string;
}

/* ===================== Import des dossiers (écran 3, Module XII) — B.4/B.11 ===================== */

export type ClaimColumnGroup = 'IDENTIFICATION' | 'ELIGIBILITE' | 'BAREME_ART14';

export interface ClaimColumnDef {
  index: number;
  key: string;
  label: string;
  group: ClaimColumnGroup;
  type: string;
  enumValues?: string[];
}

export type ClaimImportVerdict = 'ELIGIBLE_IDA' | 'HORS_IDA';

export interface ClaimImportRowResult {
  rowNumber: number;
  verdict: ClaimImportVerdict;
  reasons: string[];
  data: Record<string, unknown>;
  /**
   * Ligne refusée sans création de dossier (n° e-constat déjà déclaré, agence B = agence déclarante…). La compagnie A
   * est toujours celle du compte (24/11). Retour client 01/12 : compagnie B = compagnie déclarante (autre agence) est admise.
   */
  rejected?: boolean;
  /** Décision Product Owner 2026-10-25 : id du dossier créé pour cette ligne, si un dossier a été créé (ni `rejected`, ni HORS_IDA sans dossier). */
  claimId?: string;
  /**
   * Retour client 29/11 : `SINISTRE_DEJA_DECLARE_ADVERSE` (ligne refusée, dossier existant). Retour client 01/12 :
   * plus de `DECLARATION_MEME_COMPAGNIE` (accident entre deux agences d'une même compagnie = dossier IDA ordinaire).
   */
  code?: 'SINISTRE_DEJA_DECLARE_ADVERSE';
}

export interface ClaimImportReport {
  fileName: string;
  importedAt: string;
  totalRows: number;
  eligibleCount: number;
  ineligibleCount: number;
  /** SEC-02 : lignes refusées sans création de dossier (comptées aussi dans `ineligibleCount`). */
  rejectedCount: number;
  /** SEC-02 : compagnie au nom de laquelle les dossiers ont été créés. */
  company: string;
  rows: ClaimImportRowResult[];
  /** Valeurs des colonnes 48-53 ignorées : jamais un motif d'inéligibilité. */
  warnings: ClaimImportWarning[];
  /**
   * Retour client 29/11 : lignes NON créées parce que la partie adverse a déjà déclaré le même accident contre la
   * compagnie déclarante (le premier dossier déclaré fait foi) ; ligne refusée, code `SINISTRE_DEJA_DECLARE_ADVERSE`.
   * Absent d'un rapport produit avant cette règle.
   */
  alreadyDeclared?: ClaimImportAlreadyDeclared[];
}

/** Dossier existant déclaré par la partie adverse pour le même accident (`POST /claims/adverse-check`, rapport d'import). */
export interface AdverseDeclaredClaim {
  claimId: string;
  /** Référence affichée du dossier existant (« DOS-… »). */
  reference: string;
  /** Compagnie déclarante du dossier existant (la partie adverse de la nouvelle déclaration). */
  company: string;
  /** Agence déclarante du dossier existant, si connue. */
  agency?: string | null;
  accidentDate: string;
  /**
   * Profils prédéfinis, client 30/11 : le dossier existant désigne une AUTRE agence de la compagnie de l'appelant —
   * bloquant, mais non publié (`claimId` et `reference` vides, pas de lien).
   */
  withheld?: boolean;
}

export interface ClaimImportAlreadyDeclared extends AdverseDeclaredClaim {
  rowNumber: number;
}

/** Corps de `POST /claims/adverse-check` (retour client 29/11) : clés de l'accident saisies dans le formulaire. */
export interface AdverseCheckRequest {
  dateAccident: string;
  immatriculationA: string;
  immatriculationB: string;
  numPoliceA?: string;
  numPoliceB?: string;
  /** `COMPAGNIE/AGENCE` ou code compagnie (colonne 20 du modèle). */
  compagnieB: string;
}

/** Réponse de `POST /claims/adverse-check` : un dossier seulement s'il est visible de l'appelant (il en est la partie adverse). */
export interface AdverseCheckResponse {
  existing: AdverseDeclaredClaim | null;
  /** Avis expert 30/11 : dossiers PROCHES (date à un jour près, immatriculation à un caractère près…) : avertissement, jamais bloquant. */
  near?: AdverseDeclaredClaim[];
}

export interface ClaimImportWarning {
  rowNumber: number;
  /** N° de colonne dans le fichier (48 à 53). */
  column: number;
  columnKey: string;
  /** `FORMULE_NEUTRALISEE` (SEC-39) et `DECLARATION_CORRIGEE` (SEC-02/SEC-49) : avertissements, jamais un motif d'inéligibilité. */
  code: 'BAREME_NON_PUBLIE' | 'CIRCONSTANCE_INVALIDE' | 'FORMULE_NEUTRALISEE' | 'DECLARATION_CORRIGEE' | 'AGENCE_B_NON_RENSEIGNEE' | 'COLONNE_INCONNUE' | 'COLONNE_SANS_TITRE' | 'WILAYA_COMMUNE_IGNOREES' | 'DOSSIER_PROCHE';
  /** Avis expert 30/11 : `DOSSIER_PROCHE` — dossier proche de la partie adverse, à ouvrir. */
  claimId?: string;
  /** Retour client 26/11 : n° de colonne dans le FICHIER importé (lecture par titre), s'il diffère du modèle. */
  fileColumn?: number;
  message: string;
}

/* ===================== Échanges Annexes 2/3/4 — Recours (écran 4, Module B §6.4) — B.2/B.3 =====================
 * Forme exacte du vrai `RecoursModule` (`src/recours/dto/recours.dto.ts`, back) — corrigée après la revue
 * croisée sprint 3 (front construit avant que ce backend ne soit réel, jamais revérifié depuis) :
 * pas d'état 'ENVOYE' (7 vrais états dont REJETE), timer structuré (pas de date brute en champ plat), et la
 * transition se fait par `action` (RECOURS_ACTIONS), pas par état cible.
 */

/** `ANNULE` (incident 2026-11-09) : annulation logique à quatre yeux — exclu de `TOUS`, listé seulement sous son propre filtre. */
export const RECOURS_STATES = ['EN_ATTENTE', 'OPPOSITION', 'CONTESTATION', 'COMMISSION', 'REGLE', 'REJETE', 'FORCLOS', 'ANNULE'] as const;
export type RecoursState = (typeof RECOURS_STATES)[number];
export type RecoursFilter = 'TOUS' | RecoursState;

export const RECOURS_ACTIONS = [
  'accepter',
  'opposer',
  /** Historique uniquement — retirée le 2026-11-12 (Convention IDA, Art. 12 et 16). */
  'lever_opposition',
  'abandonner_recours',
  'contester',
  'accepter_contestation',
  'transmettre_commission',
  'cloturer_commission_favorable',
  'cloturer_commission_defavorable',
] as const;
export type RecoursAction = (typeof RECOURS_ACTIONS)[number];

/** Actions manuelles autorisées par état courant (miroir d'affichage de `ALLOWED_ACTIONS_BY_STATE`, back `recours.rules.ts`) — l'API reste seule juge, ceci n'évite qu'un 409 prévisible. */
export const RECOURS_ALLOWED_ACTIONS: Record<RecoursState, RecoursAction[]> = {
  EN_ATTENTE: ['accepter', 'opposer'],
  // Décision métier 2026-11-12 : la demanderesse conteste ou abandonne son recours (plus de « levée »).
  OPPOSITION: ['abandonner_recours', 'contester'],
  // Retour client 2026-11-08 : la compagnie destinataire peut accepter la contestation (→ réglé).
  CONTESTATION: ['accepter_contestation', 'transmettre_commission'],
  COMMISSION: ['cloturer_commission_favorable', 'cloturer_commission_defavorable'],
  REGLE: [],
  REJETE: [],
  FORCLOS: [],
  ANNULE: [],
};

export interface RecoursOppositionOrContestation {
  raisedAt: string;
  reason?: string;
  /** Opposition uniquement : code du motif (`GET /referential/opposition-motifs`), si un motif a été choisi. */
  reasonCode?: string;
  status: string;
  deadlineAt?: string;
  decidedAt?: string;
  /**
   * Contestation, client 06/12 : transmission à la Commission par la destinataire (acte de la partie B), automatique
   * (délai échu) ou, avant le 12/11, par la demanderesse ou la place ; et son motif facultatif.
   */
  transmittedBy?: 'DESTINATAIRE' | 'AUTOMATIQUE' | 'DEMANDERESSE' | 'PLACE';
  transmissionReason?: string;
}

/** Client 06/12 — décision de la Commission portée par la résolution du recours (entrée distincte du fil). */
export interface RecoursCommissionResolution {
  caseReference?: string;
  pvRef?: string;
  /** `RECOURS_FONDE` (« Recours rejeté »), `MONTANT_REVISE` (« Recours accepté »), `CLASSE_SANS_SUITE`, `RECOURS_REJETE` (antérieur). */
  outcome?: string;
  /** Montant final dû. */
  amount?: number;
  /** « Recours accepté » : montant réclamé remplacé. */
  previousAmount?: number;
}

export interface RecoursResolution {
  kind: string;
  at: string;
  note?: string;
  commission?: RecoursCommissionResolution;
}

/** Timer conventionnel courant — purement présentationnel (`CountdownBar`), aucun calcul côté front (C.1). */
export interface RecoursTimer {
  timerType: 'SILENCE_ART10' | 'OPPOSITION_ART12' | 'REPONSE_CONTESTATION' | 'FORCLUSION_ART19' | 'AUCUN';
  deadlineAt?: string;
  remainingDays: number;
  expired: boolean;
}

export interface RecoursItem {
  id: string;
  /** Référence métier immuable (`REC-AAAA-NNNNN`). */
  reference: string;
  claimId: string;
  /** N° e-constat du dossier (retour client 2026-11-08) — absent pour un recours dont le dossier est introuvable. */
  claimRef?: string;
  from: string;
  to: string;
  /**
   * Retour client 01/12 : agences demanderesse et destinataire ; elles décident du côté d'un compte « Agence » dans un
   * recours inter-agences (`from === to`). Avis expert 01/12 : servies pour TOUT recours quand elles sont connues
   * (côté B compris) ; un acte du côté d'une agence est réservé à cette agence (jamais au compte « Compagnie »).
   */
  fromAgency?: string;
  toAgency?: string;
  state: RecoursState;
  requestSentAt: string;
  responseAt?: string;
  opposition?: RecoursOppositionOrContestation;
  contestation?: RecoursOppositionOrContestation;
  commissionAt?: string;
  settledAt?: string;
  amount: number;
  resolution?: RecoursResolution;
  timer: RecoursTimer;
  createdAt: string;
  /** Retour client 01/12, cas 50/50 : recours croisé du même accident (sens opposé), `null` s'il n'y en a pas ou s'il est hors périmètre. */
  crossed?: RecoursCrossed | null;
  /** Retour client 01/12, cas 50/50 : responsabilité partagée (parts en %), `null` sinon. */
  responsibilitySplit?: RecoursResponsibilitySplit | null;
  /**
   * Avis expert 01/12 (volet B) : `B` = demande de la partie B sur le dossier de A (pas de seconde déclaration) ;
   * `from` = compagnie de B, `to` = compagnie de A ; `fromAgency`/`toAgency` côté agences (servis pour TOUT recours
   * quand ils sont connus).
   */
  side?: 'A' | 'B';
  /** Dommages de l'assuré créancier (base du calcul). */
  damageAmount?: number;
  /** Part de responsabilité du débiteur appliquée (%). */
  sharePct?: number;
  /** Référence de l'expertise / du rapport d'expert. */
  expertiseRef?: string;
  /** Côté B : demande de A liée. */
  linkedRecoursId?: string;
  /** Côté B : assuré de B (mêmes champs que les parties au sinistre, jamais de RIB ni de coordonnées privées). */
  claimant?: RecoursClaimant | null;
  /** Côté B : cas du barème du dossier. */
  baremeCode?: string;
  /** Avis expert 01/12 : litige commun sur la responsabilité (les deux demandes du dossier). */
  dispute?: RecoursDispute | null;
}

/** Avis expert 01/12 (volet B) : assuré de la partie B, créancière de sa propre demande. */
export interface RecoursClaimant {
  company?: string;
  agency?: string;
  agencyName?: string;
  assureIdentite?: string;
  police?: string;
  plate?: string;
}

/** Avis expert 01/12 : litige commun sur la responsabilité — une seule escalade, portée par la demande « lead ». */
export interface RecoursDispute {
  scope: 'RESPONSABILITE';
  leadRecoursId: string;
  since: string;
  /** Demande suspendue tant que le litige commun n'est pas tranché : aucune action des parties. */
  suspended: boolean;
  releasedAt?: string;
  /** Part de responsabilité de A retenue (%), une fois le litige tranché. */
  decidedResponsabiliteA?: number;
}

/** Retour client 01/12, cas 50/50 : l'autre recours du même accident (`from`/`to` inversés), servi par `GET /recours/:id`. */
export interface RecoursCrossed {
  id: string;
  reference: string;
  from: string;
  to: string;
  fromAgency?: string;
  toAgency?: string;
  amount: number;
  state: RecoursState;
  /** Avis expert 01/12 : côté de la demande adverse (`B` : demande de la partie B sur le dossier de A). */
  side?: 'A' | 'B';
  /** Avis expert 01/12 : demande adverse sur le MÊME dossier (volet B). */
  sameClaim?: boolean;
}

/**
 * Retour client 01/12, cas 50/50 : parts de responsabilité (Barème IDA) de l'assuré de la créancière (`from`) et de
 * celui de la débitrice (`to`) ; le recours réclame la part de la débitrice (« Montant (50 %) »).
 */
export interface RecoursResponsibilitySplit {
  creditorPct: number;
  debtorPct: number;
}

/** SEC-17 — `GET /recours/:id/history` (rôles place uniquement, 404 sinon) : une transition. */
export interface RecoursHistoryEntry {
  at: string;
  action: string;
  fromState?: string;
  toState: string;
  /** Identifiant stable de l'auteur (jamais le nom affiché). */
  actorId: string;
  actorRole: string;
  /** Compagnie partie au nom de laquelle l'acte est accompli. */
  onBehalfOf?: string;
  reason?: string;
  resolutionKind?: string;
  /** Incident 2026-11-09 (`action: 'annulation'`) : demande d'annulation et fiche de décision qui la fondent. */
  cancellationRequestId?: string;
  decisionRef?: string;
  commissionCaseId?: string;
  pvRef?: string;
}

export interface RecoursTransitionResult {
  id: string;
  state: RecoursState;
  timer: RecoursTimer;
  transitionedAt: string;
}

/* ===================== Cycle mensuel (écran 5, Module C §6.5) — B.2/B.3 =====================
 * Forme exacte de `CompanyMonthlySynthesisDto`/`MonthlySettlementDto` (back `settlement.dto.ts`).
 */

export type SettlementCompanyStatus = 'CLOTURE' | 'EN_COURS';

export interface SettlementMonthlyCompany {
  code: string;
  /** SEC-34 : nombre de recours RÉGLÉS dont le règlement tombe dans le mois. */
  claimsCount: number;
  /** SEC-34 : identique à `claimsCount` (la synthèse ne retient que les recours réglés, par mois de règlement). */
  resolvedCount: number;
  totalAmount: number;
  status: SettlementCompanyStatus;
  closedAt?: string;
  bordereauRef?: string;
}

export interface SettlementMonthly {
  period: string;
  companies: SettlementMonthlyCompany[];
}

/**
 * Compléments additifs (`GET /settlement/monthly/:period/summary`,
 * `GET /settlement/monthly/:period/annexe7`) — `SettlementMonthly` ci-dessus
 * reste le contrat figé inchangé (back `settlement.service.ts`). Backend
 * préparé en parallèle (autre worktree, pas encore mergé au moment de cette
 * passe front) — forme fixée avec l'agent Backend (`MonthlySummaryDto`/
 * `Annexe7Dto`, `settlement.dto.ts`), à revérifier après merge.
 */
export interface SettlementMonthlySummary {
  period: string;
  /** Recours RÉGLÉS dont le règlement (ou, à défaut, l'envoi) tombe dans le mois. */
  settledCount: number;
  totalAmount: number;
  /** Recours actuellement en opposition — exclus du circuit, toutes périodes confondues (RG-06). */
  excludedOppositionCount: number;
  /** Échéance de saisie, ISO simple (AAAA-MM-05) — jour CALENDAIRE (pas ouvré, aucun calendrier de jours fériés algériens disponible). */
  insertionDeadline: string;
}

export interface SettlementMonthlyAnnexe7Pair {
  from: string;
  to: string;
  /** Nombre de recours réglés pour cette paire orientée créancier→débiteur. */
  count: number;
  totalAmount: number;
}

/** Paires créancier(from)→débiteur(to) EXACTES, non nettées — pas de netting, contrairement à `/settlement/quarter`. */
export interface SettlementMonthlyAnnexe7 {
  period: string;
  pairs: SettlementMonthlyAnnexe7Pair[];
}

/* ===================== Compensation trimestrielle (écran 6, Module D §6.6) — B.2/B.3 =====================
 * Forme exacte de `QuarterlySettlementDto` (back `settlement.dto.ts`).
 */

/** Position bilatérale nettée : `from` = créancier net (reçoit), `to` = débiteur net (paie) — même convention que `RecoursItem.from`/`to`. */
export interface SettlementPosition {
  from: string;
  to: string;
  amount: number;
}

export interface SettlementNet {
  code: string;
  /** Positif = la compagnie doit recevoir ; négatif = elle doit payer. */
  net: number;
}

export interface SettlementQuarter {
  quarter: string;
  bordereau?: string;
  positions: SettlementPosition[];
  net: SettlementNet[];
  closedAt?: string;
  /** SEC-26 : absent pour les rôles compagnie. */
  closedBy?: string;
}

/**
 * Compléments additifs (`GET /settlement/quarter/:q/matrix`,
 * `GET /settlement/quarter/:q/summary`) — `SettlementQuarter` ci-dessus
 * reste le contrat figé inchangé (back `settlement.service.ts`).
 */
export interface SettlementMatrixCell {
  from: string;
  to: string;
  amount: number;
}

export interface SettlementQuarterMatrix {
  quarter: string;
  companies: string[];
  cells: SettlementMatrixCell[];
}

export interface SettlementQuarterSummary {
  quarter: string;
  grossTotal: number;
  bilateralNetTotal: number;
  multilateralNetTotal: number;
  reductionPct: number;
  settledCount: number;
  opposedCount: number;
}

/**
 * Clôtures trimestrielles enregistrées, TOUTES confondues (place entière,
 * aucun filtre de période) — `GET /settlement/quarter/closures`, forme
 * exacte de `QuarterlyClosureDto` (back `settlement.dto.ts`). Introduit pour
 * l'écran 4 "Échanges Annexes 2/3/4" (sous-onglets REGLE) : décision Product
 * Owner 2026-10-18, distinguer "Accepté/silence" (trimestre du recours réglé
 * — `RecoursItem.settledAt` — pas encore clôturé) de "Réglé/compensé"
 * (trimestre déjà clôturé) est PUREMENT côté client (croisement avec cette
 * liste, voir `quarterOf`/classification dans `exchanges/page.tsx`) :
 * aucun nouvel état de `RECOURS_STATES` ni filtre backend correspondant.
 */
export interface SettlementQuarterClosure {
  period: string;
  closedAt: string;
  closedBy?: string;
  bordereauRef?: string;
}

/**
 * Avancement du lot trimestriel (Diagramme 2, Art. 16-18) —
 * `GET /settlement/quarter/:q/pipeline`, forme exacte de
 * `QuarterlyPipelineDto`/`PipelineStepViewDto` (back
 * `settlement-pipeline.dto.ts`). Étapes 1-4 réalisées via
 * `POST /settlement/quarter/:q/pipeline/:step/complete` ; l'étape 5
 * (`PV_REGLEMENT`) découle de la clôture trimestrielle.
 */
export const PIPELINE_STEPS = ['SAISIE', 'SYNTHESE_ANNEXE_7', 'TRANSMISSION_ANNEXE_8', 'SYNTHESE_GLOBALE_REUNION', 'PV_REGLEMENT'] as const;
export type PipelineStep = (typeof PIPELINE_STEPS)[number];
export const MANUAL_PIPELINE_STEPS: readonly PipelineStep[] = ['SAISIE', 'SYNTHESE_ANNEXE_7', 'TRANSMISSION_ANNEXE_8', 'SYNTHESE_GLOBALE_REUNION'];
export type PipelineStepStatus = 'DONE' | 'EN_COURS' | 'A_VENIR';

export interface PipelineStepView {
  step: PipelineStep;
  label: string;
  article: string;
  status: PipelineStepStatus;
  dueDate: string;
  overdue: boolean;
  completedAt?: string;
  /** SEC-26 : absent pour les rôles compagnie. */
  completedBy?: string;
  /** SEC-26 : absent pour les rôles compagnie. */
  note?: string;
}

export interface QuarterlyPipeline {
  quarter: string;
  steps: PipelineStepView[];
}

// `PriceGrid`/`PriceGridMetric` (grille tarifaire des règlements, B.8,
// `GET /pricing/grid`) sont définis plus bas avec `InvoiceLine`/
// `MeteringInvoice` (section Métrologie) — réutilisés ici par `/quarter`
// (bordereau trimestriel, même grille que `/metering`), pas redéfinis.

/* ===================== Commission (écran 7, Module E §6.7) — B.2 =====================
 * Forme exacte de `CommissionCaseViewDto`/`SanctionViewDto` (back `commission.dto.ts`). Routes réelles sous
 * `/commission/cases` (pas `/commission/:id`), voir `commission.controller.ts`.
 */

/**
 * Incident 2026-11-09 : deux issues supplémentaires, toujours à quatre yeux — `CLASSE_SANS_SUITE`
 * (affaire sans objet) et `RAPPORTE` (prononcé rapporté par un PV rectificatif ; le PV initial
 * n'est jamais modifié).
 */
export const COMMISSION_CASE_STATUSES = ['A_INSTRUIRE', 'EN_DELIBERE', 'PRONONCE', 'CLASSE_SANS_SUITE', 'RAPPORTE'] as const;
export type CommissionCaseStatus = (typeof COMMISSION_CASE_STATUSES)[number];

/** Affaire close : plus de délai à courir (même règle que `isCaseClosed`, back `commission.rules.ts`). */
export function isCommissionCaseClosed(status: CommissionCaseStatus): boolean {
  return status === 'PRONONCE' || status === 'CLASSE_SANS_SUITE' || status === 'RAPPORTE';
}

/** Classement sans suite : proposé par un membre, validé par un AUTRE (`validatedBy`). */
export interface CommissionClassement {
  motif: string;
  proposedBy: string;
  proposedAt: string;
  validatedBy?: string;
  validatedAt?: string;
}

/** PV rectificatif : proposé par un membre, signé par un AUTRE (`signedBy`) ; `ref` générée par le serveur. */
export interface CommissionRapport {
  motif: string;
  proposedBy: string;
  proposedAt: string;
  ref?: string;
  signedBy?: string;
  signedAt?: string;
  sanctionsRapportees?: string[];
  /** Avis expert 06/12 : PV rectificatif de réouverture d'une affaire classée sans suite. */
  reouverture?: boolean;
}

export interface CommissionDecision {
  /** Client 06/12 : `RECOURS_FONDE` = « Recours rejeté », `MONTANT_REVISE` = « Recours accepté » ; `RECOURS_REJETE` : antérieur. */
  outcome: string;
  motif?: string;
  /** Client 06/12 — « Recours accepté » : montant à payer fixé par la Commission. */
  amount?: number;
}

export interface CommissionPv {
  signedBy: string;
  signedAt: string;
  ref: string;
}

export interface CommissionCase {
  id: string;
  /** Référence métier immuable (`CSC-AAAA-NNN`). */
  reference: string;
  recoursId: string;
  /** Référence métier du recours (`REC-…`), dénormalisée à l'ouverture du dossier. */
  recoursReference?: string;
  /** N° e-constat du dossier (via le recours lié) — retour client 2026-11-08, colonne « N° dossier ». */
  claimRef?: string;
  claimId: string;
  companyA: string;
  companyB: string;
  /** Agences des parties (créancière A, débitrice B), lues sur le dossier du recours lié. */
  agencyA?: string;
  agencyB?: string;
  amount: number;
  motif: string;
  status: CommissionCaseStatus;
  scheduledAt: string;
  decidedAt?: string;
  decision?: CommissionDecision;
  pv?: CommissionPv;
  /** Incident 2026-11-09 : classement sans suite (proposition, puis validation par un second membre). */
  classement?: CommissionClassement;
  /** Incident 2026-11-09 : PV rectificatif (proposition, puis signature par un second membre). */
  rapport?: CommissionRapport;
  createdAt: string;
  /** Décision Product Owner 2026-10-26 : jours écoulés depuis l'ouverture (0 si déjà `PRONONCE`). */
  daysOpen: number;
  /** `true` si encore ouvert au-delà des 15 jours ouvrés de l'Art. 24. */
  overdue: boolean;
  /** Q3b, avis expert 30/11 : l'utilisateur connecté est un membre DÉPORTÉ sur ce dossier (sa compagnie est partie). */
  deporte?: boolean;
  /** Avis expert 06/12 — affaire classée : date limite de la demande motivée de réouverture (PV rectificatif). */
  reouvertureJusquau?: string;
}

export interface CommissionPenaltyResult {
  id: string;
  commissionCaseId?: string;
  companyCode: string;
  type: string;
  amount?: number;
  reason: string;
  orderedAt: string;
  orderedBy: string;
  status: SanctionStatus;
}

export interface CommissionPvSignResult extends CommissionCase {}

/**
 * KPI de synthèse (`GET /commission/summary`, additif) — codé par le Tech
 * Lead en parallèle sur ce même sprint ; forme vérifiée contre
 * `CommissionSummaryDto` réel (back `commission.dto.ts`, déjà mergé au
 * moment de cette passe front).
 */
export interface CommissionSummary {
  /** Dossiers non encore tranchés (status A_INSTRUIRE ou EN_DELIBERE). */
  pendingCount: number;
  /** Parmi les dossiers pendants, ceux ouverts depuis plus de 15 jours (Art. 24). */
  overdue15dCount: number;
  /** Dossiers PRONONCE avec décision RECOURS_FONDE. */
  recoursFondesCount: number;
  /** Oppositions réputées fondées à défaut de contestation (Art. 12, RecoursModule — indépendant des dossiers de commission). */
  oppositionsFondeesCount: number;
}

export type SanctionType = 'PENALITE_FINANCIERE' | 'AVERTISSEMENT' | 'SUSPENSION';

/**
 * `GET /commission/sanctions` (réel, déjà existant avant cette passe —
 * jusqu'ici jamais affiché côté front, voir HANDOFF.md). Forme exacte de
 * `SanctionViewDto` (back `commission.dto.ts`) — enregistrement séparé lié
 * par `commissionCaseId`, pas embarqué dans `CommissionCase`.
 */
/** SEC-32 : une pénalité/sanction proposée n'est prononcée qu'après le contreseing d'un second membre. */
/** `RAPPORTEE` (incident 2026-11-09) : pénalité/sanction d'une affaire dont le prononcé a été rapporté par PV rectificatif. */
export type SanctionStatus = 'A_CONTRESIGNER' | 'PRONONCEE' | 'RAPPORTEE';

export interface Sanction {
  id: string;
  commissionCaseId?: string;
  companyCode: string;
  type: SanctionType;
  /** Absent pour une sanction non financière (ex. AVERTISSEMENT). */
  amount?: number;
  reason: string;
  orderedAt: string;
  orderedBy: string;
  status: SanctionStatus;
  countersignedBy?: string;
  countersignedAt?: string;
}

/**
 * Adhésions et retraits (Chapitre VI, Art. 30-35) — `GET|POST
 * /commission/membership-requests`, forme exacte de
 * `MembershipRequestViewDto` (back `membership.dto.ts`).
 */
export const MEMBERSHIP_TYPES = ['ADHESION', 'RETRAIT'] as const;
export type MembershipType = (typeof MEMBERSHIP_TYPES)[number];

export const MEMBERSHIP_STATES = ['RECUE', 'ACCEPTEE', 'REJETEE', 'EFFECTIVE', 'ANNULEE'] as const;
export type MembershipState = (typeof MEMBERSHIP_STATES)[number];

export interface MembershipRequest {
  id: string;
  type: MembershipType;
  state: MembershipState;
  companyId?: string;
  companyCode?: string;
  candidateName?: string;
  agrementRef?: string;
  receivedAt: string;
  /** RETRAIT uniquement, calculée par le back. */
  effectiveDate?: string;
  /** SEC-47 : référence du courrier reçu. */
  letterRef?: string;
  decidedAt?: string;
  decidedBy?: string;
  decisionNote?: string;
  createdBy: string;
  createdAt: string;
}

export interface CreateMembershipRequest {
  type: MembershipType;
  receivedAt: string;
  /** SEC-47 : référence du courrier reçu, obligatoire. */
  letterRef: string;
  /** RETRAIT : identifiant (UUID) de la compagnie au référentiel. */
  companyId?: string;
  candidateName?: string;
  agrementRef?: string;
}

/* ===================== Journal scellé (écran 13, Module XI) — B.2/B.3 =====================
 * Reflet de `LedgerModule` — chaînage SHA-256 réel (`hash(n)=f(event,hash(n-1))`,
 * `GET /ledger/verify`), désormais append-only en base (`ledger_entry`), repli
 * mémoire équivalent si PostgreSQL absent (voir ARCHITECTURE.md back).
 */

export interface LedgerEntry {
  id: string;
  type: string;
  ref: string;
  actor: string;
  summary: string;
  at: string;
  hash: string;
  prevHash: string | null;
  /** Numéro d'ordre dans le journal (séquence d'écriture), indépendant des filtres — « #241 ». */
  seq?: number;
}

export interface LedgerVerifyResult {
  valid: boolean;
  brokenAt?: string;
  /** Champs ajoutés par le backend (scellement HMAC) — optionnels côté interface. */
  reason?: string;
  entries?: number;
  legacyEntries?: number;
  headHash?: string;
  checkedAt?: string;
}

/* ===================== Monitoring assureurs (écran 8, Module F §6.8) — mock (pondérations réelles) ===================== */

/** Clés de pondération du scoring composite — B.2 écran 8 (affichage uniquement, calcul API). */
export interface MonitoringWeights {
  delais: number;
  silences: number;
  oppositions: number;
  qualiteDonnees: number;
  forclusions: number;
  demandesTardives: number;
  penalites: number;
}

/** Forme exacte d'une composante de `details` (back) — corrigée après la revue croisée sprint 3 : ce n'est pas un simple nombre. */
export interface MonitoringComponentValue {
  value: number | null;
  dataSource: 'REEL' | 'NON_DISPONIBLE';
  sampleSize: number;
}

/**
 * Compléments additifs (écran 8, guide illustré) — `MonitoringCompanyScore`/
 * `MonitoringScores` ci-dessus restent le contrat figé inchangé, complétés
 * sans suppression de champ (back `monitoring.scoring.ts`/`monitoring.service.ts`).
 * `profile` : comptes/taux BRUTS réels (sens d'affichage du guide, ex.
 * "Silences" = taux brut, PAS l'inverse du score de conformité `details.silences`).
 */
export interface MonitoringCompanyProfile {
  onTimeResponsePct: number | null;
  avgResponseDays: number | null;
  oppositionsEmisesCount: number;
  oppositionsSubiesCount: number;
  silencesCount: number;
  contestationsCount: number;
  forclosCount: number;
  silencesRatePct: number | null;
  oppositionsRatePct: number | null;
}

export interface MonitoringCompanyScore {
  code: string;
  /** `null` si toutes les composantes sont `NON_DISPONIBLE` pour cette compagnie. */
  score: number | null;
  /** Note lettrée dérivée de `score` (affichage uniquement) — `null` si `score` est `null`. */
  grade: 'A' | 'B' | 'C' | 'D' | null;
  rank: number;
  /** SEC-26 : absent pour une AUTRE compagnie que celle d'un rôle compagnie (classement seul). */
  details?: Record<keyof MonitoringWeights, MonitoringComponentValue>;
  /** SEC-26 : absent pour une AUTRE compagnie que celle d'un rôle compagnie. */
  profile?: MonitoringCompanyProfile;
}

export interface MonitoringScores {
  weights: MonitoringWeights;
  companies: MonitoringCompanyScore[];
  notes: string[];
  /** Fenêtre Art.10 réellement configurée (jours) — RecoursService.getTimerConfig().silenceDays, PAS les "10 j" du guide illustré (voir HANDOFF.md). */
  silenceDays: number;
  /** Seuil (%) au-delà duquel le bandeau "oppositions fréquentes" (§6.8) s'affiche pour une compagnie. */
  oppositionAlertThresholdPct: number;
}

/** `GET /monitoring/companies/:code/journeys` — une étape RÉELLEMENT persistée du parcours d'un recours (voir `buildRecoursJourneySteps`, back `recours.rules.ts`). Un recours a 1 à 5 étapes réelles, JAMAIS un compte fixe 8/11 (voir HANDOFF.md). */
export interface MonitoringJourneyStep {
  key: 'annexe2' | 'annexe3' | 'annexe4' | 'commission' | 'resolution';
  at: string;
}

/** "Vue par dossier — parcours complet" (écran 8), scopée à une compagnie. */
export interface MonitoringJourney {
  id: string;
  /** Référence métier du recours (`REC-…`). */
  reference: string;
  claimId: string;
  direction: 'EMIS' | 'RECU';
  counterparty: string;
  amount: number;
  state: string;
  steps: MonitoringJourneyStep[];
  requestSentAt: string;
}

/* ===================== Anti-fraude (écran 9, Module G §6.9) — mock ===================== */

export type FraudSeverity = 'ELEVEE' | 'MOYENNE' | 'FAIBLE';
/**
 * Forme exacte de `FraudCaseViewDto` (back) — corrigée après la revue croisée
 * sprint 3 : un cas a un seul `type` (pas une liste `signals`). `VELOCITE_
 * ADHERENT` et `plateA` ajoutés (additif, 2026-10-18, `fraud.dto.ts` ↔
 * `fraud.detection.ts` back) : 6ᵉ détection (rafale de déclarations du même
 * adhérent le même jour) + plaque jointe côté back sur le premier dossier
 * lié ayant une plaque renseignée (`undefined` si aucun).
 */
/** Rectification lot 2 (2026-11-09) : `RECTIFICATION` (signal dans `details.signal`) et `ECONSTAT_VARIANTE` (n° « -bis », « -ter »). */
export type FraudCaseType = 'DOUBLON' | 'ECONSTAT_REUTILISE' | 'RECURRENCE_VEHICULE' | 'MONTANT_CALIBRE' | 'INCOHERENCE_AB' | 'VELOCITE_ADHERENT' | 'RECTIFICATION' | 'ECONSTAT_VARIANTE';

export interface FraudCase {
  id: string;
  type: FraudCaseType;
  score: number;
  severity: FraudSeverity;
  claimIds: string[];
  companiesInvolved: string[];
  details: Record<string, unknown>;
  detectedAt: string;
  /** Plaque du premier dossier lié ayant une plaque renseignée — `undefined` possible, rendre `—` côté affichage (jamais fabriquer de valeur). */
  plateA?: string;
  /** SEC-26, rôle compagnie seulement : nombre de dossiers d'autres compagnies dans le cas (leurs id ne sont pas publiés). */
  counterpartClaims?: number;
  /** SEC-26, rôle compagnie seulement : nombre d'autres compagnies impliquées (leurs codes ne sont pas publiés). */
  counterpartCompanies?: number;
  /** Incident 2026-11-09 : présent si l'alerte a été close avec qualification (quatre yeux) — son contenu ne change pas. */
  closure?: FraudClosure;
}

/** SEC-36 — couverture de la dernière analyse anti-fraude. */
export interface FraudAnalysisStatus {
  claimsAnalyzed: number;
  /** Vrai si le plafond d'analyse a été atteint : les dossiers les plus anciens n'ont pas été analysés. */
  truncated: boolean;
  computedAt?: string;
}

/** `GET /fraud/cases` : page de cas + couverture de l'analyse (SEC-36). */
export interface FraudCasesPage extends Paginated<FraudCase> {
  analysis?: FraudAnalysisStatus;
}

export type FraudActionType = 'APPARIEMENT_MANUEL' | 'DELIAGE' | 'RELIAGE' | 'TRANSMISSION_TARDIVE';

export interface FraudAction {
  id: string;
  type: FraudActionType;
  actor: string;
  /** Présent pour `TRANSMISSION_TARDIVE` (dossier concerné). */
  claimId?: string;
  /** Présent pour `APPARIEMENT_MANUEL`/`DELIAGE`/`RELIAGE` (décision `MatchingModule` observée). */
  matchId?: string;
  details?: Record<string, unknown>;
  at: string;
}

/**
 * Signaux groupés par catégorie pour un adhérent (écran 9, panneau de détail,
 * additif 2026-10-18) — `GET /fraud/adherents/:company/signals`, forme exacte
 * de `FraudSignalGroupDto` (back `fraud.dto.ts`). N'affecte pas `FraudCase`
 * ci-dessus (simple agrégation en lecture, voir `fraud.service.ts`
 * `signalsByAdherent`).
 */
export type FraudSignalGroup = 'DOUBLONS_ECONSTAT' | 'RESEAU_RECURRENCE' | 'MONTANTS_PLAFOND' | 'INCOHERENCES_AB' | 'VELOCITE' | 'RECTIFICATIONS';

export interface FraudSignalGroupResult {
  group: FraudSignalGroup;
  count: number;
  maxScore: number;
  cases: FraudCase[];
}

/* ===================== Métrologie & facturation (écran 10, Module G §6.9 / B.8) — grille réelle, mesures mock ===================== */

export interface PriceGridMetric {
  metric: string;
  label: string;
  unit: string;
  includedQuota: number;
  unitPrice: number;
}

export interface PriceGrid {
  version: string;
  effectiveFrom: string;
  subscription: { label: string; monthly: number };
  metrics: PriceGridMetric[];
}

export interface InvoiceLine extends PriceGridMetric {
  measured: number;
  facturable: number;
  amount: number;
}

/** SEC-37 : `SIMULEE` — facture calculée sur une consommation simulée, jamais émise. Retour client 2026-11-05 : servie aussi en production (voir le bandeau `metering.invoice.simulatedNote`), plus un blocage serveur systématique. */
/** Retours 22/11 : `PROVISOIRE` — consommation réelle, facture calculée mais ni émise ni exigible. */
export type InvoiceStatus = 'SIMULEE' | 'PROVISOIRE' | 'EMISE' | 'PAYEE' | 'EN_RETARD';

export interface MeteringInvoice {
  company: string;
  period: string;
  gridVersion: string;
  subscription: { label: string; monthly: number };
  lines: InvoiceLine[];
  totalHT: number;
  totalTVA: number;
  totalTTC: number;
  status: InvoiceStatus;
  /** SEC-37 : vrai pour une facture simulée. */
  simulated?: boolean;
}

/**
 * Historique mensuel d'une métrique (graphe "Consommation mensuelle",
 * écran 10 guide illustré) — `GET /metering/{company}/{period}/history/
 * {metric}`, additif, MOCK déterministe côté back (voir
 * `metering.service.ts`, `buildMeasuredHistory`), PAS une vraie série
 * temporelle collectée.
 */
export interface MeteringHistoryPoint {
  period: string;
  value: number;
}

export interface MeteringHistory {
  metric: string;
  points: MeteringHistoryPoint[];
}

/**
 * Dashboard des coûts place entière (écran 14 "Coûts & tarification",
 * sous-onglet Paramétrage) — `GET /metering/place-summary/{period}`,
 * additif, forme exacte de `MeteringService.placeSummary()` (back
 * `metering.service.ts`) : somme, pour chaque adhérent RÉEL de la place
 * (`adherentCount`, via `AdherentsService`), de la même facture mensuelle
 * mock que `/metering/{company}/{period}` (contrat `MeteringInvoice`
 * ci-dessus, inchangé). `revenueSharePct` = part de `amountHT` dans
 * `consumptionTotal` (0-100, somme à 100 sur l'ensemble des lignes).
 */
export interface PlaceMeteringSummaryLine {
  metric: string;
  label: string;
  unit: string;
  measured: number;
  facturable: number;
  amountHT: number;
  revenueSharePct: number;
  /** Retour client 30/11 : prix unitaire de la grille appliquée (facturation à l'usage). */
  unitPrice?: number;
}

/** Retour client 30/11 : facture du mois d'une compagnie (à l'usage), par inducteur. */
export interface PlaceMeteringCompany {
  code: string;
  name: string;
  lines: Array<{ metric: string; measured: number; amountHT: number }>;
  totalHT: number;
}

export interface PlaceMeteringSummary {
  period: string;
  gridVersion: string;
  adherentCount: number;
  subscriptionTotal: number;
  consumptionTotal: number;
  revenueTotal: number;
  inducerCount: number;
  lines: PlaceMeteringSummaryLine[];
  /** Retour client 30/11 : compagnies dont la facture du mois est non nulle. */
  billedCount?: number;
  companies?: PlaceMeteringCompany[];
}

/* ===================== Statistiques de la place (écran 11, Module H §6.10) =====================
 * Forme exacte de `WilayaStatDto`/`MonthlyStatDto`/`StatsSummaryDto` (back
 * `stats.service.ts`) — agrégation RÉELLE depuis ClaimsModule +
 * RecoursModule, StatsModule n'étant pas dans la liste des contrats figés
 * (B.11).
 *
 * `per100k` : calculé par le back seulement pour une année étudiée
 * (`?year=`) et une population de référence saisie et valide (décision PO
 * §3), sinon `null` — jamais interpolé ni inventé côté front.
 * `annexes2`/`oppositions`/`indemnises` RÉELS (RecoursModule, depuis sprint
 * 3). "e-constat mobile vs agence" reste approximé par canal réel
 * (`econstat` = canal ECONSTAT, `autresCanaux` = ERP+IMPORT+API) — le modèle
 * de données ne distingue pas mobile/agence au sein du canal ECONSTAT ;
 * ne jamais relabelliser ces deux champs "mobile"/"agence" côté affichage.
 */

export interface WilayaStat {
  code: string;
  name: string;
  nameAr?: string;
  region?: string;
  col: number;
  row: number;
  lat?: number;
  lng?: number;
  declarations: number;
  montants: number;
  /** Déclarations pour 100 000 habitants — `null` sans année étudiée ou sans population valide. */
  per100k: number | null;
  /** Population utilisée pour `per100k` (source et année, infobulle de tuile), `null` si aucune. */
  populationRef: PopulationReference | null;
}

export interface MonthlyActivity {
  month: string;
  declarations: number;
  econstat: number;
  autresCanaux: number;
  annexes2: number;
  oppositions: number;
  indemnises: number;
}

/** KPI de synthèse `/stats` (voir stats.service.ts back). `irsam` reste `null` tant qu'aucune référence n'est validée UAR (décision PO §4). */
export interface StatsSummary {
  declarations: number;
  /**
   * Q4, avis expert 30/11 : « dont même compagnie » (déclarations entre deux agences d'une compagnie). Retour client
   * 01/12 : décompte informatif seulement, ce sont des dossiers IDA ordinaires. Absent d'une API antérieure.
   */
  sameCompanyDeclarations?: number;
  oppositionRatePct: number;
  settledAmount: number;
  avgSettlementDays: number | null;
  irsam: IrsamComparison | null;
  /** Distingue « non renseignée » et « en attente de validation UAR » quand `irsam` est `null`. */
  irsamStatus: 'NON_RENSEIGNE' | 'EN_ATTENTE_VALIDATION' | 'VALIDE';
  baremeCodes: StatsRepartition;
  /** Catégorie du véhicule assuré par la compagnie déclarante (véhicule A). */
  vehicleCategories: StatsRepartition;
  /** Retours 22/11 — dossiers par heure de l'accident (0 à 23) ; `unknown` : heure non renseignée. */
  accidentHours?: { hours: number[]; unknown: number };
}

export interface StatsRepartition {
  items: Array<{ code: string; count: number }>;
  /** Dossiers sans valeur (non renseignés ou antérieurs au modèle étendu). */
  sansValeur: number;
}

/* ===================== Pilotage / Tendances (revue UX + métier 2026-10-27) =====================
 * Forme exacte de `PilotageDto`/`TendancesDto` (back `stats.service.ts`,
 * `pilotage.dto.ts`) — écran réservé aux rôles de place. `undefined`
 * (back : absent du JSON) plutôt qu'une valeur inventée quand rien n'est
 * mesurable — jamais 0 par défaut.
 */
export interface DelaiDistribution {
  count: number;
  medianDays?: number;
  p90Days?: number;
}

export interface DossiersEnAttente {
  j0a10: number;
  j11a30: number;
  plus30: number;
}

export interface RespectDelais {
  art10Pct?: number;
  art12Pct?: number;
}

export interface CoutMoyenGroupe {
  code: string;
  count: number;
  avgAmount: number;
}

export interface CoutMoyenDommages {
  global?: number;
  parWilaya: CoutMoyenGroupe[];
  parCategorieVehicule: CoutMoyenGroupe[];
}

export interface Completude {
  count: number;
  constatSigneDeuxPartiesPct?: number;
}

export interface Pilotage {
  eligibiliteRatePct?: number;
  delaiReglement: DelaiDistribution;
  respectDelais: RespectDelais;
  dossiersEnAttente: DossiersEnAttente;
  tauxOppositionsLeveesPct?: number;
  coutMoyenDommages: CoutMoyenDommages;
  tauxRecoursRecuperesPct?: number;
  completude: Completude;
}

export interface Tendances {
  delaiDeclaration: DelaiDistribution;
}

export interface IrsamComparison {
  value: number;
  periodFrom: string;
  periodTo: string;
  sourceRef: string;
  measureDefinition: IrsamMeasureDefinition;
  /** `avgSettlementDays` − valeur IRSAM (jours), `null` si aucun recours réglé. */
  deltaDays: number | null;
}

/* ===================== Paramétrage (écran 14, Admin §5.1) — matrice réelle, utilisateurs mock ===================== */

export interface PlaceUser {
  id: string;
  name: string;
  /** Facultatif depuis les retours du 22/11 (compte avec un simple nom d'utilisateur). */
  email?: string;
  /** Nom d'utilisateur de connexion (retours 22/11). */
  username?: string;
  /** Compte de connexion Keycloak relié. */
  loginLinked?: boolean;
  /** Incident 2026-11-23 : compte de la personne connectée — ni suspension ni changement de rôle par soi-même. */
  self?: boolean;
  role: string;
  companyId?: string;
  /** Retour client 2026-11-16 — compte « Agence » : code de l'agence de rattachement. */
  agencyCode?: string;
  /** Q3b, avis expert 30/11 — compte « Commission » : compagnie représentée, ou `UAR` (déport). */
  representedCompany?: string;
  active: boolean;
  /** Dérogations historiques (Q3, avis expert 30/11 : plus jamais modifiées ni appliquées). */
  grant: string[];
  revoke: string[];
}

/* ===================== Pièces jointes (QUESTIONS_UAR.md §9, décision Product Owner 2026-10-18) ===================== */

/**
 * Catégories de pièces de preuve d'un `Claim` (décision Product Owner
 * 2026-10-25, Phases 0/1) ou d'un `Recours` (retour client 2026-11-05,
 * extension de la même catégorisation) — reflet exact de
 * `claim-evidence.rules.ts`, back.
 */
export const CLAIM_EVIDENCE_CATEGORIES = ['CONSTAT_AMIABLE', 'PV_POLICE_GENDARMERIE', 'PV_EXPERTISE', 'PERMIS', 'TEMOIGNAGE', 'PHOTO', 'AUTRE'] as const;
export type ClaimEvidenceCategory = (typeof CLAIM_EVIDENCE_CATEGORIES)[number];
/** Décision Product Owner 2026-10-25 : limite dédiée aux pièces de preuve d'un Claim (≠ limite générale Recours/CommissionCase). */
export const CLAIM_EVIDENCE_MAX_SIZE_BYTES = 5 * 1024 * 1024;

/**
 * Pièce attachée à un `Recours` (écran 4), un `CommissionCase` (écran 7) ou,
 * décision Product Owner 2026-10-25, un `Claim` (pièces de preuve Phases
 * 0/1) — réponse de `GET /documents?recoursId=X|commissionCaseId=Y|claimId=Z`,
 * reflet exact de `DocumentViewDto` (back `documents/dto/document.dto.ts`).
 */
export interface DocumentView {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: string;
  uploadedAt: string;
  /**
   * SEC-10 : URL S3 pré-signée à durée courte (≈15 min), ou route API
   * authentifiée `/api/v1/documents/:id/download` (stockage local) — cette
   * dernière se télécharge avec le jeton, jamais par un simple lien.
   */
  url: string;
  /** Catégorie de la pièce — présente pour un document attaché à un Claim ou un Recours. */
  category?: ClaimEvidenceCategory;
}

/** Réponse de `POST /documents/upload` — SEC-10 : `id` (plus de `key`). */
export interface DocumentUploadResult {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  mode?: string;
  url: string;
}

/** Suivi du paiement des assurés (retour client 2026-11-11) — `GET /payments`, délais calculés par le serveur. */
export interface PaymentRow {
  recoursId: string;
  recoursReference: string;
  claimId: string;
  claimRef?: string;
  clientName?: string;
  company: string;
  amount: number;
  settledOn?: string;
  dueOn?: string;
  status: 'PAYE' | 'NON_PAYE';
  tone: 'NORMAL' | 'BIENTOT' | 'RETARD' | 'PAYE' | 'INCONNU';
  remainingDays?: number;
  overdueDays?: number;
  paidOn?: string;
  paidLateDays?: number;
  paymentReference?: string;
  amountPaid?: number;
  recordedBy?: string;
  recordedAt?: string;
  canRecord: boolean;
}

export interface PaymentCounters {
  total: number;
  unpaid: number;
  overdue: number;
  dueSoon: number;
  paid: number;
  paidThisMonth: number;
  unpaidAmount: number;
}

export interface PaymentList extends Paginated<PaymentRow> {
  counters: PaymentCounters;
  /** Jour courant à Alger (AAAA-MM-JJ). */
  today: string;
}
