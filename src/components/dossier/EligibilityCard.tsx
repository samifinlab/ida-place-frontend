'use client';

import { AlertCircle, FileText } from 'lucide-react';
import { ReactNode } from 'react';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { parseEligibilityReason } from '@/lib/eligibility-reasons';
import { ClaimView } from '@/lib/types';
import { useTranslateOr } from './rectification-shared';

/**
 * Carte « Éligibilité IDA » de la fiche dossier — retours 23/11 (maquette « Détail du dossier ») :
 * verdict en en-tête, encadré « N motifs Hors IDA », motifs numérotés (titre, explication), pièces
 * manquantes en étiquettes, code de barème (« Non applicable hors IDA »). Retour client 28/11 : plus
 * aucune référence d'article à l'écran (la référence reste dans le motif stocké, jamais affichée).
 */
export function EligibilityCard({ claim, verdictTag, notSet }: { claim: ClaimView; verdictTag: ReactNode; notSet: ReactNode }) {
  const { t } = useI18n();
  const tOr = useTranslateOr();
  const reasons = (claim.eligibilityReasons ?? []).map(parseEligibilityReason);
  const horsIda = claim.eligibilityVerdict === 'HORS_IDA';

  return (
    <section className="dd-card" aria-labelledby="dd-eligibility">
      <div className="dd-card-head">
        <h2 id="dd-eligibility" className="dd-card-title">
          {t('dossiers.detail.section.eligibility')}
        </h2>
        {verdictTag ?? notSet}
      </div>

      {reasons.length > 0 ? (
        <>
          {horsIda ? (
            <div className="note warn dd-elig-alert" role="note">
              <AlertCircle size={16} aria-hidden="true" />
              <strong>{t(reasons.length > 1 ? 'dossiers.eligibility.reasonsCount.other' : 'dossiers.eligibility.reasonsCount.one').replace('{n}', String(reasons.length))}</strong>
            </div>
          ) : null}
          <ol className="dd-elig-list" aria-label={t('dossiers.detail.field.eligibilityReasons')}>
            {reasons.map((r, i) => (
              <li key={`${i}-${r.text}`}>
                <span className="dd-elig-n" aria-hidden="true">
                  {i + 1}
                </span>
                <div className="dd-elig-body">
                  <div className="dd-elig-title">
                    <strong>{r.key ? t(`dossiers.eligibility.reason.${r.key}.title` as TranslationKey) : r.text}</strong>
                  </div>
                  {r.key && r.key !== 'piecesMissing' ? <p className="dd-elig-hint">{t(`dossiers.eligibility.reason.${r.key}.hint` as TranslationKey)}</p> : null}
                  {r.pieces && r.pieces.length > 0 ? (
                    <ul className="dd-elig-pieces">
                      {r.pieces.map((p) => (
                        <li key={p}>
                          <FileText size={12} aria-hidden="true" />
                          {tOr(`dossiers.eligibility.piece.${p}`, p)}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        </>
      ) : null}

      <dl className="dd-rows dd-elig-bareme">
        <div>
          <dt>
            {t('dossiers.detail.field.baremeCodeArt14')}
            {horsIda && !claim.baremeCode ? <small>{t('dossiers.eligibility.baremeNotApplicable')}</small> : null}
          </dt>
          <dd>{claim.baremeCode ? <span className="mono">{claim.baremeCode}</span> : notSet}</dd>
        </div>
      </dl>
    </section>
  );
}
