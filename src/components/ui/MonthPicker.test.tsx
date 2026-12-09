import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { MonthPicker } from './MonthPicker';

/** Retour client 2026-11-15 : « le bouton de sélection de date ne fonctionne pas » (écran Cycle mensuel). */

function Harness({ initial = '2026-11', locale = 'fr-FR' }: { initial?: string; locale?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <MonthPicker id="p" value={value} onChange={setValue} locale={locale} label="Période" prevYearLabel="Année précédente" nextYearLabel="Année suivante" />
      <output data-testid="value">{value}</output>
    </>
  );
}

describe('MonthPicker', () => {
  it('le clic ouvre la fenêtre des mois ; choisir un mois change la période et ferme', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const button = screen.getByRole('button', { name: 'Période : novembre 2026' });
    await user.click(button);
    expect(screen.getByRole('dialog', { name: 'Période' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'novembre 2026' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'mars 2026' }));
    expect(screen.getByTestId('value')).toHaveTextContent('2026-03');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('change d’année avec les flèches ‹ ›', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: /Période/ }));
    await user.click(screen.getByRole('button', { name: 'Année précédente' }));
    await user.click(screen.getByRole('button', { name: 'décembre 2025' }));
    expect(screen.getByTestId('value')).toHaveTextContent('2025-12');
  });

  it('au clavier : flèches pour se déplacer (passage d’année compris), Entrée pour choisir, Échap pour fermer', async () => {
    const user = userEvent.setup();
    render(<Harness initial="2026-12" />);
    screen.getByRole('button', { name: /Période/ }).focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('button', { name: 'décembre 2026' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: 'janvier 2027' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('value')).toHaveTextContent('2027-01');
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('value')).toHaveTextContent('2027-01');
  });

  it('libellés dans la langue de l’application (arabe)', async () => {
    const user = userEvent.setup();
    render(<Harness locale="ar-DZ" />);
    await user.click(screen.getByRole('button', { name: /Période/ }));
    expect(screen.getAllByRole('button').some((b) => /[؀-ۿ]/.test(b.textContent ?? ''))).toBe(true);
  });
});
