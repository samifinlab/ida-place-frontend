'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Eye, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { API_BASE_URL, apiGet, apiGetBlob, apiPath, apiPostForm } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { useApiErrorMessage } from '@/lib/error-message';
import { safeDocumentUrl } from '@/lib/safe-values';
import { saveBlob } from '@/lib/save-blob';
import { CLAIM_EVIDENCE_CATEGORIES, CLAIM_EVIDENCE_MAX_SIZE_BYTES, ClaimEvidenceCategory, DocumentUploadResult, DocumentView } from '@/lib/types';
import { formatDateTime } from '@/lib/date-format';

/** Types acceptés côté UI — simple indication (`accept`), la VRAIE validation est serveur (QUESTIONS_UAR.md §9). */
const ACCEPT_HINT = '.pdf,.jpg,.jpeg,.png,.webp';
/** Mêmes formats, pour la ligne d'aide de la zone de dépôt (types admis par `content-validation.ts`, back). */
const ACCEPT_LABEL = 'PDF, JPEG, PNG, WEBP';
/**
 * Taille maximale d'une pièce de Recours / CommissionCase : limite `fileSize` de l'intercepteur
 * de `POST /documents/upload` (back, `documents.module.ts`). Une pièce de preuve de Claim a sa
 * propre limite, plus basse (`CLAIM_EVIDENCE_MAX_SIZE_BYTES`). Affichage seulement : c'est le
 * serveur qui refuse.
 */
const DOCUMENT_MAX_SIZE_BYTES = 15 * 1024 * 1024;

/**
 * `AttachmentsPanel` — composant transverse pour les pièces manuelles
 * attachées à un `Recours` (écran 4, `/exchanges`), un `CommissionCase`
 * (écran 7, `/commission`) ou, décision Product Owner 2026-10-25, un `Claim`
 * (pièces de preuve des Phases 0/1, écran import).
 *
 * Catégorie de pièce (`CLAIM_EVIDENCE_CATEGORIES` — permis, constat amiable,
 * PV police/gendarmerie, PV d'expertise, témoignage, photo, autre) :
 * obligatoire pour un Claim (décision Product Owner 2026-10-25) ou un
 * Recours (retour client 2026-11-05 — remplace, à la demande du client, les
 * anciens libellés « Annexe 2/3/4 » par un choix de nature de pièce),
 * jamais demandée pour un CommissionCase (portée non étendue).
 *
 * QUESTIONS_UAR.md §9, décision Product Owner 2026-10-18 (étendue le
 * 2026-10-25) : un document est attaché à AU PLUS UN des trois dossiers,
 * jamais plus d'un à la fois — ce type union impose ce choix exclusif dès la
 * compilation, avant même d'atteindre l'API (qui le revalide de toute façon
 * côté serveur, règle d'or C.1).
 *
 * Mise en page (retour client « Amélioration UI/UX » 2026-11-17, maquette de la fiche recours) :
 * liste en lignes (pastille de format, nom, « catégorie · déposant · date · taille », Consulter /
 * Télécharger), fichiers choisis listés avant l'envoi puis « Dépôt en cours », catégorie, et zone
 * de dépôt en pointillés (glisser-déposer ou « Parcourir »). Styles : `styles/screens/attachments.css`.
 */
type AttachmentsPanelProps = (
  | { recoursId: string; commissionCaseId?: never; claimId?: never }
  | { recoursId?: never; commissionCaseId: string; claimId?: never }
  | { recoursId?: never; commissionCaseId?: never; claimId: string }
) & {
  /** Avis expert 30/11 : consultation seule (partie adverse désignée d'un dossier : elle lit, ne dépose rien). */
  readOnly?: boolean;
};

/**
 * Requête de la liste des pièces d'un dossier — exportée pour qu'un écran appelant affiche le
 * nombre de pièces dans son propre titre (ex. « Pièces jointes (3) » sur la fiche recours) en
 * partageant le MÊME cache TanStack Query (même clé, même appel), sans second aller-retour.
 */
export function attachmentsQuery(target: AttachmentsPanelProps) {
  const { recoursId, commissionCaseId, claimId } = target;
  const params = recoursId ? { recoursId } : commissionCaseId ? { commissionCaseId } : { claimId };
  const queryKey = recoursId ? ['documents', 'recours', recoursId] : commissionCaseId ? ['documents', 'commissionCase', commissionCaseId] : ['documents', 'claim', claimId];
  return {
    queryKey,
    queryFn: () => apiGet<DocumentView[]>('/documents', params),
  };
}

