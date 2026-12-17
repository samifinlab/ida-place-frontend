"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Minus,
  X,
} from "lucide-react";
import Link from "next/link";
import { ReactNode, useEffect, useRef, useState } from "react";
import {
  DocumentName,
  formatWithUnit,
  RevisionStatusTag,
  splitUnit,
  toNumber,
  useClaimDocuments,
  useImportColumns,
  useTranslateOr,
} from "@/components/dossier/rectification-shared";
import { Tag } from "@/components/ui/Tag";
import { useToast } from "@/components/ui/Toast";
import { useI18n } from "@/i18n/provider";
import { TranslationKey } from "@/i18n/translations";
import { ApiError } from "@/lib/api-error";
import { apiGet, apiPath, apiPost } from "@/lib/api-client";
import { displayServerText } from "@/lib/blank-value";
import { formatDate, formatTime } from "@/lib/date-format";
import { describeRectificationError } from "@/lib/error-message";
import {
  formatRevisionValue,
  isAdverseDeadlineSoon,
} from "@/lib/rectification";
import { ClaimRevisionChange, DocumentView, RectificationItem } from "@/lib/types";

/** Clé de cache du détail d'une demande (sous `['rectifications']`, relue après chaque réponse). */
export function rectificationDetailKey(id: string) {
  return ["rectifications", "detail", id] as const;
}

/** États d'un dossier qui ne bougent plus : pastille verte ; les autres sont « en cours » (orange). */
const SETTLED_STATES = new Set(["REGLE"]);
const STOPPED_STATES = new Set(["REJETE", "FORCLOS", "HORS_IDA"]);

/**
 * Page de détail d'une demande de rectification (`/rectifications/[id]`, modèle 16/12) : en-tête (dossier,
 * sens, statut), cartes « Changements demandés », « Demande », « Réponse et résultat » et, à droite, le
 * « Suivi » reconstitué à partir des seules données de la demande (`GET /rectifications/:id`). Si le serveur
 * l'autorise (`canDecide`), l'adverse accepte ou refuse : le motif du refus n'apparaît qu'au clic sur
 * « Refuser », avec « Envoyer » et « Annuler ».
 */
export function RectificationDetail({ id }: { id: string }) {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: rectificationDetailKey(id),
    queryFn: () => apiGet<RectificationItem>(apiPath`/rectifications/${id}`),
  });
  const rev = query.data;
  const documentsQuery = useClaimDocuments(
    rev?.claimId ?? "",
    !!rev?.documentId,
  );
  const notFound =
    query.error instanceof ApiError &&
    (query.error.status === 404 ||
      query.error.status === 403 ||
      query.error.status === 400);
  const at = useAt();

  return (
    <div className="rx-screen rx-dpage">
      <Link href="/rectifications" className="rx-back-link">
        <ArrowLeft size={16} strokeWidth={2.2} aria-hidden="true" />
        {t("rectifications.detail.back")}
      </Link>

      <header className="rx-dhead">
        <div>
          <h1 className="rx-dtitle">{t("rectifications.detail.title")}</h1>
          {rev ? (
            <p className="rx-dsub">
              <span>{t("rectifications.detail.claim")}</span>
              <Link
                href={`/dossiers/${encodeURIComponent(rev.claimId)}`}
                className="rx-claim-link"
              >
                {rev.claimRef || rev.claimId}
                <ArrowUpRight size={14} strokeWidth={2.2} aria-hidden="true" />
              </Link>
              <span className="rx-dsep" aria-hidden="true">
                ·
              </span>
              <span className="rx-num">
                {fill(t("rectifications.detail.createdAt"), {
                  at: at(rev.requestedAt),
                })}
              </span>
            </p>
          ) : null}
        </div>
        {rev ? (
          <div className="rx-dhead-tags">
            {rev.direction ? (
              <span
                className={`dir-pill ${rev.direction === "RECUE" ? "in" : "out"}`}
              >
                {rev.direction === "RECUE" ? (
                  <ArrowDownLeft size={14} strokeWidth={2.2} aria-hidden="true" />
                ) : (
                  <ArrowUpRight size={14} strokeWidth={2.2} aria-hidden="true" />
                )}
                {t(
                  `rectifications.direction.${rev.direction}` as TranslationKey,
                )}
              </span>
            ) : null}
            <RevisionStatusTag status={rev.status} />
          </div>
        ) : null}
      </header>

      {query.isLoading ? (
        <p>{t("common.loading")}</p>
      ) : notFound ? (
        <div className="note warn" role="status">
          <span>{t("rectifications.detail.notFound")}</span>
        </div>
      ) : query.error || !rev ? (
        <div className="note ko" role="alert">
          <span>{t("common.error")}</span>
          <button type="button" onClick={() => query.refetch()}>
            {t("common.retry")}
          </button>
        </div>
      ) : (
        <div className="rx-dgrid">
          <div className="rx-dmain">
            <ChangesCard changes={rev.changes} />
            <RequestCard rev={rev} documents={documentsQuery.data} />
            <ResultCard rev={rev} />
            {rev.canDecide ? (
              <div className="rx-dcard">
                <AdverseDecision key={rev.id} rev={rev} />
              </div>
            ) : null}
          </div>
          <TrackCard rev={rev} />
        </div>
      )}
    </div>
  );
}

