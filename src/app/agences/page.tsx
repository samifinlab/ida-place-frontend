'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Building2, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { FolioHeader } from '@/components/FolioHeader';
import { AgencyDialog, AgencyDialogTarget } from '@/components/referential/AgencyDialog';
import { DeleteAgencyDialog } from '@/components/referential/DeleteAgencyDialog';
import { homePath } from '@/components/shell/nav-items';
import { agencyStatusTone } from '@/components/agences/agency-ui';
import { EmptyState } from '@/components/ui/EmptyState';
import { Kpi, KpiRow } from '@/components/ui/Kpi';
import { SearchField } from '@/components/ui/SearchField';
import { Tag } from '@/components/ui/Tag';
import { hasTextSelection } from '@/components/ui/Table';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { agencyDossiersHref, agencyFicheHref, NO_AGENCY } from '@/lib/agency-links';
import { apiGet } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { isAgencyScoped } from '@/lib/auth/roles';
import { isCompanyActor } from '@/lib/recours-actions';
import { CoChip } from '@/components/ui/CoChip';
import { CompanySelectField } from '@/components/ui/form';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { AgencyActivity, AgencyStatsResponse, AgencyView, CompanyListItem, Paginated } from '@/lib/types';
import { useWilayaNames, wilayaLabel } from '@/lib/wilaya-names';

/** Pagination fixe (vidéo du client 29/11 : « 1-6 sur 12 · Page 1 / 2 »), comme le tableau transverse (A.5). */
const PAGE_SIZE = 6;

/** Libellé traduit, repli sur la valeur brute (statut ou type inconnu de l'écran). */
function labelOr(t: (k: TranslationKey) => string, key: string, raw: string): string {
  const label = t(key as TranslationKey);
  return label === key ? raw : label;
}

function int(n: number, locale: string): string {
  return n.toLocaleString(locale);
}

