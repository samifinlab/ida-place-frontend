'use client';

import { useI18n } from '@/i18n/provider';
import { CommissionCase, CommissionCaseStatus, isCommissionCaseClosed } from '@/lib/types';
import { formatDate } from '@/lib/date-format';

/**
 * Éléments partagés entre le rôle de la Commission (`/commission`) et la fiche d'une affaire
 * (`/commission/[id]`) — extraits de l'écran combiné d'origine (retour client 2026-11-08 : le
 * détail d'une affaire s'ouvre sur sa propre page, comme `/exchanges/[id]` et `/matching/[id]`).
 */

/**
 * Délai de conciliation de l'Art. 24 (15 jours à compter de la saisine,
 * `createdAt`) — MÊME constante que le back (`ART24_CONCILIATION_DAYS`,
 * `commission.service.ts`), qui s'en sert pour le KPI « Hors délai 15 j »
 * (`overdue15dCount`). La colonne « Conciliation (15 j) » n'en fait qu'un
 * calcul d'affichage (barre + jours restants), jamais un état métier.
 */
export const ART24_CONCILIATION_DAYS = 15;
export const DAY_MS = 86_400_000;

/** SEC-06 : montants à deux décimales au plus — centimes affichés seulement s'il y en a. */
function centimes(amount: number): { minimumFractionDigits: number; maximumFractionDigits: number } {
  const digits = Number.isInteger(amount) ? 0 : 2;
  return { minimumFractionDigits: digits, maximumFractionDigits: digits };
}

/** « 240 850 DA » (modèle 16/12) : espace simple entre les milliers, espace insécable avant « DA ». */
export function formatDzd(amount: number, locale: string): string {
  return `${new Intl.NumberFormat(locale, centimes(amount)).format(amount).replace(/[\u202f\u00a0]/g, ' ')}\u00a0DA`;
}

/** « 11/10/2026 » (retour client 28/11 : un seul format de date). */
export function formatDay(iso: string, _locale?: string): string {
  return formatDate(iso);
}

/** Identifiant technique abrégé (8 premiers caractères, valeur complète en infobulle) — seulement pour les objets sans référence métier. */
export function shortRef(id: string): string {
  return id.slice(0, 8);
}

/** Phase d'une affaire (maquette) : pastille grise à point pour l'instruction/l'audience, cartouche teal bordé pour une affaire conciliée. */
export function PhaseTag({ status, label }: { status: CommissionCaseStatus; label: string }) {
  // Classée sans suite / rapportée (incident 2026-11-09) : affaire close, même cartouche que « Concilié ».
  return <span className={`cm-phase ${isCommissionCaseClosed(status) ? 'done' : status === 'EN_DELIBERE' ? 'hearing' : 'open'}`}>{label}</span>;
}

type T = ReturnType<typeof useI18n>['t'];

/**
 * Colonne « Conciliation (15 j) » : délai de l'Art. 24 à compter de la
 * saisine (`createdAt`) — calcul d'affichage uniquement (même constante
 * que le back), l'état réel restant `status`. Une affaire tranchée affiche
 * sa date de décision réelle (`decidedAt`) et la durée écoulée.
 */
export function ConciliationCell({ row, t, locale }: { row: CommissionCase; t: T; locale: string }) {
  const start = new Date(row.createdAt).getTime();
  if (isCommissionCaseClosed(row.status) && row.decidedAt) {
    const days = Math.max(0, Math.round((new Date(row.decidedAt).getTime() - start) / DAY_MS));
    return (
      <span className="cm-decided">
        {t('commission.concil.decided')} {formatDay(row.decidedAt, locale)} ({days} {t('commission.concil.daysShort')})
      </span>
    );
  }
  const deadline = start + ART24_CONCILIATION_DAYS * DAY_MS;
  const now = Date.now();
  const percent = Math.round((Math.min(Math.max(0, now - start), deadline - start) / (deadline - start)) * 100);
  const remaining = Math.ceil((deadline - now) / DAY_MS);
  const overdue = remaining <= 0;
  const overdueDays = Math.max(1, Math.floor((now - deadline) / DAY_MS));
  return (
    <div className={`cm-concil${overdue ? ' ko' : ''}`}>
      <div className="cm-concil-top">
        <span className="cm-concil-label">
          {t('commission.concil.label')}
        </span>
        <span className="mono cm-concil-left">
          {overdue
            ? `${t('commission.concil.overduePrefix')}${overdueDays} ${t(overdueDays > 1 ? 'commission.concil.days' : 'commission.concil.day')}`
            : `J-${remaining} · ${remaining} ${t('commission.concil.remaining')}`}
        </span>
      </div>
      <div className="cm-concil-track" role="presentation">
        <div style={{ width: `${overdue ? 100 : percent}%` }} />
      </div>
      <div className="cm-concil-dates mono">
        <span>{formatDay(row.createdAt, locale)}</span>
        <span>
          {t('commission.concil.deadline')} {formatDay(new Date(deadline).toISOString(), locale)}
        </span>
      </div>
    </div>
  );
}