/**
 * SEC-10 : URL S3 pré-signée (https, hors de l'origine de l'API) — ouvrable
 * telle quelle. Toute autre URL (route API `/documents/:id/download`, qui
 * exige le jeton, ou adresse non sûre) passe par le téléchargement
 * authentifié par identifiant : jamais par un simple lien.
 */
function presignedExternalUrl(raw: string): string | undefined {
  const href = safeDocumentUrl(raw);
  if (!href || !href.startsWith('https:')) return undefined;
  try {
    if (API_BASE_URL && new URL(href).origin === new URL(API_BASE_URL).origin) return undefined;
  } catch {
    return undefined;
  }
  return href;
}

/**
 * Retour client 2026-11-12 : l'icône « œil » ouvre la pièce pour la consulter. Seuls les formats
 * acceptés au dépôt sont ouverts dans le navigateur, et le Blob est retypé avec ce type déclaré :
 * un contenu inattendu ne peut jamais s'afficher comme une page (HTML, SVG) dans l'origine de l'app.
 * Tout autre type est simplement téléchargé.
 */
const VIEWABLE_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

/** Pastille de format affichée devant le nom (PDF, PNG, JPG…). */
function formatBadge(name: string, contentType: string): string {
  const ext = name.includes('.') ? name.split('.').pop() : undefined;
  return (ext || contentType.split('/').pop() || '').slice(0, 4).toUpperCase();
}

/** Teinte de la pastille : rouge pâle pour un PDF, vert menthe pour une image (maquette). */
function badgeTone(badge: string): string {
  return badge === 'PDF' ? ' pdf' : '';
}

