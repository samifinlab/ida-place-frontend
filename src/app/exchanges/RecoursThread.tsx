import { Check, Download, Paperclip } from 'lucide-react';
import type { ExchangeEvent } from '@/components/shared/ExchangeThread';
import { formatDate, formatTime, placeDayKey } from '@/lib/date-format';
import { displayServerText } from '@/lib/blank-value';

/**
 * Rendu « messagerie » du fil Annexes 2/3/4 propre à l'écran Échanges
 * (maquette de la fiche recours, retour client 2026-11-17) : pastille de date
 * centrée, compagnie émettrice au-dessus de la bulle, montant et pièces en
 * pastilles dans la bulle, bouton rond de téléchargement à côté, heure
 * sous la bulle. Consomme EXACTEMENT les
 * `ExchangeEvent` produits par `buildRecoursExchangeEvents` (même contrat
 * que le composant partagé `ExchangeThread`, toujours utilisé par
 * `/commission`) : purement présentationnel, aucun évènement, auteur ni
 * camp n'est reconstruit ici — `side`/`tone` viennent de l'appelant
 * (`sideToneFor`, SEC-17/SEC-25 : un visiteur place voit des bulles
 * neutres, jamais un camp inventé).
 */

/** Jour du message à l'heure d'Alger (et non en UTC) : regroupement par jour de la place. */
function dayKey(iso: string): string {
  return placeDayKey(iso);
}

export function RecoursThread({
  events,
  locale,
  emptyLabel,
  companyName,
  attachmentsLabel,
  download,
}: {
  events: ExchangeEvent[];
  locale: string;
  emptyLabel: string;
  /** Libellé de la compagnie émettrice (« SAA — Société … », référentiel) — repli sur le code si inconnu. */
  companyName: (code: string) => string | undefined;
  /** « n pièces jointes » (pastille de la bulle), traduit par l'appelant. */
  attachmentsLabel: (count: number) => string;
  /**
   * Retour client 2026-11-12 : icône de téléchargement à côté de chaque bulle qui porte un
   * document (Annexes 2/3/4). `canDownload` dit quelles bulles en ont un, `onDownload` le
   * récupère (GET authentifié, côté appelant), `isDownloading` grise l'icône pendant l'envoi.
   */
  download?: {
    canDownload: (ev: ExchangeEvent) => boolean;
    onDownload: (ev: ExchangeEvent) => void;
    isDownloading: (ev: ExchangeEvent) => boolean;
    /** Nom accessible (et infobulle) du bouton, propre à la bulle — ex. « Télécharger la contestation ». */
    labelFor: (ev: ExchangeEvent) => string;
  };
}) {
  if (events.length === 0) return <p className="ex-thread-empty">{emptyLabel}</p>;

  const sorted = [...events].sort((a, b) => a.at.localeCompare(b.at));
  const days: { key: string; events: ExchangeEvent[] }[] = [];
  for (const ev of sorted) {
    const key = dayKey(ev.at);
    const last = days[days.length - 1];
    if (last && last.key === key) last.events.push(ev);
    else days.push({ key, events: [ev] });
  }

  const time = (iso: string) => formatTime(iso);

  return (
    <div className="ex-thread">
      {days.map((day) => (
        <div key={day.key} className="ex-day">
          <div className="ex-day-pill">{formatDate(day.events[0].at)}</div>
          {day.events.map((ev) => {
            if (ev.side === 'center' && ev.tone === 'commission') {
              // Client 06/12 : décision de la Commission — entrée distincte (teinte « Commission »), au centre du fil.
              return (
                <div key={ev.key} className="ex-msg center commission" data-testid="ex-commission-decision">
                  {ev.authorLabel ? <div className="ex-msg-author">{ev.authorLabel}</div> : null}
                  <div className="ex-bubble">
                    <strong className="ex-bubble-title">{ev.label}</strong>
                    {displayServerText(ev.body) ? <p className="ex-bubble-body">{displayServerText(ev.body)}</p> : null}
                    {ev.meta ? (
                      <span className="ex-bubble-chip ex-bubble-meta">
                        <bdi>{ev.meta}</bdi>
                      </span>
                    ) : null}
                  </div>
                  <time className="ex-msg-foot" dateTime={ev.at}>
                    {time(ev.at)}
                  </time>
                </div>
              );
            }
            if (ev.side === 'center') {
              return (
                <div key={ev.key} className="ex-sys">
                  <Check size={14} strokeWidth={2} aria-hidden="true" />
                  <span>
                    <strong>{ev.label}</strong>
                    {displayServerText(ev.body) ? ` : ${displayServerText(ev.body)}` : ''}
                  </span>
                  <time dateTime={ev.at}>{time(ev.at)}</time>
                </div>
              );
            }
            const author = ev.authorLabel ?? (ev.companyCode ? (companyName(ev.companyCode) ?? ev.companyCode) : undefined);
            return (
              <div key={ev.key} className={`ex-msg ${ev.side} ${ev.tone}`}>
                {author ? <div className="ex-msg-author">{author}</div> : null}
                <div className="ex-msg-line">
                  <div className="ex-bubble">
                    <strong className="ex-bubble-title">{ev.label}</strong>
                    {displayServerText(ev.body) ? <p className="ex-bubble-body">{displayServerText(ev.body)}</p> : null}
                    {ev.meta ? (
                      <span className="ex-bubble-chip ex-bubble-meta">
                        <bdi>{ev.meta}</bdi>
                      </span>
                    ) : null}
                    {ev.attachments && ev.attachments.length > 0 ? (
                      <span className="ex-bubble-chip ex-bubble-files" title={ev.attachments.map((a) => a.filename).join(', ')}>
                        <Paperclip size={13} strokeWidth={2} aria-hidden="true" /> {attachmentsLabel(ev.attachments.length)}
                      </span>
                    ) : null}
                  </div>
                  {download?.canDownload(ev) ? (
                    <button
                      type="button"
                      className="ex-dl-btn"
                      onClick={() => download.onDownload(ev)}
                      disabled={download.isDownloading(ev)}
                      aria-label={download.labelFor(ev)}
                      title={download.labelFor(ev)}
                    >
                      <Download size={17} strokeWidth={2} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
                <time className="ex-msg-foot" dateTime={ev.at}>
                  {time(ev.at)}
                </time>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
