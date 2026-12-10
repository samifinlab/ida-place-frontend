'use client';

import { useCallback } from 'react';
import { useI18n } from '@/i18n/provider';
import type { TranslationKey } from '@/i18n/translations';
import { ApiError } from './api-error';

/**
 * Codes d'erreur métier du backend (phase 1 de remédiation sécurité) qui ont
 * un libellé traduit côté interface. Le code fait foi ; le texte du serveur
 * n'est plus qu'un repli pour les codes non répertoriés ici.
 *
 * Ne concerne que les 4xx : un 5xx, un 401, un 413 ou un 429 garde le message
 * générique de `api-error.ts` (SEC-50).
 */
export const API_ERROR_CODE_KEYS: Record<string, TranslationKey> = {
  // Import (SEC-02, SEC-12)
  COMPAGNIE_REQUISE: 'error.code.COMPAGNIE_REQUISE',
  COMPAGNIE_UTILISEE: 'error.code.COMPAGNIE_UTILISEE',
  AGENCE_UTILISEE: 'error.code.AGENCE_UTILISEE',
  COMPAGNIE_INCONNUE: 'error.code.COMPAGNIE_INCONNUE',
  FORMAT_INVALIDE: 'error.code.FORMAT_INVALIDE',
  FORMAT_XLS_NON_PRIS_EN_CHARGE: 'error.code.FORMAT_XLS_NON_PRIS_EN_CHARGE',
  FORMAT_XLSX_ILLISIBLE: 'error.code.FORMAT_XLSX_ILLISIBLE',
  FORMAT_COLONNES: 'error.code.FORMAT_COLONNES',
  ARCHIVE_REFUSEE: 'error.code.ARCHIVE_REFUSEE',
  IMPORT_TROP_DE_LIGNES: 'error.code.IMPORT_TROP_DE_LIGNES',
  PARAMETRE_INCONNU: 'error.code.PARAMETRE_INCONNU',
  // Appariement (SEC-28)
  MOTIF_REQUIS: 'error.code.MOTIF_REQUIS',
  // Avis expert 30/11 : opposition de la partie adverse désignée à un dossier unique.
  MOTIF_OPPOSITION_REQUIS: 'error.code.MOTIF_OPPOSITION_REQUIS',
  MOTIF_PRECISION_REQUISE: 'error.code.MOTIF_PRECISION_REQUISE',
  ACTION_NON_PERMISE: 'error.code.ACTION_NON_PERMISE',
  LIEN_REQUIS: 'error.code.LIEN_REQUIS',
  LIEN_INVALIDE: 'error.code.LIEN_INVALIDE',
  // Recours (SEC-06, SEC-17, SEC-32, SEC-46)
  RECOURS_MONTANT_SUPERIEUR_DOSSIER: 'error.code.RECOURS_MONTANT_SUPERIEUR_DOSSIER',
  RECOURS_MONTANT_PLAFOND: 'error.code.RECOURS_MONTANT_PLAFOND',
  MONTANT_INVALIDE: 'error.code.MONTANT_INVALIDE',
  MONTANT_DOSSIER_INCONNU: 'error.code.MONTANT_DOSSIER_INCONNU',
  CONFLIT_CONCURRENT: 'error.code.CONFLIT_CONCURRENT',
  DECISION_COMMISSION_REQUISE: 'error.code.DECISION_COMMISSION_REQUISE',
  RECOURS_EXISTANT: 'error.code.RECOURS_EXISTANT',
  // Commission (SEC-20, SEC-32)
  RECOURS_HORS_COMMISSION: 'error.code.RECOURS_HORS_COMMISSION',
  DOSSIER_COMMISSION_EXISTANT: 'error.code.DOSSIER_COMMISSION_EXISTANT',
  PV_DEJA_SIGNE: 'error.code.PV_DEJA_SIGNE',
  DECISION_REQUISE: 'error.code.DECISION_REQUISE',
  PENALITE_PLAFOND: 'error.code.PENALITE_PLAFOND',
  SANCTION_EXISTANTE: 'error.code.SANCTION_EXISTANTE',
  SANCTION_DEJA_PRONONCEE: 'error.code.SANCTION_DEJA_PRONONCEE',
  FOUR_EYES: 'error.code.FOUR_EYES',
  COMPTE_PERSONNEL: 'error.code.COMPTE_PERSONNEL',
  // Actes de commission à quatre yeux (incident 2026-11-09)
  ACTE_EN_ATTENTE: 'error.code.ACTE_EN_ATTENTE',
  ACTE_ABSENT: 'error.code.ACTE_ABSENT',
  PV_NON_SIGNE: 'error.code.PV_NON_SIGNE',
  // Annulation logique (incident 2026-11-09)
  DOSSIER_ANNULE: 'error.code.DOSSIER_ANNULE',
  RECOURS_EXISTANT_SINISTRE: 'error.code.RECOURS_EXISTANT_SINISTRE',
  LIGNE_ANNULEE: 'error.code.LIGNE_ANNULEE',
  ANNULATION_BLOQUEE: 'error.code.ANNULATION_BLOQUEE',
  DEMANDE_DEJA_TRANCHEE: 'error.code.DEMANDE_DEJA_TRANCHEE',
  DEMANDE_VIDE: 'error.code.DEMANDE_VIDE',
  // Rectification d'un dossier importé (avis de l'expert métier 2026-11-09, lot 1) — DOSSIER_ANNULE,
  // AUCUN_CHANGEMENT, FOUR_EYES et DEMANDE_DEJA_TRANCHEE sont partagés (voir aussi
  // `RECTIFICATION_ERROR_CODE_KEYS` pour un libellé propre à la rectification).
  CHAMP_IDENTITE: 'error.code.CHAMP_IDENTITE',
  CHAMP_REFERENTIEL: 'error.code.CHAMP_REFERENTIEL',
  CHAMP_ART14: 'error.code.CHAMP_ART14',
  RECTIFICATION_GELEE: 'error.code.RECTIFICATION_GELEE',
  PIECE_REQUISE: 'error.code.PIECE_REQUISE',
  MOTIF_INSUFFISANT: 'error.code.MOTIF_INSUFFISANT',
  PV_REQUIS: 'error.code.PV_REQUIS',
  CHAMP_INCONNU: 'error.code.CHAMP_INCONNU',
  AUCUN_CHAMP: 'error.code.AUCUN_CHAMP',
  VALEUR_INVALIDE: 'error.code.VALEUR_INVALIDE',
  // Retour client 29/11 : liste blanche des champs rectifiables (champs du formulaire et du canevas actuels).
  CHAMP_NON_RECTIFIABLE: 'error.code.CHAMP_NON_RECTIFIABLE',
  // Rectification, lot 2 (recours ouvert) — DECISION_COMMISSION_REQUISE, PERIODE_CLOTUREE et
  // DEMANDE_DEJA_TRANCHEE ont un libellé propre dans `RECTIFICATION_ERROR_CODE_KEYS`.
  CHAMP_GELE_RECOURS: 'error.code.CHAMP_GELE_RECOURS',
  DESISTEMENT_REQUIS: 'error.code.DESISTEMENT_REQUIS',
  ACCEPTATION_ADVERSE_REQUISE: 'error.code.ACCEPTATION_ADVERSE_REQUISE',
  // Paiements (retour client 29/11) : enregistrer ou annuler un paiement est réservé à l'agence.
  PAIEMENT_RESERVE_AGENCE: 'error.code.PAIEMENT_RESERVE_AGENCE',
  // Import (retour client 29/11) : accident déjà déclaré par la partie adverse, le premier dossier fait foi.
  SINISTRE_DEJA_DECLARE_ADVERSE: 'error.code.SINISTRE_DEJA_DECLARE_ADVERSE',
  // Compensation (SEC-19, SEC-34)
  PERIODE_NON_ECHUE: 'error.code.PERIODE_NON_ECHUE',
  // Référentiel (SEC-04, SEC-14, SEC-30)
  GOUVERNANCE_RESERVEE: 'error.code.GOUVERNANCE_RESERVEE',
  REVISION_PERIMEE: 'error.code.REVISION_PERIMEE',
  RIB_NON_CHIFFRABLE: 'error.code.RIB_NON_CHIFFRABLE',
  // Adhésions (SEC-47)
  DATE_RECEPTION_TROP_ANCIENNE: 'error.code.DATE_RECEPTION_TROP_ANCIENNE',
  // Administration (SEC-25)
  PRIVILEGE_RESERVE_PLACE: 'error.code.PRIVILEGE_RESERVE_PLACE',
  AUCUN_CHANGEMENT: 'error.code.AUCUN_CHANGEMENT',
  // Rôles prédéfinis (Q3, avis expert 30/11) : matrice, rôles créés et dérogations supprimés ; trésorier fusionné.
  FONCTION_SUPPRIMEE: 'error.code.FONCTION_SUPPRIMEE',
  DEROGATION_SUPPRIMEE: 'error.code.DEROGATION_SUPPRIMEE',
  ROLE_FUSIONNE: 'error.code.ROLE_FUSIONNE',
  // Déport de la Commission (Q3b, avis expert 30/11).
  // Profils prédéfinis, client 30/11 : quatre profils proposés ; la compagnie représentée n'est plus exigée.
  ROLE_NON_PROPOSE: 'error.code.ROLE_NON_PROPOSE',
  REPRESENTATION_HORS_COMMISSION: 'error.code.REPRESENTATION_HORS_COMMISSION',
  DEPORT_COMMISSION: 'error.code.DEPORT_COMMISSION',
  // Client 06/12 : « Recours accepté » (montant fixé par la Commission), pièces d'une affaire réservées à la Commission.
  MONTANT_DECIDE_INVALIDE: 'error.code.MONTANT_DECIDE_INVALIDE',
  MONTANT_DECIDE_PLAFOND: 'error.code.MONTANT_DECIDE_PLAFOND',
  PIECE_COMMISSION_RESERVEE: 'error.code.PIECE_COMMISSION_RESERVEE',
  // Avis expert 01/12 : mutation d'un compte « Agence » vers une autre agence de la compagnie (compte « Compagnie »).
  MOTIF_MUTATION_REQUIS: 'error.code.MOTIF_MUTATION_REQUIS',
  AGENCE_INCONNUE: 'error.code.AGENCE_INCONNUE',
  AGENCE_DG_INTERDITE: 'error.code.AGENCE_DG_INTERDITE',
  MUTATION_AGENCE_ORPHELINE: 'error.code.MUTATION_AGENCE_ORPHELINE',
  DERNIER_COMPTE_COMPAGNIE: 'error.code.DERNIER_COMPTE_COMPAGNIE',
  CHAMP_RESERVE_ADMIN: 'error.code.CHAMP_RESERVE_ADMIN',
  // Avis expert 01/12 (volet B) : demande de la partie B sur le dossier de A, litige commun sur la responsabilité.
  DOSSIER_NON_CONFIRME: 'error.code.DOSSIER_NON_CONFIRME',
  PART_A_NULLE: 'error.code.PART_A_NULLE',
  PART_RESPONSABILITE_INCONNUE: 'error.code.PART_RESPONSABILITE_INCONNUE',
  NON_PARTIE_ADVERSE: 'error.code.NON_PARTIE_ADVERSE',
  DOSSIER_HORS_IDA: 'error.code.DOSSIER_HORS_IDA',
  ACTE_RESERVE_AGENCE: 'error.code.ACTE_RESERVE_AGENCE',
  RECOURS_SUSPENDU_LITIGE_COMMUN: 'error.code.RECOURS_SUSPENDU_LITIGE_COMMUN',
  PART_DECIDEE_INVALIDE: 'error.code.PART_DECIDEE_INVALIDE',
  // Avis expert 06/12 : demande classée sans suite par la Commission ; réouverture hors délai.
  RECOURS_CLASSE: 'error.code.RECOURS_CLASSE',
  DELAI_REOUVERTURE_ECHU: 'error.code.DELAI_REOUVERTURE_ECHU',
  // Métrologie (SEC-37)
  VERSION_EXISTANTE: 'error.code.VERSION_EXISTANTE',
  DATE_EFFET_RETROACTIVE: 'error.code.DATE_EFFET_RETROACTIVE',
};


