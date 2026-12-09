/**
 * Page d'accueil publique (`/accueil`). Le contenu est rendu par
 * `AuthProvider` (`src/lib/auth-context.tsx`, voir `src/lib/landing.ts`),
 * hors de la coque applicative et sans appel API : cette route existe pour
 * que Next.js la serve (200 au lieu de 404).
 */
export default function AccueilPage() {
  return null;
}
