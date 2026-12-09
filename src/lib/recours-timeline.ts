import { ExchangeEvent, ExchangeSide, ExchangeTone } from '@/components/shared/ExchangeThread';
import { TranslationKey } from '@/i18n/translations';
import { RecoursItem } from './types';
import { displayServerText } from './blank-value';
import { formatDzd } from '@/components/exchanges/exchanges-shared';

/** Libellé d'affichage d'un `resolution.kind` (B.3 RecoursModule) — valeurs exactes, voir recours.rules.ts back. */
export const RESOLUTION_LABELS: Record<string, TranslationKey> = {
  ACCEPTATION_EXPRESSE: 'exchanges.detail.timeline.resolution.ACCEPTATION_EXPRESSE',
  ACCEPTATION_TACITE_ART10: 'exchanges.detail.timeline.resolution.ACCEPTATION_TACITE_ART10',
  OPPOSITION_LEVEE: 'exchanges.detail.timeline.resolution.OPPOSITION_LEVEE',
  ABANDON_RECOURS: 'exchanges.detail.timeline.resolution.ABANDON_RECOURS',
  CONTESTATION_ACCEPTEE: 'exchanges.detail.timeline.resolution.CONTESTATION_ACCEPTEE',
  OPPOSITION_FONDEE_ART12: 'exchanges.detail.timeline.resolution.OPPOSITION_FONDEE_ART12',
  DECISION_COMMISSION_FAVORABLE: 'exchanges.detail.timeline.resolution.DECISION_COMMISSION_FAVORABLE',
  DECISION_COMMISSION_DEFAVORABLE: 'exchanges.detail.timeline.resolution.DECISION_COMMISSION_DEFAVORABLE',
  FORCLUSION_ART19: 'exchanges.detail.timeline.resolution.FORCLUSION_ART19',
  // Incident 2026-11-09 : annulation logique à quatre yeux (historique `action: 'annulation'`).
  ANNULATION: 'exchanges.detail.timeline.resolution.ANNULATION',
  // Client 06/12 : classement sans suite par la Commission (recours annulé).
  CLASSEMENT_COMMISSION: 'exchanges.detail.timeline.resolution.CLASSEMENT_COMMISSION',
};

/**
 * Compagnies « automatiques/neutres » pour une résolution (silence Art.10,
 * opposition réputée fondée Art.12, forclusion Art.19) — déclenchées par un
 * délai conventionnel, par AUCUNE compagnie (`applyAutomaticTransitions`,
 * back `recours.rules.ts`) : jamais attribuées à une compagnie pour ne pas
 * fabriquer un auteur qui n'existe pas.
 */
const AUTOMATIC_RESOLUTION_KINDS = new Set(['ACCEPTATION_TACITE_ART10', 'OPPOSITION_FONDEE_ART12', 'FORCLUSION_ART19']);
/** Décisions de la Commission — acte de place (SEC-25), jamais d'une compagnie. */
const COMMISSION_RESOLUTION_KINDS = new Set(['DECISION_COMMISSION_FAVORABLE', 'DECISION_COMMISSION_DEFAVORABLE', 'CLASSEMENT_COMMISSION']);
/** Client 06/12 — issues de la Commission portées par `resolution.commission.outcome` (libellé au sens du client). */
const COMMISSION_OUTCOMES = new Set(['RECOURS_FONDE', 'MONTANT_REVISE', 'CLASSE_SANS_SUITE', 'RECOURS_REJETE']);
/** Annulation logique (incident 2026-11-09) — acte de place à quatre yeux, jamais d'une compagnie. */
const PLACE_RESOLUTION_KINDS = new Set(['ANNULATION']);

/**
 * Détermine le côté (gauche/droite/centre) et la teinte (notre camp/camp
 * adverse/neutre) d'un évènement réel d'un recours, à l'identique pour
 * `/exchanges` (visiteur compagnie ou place) et pour le fil réutilisé par
 * `/commission` (visiteur quasi toujours place, SEC-25).
 *
 * - Visiteur compagnie (`meCompany` renseigné) : « nous » = notre propre
 *   compagnie (droite, vert — token `--k-mint`/`--k-pri`), l'autre partie au
 *   recours = camp adverse (gauche, rose/rouge clair — `--ko-soft`/`--ko`).
 * - Visiteur place (aucune compagnie, ex. Commission) : aucun « nous »
 *   possible — convention stable demandeur=gauche/débiteur=droite, teinte
 *   neutre pour les deux (`--neutral-soft`) : on ne invente pas un camp.
 */
