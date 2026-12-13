'use client';

import { Suspense, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { FilePlus2, Upload } from 'lucide-react';
import { FolioHeader } from '@/components/FolioHeader';
import { CancelRowButton, DirectCancelDialog, DirectCancelTarget } from '@/components/cancellation/DirectCancelDialog';
import { CreateDossierDialog } from '@/components/dossier/CreateDossierDialog';
import { claimStateTone, formatClaimDate, formatDzd } from '@/components/dossier/DossierDetail';
import { listHref, ListSortKey, listStateQuery, parseListState, saveListState } from '@/components/dossier/list-state';
import { LabeledSelect } from '@/components/referential/fields';
import { PartyCell, useAgencyNames } from '@/components/ui/PartyCell';
import { SearchField } from '@/components/ui/SearchField';
import { Table, Column, SortOrder } from '@/components/ui/Table';
import { Tag } from '@/components/ui/Tag';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet } from '@/lib/api-client';
import { DateTimeCell } from '@/components/ui/DateTimeCell';
import { useAuth } from '@/lib/auth-context';
import { isAgencyScoped, isCompanyRole } from '@/lib/auth/roles';
import { NO_AGENCY } from '@/lib/agency-links';
import { agencyOptionLabel, useCompanyAgencies } from '@/lib/company-agencies';
import { companyDisplayLabel } from '@/lib/company-label';
import { ClaimView, CompanyListItem, Paginated } from '@/lib/types';

const PAGE_SIZE = 6; // pagination fixe 6/p — A.5

/**
 * Reflet exact de `CLAIM_STATES` (back `claims/dto/claim.dto.ts`). `ANNULE` (incident 2026-11-09) :
 * `GET /claims` exclut les dossiers annulés par défaut, `?state=ANNULE` ne liste qu'eux. Avis expert 06/12 :
 * `CLOS_SANS_SUITE` (demande classée sans suite par la Commission) reste listé par défaut.
 */
const CLAIM_STATES = ['RECU', 'A_APPARIER', 'APPARIE', 'ELIGIBLE', 'HORS_IDA', 'EN_RECOURS', 'REGLE', 'REJETE', 'FORCLOS', 'CLOS_SANS_SUITE', 'ANNULE'] as const;

/**
 * Écran « Dossiers » (demande utilisateur 2026-11-02) : lecteur des pièces de
 * preuve (`AttachmentsPanel claimId`, déjà existant — Phases 0/1, décision
 * Product Owner 2026-10-25) et informations complètes d'un dossier
 * (`ClaimViewDto`, déjà intégralement renvoyé par `GET /claims`/`GET
 * /claims/:id` — aucun nouveau champ ni calcul côté front), réunis dans un
 * seul écran de consultation. Visible pour CORRESPONDANT_IDA (ses propres
 * dossiers : compagnie émettrice OU partie adverse, B.7) et pour
 * MEMBRE_COMMISSION (tous les dossiers, rôle place) — aucune restriction de
 * nav/privilège ici, le scoping réel est fait par le back (`visibleToUser`).
 *
 * Retour client 2026-11-08 : recherche libre (n° e-constat, plaque) et tri
 * par date d'accident / de création — paramètres serveur `q`/`sort`/`order`
 * de `GET /claims`, appliqués à l'ensemble des dossiers avant pagination.
 *
 * Retour client 2026-11-17 : la fiche d'un dossier n'est plus une fenêtre au-dessus de la liste mais
 * sa propre page (`/dossiers/[id]`, `DossierDetail`) — un clic sur une ligne y navigue. Page, filtres,
 * recherche et tri sont gardés dans l'URL (`?page=&state=&company=&agency=&q=&sort=&order=`) : la liste
 * est retrouvée telle quelle au retour.
 *
 * Retour client 24/11 (convention IDA : confrontation par les agences) : filtre par agence
 * (`GET /claims?agency=CODE`, `NONE` = dossiers sans agence) pour la supervision d'une compagnie et la
 * place — lien direct depuis « Mes agences » ; absent pour un compte d'agence (le backend le limite déjà
 * à son agence).
 */
