'use client';

import { Suspense, use } from 'react';
import { AgencyDetail } from '@/components/agences/AgencyDetail';

/**
 * Fiche d'une agence (`/agences/[code]`, retour client 29/11, vidéo prototype « Mes agences »). Wrapper fin, même
 * scission que `/dossiers/[id]` : toute la logique vit dans `AgencyDetail`. `useSearchParams` (compagnie choisie par
 * un rôle de place) exige une frontière Suspense pour le rendu statique de la route.
 */
export default function AgencyDetailPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  return (
    <Suspense fallback={null}>
      <AgencyDetail code={decodeURIComponent(code)} />
    </Suspense>
  );
}