export function sideToneFor(companyCode: string, r: Pick<RecoursItem, 'from' | 'to'>, meCompany: string | undefined): { side: ExchangeSide; tone: ExchangeTone } {
  if (meCompany) return companyCode === meCompany ? { side: 'right', tone: 'self' } : { side: 'left', tone: 'party' };
  return { side: companyCode === r.from ? 'left' : 'right', tone: 'neutral' };
}

/** Libellé « reason » d'une opposition : motif catalogué (si connu) + texte libre, exactement comme avant (tests). */
export function oppositionBody(opposition: { reasonCode?: string; reason?: string }, motifLabels: Map<string, string>): string | undefined {
  const codeLabel = opposition.reasonCode ? motifLabels.get(opposition.reasonCode) ?? opposition.reasonCode : undefined;
  const text = [codeLabel, displayServerText(opposition.reason)].filter(Boolean).join(' : ');
  return text || undefined;
}

/**
 * Fil d'échanges RÉEL d'un recours — mêmes champs réellement persistés que
 * l'ancien `buildTimeline` (`requestSentAt`/`opposition`/`contestation`/
 * `commissionAt`/`resolution`), désormais partagé par `/exchanges` ET par
 * `/commission` (fil réutilisé pour le dossier lié, voir `commission/page.tsx`).
 * N'invente aucune étape qui n'a pas réellement eu lieu, et n'attribue une
 * compagnie à un évènement QUE lorsque les règles métier (`recours.rules.ts`)
 * la déterminent sans ambiguïté :
 *  - Annexe 2 (demande) : toujours `from` (compagnie demanderesse).
 *  - Annexe 3 (opposition) : toujours `to` (seule la compagnie débitrice peut s'opposer, Art.12).
 *  - Annexe 4 (contestation) : toujours `from` (seule la demanderesse conteste l'opposition reçue).
 *  - Transmission en Commission (client 06/12) : acte de la partie qui l'a faite
 *    (`contestation.transmittedBy`, la destinataire depuis le 12/11), de son côté
 *    du fil, avec son motif facultatif ; automatique (délai échu), par la place ou
 *    d'auteur inconnu : neutre, au centre.
 *  - Résolution automatique (silence/opposition réputée fondée/forclusion) :
 *    neutre (déclenchée par un délai, par aucune compagnie).
 *  - Décision de la Commission : acte de place (SEC-25), entrée distincte au centre, teinte « Commission »
 *    (client 06/12) : décision au sens du client, montant à payer et PV.
 *  - Acceptation expresse / levée d'opposition : actes de la compagnie `to`.
 *
 * Retour client 01/12 : recours inter-agences (`from === to`) : « nous » se décide par le côté de l'utilisateur
 * (`meSide`, voir `recoursSides`) ; sans côté unique (compte « Compagnie », place), convention neutre
 * demanderesse à gauche, destinataire à droite.
 */
