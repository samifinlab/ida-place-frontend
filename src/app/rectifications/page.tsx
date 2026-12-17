'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ReactNode, useEffect, useState } from 'react';
import { RevisionChangeLines, RevisionStatusTag, useImportColumns } from '@/components/dossier/rectification-shared';
import { FolioHeader } from '@/components/FolioHeader';
import { CellMain, CellSub } from '@/components/ui/Cell';
import { SearchInput } from '@/components/ui/SearchField';
import { Column, Table } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { Tag } from '@/components/ui/Tag';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { formatDate, formatTime } from '@/lib/date-format';
import { counterpartCompany, isAdverseDeadlineSoon, normalizeRectificationList, parseRectificationFilter, rectificationHref } from '@/lib/rectification';
import { isCompanyActor } from '@/lib/recours-actions';
import { RECTIFICATION_FILTERS, RectificationFilter, RectificationItem } from '@/lib/types';

type SortKey = 'requestedAt' | 'deadline';

const PAGE_SIZE = 6; // pagination fixe 6/p (A.5)
/** Dernier filtre choisi, rétabli au retour d'une page de détail (mémoire de l'onglet du navigateur). */
const FILTER_MEMORY_KEY = 'ida.rectifications.filter';
/** Filtres sans objet pour la place (elle n'envoie ni ne reçoit de demande). */
const COMPANY_ONLY_FILTERS: readonly RectificationFilter[] = ['ENVOYEES', 'RECUES'];

function readFilterMemory(): RectificationFilter {
  try {
    return parseRectificationFilter(window.sessionStorage.getItem(FILTER_MEMORY_KEY));
  } catch {
    return 'TOUTES';
  }
}

function writeFilterMemory(filter: RectificationFilter) {
  try {
    window.sessionStorage.setItem(FILTER_MEMORY_KEY, filter);
  } catch {
    // Stockage indisponible (navigation privée) : le filtre n'est simplement pas mémorisé.
  }
}

/** Date (CellMain, poids 500) puis heure (CellSub) ; demande close : date en encre secondaire. */
function DateCell({ iso, muted = false, children }: { iso?: string; muted?: boolean; children?: ReactNode }) {
  const date = formatDate(iso);
  if (!date) return null;
  const time = formatTime(iso);
  return (
    <>
      <CellMain className={muted ? 'is-date rx-date-closed' : 'is-date'}>{date}</CellMain>
      {time || children ? (
        <CellSub>
          {time}
          {children ? <> {children}</> : null}
        </CellSub>
      ) : null}
    </>
  );
}

/**
 * Écran « Rectifications » (retours client 30/11) : TOUTES les demandes de rectification de l'appelant
 * (`GET /rectifications`, périmètre appliqué par le serveur), filtrées par statut (envoyées, reçues,
 * acceptées, refusées) et par n° de dossier. Un clic sur une ligne (ou Entrée sur le lien du dossier)
 * ouvre la demande sur sa propre page (`/rectifications/[id]`), où l'adverse l'accepte ou la refuse.
 */
