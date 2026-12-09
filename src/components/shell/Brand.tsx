/**
 * Marques de l'en-tête (A.3) — logo IDA Assurance (fichier fourni
 * 2026-11-01, remplace l'ancien logo FinLab) et logo IDA Place (document
 * validé). Icône : `public/ida-assurance-icon.png` (fond blanc incrusté, fusion
 * `multiply` en thème clair — globals.css).
 */
export function IdaAssuranceIcon({ size = 22 }: { size?: number }) {
  return (
    <span className="idaa-chip" style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/ida-assurance-icon.png" alt="" width={size} height={size} />
    </span>
  );
}

/** Logo de l'en-tête : même fichier que la page d'accueil publique (`LandingPage`). */
export const IDA_ASSURANCE_LOGO_SRC = '/landing/site/ida-assurance.webp';

/**
 * Retours client 30/11 : le logo de l'en-tête paraissait « masqué » (PNG à fond blanc fondu dans le
 * bandeau). Il reprend celui de la page d'accueil (WebP à fond transparent), affiché tel quel, sans
 * filtre ni fusion ; en thème sombre, un cartouche blanc le garde lisible sans le dénaturer.
 */
export function IdaAssuranceLogo({ height = 20 }: { height?: number }) {
  return (
    <span className="idaa-chip idaa-wordmark" style={{ height: height + 14 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={IDA_ASSURANCE_LOGO_SRC} alt="IDA Assurance" style={{ height, width: 'auto' }} />
    </span>
  );
}