export function buildRecoursExchangeEvents(
  r: RecoursItem,
  opts: { t: (key: TranslationKey) => string; motifLabels: Map<string, string>; meCompany?: string; meSide?: 'from' | 'to'; amountLabel?: string; locale?: string },
): ExchangeEvent[] {
  const { t, motifLabels, meCompany, meSide, amountLabel } = opts;
  const money = (n: number) => formatDzd(n, opts.locale ?? 'fr');
  const events: ExchangeEvent[] = [];
  const sideOf = (role: 'from' | 'to'): { side: ExchangeSide; tone: ExchangeTone } => {
    if (r.from === r.to) {
      if (meCompany && meSide) return role === meSide ? { side: 'right', tone: 'self' } : { side: 'left', tone: 'party' };
      return { side: role === 'from' ? 'left' : 'right', tone: 'neutral' };
    }
    return sideToneFor(role === 'from' ? r.from : r.to, r, meCompany);
  };

  {
    const { side, tone } = sideOf('from');
    events.push({ key: 'annexe2', at: r.requestSentAt, side, tone, companyCode: r.from, label: t('exchanges.detail.timeline.annexe2'), meta: amountLabel });
  }

  if (r.opposition) {
    const { side, tone } = sideOf('to');
    events.push({
      key: 'annexe3',
      at: r.opposition.raisedAt,
      side,
      tone,
      companyCode: r.to,
      label: t('exchanges.detail.timeline.annexe3'),
      body: oppositionBody(r.opposition, motifLabels),
    });
  }

  if (r.contestation) {
    const { side, tone } = sideOf('from');
    events.push({ key: 'annexe4', at: r.contestation.raisedAt, side, tone, companyCode: r.from, label: t('exchanges.detail.timeline.annexe4'), body: r.contestation.reason });
  }

  if (r.commissionAt) {
    // Client 06/12 : la transmission est l'acte de la partie qui l'a faite (bulle de son côté, avec son motif).
    const by = r.contestation?.transmittedBy;
    const body = r.contestation?.transmissionReason;
    if (by === 'DESTINATAIRE' || by === 'DEMANDERESSE') {
      const role = by === 'DESTINATAIRE' ? 'to' : 'from';
      const { side, tone } = sideOf(role);
      events.push({ key: 'commission', at: r.commissionAt, side, tone, companyCode: role === 'to' ? r.to : r.from, label: t('exchanges.detail.timeline.commission'), body });
    } else {
      const label = t(by === 'AUTOMATIQUE' ? 'exchanges.detail.timeline.commission.auto' : 'exchanges.detail.timeline.commission');
      events.push({ key: 'commission', at: r.commissionAt, side: 'center', tone: 'neutral', label, body });
    }
  }

  if (r.resolution) {
    const labelKey = RESOLUTION_LABELS[r.resolution.kind];
    if (labelKey) {
      const label = t(labelKey);
      if (COMMISSION_RESOLUTION_KINDS.has(r.resolution.kind)) {
        // Client 06/12 : la décision de la Commission est une entrée distincte (teinte « Commission ») : décision au
        // sens du client, montant à payer (et montant réclamé remplacé), référence du PV.
        const c = r.resolution.commission;
        const decisionLabel = c?.outcome && COMMISSION_OUTCOMES.has(c.outcome) ? t(`exchanges.detail.timeline.commissionDecision.${c.outcome}` as TranslationKey) : label;
        const amountText =
          typeof c?.amount === 'number'
            ? t('exchanges.detail.timeline.commissionDecision.amount').replace('{amount}', money(c.amount)) +
              (typeof c.previousAmount === 'number' ? ` (${t('exchanges.detail.timeline.commissionDecision.previousAmount').replace('{amount}', money(c.previousAmount))})` : '')
            : undefined;
        const meta = [amountText, c?.pvRef ? t('exchanges.detail.timeline.commissionDecision.pv').replace('{ref}', c.pvRef) : undefined].filter(Boolean).join(' · ');
        events.push({
          key: 'resolution',
          at: r.resolution.at,
          side: 'center',
          tone: 'commission',
          authorLabel: t('exchanges.detail.timeline.commissionDecision.author'),
          label: decisionLabel,
          body: r.resolution.note,
          ...(meta ? { meta } : {}),
        });
      } else if (AUTOMATIC_RESOLUTION_KINDS.has(r.resolution.kind) || PLACE_RESOLUTION_KINDS.has(r.resolution.kind)) {
        events.push({ key: 'resolution', at: r.resolution.at, side: 'center', tone: 'neutral', label, body: r.resolution.note });
      } else {
        // Acceptation expresse : acte du débiteur (`to`) ; opposition levée (historique) ou recours abandonné :
        // acte du créancier (`from`, qui renonce).
        const actorRole = r.resolution.kind === 'OPPOSITION_LEVEE' || r.resolution.kind === 'ABANDON_RECOURS' ? 'from' : 'to';
        const actor = actorRole === 'from' ? r.from : r.to;
        const { side, tone } = sideOf(actorRole);
        events.push({ key: 'resolution', at: r.resolution.at, side, tone, companyCode: actor, label, body: r.resolution.note });
      }
    }
  }

  return events.sort((a, b) => a.at.localeCompare(b.at));
}
