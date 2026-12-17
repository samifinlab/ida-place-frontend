"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Tag, TagTone } from "@/components/ui/Tag";
import { useI18n } from "@/i18n/provider";
import { TranslationKey } from "@/i18n/translations";
import { apiGet, apiPath } from "@/lib/api-client";
import { formatDate, formatDateTime } from "@/lib/date-format";
import { describeRectificationCode } from "@/lib/error-message";
import {
  formatRevisionValue,
  isAdverseDeadlineSoon,
  RectificationIssue,
  rectificationSignalLabel,
} from "@/lib/rectification";
import {
  ClaimColumnDef,
  ClaimRevisionChange,
  ClaimRevisionStatus,
  ClaimRevisionView,
  ClaimView,
  DocumentView,
} from "@/lib/types";
import { displayServerText } from "@/lib/blank-value";

/**
 * Briques partagées par la rectification d'un dossier (fiche dossier) et l'écran des rectifications de la
 * place (`/rectifications`) — avis de l'expert métier 2026-11-09, lots 1 et 2 (acceptation de
 * l'adverse, signaux fraude). Classes existantes uniquement (`note`, `cm-dl`, `cm-hint`, `Tag`).
 */

export const REVISION_STATUS_TONE: Record<ClaimRevisionStatus, TagTone> = {
  A_ACCEPTER_ADVERSE: "warn",
  A_VALIDER: "warn",
  APPLIQUEE: "ok",
  REJETEE: "ko",
  REFUSEE_ADVERSE: "ko",
  EXPIREE: "ko",
};

/** Clé de cache de l'historique d'un dossier — sous `['claims']`, relue après chaque rectification. */
export function revisionsQueryKey(claimId: string) {
  return ["claims", claimId, "rectifications"] as const;
}

/** Horodatage « JJ/MM/AAAA HH:mm » (retour client 28/11) ; absent : chaîne vide. */
export function formatAt(iso: string | undefined, _locale?: string): string {
  return formatDateTime(iso);
}

/** Date seule « JJ/MM/AAAA » (échéance de l'adverse dans le retour d'envoi) ; absente : chaîne vide. */
export function formatDay(iso: string | undefined, _locale?: string): string {
  return formatDate(iso);
}

/** Signaux d'alerte fraude d'une rectification (lot 2), en pastilles « ko ». */
export function SignalChips({ signals }: { signals?: string[] }) {
  const { t } = useI18n();
  if (!signals || signals.length === 0) return null;
  return (
    <span
      style={{ display: "inline-flex", flexWrap: "wrap", gap: 4 }}
      aria-label={t("rectification.signals.title")}
    >
      {signals.map((s) => (
        <Tag key={s} tone="ko">
          {rectificationSignalLabel(s, t)}
        </Tag>
      ))}
    </span>
  );
}

/** Échéance de l'adverse, signalée quand il reste moins de deux jours. */
export function AdverseDeadline({ deadline }: { deadline?: string }) {
  const { t, locale } = useI18n();
  return (
    <>
      {formatAt(deadline, locale)}
      {isAdverseDeadlineSoon(deadline) ? (
        <>
          {" "}
          <Tag tone="ko">{t("rectification.adverse.deadline.soon")}</Tag>
        </>
      ) : null}
    </>
  );
}

/** Traduction d'une clé dynamique, avec repli sur la valeur brute si la clé n'existe pas. */
export function useTranslateOr() {
  const { t } = useI18n();
  return (key: string, raw: string) => {
    const label = t(key as TranslationKey);
    return label === key ? raw : label;
  };
}

/**
 * Colonnes du modèle d'import (`GET /claims/import/columns/v2`, non confidentiel, SEC-43) : libellé,
 * type et valeurs permises de chaque champ rectifiable. Même cache que l'écran Import.
 */
