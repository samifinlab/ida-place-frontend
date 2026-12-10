import type { FormikErrors } from 'formik';
import type { TranslationKey } from '@/i18n/translations';
import { ApiError } from './api-error';
import { describeApiError } from './error-message';

/** Erreur rattachée à un champ, telle que l'API la renvoie dans `details.fields` (400 de validation, refus métier sur un champ). */
export interface ApiFieldError {
  field: string;
  rule: string;
  message: string;
}

/** Message traduit par règle — commun à tous les formulaires (surcharge possible par champ, voir `applyServerErrors`). */
const RULE_KEYS: Record<string, TranslationKey> = {
  isNotEmpty: 'form.error.required',
  isDefined: 'form.error.required',
  isEmail: 'form.error.email',
  maxLength: 'form.error.tooLong',
  minLength: 'form.error.tooShort',
  matches: 'form.error.format',
  unique: 'form.error.taken',
};

/** Erreurs par champ d'une réponse de l'API (vide si l'erreur n'en porte pas). */
export function apiFieldErrors(err: unknown): ApiFieldError[] {
  if (!(err instanceof ApiError)) return [];
  const fields = (err.details as { fields?: unknown } | undefined)?.fields;
  if (!Array.isArray(fields)) return [];
  return fields.filter((f): f is ApiFieldError => !!f && typeof f === 'object' && typeof (f as ApiFieldError).field === 'string' && typeof (f as ApiFieldError).rule === 'string');
}

/**
 * Répartit une erreur de l'API dans un formulaire Formik : chaque erreur dont le champ existe dans le formulaire est
 * affichée SOUS ce champ (message traduit : surcharge `messages[champ][règle]`, sinon message commun de la règle) ;
 * le reste revient en message d'alerte pour la tête du formulaire. Renvoie `undefined` quand tout a trouvé sa place :
 * aucune erreur n'est affichée deux fois.
 */
export function applyServerErrors<T extends object>(
  err: unknown,
  form: { values: T; setErrors: (errors: FormikErrors<T>) => void },
  t: (key: TranslationKey) => string,
  fallback: string,
  messages: Partial<Record<keyof T, Partial<Record<string, string>>>> = {},
): string | undefined {
  const all = apiFieldErrors(err);
  const placed = all.filter((f) => f.field in form.values);
  const errors: Record<string, string> = {};
  for (const f of placed) {
    if (errors[f.field]) continue; // une seule erreur par champ : la première
    errors[f.field] = messages[f.field as keyof T]?.[f.rule] ?? t(RULE_KEYS[f.rule] ?? 'form.error.invalid');
  }
  if (placed.length > 0) form.setErrors(errors as FormikErrors<T>);
  if (placed.length > 0 && placed.length === all.length) return undefined;
  return describeApiError(err, t, fallback);
}