/** « 16/12/2026 à 11:09 » (heure d'Alger) ; date seule si l'heure manque ; absente : chaîne vide. */
function useAt() {
  const { t } = useI18n();
  return (iso?: string) => {
    if (!iso) return "";
    const date = formatDate(iso);
    const time = formatTime(iso);
    return time ? fill(t("rectifications.detail.at"), { date, time }) : date;
  };
}

function Card({
  id,
  title,
  className,
  children,
}: {
  id: string;
  title: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={`rx-dcard${className ? ` ${className}` : ""}`}
      aria-labelledby={id}
    >
      <h2 id={id} className="rx-dcard-title">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Un bloc par champ : libellé (sans unité), « avant → après » et, pour un montant, l'écart signé. */
function ChangesCard({ changes }: { changes: ClaimRevisionChange[] }) {
  const { t } = useI18n();
  const columns = useImportColumns();
  const yes = t("common.yes");
  const no = t("common.no");
  const empty = t("common.notSet");
  return (
    <Card id="rx-dcard-changes" title={t("rectifications.detail.changes")}>
      <div className="rx-dchanges">
        {changes.map((ch) => {
          const { text, unit } = splitUnit(columns.label(ch.field));
          const before = formatWithUnit(
            ch.before,
            unit,
            formatRevisionValue(ch.before, yes, no, empty),
          );
          const after = formatWithUnit(
            ch.after,
            unit,
            formatRevisionValue(ch.after, yes, no, empty),
          );
          const a = toNumber(ch.before);
          const b = toNumber(ch.after);
          const diff =
            unit && Number.isFinite(a) && Number.isFinite(b) && b !== a
              ? `${b > a ? "+" : "−"}${formatWithUnit(Math.abs(b - a), unit, "")}`
              : null;
          return (
            <div className="rx-dchange" key={ch.field}>
              <div className="rx-dchange-label">{text}</div>
              {ch.masked ? (
                <div className="rx-dchange-values">
                  <span className="rx-dchange-before">
                    {t("rectification.history.masked")}
                  </span>
                </div>
              ) : (
                <div className="rx-dchange-values">
                  <span className="rx-dchange-before">{before}</span>
                  <ArrowRight
                    size={18}
                    strokeWidth={2}
                    aria-label="→"
                    className="rx-dchange-arrow"
                  />
                  <span className="rx-dchange-after">{after}</span>
                  {diff ? <span className="rx-ddiff">{diff}</span> : null}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function Field({
  label,
  muted,
  children,
}: {
  label: string;
  muted?: boolean;
  children: ReactNode;
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className={muted ? "is-muted" : undefined}>{children}</dd>
    </div>
  );
}

function RequestCard({
  rev,
  documents,
}: {
  rev: RectificationItem;
  documents?: DocumentView[];
}) {
  const { t } = useI18n();
  const at = useAt();
  const motifText = displayServerText(rev.motifText);
  return (
    <Card id="rx-dcard-request" title={t("rectifications.detail.request")}>
      <dl className="rx-ddl">
        {rev.requestedBy ? (
          <Field label={t("rectification.history.requestedBy")}>
            {rev.requestedBy}
          </Field>
        ) : null}
        <Field label={t("rectification.history.motif")}>
          {t(`rectification.motif.${rev.motif}` as TranslationKey)}
          {motifText ? ` : ${motifText}` : ""}
        </Field>
        <Field
          label={t("rectification.history.document")}
          muted={!rev.documentId}
        >
          <DocumentName documentId={rev.documentId} documents={documents} />
        </Field>
        {rev.adverseDeadline ? (
          <Field label={t("rectifications.detail.responseDeadline")}>
            <span className="rx-num">
              {rev.status === "A_ACCEPTER_ADVERSE" ? (
                <AdverseDeadlineAt deadline={rev.adverseDeadline} />
              ) : (
                at(rev.adverseDeadline)
              )}
            </span>
          </Field>
        ) : null}
      </dl>
    </Card>
  );
}

/** Échéance au format « … à … », suivie de l'alerte « bientôt échue » quand il reste moins de deux jours. */
function AdverseDeadlineAt({ deadline }: { deadline: string }) {
  const { t } = useI18n();
  const at = useAt();
  return (
    <>
      {at(deadline)}
      {isAdverseDeadlineSoon(deadline) ? (
        <>
          {" "}
          <Tag tone="ko">{t("rectification.adverse.deadline.soon")}</Tag>
        </>
      ) : null}
    </>
  );
}

function ResultCard({ rev }: { rev: RectificationItem }) {
  const { t } = useI18n();
  const tOr = useTranslateOr();
  const at = useAt();

  const response = rev.adverseResponse ? (
    <>
      <Tag tone={rev.adverseResponse === "ACCEPTEE" ? "ok" : "ko"}>
        {tOr(
          `rectification.adverseResponse.${rev.adverseResponse}`,
          rev.adverseResponse,
        )}
      </Tag>
      {rev.adverseDecidedBy || rev.adverseDecidedAt ? (
        <span className="rx-dmeta rx-num">
          {[
            rev.adverseDecidedBy
              ? fill(t("rectifications.detail.by"), { who: rev.adverseDecidedBy })
              : undefined,
            at(rev.adverseDecidedAt),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      ) : null}
    </>
  ) : rev.status === "A_ACCEPTER_ADVERSE" ? (
    <Tag tone="warn">{t("rectifications.detail.pending")}</Tag>
  ) : null;

  const verdict = rev.verdictAfter || rev.verdictBefore;
  const state = rev.stateAfter || rev.stateBefore;

  return (
    <Card id="rx-dcard-result" title={t("rectifications.detail.result")}>
      <dl className="rx-ddl">
        {rev.adverseCompany ? (
          <Field label={t("rectification.history.adverse")}>
            {rev.adverseCompany}
          </Field>
        ) : null}
        {response ? (
          <Field label={t("rectifications.detail.response")}>
            <span className="rx-dresponse">{response}</span>
          </Field>
        ) : null}
        {rev.adverseReason ? (
          <Field label={t("rectification.history.adverseReason")}>
            {rev.adverseReason}
          </Field>
        ) : null}
        {rev.status === "REJETEE" && rev.rejectReason ? (
          <Field label={t("rectification.history.rejectReason")}>
            {rev.rejectReason}
          </Field>
        ) : null}
        {verdict ? (
          <Field label={t("rectification.history.verdict")}>
            <span
              className={`do-elig${verdict === "ELIGIBLE_IDA" ? " is-ok" : ""}`}
            >
              {verdict === "ELIGIBLE_IDA" ? (
                <Check size={14} strokeWidth={2.4} aria-hidden="true" />
              ) : (
                <Minus size={14} strokeWidth={2.4} aria-hidden="true" />
              )}
              {tOr(`dossiers.eligibility.${verdict}`, verdict)}
            </span>
          </Field>
        ) : null}
        {state ? (
          <Field label={t("rectification.history.state")}>
            <Tag
              tone={
                SETTLED_STATES.has(state)
                  ? "ok"
                  : STOPPED_STATES.has(state)
                    ? "ko"
                    : "warn"
              }
            >
              {tOr(`dossiers.state.${state}`, state)}
            </Tag>
          </Field>
        ) : null}
      </dl>
    </Card>
  );
}

type StepTone = "done" | "pending" | "refused";
interface Step {
  key: string;
  tone: StepTone;
  title: string;
  detail?: string;
}

/**
 * Suivi reconstitué : demande, réponse de l'adverse (s'il y en a une), application au dossier,
 * état du dossier. Une étape non atteinte est « en attente » ; celles qui n'auront pas lieu sont omises.
 */
function TrackCard({ rev }: { rev: RectificationItem }) {
  const { t } = useI18n();
  const tOr = useTranslateOr();
  const at = useAt();
  const join = (...parts: (string | undefined)[]) =>
    parts.filter(Boolean).join(" · ");
  const received = rev.direction === "RECUE";
  const steps: Step[] = [];

  steps.push({
    key: "request",
    tone: "done",
    title: t(
      received
        ? "rectifications.detail.step.received"
        : "rectifications.detail.step.sent",
    ),
    detail: join(rev.requestedBy, at(rev.requestedAt)),
  });

  if (rev.adverseCompany) {
    const who = join(rev.adverseDecidedBy, at(rev.adverseDecidedAt));
    if (rev.adverseResponse === "ACCEPTEE") {
      steps.push({
        key: "response",
        tone: "done",
        title: t(
          received
            ? "rectifications.detail.step.acceptedByUs"
            : "rectifications.detail.step.acceptedByAdverse",
        ),
        detail: who,
      });
    } else if (rev.adverseResponse === "REFUSEE") {
      steps.push({
        key: "response",
        tone: "refused",
        title: t(
          received
            ? "rectifications.detail.step.refusedByUs"
            : "rectifications.detail.step.refusedByAdverse",
        ),
        detail: who,
      });
    } else if (
      rev.adverseResponse === "EXPIREE" ||
      rev.status === "EXPIREE"
    ) {
      steps.push({
        key: "response",
        tone: "refused",
        title: t("rectifications.detail.step.expired"),
        detail: rev.adverseDeadline
          ? fill(t("rectifications.detail.step.deadline"), {
              at: at(rev.adverseDeadline),
            })
          : undefined,
      });
    } else {
      steps.push({
        key: "response",
        tone: "pending",
        title: t("rectifications.detail.step.awaiting"),
        detail: rev.adverseDeadline
          ? fill(t("rectifications.detail.step.deadline"), {
              at: at(rev.adverseDeadline),
            })
          : undefined,
      });
    }
  }

  // Retour client 16/12 : plus de visa de la place — la demande s'applique directement ou à l'acceptation
  // de l'adverse. REJETEE (ancien refus de visa) reste lisible pour les versions anciennes.
  const closedByAdverse =
    rev.status === "REFUSEE_ADVERSE" || rev.status === "EXPIREE";
  if (rev.status === "APPLIQUEE") {
    steps.push({
      key: "apply",
      tone: "done",
      title: t("rectifications.detail.step.applied"),
      detail: join(
        t("rectifications.detail.step.appliedDetail"),
        at(rev.decidedAt),
      ),
    });
  } else if (rev.status === "REJETEE") {
    steps.push({
      key: "apply",
      tone: "refused",
      title: t("rectification.status.REJETEE"),
      detail: at(rev.decidedAt),
    });
  } else if (!closedByAdverse) {
    steps.push({
      key: "apply",
      tone: "pending",
      title: t("rectifications.detail.step.applyPending"),
    });
  }

  const state = rev.stateAfter || rev.stateBefore;
  if (rev.status === "APPLIQUEE" && state) {
    const label = tOr(`dossiers.state.${state}`, state);
    steps.push({
      key: "state",
      tone: "done",
      title: fill(t("rectifications.detail.step.state"), {
        state: label.charAt(0).toLocaleLowerCase() + label.slice(1),
      }),
    });
  } else if (rev.status === "A_VALIDER" || rev.status === "A_ACCEPTER_ADVERSE") {
    steps.push({
      key: "state",
      tone: "pending",
      title: t("rectifications.detail.step.statePending"),
    });
  }

  return (
    <Card
      id="rx-dcard-track"
      title={t("rectifications.detail.track")}
      className="rx-dtrack"
    >
      <ol className="rx-steps">
        {steps.map((s) => (
          <li key={s.key} className={`rx-step is-${s.tone}`}>
            <span className="rx-step-icon" aria-hidden="true">
              {s.tone === "done" ? (
                <Check size={14} strokeWidth={2.6} />
              ) : s.tone === "refused" ? (
                <X size={14} strokeWidth={2.6} />
              ) : (
                <span className="rx-step-dot" />
              )}
            </span>
            <span className="rx-step-text">
              <span className="rx-step-title">{s.title}</span>
              {s.detail ? (
                <span className="rx-step-detail rx-num">{s.detail}</span>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}

/**
 * Réponse de la compagnie adverse : « Accepter » et « Refuser » côte à côte. « Refuser » déplie la zone
 * « Motif du refus (obligatoire) » suivie de « Envoyer » (inactif tant que le motif est vide) et
 * « Annuler » (replie la zone et efface le motif ; Échap fait de même).
 */
function AdverseDecision({ rev }: { rev: RectificationItem }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState("");
  const refuseButton = useRef<HTMLButtonElement>(null);
  const reasonField = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (refusing) reasonField.current?.focus();
  }, [refusing]);

  function decided(message: string) {
    // Liste, détail, historique du dossier et cloche relus : la demande n'attend plus de réponse.
    void queryClient.invalidateQueries({ queryKey: ["rectifications"] });
    void queryClient.invalidateQueries({ queryKey: ["claims"] });
    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    toast(message, "ok");
  }

  function failed(err: unknown) {
    toast(
      describeRectificationError(err, t, t("rectifications.toast.error")),
      "ko",
    );
    // Demande déjà tranchée ou échue entre-temps : le détail est relu.
    if (err instanceof ApiError && err.status === 409)
      void queryClient.invalidateQueries({ queryKey: ["rectifications"] });
  }

  const accept = useMutation({
    mutationFn: () =>
      apiPost<RectificationItem>(
        apiPath`/rectifications/${rev.id}/adverse-accept`,
        {},
      ),
    onSuccess: () => decided(t("rectifications.toast.accepted")),
    onError: failed,
  });
  const refuse = useMutation({
    mutationFn: () =>
      apiPost<RectificationItem>(
        apiPath`/rectifications/${rev.id}/adverse-refuse`,
        { reason: reason.trim() },
      ),
    onSuccess: () => decided(t("rectifications.toast.refused")),
    onError: failed,
  });
  const busy = accept.isPending || refuse.isPending;

  function cancel() {
    setRefusing(false);
    setReason("");
    refuseButton.current?.focus();
  }

  return (
    <section className="rx-decision" aria-labelledby="rx-decision-title">
      <h2 id="rx-decision-title" className="rx-decision-title">
        {t("rectifications.decision.title")}
      </h2>
      <div className="rx-decision-actions">
        <button
          type="button"
          className="btn-primary"
          disabled={busy}
          onClick={() => accept.mutate()}
        >
          {t("rectifications.decision.accept")}
        </button>
        <button
          ref={refuseButton}
          type="button"
          className="btn-outline"
          aria-expanded={refusing}
          aria-controls={refusing ? "rx-refuse-zone" : undefined}
          disabled={busy}
          onClick={() => setRefusing(true)}
        >
          {t("rectifications.decision.refuse")}
        </button>
      </div>
      {refusing ? (
        <div id="rx-refuse-zone" className="rx-refuse">
          <label htmlFor="rx-refuse-reason">
            {t("rectifications.decision.reason")}
          </label>
          <textarea
            id="rx-refuse-reason"
            ref={reasonField}
            rows={3}
            maxLength={2000}
            required
            aria-required="true"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                cancel();
              }
            }}
          />
          <div className="rx-decision-actions">
            <button
              type="button"
              className="btn-primary"
              disabled={!reason.trim() || busy}
              onClick={() => refuse.mutate()}
            >
              {t("rectifications.decision.send")}
            </button>
            <button
              type="button"
              className="btn-outline"
              disabled={busy}
              onClick={cancel}
            >
              {t("rectifications.decision.cancel")}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** Remplace les `{nom}` d'un libellé traduit par leurs valeurs. */
function fill(text: string, vars: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
}
