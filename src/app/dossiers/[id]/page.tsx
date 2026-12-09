'use client';

import { use } from 'react';
import { DossierDetail } from '@/components/dossier/DossierDetail';

/**
 * Fiche d'un dossier (`/dossiers/[id]`) — route dédiée extraite de la fenêtre ouverte depuis la liste
 * (retour client 2026-11-17 : la fiche doit être une page). Même scission que `/exchanges/[id]` et
 * `/matching/[id]` : wrapper fin, toute la logique vit dans `DossierDetail`.
 */
export default function DossierDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <DossierDetail id={id} />;
}
