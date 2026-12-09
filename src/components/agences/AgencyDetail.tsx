"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Plus, Settings } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { formatDzd } from "@/components/dossier/DossierDetail";
import { roleLabel } from "@/app/params/privileges";
import { initials } from "@/components/shell/Topbar";
import { Kpi, KpiRow } from "@/components/ui/Kpi";
import { Tag } from "@/components/ui/Tag";
import { useI18n } from "@/i18n/provider";
import { TranslationKey } from "@/i18n/translations";
import { agencyDossiersHref } from "@/lib/agency-links";
import { apiGet, apiPath } from "@/lib/api-client";
import { ApiError } from "@/lib/api-error";
import { useAuth } from "@/lib/auth-context";
import { isAgencyScoped } from "@/lib/auth/roles";
import { formatDate, formatTime } from "@/lib/date-format";
import { isCompanyActor } from "@/lib/recours-actions";
import { AgencyActivity, ClaimView, Paginated, PlaceUser } from "@/lib/types";
import { useWilayaNames, wilayaLabel } from "@/lib/wilaya-names";
import { AccountSettingsDialog } from "./AccountSettingsDialog";
import { AddAccountDialog } from "./AddAccountDialog";
import { agencyStatusTone, recentClaimTone } from "./agency-ui";

/** `GET /stats/agencies/:code` (retour client 29/11) : ligne de l'agrégat par agence, plus sa date de création. */
export interface AgencyDetailResponse {
  company: string;
  generatedAt: string;
  agency: AgencyActivity & { createdAt?: string };
}

const RECENT_COUNT = 5;

function labelOr(
  t: (k: TranslationKey) => string,
  key: string,
  raw: string,
): string {
  const label = t(key as TranslationKey);
  return label === key ? raw : label;
}

/**
 * Fiche d'une agence (`/agences/[code]`, retour client 29/11, vidéo prototype) : fil d'Ariane, nom et statut,
 * code et wilaya ; tuiles (dossiers, éligibles IDA, appariés, recours en cours / clos, montant réclamé) ; cartes
 * « Dossiers récents » (5 derniers, `GET /claims?agency=`), « Comptes » (`GET /admin/users?agencyCode=`, avec
 * la fenêtre « Paramètres du compte ») et « Informations ». « Ajouter un compte » crée un compte AGENCE rattaché
 * à CETTE agence.
 *
 * Moindre privilège : la fiche suit le périmètre de `GET /stats/agencies/:code` (correspondant : ses agences ;
 * compte « Agence » : la sienne seulement ; place : `?company=`), 404 sinon. La gestion des comptes n'apparaît
 * qu'avec `accountCreate` ou `admin` ; le serveur reste seul juge.
 */
