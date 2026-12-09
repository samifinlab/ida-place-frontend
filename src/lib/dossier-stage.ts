import { MatchQueueItem, RecoursItem, RecoursState } from './types';

/**
 * Parcours unique d'un dossier IDA, de la déclaration à la clôture :
 * 0 Déclaration · 1 Appariement · 2 Demande d'indemnisation (Annexe 2) ·
 * 3 Réponse adverse (Art. 10, Annexe 3) · 4 Litige (contestation Annexe 4,
 * commission) · 5 Clôture. Calculé uniquement depuis les statuts RÉELS de
 * l'appariement et du recours — aucune étape n'est supposée.
 */
export type DossierStageKey =
  | 'A_CONFIRMER'
  | 'REJETE'
  | 'COMPLEMENT'
  | 'SANS_ADVERSE'
  | 'ANNEXE2_A_PRESENTER'
  | `REC_${RecoursState}`;

export interface DossierStage {
  /** Étape en cours (0 à 5). */
  step: number;
  key: DossierStageKey;
  /** Parcours terminé (réglé, rejeté ou forclos). */
  done: boolean;
}

export const DOSSIER_STEP_COUNT = 6;

function isConfirmed(status: string): boolean {
  return status === 'AUTO_CONFIRME' || status === 'CONFIRME_MANUEL';
}

export function dossierStage(item: Pick<MatchQueueItem, 'status' | 'refB'>, recours?: Pick<RecoursItem, 'state'>): DossierStage {
  if (recours) {
    const key = `REC_${recours.state}` as DossierStageKey;
    if (recours.state === 'EN_ATTENTE') return { step: 3, key, done: false };
    if (recours.state === 'REGLE' || recours.state === 'REJETE' || recours.state === 'FORCLOS' || recours.state === 'ANNULE') return { step: 5, key, done: true };
    return { step: 4, key, done: false };
  }
  if (item.status === 'REJETE') return { step: 1, key: 'REJETE', done: false };
  if (item.status === 'COMPLEMENT') return { step: 1, key: 'COMPLEMENT', done: false };
  if (isConfirmed(item.status)) return { step: 2, key: 'ANNEXE2_A_PRESENTER', done: false };
  // Sans déclaration adverse : rien à confirmer ; l'assureur peut déjà présenter l'Annexe 2
  // (la non-déclaration adverse ne peut jamais motiver une opposition — Art. 10).
  if (!item.refB) return { step: 2, key: 'SANS_ADVERSE', done: false };
  return { step: 1, key: 'A_CONFIRMER', done: false };
}

/** Le dossier peut recevoir une demande d'indemnisation (aucune encore, appariement confirmé ou sans adverse). */
export function readyForAnnexe2(stage: DossierStage): boolean {
  return stage.key === 'ANNEXE2_A_PRESENTER' || stage.key === 'SANS_ADVERSE';
}
