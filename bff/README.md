# BFF IDA Place (Backend for Frontend)

Seul point d'entrée des appels du navigateur vers l'API. La connexion Keycloak (Authorization Code + PKCE)
est menée **côté serveur** : les jetons restent dans le BFF ; le navigateur ne reçoit qu'un cookie de session
opaque `ida_bff` (signé, `HttpOnly`, `SameSite=Lax`, `Secure` en https). Chaque appel `/api/*` et le
WebSocket `/socket.io/*` sont relayés vers l'API NestJS avec `Authorization: Bearer <jeton>`.

```
Internet ─► Nginx 443 ─┬─ /auth/callback, /auth/logged-out, /bff/*, /api/*, /socket.io/* ─► BFF (127.0.0.1:4010) ─► API (127.0.0.1:3001) ─► PostgreSQL
                       ├─ /auth/*  ─► Keycloak (127.0.0.1:8080)
                       └─ /        ─► frontend Next.js (127.0.0.1:3000)
```

Aucune dépendance d'exécution (Node 22 : `node:http`, `node:crypto`, `fetch`).

## Construire, tester, lancer

```bash
npm run build:bff        # tsc -p bff/tsconfig.json → bff/dist
npx vitest run bff       # tests (Keycloak simulé, API locale)
node bff/dist/main.js    # variables ci-dessous
```

Le frontend doit être construit avec `NEXT_PUBLIC_AUTH_MODE=bff` (`NEXT_PUBLIC_API_URL` = origine publique).

## Variables

| Variable | Exemple production | Rôle |
|---|---|---|
| `NODE_ENV` | `production` | impose une origine https, désactive `BFF_PAGES_UPSTREAM` |
| `BFF_PORT` / `BFF_LISTEN_HOST` | `4010` / `127.0.0.1` | écoute (derrière Nginx) |
| `BFF_PUBLIC_ORIGIN` | `https://197.140.40.138` | adresses de retour, contrôle d'origine (CSRF, WebSocket) |
| `BFF_API_UPSTREAM` | `http://127.0.0.1:3001` | API NestJS |
| `BFF_KEYCLOAK_PUBLIC_URL` | `https://197.140.40.138/auth` | Keycloak vu du navigateur |
| `BFF_KEYCLOAK_INTERNAL_URL` | `http://127.0.0.1:8080/auth` | échange de code et renouvellement (boucle locale) |
| `BFF_KEYCLOAK_REALM` / `BFF_KEYCLOAK_CLIENT_ID` | `ida-place` / `ida-place-web` | client public, PKCE S256 |
| `BFF_KEYCLOAK_CLIENT_SECRET` | — | seulement si le client devient confidentiel |
| `BFF_COOKIE_SECRET` | 48 caractères aléatoires | signature du cookie (obligatoire, ≥ 32) |
| `BFF_SESSION_MAX_SECONDS` | `36000` | durée maximale d'une session |
| `BFF_RATE_LIMIT_PER_MINUTE` | `600` | requêtes API par minute et par session |
| `BFF_PAGES_UPSTREAM` | — (développement : `http://127.0.0.1:3027`) | relais des pages hors production |

## Garanties et limites

- `Authorization`, `Cookie` et `x-dev-user` envoyés par le navigateur ne sont jamais relayés.
- Requêtes modifiantes : en-tête `x-ida-bff: 1` et même origine exigés (CSRF) ; WebSocket : même origine.
- Jeton renouvelé 30 s avant expiration ; échec = session fermée (401, le navigateur repasse par Keycloak).
- Sessions **en mémoire**, instance unique : un redémarrage du BFF ferme les sessions (reconnexion
  transparente tant que la session SSO Keycloak est active).
- Retour arrière : Nginx renvoie `/api`, `/socket.io` vers l'API et `/auth/callback` vers le frontend, et le
  frontend est reconstruit avec `NEXT_PUBLIC_AUTH_MODE=keycloak`.
