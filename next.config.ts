import type { NextConfig } from 'next';
import { assertProductionEnv, staticSecurityHeaders } from './config/build-env.ts';

/**
 * Configuration Next.js — durcissement SEC-01 / SEC-22 / SEC-40.
 *
 * - `next build` échoue si la configuration publique n'est pas une
 *   configuration de production sûre (Keycloak, API en https, aucune
 *   identité de développement) : voir `config/build-env.ts`.
 * - En-têtes de sécurité statiques sur toutes les routes, sans
 *   `X-Powered-By` ; la CSP (nonce par requête) est posée par `src/proxy.ts`.
 * - `output: 'standalone'` pour l'image Docker (SEC-23).
 */
// Valeurs de `next/constants` reprises en dur (stables, documentées par
// Next.js) plutôt qu'importées : sur ce poste, le binaire natif SWC est
// bloqué par une politique de contrôle applicatif (Application Control),
// ce qui fait retomber la transformation de ce fichier sur un chemin qui
// laisse l'import tel quel et échoue à la résolution ESM (`next/constants`
// sans extension). Aucun impact fonctionnel : ce sont de simples chaînes.
const PHASE_PRODUCTION_BUILD = 'phase-production-build';
const PHASE_DEVELOPMENT_SERVER = 'phase-development-server';

export default function nextConfig(phase: string): NextConfig {
  const isProdBuild = phase === PHASE_PRODUCTION_BUILD;
  const isDemo = process.env.NEXT_PUBLIC_DEMO_BUILD === 'true';

  // `next dev` lancé avec NODE_ENV=production : même exigence qu'un build.
  if (isProdBuild || (phase === PHASE_DEVELOPMENT_SERVER && process.env.NODE_ENV === 'production')) {
    assertProductionEnv(process.env);
  }

  const isProd = phase !== PHASE_DEVELOPMENT_SERVER;

  return {
    reactStrictMode: true,
    poweredByHeader: false,
    // SEC-23 : serveur autonome minimal pour l'image Docker (voir Dockerfile).
    // En mode démo LAN, standalone est désactivé (les chunks statiques ne
    // sont pas servis correctement par le serveur standalone).
    ...(!isDemo ? {
      output: 'standalone' as const,
      outputFileTracingRoot: process.cwd(),
    } : {}),
    turbopack: { root: process.cwd() },
    async headers() {
      return [{ source: '/:path*', headers: staticSecurityHeaders(isProd) }];
    },
    // Proxy same-origin pour les builds de démonstration LAN : les requêtes
    // /api/v1/* et /realtime/* sont renvoyées vers le backend local.
    ...(isDemo ? {
      async rewrites() {
        return [
          { source: '/api/v1/:path*', destination: 'http://localhost:3001/api/v1/:path*' },
          { source: '/realtime/:path*', destination: 'http://localhost:3001/realtime/:path*' },
        ];
      },
    } : {}),
    productionBrowserSourceMaps: false,
    ...(isProdBuild ? { experimental: { serverSourceMaps: false, turbopackSourceMaps: false } } : {}),
  };
}
