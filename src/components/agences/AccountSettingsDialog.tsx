"use client";

import { useMutation } from "@tanstack/react-query";
import { Eye, EyeOff, X } from "lucide-react";
import { useId, useState } from "react";
import { initials } from "@/components/shell/Topbar";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useI18n } from "@/i18n/provider";
import { PASSWORD_MIN_LENGTH, isValidEmail } from "@/lib/account-form";
import { apiPath, apiPut } from "@/lib/api-client";
import { describeApiError } from "@/lib/error-message";
import { PlaceUser } from "@/lib/types";

/** Corps de `PUT /admin/users/:id` envoyé par cette fenêtre : seuls les champs modifiés (moindre privilège côté API). */
export type AccountSettingsBody = {
  name?: string;
  email?: string;
  password?: string;
  active?: boolean;
};

/**
 * Retour client 29/11 (vidéo « Mes agences ») : fenêtre « Paramètres du compte » d'un compte d'agence, ouverte par
 * l'engrenage de la carte « Comptes » de la fiche agence. Nom complet, nom d'utilisateur (lecture seule : l'identifiant
 * de connexion Keycloak ne se renomme pas proprement), e-mail, nouveau mot de passe provisoire (seulement si un compte
 * de connexion est relié) et interrupteur « Restreindre l'utilisateur » (compte suspendu). Le serveur n'accepte d'un
 * correspondant que ces champs, sur un compte AGENCE de sa compagnie (403/404 sinon). Propre compte : pas de
 * restriction (409 COMPTE_PERSONNEL côté serveur). Fenêtre transverse `Modal` (focus piégé, Échap).
 */
