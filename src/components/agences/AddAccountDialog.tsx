"use client";

import { useMutation } from "@tanstack/react-query";
import { Eye, EyeOff, UserPlus, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useI18n } from "@/i18n/provider";
import { TranslationKey } from "@/i18n/translations";
import {
  PASSWORD_MIN_LENGTH,
  isValidEmail,
  isValidLogin,
  suggestLogin,
} from "@/lib/account-form";
import { apiPost } from "@/lib/api-client";
import { AGENCY_ROLE } from "@/lib/auth/roles";
import { describeApiError } from "@/lib/error-message";
import { PlaceUser } from "@/lib/types";

type Field = "name" | "login" | "email" | "password";

/** Erreurs du formulaire (vide = valide). Le nom d'utilisateur est obligatoire (retour client 30/11). */
export function addAccountErrors(form: Record<Field, string>): Partial<Record<Field, TranslationKey>> {
  const errors: Partial<Record<Field, TranslationKey>> = {};
  if (!form.name.trim()) errors.name = "agx.add.err.name";
  if (!form.login.trim()) errors.login = "agx.add.err.login";
  else if (!isValidLogin(form.login)) errors.login = "params.users.field.login.invalid";
  if (!isValidEmail(form.email)) errors.email = "agx.add.err.email";
  if (form.password.length < PASSWORD_MIN_LENGTH) errors.password = "agx.add.err.password";
  return errors;
}

/**
 * Retour client 29/11 (vidéo « Mes agences ») : « Ajouter un compte » depuis la fiche d'une agence (`POST
 * /admin/users`, rôle AGENCE et agence de la fiche imposés). Retour client 30/11 : pas de texte d'aide ni d'erreur
 * avant toute saisie ; « Créer le compte » toujours cliquable, les erreurs s'affichent au clic (puis se mettent à
 * jour pendant la correction) ; nom d'utilisateur obligatoire ; champs obligatoires marqués d'un astérisque rouge.
 */
export function AddAccountDialog({
  open,
  company,
  agencyCode,
  onClose,
  onCreated,
}: {
  open: boolean;
  /** Code compagnie de l'agence (imposé par le serveur pour un correspondant, requis pour l'administration). */
  company: string;
  agencyCode: string;
  /** Nom de l'agence (plus affiché depuis le 30/11, conservé pour les appelants). */
  agencyName?: string;
  onClose: () => void;
  onCreated: (created: PlaceUser) => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const uid = useId();
  const empty: Record<Field, string> = { name: "", email: "", login: "", password: "" };
  const [form, setForm] = useState(empty);
  const [submitted, setSubmitted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const refs = { name: useRef<HTMLInputElement>(null), login: useRef<HTMLInputElement>(null), email: useRef<HTMLInputElement>(null), password: useRef<HTMLInputElement>(null) };
  const errors = submitted ? addAccountErrors(form) : {};

  const mutation = useMutation({
    mutationFn: () =>
      apiPost<PlaceUser>("/admin/users", {
        name: form.name.trim(),
        email: form.email.trim(),
        login: form.login.trim(),
        password: form.password,
        role: AGENCY_ROLE,
        companyId: company,
        agencyCode,
      }),
    onSuccess: (created) => {
      toast(t("agx.add.created").replace("{name}", created.name), "ok");
      setForm(empty);
      setSubmitted(false);
      onCreated(created);
    },
    onError: (err: unknown) =>
      toast(describeApiError(err, t, t("agx.add.error")), "ko"),
  });

  const close = () => {
    setForm(empty);
    setSubmitted(false);
    onClose();
  };
  const set =
    (k: Field) => (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));

  function submit() {
    setSubmitted(true);
    const found = addAccountErrors(form);
    const first = (["name", "login", "email", "password"] as Field[]).find((f) => found[f]);
    if (first) {
      refs[first].current?.focus();
      return;
    }
    mutation.mutate();
  }

  /** Libellé avec astérisque rouge (champ obligatoire). */
  const label = (k: Field, key: TranslationKey) => (
    <label htmlFor={`${uid}-${k}`}>
      {t(key)} <span className="cd-req" aria-hidden="true">*</span>
    </label>
  );
  const errorOf = (k: Field) =>
    errors[k] ? (
      <span id={`${uid}-${k}-err`} className="ag-field-err">
        {t(errors[k]!).replace("{n}", String(PASSWORD_MIN_LENGTH))}
        {k === "login" && errors.login === "params.users.field.login.invalid" && suggestLogin(form.login) ? (
          <>
            {" "}
            <button type="button" className="btn-link" onClick={() => setForm((f) => ({ ...f, login: suggestLogin(f.login) }))}>
              {t("params.users.field.login.suggest").replace("{login}", suggestLogin(form.login))}
            </button>
          </>
        ) : null}
      </span>
    ) : null;
  const a11y = (k: Field) => ({
    "aria-invalid": errors[k] ? true : undefined,
    "aria-describedby": errors[k] ? `${uid}-${k}-err` : undefined,
    "aria-required": true,
  });

  return (
    <Modal
      open={open}
      title={t("agx.add.title")}
      onClose={close}
      dismissOnBackdrop={false}
      footer={
        <>
          <button type="button" className="btn-outline" onClick={close}>
            {t("common.cancel")}
          </button>
          <button type="submit" form={`${uid}-form`} className="btn-primary" disabled={mutation.isPending}>
            {t("agx.add.submit")}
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
          submit();
        }}
      >
        <div className="ag-acct-head">
          <span className="ag-avatar" aria-hidden="true">
            <UserPlus size={18} />
          </span>
          <div className="ag-acct-ident">
            <h2 className="ag-acct-title">{t("agx.add.title")}</h2>
          </div>
          <button
            type="button"
            className="ag-icon-btn"
            aria-label={t("agx.account.close")}
            title={t("agx.account.close")}
            onClick={close}
          >
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        <div className="ag-acct-body">
          <div className="ag-form-row">
            <div className="ag-field">
              {label("name", "agx.account.name")}
              <input id={`${uid}-name`} ref={refs.name} value={form.name} autoComplete="off" onChange={set("name")} {...a11y("name")} />
              {errorOf("name")}
            </div>
            <div className="ag-field">
              {label("login", "params.users.field.login")}
              <input id={`${uid}-login`} ref={refs.login} className="mono" value={form.login} autoComplete="off" onChange={set("login")} {...a11y("login")} />
              {errorOf("login")}
            </div>
          </div>
          <div className="ag-field">
            {label("email", "params.users.field.email")}
            <input id={`${uid}-email`} ref={refs.email} type="email" value={form.email} autoComplete="off" onChange={set("email")} {...a11y("email")} />
            {errorOf("email")}
          </div>
          <div className="ag-field">
            {label("password", "params.users.field.password")}
            <div className="ag-password">
              <input
                id={`${uid}-password`}
                ref={refs.password}
                type={showPassword ? "text" : "password"}
                value={form.password}
                autoComplete="new-password"
                onChange={set("password")}
                {...a11y("password")}
              />
              <button
                type="button"
                className="ag-eye"
                aria-pressed={showPassword}
                aria-label={showPassword ? t("agx.account.hidePassword") : t("agx.account.showPassword")}
                title={showPassword ? t("agx.account.hidePassword") : t("agx.account.showPassword")}
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
              </button>
            </div>
            {errorOf("password")}
          </div>
        </div>
      </form>
    </Modal>
  );
}
