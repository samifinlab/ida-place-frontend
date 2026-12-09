/**
 * Règles de saisie d'un compte, partagées par « Paramétrage » (création d'un utilisateur) et par la fiche agence
 * de « Mes agences » (« Ajouter un compte », « Paramètres du compte », retour client 29/11). Contrôles simples
 * d'affichage : le backend valide aussi (`CreatePlaceUserDto` / `UpdatePlaceUserDto`).
 */

/** E-mail du compte (obligatoire à la création : exigé par le profil utilisateur Keycloak, incident 24/11). */
export const USER_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Mot de passe provisoire : au moins 8 caractères (`MinLength(8)` côté API). */
export const PASSWORD_MIN_LENGTH = 8;

export function isValidEmail(value: string): boolean {
  return USER_EMAIL.test(value.trim());
}

/**
 * Nom d'utilisateur de connexion : même règle que `LOGIN_PATTERN` du backend (`CreatePlaceUserDto`) —
 * un e-mail, ou 3 à 64 caractères sans espace ni accent (lettres, chiffres, point, tiret, souligné). Retour client
 * 30/11 : « terga dounia » (avec une espace) était refusé par le serveur sans explication à l'écran.
 */
export const USER_LOGIN =
  /^(?:[^\s@]+@[^\s@]+\.[^\s@]+|[A-Za-z0-9][A-Za-z0-9._-]{2,63})$/;

/** Forme seulement : vide = valide ici ; l'obligation (retour client 30/11) est contrôlée par chaque formulaire. */
export function isValidLogin(value: string): boolean {
  const v = value.trim();
  return v === "" || USER_LOGIN.test(v);
}

/** Proposition conforme tirée de la saisie (« Terga Dounia » → « terga.dounia ») ; vide si rien d'utilisable. */
export function suggestLogin(value: string): string {
  const s = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ".")
    .replace(/[^a-z0-9._-]/g, "")
    .replace(/^[._-]+/, "")
    .slice(0, 64);
  return USER_LOGIN.test(s) ? s : "";
}
