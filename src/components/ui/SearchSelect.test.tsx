import { fireEvent, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import { CompanySelect } from './CompanySelect';
import { SearchSelect, SearchSelectOption } from './SearchSelect';

const WILAYAS: SearchSelectOption[] = [
  { value: '16', label: '16 · Alger' },
  { value: '19', label: '19 · Sétif' },
  { value: '06', label: '06 · Béjaïa' },
];

/** Liste contrôlée, comme dans les écrans. */
function Harness({ initial = '', emptyLabel, onChange }: { initial?: string; emptyLabel?: string; onChange?: (v: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <SearchSelect
      ariaLabel="Wilaya"
      value={value}
      emptyLabel={emptyLabel}
      placeholder="Choisir"
      options={WILAYAS}
      onChange={(v) => {
        setValue(v);
        onChange?.(v);
      }}
    />
  );
}

// Aucun appel attendu (le profil chargé par les fournisseurs répond 404).
beforeEach(() => mockFetchRouter(() => undefined));
afterEach(() => vi.unstubAllGlobals());

const trigger = () => screen.getByRole('button', { name: 'Wilaya' });
const search = () => screen.getByRole('combobox', { name: /Rechercher/ });
const options = () => within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent);

describe('SearchSelect : liste déroulante avec recherche', () => {
  it('fermée : affiche le libellé vide ; ouverte : champ de recherche focalisé, options sans la valeur vide', () => {
    renderWithProviders(<Harness emptyLabel="Toutes les wilayas" />);
    expect(trigger()).toHaveTextContent('Toutes les wilayas');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    fireEvent.click(trigger());
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(search()).toHaveFocus();
    // « Toutes les wilayas » n'est pas une ligne de la liste : on y revient par la croix « Effacer ».
    expect(options()).toEqual(['16 · Alger', '19 · Sétif', '06 · Béjaïa']);
  });

  it('recherche insensible à la casse et aux accents ; « Aucun résultat » sinon', () => {
    renderWithProviders(<Harness />);
    fireEvent.click(trigger());
    fireEvent.change(search(), { target: { value: 'BEJAIA' } });
    expect(options()).toEqual(['06 · Béjaïa']);
    fireEvent.change(search(), { target: { value: 'setif' } });
    expect(options()).toEqual(['19 · Sétif']);
    fireEvent.change(search(), { target: { value: 'oran' } });
    expect(within(screen.getByRole('listbox')).getByText('Aucun résultat')).toBeInTheDocument();
    expect(within(screen.getByRole('listbox')).queryAllByRole('option')).toHaveLength(0);
  });

  it('clic sur une option : la choisit, ferme la liste et rend le focus au bouton', () => {
    const onChange = vi.fn();
    renderWithProviders(<Harness onChange={onChange} />);
    fireEvent.click(trigger());
    fireEvent.mouseDown(screen.getByRole('option', { name: '19 · Sétif' }));
    expect(onChange).toHaveBeenCalledWith('19');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(trigger()).toHaveTextContent('19 · Sétif');
    expect(trigger()).toHaveFocus();
  });

  it('clavier : ↓ ouvre sur l’option choisie, ↓/↑ parcourent, Entrée choisit, Échap ferme sans changer', () => {
    const onChange = vi.fn();
    renderWithProviders(<Harness initial="16" onChange={onChange} />);
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: '16 · Alger' })).toHaveAttribute('aria-selected', 'true');
    expect(search()).toHaveAttribute('aria-activedescendant', screen.getByRole('option', { name: '16 · Alger' }).id);

    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    fireEvent.keyDown(search(), { key: 'ArrowUp' });
    expect(search()).toHaveAttribute('aria-activedescendant', screen.getByRole('option', { name: '19 · Sétif' }).id);
    fireEvent.keyDown(search(), { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('19');

    fireEvent.keyDown(trigger(), { key: 'Enter' });
    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    fireEvent.keyDown(search(), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(trigger()).toHaveFocus();
  });

  it('croix « Effacer » : seulement avec une valeur choisie et un libellé vide ; revient à la valeur vide', () => {
    const onChange = vi.fn();
    const { unmount } = renderWithProviders(<Harness emptyLabel="Toutes les wilayas" initial="19" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Effacer : Wilaya' }));
    expect(onChange).toHaveBeenCalledWith('');
    expect(trigger()).toHaveTextContent('Toutes les wilayas');
    expect(screen.queryByRole('button', { name: 'Effacer : Wilaya' })).not.toBeInTheDocument();
    unmount();

    // Sans libellé vide (champ obligatoire), aucune croix : le placeholder s'affiche tant que rien n'est choisi.
    renderWithProviders(<Harness initial="19" />);
    expect(screen.queryByRole('button', { name: /Effacer/ })).not.toBeInTheDocument();
  });

  it('clic en dehors : ferme la liste sans rien choisir', () => {
    const onChange = vi.fn();
    renderWithProviders(<Harness onChange={onChange} />);
    fireEvent.click(trigger());
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('désactivée : ne s’ouvre pas', () => {
    renderWithProviders(<SearchSelect ariaLabel="Wilaya" value="" disabled options={WILAYAS} onChange={vi.fn()} />);
    fireEvent.click(trigger());
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});

describe('CompanySelect : compagnies avec logo, recherche par code ou nom', () => {
  const COMPANIES = [
    { value: 'c-saa', code: 'SAA', name: "Société Nationale d'Assurance" },
    { value: 'c-gam', code: 'GAM', name: 'Générale Assurance Méditerranéenne', color: '#0A7A3B' },
  ];

  it('chaque option montre le logo (ou le code) et le nom ; la recherche trouve aussi le code', () => {
    const onChange = vi.fn();
    renderWithProviders(<CompanySelect ariaLabel="Compagnie" value="" emptyLabel="Toutes les compagnies" options={COMPANIES} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Compagnie' }));

    const saa = screen.getByRole('option', { name: /Société Nationale/ });
    expect(saa.querySelector('img')).toHaveAttribute('src', '/brand-logos/SAA.png');
    // Sans logo : le code dans sa couleur, à la même place.
    const gam = screen.getByRole('option', { name: /Générale Assurance/ });
    expect(within(gam).getByText('GAM')).toHaveClass('co-chip');

    fireEvent.change(screen.getByRole('combobox', { name: /Rechercher/ }), { target: { value: 'gam' } });
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1);
    fireEvent.mouseDown(screen.getByRole('option', { name: /Générale Assurance/ }));
    expect(onChange).toHaveBeenCalledWith('c-gam');
  });
});
