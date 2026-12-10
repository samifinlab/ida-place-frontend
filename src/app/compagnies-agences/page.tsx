'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Settings, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useFormik } from 'formik';
import { useEffect, useMemo, useState } from 'react';
import * as Yup from 'yup';
import { FolioHeader } from '@/components/FolioHeader';
import { AgencyDialog, AgencyDialogTarget } from '@/components/referential/AgencyDialog';
import { FormRow, FormSection, TextField } from '@/components/ui/form';
import { CompanyLogoCell } from '@/components/referential/CompanyLogoCell';
import { DeleteAgencyDialog } from '@/components/referential/DeleteAgencyDialog';
import { DeleteCompanyDialog } from '@/components/referential/DeleteCompanyDialog';
import { LogoField } from '@/components/referential/LogoField';
import { homePath } from '@/components/shell/nav-items';
import { Alert } from '@/components/ui/Alert';
import { CoChip } from '@/components/ui/CoChip';
import { CompanySelect } from '@/components/ui/CompanySelect';
import { Modal } from '@/components/ui/Modal';
import { Table, Column } from '@/components/ui/Table';
import { SearchField } from '@/components/ui/SearchField';
import { Tabs } from '@/components/ui/Tabs';
import { Tag, TagTone } from '@/components/ui/Tag';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet, apiPath, apiPost, apiPostForm, apiPut } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { companyNameForDisplay } from '@/lib/company-label';
import { formatDate } from '@/lib/date-format';
import { DIAL_CODE, isLocalPhone, toLocalPhone, withDialCode } from '@/lib/phone';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { applyServerErrors } from '@/lib/form-errors';
import { isCompanyActor } from '@/lib/recours-actions';
import { AgencyView, CompanyListItem, CompanyView, Paginated, WilayaRef } from '@/lib/types';

const PAGE_SIZE = 10;
const COMPANY_FORM_ID = 'company-form';

type Section = 'companies' | 'agencies';

function statusTone(status: string): TagTone {
  if (status === 'ACTIF') return 'ok';
  if (status === 'SUSPENDU' || status === 'EN_RETRAIT') return 'warn';
  return 'ko';
}

function statusLabel(status: string, t: (k: TranslationKey) => string): string {
  const key = `referential.status.${status}` as TranslationKey;
  const label = t(key);
  return label === key ? status : label;
}

interface CompanyForm {
  code: string;
  name: string;
  correspondentName: string;
  correspondentPhone: string;
  correspondentEmail: string;
}

const EMPTY_FORM: CompanyForm = { code: '', name: '', correspondentName: '', correspondentPhone: '', correspondentEmail: '' };

/** Mêmes règles que l'API (`CreateCompanyDto`) : code de 2 à 4 majuscules ou chiffres, raison sociale obligatoire. */
const COMPANY_CODE_PATTERN = /^[A-Z0-9]{2,4}$/;

function companySchema(t: (k: TranslationKey) => string) {
  return Yup.object({
    code: Yup.string().trim().required(t('referential.company.error.code.required')).matches(COMPANY_CODE_PATTERN, t('referential.company.error.code.format')),
    name: Yup.string().trim().required(t('referential.company.error.name.required')).max(255, t('referential.company.error.tooLong')),
    correspondentName: Yup.string().trim().max(255, t('referential.company.error.tooLong')),
    correspondentPhone: Yup.string().test('phone', t('referential.company.error.phone'), (v) => isLocalPhone(v)),
    correspondentEmail: Yup.string().trim().email(t('referential.company.error.email')).max(255, t('referential.company.error.tooLong')),
  });
}

/**
 * Profil de la compagnie — type, mode d'alimentation et statut gardent les valeurs par défaut de l'API, qui attribue
 * aussi la couleur des pastilles à la création.
 */
function companyBody(f: CompanyForm) {
  return {
    name: f.name.trim(),
    correspondentName: f.correspondentName.trim() || undefined,
    correspondentPhone: withDialCode(f.correspondentPhone),
    correspondentEmail: f.correspondentEmail.trim() || undefined,
  };
}

/**
 * « Compagnies & agences » (ex-Référentiel de place) — compagnies et agences uniquement.
 *
 * Accès (miroir d'affichage ; l'API reste seule juge) : administrateur de la place (`onboardCompany`) seulement,
 * qui crée et modifie compagnies et agences. Une compagnie gère ses agences depuis « Mes agences » (`/agences`) ;
 * tout autre rôle : écran fermé, renvoi vers son accueil.
 */
