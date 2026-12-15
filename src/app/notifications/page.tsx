'use client';

import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { NOTIFICATIONS_QUERY_KEY, NotificationRow, useNotificationActions } from '@/components/shell/notifications-shared';
import { useI18n } from '@/i18n/provider';
import { apiGet } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import type { NotificationList } from '@/lib/types';

/** Notifications par page (pagination serveur : `limit` / `offset`). */
const PAGE_SIZE = 20;
const pageKey = (page: number) => [...NOTIFICATIONS_QUERY_KEY, 'all', page] as const;

/**
 * Refonte UX 14/12 — page « Notifications » (lien « Voir toutes les notifications » du menu de la cloche) : toutes
 * les notifications de l'utilisateur (`GET /notifications`, ciblées par le serveur), même présentation que le menu,
 * paginées par 20 (retour client 15/12).
 */
export default function NotificationsPage() {
  const { t } = useI18n();
  const { me } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const actions = useNotificationActions(pageKey(page));
  const query = useQuery({
    queryKey: pageKey(page),
    queryFn: () => apiGet<NotificationList>('/notifications', { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    enabled: !!me,
    placeholderData: keepPreviousData,
  });
  const items = query.data?.items ?? [];
  const unread = query.data?.unreadCount ?? 0;
  const total = query.data?.total ?? items.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // Une page devenue vide (notifications sorties de la fenêtre de conservation) ramène à la dernière page existante.
  useEffect(() => {
    if (query.data && page > pageCount) setPage(pageCount);
  }, [query.data, page, pageCount]);

  // « Tout marquer comme lu » s'arrête à la plus récente notification connue — celle de la première page si elle a
  // été lue, sinon la première de la page affichée.
  const readAll = () => {
    const first = queryClient.getQueryData<NotificationList>(pageKey(1))?.items ?? items;
    actions.readAll(first);
  };

  const goTo = (p: number) => {
    setPage(p);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="notif-screen">
      <FolioHeader title={t('shell.notifications.title')} />
      <div className="sheet">
        <div className="sheet-head">
          <span>{unread > 0 ? `${unread} ${t('shell.notifications.unread')}` : t('shell.notifications.title')}</span>
          {unread > 0 ? (
            <button type="button" className="tb-notif-readall" disabled={actions.readingAll} onClick={readAll}>
              {t('shell.notifications.markAllRead')}
            </button>
          ) : null}
        </div>
        <div className="sheet-body">
          {query.isLoading ? (
            <p>{t('common.loading')}</p>
          ) : query.error ? (
            <div className="note ko" role="alert">
              <span>{t('common.error')}</span>
              <button type="button" onClick={() => query.refetch()}>
                {t('common.retry')}
              </button>
            </div>
          ) : items.length === 0 ? (
            <p className="tb-notif-status">{t('shell.notifications.empty')}</p>
          ) : (
            <ul className="tb-notif-list notif-page-list" aria-busy={query.isPlaceholderData || undefined}>
              {items.map((n) => (
                <li key={n.id}>
                  <NotificationRow n={n} onOpen={actions.open} />
                </li>
              ))}
            </ul>
          )}
        </div>
        {total > PAGE_SIZE ? (
          <div className="pager notif-pager">
            <span>
              {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} {t('common.of')} {total} · {t('common.page')} {page} / {pageCount}
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" aria-label={t('common.previous')} disabled={page <= 1 || query.isFetching} onClick={() => goTo(page - 1)}>
                <ChevronLeft size={16} strokeWidth={2} aria-hidden="true" />
              </button>
              <button type="button" aria-label={t('common.next')} disabled={page >= pageCount || query.isFetching} onClick={() => goTo(page + 1)}>
                <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
