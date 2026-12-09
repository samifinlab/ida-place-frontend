'use client';

import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { apiGet } from '@/lib/api-client';
import { WilayaRef } from '@/lib/types';

/**
 * Noms des 69 wilayas (`GET /referential/wilayas`, référentiel commun en lecture) indexés par code. Même clé de
 * cache que les formulaires (création de dossier, d'agence) : une seule requête par session.
 */
export function useWilayaNames(enabled = true): Map<string, string> {
  const query = useQuery({
    queryKey: ['referential', 'wilayas'],
    queryFn: () => apiGet<WilayaRef[]>('/referential/wilayas'),
    enabled,
    staleTime: 60 * 60 * 1000,
  });
  return useMemo(() => new Map((query.data ?? []).map((w) => [w.code, w.name])), [query.data]);
}

/** « 16 · Alger » (retour client 29/11 : point médian, jamais de tiret cadratin) ; code seul si le nom manque. */
export function wilayaLabel(code: string | undefined, names: Map<string, string>): string {
  if (!code) return '';
  const name = names.get(code);
  return name ? `${code} · ${name}` : code;
}
