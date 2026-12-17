'use client';

import { useQuery, useMutation } from '@tanstack/react-query';
import { ArrowUpRight, Download } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { apiErrorMessage } from '@/components/referential/fields';
import { useAgencyNames } from '@/components/ui/PartyCell';
import { CellMain, CellSub } from '@/components/ui/Cell';
import { FilterSelect } from '@/components/ui/FilterSelect';
import { ListParty } from '@/components/ui/ListParty';
import { MaskedValue } from '@/components/ui/Masked';
import { StatusPill, dossierNumber, stageTone, useRecoursByClaim } from '@/components/matching/matching-shared';
import { SearchInput } from '@/components/ui/SearchField';
import { Table, Column, SortOrder } from '@/components/ui/Table';
import { Tag } from '@/components/ui/Tag';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet } from '@/lib/api-client';
import { buildCsv, downloadCsv } from '@/lib/csv';
import { formatDate, formatDateTime } from '@/lib/date-format';
import { dossierStage } from '@/lib/dossier-stage';
import { MatchCounters, MatchFilter, MatchQueueItem } from '@/lib/types';
import { Paginated } from '@/lib/types';
import { presentValue } from '@/lib/blank-value';

const PAGE_SIZE = 6; // pagination fixe 6/p — A.5

/**
 * Horodatage de création d'une ligne de la file (`at`, API) : « 13/10/2026 10:56 », heure d'Alger (retour client
 * 28/11) ; client 06/12 : dans sa propre colonne « Date de création », après « N° Dossier ».
 */
function formatStamp(value: string, _locale?: string): string {
  return formatDateTime(value);
}

/**
 * Date du sinistre (`accidentDateA`, renvoyée par l'API — retour client 2026-11-05). Retour client 16/12 : dans sa
 * propre colonne « Date accident » (triable), et non plus sous la plaque.
 */
function formatPartyDate(value: string | undefined, _locale?: string): string | undefined {
  if (!value) return undefined;
  return formatDate(value.length > 10 && /T00:00:00(\.000)?Z$/.test(value) ? value.slice(0, 10) : value);
}

/**
 * File des déclarations reçues (`/matching`) — la fiche d'un dossier
 * (score, décision, recours, pièces, Art. 14 — tout ce qui dépendait d'une
 * ligne « sélectionnée » dans l'écran combiné d'origine) vit désormais sur sa
 * propre route (`/matching/[id]`, `MatchingDetail`) : cette page ne garde que
 * les onglets/filtres, le tableau et l'export CSV, et n'a plus besoin de
 * charger la moindre donnée de détail (meilleure perf). Cliquer une ligne
 * navigue vers sa fiche au lieu de remplir un panneau à côté.
 */