export default function DossiersPage() {
  // `useSearchParams` exige une frontière Suspense pour le rendu statique de la route (Next.js).
  return (
    <Suspense fallback={null}>
      <DossiersList />
    </Suspense>
  );
}

function DossiersList() {
  const { t, locale } = useI18n();
  const { me, hasPrivilege } = useAuth();
  const companyRole = isCompanyRole(me?.role);
  const agencyScoped = isAgencyScoped(me);
  // Bouton « Importer des dossiers » (retour client 2026-11-04) : raccourci vers l'écran Import
  // (`/import`, retiré de la navigation latérale), visible sous la même garde de privilège que
  // l'import lui-même (`canImport` dans `import/page.tsx`) — affichage seulement, le back reste
  // seul juge (403 sinon).
  const canImport = hasPrivilege('import');
  // Retours client 2026-11-22 : « Annuler le dossier » depuis la liste (administrateur et opérateur de place).
  const canCancel = hasPrivilege('cancelPropose') && !companyRole;
  const [cancelTarget, setCancelTarget] = useState<DirectCancelTarget | null>(null);

  const router = useRouter();
  const searchParams = useSearchParams();
  // État initial lu dans l'URL (retour depuis une fiche, lien partagé) ; défauts sinon.
  const [initial] = useState(() => parseListState(searchParams));
  const [page, setPage] = useState(initial.page);
  const [state, setState] = useState(initial.state);
  const [company, setCompany] = useState(initial.company);
  const [agency, setAgency] = useState(initial.agency);
  const [search, setSearch] = useState(initial.search);
  const [sort, setSort] = useState<{ key: ListSortKey; order: SortOrder }>(initial.sort);
  const [createOpen, setCreateOpen] = useState(false);
  // Retour client 2026-11-17 : la fiche d'un dossier est une page (`/dossiers/[id]`). Les anciens liens
  // directs (`/dossiers?claim=<id>`, ex. favoris, notifications déjà envoyées) y sont redirigés.
  const legacyId = searchParams?.get('claim') ?? null;
  // Compte d'agence : aucun filtre par agence (le backend le limite déjà à la sienne), même venu de l'URL.
  const listQuery = listStateQuery({ page, state, company, agency: agencyScoped ? '' : agency, search, sort });
  useEffect(() => {
    if (legacyId) {
      router.replace(`/dossiers/${encodeURIComponent(legacyId)}`);
      return;
    }
    // L'URL suit la liste (sans nouvelle entrée d'historique) ; le dernier état est aussi mémorisé pour
    // le lien « Retour aux dossiers » d'une fiche ouverte autrement que depuis la liste.
    saveListState({ query: listQuery });
    if (listQuery !== (searchParams?.toString() ?? '')) router.replace(listHref(listQuery), { scroll: false });
  }, [legacyId, listQuery, router, searchParams]);

  function openClaim(id: string) {
    saveListState({ query: listQuery, openedId: id });
    router.push(`/dossiers/${encodeURIComponent(id)}`);
  }

  function changeSort(key: string) {
    const k = key as ListSortKey;
    setSort((prev) => (prev.key === k ? { key: k, order: prev.order === 'asc' ? 'desc' : 'asc' } : { key: k, order: 'desc' }));
    setPage(1);
  }

  // Sélecteur de compagnie déclarante : rôle place uniquement (un rôle
  // compagnie voit déjà SES dossiers sans paramètre, imposés par le jeton
  // côté back) — même garde que l'écran Import (SEC-07/21, pas d'appel pour
  // un rôle compagnie).
  const companiesQuery = useQuery({
    queryKey: ['referential', 'companies', 'dossiers-filter'],
    queryFn: () => apiGet<Paginated<CompanyListItem>>('/referential/companies', { page: 1, pageSize: 100 }),
    enabled: !companyRole,
  });
  const activeCompanies = (companiesQuery.data?.items ?? []).filter((c) => c.status === 'ACTIF');

  // Agences proposées au filtre : celles de SA compagnie (rôle de compagnie), de la compagnie choisie (place).
  const agencyCompany = companyRole ? me?.company : company || undefined;
  const agenciesQuery = useCompanyAgencies(agencyCompany, !!me && !agencyScoped);
  const agencyFilter = !agencyScoped && agency ? agency : undefined;

  const query = useQuery({
    queryKey: ['claims', 'dossiers', page, state, company, agencyFilter ?? '', search, sort.key, sort.order],
    queryFn: () =>
      apiGet<Paginated<ClaimView>>('/claims', {
        page,
        pageSize: PAGE_SIZE,
        state: state || undefined,
        company: !companyRole && company ? company : undefined,
        agency: agencyFilter,
        q: search.trim() || undefined,
        sort: sort.key,
        order: sort.order,
      }),
    // Retour client 24/11 : le filtre par agence dépend du profil (`GET /me`) — pas de requête avant de le connaître.
    enabled: !!me,
  });

  function onPageChange(p: number) {
    setPage(p);
  }

  // Noms des agences des colonnes « Agence déclarante » / « Agence adverse » (à défaut, leur code).
  const agencyName = useAgencyNames();

  const columns: Column<ClaimView>[] = [
    { key: 'numEconstat', header: t('dossiers.col.numEconstat'), render: (c) => <span className="mono" style={{ whiteSpace: 'nowrap' }}>{c.numEconstat || ''}</span> },
    // Client 06/12 : « Date de création » juste après le n° de dossier, avec l'heure (JJ/MM/AAAA HH:MM, heure d'Alger),
    // comme la colonne du même nom de « Dossiers IDA ».
    { key: 'createdAt', header: t('dossiers.col.createdAt'), render: (c) => <DateTimeCell value={c.createdAt} />, sortable: true },
    // Client 10/12 : « Date accident » juste après « Date de création », même typo (mono) que les autres dates.
    { key: 'accidentDate', header: t('dossiers.col.accidentDate'), render: (c) => <span className="mono" style={{ whiteSpace: 'nowrap' }}>{formatClaimDate(c.accidentDate, locale)}</span>, sortable: true },
    // Client 10/12 : « Agence déclarante » et « Agence adverse » au lieu de « Compagnies », au modèle de la synthèse
    // mensuelle (logo, nom de l'agence, « CODE · agence »).
    {
      key: 'agency',
      header: t('dossiers.col.agency'),
      render: (c) => <PartyCell company={c.company} agency={c.agency} agencyName={agencyName(c.company, c.agency)} />,
    },
    {
      key: 'counterpartyAgency',
      header: t('dossiers.col.counterpartyAgency'),
      render: (c) =>
        c.counterpartyCompany ? (
          <PartyCell company={c.counterpartyCompany} agency={c.counterpartyAgency} agencyName={agencyName(c.counterpartyCompany, c.counterpartyAgency)} />
        ) : null,
    },
    { key: 'wilaya', header: t('dossiers.col.wilaya'), render: (c) => c.wilaya ?? '' },
    // Retour client 2026-11-10 : badges État / Éligibilité centrés dans leur colonne, sur une ligne (`.do-screen td .tag`).
    { key: 'state', header: t('dossiers.col.state'), align: 'center', render: (c) => (c.state ? <Tag tone={claimStateTone(c.state)}>{t(`dossiers.state.${c.state}` as TranslationKey)}</Tag> : null) },
    {
      key: 'eligibility',
      header: t('dossiers.col.eligibility'),
      align: 'center',
      // Retour client 01/12 : plus de badge « Hors recours, même compagnie » (accident entre deux agences d'une même
      // compagnie : dossier IDA ordinaire).
      render: (c) => (c.eligibilityVerdict ? <Tag tone={c.eligibilityVerdict === 'ELIGIBLE_IDA' ? 'ok' : 'ko'}>{t(`dossiers.eligibility.${c.eligibilityVerdict}` as TranslationKey)}</Tag> : null),
    },
    { key: 'amount', header: t('dossiers.col.amount'), render: (c) => <span className="mono">{formatDzd(c.expertAmount ?? c.estimatedAmount, locale)}</span> },
    ...(canCancel
      ? [
          {
            key: 'action',
            header: t('cancel.col.action'),
            align: 'center' as const,
            render: (c: ClaimView) =>
              c.state === 'ANNULE' ? null : (
                <CancelRowButton
                  label={`${t('cancel.action.claim')} ${c.numEconstat || ''}`.trim()}
                  onClick={() => setCancelTarget({ kind: 'claim', id: c.id, label: c.numEconstat || c.id.slice(0, 8) })}
                />
              ),
          },
        ]
      : []),
  ];

  return (
    <div className="do-screen">
      <FolioHeader
        title={t('dossiers.title')}
        actions={
          canImport ? (
            <>
              {/* Retour client 2026-11-11 : saisie d'un dossier sans fichier Excel (mêmes règles que l'import). */}
              <button type="button" className="btn-primary" onClick={() => setCreateOpen(true)}>
                <FilePlus2 size={15} strokeWidth={2} aria-hidden="true" />
                {t('dossiers.actions.create')}
              </button>
              <Link href="/import" className="btn-outline">
                <Upload size={15} strokeWidth={2} aria-hidden="true" />
                {t('dossiers.actions.import')}
              </Link>
            </>
          ) : null
        }
      />

      <CreateDossierDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onOpenClaim={openClaim}
      />

      <div className="sheet">
        <div className="sheet-body" style={{ display: 'flex', gap: 'var(--s-3)', flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <SearchField
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder={t('dossiers.search.placeholder')}
          />
          <div style={{ minWidth: 200 }}>
            <LabeledSelect
              label={t('dossiers.filter.state')}
              value={state}
              onChange={(v) => {
                setState(v);
                setPage(1);
              }}
              options={[{ value: '', label: t('dossiers.filter.state.all') }, ...CLAIM_STATES.map((s) => ({ value: s, label: t(`dossiers.state.${s}` as TranslationKey) }))]}
            />
          </div>
          {!companyRole ? (
            <div style={{ minWidth: 220 }}>
              <LabeledSelect
                label={t('dossiers.filter.company')}
                value={company}
                disabled={companiesQuery.isLoading}
                onChange={(v) => {
                  setCompany(v);
                  // Une agence n'appartient qu'à une compagnie : seul « Sans agence » survit au changement.
                  setAgency((a) => (a === NO_AGENCY ? a : ''));
                  setPage(1);
                }}
                options={[
                  { value: '', label: companiesQuery.isLoading ? t('common.loading') : t('dossiers.filter.company.all') },
                  ...activeCompanies.map((c) => ({ value: c.code, label: companyDisplayLabel(c.code, c.name) })),
                ]}
              />
            </div>
          ) : null}
          {!agencyScoped ? (
            <div style={{ minWidth: 220 }}>
              <LabeledSelect
                label={t('dossiers.filter.agency')}
                value={agency}
                disabled={agenciesQuery.isLoading && !!agencyCompany}
                onChange={(v) => {
                  setAgency(v);
                  setPage(1);
                }}
                options={[
                  { value: '', label: t('dossiers.filter.agency.all') },
                  { value: NO_AGENCY, label: t('dossiers.filter.agency.none') },
                  ...(agenciesQuery.data ?? []).map((a) => ({ value: a.code, label: agencyOptionLabel(a) })),
                  // Agence venue de l'URL (lien « Mes agences ») pas (encore) dans la liste : gardée sélectionnable.
                  ...(agency && agency !== NO_AGENCY && !(agenciesQuery.data ?? []).some((a) => a.code === agency) ? [{ value: agency, label: agency }] : []),
                ]}
              />
            </div>
          ) : null}
        </div>
      </div>

      <div className="sheet" style={{ marginTop: 'var(--s-3)' }}>
        <div className="sheet-body flush">
          {query.isPending ? (
            <p className="pad">{t('common.loading')}</p>
          ) : query.error || !query.data ? (
            <div className="note ko pad" role="alert">
              <span>{t('common.error')}</span>
              <button type="button" onClick={() => query.refetch()}>
                {t('common.retry')}
              </button>
            </div>
          ) : (
            <Table
              columns={columns}
              rows={query.data.items}
              page={page}
              total={query.data.total}
              pageSize={PAGE_SIZE}
              onPageChange={onPageChange}
              onRowClick={(c) => openClaim(c.id)}
              getRowKey={(r) => r.id}
              sort={sort}
              onSortChange={changeSort}
            />
          )}
        </div>
      </div>

      <DirectCancelDialog target={cancelTarget} onClose={() => setCancelTarget(null)} />
    </div>
  );
}
