'use client';

import { useCompanyEntry } from '@/lib/company-directory';
import { useCompanyLogoUrl } from '@/lib/company-logo';
import { companyNameForDisplay } from '@/lib/company-label';
import { safeColor } from '@/lib/safe-values';

/**
 * Logos réels des compagnies adhérentes, fournis par l'opérateur de place
 * (fichiers statiques sous `public/brand-logos/`, jamais de dépendance
 * externe). Clé = code compagnie en MAJUSCULES, comme le référentiel.
 * Une compagnie sans fichier ici (test/démo : GAM, GOVE, NEW2, QAT1, WDR1…)
 * retombe sur la vignette texte ci-dessous.
 */
const BRAND_LOGOS: Record<string, string> = {
  CAAR: '/brand-logos/CAAR.png',
  CAAT: '/brand-logos/CAAT.webp',
  '2A': '/brand-logos/2A.jpg',
  SAA: '/brand-logos/SAA.png',
  CASH: '/brand-logos/CASH.png',
};

/** Logo fourni avec l'application pour ce code compagnie, s'il existe. */
export function bundledCompanyLogo(code: string): string | undefined {
  return BRAND_LOGOS[code.toUpperCase()];
}

/**
 * Composant transverse `coChip(code)` (A.3) : vignette « logo » de la
 * compagnie, comme la maquette — cartouche blanc bordé. Affiche le logo
 * déposé dans le référentiel (annuaire chargé par la coque), à défaut le
 * logo fourni avec l'application (`BRAND_LOGOS`) ; sinon,
 * repli sur le code dans sa couleur de marque (`color`, passée par
 * l'appelant ou lue dans l'annuaire chargé par la coque). SEC-50 : dans le
 * repli, la couleur n'est appliquée que si elle respecte `#RRGGBB`.
 * `withCode` : code compagnie sous le logo (le repli texte affiche déjà le code, il n'est pas répété).
 */
export function CoChip({
  code,
  color,
  name,
  withName = false,
  withCode = false,
}: {
  code: string;
  color?: string;
  name?: string;
  withName?: boolean;
  withCode?: boolean;
}) {
  const entry = useCompanyEntry(code);
  // Retour client 28/11 : un nom stocké « SAA — Société… » s'affiche « SAA · Société… » (aucun tiret cadratin).
  const rawLabel = name ?? entry?.name;
  const label = rawLabel ? companyNameForDisplay(rawLabel) : undefined;
  // Logo déposé dans « Compagnies & agences » d'abord, puis logo fourni avec l'application, puis code coloré.
  const uploaded = useCompanyLogoUrl(entry?.id, entry?.logoUpdatedAt);
  const logo = uploaded ?? BRAND_LOGOS[code.toUpperCase()];
  const codeBelow = withCode && !!logo;
  return (
    <span className={codeBelow ? 'co-chip-wrap co-chip-stacked' : 'co-chip-wrap'} title={label ?? code}>
      {logo ? (
        <span className="co-chip co-chip-img">
          <img src={logo} alt={label ?? code} />
        </span>
      ) : (
        <span className="co-chip" style={{ color: safeColor(color ?? entry?.color, 'var(--ink-2)') }}>
          {code}
        </span>
      )}
      {codeBelow ? <span className="co-chip-code">{code}</span> : null}
      {withName && label ? <span className="co-chip-name">{label}</span> : null}
    </span>
  );
}