export default function RectificationsPage() {
  const { t, locale } = useI18n();
  const { me } = useAuth();
  const router = useRouter();
  const columns = useImportColumns();
  const companyActor = isCompanyActor(me ?? undefined);

  const [filter, setFilter] = useState<RectificationFilter>('TOUTES');
  const [restored, setRestored] = useState(false);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  // Retour client 16/12 : tri par en-tête (« Créée le » par défaut, plus récentes d'abord ; « Échéance »).
  const [sort, setSort] = useState<{ key: SortKey; order: 'asc' | 'desc' }>({ key: 'requestedAt', order: 'desc' });

  // Filtre mémorisé rétabli après le montage (jamais au rendu serveur : pas d'écart d'hydratation).
  useEffect(() => {
    setFilter(readFilterMemory());
    setRestored(true);
  }, []);

  // Recherche envoyée au serveur après une courte pause de frappe.
  useEffect(() => {
    const handle = window.setTimeout(() => setQ(search.trim()), 300);
    return () => window.clearTimeout(handle);
  }, [search]);

  const filters = RECTIFICATION_FILTERS.filter((f) => companyActor || !COMPANY_ONLY_FILTERS.includes(f));
  const activeFilter = filters.includes(filter) ? filter : 'TOUTES';

  const query = useQuery({
    queryKey: ['rectifications', 'list', activeFilter, page, q, sort.key, sort.order],
    queryFn: async () =>
      normalizeRectificationList(
        await apiGet<unknown>('/rectifications', {
          filter: activeFilter,
          page,
          pageSize: PAGE_SIZE,
          q: q || undefined,
          sort: sort.key === 'deadline' ? 'adverseDeadline' : 'requestedAt',
          order: sort.order,
        }),
        page,
      ),
    enabled: !!me && restored,
    placeholderData: keepPreviousData,
  });

  function changeFilter(key: string) {
    const next = parseRectificationFilter(key);
    setFilter(next);
    setPage(1);
    writeFilterMemory(next);
  }

  // Même colonne : l'ordre s'inverse ; autre colonne : échéances les plus proches, créations les plus récentes d'abord.
  function changeSort(key: string) {
    if (key !== 'requestedAt' && key !== 'deadline') return;
    setSort((cur) => (cur.key === key ? { key, order: cur.order === 'asc' ? 'desc' : 'asc' } : { key, order: key === 'deadline' ? 'asc' : 'desc' }));
    setPage(1);
  }

  const open = (r: RectificationItem) => router.push(rectificationHref(r.id));
  const counts = query.data?.counts;

  const tableColumns: Column<RectificationItem>[] = [
    {
      key: 'claim',
      header: t('rectifications.col.claim'),
      render: (r) => {
        const ref = r.claimRef || r.claimId;
        return (
          <Link href={rectificationHref(r.id)} className="cell-main rx-row-link" aria-label={t('rectifications.row.open').replace('{ref}', ref)} onClick={(e) => e.stopPropagation()}>
            {ref}
          </Link>
        );
      },
    },
    ...(companyActor
      ? [
          {
            key: 'direction',
            header: t('rectifications.col.direction'),
            render: (r: RectificationItem) =>
              r.direction ? (
                <span className={`dir-pill ${r.direction === 'RECUE' ? 'in' : 'out'}`}>
                  {r.direction === 'RECUE' ? <ArrowDownLeft size={14} strokeWidth={2.2} aria-hidden="true" /> : <ArrowUpRight size={14} strokeWidth={2.2} aria-hidden="true" />}
                  {t(`rectifications.direction.${r.direction}` as TranslationKey)}
                </span>
              ) : null,
          },
        ]
      : []),
    {
      key: 'company',
      header: t('rectifications.col.company'),
      render: (r) => <CellMain className="is-date">{counterpartCompany(r)}</CellMain>,
    },
    {
      key: 'changes',
      header: t('rectifications.col.changes'),
      render: (r) => <RevisionChangeLines changes={r.changes} label={columns.label} />,
    },
    {
      key: 'motif',
      header: t('rectifications.col.motif'),
      render: (r) => <span className="rx-motif">{t(`rectification.motif.${r.motif}` as TranslationKey)}</span>,
    },
    {
      key: 'status',
      header: t('rectifications.col.status'),
      render: (r) => <RevisionStatusTag status={r.status} />,
    },
    {
      key: 'deadline',
      header: t('rectifications.col.deadline'),
      sortable: true,
      render: (r) => {
        const pending = r.status === 'A_ACCEPTER_ADVERSE';
        return (
          <DateCell iso={r.adverseDeadline} muted={!pending}>
            {pending && isAdverseDeadlineSoon(r.adverseDeadline) ? <Tag tone="ko">{t('rectification.adverse.deadline.soon')}</Tag> : null}
          </DateCell>
        );
      },
    },
    {
      key: 'requestedAt',
      header: t('rectifications.col.requestedAt'),
      sortable: true,
      render: (r) => <DateCell iso={r.requestedAt} />,
    },
  ];

  return (
    <div className="rx-screen list-screen">
      <FolioHeader title={t('rectifications.title')} />

      {/* Onglets selon le profil (la place n'a ni envoyées ni reçues) : affichés une fois le profil connu. */}
      {me ? (
        <div className="rx-toolbar">
          <Tabs
            variant="pill"
            ariaLabel={t('rectifications.filter.label')}
            items={filters.map((f) => ({
              key: f,
              label: t(`rectifications.filter.${f}` as TranslationKey),
              count: counts?.[f],
            }))}
            activeKey={activeFilter}
            onChange={changeFilter}
          />
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder={t('rectifications.search.placeholder')}
          />
        </div>
      ) : null}

      <div className="sheet list-card">
        <div className="list-card-head">
          <h2 className="list-card-title">
            {t('rectifications.list.title')}
            {query.data ? <span className="list-count">{query.data.total.toLocaleString(locale)}</span> : null}
          </h2>
        </div>
        <div className="rx-table">
          {query.isLoading || !restored || !me ? (
            <p className="pad">{t('common.loading')}</p>
          ) : query.error || !query.data ? (
            <div className="pad">
              <div className="note ko" role="alert">
                <span>{t('common.error')}</span>
                <button type="button" onClick={() => query.refetch()}>
                  {t('common.retry')}
                </button>
              </div>
            </div>
          ) : (
            <Table
              columns={tableColumns}
              rows={query.data.items}
              page={page}
              total={query.data.total}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
              onRowClick={open}
              getRowKey={(r) => r.id}
              emptyLabel={t('rectifications.list.empty')}
              sort={sort}
              onSortChange={changeSort}
              variant="list"
            />
          )}
        </div>
      </div>
    </div>
  );
}
