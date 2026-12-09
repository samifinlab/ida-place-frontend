'use client';

import { use } from 'react';
import { RectificationDetail } from '@/components/rectifications/RectificationDetail';

/**
 * Détail d'une demande de rectification (`/rectifications/[id]`) — retours client 30/11 : un clic sur
 * une ligne de la liste ouvre la demande sur sa propre page (même scission que `/commission/[id]`).
 */
export default function RectificationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <RectificationDetail id={id} />;
}