/** Libellé d'une erreur d'API : code connu → texte traduit ; sinon message (déjà filtré) de l'API ; sinon repli. */
export function describeApiError(err: unknown, t: (key: TranslationKey) => string, fallback: string): string {
  if (!(err instanceof ApiError)) return fallback;
  if (err.status >= 400 && err.status < 500 && err.status !== 401 && err.status !== 413 && err.status !== 429) {
    const key = API_ERROR_CODE_KEYS[err.code];
    if (key) return withDetails(t(key), err.details);
  }
  return err.message || fallback;
}

/**
 * Avis expert 01/12 : un libellé peut citer les compteurs servis dans `details` (ex. 409 MUTATION_AGENCE_ORPHELINE,
 * `details.pending` : `{recours}`, `{matching}`, `{rectifications}`) ; un compteur absent vaut 0.
 */
function withDetails(label: string, details: unknown): string {
  if (!label.includes('{')) return label;
  const source = details && typeof details === 'object' ? ((details as { pending?: unknown }).pending ?? details) : undefined;
  return label.replace(/\{(\w+)\}/g, (_m, name: string) => {
    const value = source && typeof source === 'object' ? (source as Record<string, unknown>)[name] : undefined;
    return typeof value === 'number' && Number.isFinite(value) ? String(value) : '0';
  });
}

