'use client';

import { useId } from 'react';
import { useI18n } from '@/i18n/provider';
import { Combobox, ComboboxOption } from '@/components/ui/Combobox';
import type { TranslationKey } from '@/i18n/translations';
import { ApiError } from '@/lib/api-error';
import { describeApiError } from '@/lib/error-message';

/**
 * Briques de formulaire de l'écran 12 (Référentiel de place), partagées par
 * ses sections. Couleurs : tokens uniquement (`tokens.css`).
 */

const FIELD_LABEL_STYLE: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 'var(--k-fs-xs)', color: 'var(--ink-2)' };
const FIELD_ERROR_STYLE: React.CSSProperties = { color: 'var(--ko)', fontSize: 'var(--k-fs-xs)' };
const CONTROL_STYLE: React.CSSProperties = {
  padding: '6px 10px',
  border: '1px solid var(--rule-strong)',
  borderRadius: 'var(--k-r-s)',
  font: 'inherit',
  background: 'var(--paper)',
  color: 'var(--ink)',
};

export function LabeledInput({
  label,
  value,
  onChange,
  type = 'text',
  disabled,
  required,
  lang,
  min,
  max,
  maxLength,
  placeholder,
  name,
  onBlur,
  error,
}: {
  label: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  /** Nom du champ (formulaires Formik : `touched`/`errors` sont indexés par ce nom). */
  name?: string;
  onBlur?: () => void;
  /** Message de validation affiché sous le champ (champ marqué invalide). */
  error?: string;
  type?: string;
  /** Bornes d'un champ date/nombre (ex. date de paiement : du règlement à aujourd'hui). */
  min?: string;
  max?: string;
  maxLength?: number;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  /** Langue du widget natif (ex. sélecteur de date/mois) — voir retour client, le picker suit sinon la langue du navigateur. */
  lang?: string;
}) {
  const errorId = useId();
  return (
    <label style={FIELD_LABEL_STYLE}>
      {label}
      <input
        type={type}
        name={name}
        value={value}
        disabled={disabled}
        required={required}
        lang={lang}
        min={min}
        max={max}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        style={error ? { ...CONTROL_STYLE, borderColor: 'var(--ko)' } : CONTROL_STYLE}
      />
      {error ? (
        <span id={errorId} style={FIELD_ERROR_STYLE}>
          {error}
        </span>
      ) : null}
    </label>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

/**
 * Retour client 26/11 : liste longue (ex. 300 agences SAA) — même champ qu'un `LabeledSelect`, mais cherchable
 * (nom, code, wilaya…) grâce au `Combobox` transverse. `noneLabel` : choix « aucun » proposé en tête (valeur vide).
 */
export function LabeledCombobox({
  id,
  label,
  value,
  onChange,
  options,
  placeholder,
  emptyLabel,
  noneLabel,
  disabled,
  loading,
  loadingLabel,
  required,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: ComboboxOption[];
  placeholder: string;
  emptyLabel: string;
  noneLabel?: string;
  disabled?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  required?: boolean;
}) {
  const NONE = '__aucun__';
  const all = noneLabel ? [{ id: NONE, label: noneLabel }, ...options] : options;
  return (
    <div style={FIELD_LABEL_STYLE}>
      <label htmlFor={id}>{label}</label>
      <Combobox
        id={id}
        options={all}
        value={value === '' && noneLabel ? NONE : value}
        onChange={(v) => onChange(v === NONE ? '' : v)}
        placeholder={placeholder}
        emptyLabel={emptyLabel}
        disabled={disabled}
        loading={loading}
        loadingLabel={loadingLabel}
        required={required}
      />
    </div>
  );
}

export function LabeledSelect({
  label,
  value,
  onChange,
  options,
  disabled,
  required,
  name,
  onBlur,
  error,
}: {
  label: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  options: Array<string | SelectOption>;
  disabled?: boolean;
  required?: boolean;
  /** Nom du champ (formulaires Formik). */
  name?: string;
  onBlur?: () => void;
  /** Message de validation affiché sous le champ (champ marqué invalide). */
  error?: string;
}) {
  const errorId = useId();
  return (
    <label style={FIELD_LABEL_STYLE}>
      {label}
      <select
        name={name}
        value={value}
        disabled={disabled}
        required={required}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        style={error ? { ...CONTROL_STYLE, borderColor: 'var(--ko)' } : CONTROL_STYLE}
      >
        {options.map((o) => {
          const opt = typeof o === 'string' ? { value: o, label: o } : o;
          return (
            <option key={opt.value} value={opt.value} disabled={opt.disabled}>
              {opt.label}
            </option>
          );
        })}
      </select>
      {error ? (
        <span id={errorId} style={FIELD_ERROR_STYLE}>
          {error}
        </span>
      ) : null}
    </label>
  );
}


export function LabeledCheckbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 'var(--k-fs-s)', color: 'var(--ink)' }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function FormStack({ children }: { children: React.ReactNode }) {
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s-3)' }}>{children}</div>;
}

/**
 * Bouton d'action principal (pied de modale, en-tête de section) : forme du design system (`.btn-primary`,
 * arrondi, comme « Créer une agence » ou « Créer un dossier » ; retour client 29/11).
 */
export function PrimaryButton({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="btn-primary" disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

/** Action de ligne de tableau (même rendu que les actions de l'écran Échanges). */
export function RowAction({ children, onClick, disabled, ariaLabel }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; ariaLabel?: string }) {
  return (
    <button type="button" className="tag a" disabled={disabled} onClick={onClick} aria-label={ariaLabel} style={{ border: 'none', cursor: disabled ? 'not-allowed' : 'pointer' }}>
      {children}
    </button>
  );
}

export function RowActions({ children }: { children: React.ReactNode }) {
  return <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>{children}</span>;
}

/**
 * Libellé d'erreur : code métier connu → texte traduit (`t` fourni, voir
 * `lib/error-message.ts`) ; sinon message du backend (ex. 409) s'il existe ;
 * sinon le libellé de repli.
 */
export function apiErrorMessage(err: unknown, fallback: string, t?: (key: TranslationKey) => string): string {
  if (t) return describeApiError(err, t, fallback);
  return err instanceof ApiError && err.message ? err.message : fallback;
}

/** Chargement / erreur avec « Réessayer » / contenu — même rendu que les autres sections de l'écran. */
export function QueryState({
  isLoading,
  error,
  onRetry,
  children,
}: {
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  if (isLoading) return <p>{t('common.loading')}</p>;
  if (error) {
    return (
      <div className="note ko" role="alert">
        <span>{t('common.error')}</span>
        <button type="button" onClick={onRetry}>
          {t('common.retry')}
        </button>
      </div>
    );
  }
  return <>{children}</>;
}

export function SubTitle({ children }: { children: React.ReactNode }) {
  return <strong style={{ display: 'block', marginBottom: 'var(--s-2)', fontSize: 'var(--k-fs-s)' }}>{children}</strong>;
}

export function Hint({ children }: { children: React.ReactNode }) {
  return <p style={{ fontSize: 'var(--k-fs-xs)', color: 'var(--ink-3)', marginTop: 'var(--s-3)' }}>{children}</p>;
}