export default function ReferentialPage() {
  const { t } = useI18n();
  const { toast } = useToast();
  const router = useRouter();
  const { me, isLoading, hasPrivilege } = useAuth();

  const companyActor = isCompanyActor(me);
  const forbidden = !!me && (companyActor || !hasPrivilege('onboardCompany'));

  const [section, setSection] = useState<Section>('companies');
  // Bouton « créer » en haut à droite (comme Mes agences) : chaque clic incrémente la demande, que l'onglet actif ouvre.
  const [createRequest, setCreateRequest] = useState(0);

  useEffect(() => {
    if (forbidden) {
      toast(t('referential.forbidden.redirect'), 'warn');
      router.replace(homePath(companyActor, hasPrivilege, me?.role));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forbidden]);

  if (isLoading && !me) {
    return (
      <>
        <FolioHeader title={t('referential.title')} />
        <p>{t('common.loading')}</p>
      </>
    );
  }

  if (forbidden) {
    return (
      <>
        <FolioHeader title={t('referential.title')} />
        <div className="note warn" role="alert">
          <div>
            <strong style={{ display: 'block', marginBottom: 4 }}>{t('params.forbidden.title')}</strong>
            <span>{t('referential.forbidden.redirect')}</span>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <FolioHeader
        title={t('referential.title')}
        actions={
          <button type="button" className="btn-primary" onClick={() => setCreateRequest((n) => n + 1)}>
            <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
            {t(section === 'companies' ? 'referential.company.create' : 'referential.agency.create')}
          </button>
        }
      />
      <Tabs
        ariaLabel={t('referential.title')}
        items={[
          { key: 'companies', label: t('referential.nav.companies.title') },
          { key: 'agencies', label: t('referential.nav.agencies.title') },
        ]}
        activeKey={section}
        onChange={(k) => {
          setSection(k as Section);
          setCreateRequest(0);
        }}
      />
      {section === 'companies' ? <CompaniesPanel createRequest={createRequest} /> : <AgenciesPanel createRequest={createRequest} />}
    </>
  );
}

/* ===================== Compagnies (administrateur) ===================== */

function CompaniesPanel({ createRequest }: { createRequest: number }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<CompanyListItem | null>(null);
  const [logo, setLogo] = useState<File | null>(null);
  const [deleting, setDeleting] = useState<CompanyListItem | null>(null);

  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim());
  const query = useQuery({
    queryKey: ['referential', 'companies', page, q],
    queryFn: () => apiGet<Paginated<CompanyListItem>>('/referential/companies', { page, pageSize: PAGE_SIZE, q: q || undefined }),
  });

  /** Compagnie enregistrée ; le logo choisi est envoyé ensuite (son échec n'annule pas l'enregistrement). */
  const done = (message: TranslationKey, logoFailed: boolean) => {
    void queryClient.invalidateQueries({ queryKey: ['referential', 'companies'] });
    toast(t(message), 'ok');
    if (logoFailed) toast(t('referential.company.toast.logoError'), 'warn');
    setCreateOpen(false);
    setEditing(null);
  };
  // Erreur du serveur : affichée dans la fenêtre, au-dessus du formulaire (jamais en toast, qui disparaît).
  const [serverError, setServerError] = useState<string>();
  // Erreurs rattachées à un champ (`details.fields`) : sous le champ ; les autres seulement dans l'alerte.
  const onError = (err: unknown) =>
    setServerError(
      applyServerErrors(err, formik, t, t('referential.company.toast.error'), {
        code: {
          unique: t('referential.company.error.code.taken'),
          matches: t('referential.company.error.code.format'),
          isNotEmpty: t('referential.company.error.code.required'),
        },
        name: { isNotEmpty: t('referential.company.error.name.required') },
        correspondentEmail: { isEmail: t('referential.company.error.email') },
      }),
    );

  /** Envoie le logo choisi ; renvoie `true` si l'envoi a échoué. */
  async function sendLogo(companyId: string): Promise<boolean> {
    if (!logo) return false;
    const body = new FormData();
    body.append('file', logo);
    try {
      await apiPostForm<CompanyView>(apiPath`/referential/companies/${companyId}/logo`, body);
      return false;
    } catch {
      return true;
    }
  }

  const createMutation = useMutation({
    mutationFn: async (f: CompanyForm) => {
      const created = await apiPost<CompanyView>('/referential/companies', { code: f.code.trim(), ...companyBody(f) });
      return sendLogo(created.id);
    },
    onSuccess: (logoFailed) => done('referential.company.toast.created', logoFailed),
    onError,
  });
  const updateMutation = useMutation({
    mutationFn: async (f: CompanyForm) => {
      await apiPut<CompanyView>(apiPath`/referential/companies/${editing!.id}`, companyBody(f));
      return sendLogo(editing!.id);
    },
    onSuccess: (logoFailed) => done('referential.company.toast.updated', logoFailed),
    onError,
  });

  // Le bouton « Enregistrer » n'est jamais désactivé : la soumission valide le formulaire et affiche les erreurs sous les champs.
  const formik = useFormik<CompanyForm>({
    initialValues: EMPTY_FORM,
    validationSchema: useMemo(() => companySchema(t), [t]),
    onSubmit: async (values) => {
      setServerError(undefined);
      if (editing) await updateMutation.mutateAsync(values).catch(() => undefined);
      else await createMutation.mutateAsync(values).catch(() => undefined);
    },
  });
  const fieldError = (field: keyof CompanyForm) => (formik.touched[field] || formik.submitCount > 0 ? formik.errors[field] : undefined);
  const field = (name: keyof CompanyForm) => ({
    name,
    value: formik.values[name],
    onChange: (v: string) => void formik.setFieldValue(name, name === 'code' ? v.toUpperCase() : v),
    onBlur: () => void formik.setFieldTouched(name, true),
    error: fieldError(name),
  });

  function closeForm() {
    setCreateOpen(false);
    setEditing(null);
  }

  function openCreate() {
    formik.resetForm({ values: EMPTY_FORM });
    setServerError(undefined);
    setLogo(null);
    setCreateOpen(true);
  }

  useEffect(() => {
    if (createRequest > 0) openCreate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createRequest]);

  function openEdit(c: CompanyListItem) {
    setLogo(null);
    setServerError(undefined);
    formik.resetForm({
      values: {
        code: c.code,
        name: c.name,
        correspondentName: c.correspondentName ?? '',
        correspondentPhone: toLocalPhone(c.correspondentPhone),
        correspondentEmail: c.correspondentEmail ?? '',
      },
    });
    setEditing(c);
  }

  const columns: Column<CompanyListItem>[] = [
    {
      key: 'logo',
      header: t('referential.company.col.logo'),
      render: (c) => <CompanyLogoCell id={c.id} code={c.code} name={c.name} logoUpdatedAt={c.logoUpdatedAt} />,
    },
    { key: 'code', header: t('referential.company.col.code'), render: (c) => <span className="rf-code">{c.code}</span> },
    { key: 'name', header: t('referential.company.col.name'), render: (c) => companyNameForDisplay(c.name) },
    {
      key: 'correspondent',
      header: t('referential.company.col.correspondent'),
      render: (c) =>
        c.correspondentName || c.correspondentEmail || c.correspondentPhone ? (
          <span className="rf-stack">
            {c.correspondentName ? <span>{c.correspondentName}</span> : null}
            {c.correspondentEmail || c.correspondentPhone ? (
              <span className="rf-sub">{[c.correspondentEmail, c.correspondentPhone].filter(Boolean).join(' · ')}</span>
            ) : null}
          </span>
        ) : (
          <span className="rf-sub">{t('common.notSet')}</span>
        ),
    },
    {
      key: 'agencies',
      header: t('referential.company.col.agencies'),
      render: (c) => (c.agencyCounts ? c.agencyCounts.DG + c.agencyCounts.DR + c.agencyCounts.AG : ''),
    },
    { key: 'since', header: t('referential.company.col.since'), render: (c) => (c.createdAt ? formatDate(c.createdAt) : '') },
    { key: 'status', header: t('referential.company.status'), render: (c) => <Tag tone={statusTone(c.status)}>{statusLabel(c.status, t)}</Tag> },
    {
      key: 'actions',
      header: t('referential.col.actions'),
      render: (c) => (
        <span className="rf-row-actions">
          <button type="button" className="btn-outline btn-sm" aria-label={`${t('referential.action.edit')} ${c.code}`} onClick={() => openEdit(c)}>
            <Settings size={14} aria-hidden="true" />
            {t('referential.action.edit')}
          </button>
          <button
            type="button"
            className="btn-primary btn-sm btn-danger"
            aria-label={`${t('referential.action.delete')} ${c.code}`}
            onClick={() => setDeleting(c)}
          >
            <Trash2 size={14} aria-hidden="true" />
            {t('referential.action.delete')}
          </button>
        </span>
      ),
    },
  ];

  const modalOpen = createOpen || !!editing;

  return (
    <section className="sheet ag-list" aria-label={t('referential.nav.companies.title')}>
      <div className="ag-toolbar" role="search">
        <SearchField
          value={search}
          placeholder={t('referential.search.placeholder')}
          ariaLabel={t('referential.company.search.label')}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
        />
      </div>
      <div className="sheet-body">
        <QueryState query={query}>
          {(data) => (
            <Table columns={columns} rows={data.items} page={page} total={data.total} pageSize={PAGE_SIZE} onPageChange={setPage} getRowKey={(c) => c.id} />
          )}
        </QueryState>
      </div>

      <DeleteCompanyDialog company={deleting} onClose={() => setDeleting(null)} />

      <Modal
        open={modalOpen}
        dismissOnBackdrop={false}
        title={editing ? `${t('referential.company.edit.title')} : ${editing.name}` : t('referential.company.create.title')}
        subtitle={t(editing ? 'referential.company.edit.subtitle' : 'referential.company.create.subtitle')}
        onClose={closeForm}
        footer={
          <>
            <button type="button" className="btn-outline" onClick={closeForm}>
              {t('form.cancel')}
            </button>
            <button type="submit" form={COMPANY_FORM_ID} className="btn-primary">
              {t('referential.company.field.submit')}
            </button>
          </>
        }
      >
        <form id={COMPANY_FORM_ID} className="ff-form" noValidate onSubmit={formik.handleSubmit}>
          {serverError ? (
            <Alert tone="ko" onDismiss={() => setServerError(undefined)}>
              {serverError}
            </Alert>
          ) : null}
          <FormSection title={t('referential.company.group.company')}>
            <FormRow columns="minmax(0, 1fr) minmax(0, 2fr)">
              <TextField
                label={t('referential.company.field.code')}
                {...field('code')}
                required
                disabled={!!editing}
                maxLength={4}
                placeholder={t('referential.company.placeholder.code')}
              />
              <TextField label={t('referential.company.field.name')} {...field('name')} required placeholder={t('referential.company.placeholder.name')} />
            </FormRow>
            <LogoField
              label={t('referential.company.field.logo')}
              companyId={editing?.id}
              logoUpdatedAt={editing?.logoUpdatedAt}
              file={logo}
              onChange={setLogo}
            />
          </FormSection>
          <FormSection title={t('referential.company.group.correspondent')} optionalLabel={t('form.optional')}>
            <TextField
              label={t('referential.company.field.correspondent.name')}
              {...field('correspondentName')}
              placeholder={t('referential.company.placeholder.person')}
            />
            <FormRow>
              <TextField
                label={t('referential.company.field.correspondent.phone')}
                {...field('correspondentPhone')}
                type="tel"
                inputMode="tel"
                prefix={DIAL_CODE}
                placeholder={t('referential.company.placeholder.phone')}
              />
              <TextField
                label={t('referential.company.field.correspondent.email')}
                {...field('correspondentEmail')}
                type="email"
                placeholder={t('referential.company.placeholder.email')}
              />
            </FormRow>
          </FormSection>
        </form>
      </Modal>
    </section>
  );
}

/* ===================== Agences (toutes compagnies) ===================== */

function AgenciesPanel({ createRequest }: { createRequest: number }) {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [filterCompanyId, setFilterCompanyId] = useState('');
  const [target, setTarget] = useState<AgencyDialogTarget | null>(null);
  const [deletingAgency, setDeletingAgency] = useState<AgencyView | null>(null);
  useEffect(() => {
    if (createRequest > 0) setTarget({ mode: 'create' });
  }, [createRequest]);
  const wilayasQuery = useQuery({ queryKey: ['referential', 'wilayas'], queryFn: () => apiGet<WilayaRef[]>('/referential/wilayas'), staleTime: 60 * 60_000 });
  const wilayaNames = useMemo(() => new Map((wilayasQuery.data ?? []).map((w) => [w.code, w.name])), [wilayasQuery.data]);

  const companiesQuery = useQuery({
    queryKey: ['referential', 'companies', 'all'],
    queryFn: () => apiGet<Paginated<CompanyListItem>>('/referential/companies', { page: 1, pageSize: 100 }),
  });
  const companies = companiesQuery.data?.items ?? [];
  const companyById = new Map(companies.map((c) => [c.id, c]));
  const companyId = filterCompanyId || undefined;

  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim());
  const query = useQuery({
    queryKey: ['referential', 'agencies', page, companyId ?? null, q],
    queryFn: () => apiGet<Paginated<AgencyView>>('/referential/agencies', { page, pageSize: PAGE_SIZE, companyId, q: q || undefined }),
  });

  const columns: Column<AgencyView>[] = [
    { key: 'code', header: t('referential.agency.col.code'), render: (a) => <span className="rf-code">{a.code}</span> },
    { key: 'name', header: t('referential.agency.col.name'), render: (a) => a.name },
    {
      key: 'company',
      header: t('referential.agency.col.company'),
      render: (a) => {
        const c = companyById.get(a.companyId);
        return c ? <CoChip code={c.code} color={c.color} withCode /> : null;
      },
    },
    {
      key: 'wilaya',
      header: t('referential.agency.col.wilaya'),
      render: (a) =>
        a.wilayaCode ? (
          <span className="rf-strong">{wilayaNames.get(a.wilayaCode) ? `${a.wilayaCode} · ${wilayaNames.get(a.wilayaCode)}` : a.wilayaCode}</span>
        ) : (
          <span className="rf-sub">{t('common.notSet')}</span>
        ),
    },
    {
      key: 'contact',
      header: t('referential.agency.col.contact'),
      render: (a) =>
        a.manager || a.email || a.phone ? (
          <span className="rf-stack">
            {a.manager ? <span className="rf-strong">{a.manager}</span> : null}
            {a.email || a.phone ? <span className="rf-sub">{[a.email, a.phone].filter(Boolean).join(' · ')}</span> : null}
          </span>
        ) : (
          <span className="rf-sub">{t('common.notSet')}</span>
        ),
    },
    { key: 'status', header: t('referential.company.status'), render: (a) => <Tag tone={statusTone(a.status)}>{statusLabel(a.status, t)}</Tag> },
    {
      key: 'actions',
      header: t('referential.col.actions'),
      render: (a) => (
        <span className="rf-row-actions">
          <button
            type="button"
            className="btn-outline btn-sm"
            aria-label={`${t('referential.agency.edit.title')} ${a.code}`}
            onClick={() => setTarget({ mode: 'edit', agency: a })}
          >
            <Pencil size={14} aria-hidden="true" />
            {t('referential.action.edit')}
          </button>
          <button
            type="button"
            className="btn-primary btn-sm btn-danger"
            aria-label={`${t('referential.action.delete')} ${a.code}`}
            onClick={() => setDeletingAgency(a)}
          >
            <Trash2 size={14} aria-hidden="true" />
            {t('referential.action.delete')}
          </button>
        </span>
      ),
    },
  ];

  return (
    <section className="sheet ag-list" aria-label={t('referential.nav.agencies.title')}>
      <div className="ag-toolbar" role="search">
        <SearchField
          value={search}
          placeholder={t('referential.search.placeholder')}
          ariaLabel={t('referential.agency.search.label')}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
        />
        <CompanySelect
          ariaLabel={t('referential.agency.filter.company')}
          value={filterCompanyId}
          onChange={(v) => {
            setFilterCompanyId(v);
            setPage(1);
          }}
          emptyLabel={t('referential.agency.filter.clear')}
          options={companies.map((c) => ({ value: c.id, code: c.code, name: c.name, color: c.color }))}
        />
      </div>
      <div className="sheet-body">
        <QueryState query={query}>
          {(data) => (
            <Table columns={columns} rows={data.items} page={page} total={data.total} pageSize={PAGE_SIZE} onPageChange={setPage} getRowKey={(a) => a.id} />
          )}
        </QueryState>
      </div>

      <AgencyDialog target={target} companies={companies} defaultCompanyId={companyId} onClose={() => setTarget(null)} />
      <DeleteAgencyDialog agency={deletingAgency} onClose={() => setDeletingAgency(null)} />
    </section>
  );
}

/* ===================== Utilitaire ===================== */

/** Chargement (y compris requête en attente de son paramètre), erreur avec « Réessayer », ou contenu. */
function QueryState<T>({ query, children }: { query: { error: unknown; data?: T; refetch: () => unknown }; children: (data: T) => React.ReactNode }) {
  const { t } = useI18n();
  if (query.error) {
    return (
      <div className="note ko" role="alert">
        <span>{t('common.error')}</span>
        <button type="button" onClick={() => void query.refetch()}>
          {t('common.retry')}
        </button>
      </div>
    );
  }
  if (!query.data) return <p>{t('common.loading')}</p>;
  return <>{children(query.data)}</>;
}
