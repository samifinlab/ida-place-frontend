'use client';

import { ReactNode } from 'react';
import { CoChip } from '@/components/ui/CoChip';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { MatchParties, MatchParty, MatchQueueItem } from '@/lib/types';

/** Champs nominatifs que le serveur peut retenir (`withheld`) — affichés « Non communiqué ». */
type WithholdableField = 'assureIdentite' | 'police' | 'plate';

/**
 * Avis expert 01/12 : bloc « Parties au sinistre » de la fiche « Dossiers IDA » — une colonne par partie (A, B) :
 * assuré, n° de police, immatriculation, assureur (logo et nom), agence (nom, à défaut code) et canal de déclaration.
 * Le serveur applique la visibilité : un champ retenu est listé dans `withheld` (« Non communiqué ») ; le bloc n'est
 * rendu que si `parties` est servi. Jamais d'adresse, de téléphone, d'e-mail, de RIB ni de date de naissance.
 */
export function PartiesBlock({ parties }: { parties: MatchParties }) {
  const { t } = useI18n();
  return (
    <section className="mt-parties" aria-labelledby="mt-parties-title">
      <div className="mt-parties-head">
        <strong id="mt-parties-title" className="mt-history-title">
          {t('matching.parties.title')}
        </strong>
        <span className={`mt-parties-status${parties.confirmed ? ' is-ok' : ''}`}>{t(parties.confirmed ? 'matching.parties.confirmed' : 'matching.parties.unconfirmed')}</span>
      </div>
      <div className="mt-parties-grid">
        <PartyColumn side="A" party={parties.a} mine={parties.viewerSide === 'A'} />
        <PartyColumn side="B" party={parties.b} mine={parties.viewerSide === 'B'} />
      </div>
    </section>
  );
}

function PartyColumn({ side, party, mine }: { side: 'A' | 'B'; party: MatchParty; mine: boolean }) {
  const { t } = useI18n();
  const withheld = new Set(party.withheld ?? []);
  const headingId = `mt-party-col-${side}`;

  /** Valeur d'un champ nominatif : « Non communiqué » s'il est retenu, « Non renseigné » s'il manque. */
  const nominative = (field: WithholdableField, mono = false) => {
    if (withheld.has(field)) return <span className="mt-parties-withheld">{t('common.withheld')}</span>;
    const value = party[field];
    if (!value) return <span className="mt-parties-empty">{t('common.notSet')}</span>;
    return mono ? <bdi className="mono">{value}</bdi> : <bdi>{value}</bdi>;
  };

  const rows: { label: TranslationKey; value: ReactNode }[] = [
    { label: 'matching.parties.assure', value: nominative('assureIdentite') },
    { label: 'matching.parties.police', value: nominative('police', true) },
    { label: 'matching.parties.plate', value: nominative('plate', true) },
    {
      label: 'matching.parties.insurer',
      value: party.company ? <CoChip code={party.company} withName /> : <span className="mt-parties-empty">{t('common.notSet')}</span>,
    },
    {
      label: 'matching.parties.agency',
      value: party.agencyName ? (
        <span title={party.agency}>{party.agencyName}</span>
      ) : party.agency ? (
        <span className="mono">{party.agency}</span>
      ) : (
        <span className="mt-parties-empty">{t('common.notSet')}</span>
      ),
    },
    {
      label: 'matching.parties.canal',
      value: party.canal ? t(`dossiers.canal.${party.canal}` as TranslationKey) : <span className="mt-parties-empty">{t('common.notSet')}</span>,
    },
  ];

  return (
    <div className={`mt-parties-col is-${side.toLowerCase()}`} role="group" aria-labelledby={headingId}>
      <div className="mt-parties-col-head">
        <span className={`mt-dot mt-dot--${side.toLowerCase()}`} aria-hidden="true" />
        <span id={headingId} className="mt-parties-col-title">
          {t(side === 'A' ? 'matching.parties.a' : 'matching.parties.b')}
        </span>
        {mine ? <span className="mt-parties-you">{t('matching.parties.you')}</span> : null}
      </div>
      {party.declaredByA ? <p className="mt-parties-declared">{t('matching.parties.declaredByA')}</p> : null}
      <dl className="mt-parties-list">
        {rows.map((r) => (
          <div key={r.label}>
            <dt>{t(r.label)}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/**
 * Avis expert 01/12 : agences A et B d'une ligne entre deux agences d'une même compagnie (`agencyA`/`agencyB`, servis
 * seulement sur ces lignes) — « Agence A : AG-31-01 · Agence B : DG-01 ». Rien sinon.
 */
export function SameCompanyAgencies({ row, className = '' }: { row: Pick<MatchQueueItem, 'agencyA' | 'agencyB'>; className?: string }) {
  const { t } = useI18n();
  if (!row.agencyA && !row.agencyB) return null;
  return (
    <span className={`mt-agencies ${className}`.trim()} role="group" aria-label={t('matching.agencies.aria')}>
      {row.agencyA ? <span className="mt-agency-chip is-a">{t('matching.agencies.a').replace('{code}', row.agencyA)}</span> : null}
      {row.agencyB ? <span className="mt-agency-chip is-b">{t('matching.agencies.b').replace('{code}', row.agencyB)}</span> : null}
    </span>
  );
}
