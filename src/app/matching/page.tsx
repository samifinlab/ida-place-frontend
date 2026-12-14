'use client';

import { useQuery, useMutation } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { apiErrorMessage, LabeledSelect } from '@/components/referential/fields';
import { PartyCell, useAgencyNames } from '@/components/ui/PartyCell';
import { MaskedValue } from '@/components/ui/Masked';
import { ScoreMeter, StatusPill, dossierNumber, stageTone, useRecoursByClaim } from '@/components/matching/matching-shared';
import { SearchField } from '@/components/ui/SearchField';
import { Table, Column } from '@/components/ui/Table';
import { Tag } from '@/components/ui/Tag';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet } from '@/lib/api-client';
import { buildCsv, downloadCsv } from '@/lib/csv';
import { formatDate, formatDateTime } from '@/lib/date-format';
import { DateTimeCell } from '@/components/ui/DateTimeCell';
import { dossierStage } from '@/lib/dossier-stage';
import { MatchCounters, MatchFilter, MatchQueueItem, MatchThresholds } from '@/lib/types';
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
 * Date du sinistre d'une partie (`accidentDateA`/`accidentDateB`, déjà
 * renvoyées par l'API — retour client 2026-11-05) : affichée sous la plaque
 * dans les colonnes Partie A/B, les deux critères (plaque, date) sur
 * lesquels se fait réellement l'appariement restant visibles côte à côte.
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

  const thresholdsQuery = useQuery({
    queryKey: ['matching', 'thresholds'],
    queryFn: () => apiGet<MatchThresholds>('/matching/thresholds'),
  });
  const thresholds = thresholdsQuery.data;

  const queueQuery = useQuery({
    queryKey: ['matching', 'queue', filter, page, search],
    queryFn: () => apiGet<Paginated<MatchQueueItem>>('/matching/queue', { filter, page, pageSize: PAGE_SIZE, q: search || undefined }),
  });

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
          t('matching.col.matchRef'),
          t('matching.col.createdAt'),
          t('matching.col.partyA'),
          t('matching.col.partyB'),
          t('matching.col.score'),
          t('matching.col.status'),
        ],
        res.items.map((r) => [dossierNumber(r), r.reference, formatStamp(r.at, locale), `${r.companyA} ${presentValue(r.plateA) ?? ''}`.trim(), r.companyB ? `${r.companyB} ${presentValue(r.plateB) ?? ''}`.trim() : r.adverseCompany ?? t('matching.noPartyB'), r.score, r.status]),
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

  const columns: Column<MatchQueueItem>[] = useMemo(
    () => [
      {
        key: 'refA',
        header: t('matching.col.ref'),
        render: (r) => (
          <span className="mt-ref">
            <span className="mono mt-ref-id">{dossierNumber(r)}</span>
            {/* Référence de rapprochement en petit sous le n° de dossier (client 06/12 : la date a sa propre colonne). */}
            {dossierNumber(r) === r.reference ? null : <span className="mono mt-ref-at">{r.reference}</span>}
          </span>
        ),
      },
      {
        key: 'createdAt',
        header: t('matching.col.createdAt'),
        render: (r) => <DateTimeCell value={r.at} />,
      },
      // Client 10/12 : parties au modèle de la synthèse mensuelle (logo, agence, « CODE · agence »), puis
      // l'immatriculation et la date de l'accident en petit.
      {
        key: 'partyA',
        header: t('matching.col.partyA'),
        render: (r) => (
          <PartyCell company={r.companyA} agency={r.agencyA} agencyName={agencyName(r.companyA, r.agencyA)}>
            <>
              <MaskedValue value={r.plateA} mono />
              {formatPartyDate(r.accidentDateA, locale) ? <span className="mono">· {formatPartyDate(r.accidentDateA, locale)}</span> : null}
            </>
          </PartyCell>
        ),
      },
      {
        key: 'partyB',
        header: t('matching.col.partyB'),
        // Partie B toujours affichée : sans déclaration B, la compagnie (et l'agence) désignée par la déclaration A.
        render: (r) => {
          const companyB = r.companyB ?? r.adverseCompany;
          if (!companyB) return null;
          return (
            <PartyCell company={companyB} agency={r.agencyB} agencyName={agencyName(companyB, r.agencyB)}>
              {r.companyB ? (
                <>
                  <MaskedValue value={r.plateB} mono />
                  {formatPartyDate(r.accidentDateB, locale) ? <span className="mono">· {formatPartyDate(r.accidentDateB, locale)}</span> : null}
                </>
              ) : null}
            </PartyCell>
          );
        },
      },
      { key: 'score', header: t('matching.col.score'), render: (r) => <ScoreMeter score={r.score} thresholds={thresholds} t={t} pending={!r.refB} /> },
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
              {rec ? <span className="mono mt-stage-ref">{rec.reference}</span> : null}
            </span>
          );
        },
      },
    ],
    [t, locale, thresholds, recoursOf, agencyName],
  );

  return (
    <div className="mt-screen">
      <FolioHeader title={t('matching.title')} />

      {/* Retours client 01/12 et 02/12 : même barre que l'écran « Dossiers » (recherche puis liste déroulante de
          statut, dans la même carte de filtres) à la place des onglets de statut. */}
      <div className="sheet">
        <div className="sheet-body" style={{ display: 'flex', gap: 'var(--s-3)', flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <SearchField
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            ariaLabel={t('matching.search.aria')}
            placeholder={t('matching.search.placeholder')}
          />
          <div style={{ minWidth: 200 }}>
            <LabeledSelect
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
        </div>
      </div>

      <div className="sheet mt-queue" style={{ marginTop: 'var(--s-3)' }}>
        <div className="sheet-head">
          <span>{t('matching.queue.title')}</span>
          <span className="mt-head-actions">
            <button
              type="button"
              className="mt-ghost"
              onClick={() => exportMutation.mutate()}
              disabled={exportMutation.isPending}
              aria-label={t('matching.export.aria')}
              title={t('matching.export.note')}
            >
              <Download size={14} strokeWidth={2} aria-hidden="true" />
              {t('matching.export.button')}
            </button>
          </span>
        </div>
        <div className="sheet-body flush">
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
              columns={columns}
              rows={items}
              page={queueQuery.data?.page ?? 1}
              total={queueQuery.data?.total ?? 0}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
              onRowClick={(r) => router.push(`/matching/${r.id}`)}
              getRowKey={(r) => r.id}
            />
          )}
        </div>
      </div>
    </div>
  );
}
