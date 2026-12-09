'use client';

import { useQuery } from '@tanstack/react-query';
import { Copy, Eye, EyeOff, X } from 'lucide-react';
import { Combobox } from '@/components/ui/Combobox';
import { RefObject, useId, useRef, useState } from 'react';
import { initials } from '@/components/shell/Topbar';
import { CoChip } from '@/components/ui/CoChip';
import { Modal } from '@/components/ui/Modal';
import { Tag } from '@/components/ui/Tag';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { PASSWORD_MIN_LENGTH, isValidEmail } from '@/lib/account-form';
import { apiGet } from '@/lib/api-client';
import { AGENCY_ROLE, isCompanyRole } from '@/lib/auth/roles';
import { useAuth } from '@/lib/auth-context';
import { agencyOptionLabel, useCompanyAgencies } from '@/lib/company-agencies';
import { companyDisplayLabel } from '@/lib/company-label';
import { CompanyListItem, Paginated, PlaceUser, WilayaRef } from '@/lib/types';
import { COMMISSION_ROLE, roleDescription, roleLabel, UAR_REPRESENTATION } from './privileges';

/** Choix « aucune agence » (compte Compagnie) dans la recherche d'agence. */
const NO_AGENCY_OPTION = '__aucune__';

/**
 * Corps du `PUT /admin/users/:id` depuis la fenêtre de détail : seuls les champs modifiés (retour client 01/12).
 * Q3, avis expert 30/11 : plus aucune dérogation de privilège (grant/revoke).
 */
export type UserUpdateBody = {
  name?: string;
  email?: string;
  password?: string;
  role?: string;
  companyId?: string;
  agencyCode?: string;
  active?: boolean;
  representedCompany?: string;
  /** Avis expert 01/12 : motif de la mutation vers une autre agence (500 caractères au plus), exigé du compte « Compagnie ». */
  motif?: string;
};

/** Retour client 01/12 : coordonnées de l'agence de rattachement d'un compte « Agence » (`PUT /referential/agencies/:id`). */
export type AgencyUpdateBody = { wilayaCode?: string; phone?: string; address?: string };

/** Ce que la fenêtre enregistre : le compte, puis, si elles ont changé, les coordonnées de son agence. */
export type UserDetailChange = { body: UserUpdateBody; agency?: { id: string; code: string; body: AgencyUpdateBody } };

type Field = 'name' | 'email' | 'password' | 'role' | 'company' | 'agency' | 'motif';
const FIELD_ORDER: Field[] = ['name', 'email', 'password', 'role', 'company', 'agency', 'motif'];

/** Longueur maximale du motif de mutation (`PUT /admin/users/:id`, `motif`). */
const MOTIF_MAX_LENGTH = 500;

/**
 * Organisation de rattachement : la compagnie (nom du référentiel) pour un rôle compagnie, l'institution du rôle pour un rôle de place — même règle que le pied de la barre latérale (`shell.org.<ROLE>`).
 * Retour client 24/11 : compte rattaché à une agence → « SAA — <nom de l'agence> » (code de l'agence à défaut).
 */
export function OrgCell({ user }: { user: PlaceUser }) {
  const { t } = useI18n();
  const agencies = useCompanyAgencies(user.agencyCode ? user.companyId : undefined);
  // Retour client 30/11 : colonne « Agence » — le nom de l'agence seul (la compagnie a sa propre colonne, réservée à
  // la place) ; un compte de compagnie sans agence est un compte du siège.
  if (user.companyId && user.agencyCode) {
    const agency = agencies.data?.find((a) => a.code === user.agencyCode);
    return <>{agency?.name ?? user.agencyCode}</>;
  }
  if (user.companyId) return <>{t('params.users.org.head')}</>;
  const key = `shell.org.${user.role}` as TranslationKey;
  const label = t(key);
  return label === key ? null : <>{label}</>;
}

