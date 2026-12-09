'use client';

import { use } from 'react';
import { MatchingDetail } from '@/components/matching/MatchingDetail';

/**
 * Fiche d'un dossier IDA (`/matching/[id]`) — route dédiée extraite de
 * l'écran combiné d'origine (2026-11-04, retour client : le détail d'un
 * appariement doit avoir sa propre page, pas un panneau à côté de la liste).
 * Wrapper fin : toute la logique vit dans `MatchingDetail` (requêtes,
 * décision, recours, pièces, Art. 14).
 */
export default function MatchingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <MatchingDetail id={id} />;
}
