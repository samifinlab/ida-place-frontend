'use client';

import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '@/i18n/provider';

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  /** Alignement de l'en-tête et des cellules — `left` par défaut. Utile pour centrer une
      colonne dont le contenu est un badge (`Tag`) plutôt qu'un texte (retour client 2026-11-05). */
  align?: 'left' | 'center' | 'right';
  /** Retour client 2026-11-08 : en-tête cliquable qui alterne l'ordre croissant/décroissant (tri piloté par le parent, `sort`/`onSortChange`). */
  sortable?: boolean;
  /** Modèle de liste 16/12 : en-tête lu par les lecteurs d'écran seulement (ex. colonne « Action »). */
  headerHidden?: boolean;
}

export type SortOrder = 'asc' | 'desc';

/** Du texte est-il sélectionné dans la page (glisser pour sélectionner, double-clic sur un mot) ? */
export function hasTextSelection(): boolean {
  if (typeof window === 'undefined') return false;
  const selection = window.getSelection();
  return !!selection && !selection.isCollapsed && selection.toString().trim().length > 0;
}

/**
 * Tableau générique transverse `.t` (A.3), pagination FIXE 6 lignes/page
 * (A.5). La pagination est pilotée par le parent (`page`/`total`), pour
 * fonctionner aussi bien avec une liste déjà paginée côté API
 * (`{page,total,items}`, B.11) qu'avec un tableau local.
 */
export function Table<T>({
  columns,
  rows,
  page,
  total,
  pageSize = 6,
  onPageChange,
  onRowClick,
  getRowKey,
  selectedKey,
  sort,
  onSortChange,
  getRowClassName,
  emptyLabel,
  variant,
}: {
  columns: Column<T>[];
  rows: T[];
  page: number;
  total: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
  onRowClick?: (row: T) => void;
  getRowKey: (row: T) => string;
  /** Ligne mise en évidence (sélection courante d'un écran maître-détail). */
  selectedKey?: string;
  /** Colonne et ordre de tri courants (colonnes `sortable` uniquement). */
  sort?: { key: string; order: SortOrder };
  /** Clic sur l'en-tête d'une colonne `sortable` — le parent alterne l'ordre et relit les données. */
  onSortChange?: (key: string) => void;
  /** Classe supplémentaire d'une ligne (ex. `py-late` : paiement en retard, retour client 2026-11-11). */
  getRowClassName?: (row: T) => string | undefined;
  /** Message propre à l'écran quand la liste est vide (par défaut « Aucune donnée »). */
  emptyLabel?: string;
  /** Retour client 16/12 : `list` = modèle de liste (typo, en-têtes, pastilles et pagination, classe `.t-list`). */
  variant?: 'list';
}) {
  const { t } = useI18n();
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className={variant === 'list' ? 't-list' : undefined}>
      <div className="t-wrap">
        <table className="t">
          <thead>
            <tr>
              {columns.map((c) => {
                const active = c.sortable && sort?.key === c.key;
                const ariaSort = active ? (sort!.order === 'asc' ? 'ascending' : 'descending') : c.sortable ? 'none' : undefined;
                return (
                  <th key={c.key} style={c.align ? { textAlign: c.align } : undefined} aria-sort={ariaSort}>
                    {c.sortable && onSortChange ? (
                      <button type="button" className={active ? 't-sort active' : 't-sort'} onClick={() => onSortChange(c.key)}>
                        {c.header}
                        {active ? sort!.order === 'asc' ? <ArrowUp size={13} aria-hidden="true" /> : <ArrowDown size={13} aria-hidden="true" /> : <ArrowUpDown size={13} aria-hidden="true" />}
                      </button>
                    ) : active && variant === 'list' ? (
                      // Ordre imposé par le serveur (aucun tri au choix) : l'en-tête l'indique, sans bouton.
                      <span className="t-sort active">
                        {c.header}
                        {sort!.order === 'asc' ? <ArrowUp size={13} aria-hidden="true" /> : <ArrowDown size={13} aria-hidden="true" />}
                      </span>
                    ) : c.headerHidden ? (
                      <span className="sr-only">{c.header}</span>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} style={{ textAlign: 'center', color: 'var(--ink-3)' }}>
                  {emptyLabel ?? t('common.noData')}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  key={getRowKey(row)}
                  className={[onRowClick ? 'click' : '', selectedKey !== undefined && selectedKey === getRowKey(row) ? 'selected' : '', getRowClassName?.(row) ?? ''].filter(Boolean).join(' ') || undefined}
                  onClick={() => {
                    // Sélection de texte (ex. copier un n° de dossier) : on ne quitte pas la page, seul un vrai clic ouvre la ligne.
                    if (hasTextSelection()) return;
                    onRowClick?.(row);
                  }}
                >
                  {columns.map((c) => (
                    <td key={c.key} style={c.align ? { textAlign: c.align } : undefined}>
                      {c.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <span>
          {total === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} {t('common.of')} {total} · {t('common.page')} {page} / {pageCount}
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" aria-label={t('common.previous')} disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
            <ChevronLeft size={16} strokeWidth={2} aria-hidden="true" />
          </button>
          <button type="button" aria-label={t('common.next')} disabled={page >= pageCount} onClick={() => onPageChange(page + 1)}>
            <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
