'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Download, Search, ShieldCheck } from 'lucide-react';
import { TruncationNote } from '@/components/ui/TruncationNote';
import { FolioHeader } from '@/components/FolioHeader';
import { PlaceOnlyGuard } from '@/components/PlaceOnlyGuard';
import { useToast } from '@/components/ui/Toast';
import { hasTextSelection } from '@/components/ui/Table';
import { useI18n } from '@/i18n/provider';
import { apiGet, apiGetBlob } from '@/lib/api-client';
import { fetchAllPages } from '@/lib/paginate';
import { buildLedgerCsv, downloadBlob, downloadCsv } from '@/lib/csv';
import { useRealtime } from '@/lib/realtime';
import { LedgerEntry, LedgerVerifyResult } from '@/lib/types';
import { formatDateTime } from '@/lib/date-format';
import { ledgerEventLabel } from './ledger-events';

/** Retour client 15/12 (nouvelle maquette) : 8 entrées par page. */
const PAGE_SIZE = 8;

// Polling de repli : le back n'émet pas encore `ledger.appended` ; le polling garantit un écran à jour
// (règle d'or : jamais le temps réel seul).
const POLL_INTERVAL_MS = 30_000;

const TYPE_FILTER_ALL = '__ALL__';

type PeriodPreset = 'all' | 'today' | 'last7' | 'last30' | 'custom';
/** Période étudiée : préréglage, ou bornes saisies (jours `AAAA-MM-JJ`, inclus). */
interface Period {
  preset: PeriodPreset;
  from?: string;
  to?: string;
}

type Entry = LedgerEntry & { seq: number };
type T = (key: Parameters<ReturnType<typeof useI18n>['t']>[0]) => string;

const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayLabel = (day: string) => day.split('-').reverse().join('/');
const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

/** Bornes jour (incluses) d'un préréglage, relatives à aujourd'hui. */
function presetDays(preset: PeriodPreset): { from?: string; to?: string } {
  const today = new Date();
  const daysAgo = (n: number) => isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() - n));
  if (preset === 'today') return { from: daysAgo(0), to: daysAgo(0) };
  if (preset === 'last7') return { from: daysAgo(6), to: daysAgo(0) };
  if (preset === 'last30') return { from: daysAgo(29), to: daysAgo(0) };
  return {};
}

/** Bornes ISO envoyées à l'API : début du premier jour, fin du dernier (heure locale). */
function periodBounds(period: Period): { from?: string; to?: string } {
  const days = period.preset === 'custom' ? { from: period.from, to: period.to } : presetDays(period.preset);
  const [fy, fm, fd] = (days.from ?? '').split('-').map(Number);
  const [ty, tm, td] = (days.to ?? '').split('-').map(Number);
  return {
    from: days.from ? new Date(fy, fm - 1, fd, 0, 0, 0, 0).toISOString() : undefined,
    to: days.to ? new Date(ty, tm - 1, td, 23, 59, 59, 999).toISOString() : undefined,
  };
}

function periodLabel(period: Period, t: T): string {
  if (period.preset !== 'custom') return t(`ledger.period.${period.preset}`);
  if (period.from && period.to) return fill(t('ledger.period.range'), { from: dayLabel(period.from), to: dayLabel(period.to) });
  if (period.from) return fill(t('ledger.period.since'), { from: dayLabel(period.from) });
  if (period.to) return fill(t('ledger.period.until'), { to: dayLabel(period.to) });
  return t('ledger.period.all');
}

/**
 * Résumé lisible d'une entrée : certains `summary` sont un objet JSON sérialisé par le back — affiché
 * « clé valeur · clé valeur » (mise en forme seule). Un résumé texte est rendu tel quel.
 */
function formatSummary(summary: string): string {
  const s = summary.trim();
  if (!s.startsWith('{')) return summary;
  try {
    const obj = JSON.parse(s) as unknown;
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return summary;
    return Object.entries(obj as Record<string, unknown>)
      .map(([k, v]) => {
        if (v === null || v === undefined) return k;
        if (Array.isArray(v)) return `${k} ${v.map((x) => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(', ')}`;
        if (typeof v === 'object') return `${k} ${JSON.stringify(v)}`;
        return `${k} ${String(v)}`;
      })
      .join(' · ');
  } catch {
    return summary;
  }
}

/** Cible : un identifiant technique (UUID) est abrégé, la référence métier (MAT-…, REC-…) reste entière. */
function shortRef(ref: string): string {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(ref) ? `${ref.slice(0, 8)}…` : ref;
}

