'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormik } from 'formik';
import { useEffect, useMemo, useState } from 'react';
import * as Yup from 'yup';
import { Alert } from '@/components/ui/Alert';
import { CompanySelectField, FormRow, FormSection, SearchSelectField, SelectField, TextField } from '@/components/ui/form';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import type { TranslationKey } from '@/i18n/translations';
import { apiGet, apiPath, apiPost, apiPut } from '@/lib/api-client';
import { applyServerErrors } from '@/lib/form-errors';
import { fetchAllPages } from '@/lib/paginate';
import { DIAL_CODE, isLocalPhone, toLocalPhone, withDialCode } from '@/lib/phone';
import { AgencyType, AgencyView, CompanyListItem, CompanyStatus, WilayaRef } from '@/lib/types';

export type AgencyDialogTarget = { mode: 'create' } | { mode: 'edit'; agency: AgencyView };

export interface AgencyForm {
  companyId: string;
  code: string;
  name: string;
  wilayaCode: string;
  manager: string;
  phone: string;
  email: string;
  address: string;
  status: CompanyStatus;
}

const AGENCY_STATUSES: CompanyStatus[] = ['ACTIF', 'SUSPENDU', 'EN_RETRAIT', 'EXCLU'];
const AGENCY_FORM_ID = 'agency-form';
/** Mêmes règles que l'API (`CreateAgencyDto`). */
const AGENCY_CODE_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

function emptyForm(companyId = ''): AgencyForm {
  return { companyId, code: '', name: '', wilayaCode: '', manager: '', phone: '', email: '', address: '', status: 'ACTIF' };
}

function formFromAgency(a: AgencyView): AgencyForm {
  return {
    companyId: a.companyId,
    code: a.code,
    name: a.name,
    wilayaCode: a.wilayaCode ?? '',
    manager: a.manager ?? '',
    phone: toLocalPhone(a.phone),
    email: a.email ?? '',
    address: a.address ?? '',
    status: a.status,
  };
}

/** Corps de `POST /referential/agencies` (CreateAgencyDto) : toujours une agence `AG`, champs facultatifs vides omis. */
export function agencyCreateBody(f: AgencyForm) {
  const opt = (v: string) => (v.trim() ? v.trim() : undefined);
  return {
    companyId: f.companyId,
    code: f.code.trim(),
    name: f.name.trim(),
    type: 'AG' as AgencyType,
    wilayaCode: opt(f.wilayaCode),
    manager: opt(f.manager),
    phone: withDialCode(f.phone),
    email: opt(f.email),
    address: opt(f.address),
  };
}

/**
 * Corps de `PUT /referential/agencies/:id` (UpdateAgencyDto) : seuls les champs modifiés. Code et compagnie ne
 * figurent pas au DTO. Responsable, téléphone et adresse peuvent être vidés ; e-mail et wilaya ne peuvent pas l'être
 * (le DTO refuse une chaîne vide) : ils sont alors omis.
 */
export function agencyUpdateBody(original: AgencyView, f: AgencyForm): Record<string, string> {
  const before = formFromAgency(original);
  const body: Record<string, string> = {};
  if (f.name.trim() !== before.name) body.name = f.name.trim();
  if (f.status !== before.status) body.status = f.status;
  for (const k of ['manager', 'address'] as const) {
    if (f[k].trim() !== before[k]) body[k] = f[k].trim();
  }
  if (f.phone.trim() !== before.phone) body.phone = withDialCode(f.phone) ?? '';
  for (const k of ['email', 'wilayaCode'] as const) {
    if (f[k].trim() && f[k].trim() !== before[k]) body[k] = f[k].trim();
  }
  return body;
}

/**
 * Création / modification d'une agence (« Compagnies & agences » et « Mes agences »), privilège `refedit` (B.7 : un
 * correspondant n'agit que sur SA compagnie — compagnie imposée par `lockedCompanyId`). Formulaire en deux groupes
 * (Agence, Contact), validé à la soumission : le bouton « Enregistrer » n'est jamais désactivé, les erreurs
 * s'affichent sous les champs ; une erreur du serveur sans champ s'affiche en tête de la fenêtre.
 */
