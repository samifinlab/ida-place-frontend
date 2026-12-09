"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  RevisionChanges,
  RevisionFacts,
  RevisionStatusTag,
  useClaimDocuments,
  useImportColumns,
} from "@/components/dossier/rectification-shared";
import { FolioHeader } from "@/components/FolioHeader";
import { Tag } from "@/components/ui/Tag";
import { useToast } from "@/components/ui/Toast";
import { useI18n } from "@/i18n/provider";
import { TranslationKey } from "@/i18n/translations";
import { ApiError } from "@/lib/api-error";
import { apiGet, apiPath, apiPost } from "@/lib/api-client";
import { describeRectificationError } from "@/lib/error-message";
import { RectificationItem } from "@/lib/types";

/** Clé de cache du détail d'une demande (sous `['rectifications']`, relue après chaque réponse). */
export function rectificationDetailKey(id: string) {
  return ["rectifications", "detail", id] as const;
}

/**
 * Page de détail d'une demande de rectification (retours client 30/11, `/rectifications/[id]`) :
 * dossier, changements, motif, échéance, réponse de l'adverse (`GET /rectifications/:id`, mêmes règles
 * de masquage que la liste). Si le serveur l'autorise (`canDecide`), l'adverse accepte ou refuse : le
 * motif du refus n'apparaît qu'au clic sur « Refuser », avec « Envoyer » et « Annuler ».
 */
export function RectificationDetail({ id }: { id: string }) {
  const { t } = useI18n();
  const columns = useImportColumns();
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

  return (
    <div className="rx-screen">
      <Link href="/rectifications" className="rx-back-link">
        <ArrowLeft size={16} strokeWidth={2.2} aria-hidden="true" />
        {t("rectifications.detail.back")}
      </Link>
      <FolioHeader title={t("rectifications.detail.title")} />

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
        <section className="sheet rx-detail" aria-labelledby="rx-detail-head">
          <div className="sheet-head rx-detail-head">
            <span id="rx-detail-head">
              {t("rectifications.detail.claim")}{" "}
              <Link
                href={`/dossiers/${encodeURIComponent(rev.claimId)}`}
                className="mono"
              >
                {rev.claimRef || rev.claimId}
              </Link>
            </span>
            <span className="rx-detail-tags">
              {rev.direction ? (
                <Tag tone={rev.direction === "RECUE" ? "info" : "a"}>
                  {t(
                    `rectifications.direction.${rev.direction}` as TranslationKey,
                  )}
                </Tag>
              ) : null}
              <RevisionStatusTag status={rev.status} />
            </span>
          </div>
          <div className="sheet-body">
            <div className="rx-detail-changes">
              <span className="rx-muted">
                {t("rectification.history.changes")}
              </span>
              <RevisionChanges changes={rev.changes} label={columns.label} />
            </div>
            <RevisionFacts rev={rev} documents={documentsQuery.data} />
            {rev.canDecide ? <AdverseDecision key={rev.id} rev={rev} /> : null}
          </div>
        </section>
      )}
    </div>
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