/** Horodatage complet, à la seconde (détail d'une entrée). */
function formatSeconds(iso: string): string {
  const d = new Date(iso);
  return `${formatDateTime(iso)}:${pad(d.getSeconds())}`;
}

/** SEC-05/SEC-21 : écran réservé aux rôles de la place (403 pour un rôle compagnie). */
export default function LedgerPage() {
  return (
    <PlaceOnlyGuard titleKey="ledger.title">
      <LedgerContent />
    </PlaceOnlyGuard>
  );
}

function LedgerContent() {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const [period, setPeriod] = useState<Period>({ preset: 'all' });
  const [typeFilter, setTypeFilter] = useState(TYPE_FILTER_ALL);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [scrollTo, setScrollTo] = useState<string | null>(null);
  const bounds = useMemo(() => periodBounds(period), [period]);

  const listQuery = useQuery({
    queryKey: ['ledger', 'list', bounds.from ?? null, bounds.to ?? null],
    // `GET /ledger` est paginé (pageSize ≤ 100, SEC-13) : pages successives jusqu'au plafond `FETCH_ALL_MAX_ITEMS`.
    queryFn: () => fetchAllPages<LedgerEntry>('/ledger', { from: bounds.from, to: bounds.to }),
    refetchInterval: POLL_INTERVAL_MS,
  });

  const verifyQuery = useQuery({
    queryKey: ['ledger', 'verify'],
    queryFn: () => apiGet<LedgerVerifyResult>('/ledger/verify'),
    refetchInterval: POLL_INTERVAL_MS,
  });

  // SEC-07 : invalide `['ledger', …]` (liste + vérification), rechargées par l'API.
  useRealtime(['ledger.appended']);

  const entries = useMemo<Entry[]>(() => (listQuery.data?.items ?? []).map((e, i) => ({ ...e, seq: e.seq ?? i + 1 })), [listQuery.data]);
  const newestFirst = useMemo(() => [...entries].sort((a, b) => b.seq - a.seq), [entries]);

  const typeCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of entries) m.set(e.type, (m.get(e.type) ?? 0) + 1);
    return m;
  }, [entries]);
  const types = useMemo(() => [...typeCounts.keys()].sort((a, b) => ledgerEventLabel(a, locale).localeCompare(ledgerEventLabel(b, locale), locale)), [typeCounts, locale]);

  const filtered = useMemo(() => {
    let list = newestFirst;
    if (typeFilter !== TYPE_FILTER_ALL) list = list.filter((e) => e.type === typeFilter);
    const q = search.trim().toLowerCase();
    if (q) list = list.filter((e) => [e.ref, e.actor, e.hash, e.prevHash ?? '', e.summary, `#${e.seq}`].some((v) => v.toLowerCase().includes(q)));
    return list;
  }, [newestFirst, typeFilter, search]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const nf = (n: number) => n.toLocaleString(locale);
  const totalEntries = listQuery.data?.total ?? entries.length;

  // Intégrité : entrée où la chaîne est rompue (désignée par son numéro), et celle qui la précède dans le journal.
  const verify = verifyQuery.data;
  const broken = verify && !verify.valid && verify.brokenAt ? entries.find((e) => e.id === verify.brokenAt) : undefined;
  const brokenLink = verify?.reason === 'BROKEN_LINK';
  const prevOfBroken = broken ? entries.filter((e) => e.seq < broken.seq).reduce<Entry | undefined>((best, e) => (!best || e.seq > best.seq ? e : best), undefined) : undefined;
  const prevSeq = broken ? (prevOfBroken?.seq ?? broken.seq - 1) : undefined;

  useEffect(() => {
    if (!scrollTo) return;
    document.getElementById(`lg-row-${scrollTo}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setScrollTo(null);
  }, [scrollTo, safePage]);

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** « Voir l'entrée » : retire les filtres qui la masquent, ouvre sa page et son détail. */
  function goToEntry(entry: Entry) {
    let list = filtered;
    if (!filtered.some((e) => e.id === entry.id)) {
      setTypeFilter(TYPE_FILTER_ALL);
      setSearch('');
      list = newestFirst;
    }
    const index = list.findIndex((e) => e.id === entry.id);
    setPage(Math.floor(Math.max(index, 0) / PAGE_SIZE) + 1);
    setExpanded((prev) => new Set(prev).add(entry.id));
    setScrollTo(entry.id);
  }

  function onVerifyClick() {
    void verifyQuery.refetch().then((res) => {
      if (!res.data) return;
      const at = res.data.brokenAt ? entries.find((e) => e.id === res.data?.brokenAt) : undefined;
      toast(res.data.valid ? t('ledger.verify.valid') : at ? fill(t('ledger.broken.banner'), { seq: at.seq }) : t('ledger.verify.invalid'), res.data.valid ? 'ok' : 'ko');
    });
  }

  const [exporting, setExporting] = useState(false);
  // Retours 22/11 : export COMPLET côté serveur (période et type appliqués). Avec une recherche (filtre de l'écran
  // seulement), on exporte exactement les entrées affichées.
  async function onExport() {
    const fileName = `journal-scelle-${new Date().toISOString().slice(0, 10)}.csv`;
    if (search.trim()) {
      if (filtered.length > 0) downloadCsv(fileName, buildLedgerCsv(filtered));
      return;
    }
    setExporting(true);
    try {
      const blob = await apiGetBlob('/ledger/export', { from: bounds.from, to: bounds.to, type: typeFilter !== TYPE_FILTER_ALL ? typeFilter : undefined });
      downloadBlob(fileName, blob);
    } catch {
      toast(t('common.error'), 'ko');
    } finally {
      setExporting(false);
    }
  }

  const resetPaging = () => {
    setPage(1);
    setExpanded(new Set());
  };

  return (
    <div className="lg-screen">
      <FolioHeader
        title={t('ledger.title')}
        subtitle={t('ledger.subtitle')}
        actions={
          <>
            <button type="button" className="lg-btn-outline" onClick={() => void onExport()} disabled={filtered.length === 0 || exporting} title={t('ledger.export.note')}>
              <Download size={15} aria-hidden="true" />
              {t('ledger.export.button')}
            </button>
            <button type="button" className="btn-primary lg-verify" onClick={onVerifyClick} disabled={verifyQuery.isFetching}>
              <ShieldCheck size={16} aria-hidden="true" />
              {t('ledger.verify.cta')}
            </button>
          </>
        }
      />

      <section className="sheet lg-sheet" aria-labelledby="lg-register-title">
        <div className="lg-head">
          <div>
            <h2 id="lg-register-title">{t('ledger.list.title')}</h2>
            <p className="lg-head-sub">
              {fill(t('ledger.list.total'), { count: nf(totalEntries) })}
              {verify?.valid ? (
                <span className="lg-ok">
                  <Check size={13} strokeWidth={2.4} aria-hidden="true" />
                  {t('ledger.integrity.ok')}
                </span>
              ) : null}
            </p>
          </div>
          <div className="lg-filters">
            <select
              className="lg-select"
              value={typeFilter}
              aria-label={t('ledger.filter.allTypes')}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                resetPaging();
              }}
            >
              <option value={TYPE_FILTER_ALL}>
                {t('ledger.filter.allTypes')} ({nf(entries.length)})
              </option>
              {types.map((ty) => (
                <option key={ty} value={ty}>
                  {ledgerEventLabel(ty, locale)} ({nf(typeCounts.get(ty) ?? 0)})
                </option>
              ))}
            </select>
            <label className="lg-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  resetPaging();
                }}
                aria-label={t('ledger.search.placeholder')}
                placeholder={t('ledger.search.placeholder')}
              />
            </label>
            <PeriodMenu
              value={period}
              onChange={(p) => {
                setPeriod(p);
                resetPaging();
              }}
            />
          </div>
        </div>

        {verify && !verify.valid ? (
          <IntegrityBanner verify={verify} broken={broken} brokenLink={brokenLink} prevSeq={prevSeq} onView={broken ? () => goToEntry(broken) : undefined} />
        ) : null}

        <TruncationNote truncated={listQuery.data?.truncated} shown={entries.length} total={listQuery.data?.total ?? 0} />

        {listQuery.isLoading ? (
          <p className="lg-empty">{t('common.loading')}</p>
        ) : listQuery.error ? (
          <div className="note ko lg-error" role="alert">
            <span>{t('common.error')}</span>
            <button type="button" onClick={() => listQuery.refetch()}>
              {t('common.retry')}
            </button>
          </div>
        ) : pageRows.length === 0 ? (
          <p className="lg-empty">{t('common.noData')}</p>
        ) : (
          <div className="lg-table-wrap">
            <table className="lg-table">
              <thead>
                <tr>
                  <th scope="col">{t('ledger.col.seq')}</th>
                  <th scope="col">{t('ledger.col.event')}</th>
                  <th scope="col">{t('ledger.col.target')}</th>
                  <th scope="col">{t('ledger.col.actor')}</th>
                  <th scope="col">{t('ledger.col.date')}</th>
                  <th scope="col">{t('ledger.col.hash')}</th>
                  <th scope="col">
                    <span className="lg-sr">{t('ledger.expand')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((entry) => (
                  <LedgerRow
                    key={entry.id}
                    entry={entry}
                    open={expanded.has(entry.id)}
                    onToggle={() => toggle(entry.id)}
                    broken={broken?.id === entry.id ? (brokenLink ? 'link' : 'hash') : undefined}
                    prevSeq={prevSeq}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="pager lg-pager">
          <span>
            {filtered.length === 0 ? 0 : nf((safePage - 1) * PAGE_SIZE + 1)}–{nf(Math.min(safePage * PAGE_SIZE, filtered.length))} {t('common.of')} {nf(filtered.length)} · {t('common.page')} {nf(safePage)} / {nf(pageCount)}
          </span>
          <div className="lg-pager-btns">
            <button
              type="button"
              aria-label={t('common.previous')}
              disabled={safePage <= 1}
              onClick={() => {
                setPage(safePage - 1);
                setExpanded(new Set());
              }}
            >
              <ChevronLeft size={16} strokeWidth={2} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={t('common.next')}
              disabled={safePage >= pageCount}
              onClick={() => {
                setPage(safePage + 1);
                setExpanded(new Set());
              }}
            >
              <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

/** Bandeau d'intégrité (chaîne rompue, journal vide, ancre incohérente), avec accès direct à l'entrée en cause. */
function IntegrityBanner({
  verify,
  broken,
  brokenLink,
  prevSeq,
  onView,
}: {
  verify: LedgerVerifyResult;
  broken?: Entry;
  brokenLink: boolean;
  prevSeq?: number;
  onView?: () => void;
}) {
  const { t } = useI18n();
  let title: string | null = null;
  let body: string;
  if (verify.brokenAt && broken) {
    title = fill(t('ledger.broken.banner'), { seq: broken.seq });
    body = brokenLink ? fill(t('ledger.broken.link'), { prev: prevSeq ?? broken.seq - 1 }) : t('ledger.broken.mismatch');
  } else if (verify.brokenAt) {
    body = t('ledger.broken.unknownEntry');
  } else if (verify.reason === 'EMPTY') {
    body = t('ledger.integrity.empty');
  } else {
    body = t('ledger.integrity.head');
  }
  return (
    <div className={`lg-banner${verify.reason === 'EMPTY' ? ' is-neutral' : ''}`} role="alert">
      <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" />
      <p>
        {title ? <strong>{title}</strong> : null} {body}
      </p>
      {onView ? (
        <button type="button" className="lg-banner-link" onClick={onView}>
          {t('ledger.broken.view')}
        </button>
      ) : null}
    </div>
  );
}

/** Ligne du registre et son détail dépliable (empreintes complètes, horodatage à la seconde). */
function LedgerRow({ entry, open, onToggle, broken, prevSeq }: { entry: Entry; open: boolean; onToggle: () => void; broken?: 'link' | 'hash'; prevSeq?: number }) {
  const { t, locale } = useI18n();
  const detailId = `lg-detail-${entry.id}`;
  const [day, time] = formatDateTime(entry.at).split(' ');
  const actor = entry.actor === 'system' ? t('ledger.actor.system') : entry.actor;
  const summary = formatSummary(entry.summary);
  return (
    <Fragment>
      <tr id={`lg-row-${entry.id}`} className={`lg-row${broken ? ' is-broken' : ''}${open ? ' is-open' : ''}`} onClick={() => !hasTextSelection() && onToggle()}>
        <td className="lg-seq mono">#{entry.seq}</td>
        <td className="lg-event">
          <div className="lg-event-title">
            <strong>{ledgerEventLabel(entry.type, locale)}</strong>
            {broken ? <span className="lg-broken-tag">{t('ledger.verify.invalid')}</span> : null}
          </div>
          <div className="lg-event-sum" title={summary}>
            {summary}
          </div>
        </td>
        <td className="lg-target mono" title={entry.ref}>
          {shortRef(entry.ref)}
        </td>
        <td className="lg-actor">{actor}</td>
        <td className="lg-date mono">
          {day}
          <br />
          {time}
        </td>
        <td className="lg-hash">
          <dl>
            <dt>{t('ledger.hash.current')}</dt>
            <dd className={`mono${broken === 'hash' ? ' is-bad' : ''}`}>{entry.hash.slice(0, 10)}</dd>
            <dt>{t('ledger.hash.prev')}</dt>
            <dd className={`mono${broken === 'link' ? ' is-bad' : ''}`}>{entry.prevHash ? entry.prevHash.slice(0, 6) : ''}</dd>
          </dl>
        </td>
        <td className="lg-toggle-cell">
          <button
            type="button"
            className="lg-toggle"
            aria-expanded={open}
            aria-controls={open ? detailId : undefined}
            aria-label={`${open ? t('ledger.collapse') : t('ledger.expand')} #${entry.seq}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
          >
            {open ? <ChevronUp size={16} strokeWidth={2} aria-hidden="true" /> : <ChevronDown size={16} strokeWidth={2} aria-hidden="true" />}
          </button>
        </td>
      </tr>
      {open ? (
        <tr className={`lg-detail-row${broken ? ' is-broken' : ''}`}>
          <td colSpan={7}>
            <div className="lg-detail" id={detailId}>
              <dl className="lg-detail-grid">
                <div>
                  <dt>{t('ledger.detail.type')}</dt>
                  <dd className="mono">{entry.type}</dd>
                </div>
                <div>
                  <dt>{t('ledger.col.target')}</dt>
                  <dd className="mono">{entry.ref}</dd>
                </div>
                <div>
                  <dt>{t('ledger.col.actor')}</dt>
                  <dd>{actor}</dd>
                </div>
                <div>
                  <dt>{t('ledger.detail.at')}</dt>
                  <dd className="mono">{formatSeconds(entry.at)}</dd>
                </div>
              </dl>
              <dl className="lg-detail-list">
                <dt>{t('ledger.detail.summary')}</dt>
                <dd>{summary}</dd>
                <dt>{t('ledger.detail.hash')}</dt>
                <dd className={`mono lg-full-hash${broken === 'hash' ? ' is-bad' : ''}`}>
                  {entry.hash}
                  {broken === 'hash' ? <span className="lg-bad-note">{t('ledger.broken.mismatchDetail')}</span> : null}
                </dd>
                <dt>{t('ledger.detail.prevHash')}</dt>
                <dd className={`mono lg-full-hash${broken === 'link' ? ' is-bad' : ''}`}>
                  {entry.prevHash ?? ''}
                  {broken === 'link' ? <span className="lg-bad-note">{fill(t('ledger.broken.linkDetail'), { prev: prevSeq ?? entry.seq - 1 })}</span> : null}
                </dd>
              </dl>
            </div>
          </td>
        </tr>
      ) : null}
    </Fragment>
  );
}

/** Sélecteur de période : préréglages appliqués d'un clic, ou bornes Du / Au validées par « Appliquer ». */
function PeriodMenu({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(value.from ?? '');
  const [to, setTo] = useState(value.to ?? '');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setFrom(value.preset === 'custom' ? (value.from ?? '') : (presetDays(value.preset).from ?? ''));
    setTo(value.preset === 'custom' ? (value.to ?? '') : (presetDays(value.preset).to ?? ''));
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, value]);

  const invalid = !!from && !!to && from > to;
  const choose = (p: Period) => {
    onChange(p);
    setOpen(false);
  };

  return (
    <div className="lg-period" ref={ref}>
      <button type="button" className={`lg-period-btn${value.preset !== 'all' ? ' is-set' : ''}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <CalendarDays size={15} aria-hidden="true" />
        <span>{periodLabel(value, t)}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {open ? (
        <div className="lg-period-pop" role="dialog" aria-label={t('ledger.filter.range')}>
          <div className="lg-period-presets">
            {(['all', 'today', 'last7', 'last30'] as const).map((p) => (
              <button key={p} type="button" className={value.preset === p ? 'on' : undefined} aria-pressed={value.preset === p} onClick={() => choose({ preset: p })}>
                {t(`ledger.period.${p}`)}
              </button>
            ))}
          </div>
          <div className="lg-period-dates">
            <label>
              <span>{t('ledger.filter.from')}</span>
              <input type="date" lang={locale} value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              <span>{t('ledger.filter.to')}</span>
              <input type="date" lang={locale} value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          {invalid ? (
            <p className="lg-period-error" role="alert">
              {t('ledger.period.invalid')}
            </p>
          ) : null}
          <div className="lg-period-actions">
            <button type="button" className="lg-period-reset" onClick={() => choose({ preset: 'all' })}>
              {t('ledger.period.reset')}
            </button>
            <button type="button" className="btn-primary lg-period-apply" disabled={invalid} onClick={() => choose(from || to ? { preset: 'custom', from: from || undefined, to: to || undefined } : { preset: 'all' })}>
              {t('ledger.period.apply')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