export function AccountSettingsDialog({
  user,
  onClose,
  onSaved,
}: {
  user: PlaceUser;
  onClose: () => void;
  onSaved: (updated: PlaceUser) => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const uid = useId();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email ?? "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [restricted, setRestricted] = useState(!user.active);
  const [touched, setTouched] = useState<{
    name?: boolean;
    email?: boolean;
    password?: boolean;
  }>({});
  const selfLocked = !!user.self && user.active;

  const nameError = !name.trim() ? t("agx.account.nameRequired") : undefined;
  // Un compte sans e-mail (nom d'utilisateur seul) peut le rester ; une saisie doit être une adresse valide.
  const emailError =
    (email.trim() || user.email) && !isValidEmail(email)
      ? t("agx.account.emailInvalid")
      : undefined;
  const passwordError =
    password && password.length < PASSWORD_MIN_LENGTH
      ? t("agx.account.passwordShort")
      : undefined;
  const valid = !nameError && !emailError && !passwordError;

  function body(): AccountSettingsBody {
    const b: AccountSettingsBody = {};
    if (name.trim() !== user.name) b.name = name.trim();
    if (email.trim() && email.trim() !== (user.email ?? ""))
      b.email = email.trim();
    if (password && user.loginLinked) b.password = password;
    if (restricted === user.active) b.active = !restricted;
    return b;
  }

  const mutation = useMutation({
    mutationFn: (b: AccountSettingsBody) =>
      apiPut<PlaceUser>(apiPath`/admin/users/${user.id}`, b),
    onSuccess: (updated) => {
      toast(t("agx.account.saved").replace("{name}", updated.name), "ok");
      onSaved(updated);
    },
    onError: (err: unknown) =>
      toast(describeApiError(err, t, t("agx.account.error")), "ko"),
  });

  function save() {
    setTouched({ name: true, email: true, password: true });
    if (!valid) return;
    const b = body();
    if (Object.keys(b).length === 0) {
      onClose();
      return;
    }
    mutation.mutate(b);
  }

  const err = (
    field: "name" | "email" | "password",
    message: string | undefined,
  ) =>
    touched[field] && message ? (
      <span id={`${uid}-${field}-err`} className="ag-field-err" role="alert">
        {message}
      </span>
    ) : null;

  return (
    <Modal
      open
      title={`${t("agx.account.title")} : ${user.name}`}
      onClose={onClose}
      dismissOnBackdrop={false}
      footer={
        <>
          <button type="button" className="btn-outline" onClick={onClose}>
            {t("common.cancel")}
          </button>
          {/* Revue 30/11 : bouton de soumission relié au formulaire (attribut `form`) : Entrée enregistre. */}
          <button
            type="submit"
            form={`${uid}-form`}
            className="btn-primary"
            disabled={mutation.isPending || !valid}
          >
            {t("agx.account.save")}
          </button>
        </>
      }
    >
      <form
        id={`${uid}-form`}
        className="ag-acct"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="ag-acct-head">
          <span className="ag-avatar" aria-hidden="true">
            {initials(user.name)}
          </span>
          <div className="ag-acct-ident">
            <h2 className="ag-acct-title">{t("agx.account.title")}</h2>
            <span className="ag-acct-sub">{user.name}</span>
          </div>
          <button
            type="button"
            className="ag-icon-btn"
            aria-label={t("agx.account.close")}
            title={t("agx.account.close")}
            onClick={onClose}
          >
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="ag-acct-body">
          <div className="ag-form-row">
            <div className="ag-field">
              <label htmlFor={`${uid}-name`}>{t("agx.account.name")}</label>
              <input
                id={`${uid}-name`}
                value={name}
                autoComplete="off"
                aria-invalid={touched.name && !!nameError}
                aria-describedby={
                  touched.name && nameError ? `${uid}-name-err` : undefined
                }
                onChange={(e) => setName(e.target.value)}
                onBlur={() => setTouched((s) => ({ ...s, name: true }))}
              />
              {err("name", nameError)}
            </div>
            {user.username ? (
              <div className="ag-field">
                <label htmlFor={`${uid}-username`}>
                  {t("agx.account.username")}
                </label>
                <input
                  id={`${uid}-username`}
                  className="mono"
                  value={user.username}
                  readOnly
                  aria-describedby={`${uid}-username-hint`}
                />
                <span id={`${uid}-username-hint`} className="ag-hint">
                  {t("agx.account.usernameHint")}
                </span>
              </div>
            ) : null}
          </div>

          <div className="ag-field">
            <label htmlFor={`${uid}-email`}>{t("agx.account.email")}</label>
            <input
              id={`${uid}-email`}
              type="email"
              value={email}
              autoComplete="off"
              aria-invalid={touched.email && !!emailError}
              aria-describedby={
                touched.email && emailError ? `${uid}-email-err` : undefined
              }
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => setTouched((s) => ({ ...s, email: true }))}
            />
            {err("email", emailError)}
          </div>

          <div className="ag-field">
            {user.loginLinked ? (
              <label htmlFor={`${uid}-password`}>
                {t("agx.account.password")}
              </label>
            ) : (
              <span className="ag-label">{t("agx.account.password")}</span>
            )}
            {user.loginLinked ? (
              <>
                <div className="ag-password">
                  <input
                    id={`${uid}-password`}
                    type={showPassword ? "text" : "password"}
                    value={password}
                    autoComplete="new-password"
                    placeholder={t("agx.account.passwordPlaceholder")}
                    aria-invalid={touched.password && !!passwordError}
                    aria-describedby={`${uid}-password-hint${touched.password && passwordError ? ` ${uid}-password-err` : ""}`}
                    onChange={(e) => setPassword(e.target.value)}
                    onBlur={() => setTouched((s) => ({ ...s, password: true }))}
                  />
                  <button
                    type="button"
                    className="ag-eye"
                    aria-pressed={showPassword}
                    aria-label={
                      showPassword
                        ? t("agx.account.hidePassword")
                        : t("agx.account.showPassword")
                    }
                    title={
                      showPassword
                        ? t("agx.account.hidePassword")
                        : t("agx.account.showPassword")
                    }
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? (
                      <EyeOff size={15} aria-hidden="true" />
                    ) : (
                      <Eye size={15} aria-hidden="true" />
                    )}
                  </button>
                </div>
                <span id={`${uid}-password-hint`} className="ag-hint">
                  {t("agx.account.passwordHint")}
                </span>
                {err("password", passwordError)}
              </>
            ) : (
              // Aucun compte de connexion relié (mode développement, compte créé hors Keycloak) : rien à modifier ici.
              <span className="ag-hint ag-hint-box">
                {t("agx.account.passwordUnavailable")}
              </span>
            )}
          </div>

          <label
            className="ag-restrict"
            title={selfLocked ? t("params.users.self.locked") : undefined}
          >
            <span className="ag-restrict-text">
              <span className="ag-restrict-title">
                {t("agx.account.restrict")}
              </span>
              <span className="ag-hint">
                {selfLocked
                  ? t("params.users.self.locked")
                  : t("agx.account.restrictHint")}
              </span>
            </span>
            <span className="ag-switch">
              <input
                type="checkbox"
                role="switch"
                checked={restricted}
                disabled={selfLocked}
                onChange={(e) => setRestricted(e.target.checked)}
              />
              <span className="ag-switch-track" aria-hidden="true" />
            </span>
          </label>
        </div>
      </form>
    </Modal>
  );
}
