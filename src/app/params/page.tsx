'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, LockOpen, Plus, Settings, Table2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { TruncationNote } from '@/components/ui/TruncationNote';
import { FolioHeader } from '@/components/FolioHeader';
import { homePath } from '@/components/shell/nav-items';
import { CoChip } from '@/components/ui/CoChip';
import { Kpi, KpiRow } from '@/components/ui/Kpi';
import { Modal } from '@/components/ui/Modal';
import { Table, Column } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { Tag } from '@/components/ui/Tag';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { fetchAllPages } from '@/lib/paginate';
import { apiGet, apiPath, apiPut } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { AGENCY_ROLE, isCompanyRole } from '@/lib/auth/roles';
import { buildCsv, downloadCsv } from '@/lib/csv';
import { describeApiError } from '@/lib/error-message';
import { Paginated, PlaceUser } from '@/lib/types';
import { CostsTab } from './CostsTab';
import { roleLabel } from './privileges';
import { CreateUserDialog } from './CreateUserDialog';
import { UserDetailChange, UserDetailModal } from './UserDetailModal';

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
type UserProfilesResponse = {
  roles: string[];
  privileges: string[];
  matrix: Record<string, string[]>;
  grantable: string[];
  derogations: boolean;
  manage?: boolean;
};

function UsersTab({ manager = false, readOnly = false }: { manager?: boolean; readOnly?: boolean }) {
  const { t } = useI18n();
  const { me } = useAuth();
  // SEC-38 : un rôle compagnie ne peut proposer que SA compagnie.
  const lockedCompany = isCompanyRole(me?.role) ? (me?.company ?? '') : undefined;
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  // Séparation des comptes : la place (Admin FinLab/UAR, Commission, Supervision) / les compagnies (Compagnie, Agence).
  const [scope, setScope] = useState<UserScope>('TOUS');
  const [selected, setSelected] = useState<PlaceUser | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', scope, page],
    queryFn: () =>
      apiGet<Paginated<PlaceUser>>('/admin/users', {
        page,
        pageSize: PAGE_SIZE,
        ...(scope === 'TOUS' ? {} : { scope }),
      }),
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

  // Confirmation avant de suspendre un compte (depuis la ligne ou depuis la fenêtre de détail).
  const [confirm, setConfirm] = useState<{ kind: 'suspend'; user: PlaceUser } | { kind: 'save'; change: UserDetailChange } | null>(null);

  /** La fenêtre envoie les champs modifiés du compte (`PUT /admin/users/:id`) ; les coordonnées d'une agence se modifient depuis sa fiche. */
  const updateMutation = useMutation({
    mutationFn: async (change: UserDetailChange) => {
      const id = selected!.id;
      // Avis expert 01/12 : mutation d'un compte « Agence » vers une autre agence (ses sessions sont fermées par le serveur).
      const transferredTo = change.body.agencyCode && selected?.agencyCode && change.body.agencyCode !== selected.agencyCode ? change.body.agencyCode : undefined;
      if (Object.keys(change.body).length > 0) await apiPut<PlaceUser>(apiPath`/admin/users/${id}`, change.body);
      return { transferredTo };
    },
    onSuccess: ({ transferredTo }) => {
      setSelected(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      toast(transferredTo ? t('params.users.detail.transferred').replace('{code}', transferredTo) : t('params.users.detail.saved'), 'ok');
    },
    onError: (err: unknown) => toast(describeApiError(err, t, t('params.users.detail.saveError')), 'ko'),
  });

  // Bascule actif/suspendu directement depuis la ligne (capture de
  // référence : bouton "Suspendre"/"Activer" dans le tableau, pas besoin
  // d'ouvrir la modale) — même mutation PUT que la fiche détail, mais
  // déclenchée avec l'utilisateur de la ligne plutôt que `selected`.
  const toggleActiveMutation = useMutation({
    mutationFn: (user: PlaceUser) =>
      apiPut<PlaceUser>(apiPath`/admin/users/${user.id}`, {
        active: !user.active,
      }),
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
    // Typographie des tableaux de la « Synthèse mensuelle » : nom en 14/600, identifiant et code en mono 12, texte secondaire en ink-2.
    {
      key: 'name',
      header: t('params.users.col.name'),
      render: (r) => <span className="pa-user-name">{r.name}</span>,
    },
    {
      key: 'email',
      header: t('params.users.col.email'),
      render: (r) => <span className="mono pa-muted">{r.email ?? r.username ?? ''}</span>,
    },
    // La compagnie n'est affichée qu'à la place (une compagnie ou une agence ne voit que les siens).
    // Code du rattachement : l'agence d'un compte « Agence », sinon la compagnie (compte du siège) ; rien pour la place.
    {
      key: 'code',
      header: t('params.users.col.code'),
      render: (r) => {
        const code = r.agencyCode ?? r.companyId;
        return code ? <span className="mono pa-code">{code}</span> : null;
      },
    },
    {
      key: 'role',
      header: t('params.users.col.role'),
      render: (r) => <span className="pa-role">{roleLabel(t, r.role)}</span>,
    },
    ...(manager
      ? []
      : [
          {
            key: 'company',
            header: t('params.users.col.company'),
            render: (r: PlaceUser) => (r.companyId ? <CoChip code={r.companyId} /> : null),
          },
        ]),
    {
      key: 'status',
      header: t('params.users.col.status'),
      render: (r) => <Tag tone={statusTone(r.active)}>{r.active ? t('params.users.status.active') : t('params.users.status.suspended')}</Tag>,
    },
    ...(!canEditAccounts
      ? []
      : [
          {
            key: 'actions',
            header: '',
            render: (r: PlaceUser) =>
              !editableRow(r) ? (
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
          },
        ]),
  ];

  return (
    <div className="pa-users">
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
          </div>
        </div>
        {manager ? null : (
          <div className="pa-scope">
            <Tabs
              items={[
                {
                  key: 'TOUS',
                  label: t('params.users.scope.all'),
                  count: kpis.total,
                },
                {
                  key: 'PLACE',
                  label: t('params.users.scope.place'),
                  count: kpis.place,
                },
                {
                  key: 'COMPAGNIE',
                  label: t('params.users.scope.companies'),
                  count: kpis.companies,
                },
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
            <Table
              columns={columns}
              rows={pageRows}
              page={page}
              total={usersQuery.data?.total ?? 0}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
              onRowClick={canOpenDetail ? setSelected : undefined}
              getRowKey={(r) => r.id}
            />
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
          {confirm ? <p>{t('params.users.confirm.suspend').replace('{name}', confirm.kind === 'suspend' ? confirm.user.name : (selected?.name ?? ''))}</p> : null}
        </Modal>

        <CreateUserDialog open={createOpen} roles={roles} manager={manager} lockedCompany={lockedCompany} onClose={() => setCreateOpen(false)} />
      </div>
    </div>
  );
}
