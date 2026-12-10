'use client';

import { useContext } from 'react';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { apiGetBlob, apiPath } from './api-client';

/** Client de repli, jamais interrogé (requête désactivée) : la vignette reste affichable hors de `QueryClientProvider`. */
let detachedClient: QueryClient | undefined;

/**
 * Logo déposé d'une compagnie (`GET /referential/companies/:id/logo`), en URL locale : la route exige le jeton, un
 * `<img src>` direct ne le porterait pas. Une seule requête et une seule URL par version du logo (`logoUpdatedAt`),
 * partagées par toutes les vignettes de l'écran. `undefined` sans logo, pendant le chargement ou en cas d'échec.
 *
 * Hors de `QueryClientProvider` (composant affiché seul, ex. tests), aucun appel : `CoChip` retombe sur le logo
 * fourni avec l'application ou sur le code.
 */
export function useCompanyLogoUrl(companyId: string | undefined, logoUpdatedAt: string | undefined): string | undefined {
  const contextClient = useContext(QueryClientContext);
  const client = contextClient ?? (detachedClient ??= new QueryClient());
  const query = useQuery(
    {
      queryKey: ['referential', 'company-logo', companyId, logoUpdatedAt],
      queryFn: async () => URL.createObjectURL(await apiGetBlob(apiPath`/referential/companies/${companyId!}/logo`)),
      enabled: !!contextClient && !!companyId && !!logoUpdatedAt,
      staleTime: Infinity,
      gcTime: Infinity,
      retry: false,
    },
    client,
  );
  return query.data;
}
