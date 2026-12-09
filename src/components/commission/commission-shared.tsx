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

/** « 240 850 DA » (unité de la maquette). */
export function formatDzd(amount: number, locale: string): string {
  return `${new Intl.NumberFormat(locale, centimes(amount)).format(amount)} DA`;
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
