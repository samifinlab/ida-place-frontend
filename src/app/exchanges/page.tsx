'use client';

import { useQuery } from '@tanstack/react-query';
import { FilePlus2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { TruncationNote } from '@/components/ui/TruncationNote';
import { FolioHeader } from '@/components/FolioHeader';
import { CancelRowButton, DirectCancelDialog, DirectCancelTarget } from '@/components/cancellation/DirectCancelDialog';
import { CellMain } from '@/components/ui/Cell';
import { FilterSelect } from '@/components/ui/FilterSelect';
import { ListParty } from '@/components/ui/ListParty';
import { useAgencyNames } from '@/components/ui/PartyCell';
import { SearchInput } from '@/components/ui/SearchField';
import { Table, Column } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { Tag, TagTone } from '@/components/ui/Tag';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { fetchAllPages } from '@/lib/paginate';
import { apiGet } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { useRealtime } from '@/lib/realtime';
import { isInterAgencyRecours } from '@/lib/recours-actions';
import { formatDzd, shortId, useCompanies } from '@/components/exchanges/exchanges-shared';
import { NewRecoursDialog } from './NewRecoursDialog';
import { Paginated, RecoursFilter, RecoursItem, RecoursState, SettlementQuarterClosure } from '@/lib/types';

const PAGE_SIZE = 6; // pagination fixe 6/p — A.5

/**
 * Registre des recours (`/exchanges`) — la fiche d'un recours (pièces,
 * échange inter-compagnies, actions d'opposition/contestation/commission,
 * téléchargement Annexe 2/3/4, historique — tout ce qui dépendait d'une
 * ligne « sélectionnée » dans l'écran combiné d'origine) vit désormais sur
 * sa propre route (`/exchanges/[id]`, `ExchangeDetail`) : cette page ne
 * garde que les onglets/filtres, la recherche, le tableau et l'ouverture
 * d'un nouveau recours, et n'a plus besoin de charger la moindre donnée de
 * détail (meilleure perf). Cliquer une ligne navigue vers sa fiche au lieu
 * de remplir un panneau à côté.
 */

/**
 * Sous-onglets du filtre REGLE (écran 4 "Échanges Annexes 2/3/4", guide
 * illustré) — "Accepté/silence" vs "Réglé/compensé". Décision Product Owner
 * 2026-10-18 : les DEUX atteignent le même état backend `REGLE`
 * (`RECOURS_STATES`) ; aucune de ces deux étiquettes n'est un état/filtre
 * backend. La distinction est PUREMENT TEMPORELLE et calculée ICI, côté
 * client uniquement : un recours réglé (`settledAt`) appartient au trimestre
 * `quarterOf(settledAt)` ; si CE trimestre a déjà été clôturé (présent dans
 * `GET /settlement/quarter/closures`), le recours est "Réglé/compensé",
 * sinon "Accepté/silence" (réglé, en attente de la prochaine compensation
 * trimestrielle). Ne JAMAIS envoyer cette distinction comme valeur de
 * `filter` à l'API — `RecoursFilter` (back) ne connaît et ne doit connaître
 * que les 7 vrais états + 'TOUS'.
 */
type RegleSubTab = 'SILENCE' | 'COMPENSATED';

/**
 * Trimestre AAAA-Qn d'une date ISO — DOIT rester IDENTIQUE à
 * `isIsoDateInQuarter` (back `settlement.rules.ts`) : UTC, pas de fuseau
 * local, sinon le croisement avec `/settlement/quarter/closures` serait
 * incohérent avec ce que le back considère réellement comme clôturé.
 */
function quarterOf(iso: string): string {
  const d = new Date(iso);
  const q = Math.floor(d.getUTCMonth() / 3) + 1;
  return `${d.getUTCFullYear()}-Q${q}`;
}

// Polling de repli (B.12) : `recours.timer` n'est pas encore émis par le
// back (RealtimeModule n'émet que claim.ingested/match.updated/metering.tick
// au moment de cette vague, voir HANDOFF backend) — l'écran s'y abonne par
// anticipation (même esprit que /cockpit), sans jamais s'appuyer sur lui seul.
const POLL_INTERVAL_MS = 30_000;

const TABS: { key: RecoursFilter; label: TranslationKey }[] = [
  { key: 'TOUS', label: 'exchanges.tab.tous' },
  { key: 'EN_ATTENTE', label: 'exchanges.tab.enAttente' },
  { key: 'OPPOSITION', label: 'exchanges.tab.opposition' },
  { key: 'CONTESTATION', label: 'exchanges.tab.contestation' },
  { key: 'COMMISSION', label: 'exchanges.tab.commission' },
  { key: 'REGLE', label: 'exchanges.tab.regle' },
  { key: 'REJETE', label: 'exchanges.tab.rejete' },
  // Incident 2026-11-09 : un recours annulé (quatre yeux) sort de « Tous » et n'est listé que
  // sous son propre filtre `ANNULE` (traçabilité, jamais supprimé).
  { key: 'ANNULE', label: 'exchanges.tab.annule' },
  // Retour client 2026-11-05 : onglet « Forclos » retiré (filtre peu utilisé en pratique) —
  // ces dossiers restent visibles sous « Tous », le filtre backend `FORCLOS` n'est pas touché.
];

/** Modèle de liste 16/12 : vert réglé, rouge pour les issues bloquées (rejeté, forclos, annulé), orange sinon. */
function listStateTone(state: RecoursState): TagTone {
  if (state === 'REGLE') return 'ok';
  if (state === 'REJETE' || state === 'FORCLOS' || state === 'ANNULE') return 'ko';
  return 'warn';
}

function recoursQuery(filter: RecoursFilter, page: number, q: string) {
  return { filter, page, pageSize: PAGE_SIZE, q: q || undefined };
}

export default function ExchangesPage() {
  const { t, locale } = useI18n();
  const { me, hasPrivilege } = useAuth();
  // Étiquette « Vous » : seulement sur l'agence de rattachement d'un compte « Agence ».
  const isMine = (company: string, agency?: string) => !!me?.agency && !!agency && company === me.company && agency === me.agency;
  const router = useRouter();

  const [filter, setFilter] = useState<RecoursFilter>('TOUS');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  // Sous-onglets REGLE (voir commentaire `RegleSubTab` plus haut) — état
  // purement local à cet écran, jamais transmis à l'API.
  const [regleSubTab, setRegleSubTab] = useState<RegleSubTab>('SILENCE');
  const [reglePage, setReglePage] = useState(1);
  const isRegleFilter = filter === 'REGLE';

  // Annexe 2 — ouverture d'un recours par l'assureur direct (`POST /recours`, privilège `insert`).
  const canOpenRecours = hasPrivilege('insert');
  // Retours client 2026-11-22 : « Annuler le recours » depuis le registre (administrateur et opérateur de place).
  const canCancel = hasPrivilege('cancelPropose');
  const [cancelTarget, setCancelTarget] = useState<DirectCancelTarget | null>(null);
  const [newRecoursOpen, setNewRecoursOpen] = useState(false);

  const countersQuery = useQuery({
    queryKey: ['recours', 'counters'],
    queryFn: () => apiGet<Record<string, number>>('/recours/counters'),
    refetchInterval: POLL_INTERVAL_MS,
  });

  const { companiesQuery } = useCompanies();
  // Noms des agences des colonnes « Créancier » / « Débiteur » (à défaut, leur code).
  const agencyName = useAgencyNames();

  // Pagination serveur normale (A.5) — pour tous les onglets SAUF REGLE,
  // dont le comportement change ci-dessous (voir `regleAllQuery`).
  const listQuery = useQuery({
    queryKey: ['recours', 'list', filter, page, search],
    queryFn: () => apiGet<Paginated<RecoursItem>>('/recours', recoursQuery(filter, page, search)),
    refetchInterval: POLL_INTERVAL_MS,
    enabled: !isRegleFilter,
  });

  /**
   * Onglet REGLE : il faut voir la population COMPLÈTE avant de pouvoir la
   * reclasser "Accepté/silence" / "Réglé/compensé" puis la re-paginer côté
   * client (A.5 — 6 lignes/page — s'applique à CHACUN des deux sous-onglets,
   * pas à l'ensemble REGLE non trié). D'où un fetch "tout" dédié (même idiome
   * que /monitoring et /fraude), au lieu de la page serveur de 6 lignes de
   * `listQuery` ci-dessus. `q` (recherche libre) continue d'être envoyé au
   * back — seule la pagination change.
   */
  const regleAllQuery = useQuery({
    queryKey: ['recours', 'list', 'REGLE', 'all', search],
    // SEC-13 : pages successives de 100 (plafond `FETCH_ALL_MAX_ITEMS`), plus de pageSize géant.
    queryFn: () => fetchAllPages<RecoursItem>('/recours', { filter: 'REGLE', q: search || undefined }),
    refetchInterval: POLL_INTERVAL_MS,
    enabled: isRegleFilter,
  });

  /**
   * Toutes les clôtures trimestrielles jamais enregistrées (place entière,
   * sans filtre — voir `SettlementQuarterClosure`).
   *
   * Revue Testeur (2026-10-18) : `staleTime` seul ne suffit PAS ici — il ne
   * fait que dire qu'une valeur en cache peut être réutilisée sans
   * reconfirmation, il ne déclenche aucun re-fetch en arrière-plan tant que
   * le composant reste monté sans remount/refocus. Un opérateur resté sur
   * `/exchanges` pendant qu'un trimestre est clôturé ailleurs (autre onglet,
   * autre session) voyait donc un classement "Accepté/silence" figé
   * indéfiniment sans rechargement manuel — confirmé en vérification réelle
   * (`read_network_requests` sur 30s : `recours?filter=REGLE` re-interrogé,
   * `settlement/quarter/closures` jamais). Même `refetchInterval` que les
   * autres requêtes de cet écran (`listQuery`/`regleAllQuery`/
   * `countersQuery`) — référentiel à faible churn, mais pas figé pour
   * autant : une clôture peut survenir à tout moment pendant qu'on regarde
   * cet écran.
   */
  const closuresQuery = useQuery({
    queryKey: ['settlement', 'quarter', 'closures'],
    queryFn: () => apiGet<SettlementQuarterClosure[]>('/settlement/quarter/closures'),
    refetchInterval: POLL_INTERVAL_MS,
  });

  const closedQuarters = useMemo(() => new Set((closuresQuery.data ?? []).map((c) => c.period)), [closuresQuery.data]);

  /**
   * Classification CLIENT-SIDE (voir commentaire `RegleSubTab`) : un recours
   * REGLE sans `settledAt` (ne devrait pas arriver en pratique, mais rien ne
   * le garantit côté contrat) atterrit dans "Accepté/silence" plutôt que de
   * planter ou de fabriquer une date — on ne peut pas affirmer qu'il est
   * compensé sans savoir de quel trimestre il relève.
   */
  const { silenceItems, compensatedItems } = useMemo(() => {
    const silence: RecoursItem[] = [];
    const compensated: RecoursItem[] = [];
    for (const item of regleAllQuery.data?.items ?? []) {
      if (item.settledAt && closedQuarters.has(quarterOf(item.settledAt))) {
        compensated.push(item);
      } else {
        silence.push(item);
      }
    }
    return { silenceItems: silence, compensatedItems: compensated };
  }, [regleAllQuery.data, closedQuarters]);

  const regleActiveItems = regleSubTab === 'SILENCE' ? silenceItems : compensatedItems;
  const reglePageItems = useMemo(() => regleActiveItems.slice((reglePage - 1) * PAGE_SIZE, reglePage * PAGE_SIZE), [regleActiveItems, reglePage]);

  // SEC-07 : l'événement invalide les requêtes `['recours', …]` (liste,
  // REGLE, compteurs) — rechargées par l'API, jamais lues dans le payload.
  useRealtime(['recours.timer']);

  const items = isRegleFilter ? reglePageItems : listQuery.data?.items ?? [];

  function changeFilter(next: string) {
    setFilter(next as RecoursFilter);
    setPage(1);
    // Repart toujours sur "Accepté/silence" page 1 en entrant/quittant REGLE —
    // même logique de remise à zéro que `page` ci-dessus.
    setRegleSubTab('SILENCE');
    setReglePage(1);
  }

  function changeRegleSubTab(next: string) {
    setRegleSubTab(next as RegleSubTab);
    setReglePage(1);
  }

  // Partie A ou B d'un recours, avec son rôle : la demande de A a A pour créancière, celle de B (`side: 'B'`) B.
  function partyCell(r: RecoursItem, party: 'A' | 'B') {
    const creditor = (r.side ?? 'A') === party;
    const company = creditor ? r.from : r.to;
    const agency = creditor ? r.fromAgency : r.toAgency;
    return (
      <ListParty company={company} agency={agency} agencyName={agencyName(company, agency)} you={isMine(company, agency)}>
        {t(creditor ? 'monthly.lot.col.creditor' : 'monthly.lot.col.debtor')}
      </ListParty>
    );
  }

  const columns: Column<RecoursItem>[] = useMemo(
    () => [
      {
        key: 'recours',
        header: t('exchanges.col.recours'),
        // Identifiants complets dans le DOM (recherche, lecteurs d'écran) ; tronqués visuellement en CSS.
        render: (r) => (
          <>
            <CellMain>{r.reference}</CellMain>
            {/* Retour client 01/12, cas 50/50 : recours croisé (l'autre compagnie réclame aussi sur cet accident). */}
            {r.crossed ? (
              <span className="ex-split-mini" title={t('exchanges.crossed.hint')}>
                {r.responsibilitySplit
                  ? t('exchanges.split.short').replace('{creditor}', String(r.responsibilitySplit.creditorPct)).replace('{debtor}', String(r.responsibilitySplit.debtorPct))
                  : t('exchanges.crossed.badge')}
              </span>
            ) : null}
            {/* Retour client 01/12 : recours entre deux agences d'une même compagnie. */}
            {isInterAgencyRecours(r) ? (
              <span className="ex-interagency-mini">
                <Tag tone="info">{t('exchanges.interAgency')}</Tag>
              </span>
            ) : null}
          </>
        ),
      },
      // Retour client 2026-11-08 : colonne « N° dossier » (n° e-constat) — remplace l'identifiant
      // technique abrégé qui figurait sous la référence du recours, sans sens métier. La recherche
      // porte aussi sur ce numéro.
      {
        key: 'claim',
        header: t('exchanges.col.claim'),
        render: (r) => (
          <span className="ex-claim-no">{r.claimRef ?? shortId(r.claimId)}</span>
        ),
      },
      // Retour client 16/12 : « Partie A » / « Partie B », comme Dossiers et Dossiers IDA. Recours de la partie B
      // (`side: 'B'`) : le créancier est B ; son rôle (créancier / débiteur) est rappelé sous le nom.
      {
        key: 'partyA',
        header: t('matching.col.partyA'),
        render: (r) => partyCell(r, 'A'),
      },
      {
        key: 'partyB',
        header: t('matching.col.partyB'),
        render: (r) => partyCell(r, 'B'),
      },
      { key: 'amount', header: t('exchanges.col.amount'), align: 'right', render: (r) => <CellMain>{formatDzd(r.amount, locale)}</CellMain> },
      { key: 'state', header: t('exchanges.col.state'), render: (r) => <Tag tone={listStateTone(r.state)}>{t(`exchanges.state.${r.state}` as TranslationKey)}</Tag> },
      ...(canCancel
        ? [
            {
              key: 'action',
              header: t('cancel.col.action'),
              align: 'center' as const,
              render: (r: RecoursItem) =>
                r.state === 'ANNULE' ? null : (
                  <CancelRowButton label={`${t('cancel.action.recours')} ${r.reference}`} onClick={() => setCancelTarget({ kind: 'recours', id: r.id, label: r.reference })} />
                ),
            },
          ]
        : []),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, locale, agencyName, canCancel, me?.company, me?.agency],
  );

  const registryTotal = isRegleFilter ? regleActiveItems.length : listQuery.data?.total;

  return (
    <div className="ex-screen list-screen">
      <FolioHeader
        title={t('exchanges.title')}
        actions={
          <>
            {canOpenRecours ? (
              // Point d'entrée normal : la fiche du dossier (Dossiers IDA) ; ce bouton reste pour les cas hors file.
              <button type="button" className="lbtn lbtn-primary" onClick={() => setNewRecoursOpen(true)} title={t('exchanges.newRecours.buttonHint')}>
                <FilePlus2 size={16} strokeWidth={2} aria-hidden="true" />
                {t('exchanges.newRecours.button')}
              </button>
            ) : null}
            {/* Retour client 2026-11-05 : badge « Registre filtré » retiré — rappelait que le
                registre est automatiquement limité à sa propre compagnie (SEC-43) ; le filtrage
                backend réel n'est pas affecté, seule cette étiquette explicative disparaît. */}
          </>
        }
      />

      <NewRecoursDialog
        open={newRecoursOpen}
        onClose={() => setNewRecoursOpen(false)}
        onCreated={(r) => {
          changeFilter('TOUS');
          router.push(`/exchanges/${r.id}`);
        }}
        companies={companiesQuery.data?.items ?? []}
      />

      {/*
       * Retour client 2026-11-10 : la rangée de 8 onglets débordait de l'écran (« Annulés » coupé).
       * Même présentation que l'onglet Dossiers : barre de recherche + liste déroulante « État »
       * (compteur de chaque état conservé dans son libellé). Mêmes filtres serveur qu'avant.
       */}
      <div className="sheet list-filters ex-filters">
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
              setReglePage(1);
            }}
            placeholder={t('exchanges.search.label')}
          />
          <FilterSelect
            label={t('exchanges.filter.state')}
            value={filter}
            onChange={changeFilter}
            options={TABS.map((tab) => {
              // Modèle de liste 16/12 : « Tous les états » sans compteur ; les autres états gardent le leur.
              if (tab.key === 'TOUS') return { value: tab.key, label: t('exchanges.filter.state.all') };
              const count = countersQuery.data?.[tab.key];
              const label = t(tab.label);
              return { value: tab.key, label: count !== undefined ? `${label} (${count})` : label };
            })}
          />
      </div>

      {isRegleFilter ? (
        <div className="ex-subtabs">
          <Tabs
            items={[
              { key: 'SILENCE', label: t('exchanges.subtab.silence'), count: silenceItems.length },
              { key: 'COMPENSATED', label: t('exchanges.subtab.compensated'), count: compensatedItems.length },
            ]}
            activeKey={regleSubTab}
            onChange={changeRegleSubTab}
          />
        </div>
      ) : null}

      <div className="sheet list-card ex-registry">
        <div className="list-card-head">
          <h2 className="list-card-title">
            {t('exchanges.registry.title')}
            {registryTotal !== undefined ? <span className="list-count">{registryTotal.toLocaleString(locale)}</span> : null}
          </h2>
        </div>
        <div>
          {(isRegleFilter ? regleAllQuery.isLoading || closuresQuery.isLoading : listQuery.isLoading) ? (
            <p className="pad muted">{t('common.loading')}</p>
          ) : (isRegleFilter ? regleAllQuery.error || closuresQuery.error : listQuery.error) ? (
            <div className="pad">
              <div className="note ko" role="alert">
                <span>{t('common.error')}</span>
                <button
                  type="button"
                  onClick={() => {
                    if (isRegleFilter) {
                      void regleAllQuery.refetch();
                      void closuresQuery.refetch();
                    } else {
                      void listQuery.refetch();
                    }
                  }}
                >
                  {t('common.retry')}
                </button>
              </div>
            </div>
          ) : (
            <>
              {isRegleFilter ? (
                <div className="pad">
                  <TruncationNote truncated={regleAllQuery.data?.truncated} shown={regleAllQuery.data?.items.length ?? 0} total={regleAllQuery.data?.total ?? 0} />
                </div>
              ) : null}
              <div className="ex-table">
                <Table
                  columns={columns}
                  rows={items}
                  page={isRegleFilter ? reglePage : listQuery.data?.page ?? 1}
                  total={isRegleFilter ? regleActiveItems.length : listQuery.data?.total ?? 0}
                  pageSize={PAGE_SIZE}
                  onPageChange={isRegleFilter ? setReglePage : setPage}
                  onRowClick={(r) => router.push(`/exchanges/${r.id}`)}
                  getRowKey={(r) => r.id}
                  variant="list"
                />
              </div>
            </>
          )}
        </div>
      </div>
      <DirectCancelDialog target={cancelTarget} onClose={() => setCancelTarget(null)} />
    </div>
  );
}
