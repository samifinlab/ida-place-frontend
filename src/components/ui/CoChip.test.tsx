import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { bundledCompanyLogo, CoChip } from './CoChip';

describe('CoChip : logo de la compagnie', () => {
  it('logo fourni avec l’application, sinon le code coloré', () => {
    expect(bundledCompanyLogo('saa')).toBe('/brand-logos/SAA.png');
    expect(bundledCompanyLogo('GAM')).toBeUndefined();

    const { container, rerender } = render(<CoChip code="SAA" />);
    expect(container.querySelector('.co-chip-img img')).toHaveAttribute('src', '/brand-logos/SAA.png');
    rerender(<CoChip code="GAM" color="#0A7A3B" />);
    expect(screen.getByText('GAM')).toHaveClass('co-chip');
  });

  it('withCode : code sous le logo (colonne « Compagnie » des tableaux d’agences), jamais répété sans logo', () => {
    const { container, rerender } = render(<CoChip code="SAA" withCode />);
    expect(container.querySelector('.co-chip-wrap')).toHaveClass('co-chip-stacked');
    expect(container.querySelector('.co-chip-code')).toHaveTextContent('SAA');

    // Sans logo, la vignette affiche déjà le code : pas de second « GAM » dessous.
    rerender(<CoChip code="GAM" withCode />);
    expect(screen.getAllByText('GAM')).toHaveLength(1);
    expect(container.querySelector('.co-chip-code')).toBeNull();
    expect(container.querySelector('.co-chip-wrap')).not.toHaveClass('co-chip-stacked');
  });
});
