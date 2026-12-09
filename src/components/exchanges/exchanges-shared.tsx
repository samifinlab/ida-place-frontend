'use client';

import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { apiGet } from '@/lib/api-client';
import { CompanyListItem, Paginated, RecoursState } from '@/lib/types';
import { TagTone } from '@/components/ui/Tag';

/**
 * Éléments réutilisés à l'identique par le registre (`/exchanges`) et la
 * fiche d'un recours (`/exchanges/[id]`) — extraits ici lors de la
 * séparation des deux écrans (2026-11-04) pour ne rien dupliquer : aucun
 * calcul n'est changé, voir `page.tsx` (registre) et
 * `components/exchanges/ExchangeDetail.tsx` (fiche) pour l'usage.
 */

/**
 * Retour client 2026-11-08 : une couleur par état (« En attente » et « Réglé » étaient tous deux
 * verts) — ambre en attente, bleu en opposition, violet en contestation, orange en commission,
 * vert réglé, rouge rejeté, gris forclos.
 */
const STATE_TONE: Record<RecoursState, TagTone> = {
  EN_ATTENTE: 'warn',
  OPPOSITION: 'info',
  CONTESTATION: 'amber',
  COMMISSION: 'pri',
  REGLE: 'ok',
  REJETE: 'ko',
  FORCLOS: 'a',
  ANNULE: 'ko',
};

export function stateTone(state: RecoursState): TagTone {
  return STATE_TONE[state] ?? 'a';
}

/** Pastille d'état « • EN COMMISSION » (maquette) — teintes `.tag` existantes (ok/warn/ko/a). */
export function StatePill({ state, label }: { state: RecoursState; label: string }) {
  return <span className={`tag ${stateTone(state)} ex-state`}>{label}</span>;
}

/** Identifiant technique (UUID) abrégé à 8 caractères — valeur complète en infobulle ; les autres identifiants restent entiers. */
export function shortId(id: string): string {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id.slice(0, 8) : id;
}

/** SEC-06 : montants à deux décimales au plus — centimes affichés seulement s'il y en a. */
function centimes(amount: number): { minimumFractionDigits: number; maximumFractionDigits: number } {
  const digits = Number.isInteger(amount) ? 0 : 2;
  return { minimumFractionDigits: digits, maximumFractionDigits: digits };
}

/**
 * Montant + unité « DA » (maquette) — le nombre reste formaté par `Intl` (séparateurs de la langue).
 * L'espace fine insécable (U+202F) des milliers en français est quasi invisible en Urbanist
 * (« 151500 DA ») : remplacée par une espace insécable ordinaire, comme sur la maquette (« 151 500 DA »).
 */
export function formatDzd(amount: number, locale: string): string {
  try {
    return `${new Intl.NumberFormat(locale, centimes(amount)).format(amount).replace(/ /g, ' ')} DA`;
  } catch {
    return `${amount.toLocaleString()} DA`;
  }
}

/**
 * Noms/couleurs réels des compagnies (`GET /referential/companies`,
 * projection publique — SEC-26) : alimente les cartes Créancier/Débiteur
 * du panneau de détail et la couleur réelle (`CompanyView.color`, SEC-50)
 * des bulles du fil d'échanges, ainsi que les pastilles de la colonne
 * « Parties » du registre. Partagé par le registre et la fiche recours —
 * chacun fait son propre appel (même clé de requête, dédoublonné par
 * TanStack Query quand les deux sont montées).
 */
export function useCompanies() {
  const companiesQuery = useQuery({
    queryKey: ['referential', 'companies', 'all'],
    queryFn: () => apiGet<Paginated<CompanyListItem>>('/referential/companies', { page: 1, pageSize: 100 }),
  });
  const companyByCode = useMemo(() => new Map((companiesQuery.data?.items ?? []).map((c) => [c.code, c])), [companiesQuery.data]);
  return { companiesQuery, companyByCode };
}