export function useImportColumns() {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: ["claims", "import", "columns", "v2"],
    queryFn: () => apiGet<ClaimColumnDef[]>("/claims/import/columns/v2"),
    staleTime: 5 * 60_000,
  });
  const byKey = new Map((query.data ?? []).map((c) => [c.key, c]));
  // Client 06/12 : `montantRecours` (montant fixé par la Commission, « Recours accepté ») n'est pas une colonne d'import.
  return { byKey, label: (field: string) => byKey.get(field)?.label ?? (field === "montantRecours" ? t("rectification.field.montantRecours") : field) };
}

/** Pièces déposées sur un dossier (`GET /documents?claimId=`) — même cache que `AttachmentsPanel`. */
export function useClaimDocuments(claimId: string, enabled = true) {
  return useQuery({
    queryKey: ["documents", "claim", claimId],
    queryFn: () => apiGet<DocumentView[]>("/documents", { claimId }),
    enabled,
  });
}

/** Champs modifiés : « libellé : avant → après », ou « masqué » (données de l'assuré, vue de l'adverse). */
export function RevisionChanges({
  changes,
  label,
}: {
  changes: ClaimRevisionChange[];
  label: (field: string) => string;
}) {
  const { t } = useI18n();
  const yes = t("common.yes");
  const no = t("common.no");
  return (
    <ul style={{ margin: 0, paddingInlineStart: 18 }}>
      {changes.map((ch) => (
        <li key={ch.field}>
          <span>{label(ch.field)}</span> :{" "}
          {ch.masked ? (
            <span style={{ color: "var(--ink-3)" }}>
              {t("rectification.history.masked")}
            </span>
          ) : (
            <span className="mono">
              {formatRevisionValue(ch.before, yes, no, t("common.notSet"))} →{" "}
              {formatRevisionValue(ch.after, yes, no, t("common.notSet"))}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Unité finale d'un libellé de colonne (« Montant réclamé (DA) » → libellé « Montant réclamé », unité « DA »). */
export function splitUnit(label: string): { text: string; unit?: string } {
  const m = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(label);
  return m ? { text: m[1], unit: m[2] } : { text: label };
}

/** Nombre avec une espace comme séparateur des milliers (« 64 800 »), espace insécable avant l'unité. */
export function toNumber(v: unknown): number {
  return typeof v === "number" ? v : typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
}

export function formatWithUnit(v: unknown, unit: string | undefined, fallback: string): string {
  const n = toNumber(v);
  if (!unit || !Number.isFinite(n)) return fallback;
  const [int, dec] = String(Math.abs(n)).split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${n < 0 ? "-" : ""}${grouped}${dec ? `,${dec}` : ""} ${unit}`;
}

/**
 * Modèle de liste (16/12) — changements d'une demande : libellé du champ (sans unité), puis « avant → après »
 * (ancienne valeur en encre secondaire, nouvelle en demi-gras), un bloc par champ.
 */
export function RevisionChangeLines({
  changes,
  label,
}: {
  changes: ClaimRevisionChange[];
  label: (field: string) => string;
}) {
  const { t } = useI18n();
  const yes = t("common.yes");
  const no = t("common.no");
  const empty = t("common.notSet");
  return (
    <div className="rx-change-list">
      {changes.map((ch) => {
        const { text, unit } = splitUnit(label(ch.field));
        const before = formatWithUnit(ch.before, unit, formatRevisionValue(ch.before, yes, no, empty));
        const after = formatWithUnit(ch.after, unit, formatRevisionValue(ch.after, yes, no, empty));
        return (
          <div className="rx-change" key={ch.field}>
            <span className="cell-sub rx-change-label">{text}</span>
            {ch.masked ? (
              <span className="rx-change-values">
                <span className="rx-change-before">{t("rectification.history.masked")}</span>
              </span>
            ) : (
              <span className="rx-change-values">
                <span className="rx-change-before">{before}</span>
                <ArrowRight size={14} strokeWidth={2} aria-label="→" className="rx-change-arrow" />
                <span className="rx-change-after">{after}</span>
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Liste de blocages (`details.blocking` d'un 409) ou d'erreurs de valeur (`details.errors` d'un 400). */
export function IssueList({
  title,
  issues,
  errors,
}: {
  title: string;
  issues?: RectificationIssue[];
  errors?: string[];
}) {
  const { t } = useI18n();
  const count = (issues?.length ?? 0) + (errors?.length ?? 0);
  if (count === 0) return null;
  return (
    <div className="note ko" role="alert" style={{ marginTop: "var(--s-3)" }}>
      <div>
        <strong style={{ display: "block", marginBottom: 4 }}>
          {title} ({count})
        </strong>
        <ul style={{ margin: 0, paddingInlineStart: 18 }}>
          {issues?.map((b, i) => (
            <li key={`${b.code}-${i}`}>
              <strong>{describeRectificationCode(b.code, t)}</strong>
              {b.message ? <> : {b.message}</> : null}
            </li>
          ))}
          {errors?.map((e, i) => (
            <li key={`err-${i}`}>{e}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Pièce justificative citée par une rectification : nom du fichier s'il est connu, sinon l'identifiant. */
export function DocumentName({
  documentId,
  documents,
}: {
  documentId?: string;
  documents?: DocumentView[];
}) {
  const { t } = useI18n();
  if (!documentId) return <>{t("rectification.history.document.none")}</>;
  const doc = documents?.find((d) => d.id === documentId);
  return doc ? <>{doc.filename}</> : <span className="mono">{documentId}</span>;
}

/** Détail d'une version : motif, pièce, demandeur, réponse de l'adverse, verdict et état avant → après, rejet. */
export function RevisionFacts({
  rev,
  documents,
  extrasOnly = false,
}: {
  rev: ClaimRevisionView;
  documents?: DocumentView[];
  extrasOnly?: boolean;
}) {
  const { t, locale } = useI18n();
  const tOr = useTranslateOr();
  const adverseAnswer = rev.adverseResponse
    ? [
        tOr(
          `rectification.adverseResponse.${rev.adverseResponse}`,
          rev.adverseResponse,
        ),
        rev.adverseDecidedBy,
        rev.adverseDecidedAt
          ? formatAt(rev.adverseDecidedAt, locale)
          : undefined,
      ]
        .filter(Boolean)
        .join(" · ")
    : undefined;
  // Retour 30/11 : une seule valeur connue (ex. état « après » pas encore calculé d'une demande en attente) ou
  // inchangée → la valeur seule, sans « → Non renseigné ».
  const pair = (prefix: string, before?: string, after?: string) => {
    const lbl = (v: string) => tOr(`${prefix}.${v}`, v);
    if (!before && !after) return t("common.notSet");
    if (!before || !after || before === after) return lbl((before || after)!);
    return `${lbl(before)} → ${lbl(after)}`;
  };

  if (extrasOnly) {
    // Retours 23/11 (frise « Historique des versions ») : seuls les compléments propres à la version.
    const rows = [
      rev.adverseCompany ? (
        <Fact key="adv" label={t("rectification.history.adverse")}>
          <span className="mono">{rev.adverseCompany}</span>
        </Fact>
      ) : null,
      rev.adverseCompany && rev.adverseDeadline ? (
        <Fact key="advd" label={t("rectification.history.adverseDeadline")}>
          {rev.status === "A_ACCEPTER_ADVERSE" ? (
            <AdverseDeadline deadline={rev.adverseDeadline} />
          ) : (
            formatAt(rev.adverseDeadline, locale)
          )}
        </Fact>
      ) : null,
      adverseAnswer ? (
        <Fact key="adva" label={t("rectification.history.adverseResponse")}>
          {adverseAnswer}
        </Fact>
      ) : null,
      rev.adverseReason ? (
        <Fact key="advr" label={t("rectification.history.adverseReason")}>
          {rev.adverseReason}
        </Fact>
      ) : null,
      rev.status === "REJETEE" && rev.rejectReason ? (
        <Fact key="rej" label={t("rectification.history.rejectReason")}>
          {rev.rejectReason}
        </Fact>
      ) : null,
      rev.signals && rev.signals.length > 0 ? (
        <Fact key="sig" label={t("rectification.signals.title")}>
          <SignalChips signals={rev.signals} />
        </Fact>
      ) : null,
    ].filter(Boolean);
    return rows.length > 0 ? (
      <dl className="cm-dl dd-tl-extras">{rows}</dl>
    ) : null;
  }

  return (
    <dl className="cm-dl">
      <Fact label={t("rectification.history.motif")}>
        {t(`rectification.motif.${rev.motif}` as TranslationKey)}
        {displayServerText(rev.motifText)
          ? ` : ${displayServerText(rev.motifText)}`
          : ""}
      </Fact>
      <Fact label={t("rectification.history.document")}>
        <DocumentName documentId={rev.documentId} documents={documents} />
      </Fact>
      <Fact label={t("rectification.history.requestedBy")}>
        {rev.requestedBy} ·{" "}
        {tOr(`params.role.${rev.requestedByRole}`, rev.requestedByRole)} ·{" "}
        {formatAt(rev.requestedAt, locale)}
      </Fact>
      {rev.adverseCompany ? (
        <Fact label={t("rectification.history.adverse")}>
          <span className="mono">{rev.adverseCompany}</span>
        </Fact>
      ) : null}
      {rev.adverseCompany && rev.adverseDeadline ? (
        <Fact label={t("rectification.history.adverseDeadline")}>
          {rev.status === "A_ACCEPTER_ADVERSE" ? (
            <AdverseDeadline deadline={rev.adverseDeadline} />
          ) : (
            formatAt(rev.adverseDeadline, locale)
          )}
        </Fact>
      ) : null}
      {adverseAnswer ? (
        <Fact label={t("rectification.history.adverseResponse")}>
          {adverseAnswer}
        </Fact>
      ) : null}
      {rev.adverseReason ? (
        <Fact label={t("rectification.history.adverseReason")}>
          {rev.adverseReason}
        </Fact>
      ) : null}
      <Fact label={t("rectification.history.verdict")}>
        {pair("dossiers.eligibility", rev.verdictBefore, rev.verdictAfter)}
      </Fact>
      <Fact label={t("rectification.history.state")}>
        {pair("dossiers.state", rev.stateBefore, rev.stateAfter)}
      </Fact>
      {rev.status === "REJETEE" && rev.rejectReason ? (
        <Fact label={t("rectification.history.rejectReason")}>
          {rev.rejectReason}
        </Fact>
      ) : null}
      {rev.signals && rev.signals.length > 0 ? (
        <Fact label={t("rectification.signals.title")}>
          <SignalChips signals={rev.signals} />
        </Fact>
      ) : null}
    </dl>
  );
}

function Fact({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Lien vers la fiche d'un dossier (`/dossiers/[id]`), libellé par son n° e-constat. */
export function ClaimRef({ claimId }: { claimId: string }) {
  const query = useQuery({
    queryKey: ["claims", "detail", claimId],
    queryFn: () => apiGet<ClaimView>(apiPath`/claims/${claimId}`),
  });
  return (
    <Link
      href={`/dossiers/${encodeURIComponent(claimId)}`}
      className="mono"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Retour client 2026-11-17 : n° e-constat facultatif (chaîne vide côté API) — jamais un lien sans texte. */}
      {query.data?.numEconstat || query.data?.plateA || claimId}
    </Link>
  );
}

export function RevisionStatusTag({ status }: { status: ClaimRevisionStatus }) {
  const { t } = useI18n();
  return (
    <Tag tone={REVISION_STATUS_TONE[status] ?? "a"}>
      {t(`rectification.status.${status}` as TranslationKey)}
    </Tag>
  );
}
