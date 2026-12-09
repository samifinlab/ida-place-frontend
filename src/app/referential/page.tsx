'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { AgencyDialog, AgencyDialogTarget } from '@/components/referential/AgencyDialog';
import { apiErrorMessage, LabeledInput, RowAction } from '@/components/referential/fields';
import { homePath } from '@/components/shell/nav-items';
import { CoChip } from '@/components/ui/CoChip';
import { Modal } from '@/components/ui/Modal';
import { Table, Column } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { Tag, TagTone } from '@/components/ui/Tag';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet, apiPath, apiPost, apiPut } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { companyDisplayLabel } from '@/lib/company-label';
import { isCompanyActor } from '@/lib/recours-actions';
import { AgencyView, CompanyListItem, CompanyView, Paginated } from '@/lib/types';

const PAGE_SIZE = 10;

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
  nameAr: string;
  color: string;
  correspondentName: string;
  correspondentPhone: string;
  correspondentEmail: string;
}

const EMPTY_FORM: CompanyForm = { code: '', name: '', nameAr: '', color: '#1F4FA3', correspondentName: '', correspondentPhone: '', correspondentEmail: '' };

/** Profil de la compagnie — type, mode d'alimentation et statut gardent les valeurs par défaut de l'API. */
function companyBody(f: CompanyForm) {
  return {
    name: f.name,
    nameAr: f.nameAr || undefined,
    color: f.color,
    correspondentName: f.correspondentName || undefined,
    correspondentPhone: f.correspondentPhone || undefined,
    correspondentEmail: f.correspondentEmail || undefined,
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
      <FolioHeader title={t('referential.title')} />
      <Tabs
        ariaLabel={t('referential.title')}
        items={[
          { key: 'companies', label: t('referential.nav.companies.title') },
          { key: 'agencies', label: t('referential.nav.agencies.title') },
        ]}
        activeKey={section}
        onChange={(k) => setSection(k as Section)}
      />
      {section === 'companies' ? <CompaniesPanel /> : <AgenciesPanel />}
    </>
  );
}

/* ===================== Compagnies (administrateur) ===================== */

function CompaniesPanel() {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<CompanyListItem | null>(null);
  const [form, setForm] = useState<CompanyForm>(EMPTY_FORM);

  const query = useQuery({
    queryKey: ['referential', 'companies', page],
    queryFn: () => apiGet<Paginated<CompanyListItem>>('/referential/companies', { page, pageSize: PAGE_SIZE }),
  });

  const done = (message: TranslationKey) => {
    void queryClient.invalidateQueries({ queryKey: ['referential', 'companies'] });
    toast(t(message), 'ok');
    setCreateOpen(false);
    setEditing(null);
  };
  const onError = (err: unknown) => toast(apiErrorMessage(err, t('referential.company.toast.error'), t), 'ko');

  const createMutation = useMutation({
    mutationFn: (f: CompanyForm) => apiPost<CompanyView>('/referential/companies', { code: f.code, ...companyBody(f) }),
    onSuccess: () => done('referential.company.toast.created'),
    onError,
  });
  const updateMutation = useMutation({
    mutationFn: (f: CompanyForm) => apiPut<CompanyView>(apiPath`/referential/companies/${editing!.id}`, companyBody(f)),
    onSuccess: () => done('referential.company.toast.updated'),
    onError,
  });

  function openCreate() {
    setForm(EMPTY_FORM);
    setCreateOpen(true);
  }

  function openEdit(c: CompanyListItem) {
    setForm({
      code: c.code,
      name: c.name,
      nameAr: c.nameAr ?? '',
      color: c.color,
      correspondentName: c.correspondentName ?? '',
      correspondentPhone: c.correspondentPhone ?? '',
      correspondentEmail: c.correspondentEmail ?? '',
    });
    setEditing(c);
  }

  const columns: Column<CompanyListItem>[] = [
    { key: 'code', header: t('referential.company.col.code'), render: (c) => <CoChip code={c.code} color={c.color} /> },
    { key: 'name', header: t('referential.company.col.name'), render: (c) => c.name },
    { key: 'correspondent', header: t('referential.company.col.correspondent'), render: (c) => c.correspondentName ?? '' },
    { key: 'status', header: t('referential.company.status'), render: (c) => <Tag tone={statusTone(c.status)}>{statusLabel(c.status, t)}</Tag> },
    {
      key: 'actions',
      header: t('referential.col.actions'),
      render: (c) => (
        <RowAction ariaLabel={`${t('referential.company.edit')} ${c.code}`} onClick={() => openEdit(c)}>
          {t('referential.action.edit')}
        </RowAction>
      ),
    },
  ];

  const modalOpen = createOpen || !!editing;
  const pending = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="sheet">
      <div className="sheet-head">
        <span>{t('referential.nav.companies.title')}</span>
        <span className="rf-head-actions">
          <button type="button" className="btn-primary" onClick={openCreate}>
            <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
            {t('referential.company.create')}
          </button>
        </span>
      </div>
      <div className="sheet-body">
        <QueryState query={query}>
          {(data) => <Table columns={columns} rows={data.items} page={page} total={data.total} pageSize={PAGE_SIZE} onPageChange={setPage} getRowKey={(c) => c.id} />}
        </QueryState>
      </div>

      <Modal
        open={modalOpen}
        title={editing ? `${t('referential.company.edit.title')} : ${editing.name}` : t('referential.company.create.title')}
        onClose={() => {
          setCreateOpen(false);
          setEditing(null);
        }}
        footer={
          <button
            type="button"
            className="btn-primary"
            disabled={pending || !form.code || !form.name || !form.color}
            onClick={() => (editing ? updateMutation.mutate(form) : createMutation.mutate(form))}
          >
            {t('referential.company.field.submit')}
          </button>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s-3)' }}>
          <LabeledInput label={t('referential.company.field.code')} value={form.code} disabled={!!editing} onChange={(v) => setForm((f) => ({ ...f, code: v.toUpperCase() }))} />
          <LabeledInput label={t('referential.company.field.name')} value={form.name} onChange={(v) => setForm((f) => ({ ...f, name: v }))} />
          <LabeledInput label={t('referential.company.field.nameAr')} value={form.nameAr} onChange={(v) => setForm((f) => ({ ...f, nameAr: v }))} />
          <LabeledInput label={t('referential.company.field.color')} value={form.color} onChange={(v) => setForm((f) => ({ ...f, color: v }))} type="color" />
          <LabeledInput label={t('referential.company.field.correspondentName')} value={form.correspondentName} onChange={(v) => setForm((f) => ({ ...f, correspondentName: v }))} />
          <LabeledInput label={t('referential.company.field.correspondentPhone')} value={form.correspondentPhone} onChange={(v) => setForm((f) => ({ ...f, correspondentPhone: v }))} />
          <LabeledInput
            label={t('referential.company.field.correspondentEmail')}
            value={form.correspondentEmail}
            onChange={(v) => setForm((f) => ({ ...f, correspondentEmail: v }))}
            type="email"
          />
        </div>
      </Modal>
    </div>
  );
}


