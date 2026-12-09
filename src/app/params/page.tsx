'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, Lock, LockOpen, Plus, Settings, Table2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { TruncationNote } from '@/components/ui/TruncationNote';
import { FolioHeader } from '@/components/FolioHeader';
import { homePath } from '@/components/shell/nav-items';
import { CoChip } from '@/components/ui/CoChip';
import { Kpi, KpiRow } from '@/components/ui/Kpi';
import { LabeledCombobox, LabeledSelect } from '@/components/referential/fields';
import { Modal } from '@/components/ui/Modal';
import { Table, Column } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { Tag } from '@/components/ui/Tag';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { fetchAllPages } from '@/lib/paginate';
import { apiGet, apiPath, apiPost, apiPut } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { AGENCY_ROLE, isCompanyRole } from '@/lib/auth/roles';
import { agencyOptionLabel, useCompanyAgencies } from '@/lib/company-agencies';
import { companyDisplayLabel } from '@/lib/company-label';
import { buildCsv, downloadCsv } from '@/lib/csv';
import { describeApiError } from '@/lib/error-message';
import { PASSWORD_MIN_LENGTH, USER_EMAIL, isValidLogin, suggestLogin } from '@/lib/account-form';
import { CompanyListItem, Paginated, PlaceUser } from '@/lib/types';
import { CostsTab } from './CostsTab';
import { roleLabel } from './privileges';
import { OrgCell, UserDetailChange, UserDetailModal } from './UserDetailModal';

/** SEC-44 : `companyId` d'un utilisateur est un CODE compagnie (même espace que `Claim.company`), pas un identifiant. */
const USER_COMPANY_CODE = /^[A-Z0-9][A-Z0-9_-]{1,15}$/;

const PAGE_SIZE = 6; // pagination fixe 6/p — A.5

type ParamsTab = 'users' | 'costs';

function statusTone(active: boolean) {
  return active ? ('ok' as const) : ('warn' as const);
}

