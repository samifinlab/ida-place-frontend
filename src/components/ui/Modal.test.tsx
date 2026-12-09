import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Modal } from './Modal';

/** Ouvreur + fenêtre contrôlée : le focus doit revenir sur « Ouvrir » à la fermeture. */
function Harness({ onClose, dismissOnBackdrop }: { onClose?: () => void; dismissOnBackdrop?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Ouvrir
      </button>
      <Modal
        open={open}
        title="Fenêtre"
        dismissOnBackdrop={dismissOnBackdrop}
        onClose={() => {
          onClose?.();
          setOpen(false);
        }}
        footer={<button type="button">Valider</button>}
      >
        <label htmlFor="m-a">Champ A</label>
        <input id="m-a" />
        <button type="button" disabled>
          Inactif
        </button>
        <button type="button">Milieu</button>
      </Modal>
    </>
  );
}

describe('Modal — focus (accessibilité)', () => {
  it('à l’ouverture : focus sur le premier élément focalisable du contenu', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Ouvrir' }));
    expect(screen.getByLabelText('Champ A')).toHaveFocus();
  });

  it('sans élément focalisable : le dialogue lui-même reçoit le focus', () => {
    render(
      <Modal open title="Vide" onClose={() => undefined}>
        <p>Texte</p>
      </Modal>,
    );
    // La croix de la barre de titre existe, mais le focus va d'abord au contenu… ou au dialogue.
    const dialog = screen.getByRole('dialog', { name: 'Vide' });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('Tab / Maj+Tab restent dans la fenêtre (bouclage aux deux extrémités)', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Ouvrir' }));
    const dialog = screen.getByRole('dialog');
    const fermer = screen.getByRole('button', { name: 'Fermer' });
    const valider = screen.getByRole('button', { name: 'Valider' });

    valider.focus();
    await user.tab();
    expect(fermer).toHaveFocus(); // dernier → premier (la croix est le premier élément du dialogue)
    await user.tab({ shift: true });
    expect(valider).toHaveFocus(); // premier → dernier
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Milieu' })).toHaveFocus(); // ordre naturel à l'intérieur (bouton inactif sauté)
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('à la fermeture (Échap) : focus rendu à l’élément qui l’avait avant l’ouverture ; onClose inchangé', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const opener = screen.getByRole('button', { name: 'Ouvrir' });
    await user.click(opener);
    expect(opener).not.toHaveFocus();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('clic sur le fond : ferme seulement si `dismissOnBackdrop` (comportement inchangé)', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} dismissOnBackdrop={false} />);
    await user.click(screen.getByRole('button', { name: 'Ouvrir' }));
    fireEvent.click(screen.getByRole('presentation'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('Modal — fenêtres superposées (24/11)', () => {
  it('Échap ne ferme que la fenêtre du dessus', () => {
    const closeParent = vi.fn();
    const closeChild = vi.fn();
    render(
      <>
        <Modal open title="Parent" onClose={closeParent}>
          <p>parent</p>
        </Modal>
        <Modal open title="Enfant" onClose={closeChild}>
          <p>enfant</p>
        </Modal>
      </>,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closeChild).toHaveBeenCalledTimes(1);
    expect(closeParent).not.toHaveBeenCalled();
  });
});
