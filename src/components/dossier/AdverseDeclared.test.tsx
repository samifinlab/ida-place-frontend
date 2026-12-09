import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { AdverseClaimNotice, AlreadyDeclaredReport } from './AdverseDeclared';

/**
 * Profils prédéfinis, client 30/11 (« chaque agence ne voit que les dossiers de ses assurés ») : un accident déjà déclaré
 * par l'adverse en désignant une AUTRE agence de sa compagnie reste bloquant, mais le dossier n'est pas publié
 * (`withheld`) : ni référence, ni lien pour l'ouvrir.
 */
describe('Accident déjà déclaré, dossier d’une autre agence de sa compagnie (withheld)', () => {
  const withheld = { claimId: '', reference: '', company: 'SAA', accidentDate: '2026-11-20', withheld: true };

  it('encart du formulaire : message bloquant sans référence ni bouton d’ouverture', () => {
    const onOpen = vi.fn();
    renderWithProviders(<AdverseClaimNotice existing={withheld} onOpen={onOpen} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Cet accident a déjà été déclaré par la compagnie SAA : le dossier est suivi par une autre agence de votre compagnie.');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('bilan d’import : ligne sans lien ; un dossier publié garde son lien', () => {
    const onOpen = vi.fn();
    renderWithProviders(
      <AlreadyDeclaredReport
        items={[
          { ...withheld, rowNumber: 1 },
          { claimId: 'c-2', reference: 'DOS-2026-00002', company: 'SAA', agency: 'AG-19-01', accidentDate: '2026-11-21', rowNumber: 2 },
        ]}
        onOpen={onOpen}
        showRows
      />,
    );
    expect(screen.getByText('dossier suivi par une autre agence de votre compagnie')).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['DOS-2026-00002']);
  });
});
