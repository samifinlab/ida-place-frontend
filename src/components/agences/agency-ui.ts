import { TagTone } from '@/components/ui/Tag';

/**
 * Teintes des pastilles de « Mes agences » (retour client 29/11) : vert sémantique (`--ok`) pour les états
 * positifs (agence « Actif », dossier « Réglé » ou « Éligible »), jamais l'orange principal.
 */
export function agencyStatusTone(status: string): TagTone {
  if (status === 'ACTIF') return 'ok';
  if (status === 'EXCLU') return 'ko';
  if (status === 'SUSPENDU' || status === 'EN_RETRAIT') return 'warn';
  return 'a';
}

/** Pastille d'état d'un dossier dans « Dossiers récents » de la fiche agence. */
export function recentClaimTone(state: string | undefined): TagTone {
  if (state === 'REGLE' || state === 'ELIGIBLE') return 'ok';
  if (state === 'EN_RECOURS') return 'warn';
  if (state === 'APPARIE') return 'info';
  if (state === 'A_APPARIER') return 'amber';
  if (state === 'HORS_IDA' || state === 'REJETE' || state === 'FORCLOS' || state === 'ANNULE') return 'ko';
  // Avis expert 06/12 : « Clos sans suite » (classement par la Commission), teinte neutre.
  return 'a';
}
