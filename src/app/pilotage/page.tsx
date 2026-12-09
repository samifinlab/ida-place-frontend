'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { Kpi, KpiRow } from '@/components/ui/Kpi';
import { Tabs } from '@/components/ui/Tabs';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet } from '@/lib/api-client';
import { CoutMoyenGroupe, DelaiDistribution, MonthlyActivity, Pilotage, Tendances, WilayaStat } from '@/lib/types';

type Tab = 'convention' | 'tendances';

/** Médiane/P90 (`DelaiDistribution`) en texte — `undefined` affiché distinctement d'un zéro réel. */
function delayText(d: DelaiDistribution | undefined, locale: string, unavailable: string): string {
  if (!d || d.count === 0 || d.medianDays === undefined) return unavailable;
  return `${d.medianDays.toLocaleString(locale)} j`;
}

function pctText(pct: number | undefined, unavailable: string): string {
  return pct === undefined ? unavailable : `${pct.toLocaleString('fr-FR')} %`;
}

function formatDa(amount: number, locale: string): string {
  return `${Math.round(amount).toLocaleString(locale)} DA`;
}

/** Petite liste triée (code + montant moyen + effectif) — mêmes classes `.st-hbar-*` que /stats (HBarList), montant au lieu d'un compte. */
function AmountBarList({ items, locale, unavailable }: { items: CoutMoyenGroupe[]; locale: string; unavailable: string }) {
  if (items.length === 0) return <p className="st-empty">{unavailable}</p>;
  const max = Math.max(1, ...items.map((i) => i.avgAmount));
  return (
    <div className="st-hbars">
      {items.slice(0, 8).map((i) => (
        <div key={i.code} className="st-hbar-row" title={`${i.code} : ${formatDa(i.avgAmount, locale)} (${i.count} dossier(s))`}>
          <span className="st-hbar-name">
            <b>{i.code}</b>
          </span>
          <span className="st-hbar-track">
            <span style={{ width: `${(i.avgAmount / max) * 100}%` }} />
          </span>
          <span className="st-hbar-count">{formatDa(i.avgAmount, locale)}</span>
        </div>
      ))}
    </div>
  );
}