/**
 * Fenêtre « Détail utilisateur » (maquette 24/11 ; Q3, avis expert 30/11 : rôles prédéfinis). Retour client 01/12 :
 * formulaire de modification, même présentation que « Ajouter un compte » (astérisque rouge des champs obligatoires,
 * erreurs affichées au premier clic sur « Enregistrer », focus sur la première) :
 *  - Nom, E-mail, nouveau mot de passe provisoire (facultatif, compte de connexion relié), Rôle, « Actif » ;
 *  - compte « Agence » : Wilaya, Téléphone et Adresse de SON agence (fiche de l'agence, jamais copiées sur le compte),
 *    enregistrées par `PUT /referential/agencies/:id` ;
 *  - place (`mode="place"`) : rôle parmi les profils proposés (sauf sur son propre compte), compagnie si le nouveau
 *    rôle en exige une, agence de rattachement, compagnie d'origine d'un compte « Commission » ;
 *  - correspondant (`mode="manager"`) : le serveur n'accepte que nom, e-mail, mot de passe et « Actif » (403
 *    CHAMP_RESERVE_ADMIN sinon) : rôle en lecture. Avis expert 01/12 : le compte « Compagnie » (siège, sans agence)
 *    MUTE un compte « Agence » vers une autre agence ou succursale de sa compagnie (jamais la DG), motif obligatoire ;
 *    sur son propre compte, agence et « Actif » restent verrouillés.
 * Seuls les champs modifiés sont envoyés. La confirmation d'une suspension reste au parent (`onSave` la signale).
 */
