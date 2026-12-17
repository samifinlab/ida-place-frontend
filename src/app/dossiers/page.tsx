'use client';

import { Suspense, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, FilePlus2, Minus, Upload } from 'lucide-react';
import { FolioHeader } from '@/components/FolioHeader';
import { CancelRowButton, DirectCancelDialog, DirectCancelTarget } from '@/components/cancellation/DirectCancelDialog';
import { CreateDossierDialog } from '@/components/dossier/CreateDossierDialog';
import { claimStateTone, formatClaimDate, formatDzd } from '@/components/dossier/DossierDetail';
import { listHref, ListSortKey, listStateQuery, parseListState, saveListState } from '@/components/dossier/list-state';
import { CellMain, CellSub } from '@/components/ui/Cell';
import { FilterSelect } from '@/components/ui/FilterSelect';
import { ListParty } from '@/components/ui/ListParty';
import { useAgencyNames } from '@/components/ui/PartyCell';
import { SearchInput } from '@/components/ui/SearchField';
import { Table, Column, SortOrder } from '@/components/ui/Table';
import { Tag } from '@/components/ui/Tag';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet } from '@/lib/api-client';
import { formatDateTime } from '@/lib/date-format';
import { useWilayaNames } from '@/lib/wilaya-names';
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

/** Montant avec une espace insécable avant « DA » (modèle de liste 16/12 : jamais « DA » seul à la ligne). */
function amountLabel(amount: number | undefined, locale: string): string {
  return formatDzd(amount, locale).replace(/ DA$/, '\u00a0DA');
}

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
  const wilayaNames = useWilayaNames();

  // Modèle de liste (16/12) : texte courant (plus de chasse fixe), deux niveaux de texte par cellule (CellMain / CellSub).
  const columns: Column<ClaimView>[] = [
    { key: 'numEconstat', header: t('dossiers.col.numEconstat'), render: (c) => (c.numEconstat ? <CellMain>{c.numEconstat}</CellMain> : null) },
    // Client 06/12 : « Créé le » juste après le n° de dossier, avec l'heure (heure d'Alger), sur sa propre ligne.
    {
      key: 'createdAt',
      header: t('dossiers.col.createdAt'),
      sortable: true,
      render: (c) => {
        const [date, time] = formatDateTime(c.createdAt).split(' ');
        return date ? (
          <>
            <CellMain className="is-date">{date}</CellMain>
            {time ? <CellSub>{time}</CellSub> : null}
          </>
        ) : null;
      },
    },
    {
      key: 'accidentDate',
      header: t('dossiers.col.accidentDate'),
      sortable: true,
      render: (c) => {
        const date = formatClaimDate(c.accidentDate, locale);
        return date ? <CellMain className="is-date">{date}</CellMain> : null;
      },
    },
    // Client 10/12 : « Agence déclarante » et « Agence adverse » (logo, nom de l'agence, « CODE · agence »).
    {
      key: 'agency',
      header: t('matching.col.partyA'),
      render: (c) => <ListParty company={c.company} agency={c.agency} agencyName={agencyName(c.company, c.agency)} />,
    },
    {
      key: 'counterpartyAgency',
      header: t('matching.col.partyB'),
      render: (c) =>
        c.counterpartyCompany ? <ListParty company={c.counterpartyCompany} agency={c.counterpartyAgency} agencyName={agencyName(c.counterpartyCompany, c.counterpartyAgency)} /> : null,
    },
    // Code de la wilaya, puis son nom (référentiel des wilayas) ; le code seul si le nom manque.
    {
      key: 'wilaya',
      header: t('dossiers.col.wilaya'),
      render: (c) =>
        c.wilaya ? (
          <>
            <CellMain className="is-date">{c.wilaya}</CellMain>
            {wilayaNames.get(c.wilaya) ? <CellSub>{wilayaNames.get(c.wilaya)}</CellSub> : null}
          </>
        ) : null,
    },
    { key: 'state', header: t('dossiers.col.state'), render: (c) => (c.state ? <Tag tone={claimStateTone(c.state)}>{t(`dossiers.state.${c.state}` as TranslationKey)}</Tag> : null) },
    {
      key: 'eligibility',
      header: t('dossiers.col.eligibility'),
      // Retour client 01/12 : plus de badge « Hors recours, même compagnie ». Modèle de liste 16/12 : icône et texte, sans pastille.
      render: (c) =>
        c.eligibilityVerdict ? (
          <span className={c.eligibilityVerdict === 'ELIGIBLE_IDA' ? 'do-elig is-ok' : 'do-elig'}>
            {c.eligibilityVerdict === 'ELIGIBLE_IDA' ? <Check size={14} strokeWidth={2.4} aria-hidden="true" /> : <Minus size={14} strokeWidth={2.4} aria-hidden="true" />}
            {t(`dossiers.eligibility.${c.eligibilityVerdict}` as TranslationKey)}
          </span>
        ) : null,
    },
    {
      key: 'amount',
      header: t('dossiers.col.amount'),
      align: 'right',
      render: (c) => {
        const amount = amountLabel(c.expertAmount ?? c.estimatedAmount, locale);
        return amount ? <CellMain>{amount}</CellMain> : null;
      },
    },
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
    <div className="do-screen list-screen">
      <FolioHeader
        title={t('dossiers.title')}
        actions={
          canImport ? (
            <>
              {/* Modèle de liste 16/12 : « Importer des dossiers » (secondaire) puis « Créer un dossier » (principal). */}
              <Link href="/import" className="lbtn lbtn-secondary">
                <Upload size={16} strokeWidth={2} aria-hidden="true" />
                {t('dossiers.actions.import')}
              </Link>
              {/* Retour client 2026-11-11 : saisie d'un dossier sans fichier Excel (mêmes règles que l'import). */}
              <button type="button" className="lbtn lbtn-primary" onClick={() => setCreateOpen(true)}>
                <FilePlus2 size={16} strokeWidth={2} aria-hidden="true" />
                {t('dossiers.actions.create')}
              </button>
            </>
          ) : null
        }
      />

      <CreateDossierDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onOpenClaim={openClaim}
      />

      <div className="sheet list-filters">
        <SearchInput
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder={t('dossiers.search.placeholder')}
        />
        <FilterSelect
          label={t('dossiers.filter.state')}
          value={state}
          onChange={(v) => {
            setState(v);
            setPage(1);
          }}
          options={[{ value: '', label: t('dossiers.filter.state.all') }, ...CLAIM_STATES.map((s) => ({ value: s, label: t(`dossiers.state.${s}` as TranslationKey) }))]}
        />
        {!companyRole ? (
          <FilterSelect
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
        ) : null}
        {!agencyScoped ? (
          <FilterSelect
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
        ) : null}
      </div>

      <div className="sheet list-card">
        {/* Modèle de liste 16/12 : titre de la carte suivi du nombre total de dossiers. */}
        <div className="list-card-head">
          <h2 className="list-card-title">
            {t('dossiers.list.title')}
            {query.data ? <span className="list-count">{query.data.total.toLocaleString(locale)}</span> : null}
          </h2>
        </div>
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
            variant="list"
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

      <DirectCancelDialog target={cancelTarget} onClose={() => setCancelTarget(null)} />
    </div>
  );
}