export function AgencyDialog({
  target,
  companies,
  lockedCompanyId,
  defaultCompanyId,
  onClose,
}: {
  target: AgencyDialogTarget | null;
  /** Compagnies proposées à la création (rôle place) — liste réelle de `GET /referential/companies`. */
  companies: CompanyListItem[];
  /** Rôle compagnie : sa propre compagnie, imposée (le champ n'est pas affiché). */
  lockedCompanyId?: string;
  /** Rôle place : compagnie pré-sélectionnée (filtre compagnie actif de la section). */
  defaultCompanyId?: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const editing = target?.mode === 'edit' ? target.agency : null;
  const [serverError, setServerError] = useState<string>();

  const wilayasQuery = useQuery({
    queryKey: ['referential', 'wilayas'],
    queryFn: () => apiGet<WilayaRef[]>('/referential/wilayas'),
    enabled: !!target,
  });

  const save = useMutation({
    mutationFn: (f: AgencyForm) =>
      editing
        ? apiPut<AgencyView>(apiPath`/referential/agencies/${editing.id}`, agencyUpdateBody(editing, f))
        : apiPost<AgencyView>('/referential/agencies', agencyCreateBody(f)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['referential', 'agencies'] });
      // Nombre d'agences du tableau des compagnies.
      void queryClient.invalidateQueries({ queryKey: ['referential', 'companies'] });
      // « Mes agences » : liste issue des statistiques par agence.
      void queryClient.invalidateQueries({ queryKey: ['stats', 'agencies'] });
      toast(t(editing ? 'referential.agency.toast.updated' : 'referential.agency.toast.created'), 'ok');
      onClose();
    },
  });

  // Agences de la compagnie choisie : code déjà pris signalé avant l'envoi (le serveur le contrôle aussi, casse ignorée).
  const [companyForCodes, setCompanyForCodes] = useState('');
  const orgQuery = useQuery({
    queryKey: ['referential', 'agencies', 'org', companyForCodes],
    queryFn: () => fetchAllPages<AgencyView>('/referential/agencies', { companyId: companyForCodes }),
    enabled: !!target && !editing && !!companyForCodes,
  });

  const schema = useMemo(() => {
    const takenCodes = new Set((orgQuery.data?.items ?? []).map((a) => a.code.toLowerCase()));
    return Yup.object({
      companyId: Yup.string().required(t('referential.agency.error.company.required')),
      code: Yup.string()
        .trim()
        .required(t('referential.agency.error.code.required'))
        .matches(AGENCY_CODE_PATTERN, t('referential.agency.field.code.invalid'))
        .test('unique', t('error.code.CODE_AGENCE_EXISTANT'), (v) => !!editing || !v || !takenCodes.has(v.trim().toLowerCase())),
      name: Yup.string().trim().required(t('referential.agency.error.name.required')).max(255, t('form.error.tooLong')),
      wilayaCode: Yup.string(),
      manager: Yup.string().trim().max(255, t('form.error.tooLong')),
      phone: Yup.string().test('phone', t('referential.company.error.phone'), (v) => isLocalPhone(v)),
      email: Yup.string().trim().email(t('form.error.email')).max(255, t('form.error.tooLong')),
      address: Yup.string().trim().max(500, t('form.error.tooLong')),
    });
  }, [t, orgQuery.data, editing]);

  const formik = useFormik<AgencyForm>({
    initialValues: emptyForm(),
    validationSchema: schema,
    onSubmit: async (values) => {
      setServerError(undefined);
      // Modification sans changement : rien à envoyer.
      if (editing && Object.keys(agencyUpdateBody(editing, values)).length === 0) return onClose();
      try {
        await save.mutateAsync(values);
      } catch (err) {
        // Erreurs rattachées à un champ : sous le champ ; les autres seulement dans l'alerte.
        setServerError(
          applyServerErrors(err, formik, t, t('referential.agency.toast.error'), {
            code: { unique: t('error.code.CODE_AGENCE_EXISTANT'), matches: t('referential.agency.field.code.invalid') },
          }),
        );
      }
    },
  });

  useEffect(() => {
    if (!target) return;
    setServerError(undefined);
    const values = target.mode === 'edit' ? formFromAgency(target.agency) : emptyForm(lockedCompanyId ?? defaultCompanyId ?? '');
    formik.resetForm({ values });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, lockedCompanyId, defaultCompanyId]);

  useEffect(() => setCompanyForCodes(formik.values.companyId), [formik.values.companyId]);

  const fieldError = (field: keyof AgencyForm) => (formik.touched[field] || formik.submitCount > 0 ? formik.errors[field] : undefined);
  const field = (name: keyof AgencyForm) => ({
    name,
    value: formik.values[name],
    onChange: (v: string) => void formik.setFieldValue(name, v),
    onBlur: () => void formik.setFieldTouched(name, true),
    error: fieldError(name),
  });

  const companyOptions = useMemo(() => companies.map((c) => ({ value: c.id, code: c.code, name: c.name, color: c.color })), [companies]);
  const wilayaOptions = (wilayasQuery.data ?? []).map((w) => ({ value: w.code, label: w.name ? `${w.code} · ${w.name}` : w.code }));
  // « Aucune » : seulement tant que l'agence n'a pas de wilaya (une wilaya enregistrée ne s'efface pas).
  const wilayaField = (
    <SearchSelectField
      label={t('referential.agency.field.wilaya')}
      {...field('wilayaCode')}
      options={wilayaOptions}
      emptyLabel={editing?.wilayaCode ? undefined : t('referential.field.none')}
    />
  );
  const statusOptions = AGENCY_STATUSES.map((v) => ({ value: v, label: t(`referential.status.${v}` as TranslationKey) }));

  return (
    <Modal
      open={!!target}
      dismissOnBackdrop={false}
      title={editing ? `${t('referential.agency.edit.title')} : ${editing.code}` : t('referential.agency.create.title')}
      // Compte compagnie (compagnie imposée) : l'agence est ajoutée à SA compagnie.
      subtitle={t(
        editing ? 'referential.agency.edit.subtitle' : lockedCompanyId ? 'referential.agency.create.subtitle.own' : 'referential.agency.create.subtitle',
      )}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-outline" onClick={onClose}>
            {t('form.cancel')}
          </button>
          <button type="submit" form={AGENCY_FORM_ID} className="btn-primary">
            {t('referential.action.save')}
          </button>
        </>
      }
    >
      <form id={AGENCY_FORM_ID} className="ff-form" noValidate onSubmit={formik.handleSubmit}>
        {serverError ? (
          <Alert tone="ko" onDismiss={() => setServerError(undefined)}>
            {serverError}
          </Alert>
        ) : null}
        <FormSection title={t('referential.agency.group.agency')}>
          {/* Rôle compagnie : sa compagnie est imposée, le champ n'est pas affiché. */}
          {lockedCompanyId ? null : (
            <CompanySelectField
              label={t('referential.agency.field.company')}
              {...field('companyId')}
              required
              disabled={!!editing}
              placeholder={t('common.choose')}
              options={
                editing && !companyOptions.some((o) => o.value === formik.values.companyId)
                  ? [{ value: formik.values.companyId, code: formik.values.companyId }]
                  : companyOptions
              }
            />
          )}
          <FormRow columns="minmax(0, 1fr) minmax(0, 2fr)">
            <TextField
              label={t('referential.agency.field.code')}
              {...field('code')}
              required
              maxLength={32}
              disabled={!!editing}
              placeholder={t('referential.agency.placeholder.code')}
            />
            <TextField label={t('referential.agency.field.name')} {...field('name')} required placeholder={t('referential.agency.placeholder.name')} />
          </FormRow>
          {editing ? (
            <FormRow>
              {wilayaField}
              <SelectField label={t('referential.company.status')} {...field('status')} options={statusOptions} />
            </FormRow>
          ) : (
            wilayaField
          )}
        </FormSection>
        <FormSection title={t('referential.agency.group.contact')} optionalLabel={t('form.optional')}>
          <TextField label={t('referential.agency.field.manager')} {...field('manager')} placeholder={t('referential.company.placeholder.person')} />
          <FormRow>
            <TextField
              label={t('referential.agency.field.phone')}
              {...field('phone')}
              type="tel"
              inputMode="tel"
              prefix={DIAL_CODE}
              placeholder={t('referential.company.placeholder.phone')}
            />
            <TextField label={t('referential.agency.field.email')} {...field('email')} type="email" placeholder={t('referential.agency.placeholder.email')} />
          </FormRow>
          <TextField label={t('referential.agency.field.address')} {...field('address')} placeholder={t('referential.agency.placeholder.address')} />
        </FormSection>
      </form>
    </Modal>
  );
}