export function AgencyDetail({ code }: { code: string }) {
  const { t, locale } = useI18n();
  const { me, isLoading, hasPrivilege } = useAuth();
  const search = useSearchParams();
  const queryClient = useQueryClient();
  const companyActor = isCompanyActor(me);
  const agencyScoped = isAgencyScoped(me);
  const company = companyActor
    ? (me?.company ?? "")
    : (search.get("company") ?? "");
  const placeCompany = companyActor ? undefined : company || undefined;
  const canManageAccounts =
    hasPrivilege("accountCreate") || hasPrivilege("admin");
  const [settingsFor, setSettingsFor] = useState<PlaceUser | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const detailQuery = useQuery({
    queryKey: ["stats", "agency", company, code],
    queryFn: () =>
      apiGet<AgencyDetailResponse>(
        apiPath`/stats/agencies/${code}`,
        placeCompany ? { company: placeCompany } : undefined,
      ),
    enabled: !!me && !!company,
    retry: false,
  });
  const recentQuery = useQuery({
    queryKey: ["claims", "agency-recent", company, code],
    // Compte « Agence » : le filtre `agency` est ignoré par l'API (son périmètre s'applique déjà).
    queryFn: () =>
      apiGet<Paginated<ClaimView>>("/claims", {
        page: 1,
        pageSize: RECENT_COUNT,
        sort: "createdAt",
        order: "desc",
        ...(agencyScoped ? {} : { agency: code }),
        ...(placeCompany ? { company: placeCompany } : {}),
      }),
    enabled: detailQuery.isSuccess,
  });
  const accountsQuery = useQuery({
    queryKey: ["admin", "users", "agency", company, code],
    queryFn: () =>
      apiGet<Paginated<PlaceUser>>("/admin/users", {
        page: 1,
        pageSize: 100,
        agencyCode: code,
        ...(placeCompany ? { companyId: placeCompany } : {}),
      }),
    enabled: detailQuery.isSuccess && canManageAccounts,
  });
  const wilayaNames = useWilayaNames(!!me);

  const listTitle = companyActor
    ? t("agencies.title")
    : t("agencies.title.place");
  const breadcrumb = (current?: string) => (
    <nav className="ag-crumbs" aria-label={t("agx.detail.breadcrumb")}>
      <Link href="/agences">{listTitle}</Link>
      {current ? (
        <>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">{current}</span>
        </>
      ) : null}
    </nav>
  );

  if ((isLoading && !me) || (detailQuery.isLoading && !!company)) {
    return (
      <div className="ag-screen">
        {breadcrumb()}
        <p>{t("common.loading")}</p>
      </div>
    );
  }

  // Rôle de place arrivé sans compagnie : elle se choisit dans la liste.
  if (!company) {
    return (
      <div className="ag-screen">
        {breadcrumb()}
        <div className="note ag-note" role="status">
          <span>{t("agencies.company.hint")}</span>{" "}
          <Link href="/agences">{t("agx.detail.back")}</Link>
        </div>
      </div>
    );
  }

  if (detailQuery.error || !detailQuery.data) {
    const notFound =
      detailQuery.error instanceof ApiError &&
      (detailQuery.error.status === 404 || detailQuery.error.status === 403);
    return (
      <div className="ag-screen">
        {breadcrumb()}
        <div className={notFound ? "note warn" : "note ko"} role="alert">
          <span>{notFound ? t("agx.detail.notFound") : t("common.error")}</span>{" "}
          {notFound ? (
            <Link href="/agences">{t("agx.detail.back")}</Link>
          ) : (
            <button type="button" onClick={() => detailQuery.refetch()}>
              {t("common.retry")}
            </button>
          )}
        </div>
      </div>
    );
  }

  const a = detailQuery.data.agency;
  const int = (n: number) => n.toLocaleString(locale);
  const statusLabel = labelOr(t, `referential.status.${a.status}`, a.status);
  const wilaya = wilayaLabel(a.wilaya, wilayaNames);
  const accounts = accountsQuery.data?.items ?? [];
  const activeCount = accountsQuery.data
    ? accounts.filter((u) => u.active).length
    : a.activeAccounts;
  const totalCount = accountsQuery.data ? accountsQuery.data.total : a.accounts;
  // Le référentiel refuse un compte sur une agence exclue ou absente (400 AGENCE_INCONNUE) : pas de bouton.
  const canAdd =
    canManageAccounts &&
    a.status !== "EXCLU" &&
    a.status !== "HORS_REFERENTIEL";
  const allHref = agencyScoped
    ? "/dossiers"
    : agencyDossiersHref(a.code, placeCompany);
  const notSetF = t("agx.detail.info.notSetF");
  const lastActivity = a.lastActivityAt
    ? t("agx.detail.info.at")
        .replace("{date}", formatDate(a.lastActivityAt))
        .replace("{time}", formatTime(a.lastActivityAt))
    : notSetF;

  const refreshAccounts = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
    void queryClient.invalidateQueries({ queryKey: ["stats"] });
  };

  return (
    <div className="ag-screen ag-detail">
      {breadcrumb(a.name)}
      <div className="folio-h ag-detail-head">
        <div>
          <h1 className="ag-detail-title">
            <span>{a.name}</span>{" "}
            <Tag tone={agencyStatusTone(a.status)}>{statusLabel}</Tag>
          </h1>
          <p className="ag-detail-meta">
            <span className="mono">{a.code}</span>
            {wilaya ? (
              <span>{t("agx.detail.wilaya").replace("{wilaya}", wilaya)}</span>
            ) : null}
          </p>
        </div>
        {canAdd ? (
          <div className="folio-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={() => setAddOpen(true)}
            >
              <Plus size={15} strokeWidth={2} aria-hidden="true" />
              {t("agx.detail.addAccount")}
            </button>
          </div>
        ) : null}
      </div>

      <KpiRow>
        <Kpi value={int(a.claims)} label={t("agx.detail.kpi.claims")} />
        <Kpi
          value={int(a.claimsEligible)}
          label={t("agx.detail.kpi.eligible")}
        />
        <Kpi value={int(a.matched)} label={t("agx.detail.kpi.matched")} />
        <Kpi
          value={`${int(a.recoursOpen)} / ${int(a.recoursClosed)}`}
          label={t("agx.detail.kpi.recours")}
        />
        <Kpi
          value={formatDzd(a.amountClaimed, locale)}
          label={t("agx.detail.kpi.amount")}
        />
      </KpiRow>

      <div className="ag-detail-grid">
        <section className="sheet ag-card" aria-labelledby="ag-recent-title">
          <div className="ag-card-head">
            <h2 id="ag-recent-title">{t("agx.detail.recent.title")}</h2>
            <Link href={allHref} className="ag-card-link">
              {t("agx.detail.recent.all")}
              <ArrowRight size={14} aria-hidden="true" className="ag-flip" />
            </Link>
          </div>
          {recentQuery.isLoading ? (
            <p className="ag-card-pad">{t("common.loading")}</p>
          ) : recentQuery.error ? (
            <div className="note ko ag-card-pad" role="alert">
              <span>{t("common.error")}</span>
              <button type="button" onClick={() => recentQuery.refetch()}>
                {t("common.retry")}
              </button>
            </div>
          ) : (recentQuery.data?.items ?? []).length === 0 ? (
            <p className="ag-card-pad ag-muted">
              {t("agx.detail.recent.empty")}
            </p>
          ) : (
            <ul className="ag-rows">
              {(recentQuery.data?.items ?? []).map((c) => {
                const amount = c.expertAmount ?? c.estimatedAmount;
                return (
                  <li key={c.id}>
                    <Link
                      href={`/dossiers/${encodeURIComponent(c.id)}`}
                      className="ag-row"
                      aria-label={`${c.numEconstat} : ${t("agx.detail.recent.open")}`}
                    >
                      <span className="ag-row-main">
                        <span className="mono ag-row-ref">{c.numEconstat}</span>
                        <span className="ag-row-sub">
                          {formatDate(c.createdAt)}
                        </span>
                      </span>
                      <span className="ag-row-amount mono">
                        {amount ? formatDzd(amount, locale) : ""}
                      </span>
                      {c.state ? (
                        <Tag tone={recentClaimTone(c.state)}>
                          {t(`dossiers.state.${c.state}` as TranslationKey)}
                        </Tag>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="ag-detail-side">
          {canManageAccounts ? (
            <section
              className="sheet ag-card"
              aria-labelledby="ag-accounts-title"
            >
              <div className="ag-card-head">
                <h2 id="ag-accounts-title">{t("agx.detail.accounts.title")}</h2>
                <span className="ag-card-count">
                  {t("agx.detail.accounts.count")
                    .replace("{active}", int(activeCount))
                    .replace("{total}", int(totalCount))}
                </span>
              </div>
              {accountsQuery.isLoading ? (
                <p className="ag-card-pad">{t("common.loading")}</p>
              ) : accountsQuery.error ? (
                <div className="note ko ag-card-pad" role="alert">
                  <span>{t("common.error")}</span>
                  <button type="button" onClick={() => accountsQuery.refetch()}>
                    {t("common.retry")}
                  </button>
                </div>
              ) : accounts.length === 0 ? (
                <p className="ag-card-pad ag-muted">
                  {t("agx.detail.accounts.empty")}
                </p>
              ) : (
                <ul className="ag-rows">
                  {accounts.map((u) => (
                    <li key={u.id} className="ag-acct-row">
                      <span className="ag-avatar sm" aria-hidden="true">
                        {initials(u.name)}
                      </span>
                      <span className="ag-row-main">
                        <span className="ag-row-name">{u.name}</span>
                        <span className="ag-row-sub">
                          {roleLabel(t, u.role)}
                        </span>
                      </span>
                      <Tag tone={u.active ? "ok" : "warn"}>
                        {u.active
                          ? t("agx.detail.account.active")
                          : t("agx.detail.account.restricted")}
                      </Tag>
                      {/* Revue 30/11 : seuls les comptes « Agence » se règlent ici (le serveur refuse les autres). */}
                      {u.role === "AGENCE" ? (
                        <button
                          type="button"
                          className="ag-icon-btn"
                          aria-label={t("agx.detail.accounts.settings").replace(
                            "{name}",
                            u.name,
                          )}
                          title={t("agx.detail.accounts.settings").replace(
                            "{name}",
                            u.name,
                          )}
                          onClick={() => setSettingsFor(u)}
                        >
                          <Settings size={16} aria-hidden="true" />
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}

          <section className="sheet ag-card" aria-labelledby="ag-info-title">
            <div className="ag-card-head">
              <h2 id="ag-info-title">{t("agx.detail.info.title")}</h2>
            </div>
            <dl className="ag-info">
              <div>
                <dt>{t("agx.detail.info.code")}</dt>
                <dd className="mono">{a.code}</dd>
              </div>
              <div>
                <dt>{t("agx.detail.info.wilaya")}</dt>
                <dd>{wilaya || notSetF}</dd>
              </div>
              <div>
                <dt>{t("agx.detail.info.lastActivity")}</dt>
                <dd>{lastActivity}</dd>
              </div>
              <div>
                <dt>{t("agx.detail.info.last30d")}</dt>
                <dd>{int(a.claimsLast30d)}</dd>
              </div>
              <div>
                <dt>{t("agx.detail.info.createdAt")}</dt>
                <dd>{a.createdAt ? formatDate(a.createdAt) : notSetF}</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>

      {settingsFor ? (
        <AccountSettingsDialog
          key={settingsFor.id}
          user={settingsFor}
          onClose={() => setSettingsFor(null)}
          onSaved={() => {
            setSettingsFor(null);
            refreshAccounts();
          }}
        />
      ) : null}
      {canAdd ? (
        <AddAccountDialog
          open={addOpen}
          company={detailQuery.data.company}
          agencyCode={a.code}
          agencyName={a.name}
          onClose={() => setAddOpen(false)}
          onCreated={() => {
            setAddOpen(false);
            refreshAccounts();
          }}
        />
      ) : null}
    </div>
  );
}