export default function MatchingPage() {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const router = useRouter();

  // Décision UX : par défaut, ne montrer que ce qui attend vraiment une
  // décision humaine — pas les appariements déjà `AUTO_CONFIRME` (clé
  // e-constat identique, score 100, actés automatiquement). "Tous" reste à
  // un clic via l'onglet, mais n'est plus l'écran d'arrivée.
  const [filter, setFilter] = useState<MatchFilter>('A_CONFIRMER');
  const [filterChosen, setFilterChosen] = useState(false);
  const [page, setPage] = useState(1);
  // Recherche (retour client 01/12 : dans l'en-tête de la liste, à côté de « Télécharger la liste ») sur la référence (`MAT-AAMMJJ-NNN`) et la plaque — d'abord en
  // mémoire sur la seule page déjà chargée (demande client 2026-11-04), puis retour client
  // 2026-11-05 : doit porter sur l'ENSEMBLE des dossiers de la file (pas seulement la page
  // courante) — même paramètre serveur additif `q` que `ListRecoursQueryDto`/`/recours`.
  const [search, setSearch] = useState('');

  const countersQuery = useQuery({
    queryKey: ['matching', 'counters'],
    queryFn: () => apiGet<MatchCounters>('/matching/queue/counters'),
  });

  // Retour client 16/12 : tri par « Créé le » (défaut, plus récent d'abord) ou « Date accident », appliqué par
  // l'API à toute la file avant pagination (`sort`/`order` de `GET /matching/queue`).
  const [sort, setSort] = useState<{ key: 'createdAt' | 'accidentDate'; order: SortOrder }>({ key: 'createdAt', order: 'desc' });

  const queueQuery = useQuery({
    queryKey: ['matching', 'queue', filter, page, search, sort.key, sort.order],
    queryFn: () => apiGet<Paginated<MatchQueueItem>>('/matching/queue', { filter, page, pageSize: PAGE_SIZE, q: search || undefined, sort: sort.key, order: sort.order }),
  });

  function changeSort(key: string) {
    const k = key as 'createdAt' | 'accidentDate';
    setSort((prev) => (prev.key === k ? { key: k, order: prev.order === 'asc' ? 'desc' : 'asc' } : { key: k, order: 'desc' }));
    setPage(1);
  }

  const items = queueQuery.data?.items ?? [];

  // Rien à confirmer : l'écran d'arrivée devient « Tous » (les dossiers et leur étape),
  // plutôt qu'un onglet vide — tant que l'utilisateur n'a pas choisi d'onglet lui-même.
  useEffect(() => {
    const c = countersQuery.data;
    if (!filterChosen && filter === 'A_CONFIRMER' && queueQuery.data?.total === 0 && c && c.TOUS > 0) setFilter('TOUS');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countersQuery.data, queueQuery.data]);

  // Parcours unique appariement → demande d'indemnisation → réponse → litige → clôture :
  // la colonne « Étape » affiche l'étape réelle de chaque ligne de la file, reliée à son
  // recours par le dossier (`claimId`) — voir `useRecoursByClaim`.
  const { recoursOf } = useRecoursByClaim();

  function changeFilter(next: string) {
    setFilter(next as MatchFilter);
    setFilterChosen(true);
    setPage(1);
  }

  // Export CSV (A.3 : "⤓ Excel" de la capture) — généré depuis la file RÉELLEMENT chargée pour
  // le filtre courant (une page de 100, maximum autorisé par l'API — SEC-13), pas un classeur
  // Excel mis en forme (aucun endpoint d'export côté back pour cet écran, même limite
  // documentée que `/quarter` et `ledger.export.*` — voir HANDOFF.md). Le format est expliqué
  // dans l'infobulle du bouton (`matching.export.note`).
  const exportMutation = useMutation({
    mutationFn: async () => {
      const res = await apiGet<Paginated<MatchQueueItem>>('/matching/queue', { filter, page: 1, pageSize: 100, q: search || undefined });
      if (res.items.length === 0) throw new Error('EMPTY');
      const csv = buildCsv(
        [
          t('matching.col.ref'),
          t('matching.col.createdAt'),
          t('matching.col.partyA'),
          t('matching.col.partyB'),
          t('matching.col.score'),
          t('matching.col.status'),
        ],
        res.items.map((r) => [dossierNumber(r), formatStamp(r.at, locale), `${r.companyA} ${presentValue(r.plateA) ?? ''}`.trim(), r.companyB ? `${r.companyB} ${presentValue(r.plateB) ?? ''}`.trim() : r.adverseCompany ?? t('matching.noPartyB'), r.score, r.status]),
      );
      downloadCsv(`file-confrontation-${filter}.csv`, csv);
      return res.items.length;
    },
    onError: (err) => {
      toast(err instanceof Error && err.message === 'EMPTY' ? t('matching.export.empty') : apiErrorMessage(err, t('matching.toast.error'), t), 'ko');
    },
  });

  // Noms des agences des parties A et B (à défaut, leur code).
  const agencyName = useAgencyNames();

  // Modèle de liste (16/12) : deux niveaux de texte par cellule (CellMain / CellSub), aucune chasse fixe ; plus de
  // colonne « Score » (le score reste sur la fiche du dossier).
  const columns: Column<MatchQueueItem>[] = useMemo(
    () => [
      {
        key: 'refA',
        header: t('matching.col.ref'),
        render: (r) => (
          // Retour client 16/12 : le n° de dossier seul, sans la référence de rapprochement MAT-….
          <CellMain className="mt-ref-id">{dossierNumber(r)}</CellMain>
        ),
      },
      {
        key: 'createdAt',
        header: t('matching.col.createdAt'),
        sortable: true,
        render: (r) => {
          const [date, time] = formatStamp(r.at, locale).split(' ');
          return (
            <>
              <CellMain className="is-date">{date}</CellMain>
              {time ? <CellSub>{time}</CellSub> : null}
            </>
          );
        },
      },
      {
        key: 'accidentDate',
        header: t('matching.col.accidentDate'),
        sortable: true,
        render: (r) => {
          const date = formatPartyDate(r.accidentDateA, locale);
          return date ? <CellMain className="is-date">{date}</CellMain> : null;
        },
      },
      // Parties : logo, agence, « CODE · agence », puis l'immatriculation.
      {
        key: 'partyA',
        header: t('matching.col.partyA'),
        render: (r) => (
          <ListParty company={r.companyA} agency={r.agencyA} agencyName={agencyName(r.companyA, r.agencyA)}>
            {r.plateA ? <MaskedValue value={r.plateA} /> : null}
          </ListParty>
        ),
      },
      {
        key: 'partyB',
        header: t('matching.col.partyB'),
        // Partie B toujours affichée : sans déclaration B, la compagnie (et l'agence) désignée par la déclaration A.
        // Immatriculation (retour client 16/12) : celle de B une fois déclaré, sinon celle que A a déclarée.
        render: (r) => {
          const companyB = r.companyB ?? r.adverseCompany;
          if (!companyB) return null;
          const plateB = (r.companyB && r.plateB) || r.declaredPlateB;
          return (
            <ListParty company={companyB} agency={r.agencyB} agencyName={agencyName(companyB, r.agencyB)}>
              {plateB ? <MaskedValue value={plateB} /> : null}
            </ListParty>
          );
        },
      },
      { key: 'status', header: t('matching.col.status'), render: (r) => <StatusPill row={r} recours={recoursOf(r)} t={t} /> },
      {
        key: 'stage',
        header: t('matching.col.stage'),
        render: (r) => {
          const rec = recoursOf(r);
          const stage = dossierStage(r, rec);
          return (
            <span className="mt-stage-cell">
              <Tag tone={stageTone(stage.key)}>{t(`matching.dossier.stage.${stage.key}` as TranslationKey)}</Tag>
              {/* Retour client 16/12 : la référence du recours ouvre sa fiche, sans déclencher le clic de la ligne. */}
              {rec ? (
                <Link
                  href={`/exchanges/${encodeURIComponent(rec.id)}`}
                  className="list-link"
                  aria-label={t('matching.recours.open').replace('{ref}', rec.reference)}
                  onClick={(e) => e.stopPropagation()}
                >
                  {rec.reference}
                  <ArrowUpRight size={14} strokeWidth={2} aria-hidden="true" />
                </Link>
              ) : null}
            </span>
          );
        },
      },
    ],
    [t, locale, recoursOf, agencyName],
  );

  return (
    <div className="mt-screen list-screen">
      <FolioHeader title={t('matching.title')} />

      {/* Retours client 01/12 et 02/12 : recherche puis liste déroulante de statut, dans la carte de filtres. */}
      <div className="sheet list-filters">
        <SearchInput
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          ariaLabel={t('matching.search.aria')}
          placeholder={t('matching.search.placeholder')}
        />
        <FilterSelect
          label={t('matching.filter.status')}
          value={filter}
          onChange={changeFilter}
          options={[
            { value: 'TOUS', label: t('matching.tab.tous') },
            { value: 'AUTO', label: t('matching.tab.auto') },
            { value: 'A_CONFIRMER', label: t('matching.tab.aConfirmer') },
            { value: 'NON_APPARIES', label: t('matching.tab.nonApparies') },
            // Retour client 2026-11-11 : les dossiers réglés quittent « Non apparié » — ils ont leur propre filtre.
            { value: 'REGLES', label: t('matching.tab.regles') },
          ]}
        />
      </div>

      <div className="sheet list-card mt-queue">
        <div className="list-card-head">
          <h2 className="list-card-title">
            {t('matching.queue.title')}
            {queueQuery.data ? <span className="list-count">{queueQuery.data.total.toLocaleString(locale)}</span> : null}
          </h2>
          <button
            type="button"
            className="lbtn lbtn-secondary"
            onClick={() => exportMutation.mutate()}
            disabled={exportMutation.isPending}
            aria-label={t('matching.export.aria')}
            title={t('matching.export.note')}
          >
            <Download size={16} strokeWidth={2} aria-hidden="true" />
            {t('matching.export.button')}
          </button>
        </div>
        {queueQuery.isLoading ? (
          <p className="pad">{t('common.loading')}</p>
        ) : queueQuery.error ? (
          <div className="pad">
            <div className="note ko" role="alert">
              <span>{t('common.error')}</span>
              <button type="button" onClick={() => queueQuery.refetch()}>
                {t('common.retry')}
              </button>
            </div>
          </div>
        ) : (
          <Table
            variant="list"
            columns={columns}
            rows={items}
            page={queueQuery.data?.page ?? 1}
            total={queueQuery.data?.total ?? 0}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            onRowClick={(r) => router.push(`/matching/${r.id}`)}
            getRowKey={(r) => r.id}
            sort={sort}
            onSortChange={changeSort}
          />
        )}
      </div>
    </div>
  );
}