/** Phase dans la liste (modèle 16/12) : instruction neutre, audience orange, affaire conciliée ou classée verte, prononcé rapporté rouge. */
export function PhaseBadge({ status, label }: { status: CommissionCaseStatus; label: string }) {
  const tone = status === 'A_INSTRUIRE' ? 'cm-neutral' : status === 'EN_DELIBERE' ? 'warn' : status === 'RAPPORTE' ? 'ko' : 'ok';
  return <span className={`tag ${tone}`}>{label}</span>;
}

function fill(text: string, vars: Record<string, string | number>): string {
  return Object.entries(vars).reduce((acc, [k, v]) => acc.split(`{${k}}`).join(String(v)), text);
}

/**
 * Colonne « Conciliation (15 jours) » de la liste (modèle 16/12) : jours restants, barre des jours écoulés
 * (orange à 3 jours ou moins, rouge en retard), « avant le » échéance ; une affaire tranchée affiche sa date de
 * décision et sa durée. Calcul d'affichage seulement, comme `ConciliationCell`.
 */
export function ConciliationListCell({ row, t }: { row: CommissionCase; t: T }) {
  const start = new Date(row.createdAt).getTime();
  if (isCommissionCaseClosed(row.status) && row.decidedAt) {
    const days = Math.max(0, Math.round((new Date(row.decidedAt).getTime() - start) / DAY_MS));
    return (
      <div className="cm-cl">
        <span className="cell-main is-date">{fill(t('commission.concil.list.decided'), { date: formatDay(row.decidedAt) })}</span>
        <span className="cell-sub">{fill(t(days > 1 ? 'commission.concil.list.after' : 'commission.concil.list.afterOne'), { n: days })}</span>
      </div>
    );
  }
  const total = ART24_CONCILIATION_DAYS;
  const deadline = start + total * DAY_MS;
  const now = Date.now();
  const elapsed = Math.min(total, Math.max(0, Math.floor((now - start) / DAY_MS)));
  const remaining = Math.ceil((deadline - now) / DAY_MS);
  const overdue = remaining <= 0;
  const lateDays = Math.max(1, Math.floor((now - deadline) / DAY_MS));
  const percent = overdue ? 100 : Math.max(3, Math.round((elapsed / total) * 100));
  const tone = overdue ? ' late' : remaining <= 3 ? ' soon' : '';
  return (
    <div className={`cm-cl${tone}`}>
      <span className="cell-main is-date">
        {overdue
          ? fill(t(lateDays > 1 ? 'commission.concil.list.late' : 'commission.concil.list.lateOne'), { n: lateDays })
          : fill(t(remaining > 1 ? 'commission.concil.list.remaining' : 'commission.concil.list.remainingOne'), { n: remaining })}
      </span>
      <span
        className="cm-cl-bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={elapsed}
        aria-label={fill(t(elapsed > 1 ? 'commission.concil.list.progress' : 'commission.concil.list.progressOne'), { n: elapsed, total })}
      >
        <span style={{ width: `${percent}%` }} />
      </span>
      <span className="cell-sub">{fill(t('commission.concil.list.before'), { date: formatDay(new Date(deadline).toISOString()) })}</span>
    </div>
  );
}

/** Teinte de chaque phase dans la répartition (onglet Statistiques, modèle 16/12). */
const PHASE_COLOR: Record<CommissionCaseStatus, string> = {
  A_INSTRUIRE: 'var(--ink-2)',
  EN_DELIBERE: 'var(--accent-strong)',
  PRONONCE: 'var(--progress-ok)',
  CLASSE_SANS_SUITE: 'var(--field-line)',
  RAPPORTE: 'var(--badge-stop-ink)',
};

/**
 * Carte « Affaires par phase » (onglet Statistiques, modèle 16/12) : total, barre de répartition (un segment par
 * phase non vide, longueur proportionnelle) et une case par phase avec son nombre.
 */
export function PhaseBreakdown({ counts }: { counts: Array<{ status: CommissionCaseStatus; label: string; count: number }> }) {
  const { t } = useI18n();
  const total = counts.reduce((sum, c) => sum + c.count, 0);
  const summary = counts.map((c) => `${c.label} : ${c.count}`).join(', ');
  return (
    <section className="cm-phases">
      <div className="cm-phases-head">
        <h2>{t('commission.stats.byPhase')}</h2>
        <span>{fill(t(total === 1 ? 'commission.stats.totalOne' : 'commission.stats.total'), { n: total })}</span>
      </div>
      <div className="cm-phases-bar" role="img" aria-label={summary}>
        {counts
          .filter((c) => c.count > 0)
          .map((c) => (
            <span key={c.status} title={`${c.label} : ${c.count}`} style={{ flex: c.count, background: PHASE_COLOR[c.status] }} />
          ))}
      </div>
      <ul className="cm-phases-list">
        {counts.map((c) => (
          <li key={c.status} className={c.count === 0 ? 'is-empty' : undefined}>
            <span className="cm-phase-dot" style={{ background: PHASE_COLOR[c.status] }} aria-hidden="true" />
            <span className="cm-phase-label">{c.label}</span>
            <span className="cm-phase-count">{c.count}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