export default function ParamsPage() {
  const { t } = useI18n();
  const { me, isLoading, hasPrivilege } = useAuth();
  const router = useRouter();
  const { toast } = useToast();
  const [tab, setTab] = useState<ParamsTab>('users');

  // SEC-38 : décision prise sur l'identité réelle (`GET /me`), jamais avant
  // qu'elle soit connue ; le backend refuse de toute façon (403) chaque
  // appel /admin/* sans le privilège.
  //
  // Réservé au super administrateur : un profil compagnie (ou tout profil
  // sans le privilège `admin`) est renvoyé vers son propre espace avec un
  // message explicite, au lieu de rester sur une bannière d'erreur (les
  // requêtes /admin/* seraient toutes 403). L'effet est déclaré avant tout
  // retour conditionnel (règles des hooks).
  //
  // Q3, avis expert 30/11 : l'onglet « Rôles & privilèges » disparaît (rôles prédéfinis) — la Supervision
  // (AUDITEUR_CSA, sans `admin`) consulte la liste des comptes en lecture seule ; les autres onglets lui restent fermés.
  const canAdmin = hasPrivilege('admin');
  const auditorReadOnly = !!me && !canAdmin && me.role === 'AUDITEUR_CSA';
  // Retours « Paramétrage » 23/11 : un compte de compagnie qui détient « Création de compte »
  // (`accountCreate`) voit les comptes de SA compagnie et en crée — rien d'autre.
  const accountManager = !!me && !canAdmin && !auditorReadOnly && isCompanyRole(me.role) && hasPrivilege('accountCreate');
  const forbidden = !!me && !canAdmin && !auditorReadOnly && !accountManager;
  const activeTab: ParamsTab = auditorReadOnly || accountManager ? 'users' : tab;
  useEffect(() => {
    if (forbidden) {
      toast(t('params.forbidden.redirect'), 'warn');
      router.replace(homePath(isCompanyRole(me?.role) || !!me?.company, hasPrivilege, me?.role));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forbidden]);

  if (isLoading && !me) {
    return (
      <>
        <FolioHeader title={t('params.title')} />
        <p>{t('common.loading')}</p>
      </>
    );
  }

  if (forbidden) {
    return (
      <>
        <FolioHeader title={t('params.title')} />
        <div className="note warn" role="alert">
          <div>
            <strong style={{ display: 'block', marginBottom: 4 }}>{t('params.forbidden.title')}</strong>
            <span>{t('params.forbidden.redirect')}</span>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="pa">
      {/* Retour client 30/11 : pour la compagnie et l'agence, l'écran s'appelle « Utilisateurs » (seul paramètre), sans
          onglets ; Q3 (avis expert 30/11) : de même pour la Supervision, en lecture seule. */}
      <FolioHeader title={accountManager || auditorReadOnly ? t('nav.users') : t('params.title')} />

      {accountManager || auditorReadOnly ? null : (
        <Tabs
          items={[
            { key: 'users', label: t('params.tab.users') },
            { key: 'costs', label: t('params.tab.costs') },
          ]}
          activeKey={activeTab}
          onChange={(k) => setTab(k as ParamsTab)}
        />
      )}

      {activeTab === 'users' ? <UsersTab manager={accountManager} readOnly={auditorReadOnly} /> : <CostsTab />}
    </div>
  );
}

/* ===================== Utilisateurs & accès ===================== */

type UserScope = 'TOUS' | 'PLACE' | 'COMPAGNIE';

/**
 * `manager` (retours « Paramétrage » 23/11) : gestionnaire de comptes d'une compagnie (`accountCreate`, sans
 * `admin`) — comptes de sa compagnie ; le correspondant (siège) crée « Compagnie » et « Agence » et restreint ses
 * comptes ; un gestionnaire rattaché à une agence ne crée que des comptes « Agence ».
 * `readOnly` (Q3, avis expert 30/11) : Supervision (AUDITEUR_CSA) — liste seule, sans création, modification,
 * suspension ni export.
 * Q3 : rôles prédéfinis — profils créables et privilèges fixes de chaque rôle lus sur `GET /admin/users/profiles`
 * (sans TRESORIER) ; aucune dérogation de privilège.
 */
type UserProfilesResponse = { roles: string[]; privileges: string[]; matrix: Record<string, string[]>; grantable: string[]; derogations: boolean; manage?: boolean };

function UsersTab({ manager = false, readOnly = false }: { manager?: boolean; readOnly?: boolean }) {
  const { t } = useI18n();
  const { me } = useAuth();
  // SEC-38 : un rôle compagnie ne peut proposer que SA compagnie.
  const lockedCompany = isCompanyRole(me?.role) ? me?.company ?? '' : undefined;
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  // Séparation des comptes : la place (Admin FinLab/UAR, Commission, Supervision) / les compagnies (Compagnie, Agence).
  const [scope, setScope] = useState<UserScope>('TOUS');
  const [selected, setSelected] = useState<PlaceUser | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [showEmail, setShowEmail] = useState(false);
  // Retours 22/11 : identifiant de connexion (nom d'utilisateur ou e-mail) et mot de passe provisoire.
  // Incident 24/11 : l'e-mail est obligatoire (exigé par le profil Keycloak — sinon écran « Update Account
  // Information » à la première connexion) ; le nom d'utilisateur devient facultatif.
  // Retour client 24/11 (convention IDA : confrontation par les agences) : un gestionnaire de comptes de
  // compagnie ne crée que des comptes `AGENCE` (403/400 sinon côté API) — le rôle est imposé.
  // Profils prédéfinis, client 30/11 (« Commission UAR ») : les membres appartiennent à l'UAR — plus de compagnie
  // représentée à la création ; la compagnie d'origine (déport) se règle, si besoin, dans la fiche du compte.
  const emptyForm = { name: '', email: '', login: '', password: '', role: manager ? AGENCY_ROLE : '', companyId: '', agencyCode: '' };
  const [form, setForm] = useState(emptyForm);

  // Rôle compagnie : code compagnie obligatoire (400 sinon) ; rôle place : aucune compagnie rattachée.
  const formCompanyRole = isCompanyRole(form.role);
  const formCompany = lockedCompany ?? form.companyId;
  // Retour client 24/11 : un compte AGENCE est toujours rattaché à une agence (agence obligatoire).
  const agencyRequired = form.role === AGENCY_ROLE;
  const createValid =
    !!form.name.trim() &&
    USER_EMAIL.test(form.email.trim()) &&
    form.password.length >= PASSWORD_MIN_LENGTH &&
    // Retour client 30/11 : nom d'utilisateur obligatoire.
    !!form.login.trim() &&
    isValidLogin(form.login) &&
    !!form.role &&
    (formCompanyRole ? USER_COMPANY_CODE.test(formCompany) : true) &&
    (agencyRequired ? !!form.agencyCode : true);

  // Retour client 2026-11-16 : un compte de compagnie peut être rattaché à une agence (compte « Agence »).
  const formAgencies = useCompanyAgencies(formCompanyRole ? formCompany : undefined, createOpen);

  const companiesQuery = useQuery({
    queryKey: ['referential', 'companies', 'user-picker'],
    queryFn: () => apiGet<Paginated<CompanyListItem>>('/referential/companies', { page: 1, pageSize: 100 }),
    enabled: createOpen && formCompanyRole && lockedCompany === undefined,
  });

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', scope, page],
    queryFn: () => apiGet<Paginated<PlaceUser>>('/admin/users', { page, pageSize: PAGE_SIZE, ...(scope === 'TOUS' ? {} : { scope }) }),
  });

  // KPIs (4 tuiles, capture de référence) : pas d'agrégat dédié côté API —
  // un second appel pleine page sert uniquement au décompte actif/suspendu
  // (et à l'export CSV), jamais affiché tel quel comme liste (même idiome que
  // `casesAllQuery` de `/fraude`, B.11 : la liste affichée reste la page
  // courante, paginée serveur).
  const usersAllQuery = useQuery({
    queryKey: ['admin', 'users', 'all'],
    // SEC-13 : pages successives de 100 (plafond `FETCH_ALL_MAX_ITEMS`).
    queryFn: () => fetchAllPages<PlaceUser>('/admin/users'),
  });

  // Q3, avis expert 30/11 : profils créables (rôles prédéfinis) — place et gestionnaire de compagnie ; pas la Supervision.
  const profilesQuery = useQuery({
    queryKey: ['admin', 'users', 'profiles'],
    queryFn: () => apiGet<UserProfilesResponse>('/admin/users/profiles'),
    enabled: !readOnly,
  });
  const profiles = profilesQuery.data;
  /** Clic sur une ligne : fenêtre de détail de la place seulement. */
  const canOpenDetail = !manager && !readOnly;
  const canEditAccounts = !readOnly && (!manager || !!profiles?.manage);
  // Retour client 01/12 : le correspondant ouvre aussi la fenêtre de modification (« Modifier ») des comptes qu'il
  // gère (ses comptes « Agence » : nom, e-mail, mot de passe, « Actif », coordonnées de l'agence).
  const canEditDetail = canEditAccounts;
  /** Revue 30/11 : un autre compte qui gère des comptes (« Création de compte », fixé par son rôle) relève de la place (403 COMPTE_GESTIONNAIRE). */
  const editableRow = (r: PlaceUser) => {
    if (!manager || r.self) return true;
    return !(profiles?.matrix[r.role] ?? []).includes('accountCreate');
  };

  const kpis = useMemo(() => {
    const allUsers = usersAllQuery.data?.items ?? [];
    return {
      total: usersAllQuery.data?.total ?? usersQuery.data?.total ?? 0,
      active: allUsers.filter((u) => u.active).length,
      suspended: allUsers.filter((u) => !u.active).length,
      roles: profiles?.roles.length ?? 0,
      place: allUsers.filter((u) => !isCompanyRole(u.role)).length,
      companies: allUsers.filter((u) => isCompanyRole(u.role)).length,
    };
  }, [usersAllQuery.data, usersQuery.data, profiles]);

  const createMutation = useMutation({
    mutationFn: (body: Partial<PlaceUser> & { login?: string; password?: string }) => apiPost<PlaceUser>('/admin/users', body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      toast(t('params.users.toast.created'), 'ok');
      setCreateOpen(false);
      setForm(emptyForm);
    },
    // 400 ROLE_FUSIONNE / ROLE_NON_PROPOSE, 400 (compagnie manquante ou invalide) : message traduit / du backend.
    onError: (err: unknown) => toast(describeApiError(err, t, t('params.users.toast.error')), 'ko'),
  });

  // Confirmation avant de suspendre un compte (depuis la ligne ou depuis la fenêtre de détail).
  const [confirm, setConfirm] = useState<{ kind: 'suspend'; user: PlaceUser } | { kind: 'save'; change: UserDetailChange } | null>(null);

  /**
   * Retour client 01/12 : la fenêtre envoie les champs modifiés du compte (`PUT /admin/users/:id`), puis, s'il y en
   * a, les coordonnées de l'agence d'un compte « Agence » par le chemin habituel des agences
   * (`PUT /referential/agencies/:id`, mêmes droits : la place, ou le correspondant pour ses agences).
   */
  const updateMutation = useMutation({
    mutationFn: async (change: UserDetailChange) => {
      const id = selected!.id;
      // Avis expert 01/12 : mutation d'un compte « Agence » vers une autre agence (ses sessions sont fermées par le serveur).
      const transferredTo = change.body.agencyCode && selected?.agencyCode && change.body.agencyCode !== selected.agencyCode ? change.body.agencyCode : undefined;
      if (Object.keys(change.body).length > 0) await apiPut<PlaceUser>(apiPath`/admin/users/${id}`, change.body);
      if (change.agency) {
        try {
          await apiPut(apiPath`/referential/agencies/${change.agency.id}`, change.agency.body);
        } catch (err) {
          // Le compte est déjà enregistré : l'échec de l'agence est signalé à part.
          return { agencyCode: change.agency.code, agencyError: err, transferredTo };
        }
      }
      return { agencyCode: change.agency?.code, agencyError: undefined as unknown, transferredTo };
    },
    onSuccess: ({ agencyCode, agencyError, transferredTo }) => {
      if (transferredTo) toast(t('params.users.detail.transferred').replace('{code}', transferredTo), 'ok');
      setSelected(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      if (agencyCode) {
        void queryClient.invalidateQueries({ queryKey: ['referential', 'agencies'] });
        void queryClient.invalidateQueries({ queryKey: ['stats', 'agencies'] });
      }
      if (agencyError) toast(describeApiError(agencyError, t, t('params.users.detail.agencySaveError')), 'ko');
      else if (!transferredTo) toast(agencyCode ? t('params.users.detail.savedWithAgency').replace('{code}', agencyCode) : t('params.users.detail.saved'), 'ok');
    },
    onError: (err: unknown) => toast(describeApiError(err, t, t('params.users.detail.saveError')), 'ko'),
  });

  // Bascule actif/suspendu directement depuis la ligne (capture de
  // référence : bouton "Suspendre"/"Activer" dans le tableau, pas besoin
  // d'ouvrir la modale) — même mutation PUT que la fiche détail, mais
  // déclenchée avec l'utilisateur de la ligne plutôt que `selected`.
  const toggleActiveMutation = useMutation({
    mutationFn: (user: PlaceUser) => apiPut<PlaceUser>(apiPath`/admin/users/${user.id}`, { active: !user.active }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      toast(t('params.users.toast.toggled'), 'ok');
    },
    onError: (err: unknown) => toast(describeApiError(err, t, t('params.users.toast.error')), 'ko'),
  });

  const pageRows = usersQuery.data?.items ?? [];
  // Retour client 30/11 : profils fournis par le serveur (« Agence » seul pour un gestionnaire d'agence).
  const roles = profiles?.roles ?? (manager ? [AGENCY_ROLE] : []);

  /** Suspendre passe par la confirmation ; le reste s'enregistre directement. */
  function saveDetail(change: UserDetailChange, suspend: boolean) {
    if (suspend) setConfirm({ kind: 'save', change });
    else updateMutation.mutate(change);
  }

  // Export CSV (« Export » de la maquette) — généré côté front depuis les
  // utilisateurs RÉELLEMENT chargés (aucun endpoint d'export côté API, même
  // convention que `/monitoring`) ; SEC-39 : échappement + neutralisation
  // des formules dans `buildCsv`.
  function exportUsers() {
    const users = usersAllQuery.data?.items ?? pageRows;
    const header = [t('params.users.col.name'), t('params.users.col.email'), t('params.users.col.role'), t('params.users.col.company'), t('params.users.col.status')];
    const rows = users.map((u) => [u.name, u.email ?? u.username ?? '', roleLabel(t, u.role), u.companyId ?? '', u.active ? t('params.users.status.active') : t('params.users.status.suspended')]);
    downloadCsv(`utilisateurs-${new Date().toISOString().slice(0, 10)}.csv`, buildCsv(header, rows));
  }

  const columns: Column<PlaceUser>[] = [
    { key: 'name', header: t('params.users.col.name'), render: (r) => <span className="pa-strong">{r.name}</span> },
    ...(showEmail ? [{ key: 'email', header: t('params.users.col.email'), render: (r: PlaceUser) => <span className="mono">{r.email ?? r.username ?? ''}</span> }] : []),
    // Retour client 30/11 : colonne « Agence » (nom de l'agence), code agence dans sa propre colonne ; la compagnie
    // n'est affichée qu'à la place (une compagnie ou une agence ne voit que les siens).
    { key: 'org', header: t('params.users.col.org'), render: (r) => <OrgCell user={r} /> },
    { key: 'agencyCode', header: t('params.users.col.agencyCode'), render: (r) => (r.agencyCode ? <span className="mono">{r.agencyCode}</span> : null) },
    { key: 'role', header: t('params.users.col.role'), render: (r) => <span className="pa-role">{roleLabel(t, r.role)}</span> },
    ...(manager ? [] : [{ key: 'company', header: t('params.users.col.company'), render: (r: PlaceUser) => (r.companyId ? <CoChip code={r.companyId} /> : null) }]),
    {
      key: 'status',
      header: t('params.users.col.status'),
      render: (r) => <Tag tone={statusTone(r.active)}>{r.active ? t('params.users.status.active') : t('params.users.status.suspended')}</Tag>,
    },
    ...(!canEditAccounts ? [] : [{
      key: 'actions',
      header: '',
      render: (r: PlaceUser) => !editableRow(r) ? (
        <span className="pa-hint">{t('params.users.manager.peerLocked')}</span>
      ) : (
        <div className="pa-row-actions">
          {canEditDetail ? (
            // Retour client 01/12 : le correspondant ne modifie pas son propre compte ici (bouton grisé, colonnes alignées).
            <button
              type="button"
              className="pa-act"
              disabled={manager && !!r.self}
              title={manager && r.self ? t('params.users.action.edit.selfLocked') : undefined}
              onClick={(e) => {
                e.stopPropagation();
                setSelected(r);
              }}
            >
              <Settings size={14} aria-hidden="true" />
              {t('params.users.action.edit')}
            </button>
          ) : null}
          <button
            type="button"
            className={r.active ? 'pa-act ko' : 'pa-act ok'}
            // Incident 2026-11-23 : on ne suspend pas son propre compte (le serveur refuse, 409 COMPTE_PERSONNEL).
            disabled={toggleActiveMutation.isPending || (r.self && r.active)}
            title={r.self && r.active ? t('params.users.self.locked') : undefined}
            onClick={(e) => {
              e.stopPropagation();
              // Retours « Paramétrage » 23/11 : confirmation avant de suspendre (réactiver se fait directement).
              if (r.active) setConfirm({ kind: 'suspend', user: r });
              else toggleActiveMutation.mutate(r);
            }}
          >
            {r.active ? <Lock size={14} aria-hidden="true" /> : <LockOpen size={14} aria-hidden="true" />}
            {r.active ? t('params.users.action.suspend') : t('params.users.action.activate')}
          </button>
        </div>
      ),
    }]),
  ];

  return (
    <div className={showEmail ? 'pa-users pa-users--email' : 'pa-users'}>
      <KpiRow>
        <Kpi value={kpis.total} label={t('params.users.kpi.total')} />
        <Kpi value={kpis.active} label={t('params.users.kpi.active')} />
        <Kpi value={kpis.suspended} label={t('params.users.kpi.suspended')} />
        {manager || readOnly ? null : <Kpi value={kpis.roles} label={t('params.users.kpi.roles')} />}
      </KpiRow>
      <TruncationNote truncated={usersAllQuery.data?.truncated} shown={usersAllQuery.data?.items.length ?? 0} total={usersAllQuery.data?.total ?? 0} />
      {readOnly ? (
        <p className="note warn" role="note">
          <span>{t('params.users.readOnly')}</span>
        </p>
      ) : null}

      <div className="sheet">
        <div className="sheet-head">
          <span>{t('params.users.title')}</span>
          <div className="pa-head-actions">
            {readOnly ? null : (
              <>
                <button type="button" className="btn-primary" onClick={() => setCreateOpen(true)}>
                  <Plus size={16} aria-hidden="true" />
                  {t('params.users.create')}
                </button>
                <button type="button" className="btn-outline" onClick={exportUsers} disabled={usersQuery.isLoading} title={t('common.exportExcel.note')}>
                  <Table2 size={16} aria-hidden="true" />
                  {t('params.export')}
                </button>
              </>
            )}
            <button
              type="button"
              className="pa-eye"
              aria-pressed={showEmail}
              aria-label={showEmail ? t('params.users.hideEmail') : t('params.users.showEmail')}
              title={showEmail ? t('params.users.hideEmail') : t('params.users.showEmail')}
              onClick={() => setShowEmail((v) => !v)}
            >
              {showEmail ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
            </button>
          </div>
        </div>
        {manager ? null : (
        <div className="pa-scope">
          <Tabs
            items={[
              { key: 'TOUS', label: t('params.users.scope.all'), count: kpis.total },
              { key: 'PLACE', label: t('params.users.scope.place'), count: kpis.place },
              { key: 'COMPAGNIE', label: t('params.users.scope.companies'), count: kpis.companies },
            ]}
            activeKey={scope}
            onChange={(k) => {
              setScope(k as UserScope);
              setPage(1);
            }}
          />
        </div>
        )}
        <div className="sheet-body flush">
          {usersQuery.isLoading ? (
            <p className="pad">{t('common.loading')}</p>
          ) : usersQuery.error ? (
            <div className="note ko pa-pad-note" role="alert">
              <span>{t('common.error')}</span>
              <button type="button" onClick={() => usersQuery.refetch()}>
                {t('common.retry')}
              </button>
            </div>
          ) : (
            <Table columns={columns} rows={pageRows} page={page} total={usersQuery.data?.total ?? 0} pageSize={PAGE_SIZE} onPageChange={setPage} onRowClick={canOpenDetail ? setSelected : undefined} getRowKey={(r) => r.id} />
          )}
        </div>

        {selected ? (
          <UserDetailModal
            key={selected.id}
            user={selected}
            mode={manager ? 'manager' : 'place'}
            roles={roles}
            saving={updateMutation.isPending}
            onClose={() => setSelected(null)}
            onSave={saveDetail}
          />
        ) : null}

        <Modal
          open={!!confirm}
          title={t('params.users.confirm.title')}
          onClose={() => setConfirm(null)}
          dismissOnBackdrop={false}
          footer={
            <>
              <button type="button" className="btn-soft" onClick={() => setConfirm(null)}>
                {t('params.users.confirm.cancel')}
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={toggleActiveMutation.isPending || updateMutation.isPending}
                onClick={() => {
                  if (!confirm) return;
                  if (confirm.kind === 'suspend') toggleActiveMutation.mutate(confirm.user);
                  else updateMutation.mutate(confirm.change);
                  setConfirm(null);
                }}
              >
                {t('params.users.confirm.ok')}
              </button>
            </>
          }
        >
          {confirm ? <p>{t('params.users.confirm.suspend').replace('{name}', confirm.kind === 'suspend' ? confirm.user.name : selected?.name ?? '')}</p> : null}
        </Modal>

        <Modal
          open={createOpen}
          title={t('params.users.create.title')}
          onClose={() => setCreateOpen(false)}
          footer={
            <button
              type="button"
              className="btn-primary"
              disabled={createMutation.isPending || !createValid}
              onClick={() =>
                createMutation.mutate({
                  name: form.name.trim(),
                  email: form.email.trim(),
                  ...(form.login.trim() ? { login: form.login.trim() } : {}),
                  password: form.password,
                  role: form.role,
                  companyId: lockedCompany ?? (formCompanyRole ? form.companyId : undefined),
                  ...(formCompanyRole && form.agencyCode ? { agencyCode: form.agencyCode } : {}),
                })
              }
            >
              {t('params.users.field.submit')}
            </button>
          }
        >
          <div className="pa-form">
            <LabeledInput label={t('params.users.field.name')} value={form.name} onChange={(v) => setForm((f) => ({ ...f, name: v }))} />
            <LabeledInput label={t('params.users.field.email')} value={form.email} onChange={(v) => setForm((f) => ({ ...f, email: v }))} type="email" />
            <LabeledInput label={t('params.users.field.login')} value={form.login} onChange={(v) => setForm((f) => ({ ...f, login: v }))} />
            {/* Retour client 30/11 : règle du nom d'utilisateur annoncée et contrôlée avant l'envoi (le serveur refusait « terga dounia »). */}
            {isValidLogin(form.login) ? (
              <p className="pa-hint">{t('params.users.field.login.hint')}</p>
            ) : (
              <p className="pa-hint pa-hint-error" role="alert">
                {t('params.users.field.login.invalid')}{' '}
                {suggestLogin(form.login) ? (
                  <button type="button" className="btn-link" onClick={() => setForm((f) => ({ ...f, login: suggestLogin(f.login) }))}>
                    {t('params.users.field.login.suggest').replace('{login}', suggestLogin(form.login))}
                  </button>
                ) : null}
              </p>
            )}
            <LabeledInput label={t('params.users.field.password')} value={form.password} onChange={(v) => setForm((f) => ({ ...f, password: v }))} type="password" />
            <p className="pa-hint">{t('params.users.field.password.hint')}</p>
            <label className="pa-field">
              {t('params.users.field.role')}
              <select value={form.role} disabled={manager && roles.length <= 1} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value, agencyCode: '' }))}>
                {manager ? null : <option value="">{t('common.choose')}</option>}
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {roleLabel(t, r)}
                  </option>
                ))}
              </select>
            </label>
            {lockedCompany !== undefined ? (
              <LabeledInput label={t('params.users.field.companyRequired')} value={lockedCompany} disabled onChange={() => undefined} />
            ) : formCompanyRole ? (
              <LabeledSelect
                label={t('params.users.field.companyRequired')}
                value={form.companyId}
                required
                disabled={companiesQuery.isLoading}
                onChange={(v) => setForm((f) => ({ ...f, companyId: v, agencyCode: '' }))}
                options={[{ value: '', label: t('common.choose') }, ...(companiesQuery.data?.items ?? []).map((c) => ({ value: c.code, label: companyDisplayLabel(c.code, c.name) }))]}
              />
            ) : form.role ? (
              <p className="pa-hint">{t('params.users.field.placeNoCompany')}</p>
            ) : null}
            {formCompanyRole && formCompany ? (
              <>
                {/* Retour client 26/11 : agence cherchable (nom, code, wilaya) — une compagnie peut en compter des centaines. */}
                <LabeledCombobox
                  id="pa-user-agency"
                  label={agencyRequired ? t('params.users.field.agencyRequired') : t('params.users.field.agency')}
                  value={form.agencyCode}
                  required={agencyRequired}
                  disabled={formAgencies.isLoading}
                  loading={formAgencies.isLoading}
                  loadingLabel={t('common.loading')}
                  onChange={(v) => setForm((f) => ({ ...f, agencyCode: v }))}
                  // Compte AGENCE : pas de compte « Compagnie » possible — une agence doit être choisie.
                  noneLabel={agencyRequired ? undefined : t('params.users.field.agency.none')}
                  placeholder={t('params.users.field.agency.search')}
                  emptyLabel={t('params.users.field.agency.searchEmpty')}
                  options={(formAgencies.data ?? []).map((a) => ({
                    id: a.code,
                    label: agencyOptionLabel(a),
                    searchText: [a.code, a.name, a.wilayaCode ?? ''].join(' '),
                  }))}
                />
                {agencyRequired && formAgencies.isSuccess && formAgencies.data.length === 0 ? (
                  <p className="pa-hint" role="status">{t('params.users.field.agency.noAgencies')}</p>
                ) : null}
                <p className="pa-hint">{agencyRequired ? t('params.users.field.agency.agenceHint') : t('params.users.field.agency.hint')}</p>
              </>
            ) : null}
          </div>
        </Modal>
      </div>
    </div>
  );
}

function LabeledInput({ label, value, onChange, type = 'text', disabled = false }: { label: string; value: string; onChange: (v: string) => void; type?: string; disabled?: boolean }) {
  return (
    <label className="pa-field">
      {label}
      <input type={type} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
