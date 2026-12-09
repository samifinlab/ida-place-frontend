/**
 * `info`/`amber`/`pri` (retour client 2026-11-08) : teintes supplémentaires, construites sur des
 * jetons existants (parties A/B, couleur primaire), pour qu'un état ait sa propre couleur quand
 * ok/warn/ko/a ne suffisent pas (ex. les 7 états d'un recours).
 */
export type TagTone = 'ok' | 'warn' | 'ko' | 'a' | 'info' | 'amber' | 'pri';

/** Composant transverse `.tag` (A.3) — états ok/warn/ko/a. */
export function Tag({ tone, children }: { tone: TagTone; children: React.ReactNode }) {
  return <span className={`tag ${tone}`}>{children}</span>;
}
