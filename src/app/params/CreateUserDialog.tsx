'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormik } from 'formik';
import { useEffect, useMemo, useState } from 'react';
import * as Yup from 'yup';
import { Alert } from '@/components/ui/Alert';
import { CompanySelectField, FormRow, SearchSelectField, SelectField, TextField } from '@/components/ui/form';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { apiGet, apiPost } from '@/lib/api-client';
import { AGENCY_ROLE, isCompanyRole } from '@/lib/auth/roles';
import { agencyOptionLabel, useCompanyAgencies } from '@/lib/company-agencies';
import { PASSWORD_MIN_LENGTH, USER_EMAIL, USER_LOGIN, suggestLogin } from '@/lib/account-form';
import { applyServerErrors } from '@/lib/form-errors';
import { CompanyListItem, Paginated, PlaceUser } from '@/lib/types';
import { roleLabel } from './privileges';

const USER_FORM_ID = 'user-create-form';
/** SEC-44 : `companyId` d'un utilisateur est un CODE compagnie. */
const USER_COMPANY_CODE = /^[A-Z0-9][A-Z0-9_-]{1,15}$/;

interface UserForm {
  name: string;
  email: string;
  login: string;
  password: string;
  role: string;
  companyId: string;
  agencyCode: string;
}

/**
 * Création d'un utilisateur (« Utilisateurs & accès ») — mêmes champs que les fenêtres compagnie et agence, en un
 * seul bloc : validation à la soumission, erreurs sous les champs, erreur du serveur sans champ en tête de la fenêtre.
 * `lockedCompany` : compte de compagnie — sa compagnie est imposée (le champ n'est pas affiché).
 * `manager` : gestionnaire de comptes de compagnie — rôle « Agence » imposé quand c'est le seul proposé.
 */