/** Recherche insensible à la casse et aux accents (« setif » trouve « Sétif »). */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * Écran « Mes agences » (retour client 24/11, refonte d'après la vidéo prototype du 29/11). Supervision d'une
 * compagnie (correspondant IDA, trésorier) : tuiles de synthèse, liste filtrable (code ou nom, wilaya, statut)
 * et paginée des agences (`GET /stats/agencies`) ; une ligne ouvre la fiche de l'agence (`/agences/[code]`),
 * à la souris comme au clavier (Entrée, Espace). Les dossiers antérieurs sans agence restent accessibles sous
 * la liste. La place y choisit la compagnie (`?company=` obligatoire côté API). Un compte « Agence » ne voit
 * que sa propre agence : lien vers sa fiche. Affichage seulement : le backend reste seul juge du périmètre.
 */
export default function AgencesPage() {
  const { t, locale } = useI18n();
  const { me, isLoading, hasPrivilege } = useAuth();
  const router = useRouter();
  const companyActor = isCompanyActor(me);
  const agencyScoped = isAgencyScoped(me);
  const [placeCompany, setPlaceCompany] = useState('');
  const company = companyActor ? (me?.company ?? '') : placeCompany;
  const [query, setQuery] = useState('');
  const [wilaya, setWilaya] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);

  // Rôle de place : liste des compagnies du référentiel pour choisir celle à superviser.
  const companiesQuery = useQuery({
    queryKey: ['referential', 'companies', 'agencies-picker'],
    queryFn: () => apiGet<Paginated<CompanyListItem>>('/referential/companies', { page: 1, pageSize: 100 }),
    // Retour client 26/11 : aussi pour une compagnie qui crée ses agences (identifiant de SA compagnie pour le formulaire).
    enabled: !!me && (!companyActor || hasPrivilege('refedit')),
  });
  /** Retour client 26/11 : « Créer une agence » depuis « Mes agences » (privilège `refedit`, compagnie verrouillée). */
  const [agencyTarget, setAgencyTarget] = useState<AgencyDialogTarget | null>(null);
  const [deletingAgency, setDeletingAgency] = useState<AgencyView | null>(null);

  const statsQuery = useQuery({
    queryKey: ['stats', 'agencies', companyActor ? 'own' : placeCompany],
    // Rôle de compagnie : sa compagnie, imposée par le jeton (aucun paramètre) ; place : `?company=`.
    queryFn: () => apiGet<AgencyStatsResponse>('/stats/agencies', companyActor ? undefined : { company: placeCompany }),
    enabled: !!me && !agencyScoped && (companyActor || !!placeCompany),
  });
  const wilayaNames = useWilayaNames(!!me && !agencyScoped);

  // Les lignes viennent des statistiques (sans identifiant ni contact) : la fiche du référentiel, retrouvée par son code,
  // donne le contact affiché (mêmes colonnes que l'administration) et l'agence attendue par le formulaire « Modifier ».
  // Rôle de compagnie : le backend limite la liste à sa compagnie (aucun paramètre) ; place : la compagnie choisie.
  const canRefEdit = hasPrivilege('refedit');
  const companyId = (companiesQuery.data?.items ?? []).find((c) => c.code === company)?.id;
  const recordsQuery = useQuery({
    queryKey: ['referential', 'agencies', 'mes-agences', companyActor ? 'own' : (companyId ?? null)],
    queryFn: () => apiGet<Paginated<AgencyView>>('/referential/agencies', { page: 1, pageSize: 100, companyId: companyActor ? undefined : companyId }),
    enabled: !!me && !agencyScoped && (companyActor || !!companyId),
  });
  const recordByCode = useMemo(() => new Map((recordsQuery.data?.items ?? []).map((a) => [a.code, a])), [recordsQuery.data]);

  const data = statsQuery.data;
  const agencies = useMemo(() => [...(data?.agencies ?? [])].sort((a, b) => a.code.localeCompare(b.code)), [data]);
  const kpis = useMemo(() => {
    const sum = (f: (a: AgencyActivity) => number) => agencies.reduce((s, a) => s + f(a), 0);
    return {
      agencies: agencies.length,
      accounts: sum((a) => a.accounts),
      activeAccounts: sum((a) => a.activeAccounts),
      claims: sum((a) => a.claims) + (data?.unassigned.claims ?? 0),
      recoursOpen: sum((a) => a.recoursOpen),
    };
  }, [agencies, data]);

  // Options des filtres : seulement les wilayas et statuts présents (jamais une option qui ne renvoie rien).
  const wilayaOptions = useMemo(() => [...new Set(agencies.map((a) => a.wilaya).filter((w): w is string => !!w))].sort(), [agencies]);
  const statusOptions = useMemo(() => [...new Set(agencies.map((a) => a.status))].sort(), [agencies]);
  const filtered = useMemo(() => {
    const q = fold(query.trim());
    return agencies.filter((a) => (!q || fold(`${a.code} ${a.name}`).includes(q)) && (!wilaya || a.wilaya === wilaya) && (!status || a.status === status));
  }, [agencies, query, wilaya, status]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const pageRows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const filtering = !!(query.trim() || wilaya || status);

  const linkCompany = companyActor ? undefined : company;
  const open = (agency: string) => router.push(agencyFicheHref(agency, linkCompany));
  const title = companyActor ? t('agencies.title') : t('agencies.title.place');
  const setFilter = (apply: () => void) => {
    apply();
    setPage(1);
  };

  if (isLoading && !me) {
    return (
      <>
        <FolioHeader title={title} />
        <p>{t('common.loading')}</p>
      </>
    );
  }

  // Moindre privilège : un compte d'agence ne supervise pas les autres agences, seulement la sienne (sa fiche).
  if (agencyScoped) {
    return (
      <>
        <FolioHeader title={title} />
        <div className="note warn ag-scoped" role="status">
          <span>{t('agencies.agencyScoped')}</span>
          <span className="ag-scoped-links">
            {me?.agency ? (
              <Link href={agencyFicheHref(me.agency)} className="btn-outline">
                {t('agx.agencyScoped.own')}
              </Link>
            ) : null}
            <Link href={homePath(true, hasPrivilege, me?.role)}>{t('placeOnly.goHome')}</Link>
          </span>
        </div>
      </>
    );
  }

  const unassigned = data?.unassigned ?? { claims: 0, claimsEligible: 0 };
  const canCreateAccounts = hasPrivilege('accountCreate') || hasPrivilege('admin');
  const from = filtered.length === 0 ? 0 : (current - 1) * PAGE_SIZE + 1;
  const to = Math.min(current * PAGE_SIZE, filtered.length);

  return (
    <div className="ag-screen">
      <FolioHeader
        title={title}
        subtitle={t('agx.subtitle')}
        actions={
          // Compagnie : bouton en haut à droite (désactivé, avec explication, si sa compagnie manque au référentiel) —
          // sauf quand l'état vide porte déjà l'appel « Créer votre première agence ».
          canRefEdit && (companyId || companyActor) && !(companyActor && data && agencies.length === 0) ? (
            <button
              type="button"
              className="btn-primary"
              disabled={!companyId}
              title={companyId ? undefined : t('agencies.actions.create.noCompany')}
              onClick={() => setAgencyTarget({ mode: 'create' })}
            >
              <Plus size={15} strokeWidth={2} aria-hidden="true" />
              {t('agencies.actions.create')}
            </button>
          ) : null
        }
      />
      <DeleteAgencyDialog agency={deletingAgency} onClose={() => setDeletingAgency(null)} />
      <AgencyDialog
        target={agencyTarget}
        companies={companiesQuery.data?.items ?? []}
        lockedCompanyId={companyActor ? companyId : undefined}
        defaultCompanyId={companyId}
        onClose={() => {
          setAgencyTarget(null);
          void statsQuery.refetch();
        }}
      />

      {!companyActor ? (
        <div className="sheet">
          <div className="sheet-body ag-filters">
            <div className="ag-filter">
              <CompanySelectField
                label={t('agencies.company.label')}
                value={placeCompany}
                disabled={companiesQuery.isLoading}
                onChange={(v) =>
                  setFilter(() => {
                    setPlaceCompany(v);
                    setQuery('');
                    setWilaya('');
                    setStatus('');
                  })
                }
                placeholder={companiesQuery.isLoading ? t('common.loading') : t('agencies.company.choose')}
                options={(companiesQuery.data?.items ?? []).map((c) => ({ value: c.code, code: c.code, name: c.name, color: c.color }))}
              />
            </div>
          </div>
        </div>
      ) : null}

      {!company ? (
        companyActor ? null : (
          <div className="note ag-note" role="status">
            <span>{t('agencies.company.hint')}</span>
          </div>
        )
      ) : statsQuery.isLoading ? (
        <p>{t('common.loading')}</p>
      ) : statsQuery.error || !data ? (
        <div className="note ko" role="alert">
          <span>{t('common.error')}</span>
          <button type="button" onClick={() => statsQuery.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      ) : (
        <>
          {/* Vue compagnie épurée : le tableau seul (ni tuiles, ni encadré d'aide), comme les autres écrans de gestion. */}
          {companyActor ? null : (
            <KpiRow>
              <Kpi value={int(kpis.agencies, locale)} label={t('agencies.kpi.agencies')} />
              <Kpi
                value={int(kpis.accounts, locale)}
                label={t('agx.kpi.accounts')}
                title={t('agx.detail.accounts.count').replace('{active}', int(kpis.activeAccounts, locale)).replace('{total}', int(kpis.accounts, locale))}
              />
              <Kpi value={int(kpis.claims, locale)} label={t('agencies.kpi.claims')} />
              <Kpi value={int(kpis.recoursOpen, locale)} label={t('agencies.kpi.recoursOpen')} />
            </KpiRow>
          )}

          {agencies.length === 0 && companyActor ? (
            <section className="sheet" aria-label={t('agx.table.caption')}>
              <EmptyState
                icon={Building2}
                title={t('agencies.empty.company.title')}
                description={t('agencies.empty.company.body')}
                action={
                  canRefEdit
                    ? {
                        label: t('agencies.empty.cta'),
                        onClick: () => setAgencyTarget({ mode: 'create' }),
                        disabledReason: companyId ? undefined : t('agencies.actions.create.noCompany'),
                      }
                    : undefined
                }
              />
            </section>
          ) : agencies.length === 0 ? (
            <div className="note warn ag-empty" role="status">
              <div>
                <strong>{t('agencies.empty.title')}</strong>
                <span>{t('agencies.empty.body')}</span>
                {canRefEdit || canCreateAccounts ? (
                  <span className="ag-empty-actions">
                    {canRefEdit ? (
                      <Link href="/compagnies-agences" className="btn-outline">
                        {t('agencies.empty.referential')}
                      </Link>
                    ) : null}
                    {canCreateAccounts ? (
                      <Link href="/params" className="btn-outline">
                        {t('agencies.empty.accounts')}
                      </Link>
                    ) : null}
                  </span>
                ) : null}
              </div>
            </div>
          ) : (
            <section className="sheet ag-list" aria-label={t('agx.table.caption')}>
              <div className="ag-toolbar" role="search">
                <SearchField
                  value={query}
                  placeholder={t('agx.search.placeholder')}
                  ariaLabel={t('agx.search.label')}
                  onChange={(v) => setFilter(() => setQuery(v))}
                />
                <SearchSelect
                  ariaLabel={t('agx.filter.wilaya.label')}
                  value={wilaya}
                  onChange={(v) => setFilter(() => setWilaya(v))}
                  emptyLabel={t('agx.filter.wilaya.all')}
                  options={wilayaOptions.map((w) => ({ value: w, label: wilayaLabel(w, wilayaNames) }))}
                />
                <label className="ag-select">
                  <span className="ag-sr">{t('agx.filter.status.label')}</span>
                  <select value={status} onChange={(e) => setFilter(() => setStatus(e.target.value))}>
                    <option value="">{t('agx.filter.status.all')}</option>
                    {statusOptions.map((s) => (
                      <option key={s} value={s}>
                        {labelOr(t, `referential.status.${s}`, s)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="t-wrap">
                <table className="t ag-table">
                  <caption className="ag-sr">{t('agx.table.caption')}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t('referential.agency.col.code')}</th>
                      <th scope="col">{t('referential.agency.col.name')}</th>
                      <th scope="col">{t('referential.agency.col.company')}</th>
                      <th scope="col">{t('referential.agency.col.wilaya')}</th>
                      <th scope="col">{t('referential.agency.col.contact')}</th>
                      <th scope="col">{t('referential.company.status')}</th>
                      {canRefEdit ? <th scope="col">{t('referential.col.actions')}</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.length === 0 ? (
                      <tr>
                        <td colSpan={canRefEdit ? 7 : 6} className="ag-nomatch">
                          <span>{agencies.length === 0 ? t('agencies.empty.title') : t('agx.noMatch')}</span>{' '}
                          {filtering ? (
                            <button
                              type="button"
                              className="ag-link"
                              onClick={() =>
                                setFilter(() => {
                                  setQuery('');
                                  setWilaya('');
                                  setStatus('');
                                })
                              }
                            >
                              {t('agx.clearFilters')}
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ) : (
                      pageRows.map((a) => {
                        const record = recordByCode.get(a.code);
                        return (
                          <tr
                            key={a.code}
                            className="click"
                            tabIndex={0}
                            aria-label={`${a.code} · ${a.name} : ${t('agx.row.open')}`}
                            onClick={() => !hasTextSelection() && open(a.code)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                open(a.code);
                              }
                            }}
                          >
                            <td>
                              <span className="rf-code">{a.code}</span>
                            </td>
                            <td>{a.name}</td>
                            <td>
                              <CoChip code={company} withCode />
                            </td>
                            <td>
                              {a.wilaya ? (
                                <span className="rf-strong">{wilayaLabel(a.wilaya, wilayaNames)}</span>
                              ) : (
                                <span className="rf-sub">{t('common.notSet')}</span>
                              )}
                            </td>
                            <td>
                              {record && (record.manager || record.email || record.phone) ? (
                                <span className="rf-stack">
                                  {record.manager ? <span className="rf-strong">{record.manager}</span> : null}
                                  {record.email || record.phone ? (
                                    <span className="rf-sub">{[record.email, record.phone].filter(Boolean).join(' · ')}</span>
                                  ) : null}
                                </span>
                              ) : (
                                <span className="rf-sub">{t('common.notSet')}</span>
                              )}
                            </td>
                            <td>
                              <Tag tone={agencyStatusTone(a.status)}>{labelOr(t, `referential.status.${a.status}`, a.status)}</Tag>
                            </td>
                            {canRefEdit ? (
                              // « Modifier » sans ouvrir la fiche de l'agence (clic et clavier arrêtés avant la ligne).
                              <td onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                                {record ? (
                                  <span className="rf-row-actions">
                                    <button
                                      type="button"
                                      className="btn-outline btn-sm"
                                      aria-label={`${t('referential.agency.edit.title')} ${a.code}`}
                                      onClick={() => setAgencyTarget({ mode: 'edit', agency: record })}
                                    >
                                      <Pencil size={14} aria-hidden="true" />
                                      {t('referential.action.edit')}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn-primary btn-sm btn-danger"
                                      aria-label={`${t('referential.action.delete')} ${a.code}`}
                                      onClick={() => setDeletingAgency(record)}
                                    >
                                      <Trash2 size={14} aria-hidden="true" />
                                      {t('referential.action.delete')}
                                    </button>
                                  </span>
                                ) : null}
                              </td>
                            ) : null}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <div className="pager">
                <span aria-live="polite">
                  {from}-{to} {t('common.of')} {filtered.length} · {t('common.page')} {current} / {pageCount}
                </span>
                <div className="ag-pager-btns">
                  <button type="button" aria-label={t('common.previous')} disabled={current <= 1} onClick={() => setPage(current - 1)}>
                    <ChevronLeft size={16} strokeWidth={2} aria-hidden="true" />
                  </button>
                  <button type="button" aria-label={t('common.next')} disabled={current >= pageCount} onClick={() => setPage(current + 1)}>
                    <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </section>
          )}

          {unassigned.claims > 0 && !companyActor ? (
            <p className="ag-unassigned-note">
              <span>{t('agx.unassigned').replace('{n}', int(unassigned.claims, locale))}</span>{' '}
              <Link href={agencyDossiersHref(NO_AGENCY, linkCompany)}>{t('agx.unassigned.open')}</Link>
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
