'use client';

import { use } from 'react';
import { ExchangeDetail } from '@/components/exchanges/ExchangeDetail';

/**
 * Fiche d'un recours (`/exchanges/[id]`) — route dédiée extraite de l'écran
 * combiné d'origine (2026-11-04, retour client : le détail d'un recours
 * doit s'ouvrir dans son propre onglet/page, pas un panneau à côté de la
 * liste — même scission que `/matching` → `/matching/[id]`). Wrapper fin :
 * toute la logique vit dans `ExchangeDetail` (requêtes, actions, fil
 * d'échanges, Annexe 2/3/4, historique).
 */
export default function ExchangeDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <ExchangeDetail id={id} />;
}
