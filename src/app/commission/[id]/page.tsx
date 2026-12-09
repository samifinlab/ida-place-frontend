'use client';

import { use } from 'react';
import { CommissionCaseDetail } from '@/components/commission/CommissionCaseDetail';

/**
 * Fiche d'une affaire de la Commission (`/commission/[id]`) — retour client 2026-11-08 : le
 * détail s'ouvre sur sa propre page au lieu d'un panneau sous le rôle (même scission que
 * `/exchanges` → `/exchanges/[id]`). Wrapper fin : toute la logique vit dans `CommissionCaseDetail`.
 */
export default function CommissionCaseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <CommissionCaseDetail id={id} />;
}