export function UserDetailModal({
  user,
  mode = 'place',
  roles = [],
  saving,
  onClose,
  onSave,
}: {
  user: PlaceUser;
  /** `place` : administration de la place ; `manager` : correspondant (gestionnaire de comptes de sa compagnie). */
  mode?: 'place' | 'manager';
  /** Profils que l'éditeur peut attribuer (`GET /admin/users/profiles`). */
  roles?: string[];
  saving: boolean;
  onClose: () => void;
  onSave: (change: UserDetailChange, suspend: boolean) => void;
}) {
  const { t } = useI18n();
  const { me } = useAuth();
  const { toast } = useToast();
  const uid = useId();
  const place = mode === 'place';
  /**
   * Avis expert 01/12 : mutation par le compte « Compagnie » (siège : rôle de compagnie sans agence) d'un compte
   * « Agence » de sa compagnie vers une autre de ses agences. Un gestionnaire rattaché à une agence n'en fait pas.
   */
  const headTransfer = !place && !!me && isCompanyRole(me.role) && !me.agency && user.role === AGENCY_ROLE;

  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState(user.role);
  const [company, setCompany] = useState(user.companyId ?? '');
  const [active, setActive] = useState(user.active);
  const [agency, setAgency] = useState(user.agencyCode ?? '');
  // Profils prédéfinis, client 30/11 (« Commission UAR ») : sans compagnie d'origine, le membre siège pour l'UAR.
  const representedInitial = user.representedCompany ?? UAR_REPRESENTATION;
  const [represented, setRepresented] = useState(representedInitial);
  const [agencyEdits, setAgencyEdits] = useState<{ code: string } & AgencyUpdateBody>({ code: '' });
  const [motif, setMotif] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const refs: Record<Field, RefObject<HTMLElement | null>> = {
    name: useRef<HTMLInputElement>(null),
    email: useRef<HTMLInputElement>(null),
    password: useRef<HTMLInputElement>(null),
    role: useRef<HTMLSelectElement>(null),
    company: useRef<HTMLSelectElement>(null),
    agency: useRef<HTMLDivElement>(null),
    motif: useRef<HTMLTextAreaElement>(null),
  };

  const selfLocked = !!user.self && user.active;
  const roleEditable = place && !user.self;
  const companyAccount = isCompanyRole(role);
  const commissionAccount = role === COMMISSION_ROLE;
  // Un rôle de compagnie exige une compagnie : celle du compte, ou à choisir s'il venait de la place.
  const companyRequired = place && companyAccount && !user.companyId;
  const effectiveCompany = companyAccount ? (user.companyId ?? company) : '';
  const agencyRequired = role === AGENCY_ROLE;
  const agencyEditable = (place && companyAccount) || headTransfer;
  // Avis expert 01/12 : son propre compte ne change pas d'agence (409 COMPTE_PERSONNEL) : liste grisée.
  const agencyLocked = headTransfer && !!user.self;
  /** Mutation d'un compte « Agence » d'une agence vers une autre : motif (exigé du compte « Compagnie »). */
  const agencyTransfer = agencyRequired && !!user.agencyCode && !!agency && agency !== user.agencyCode;
  const motifRequired = headTransfer && agencyTransfer;

  const agencies = useCompanyAgencies(effectiveCompany || undefined, true);
  const companies = useQuery({
    queryKey: ['referential', 'companies', 'user-picker'],
    queryFn: () => apiGet<Paginated<CompanyListItem>>('/referential/companies', { page: 1, pageSize: 100 }),
    enabled: place && (commissionAccount || companyRequired),
  });
  const wilayas = useQuery({
    queryKey: ['referential', 'wilayas'],
    queryFn: () => apiGet<WilayaRef[]>('/referential/wilayas'),
    enabled: agencyRequired,
    staleTime: 60 * 60 * 1000,
  });

  // Coordonnées de l'agence retenue (celle du compte, ou celle choisie dans la fenêtre).
  const agencyCode = agencyRequired ? agency : '';
  const agencyRecord = agencyCode ? agencies.data?.find((a) => a.code === agencyCode) : undefined;
  const edits = agencyEdits.code === agencyCode ? agencyEdits : { code: agencyCode };
  const wilayaValue = edits.wilayaCode ?? agencyRecord?.wilayaCode ?? '';
  const phoneValue = edits.phone ?? agencyRecord?.phone ?? '';
  const addressValue = edits.address ?? agencyRecord?.address ?? '';
  const setAgencyField = (field: keyof AgencyUpdateBody, value: string) =>
    setAgencyEdits((e) => ({ ...(e.code === agencyCode ? e : { code: agencyCode }), [field]: value }));

  function errorsOf(): Partial<Record<Field, string>> {
    const errors: Partial<Record<Field, string>> = {};
    if (!name.trim()) errors.name = t('agx.add.err.name');
    // Un compte sans e-mail (nom d'utilisateur seul) peut le rester ; une saisie doit être une adresse valide.
    if ((email.trim() || user.email) && !isValidEmail(email)) errors.email = t('agx.add.err.email');
    if (password && password.length < PASSWORD_MIN_LENGTH) errors.password = t('agx.add.err.password').replace('{n}', String(PASSWORD_MIN_LENGTH));
    if (place && !role) errors.role = t('params.users.detail.err.role');
    if (companyRequired && !company) errors.company = t('params.users.detail.err.company');
    if (agencyEditable && agencyRequired && !agency) errors.agency = t('params.users.detail.err.agency');
    if (motifRequired && !motif.trim()) errors.motif = t('params.users.detail.err.motif');
    return errors;
  }
  const errors = submitted ? errorsOf() : {};

  function change(): UserDetailChange {
    const body: UserUpdateBody = {};
    if (name.trim() !== user.name) body.name = name.trim();
    if (email.trim() && email.trim() !== (user.email ?? '')) body.email = email.trim();
    if (password && user.loginLinked) body.password = password;
    if (active !== user.active) body.active = active;
    if (place) {
      if (roleEditable && role !== user.role) body.role = role;
      if (companyRequired && company) body.companyId = company;
      if (agencyEditable && agency !== (user.agencyCode ?? '')) body.agencyCode = agency;
      if (commissionAccount && represented && represented !== representedInitial) body.representedCompany = represented;
    } else if (headTransfer && !agencyLocked && agency && agency !== (user.agencyCode ?? '')) {
      // Avis expert 01/12 : mutation par le compte « Compagnie » (agence et motif).
      body.agencyCode = agency;
    }
    // Motif de la mutation : exigé du compte « Compagnie », envoyé aussi par la place quand il est saisi.
    if (body.agencyCode && agencyTransfer && motif.trim()) body.motif = motif.trim().slice(0, MOTIF_MAX_LENGTH);
    const agencyBody: AgencyUpdateBody = {};
    if (agencyRecord) {
      if (wilayaValue && wilayaValue !== (agencyRecord.wilayaCode ?? '')) agencyBody.wilayaCode = wilayaValue;
      if (phoneValue.trim() !== (agencyRecord.phone ?? '')) agencyBody.phone = phoneValue.trim();
      if (addressValue.trim() !== (agencyRecord.address ?? '')) agencyBody.address = addressValue.trim();
    }
    return { body, ...(agencyRecord && Object.keys(agencyBody).length ? { agency: { id: agencyRecord.id, code: agencyRecord.code, body: agencyBody } } : {}) };
  }

  function save() {
    setSubmitted(true);
    const found = errorsOf();
    const first = FIELD_ORDER.find((f) => found[f]);
    if (first) {
      const target = refs[first].current;
      (target?.querySelector?.('input') ?? target)?.focus();
      return;
    }
    const c = change();
    if (Object.keys(c.body).length === 0 && !c.agency) {
      toast(t('params.users.detail.noChange'), 'ok');
      onClose();
      return;
    }
    onSave(c, user.active && !active);
  }

  async function copyLogin(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast(t('params.users.detail.copied'), 'ok');
    } catch {
      toast(t('params.users.detail.copyError'), 'ko');
    }
  }

  const login = user.email ?? user.username ?? '';
  const description = roleDescription(t, role);
  const representationLabel = (code: string | undefined) =>
    !code || code === UAR_REPRESENTATION ? t('params.users.field.represented.uar') : companyDisplayLabel(code, companies.data?.items.find((c) => c.code === code)?.name);
  const roleOptions = roles.includes(user.role) ? roles : [user.role, ...roles];

  /** Libellé, avec astérisque rouge pour un champ obligatoire (même procédé que « Ajouter un compte »). */
  const label = (field: string, text: string, required = false) => (
    <label htmlFor={`${uid}-${field}`}>
      {text}
      {required ? (
        <>
          {' '}
          <span className="cd-req" aria-hidden="true">
            *
          </span>
        </>
      ) : null}
    </label>
  );
  const errorOf = (field: Field) =>
    errors[field] ? (
      <span id={`${uid}-${field}-err`} className="ag-field-err">
        {errors[field]}
      </span>
    ) : null;
  const a11y = (field: Field, required = false) => ({
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': errors[field] ? `${uid}-${field}-err` : undefined,
    ...(required ? { 'aria-required': true } : {}),
  });

  return (
    <Modal
      open
      title={`${t('params.users.detail.title')} : ${user.name}`}
      onClose={onClose}
      dismissOnBackdrop={false}
      footer={
        <div className="pa-ud-foot-actions">
          <button type="button" className="btn-outline" onClick={onClose}>
            {t('params.users.confirm.cancel')}
          </button>
          <button type="submit" form={`${uid}-form`} className="btn-primary" disabled={saving || (motifRequired && !motif.trim())}>
            {t('params.users.detail.save')}
          </button>
        </div>
      }
    >
      <form
        id={`${uid}-form`}
        className="pa-ud"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="pa-ud-head">
          <span className="pa-ud-avatar" aria-hidden="true">
            {initials(user.name)}
          </span>
          <div className="pa-ud-ident">
            <h2 className="pa-ud-name">{user.name}</h2>
            <div className="pa-ud-sub">
              <Tag tone="ok">{roleLabel(t, user.role)}</Tag>
              {user.companyId ? <CoChip code={user.companyId} /> : null}
            </div>
          </div>
          <label className="pa-ud-switch" title={selfLocked ? t('params.users.self.locked') : undefined}>
            <input
              type="checkbox"
              role="switch"
              aria-checked={active}
              aria-label={t('params.users.detail.activeSwitch')}
              checked={active}
              disabled={selfLocked}
              title={selfLocked ? t('params.users.self.locked') : undefined}
              onChange={(e) => setActive(e.target.checked)}
            />
            <span className="pa-ud-switch-track" aria-hidden="true" />
            <span className={active ? 'pa-ud-switch-text' : 'pa-ud-switch-text off'} aria-hidden="true">
              {active ? t('params.users.status.active') : t('params.users.status.suspended')}
            </span>
          </label>
          <button type="button" className="pa-ud-close" aria-label={t('params.users.detail.close')} title={t('params.users.detail.close')} onClick={onClose}>
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="pa-ud-body">
          <div className="pa-ud-field pa-ud-login-row">
            <span className="pa-ud-label">{t('params.users.detail.login')}</span>
            <div className="pa-ud-login">
              <span className="mono">{login || t('common.notSet')}</span>
              {login ? (
                <button type="button" className="pa-ud-copy" aria-label={t('params.users.detail.copy')} title={t('params.users.detail.copy')} onClick={() => void copyLogin(login)}>
                  <Copy size={14} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>

          <div className="pa-ud-form">
            <div className="ag-form-row">
              <div className="ag-field">
                {label('name', t('params.users.field.name'), true)}
                <input id={`${uid}-name`} ref={refs.name as RefObject<HTMLInputElement>} value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} {...a11y('name', true)} />
                {errorOf('name')}
              </div>
              <div className="ag-field">
                {label('email', t('params.users.field.email'), true)}
                <input id={`${uid}-email`} ref={refs.email as RefObject<HTMLInputElement>} type="email" value={email} autoComplete="off" onChange={(e) => setEmail(e.target.value)} {...a11y('email', true)} />
                {errorOf('email')}
              </div>
            </div>

            <div className="ag-field">
              {user.loginLinked ? label('password', t('params.users.field.password')) : <span className="ag-label">{t('params.users.field.password')}</span>}
              {user.loginLinked ? (
                <>
                  <div className="ag-password">
                    <input
                      id={`${uid}-password`}
                      ref={refs.password as RefObject<HTMLInputElement>}
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      autoComplete="new-password"
                      placeholder={t('agx.account.passwordPlaceholder')}
                      onChange={(e) => setPassword(e.target.value)}
                      {...a11y('password')}
                    />
                    <button
                      type="button"
                      className="ag-eye"
                      aria-pressed={showPassword}
                      aria-label={showPassword ? t('agx.account.hidePassword') : t('agx.account.showPassword')}
                      title={showPassword ? t('agx.account.hidePassword') : t('agx.account.showPassword')}
                      onClick={() => setShowPassword((v) => !v)}
                    >
                      {showPassword ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                    </button>
                  </div>
                  <span className="ag-hint">{t('agx.account.passwordHint')}</span>
                  {errorOf('password')}
                </>
              ) : (
                // Aucun compte de connexion relié (mode développement, compte créé hors Keycloak) : rien à modifier ici.
                <span className="ag-hint ag-hint-box">{t('agx.account.passwordUnavailable')}</span>
              )}
            </div>

            <div className="ag-form-row">
              <div className="ag-field">
                {label('role', t('params.users.field.role'), place)}
                <select
                  id={`${uid}-role`}
                  ref={refs.role as RefObject<HTMLSelectElement>}
                  className="pa-ud-select"
                  value={role}
                  disabled={!roleEditable}
                  title={!roleEditable ? t(place ? 'params.users.detail.role.selfLocked' : 'params.users.detail.role.managerLocked') : undefined}
                  onChange={(e) => {
                    setRole(e.target.value);
                    // Agence et compagnie dépendent du rôle : un passage à un rôle de la place les fait tomber.
                    if (!isCompanyRole(e.target.value)) setAgency('');
                    else setAgency(user.agencyCode ?? '');
                  }}
                  {...a11y('role', place)}
                >
                  {roleOptions.map((r) => (
                    <option key={r} value={r}>
                      {roleLabel(t, r)}
                    </option>
                  ))}
                </select>
                {errorOf('role')}
              </div>
              {companyRequired ? (
                <div className="ag-field">
                  {label('company', t('params.users.detail.company'), true)}
                  <select
                    id={`${uid}-company`}
                    ref={refs.company as RefObject<HTMLSelectElement>}
                    className="pa-ud-select"
                    value={company}
                    disabled={companies.isLoading}
                    onChange={(e) => {
                      setCompany(e.target.value);
                      setAgency('');
                    }}
                    {...a11y('company', true)}
                  >
                    <option value="">{t('common.choose')}</option>
                    {(companies.data?.items ?? []).map((c) => (
                      <option key={c.code} value={c.code}>
                        {companyDisplayLabel(c.code, c.name)}
                      </option>
                    ))}
                  </select>
                  {errorOf('company')}
                </div>
              ) : null}
            </div>
            {!roleEditable ? <span className="ag-hint">{t(place ? 'params.users.detail.role.selfLocked' : 'params.users.detail.role.managerLocked')}</span> : null}

            {agencyEditable && effectiveCompany ? (
              <div className="ag-field" ref={refs.agency as RefObject<HTMLDivElement>}>
                {label('agency', t('params.users.field.agency'), agencyRequired)}
                {/* Retour client 26/11 : agence cherchable (nom, code, wilaya) — une compagnie peut en compter des centaines. */}
                <Combobox
                  id={`${uid}-agency`}
                  value={agency || (agencyRequired ? '' : NO_AGENCY_OPTION)}
                  disabled={agencies.isLoading || agencyLocked}
                  loading={agencies.isLoading}
                  loadingLabel={t('common.loading')}
                  placeholder={t('params.users.field.agency.search')}
                  emptyLabel={t('params.users.field.agency.searchEmpty')}
                  required={agencyRequired}
                  invalid={!!errors.agency}
                  describedBy={errors.agency ? `${uid}-agency-err` : undefined}
                  onChange={(v) => setAgency(v === NO_AGENCY_OPTION ? '' : v)}
                  options={[
                    // Retour client 24/11 : un compte AGENCE reste toujours rattaché à une agence.
                    ...(agencyRequired ? [] : [{ id: NO_AGENCY_OPTION, label: t('params.users.field.agency.none') }]),
                    ...(agency && !(agencies.data ?? []).some((a) => a.code === agency) ? [{ id: agency, label: agency }] : []),
                    ...(agencies.data ?? [])
                      // Avis expert 01/12 : mutation par le compte « Compagnie » vers une agence ou une succursale, jamais la DG
                      // (l'agence actuelle reste proposée).
                      .filter((a) => !headTransfer || a.type !== 'DG' || a.code === user.agencyCode)
                      .map((a) => ({ id: a.code, label: agencyOptionLabel(a), searchText: [a.code, a.name, a.wilayaCode ?? ''].join(' ') })),
                  ]}
                />
                {errorOf('agency')}
                {headTransfer ? (
                  <span className="ag-hint">{agencyLocked ? t('params.users.detail.agency.selfLocked') : t('params.users.detail.agency.transferHint')}</span>
                ) : null}
              </div>
            ) : companyAccount ? (
              <div className="pa-ud-field">
                <span className="pa-ud-label">{t('params.users.col.org')}</span>
                <span className="pa-ud-value">
                  <OrgCell user={user} />
                </span>
              </div>
            ) : null}

            {/* Avis expert 01/12 : motif de la mutation vers une autre agence (obligatoire pour le compte « Compagnie »). */}
            {agencyEditable && agencyTransfer && !agencyLocked ? (
              <div className="ag-field">
                {label('motif', t('params.users.detail.motif'), motifRequired)}
                <textarea
                  id={`${uid}-motif`}
                  ref={refs.motif as RefObject<HTMLTextAreaElement>}
                  className="pa-ud-motif"
                  rows={3}
                  value={motif}
                  maxLength={MOTIF_MAX_LENGTH}
                  onChange={(e) => setMotif(e.target.value)}
                  {...a11y('motif', motifRequired)}
                />
                <span className="ag-hint">{t('params.users.detail.motif.hint')}</span>
                {errorOf('motif')}
              </div>
            ) : null}

            {/* Retour client 01/12 : coordonnées de l'agence d'un compte « Agence » — celles de la fiche de l'agence. */}
            {agencyRequired && agencyCode ? (
              <fieldset className="pa-ud-agency">
                <legend className="ag-label">{t('params.users.detail.agencyFields').replace('{code}', agencyCode)}</legend>
                {agencyRecord ? (
                  <>
                    <div className="ag-form-row">
                      <div className="ag-field">
                        {label('wilaya', t('params.users.detail.wilaya'))}
                        <select id={`${uid}-wilaya`} className="pa-ud-select" value={wilayaValue} disabled={wilayas.isLoading} onChange={(e) => setAgencyField('wilayaCode', e.target.value)}>
                          {wilayaValue ? null : <option value="">{t('common.choose')}</option>}
                          {wilayaValue && !(wilayas.data ?? []).some((w) => w.code === wilayaValue) ? <option value={wilayaValue}>{wilayaValue}</option> : null}
                          {(wilayas.data ?? []).map((w) => (
                            <option key={w.code} value={w.code}>
                              {`${w.code} · ${w.name}`}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="ag-field">
                        {label('phone', t('params.users.detail.phone'))}
                        <input id={`${uid}-phone`} type="tel" value={phoneValue} maxLength={32} autoComplete="off" onChange={(e) => setAgencyField('phone', e.target.value)} />
                      </div>
                    </div>
                    <div className="ag-field">
                      {label('address', t('params.users.detail.address'))}
                      <input id={`${uid}-address`} value={addressValue} maxLength={500} autoComplete="off" onChange={(e) => setAgencyField('address', e.target.value)} />
                    </div>
                    <span className="ag-hint">{t('params.users.detail.agencyFields.hint')}</span>
                  </>
                ) : (
                  <span className="ag-hint">{agencies.isLoading ? t('common.loading') : t('params.users.detail.agencyFields.unavailable')}</span>
                )}
              </fieldset>
            ) : null}

            {/* Q3b, avis expert 30/11 : compagnie représentée d'un membre de la Commission (déport) ; profils prédéfinis,
                client 30/11 : « Compagnie d'origine (déport) », UAR par défaut, réglée par l'administration de la place. */}
            {commissionAccount ? (
              <div className="ag-field">
                {place ? (
                  <>
                    {label('represented', t('params.users.field.represented'))}
                    <select id={`${uid}-represented`} className="pa-ud-select" value={represented} disabled={companies.isLoading} onChange={(e) => setRepresented(e.target.value)}>
                      <option value={UAR_REPRESENTATION}>{t('params.users.field.represented.uar')}</option>
                      {(companies.data?.items ?? []).map((c) => (
                        <option key={c.code} value={c.code}>
                          {companyDisplayLabel(c.code, c.name)}
                        </option>
                      ))}
                    </select>
                  </>
                ) : (
                  <>
                    <span className="ag-label">{t('params.users.field.represented')}</span>
                    <span className="pa-ud-value">{representationLabel(user.representedCompany)}</span>
                  </>
                )}
                <span className="ag-hint">{t('params.users.field.represented.hint')}</span>
              </div>
            ) : null}
          </div>

          {/* Q3, avis expert 30/11 : rôles prédéfinis — ce que permet le rôle, en lecture seule. */}
          {description ? (
            <section className="pa-ud-can" aria-labelledby={`${uid}-can`}>
              <h3 id={`${uid}-can`}>{t('params.users.detail.can')}</h3>
              <p>{description}</p>
            </section>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}
