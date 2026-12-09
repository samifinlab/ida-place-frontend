'use client';

import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { Tag, TagTone } from '@/components/ui/Tag';
import { TranslationKey } from '@/i18n/translations';
import { fetchAllPages } from '@/lib/paginate';
import { DossierStageKey } from '@/lib/dossier-stage';
import { MatchQueueItem, MatchStatus, MatchThresholds, RecoursItem } from '@/lib/types';

/**
 * Éléments réutilisés à l'identique par la file (`/matching`) et la fiche
 * dossier (`/matching/[id]`) — extraits ici lors de la séparation des deux
 * écrans (2026-11-04) pour ne rien dupliquer : aucun calcul n'est changé,
 * voir `page.tsx` (liste) et `MatchingDetail.tsx` (fiche) pour l'usage.
 */

const STATUS_LABEL: Record<MatchStatus, TranslationKey> = {
  A_CONFIRMER: 'matching.status.A_CONFIRMER',
  AUTO_CONFIRME: 'matching.status.AUTO_CONFIRME',
  CONFIRME_MANUEL: 'matching.status.CONFIRME_MANUEL',
  REJETE: 'matching.status.REJETE',
  COMPLEMENT: 'matching.status.COMPLEMENT',
  ANNULE: 'matching.status.ANNULE',
};

function statusTone(status: MatchStatus): TagTone {
  if (status === 'AUTO_CONFIRME' || status === 'CONFIRME_MANUEL') return 'ok';
  if (status === 'A_CONFIRMER') return 'warn';
  if (status === 'REJETE' || status === 'ANNULE') return 'ko';
  return 'a';
}

/** Couleur d'une étape : vert = clos/réglé, orange = une action est attendue, rouge = arrêt, neutre sinon. */
export function stageTone(key: DossierStageKey): TagTone {
  if (key === 'REC_REGLE') return 'ok';
  if (key === 'REJETE' || key === 'REC_REJETE' || key === 'REC_FORCLOS' || key === 'REC_ANNULE') return 'ko';
  if (key === 'A_CONFIRMER' || key === 'ANNEXE2_A_PRESENTER' || key === 'SANS_ADVERSE' || key === 'REC_OPPOSITION') return 'warn';
  return 'a';
}

/** États de recours qui closent le dossier (décision de commission comprise). */
const CLOSED_RECOURS_STATES = new Set(['REGLE', 'REJETE', 'FORCLOS', 'ANNULE']);

/**
 * Pilule d'état d'une ligne : statut API traduit. Une ligne encore
 * `A_CONFIRMER` sans déclaration B (`refB` absent) est affichée « Non
 * apparié » — même règle que l'onglet `NON_APPARIES` côté back
 * (`matching.service.ts`, `refB: null`), aucune donnée inventée.
 *
 * Retour client 2026-11-10 : une fois le recours de ce dossier clos (décision
 * de la commission, acceptation, forclusion…), il ne reste pas « Non apparié » :
 * la pilule prend l'état final du recours (« Réglé », « Recours rejeté »…), le
 * même que la colonne « Étape du dossier » — et la ligne sort de l'onglet
 * « Non apparié » côté back.
 */
export function StatusPill({ row, recours, t }: { row: MatchQueueItem; recours?: Pick<RecoursItem, 'state'>; t: (key: TranslationKey) => string }) {
  if (row.status === 'A_CONFIRMER' && !row.refB) {
    if (recours && CLOSED_RECOURS_STATES.has(recours.state)) {
      const key = `REC_${recours.state}` as DossierStageKey;
      return <Tag tone={stageTone(key)}>{t(`matching.dossier.stage.${key}` as TranslationKey)}</Tag>;
    }
    return <Tag tone="ko">{t('matching.status.NON_APPARIE')}</Tag>;
  }
  const key = STATUS_LABEL[row.status];
  return <Tag tone={statusTone(row.status)}>{key ? t(key) : row.status}</Tag>;
}

/**
 * Score d'appariement (valeur API, jamais recalculée) : nombre coloré
 * + « / 100 » + barre, avec deux repères aux seuils RÉELS
 * (`GET /matching/thresholds`). Couleur : ≥ seuil auto = primaire,
 * ≥ seuil à confirmer = orange, sinon rouge (neutre tant que les seuils
 * ne sont pas chargés).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Retour client 28/11 : la colonne « N° dossier » affiche le vrai numéro du dossier de la partie A
 * (déclarant) : `refA`, soit son n° e-constat, soit la référence `DOS-AAAA-NNNNN` attribuée par
 * IDA Place quand il n'en a pas. Le back retombe sur l'identifiant technique du dossier pour des
 * données anciennes : dans ce cas seulement, la référence de rapprochement `MAT-…` tient lieu de n°.
 */
export function dossierNumber(row: { refA?: string; reference: string }): string {
  const ref = row.refA?.trim();
  return ref && !UUID.test(ref) ? ref : row.reference;
}

export function ScoreMeter({
  score,
  thresholds,
  t,
  wide = false,
  pending = false,
}: {
  score: number;
  thresholds?: MatchThresholds;
  t: (key: TranslationKey) => string;
  wide?: boolean;
  /** Retour client 28/11 : aucune déclaration adverse reçue, le score n'a pas de sens (« En attente », pas « 0 / 100 »). */
  pending?: boolean;
}) {
  if (pending) {
    return (
      <div className={`mt-score mt-score--pending${wide ? ' mt-score--wide' : ''}`}>
        <span className="mt-score-pending">{t('matching.score.pending')}</span>
      </div>
    );
  }
  const tone = !thresholds ? 'none' : score >= thresholds.autoThreshold ? 'ok' : score >= thresholds.confirmThreshold ? 'warn' : 'ko';
  const pct = Math.max(0, Math.min(100, score));
  return (
    <div className={`mt-score mt-score--${tone}${wide ? ' mt-score--wide' : ''}`}>
      <div className="mt-score-top">
        <span className="mt-score-val">{score}</span>
        <span className="mt-score-max">{t('matching.score.outOf')}</span>
      </div>
      <div className="mt-score-track" aria-hidden="true">
        <span className="mt-score-fill" style={{ width: `${pct}%` }} />
        {thresholds ? (
          <>
            <span className="mt-score-tick" style={{ insetInlineStart: `${thresholds.confirmThreshold}%` }} />
            <span className="mt-score-tick" style={{ insetInlineStart: `${thresholds.autoThreshold}%` }} />
          </>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Recours du périmètre, indexés par dossier (`claimId`) — lus en une fois
 * (pas d'appel par ligne), un seul recours par dossier (SEC-20). Partagé par
 * la file (colonne « Étape ») et la fiche dossier (prochaine étape) : chacune
 * fait son propre appel (même clé de requête, dédoublonné par TanStack Query
 * quand les deux sont montées) plutôt que de faire porter cette donnée de
 * file par la fiche, ou l'inverse.
 */
export function useRecoursByClaim() {
  const recoursQuery = useQuery({
    queryKey: ['recours', 'list', 'TOUS', 'by-claim'],
    queryFn: () => fetchAllPages<RecoursItem>('/recours', { filter: 'TOUS' }),
  });
  const recoursByClaim = useMemo(() => new Map((recoursQuery.data?.items ?? []).map((r) => [r.claimId, r])), [recoursQuery.data]);
  const recoursOf = useCallback(
    (item: MatchQueueItem): RecoursItem | undefined =>
      (item.claimAId ? recoursByClaim.get(item.claimAId) : undefined) ?? (item.claimBId ? recoursByClaim.get(item.claimBId) : undefined),
    [recoursByClaim],
  );
  return { recoursQuery, recoursOf };
}