function ConventionTab({ data, t, locale }: { data: Pilotage; t: (k: TranslationKey) => string; locale: string }) {
  return (
    <>
      <KpiRow>
        <Kpi value={pctText(data.eligibiliteRatePct, t('pilotage.kpi.eligibiliteRate.unavailable'))} label={t('pilotage.kpi.eligibiliteRate')} />
        <Kpi
          value={delayText(data.delaiReglement, locale, t('pilotage.kpi.delaiReglement.unavailable'))}
          label={`${t('pilotage.kpi.delaiReglement')} (${t('pilotage.kpi.delaiReglement.median')})`}
          extra={data.delaiReglement.p90Days !== undefined ? `${t('pilotage.kpi.delaiReglement.p90')} : ${data.delaiReglement.p90Days.toLocaleString(locale)} j` : undefined}
        />
        <Kpi value={pctText(data.tauxOppositionsLeveesPct, t('pilotage.kpi.tauxOppositionsLevees.unavailable'))} label={t('pilotage.kpi.tauxOppositionsLevees')} />
        <Kpi value={pctText(data.tauxRecoursRecuperesPct, t('pilotage.kpi.tauxRecoursRecuperes.unavailable'))} label={t('pilotage.kpi.tauxRecoursRecuperes')} />
      </KpiRow>

      <div className="grid st-row3">
        <section className="sheet st-card" aria-labelledby="pi-respect-title">
          <div className="sheet-head">
            <span id="pi-respect-title">{t('pilotage.respectDelais.title')}</span>
          </div>
          <div className="sheet-body">
            <dl className="pi-dl">
              <div>
                <dt>{t('pilotage.respectDelais.art10')}</dt>
                <dd className="mono">{pctText(data.respectDelais.art10Pct, t('pilotage.respectDelais.unavailable'))}</dd>
              </div>
              <div>
                <dt>{t('pilotage.respectDelais.art12')}</dt>
                <dd className="mono">{pctText(data.respectDelais.art12Pct, t('pilotage.respectDelais.unavailable'))}</dd>
              </div>
            </dl>
          </div>
        </section>

        <section className="sheet st-card" aria-labelledby="pi-attente-title">
          <div className="sheet-head">
            <span id="pi-attente-title">{t('pilotage.dossiersEnAttente.title')}</span>
          </div>
          <div className="sheet-body">
            <dl className="pi-dl">
              <div>
                <dt>{t('pilotage.dossiersEnAttente.j0a10')}</dt>
                <dd className="mono">{data.dossiersEnAttente.j0a10.toLocaleString(locale)}</dd>
              </div>
              <div>
                <dt>{t('pilotage.dossiersEnAttente.j11a30')}</dt>
                <dd className="mono">{data.dossiersEnAttente.j11a30.toLocaleString(locale)}</dd>
              </div>
              <div>
                <dt>{t('pilotage.dossiersEnAttente.plus30')}</dt>
                <dd className="mono">{data.dossiersEnAttente.plus30.toLocaleString(locale)}</dd>
              </div>
            </dl>
          </div>
        </section>

        <section className="sheet st-card" aria-labelledby="pi-completude-title">
          <div className="sheet-head">
            <span id="pi-completude-title">{t('pilotage.completude.title')}</span>
          </div>
          <div className="sheet-body">
            <dl className="pi-dl">
              <div>
                <dt>{t('pilotage.completude.constatSigne')}</dt>
                <dd className="mono">{pctText(data.completude.constatSigneDeuxPartiesPct, t('pilotage.completude.unavailable'))}</dd>
              </div>
            </dl>
          </div>
        </section>
      </div>

      <section className="sheet st-card" aria-labelledby="pi-cout-title">
        <div className="sheet-head">
          <span id="pi-cout-title">{t('pilotage.coutMoyen.title')}</span>
        </div>
        <div className="sheet-body">
          <p className="pi-global">
            {t('pilotage.coutMoyen.global')} :{' '}
            <strong className="mono">{data.coutMoyenDommages.global === undefined ? t('pilotage.coutMoyen.unavailable') : formatDa(data.coutMoyenDommages.global, locale)}</strong>
          </p>
          <div className="grid st-row3">
            <div>
              <h3 className="pi-subhead">{t('pilotage.coutMoyen.byWilaya')}</h3>
              <AmountBarList items={data.coutMoyenDommages.parWilaya} locale={locale} unavailable={t('pilotage.coutMoyen.unavailable')} />
            </div>
            <div>
              <h3 className="pi-subhead">{t('pilotage.coutMoyen.byVehicle')}</h3>
              <AmountBarList items={data.coutMoyenDommages.parCategorieVehicule} locale={locale} unavailable={t('pilotage.coutMoyen.unavailable')} />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function TendancesTab({ data, wilayas, monthly, t, locale }: { data: Tendances; wilayas: WilayaStat[]; monthly: MonthlyActivity[]; t: (k: TranslationKey) => string; locale: string }) {
  const topWilayas = [...wilayas].filter((w) => w.declarations > 0).sort((a, b) => b.declarations - a.declarations).slice(0, 10);
  const totals = monthly.reduce((acc, m) => ({ e: acc.e + m.econstat, o: acc.o + m.autresCanaux }), { e: 0, o: 0 });
  const econstatPct = totals.e + totals.o > 0 ? Math.round((totals.e / (totals.e + totals.o)) * 100) : undefined;

  return (
    <>
      <p className="note warn pi-scope-note" role="note">
        {t('pilotage.scope.note')}
      </p>

      <KpiRow>
        <Kpi
          value={delayText(data.delaiDeclaration, locale, t('pilotage.tendances.delaiDeclaration.unavailable'))}
          label={t('pilotage.tendances.delaiDeclaration')}
          extra={data.delaiDeclaration.count > 0 ? t('pilotage.tendances.delaiDeclaration.coverage').replace('{count}', String(data.delaiDeclaration.count)) : undefined}
        />
        <Kpi value={econstatPct === undefined ? t('common.notAvailable') : `${econstatPct} %`} label={t('pilotage.tendances.canal.title')} title={t('pilotage.tendances.wilayas.note')} />
      </KpiRow>

      <section className="sheet st-card" aria-labelledby="pi-wilayas-title">
        <div className="sheet-head">
          <span id="pi-wilayas-title">{t('pilotage.tendances.wilayas.title')}</span>
        </div>
        <div className="sheet-body">
          {topWilayas.length === 0 ? (
            <p className="st-empty">{t('stats.empty')}</p>
          ) : (
            <ol className="pi-wilaya-list">
              {topWilayas.map((w) => (
                <li key={w.code}>
                  {w.name} <span className="mono">{w.declarations.toLocaleString(locale)}</span>
                </li>
              ))}
            </ol>
          )}
          <Link href="/stats" className="pi-see-more">
            {t('pilotage.tendances.seeMore')}
          </Link>
        </div>
      </section>
    </>
  );
}

export default function PilotagePage() {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<Tab>('convention');

  const pilotageQuery = useQuery({
    queryKey: ['stats', 'pilotage'],
    queryFn: () => apiGet<Pilotage>('/stats/pilotage'),
  });
  const tendancesQuery = useQuery({
    queryKey: ['stats', 'tendances'],
    queryFn: () => apiGet<Tendances>('/stats/tendances'),
    enabled: tab === 'tendances',
  });
  const wilayasQuery = useQuery({
    queryKey: ['stats', 'wilayas', 'toutes'],
    queryFn: () => apiGet<WilayaStat[]>('/stats/wilayas'),
    enabled: tab === 'tendances',
  });
  const monthlyQuery = useQuery({
    queryKey: ['stats', 'monthly'],
    queryFn: () => apiGet<MonthlyActivity[]>('/stats/monthly'),
    enabled: tab === 'tendances',
  });

  return (
    <>
      <FolioHeader title={t('pilotage.title')} />

      <Tabs
        items={[
          { key: 'convention', label: t('pilotage.tab.convention') },
          { key: 'tendances', label: t('pilotage.tab.tendances') },
        ]}
        activeKey={tab}
        onChange={(k) => setTab(k as Tab)}
      />

      {tab === 'convention' ? (
        pilotageQuery.isLoading ? (
          <p>{t('common.loading')}</p>
        ) : pilotageQuery.error || !pilotageQuery.data ? (
          <div className="note ko" role="alert">
            <span>{t('common.error')}</span>
            <button type="button" onClick={() => pilotageQuery.refetch()}>
              {t('common.retry')}
            </button>
          </div>
        ) : (
          <ConventionTab data={pilotageQuery.data} t={t} locale={locale} />
        )
      ) : tendancesQuery.isLoading || wilayasQuery.isLoading || monthlyQuery.isLoading ? (
        <p>{t('common.loading')}</p>
      ) : tendancesQuery.error || !tendancesQuery.data ? (
        <div className="note ko" role="alert">
          <span>{t('common.error')}</span>
          <button type="button" onClick={() => tendancesQuery.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      ) : (
        <TendancesTab data={tendancesQuery.data} wilayas={wilayasQuery.data ?? []} monthly={monthlyQuery.data ?? []} t={t} locale={locale} />
      )}
    </>
  );
}