/* ===================== Agences (toutes compagnies) ===================== */

function AgenciesPanel() {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [filterCompanyId, setFilterCompanyId] = useState('');
  const [target, setTarget] = useState<AgencyDialogTarget | null>(null);

  const companiesQuery = useQuery({
    queryKey: ['referential', 'companies', 'all'],
    queryFn: () => apiGet<Paginated<CompanyListItem>>('/referential/companies', { page: 1, pageSize: 100 }),
  });
  const companies = companiesQuery.data?.items ?? [];
  const companyById = new Map(companies.map((c) => [c.id, c]));
  const companyId = filterCompanyId || undefined;

  const query = useQuery({
    queryKey: ['referential', 'agencies', page, companyId ?? null],
    queryFn: () => apiGet<Paginated<AgencyView>>('/referential/agencies', { page, pageSize: PAGE_SIZE, companyId }),
  });

  const columns: Column<AgencyView>[] = [
    { key: 'code', header: t('referential.agency.col.code'), render: (a) => a.code },
    { key: 'name', header: t('referential.agency.col.name'), render: (a) => a.name },
    {
      key: 'company',
      header: t('referential.agency.col.company'),
      render: (a) => {
        const c = companyById.get(a.companyId);
        return c ? <CoChip code={c.code} color={c.color} /> : null;
      },
    },
    { key: 'wilaya', header: t('referential.agency.col.wilaya'), render: (a) => a.wilayaCode ?? '' },
    { key: 'status', header: t('referential.company.status'), render: (a) => <Tag tone={statusTone(a.status)}>{statusLabel(a.status, t)}</Tag> },
    {
      key: 'actions',
      header: t('referential.col.actions'),
      render: (a) => (
        <RowAction ariaLabel={`${t('referential.agency.edit.title')} ${a.code}`} onClick={() => setTarget({ mode: 'edit', agency: a })}>
          {t('referential.action.edit')}
        </RowAction>
      ),
    },
  ];

  return (
    <div className="sheet">
      <div className="sheet-head">
        <span>{t('referential.nav.agencies.title')}</span>
        <span className="rf-head-actions">
          {/* Sans libellé visible (l'option « Toutes les compagnies » le dit) : même ligne et même hauteur que le bouton. */}
          <select
            className="rf-filter-select"
            aria-label={t('referential.agency.filter.company')}
            value={filterCompanyId}
            onChange={(e) => {
              setFilterCompanyId(e.target.value);
              setPage(1);
            }}
          >
            <option value="">{t('referential.agency.filter.clear')}</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {companyDisplayLabel(c.code, c.name)}
              </option>
            ))}
          </select>
          <button type="button" className="btn-primary" onClick={() => setTarget({ mode: 'create' })}>
            <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
            {t('referential.agency.create')}
          </button>
        </span>
      </div>
      <div className="sheet-body">
        <QueryState query={query}>
          {(data) => <Table columns={columns} rows={data.items} page={page} total={data.total} pageSize={PAGE_SIZE} onPageChange={setPage} getRowKey={(a) => a.id} />}
        </QueryState>
      </div>

      <AgencyDialog target={target} companies={companies} defaultCompanyId={companyId} onClose={() => setTarget(null)} />
    </div>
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
