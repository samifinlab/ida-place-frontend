import { describe, expect, it, vi } from 'vitest';
import { DICTIONARIES, TranslationKey } from '@/i18n/translations';
import { ApiError } from './api-error';
import { apiFieldErrors, applyServerErrors } from './form-errors';

const t = (key: TranslationKey) => DICTIONARIES.fr[key] ?? key;

function form<T extends object>(values: T) {
  return { values, setErrors: vi.fn() };
}

function fieldError(fields: unknown, code = 'BAD_REQUEST', status = 400) {
  return new ApiError(status, { code, message: 'Refus', details: { fields } });
}

describe('apiFieldErrors', () => {
  it('lit `details.fields` d’une erreur de l’API et ignore les entrées mal formées', () => {
    const err = fieldError([{ field: 'code', rule: 'unique', message: 'pris' }, { field: 42 }, null, { rule: 'isEmail' }]);
    expect(apiFieldErrors(err)).toEqual([{ field: 'code', rule: 'unique', message: 'pris' }]);
  });

  it('renvoie une liste vide sans détails par champ, ou pour une erreur qui ne vient pas de l’API', () => {
    expect(apiFieldErrors(new ApiError(409, { code: 'X', message: 'm' }))).toEqual([]);
    expect(apiFieldErrors(new Error('réseau'))).toEqual([]);
  });
});

describe('applyServerErrors : chaque erreur sous son champ, l’alerte seulement pour le reste', () => {
  it('toutes les erreurs ont un champ : messages sous les champs, aucune alerte (pas de doublon)', () => {
    const f = form({ code: '', name: '', email: '' });
    const err = fieldError([
      { field: 'code', rule: 'unique', message: 'code already used' },
      { field: 'email', rule: 'isEmail', message: 'email must be an email' },
    ]);

    const alert = applyServerErrors(err, f, t, 'Échec', { code: { unique: 'Ce code est pris.' } });

    expect(alert).toBeUndefined();
    // Message propre au champ s'il est fourni, sinon message commun de la règle (traduit, jamais le texte brut de l'API).
    expect(f.setErrors).toHaveBeenCalledWith({ code: 'Ce code est pris.', email: 'Adresse email invalide.' });
  });

  it('une erreur sur un champ absent du formulaire : celles qui ont un champ y vont, l’alerte reprend le message', () => {
    const f = form({ code: '' });
    const err = fieldError([
      { field: 'code', rule: 'matches', message: 'bad format' },
      { field: 'kind', rule: 'isEnum', message: 'bad kind' },
    ]);

    const alert = applyServerErrors(err, f, t, 'Échec');

    expect(f.setErrors).toHaveBeenCalledWith({ code: 'Format invalide.' });
    expect(alert).toBeTruthy();
  });

  it('erreur sans champ (ex. 409 métier) : rien sous les champs, message traduit du code d’erreur dans l’alerte', () => {
    const f = form({ code: '' });
    const alert = applyServerErrors(new ApiError(409, { code: 'COMPAGNIE_UTILISEE', message: 'used' }), f, t, 'Échec');
    expect(f.setErrors).not.toHaveBeenCalled();
    expect(alert).toBe(DICTIONARIES.fr['error.code.COMPAGNIE_UTILISEE']);
  });

  it('erreur hors API (réseau) : message de repli', () => {
    const f = form({ code: '' });
    expect(applyServerErrors(new Error('offline'), f, t, 'Échec de l’enregistrement.')).toBe('Échec de l’enregistrement.');
  });

  it('règle inconnue : « Valeur invalide. » ; plusieurs erreurs sur un champ : la première seulement', () => {
    const f = form({ code: '' });
    applyServerErrors(
      fieldError([
        { field: 'code', rule: 'somethingNew', message: 'x' },
        { field: 'code', rule: 'unique', message: 'y' },
      ]),
      f,
      t,
      'Échec',
    );
    expect(f.setErrors).toHaveBeenCalledWith({ code: 'Valeur invalide.' });
  });
});