/** Libellé traduit d'un code de motif ; le code brut s'il n'est pas répertorié. */
export function describeIssueCode(code: string, t: (key: TranslationKey) => string): string {
  const key = API_ERROR_CODE_KEYS[code];
  return key ? t(key) : code;
}

/**
 * Libellés propres à la rectification d'un dossier, pour un code partagé avec un autre écran.
 */
export const RECTIFICATION_ERROR_CODE_KEYS: Record<string, TranslationKey> = {
  AUCUN_CHANGEMENT: 'error.code.RECTIFICATION_AUCUN_CHANGEMENT',
  // Lot 2 : codes partagés avec la clôture de commission, l'annulation et les demandes à quatre yeux.
  DECISION_COMMISSION_REQUISE: 'error.code.RECTIFICATION_DECISION_COMMISSION_REQUISE',
  PERIODE_CLOTUREE: 'error.code.RECTIFICATION_PERIODE_CLOTUREE',
  DEMANDE_DEJA_TRANCHEE: 'error.code.RECTIFICATION_DEMANDE_DEJA_TRANCHEE',
};

/** `describeApiError` avec les libellés propres à la rectification. */
export function describeRectificationError(err: unknown, t: (key: TranslationKey) => string, fallback: string): string {
  if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
    const key = RECTIFICATION_ERROR_CODE_KEYS[err.code];
    if (key) return t(key);
  }
  return describeApiError(err, t, fallback);
}

/** `describeIssueCode` avec les libellés propres à la rectification. */
export function describeRectificationCode(code: string, t: (key: TranslationKey) => string): string {
  const key = RECTIFICATION_ERROR_CODE_KEYS[code];
  return key ? t(key) : describeIssueCode(code, t);
}

/** Variante hook de `describeApiError`, liée à la langue courante. */
export function useApiErrorMessage(): (err: unknown, fallback: string) => string {
  const { t } = useI18n();
  return useCallback((err: unknown, fallback: string) => describeApiError(err, t, fallback), [t]);
}
