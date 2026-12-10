'use client';

import { useId } from 'react';
import { CompanySelect, CompanySelectOption } from '@/components/ui/CompanySelect';
import { SearchSelect, SearchSelectOption } from '@/components/ui/SearchSelect';

/**
 * Briques des formulaires en fenêtre (compagnie, agence…) : sections titrées, rangées de champs côte à côte, champs
 * texte / liste avec libellé, astérisque rouge des champs obligatoires, préfixe facultatif (ex. indicatif « +213 ») et
 * message d'erreur sous le champ. Styles : `.ff-*` (globals.css).
 */

export function FormSection({
  title,
  optionalLabel,
  children,
}: {
  title: string;
  /** Mention à droite du titre (ex. « Facultatif »). */
  optionalLabel?: string;
  children: React.ReactNode;
}) {
  // Groupe de champs nommé par son titre (comme un <fieldset> et sa <legend>), pour les lecteurs d'écran.
  const titleId = useId();
  return (
    <section className="ff-section" role="group" aria-labelledby={titleId}>
      <div className="ff-section-head">
        <h3 id={titleId}>{title}</h3>
        {optionalLabel ? <span className="ff-optional">{optionalLabel}</span> : null}
      </div>
      {children}
    </section>
  );
}

/** Champs côte à côte ; `columns` : gabarit CSS (`grid-template-columns`), une colonne sur petit écran. */
export function FormRow({ columns = '1fr 1fr', children }: { columns?: string; children: React.ReactNode }) {
  return (
    <div className="ff-row" style={{ '--ff-cols': columns } as React.CSSProperties}>
      {children}
    </div>
  );
}

interface FieldProps {
  label: string;
  required?: boolean;
  error?: string;
  name?: string;
  disabled?: boolean;
  onBlur?: () => void;
}

function FieldShell({
  id,
  label,
  required,
  error,
  errorId,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  error?: string;
  errorId: string;
  children: React.ReactNode;
}) {
  return (
    <div className="ff-field">
      <label htmlFor={id} className="ff-label">
        {label}
        {required ? (
          <span className="ff-required" aria-hidden="true">
            {' '}
            *
          </span>
        ) : null}
      </label>
      {children}
      {error ? (
        <span id={errorId} className="ff-error">
          {error}
        </span>
      ) : null}
    </div>
  );
}

export function TextField({
  label,
  required,
  error,
  name,
  disabled,
  onBlur,
  value,
  onChange,
  type = 'text',
  placeholder,
  maxLength,
  prefix,
  inputMode,
}: FieldProps & {
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
  maxLength?: number;
  /** Texte fixe devant la saisie (ex. « +213 »), hors de la valeur. */
  prefix?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const input = (
    <input
      id={id}
      className={prefix ? 'ff-bare' : `ff-control${error ? ' is-invalid' : ''}`}
      type={type}
      name={name}
      value={value}
      disabled={disabled}
      required={required}
      placeholder={placeholder}
      maxLength={maxLength}
      inputMode={inputMode}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
    />
  );
  return (
    <FieldShell id={id} label={label} required={required} error={error} errorId={errorId}>
      {prefix ? (
        <div className={`ff-control ff-prefixed${error ? ' is-invalid' : ''}${disabled ? ' is-disabled' : ''}`}>
          <span className="ff-prefix">{prefix}</span>
          {input}
        </div>
      ) : (
        input
      )}
    </FieldShell>
  );
}

/** Choix d'une compagnie avec son logo (voir `CompanySelect`). */
export function CompanySelectField({
  label,
  required,
  error,
  name,
  disabled,
  onBlur,
  value,
  onChange,
  options,
  placeholder,
  emptyLabel,
}: FieldProps & { value: string; onChange: (v: string) => void; options: CompanySelectOption[]; placeholder?: string; emptyLabel?: string }) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <FieldShell id={id} label={label} required={required} error={error} errorId={errorId}>
      <CompanySelect
        id={id}
        variant="field"
        name={name}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        options={options}
        placeholder={placeholder}
        emptyLabel={emptyLabel}
        disabled={disabled}
        required={required}
        invalid={!!error}
        describedBy={error ? errorId : undefined}
      />
    </FieldShell>
  );
}

/** Liste avec recherche (ex. wilayas) : voir `SearchSelect`. */
export function SearchSelectField({
  label,
  required,
  error,
  name,
  disabled,
  onBlur,
  value,
  onChange,
  options,
  placeholder,
  emptyLabel,
}: FieldProps & { value: string; onChange: (v: string) => void; options: SearchSelectOption[]; placeholder?: string; emptyLabel?: string }) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <FieldShell id={id} label={label} required={required} error={error} errorId={errorId}>
      <SearchSelect
        id={id}
        variant="field"
        name={name}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        options={options}
        placeholder={placeholder}
        emptyLabel={emptyLabel}
        disabled={disabled}
        required={required}
        invalid={!!error}
        describedBy={error ? errorId : undefined}
      />
    </FieldShell>
  );
}

export interface FieldOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export function SelectField({
  label,
  required,
  error,
  name,
  disabled,
  onBlur,
  value,
  onChange,
  options,
}: FieldProps & { value: string; onChange: (v: string) => void; options: FieldOption[] }) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <FieldShell id={id} label={label} required={required} error={error} errorId={errorId}>
      <select
        id={id}
        className={`ff-control ff-select${error ? ' is-invalid' : ''}`}
        name={name}
        value={value}
        disabled={disabled}
        required={required}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
    </FieldShell>
  );
}