export function AttachmentsPanel(props: AttachmentsPanelProps) {
  const { recoursId, commissionCaseId, claimId } = props;
  const { t, locale } = useI18n();
  const { hasPrivilege } = useAuth();
  const { toast } = useToast();
  const errorMessage = useApiErrorMessage();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Plusieurs fichiers d'un coup (ex. une série de photos de l'accident) : déposés un par un, même catégorie.
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [category, setCategory] = useState<ClaimEvidenceCategory | ''>('');
  /** Rang du fichier en cours d'envoi (les envois sont séquentiels) — `null` hors envoi. */
  const [sendingIndex, setSendingIndex] = useState<number | null>(null);
  /** Nombre de fichiers de l'envoi en cours déjà acceptés par le serveur (les envois sont séquentiels). */
  const sentCountRef = useRef(0);
  /** Fichier dont le dépôt a échoué, avec le message d'erreur — affiché sur sa ligne jusqu'au prochain choix ou envoi. */
  const [uploadFailure, setUploadFailure] = useState<{ file: File; message: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const canUpload = hasPrivilege('insert') && !props.readOnly;

  const { queryKey, queryFn } = attachmentsQuery(props);
  const listQuery = useQuery({ queryKey, queryFn });

  /** Taille lisible, unités traduites, chiffres au format de la langue. */
  function formatSize(bytes: number): string {
    const num = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n);
    if (bytes < 1024) return `${num(bytes)} ${t('documents.attachments.unit.B')}`;
    if (bytes < 1024 * 1024) return `${num(Math.round(bytes / 1024))} ${t('documents.attachments.unit.KB')}`;
    return `${num(bytes / (1024 * 1024))} ${t('documents.attachments.unit.MB')}`;
  }

  /** Date et heure du dépôt — l'année n'est rappelée que si elle diffère de l'année en cours. */
  function formatWhen(iso: string): string {
    // Retour client 28/11 : un seul format de date à l'écran, « JJ/MM/AAAA HH:mm ».
    return formatDateTime(iso);
  }

  const uploadMutation = useMutation({
    mutationFn: async (files: File[]) => {
      sentCountRef.current = 0;
      for (const [index, file] of files.entries()) {
        setSendingIndex(index);
        const form = new FormData();
        form.append('file', file);
        // Retour client 2026-11-05 : la catégorie (déjà obligatoire pour un Claim, décision
        // Product Owner 2026-10-25) est désormais demandée aussi pour un Recours — jamais pour un
        // CommissionCase (portée non étendue, voir `claim-evidence.rules.ts`, back).
        if (recoursId) {
          form.append('recoursId', recoursId);
          form.append('category', category);
        } else if (commissionCaseId) form.append('commissionCaseId', commissionCaseId);
        else {
          form.append('claimId', claimId as string);
          form.append('category', category);
        }
        // SEC-10 : la réponse porte l'`id` du document (plus de `key`) ; la liste est relue.
        await apiPostForm<DocumentUploadResult>('/documents/upload', form);
        sentCountRef.current = index + 1;
      }
    },
    onSuccess: () => {
      setSelectedFiles([]);
      setCategory('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      toast(t('documents.attachments.toast.uploadOk'), 'ok');
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (err: unknown, files) => {
      const message = errorMessage(err, t('documents.attachments.toast.uploadError'));
      toast(message, 'ko');
      // Une partie des fichiers a pu être déposée avant l'échec : ceux-là sortent de la sélection (sinon
      // ils seraient redéposés au prochain envoi) et la liste est relue ; le fichier en échec reste
      // sélectionné, avec le message d'erreur sur sa ligne, suivi de ceux qui n'ont pas été envoyés.
      const sent = sentCountRef.current;
      setSelectedFiles(files.slice(sent));
      setUploadFailure(files[sent] ? { file: files[sent], message } : null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      void queryClient.invalidateQueries({ queryKey });
    },
    onSettled: () => setSendingIndex(null),
  });

  // SEC-10/11 : `GET /documents/:id/download` est authentifiée — récupérée avec le jeton puis enregistrée.
  const downloadMutation = useMutation({
    mutationFn: (doc: DocumentView) => apiGetBlob(apiPath`/documents/${doc.id}/download`),
    onSuccess: (blob, doc) => saveBlob(blob, doc.filename),
    onError: (err: unknown) => {
      toast(errorMessage(err, t('documents.attachments.toast.downloadError')), 'ko');
    },
  });

  // Consultation : un onglet est ouvert tout de suite (pendant le clic, sinon le navigateur le
  // bloque), puis reçoit la pièce récupérée avec le jeton (SEC-10, jamais un simple lien).
  const [viewingId, setViewingId] = useState<string | null>(null);
  function viewDocument(doc: DocumentView) {
    const href = presignedExternalUrl(doc.url);
    if (href) {
      window.open(href, '_blank', 'noopener,noreferrer');
      return;
    }
    if (!VIEWABLE_TYPES.has(doc.contentType)) {
      downloadMutation.mutate(doc);
      return;
    }
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    setViewingId(doc.id);
    apiGetBlob(apiPath`/documents/${doc.id}/download`)
      .then((blob) => {
        const url = URL.createObjectURL(new Blob([blob], { type: doc.contentType }));
        if (tab && !tab.closed) tab.location.href = url;
        else window.open(url, '_blank', 'noopener');
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      })
      .catch((err: unknown) => {
        tab?.close();
        toast(errorMessage(err, t('documents.attachments.toast.viewError')), 'ko');
      })
      .finally(() => setViewingId(null));
  }

  // Décision Product Owner 2026-10-26 : Annexe 5 (attestation de témoignage, Art. 14) — modèle
  // vierge à faire remplir et signer par un témoin tiers, aucune donnée de dossier à substituer.
  const annexe5Mutation = useMutation({
    mutationFn: () => apiGetBlob(apiPath`/claims/${claimId as string}/annexe/5`),
    onSuccess: (blob) => saveBlob(blob, 'Annexe-5-temoignage.pdf'),
    onError: (err: unknown) => {
      toast(errorMessage(err, t('documents.attachments.toast.downloadError')), 'ko');
    },
  });

  // La catégorie est obligatoire pour un Claim ou un Recours (jamais pour un CommissionCase).
  const categoryRequired = !!claimId || !!recoursId;
  /** Catégorie choisie (ou non requise, dossier de commission) — premier pas vers le dépôt. */
  const categoryChosen = !categoryRequired || !!category;
  const uploading = uploadMutation.isPending;
  const uploadReady = categoryChosen && selectedFiles.length > 0 && !uploading;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (selectedFiles.length === 0) return;
    if (categoryRequired && !category) return;
    setUploadFailure(null);
    uploadMutation.mutate(selectedFiles);
  }

  /** Retire un fichier choisi (avant l'envoi) ; le champ natif est vidé pour pouvoir le rechoisir. */
  function removeSelected(index: number) {
    if (uploadFailure && selectedFiles[index] === uploadFailure.file) setUploadFailure(null);
    setSelectedFiles((files) => files.filter((_, i) => i !== index));
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  // Glisser-déposer : mêmes fichiers que le sélecteur natif (le serveur reste seul juge des formats).
  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    if (uploading) return;
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length > 0) {
      setSelectedFiles(files);
      setUploadFailure(null);
    }
  }

  const items = listQuery.data ?? [];
  const fieldId = recoursId ?? commissionCaseId ?? claimId;
  const maxSize = formatSize(claimId ? CLAIM_EVIDENCE_MAX_SIZE_BYTES : DOCUMENT_MAX_SIZE_BYTES);
  const hasRows = items.length > 0 || selectedFiles.length > 0;

  return (
    // `aria-label` (plutôt qu'un <strong> visible en doublon) : l'écran appelant
    // (/exchanges, /commission) porte déjà son propre titre de section
    // (`exchanges.detail.attachments`/`commission.detail.attachments`) juste au-dessus de ce
    // composant transverse.
    <div className="att" role="group" aria-label={t('documents.attachments.title')}>
      <form className="att-box" onSubmit={onSubmit} noValidate>
        {listQuery.isLoading ? (
          <p className="att-state">{t('common.loading')}</p>
        ) : listQuery.error ? (
          <div className="note ko att-state" role="alert">
            <span>{t('common.error')}</span>
            <button type="button" onClick={() => listQuery.refetch()}>
              {t('common.retry')}
            </button>
          </div>
        ) : !hasRows ? (
          <p className="att-state att-empty">{t('documents.attachments.empty')}</p>
        ) : null}
        {hasRows ? (
          <ul className="att-list">
            {items.map((doc) => {
              // SEC-50 : seule une URL S3 pré-signée https est rendue en lien ; sinon téléchargement authentifié par id.
              const href = presignedExternalUrl(doc.url);
              const downloading = downloadMutation.isPending && downloadMutation.variables?.id === doc.id;
              const viewing = viewingId === doc.id;
              const badge = formatBadge(doc.filename, doc.contentType);
              return (
                <li key={doc.id} className="att-row">
                  <span className={`att-type${badgeTone(badge)}`} aria-hidden="true">
                    {badge}
                  </span>
                  <span className="att-main">
                    <span className="att-name">
                      {href ? (
                        <a href={href} target="_blank" rel="noopener noreferrer">
                          {doc.filename}
                        </a>
                      ) : (
                        doc.filename
                      )}
                    </span>
                    <span className="att-meta">
                      {[doc.category ? t(`documents.attachments.category.${doc.category}` as TranslationKey) : null, doc.uploadedBy, formatWhen(doc.uploadedAt), formatSize(doc.sizeBytes)]
                        .filter(Boolean)
                        .join(' · ')}
                      {downloading ? <span role="status"> · {t('documents.attachments.downloading')}</span> : null}
                      {viewing ? <span role="status"> · {t('documents.attachments.opening')}</span> : null}
                    </span>
                  </span>
                  <span className="att-actions">
                    <button
                      type="button"
                      className="att-icon-btn"
                      onClick={() => viewDocument(doc)}
                      disabled={viewing}
                      aria-label={`${t('documents.attachments.view')} ${doc.filename}`}
                      title={t('documents.attachments.view')}
                    >
                      <Eye size={18} strokeWidth={1.9} aria-hidden="true" />
                    </button>
                    {href ? (
                      <a
                        className="att-icon-btn"
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${t('documents.attachments.download')} ${doc.filename}`}
                        title={t('documents.attachments.download')}
                      >
                        <Download size={18} strokeWidth={1.9} aria-hidden="true" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        className="att-icon-btn"
                        onClick={() => downloadMutation.mutate(doc)}
                        disabled={downloading}
                        aria-label={`${t('documents.attachments.download')} ${doc.filename}`}
                        title={t('documents.attachments.download')}
                      >
                        <Download size={18} strokeWidth={1.9} aria-hidden="true" />
                      </button>
                    )}
                  </span>
                </li>
              );
            })}

            {/* Fichiers choisis, pas encore déposés : listés avec leur état (prêt / en attente /
                  dépôt en cours / déposé). Le client d'API (`fetch`) ne remonte pas la progression
                  d'un envoi : la barre du fichier en cours est indéterminée, jamais un pourcentage inventé. */}
            {selectedFiles.map((file, index) => {
              const badge = formatBadge(file.name, file.type);
              const status = sendingIndex === null ? 'ready' : index < sendingIndex ? 'sent' : index === sendingIndex ? 'sending' : 'waiting';
              const failure = status === 'ready' && uploadFailure?.file === file ? uploadFailure.message : null;
              const statusLabel = {
                ready: t('documents.attachments.ready'),
                sent: t('documents.attachments.sent'),
                sending: t('documents.attachments.uploading'),
                waiting: t('documents.attachments.waiting'),
              }[status];
              return (
                <li key={`${file.name}-${index}`} className={`att-row att-pending ${status}${failure ? ' failed' : ''}`}>
                  <span className={`att-type${badgeTone(badge)}`} aria-hidden="true">
                    {badge || ''}
                  </span>
                  <span className="att-main">
                    <span className="att-name">{file.name}</span>
                    <span className="att-meta" role={status === 'sending' ? 'status' : undefined}>
                      {statusLabel} · {formatSize(file.size)}
                    </span>
                    {failure ? (
                      <span className="att-error">
                        {t('documents.attachments.failed')} {failure}
                      </span>
                    ) : null}
                  </span>
                  {status === 'ready' ? (
                    <span className="att-actions">
                      <button
                        type="button"
                        className="att-icon-btn"
                        onClick={() => removeSelected(index)}
                        aria-label={`${t('documents.attachments.removeFile')} ${file.name}`}
                        title={t('documents.attachments.removeFile')}
                      >
                        <X size={18} strokeWidth={1.9} aria-hidden="true" />
                      </button>
                    </span>
                  ) : null}
                  {status === 'sending' || status === 'sent' ? (
                    <span className={`att-progress${status === 'sending' ? ' indeterminate' : ''}`} aria-hidden="true">
                      <span />
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}

        {canUpload ? (
          <div className="att-compose">
            {categoryRequired ? (
              <div className="att-field">
                <label htmlFor={`attachments-category-${fieldId}`} className="att-label">
                  {t('documents.attachments.categoryLabel')}
                </label>
                <select id={`attachments-category-${fieldId}`} className="att-select" value={category} disabled={uploading} onChange={(e) => setCategory(e.target.value as ClaimEvidenceCategory | '')}>
                  <option value="">{t('documents.attachments.categoryPlaceholder')}</option>
                  {CLAIM_EVIDENCE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {t(`documents.attachments.category.${c}` as TranslationKey)}
                    </option>
                  ))}
                </select>
                {/* Modèle vierge à faire remplir par un témoin (Annexe 5, Art. 14) — propre au Claim
                      (généré à partir de `claimId`) : sans objet pour un document attaché à un Recours. */}
                {category === 'TEMOIGNAGE' && claimId ? (
                  <button type="button" className="tag a att-annexe5" disabled={annexe5Mutation.isPending} onClick={() => annexe5Mutation.mutate()}>
                    {t('documents.attachments.downloadAnnexe5')}
                  </button>
                ) : null}
              </div>
            ) : null}
            {/*
             * Retour client 2026-11-10 : le bouton change de couleur dès qu'une catégorie est choisie
             * (teinte primaire claire), puis devient plein une fois catégorie ET fichier(s) choisis —
             * l'utilisateur voit où il en est. Gris tant que la catégorie requise manque.
             */}
            <div className="att-submit-row">
              {/* Les fichiers choisis sont listés plus haut ; ici, seulement l'absence de fichier. */}
              <span className="att-selection">{selectedFiles.length === 0 ? t('documents.attachments.noFileChosen') : null}</span>
              <button type="submit" className={`tag att-submit ${uploadReady ? 'pri af-upload-ready' : categoryChosen ? 'pri' : 'a'}`} disabled={!uploadReady}>
                {t('documents.attachments.uploadButton')}
              </button>
            </div>
          </div>
        ) : null}
      </form>

      {canUpload ? (
        <div
          className={`att-drop${dragOver ? ' over' : ''}${uploading ? ' busy' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            if (!uploading) setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
        >
          <Upload className="att-drop-icon" size={22} strokeWidth={1.9} aria-hidden="true" />
          <span className="att-drop-title">{t('documents.attachments.dropHere')}</span>
          {/*
           * Retour client 2026-11-05 : le texte natif d'un <input type="file"> ("Choose file"/"No
           * file chosen"...) suit la LANGUE DU NAVIGATEUR, jamais celle de l'app. Le champ natif
           * reste dans le DOM (accessible, focusable, c'est lui qui ouvre réellement le sélecteur
           * de fichiers) mais masqué visuellement (`.af-file-native`) ; son <label htmlFor> fait
           * office de bouton « Parcourir », dans la langue de l'app.
           */}
          <input
            id={`attachments-file-${fieldId}`}
            ref={fileInputRef}
            type="file"
            accept={ACCEPT_HINT}
            multiple
            disabled={uploading}
            aria-label={claimId ? t('documents.attachments.uploadLabelClaim') : t('documents.attachments.uploadLabel')}
            onChange={(e) => {
              setSelectedFiles(Array.from(e.target.files ?? []));
              setUploadFailure(null);
            }}
            className="af-file-native"
          />
          <label htmlFor={`attachments-file-${fieldId}`} className="btn-outline att-browse" aria-disabled={uploading}>
            {t('documents.attachments.browse')}
          </label>
          <span className="att-drop-hint">{t('documents.attachments.limits').replace('{formats}', ACCEPT_LABEL).replace('{size}', maxSize)}</span>
        </div>
      ) : null}
    </div>
  );
}
