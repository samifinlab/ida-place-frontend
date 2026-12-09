import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { MaskedValue } from './Masked';

describe('MaskedValue : valeur héritée « — » = case vide (retour 28/11)', () => {
  it('« — », « - » ou vide : rien n’est rendu ; une vraie valeur reste affichée', () => {
    for (const v of ['—', '-', ' ', '']) {
      const { container, unmount } = renderWithProviders(<MaskedValue value={v} mono />);
      expect(container.textContent).toBe('');
      unmount();
    }
    const { container } = renderWithProviders(<MaskedValue value="16-984-761" mono />);
    expect(container.textContent).toBe('16-984-761');
  });
});
