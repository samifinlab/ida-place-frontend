'use client';

import Link from 'next/link';
import { useI18n } from '@/i18n/provider';
import type { TranslationKey } from '@/i18n/translations';
import { formatDate } from '@/lib/date-format';
import { AdverseDeclaredClaim, ClaimImportAlreadyDeclared } from '@/lib/types';

/**
 * Retour client 29/11 : même accident déjà déclaré par la partie adverse. Le premier dossier déclaré fait foi ;
 * aucun second dossier n'est créé, la partie adverse est envoyée vers le dossier existant pour le traiter.
 * Deux présentations : l'encart bloquant du formulaire de création (`AdverseClaimNotice`) et le bilan d'un
 * rapport d'import ou du résultat du formulaire (`AlreadyDeclaredReport`).
 */

export function claimHref(claimId: string): string {
  return `/dossiers/${encodeURIComponent(claimId)}`;
}

/** « l'agence X (compagnie Y) », ou « la compagnie Y » quand l'agence du dossier existant n'est pas connue. */
function declarerText(t: (key: TranslationKey) => string, c: AdverseDeclaredClaim): string {
  return c.agency
    ? t('adverseCheck.by.agency').replace('{agency}', c.agency).replace('{company}', c.company)
    : t('adverseCheck.by.company').replace('{company}', c.company);
}

/** Date d'accident (ISO, jour seul ou horodatage) lue en JJ/MM/AAAA ; valeur brute si illisible. */
function accidentDay(iso: string): string {
  return formatDate(/^\d{4}-\d{2}-\d{2}/.exec(iso)?.[0] ?? iso);
}

/** Encart du formulaire : l'étape « Partie adverse (B) » est bloquée, le dossier existant s'ouvre d'un clic. */
export function AdverseClaimNotice({ existing, onOpen }: { existing: AdverseDeclaredClaim; onOpen: () => void }) {
  const { t } = useI18n();
  // Profils prédéfinis, client 30/11 : dossier d'une autre agence de sa compagnie — bloquant, sans lien ni référence.
  if (existing.withheld) {
    return (
      <div className="note warn cd-adverse" role="alert">
        <div className="cd-adverse-body">
          <strong>{t('adverseCheck.withheld').replace('{company}', existing.company)}</strong>
          <span>{t('adverseCheck.blocked.hint')}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="note warn cd-adverse" role="alert">
      <div className="cd-adverse-body">
        <strong>
          {t('adverseCheck.blocked')
            .replace('{by}', declarerText(t, existing))
            .replace('{reference}', existing.reference)}
        </strong>
        <span>{t('adverseCheck.blocked.hint')}</span>
      </div>
      <button type="button" className="btn-primary cd-adverse-open" onClick={onOpen}>
        {t('adverseCheck.open')}
      </button>
    </div>
  );
}

/**
 * Avis de l'expert métier 30/11 : dossier(s) PROCHE(S) de la partie adverse (date à un jour près, immatriculation à un
 * caractère près, immatriculation provisoire avec polices croisées) : avertissement NON bloquant, chaque dossier
 * s'ouvre dans un nouvel onglet (la saisie en cours reste intacte).
 */
export function AdverseNearNotice({ near }: { near: AdverseDeclaredClaim[] | undefined }) {
  const { t } = useI18n();
  if (!near || near.length === 0) return null;
  return (
    <div className="note warn cd-adverse cd-adverse-near" role="status">
      <div className="cd-adverse-body">
        {near.map((n) => (
          <span key={n.claimId}>
            {t('adverseCheck.near').replace('{reference}', n.reference).replace('{by}', declarerText(t, n))}{' '}
            <Link className="im-link" href={claimHref(n.claimId)} target="_blank" rel="noopener">
              {t('adverseCheck.near.open')}
            </Link>
          </span>
        ))}
        <span>{t('adverseCheck.near.hint')}</span>
      </div>
    </div>
  );
}

/**
 * Bilan d'un rapport d'import : « N accident(s) déjà déclaré(s) par la partie adverse : aucun dossier créé »,
 * puis une ligne par accident (ligne du fichier, dossier existant avec lien, agence et compagnie).
 * `onOpen` : ouverture gérée par l'appelant (formulaire : fermer la fenêtre, effacer le brouillon) ; sinon lien.
 */
export function AlreadyDeclaredReport({ items, onOpen, showRows = true }: { items: ClaimImportAlreadyDeclared[] | undefined; onOpen?: (claimId: string) => void; showRows?: boolean }) {
  const { t } = useI18n();
  if (!items || items.length === 0) return null;
  const title = (items.length === 1 ? t('import.alreadyDeclared.title.one') : t('import.alreadyDeclared.title.other')).replace('{n}', String(items.length));
  return (
    <section className="note warn im-already" aria-label={title}>
      <div className="im-already-body">
        <strong className="im-already-title">{title}</strong>
        <span className="im-already-hint">{t('import.alreadyDeclared.hint')}</span>
        <ul className="im-already-list">
          {items.map((d) => (
            <li key={`${d.rowNumber}-${d.claimId}`}>
              {showRows ? <span className="mono">{t('import.alreadyDeclared.row').replace('{row}', String(d.rowNumber))}</span> : null}
              {d.withheld ? (
                <span className="muted">{t('import.alreadyDeclared.withheld')}</span>
              ) : onOpen ? (
                <button type="button" className="im-link mono" onClick={() => onOpen(d.claimId)}>
                  {d.reference}
                </button>
              ) : (
                <Link className="im-link mono" href={claimHref(d.claimId)}>
                  {d.reference}
                </Link>
              )}
              <span>{t('import.alreadyDeclared.by').replace('{by}', declarerText(t, d))}</span>
              {d.accidentDate ? <span className="muted">{t('import.alreadyDeclared.accident').replace('{date}', accidentDay(d.accidentDate))}</span> : null}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
