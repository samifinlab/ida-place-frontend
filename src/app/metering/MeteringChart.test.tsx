import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { measureUnit, MeteringChart, physicalUnit } from './MeteringChart';

/** Retours 23/11 — métrologie : chiffres de l'axe tronqués, libellé du quota coupé, unité de mesure. */
describe('MeteringChart — lisibilité (retours 23/11)', () => {
  const points = ['2026-09', '2026-10', '2026-11'].map((period, i) => ({ period, value: 700 + i * 50 }));

  it('unité de mesure déduite de l’unité de facturation ; unités physiques seulement pour les tuiles', () => {
    expect(measureUnit('1 000 appels')).toBe('appels');
    expect(measureUnit('1 000 appels')).toBe('appels');
    expect(measureUnit('100 e-mails')).toBe('e-mails');
    expect(measureUnit('Go-mois')).toBe('Go');
    expect(measureUnit('dossier')).toBe('dossier');
    expect(physicalUnit('Go-mois')).toBe('Go');
    expect(physicalUnit('Go·h')).toBe('Go·h');
    expect(physicalUnit('h vCPU')).toBe('h vCPU');
    expect(physicalUnit('1 000 appels')).toBeUndefined();
    expect(physicalUnit('dossier')).toBeUndefined();
  });

  it('marge gauche à la largeur du plus long chiffre ; quota en haut du graphe : libellé sous la ligne ; légende en unité de mesure', () => {
    const { container } = renderWithProviders(<MeteringChart points={points} quota={150_000} unit="1 000 appels" />);
    const ticks = Array.from(container.querySelectorAll('text.mtr-tick')).filter((n) => /\d\s?\d{3}|^0$/.test(n.textContent ?? ''));
    const top = ticks.find((n) => (n.textContent ?? '').replace(/\D/g, '') === '150000');
    expect(top).toBeDefined();
    // « 150 000 » (7 caractères) : ancre de fin à ≥ 7 × 6,6 px du bord — plus de troncature.
    expect(Number(top!.getAttribute('x'))).toBeGreaterThanOrEqual(7 * 6.6);

    const line = container.querySelector('line.mtr-quota')!;
    const label = container.querySelector('text.mtr-quota-label')!;
    expect(label.textContent).toMatch(/quota inclus 150\s?000/);
    expect(Number(label.getAttribute('y'))).toBeGreaterThan(Number(line.getAttribute('y1')));

    expect(container.querySelector('.mtr-caption')?.textContent).toMatch(/unité\s: appels$/);
    expect(container.querySelector('.mtr-caption')?.textContent).not.toMatch(/1\s?000/);
  });

  it('quota sous le maximum : libellé au-dessus de la ligne', () => {
    const { container } = renderWithProviders(<MeteringChart points={[{ period: '2026-11', value: 100 }]} quota={60} unit="Go-mois" />);
    const line = container.querySelector('line.mtr-quota')!;
    const label = container.querySelector('text.mtr-quota-label')!;
    expect(Number(label.getAttribute('y'))).toBeLessThan(Number(line.getAttribute('y1')));
  });
});