export function CreateUserDialog({ open, roles, manager, lockedCompany, onClose }: { open: boolean; roles: string[]; manager: boolean; lockedCompany?: string; onClose: () => void }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string>();

  const schema = useMemo(
    () =>
      Yup.object({
        name: Yup.string().trim().required(t('form.error.required')).max(255, t('form.error.tooLong')),
        email: Yup.string().trim().required(t('form.error.required')).matches(USER_EMAIL, t('form.error.email')).max(255, t('form.error.tooLong')),
        login: Yup.string().trim().required(t('form.error.required')).matches(USER_LOGIN, t('params.users.field.login.invalid')),
        password: Yup.string().required(t('form.error.required')).min(PASSWORD_MIN_LENGTH, t('params.users.error.passwordShort')).max(128, t('form.error.tooLong')),
        role: Yup.string().required(t('form.error.required')),
        companyId: Yup.string().when('role', {
          is: (r: string) => isCompanyRole(r) && lockedCompany === undefined,
          then: (s) => s.required(t('form.error.required')).matches(USER_COMPANY_CODE, t('form.error.format')),
        }),
        agencyCode: Yup.string().when('role', {
          is: AGENCY_ROLE,
          then: (s) => s.required(t('form.error.required')),
        }),
      }),
    [t, lockedCompany],
  );

  const create = useMutation({
    mutationFn: (body: Record<string, string | undefined>) => apiPost<PlaceUser>('/admin/users', body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      toast(t('params.users.toast.created'), 'ok');
      onClose();
    },
  });

  // Gestionnaire de comptes de compagnie : pas de « Choisir… », le profil « Agence » est proposé d'emblée
  // (retour client 24/11 : il crée surtout les comptes de ses agences).
  const managerDefaultRole = () => (roles.includes(AGENCY_ROLE) ? AGENCY_ROLE : (roles[0] ?? ''));
  const emptyForm = (): UserForm => ({
    name: '',
    email: '',
    login: '',
    password: '',
    role: manager ? managerDefaultRole() : '',
    companyId: '',
    agencyCode: '',
  });

  const formik = useFormik<UserForm>({
    initialValues: emptyForm(),
    validationSchema: schema,
    onSubmit: async (v) => {
      setServerError(undefined);
      const companyRole = isCompanyRole(v.role);
      try {
        await create.mutateAsync({
          name: v.name.trim(),
          email: v.email.trim(),
          login: v.login.trim(),
          password: v.password,
          role: v.role,
          companyId: lockedCompany ?? (companyRole ? v.companyId : undefined),
          agencyCode: companyRole && v.agencyCode ? v.agencyCode : undefined,
        });
      } catch (err) {
        setServerError(applyServerErrors(err, formik, t, t('params.users.toast.error')));
      }
    },
  });

  useEffect(() => {
    if (!open) return;
    setServerError(undefined);
    formik.resetForm({ values: emptyForm() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Les profils arrivent après l'ouverture : le rôle par défaut du gestionnaire est posé dès qu'ils sont connus.
  useEffect(() => {
    if (open && manager && !formik.values.role && roles.length > 0) void formik.setFieldValue('role', managerDefaultRole());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, manager, roles]);

  const companyRole = isCompanyRole(formik.values.role);
  const company = lockedCompany ?? formik.values.companyId;
  const agencyRequired = formik.values.role === AGENCY_ROLE;

  const companiesQuery = useQuery({
    queryKey: ['referential', 'companies', 'user-picker'],
    queryFn: () =>
      apiGet<Paginated<CompanyListItem>>('/referential/companies', {
        page: 1,
        pageSize: 100,
      }),
    enabled: open && companyRole && lockedCompany === undefined,
  });
  const agencies = useCompanyAgencies(companyRole ? company : undefined, open);

  const fieldError = (name: keyof UserForm) => (formik.touched[name] || formik.submitCount > 0 ? formik.errors[name] : undefined);
  const field = (name: keyof UserForm) => ({
    name,
    value: formik.values[name],
    onChange: (v: string) => void formik.setFieldValue(name, v),
    onBlur: () => void formik.setFieldTouched(name, true),
    error: fieldError(name),
  });

  // Nom d'utilisateur proposé à partir du nom tant qu'il n'a pas été saisi.
  const loginPlaceholder = suggestLogin(formik.values.name) || t('params.users.placeholder.login');

  return (
    <Modal
      open={open}
      dismissOnBackdrop={false}
      title={t('params.users.create.title')}
      subtitle={t('params.users.create.subtitle')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-outline" onClick={onClose}>
            {t('form.cancel')}
          </button>
          <button type="submit" form={USER_FORM_ID} className="btn-primary" disabled={create.isPending}>
            {t('params.users.field.submit')}
          </button>
        </>
      }
    >
      <form id={USER_FORM_ID} className="ff-form" noValidate onSubmit={formik.handleSubmit}>
        {serverError ? (
          <Alert tone="ko" onDismiss={() => setServerError(undefined)}>
            {serverError}
          </Alert>
        ) : null}

        <FormRow>
          <TextField label={t('params.users.field.name')} {...field('name')} required maxLength={255} placeholder={t('params.users.placeholder.name')} />
          <TextField label={t('params.users.field.email')} {...field('email')} required type="email" maxLength={255} placeholder={t('params.users.placeholder.email')} />
        </FormRow>

        <FormRow>
          <TextField
            label={t('params.users.field.login')}
            {...field('login')}
            required
            maxLength={64}
            placeholder={loginPlaceholder}
            onBlur={() => {
              // Champ laissé vide : la proposition tirée du nom est reprise.
              if (!formik.values.login.trim() && suggestLogin(formik.values.name)) void formik.setFieldValue('login', suggestLogin(formik.values.name));
              void formik.setFieldTouched('login', true);
            }}
          />
          <TextField label={t('params.users.field.password')} {...field('password')} required type="password" maxLength={128} placeholder={t('params.users.placeholder.password')} />
        </FormRow>

        <SelectField
          label={t('params.users.field.role')}
          {...field('role')}
          onChange={(v) => {
            void formik.setFieldValue('role', v);
            void formik.setFieldValue('agencyCode', '');
          }}
          required
          disabled={manager && roles.length <= 1}
          options={[...(manager ? [] : [{ value: '', label: t('common.choose') }]), ...roles.map((r) => ({ value: r, label: roleLabel(t, r) }))]}
        />
        {companyRole && lockedCompany === undefined ? (
          <CompanySelectField
            label={t('referential.agency.field.company')}
            {...field('companyId')}
            onChange={(v) => {
              void formik.setFieldValue('companyId', v);
              void formik.setFieldValue('agencyCode', '');
            }}
            required
            disabled={companiesQuery.isLoading}
            placeholder={t('common.choose')}
            options={(companiesQuery.data?.items ?? []).map((c) => ({
              value: c.code,
              code: c.code,
              name: c.name,
              color: c.color,
            }))}
          />
        ) : null}
        {companyRole && company ? (
          <SearchSelectField
            label={t('params.users.field.agency')}
            {...field('agencyCode')}
            required={agencyRequired}
            disabled={agencies.isLoading}
            placeholder={agencies.isLoading ? t('common.loading') : t('params.users.field.agency.search')}
            emptyLabel={agencyRequired ? undefined : t('params.users.field.agency.none')}
            options={(agencies.data ?? []).map((a) => ({
              value: a.code,
              label: agencyOptionLabel(a),
              searchText: a.wilayaCode ?? '',
            }))}
          />
        ) : null}
        {agencyRequired && agencies.isSuccess && agencies.data.length === 0 ? <Alert tone="warn">{t('params.users.field.agency.noAgencies')}</Alert> : null}
      </form>
    </Modal>
  );
}
