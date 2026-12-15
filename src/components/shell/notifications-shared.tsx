'use client';

import Link from 'next/link';
import { QueryKey, useMutation, useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiPath, apiPost } from '@/lib/api-client';
import { formatDate, formatDateTime } from '@/lib/date-format';
import type { NotificationList, NotificationView } from '@/lib/types';

/** Toutes les listes de notifications (menu de la cloche, page « Notifications ») partagent ce préfixe. */
export const NOTIFICATIONS_QUERY_KEY = ['notifications'] as const;

/**
 * Refonte UX 14/12 : date d'une notification en relatif — « À l'instant », « Il y a 12 min », « Il y a 3 h »,
 * « Hier », puis la date (JJ/MM/AAAA).
 */
export function formatRelative(iso: string, t: (k: TranslationKey) => string, now: Date = new Date()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return t('time.justNow');
  if (minutes < 60) return t('time.minutesAgo').replace('{n}', String(minutes));
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (at >= startOfToday) return t('time.hoursAgo').replace('{n}', String(Math.floor(minutes / 60)));
  const startOfYesterday = new Date(startOfToday.getTime() - 24 * 3_600_000);
  if (at >= startOfYesterday) return t('time.yesterday');
  return formatDate(at);
}

/**
 * Lecture d'une notification et « Tout marquer comme lu », avec mise à jour optimiste de la liste `listKey` :
 * le point « non lue » disparaît tout de suite, toutes les listes sont relues ensuite. Une relecture déjà en vol
 * (sondage, signal temps réel) est annulée : elle ramènerait l'état « non lue ».
 */
export function useNotificationActions(listKey: QueryKey) {
  const queryClient = useQueryClient();
  const markLocally = (ids: string[] | 'all') => {
    void queryClient.cancelQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
    queryClient.setQueryData<NotificationList>(listKey, (prev) => {
      if (!prev) return prev;
      const touched = prev.items.filter((n) => !n.read && (ids === 'all' || ids.includes(n.id))).length;
      return {
        ...prev,
        items: prev.items.map((n) => (ids === 'all' || ids.includes(n.id) ? { ...n, read: true } : n)),
        unreadCount: ids === 'all' ? 0 : Math.max(0, prev.unreadCount - touched),
      };
    });
  };
  const refresh = () => void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
  const readOne = useMutation({ mutationFn: (id: string) => apiPost<void>(apiPath`/notifications/${id}/read`), onSettled: refresh });
  // « Tout marquer comme lu » s'arrête à la plus récente notification affichée : une notification arrivée entre
  // l'affichage et le clic reste non lue.
  const readAll = useMutation({
    mutationFn: (upTo?: string) => apiPost<void>(upTo ? apiPath`/notifications/read-all?upTo=${upTo}` : '/notifications/read-all'),
    onSettled: refresh,
  });
  return {
    open: (n: NotificationView) => {
      if (n.read) return;
      markLocally([n.id]);
      readOne.mutate(n.id);
    },
    readAll: (items: NotificationView[]) => {
      markLocally('all');
      readAll.mutate(items[0]?.createdAt);
    },
    readingAll: readAll.isPending,
  };
}

/** Une notification : fond gris si non lue, titre, description, date relative ; un clic mène à l'élément visé. */
export function NotificationRow({ n, onOpen }: { n: NotificationView; onOpen: (n: NotificationView) => void }) {
  const { t } = useI18n();
  return (
    <Link href={n.href} className={`tb-notif-item${n.read ? '' : ' is-unread'}`} onClick={() => onOpen(n)}>
      <span className="tb-notif-text">
        {/* Nom accessible = contenu du lien (titre, description, date), précédé de « Non lue ». */}
        {n.read ? null : <span className="tb-notif-sr">{`${t('shell.notifications.unreadOne')} : `}</span>}
        <span className="tb-notif-desc">{n.title}</span>
        <span className="tb-notif-body">{n.body}</span>
        <time className="tb-notif-meta" dateTime={n.createdAt} title={formatDateTime(n.createdAt)}>
          {formatRelative(n.createdAt, t)}
        </time>
      </span>
    </Link>
  );
}
