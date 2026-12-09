import { apiPostPublic } from './api-client';

/**
 * Formulaire de contact de la page d'accueil publique (retour client 24/11) : « Envoyer » transmet le message
 * à l'API (`POST /contact`), qui le fait suivre elle-même au support (support.ida@algeriafinlab.dz).
 * Route publique : aucune session, aucun jeton, jamais de reconnexion sur erreur.
 */
export interface ContactFields {
  name: string;
  company: string;
  email: string;
  message: string;
  /** Piège à robots : champ invisible, laissé vide par un visiteur humain — sa valeur est transmise telle quelle. */
  website: string;
}

/** Corps attendu par l'API : `{ name, company?, email, message, website }`. */
export interface ContactRequest {
  name: string;
  company?: string;
  email: string;
  message: string;
  website: string;
}

/**
 * Issue de l'envoi : `sent` (202), `invalid` (400, champs refusés), `tooMany` (429, trop de messages),
 * `failed` (503 `CONTACT_INDISPONIBLE`, autre statut ou panne réseau).
 */
export type ContactOutcome = 'sent' | 'invalid' | 'tooMany' | 'failed';

export function contactRequest(fields: ContactFields): ContactRequest {
  const company = fields.company.trim();
  return {
    name: fields.name.trim(),
    ...(company ? { company } : {}),
    email: fields.email.trim(),
    message: fields.message.trim(),
    website: fields.website,
  };
}

export async function sendContact(fields: ContactFields): Promise<ContactOutcome> {
  let res: Response;
  try {
    res = await apiPostPublic('/contact', contactRequest(fields));
  } catch {
    return 'failed';
  }
  if (res.ok) return 'sent';
  if (res.status === 400) return 'invalid';
  if (res.status === 429) return 'tooMany';
  return 'failed';
}
