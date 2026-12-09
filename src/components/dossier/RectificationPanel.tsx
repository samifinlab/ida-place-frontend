'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MutationKey } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, ChevronDown, Info, Plus, Trash2, Upload, X } from 'lucide-react';
import { useId, useState } from 'react';
import { InfoTip } from '@/components/ui/InfoTip';
import { Modal } from '@/components/ui/Modal';
import { Tag } from '@/components/ui/Tag';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet, apiPath, apiPost, apiPostForm } from '@/lib/api-client';
import { describeApiError, describeRectificationError } from '@/lib/error-message';
import {
  asCell,
  currentValueOf,
  fieldsOfCategory,
  formatRevisionValue,
  isRecoursRequestState,
  MAX_RECTIFICATION_FIELDS,
  MOTIF_AUTRE_MIN_LENGTH,
  PV_REFERENCE,
  RECTIFICATION_FIELD_CATEGORY,
  rectifiableCategories,
  rectificationBlocking,
  RectificationIssue,
  rectificationValueErrors,
} from '@/lib/rectification';
import {
  CLAIM_EVIDENCE_CATEGORIES,
  CLAIM_EVIDENCE_MAX_SIZE_BYTES,
  ClaimColumnDef,
  ClaimEvidenceCategory,
  ClaimRevisionView,
  ClaimView,
  DocumentUploadResult,
  DocumentView,
  RECTIFICATION_MOTIFS,
  RectificationMotif,
  RectificationRequest,
} from '@/lib/types';
import {
  DocumentName,
  formatAt,
  formatDay,
  IssueList,
  RevisionFacts,
  revisionsQueryKey,
  RevisionStatusTag,
  useClaimDocuments,
  useImportColumns,
  useTranslateOr,
} from './rectification-shared';
import { displayServerText } from '@/lib/blank-value';

/**
 * Rectification d'un dossier importé (avis de l'expert métier 2026-11-09, lot 1). Depuis l'anti-doublon,
 * un dossier ne se corrige plus par un nouvel import. Le back rejoue toutes les règles et reste seul juge.
 * Lot 2 : sous recours, éligibilité et montants deviennent une demande (visa de la place, précédé de
 * l'acceptation de l'adverse si elle lui est défavorable) ; l'issue de l'envoi est expliquée.
 *
 * Fiche dossier en page entière (retour client 2026-11-17) : les trois briques sont posées séparément
 * par `DossierDetail` — le bouton « Rectifier » dans la carte d'en-tête, l'historique des versions dans
 * sa propre carte (`RevisionHistory`), et le formulaire dans une fenêtre (`RectificationDialog`).
 * Seule la présentation a changé : règles, seuils, corps envoyé, messages et invalidations sont ceux
 * du lot 2.
 */

/** Clé de l'envoi d'une rectification : la fiche s'en sert pour désactiver « Rectifier » pendant l'envoi. */
export function rectifyMutationKey(claimId: string): MutationKey {
  return ['claims', claimId, 'rectify'];
}

/** Historique d'un dossier (`GET /claims/:id/rectifications`), partagé par la carte et le formulaire. */
export function useRevisionHistory(claimId: string) {
  return useQuery({
    queryKey: revisionsQueryKey(claimId),
    queryFn: () => apiGet<ClaimRevisionView[]>(apiPath`/claims/${claimId}/rectifications`),
  });
}

/** Message d'issue d'une demande selon le statut renvoyé par le back. */
function outcomeMessage(rev: ClaimRevisionView, t: (key: TranslationKey) => string, locale: string, kind: 'outcome' | 'toast'): string {
  if (rev.status === 'APPLIQUEE') return t(kind === 'outcome' ? 'rectification.outcome.applied' : 'rectification.toast.applied').replace('{version}', rev.version !== undefined ? String(rev.version) : '');
  if (rev.status === 'A_ACCEPTER_ADVERSE') {
    return t(kind === 'outcome' ? 'rectification.outcome.adverse' : 'rectification.toast.adverse')
      .replace('{company}', rev.adverseCompany ?? '')
      .replace('{deadline}', formatDay(rev.adverseDeadline, locale));
  }
  return t(kind === 'outcome' ? 'rectification.outcome.visa' : 'rectification.toast.pending').replace('{reasons}', (rev.visaReasons ?? []).join(', '));
}

/** Lot 2 — issue de la demande, affichée après l'envoi : appliquée, au visa de la place, ou soumise à l'adverse. */
export function RectificationOutcome({ rev }: { rev: ClaimRevisionView }) {
  const { t, locale } = useI18n();
  return (
    <p className={`note ${rev.status === 'APPLIQUEE' ? 'ok' : 'warn'}`} role="status">
      <span>{outcomeMessage(rev, t, locale, 'outcome')}</span>
    </p>
  );
}

/** Montant (catégorie C3b, saisie numérique) : affiché en DA, comme sur la fiche. */
function isAmountField(field: string, def: ClaimColumnDef | undefined): boolean {
  return RECTIFICATION_FIELD_CATEGORY[field] === 'C3b' && (def === undefined || def.type === 'number');
}

function formatAmount(v: unknown, locale: string): string | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return undefined;
  try {
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n)} DA`;
  } catch {
    return `${n} DA`;
  }
}

/** Libellé « Explication (facultative) » : la précision entre parenthèses est affichée en plus discret. */
function SplitLabel({ text }: { text: string }) {
  const m = /^(.*?)\s+(\(.*\))$/.exec(text);
  if (!m) return <>{text}</>;
  return (
    <>
      {m[1]} <span className="rect-label-soft">{m[2]}</span>
    </>
  );
}

interface Row {
  field: string;
  value: string;
}

/**
 * Fenêtre « Rectifier le dossier » (maquettes `rectifier-avec-recours.png` / `rectifier-sans-recours.png`).
 * Montée uniquement quand elle est ouverte : chaque ouverture repart d'un formulaire vide.
 */
export function RectificationDialog({
  claim,
  revisions,
  onClose,
  onDone,
}: {
  claim: ClaimView;
  revisions: ClaimRevisionView[] | undefined;
  onClose: () => void;
  onDone: (rev: ClaimRevisionView) => void;
}) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const columns = useImportColumns();
  const documentsQuery = useClaimDocuments(claim.id);
  const documents = documentsQuery.data ?? [];
  const uid = useId();

  const [rows, setRows] = useState<Row[]>([]);
  const [motif, setMotif] = useState<RectificationMotif | ''>('');
  const [motifText, setMotifText] = useState('');
  const [documentId, setDocumentId] = useState('');
  const [issues, setIssues] = useState<{ blocking: RectificationIssue[]; errors: string[] }>({ blocking: [], errors: [] });

  const categories = rectifiableCategories(claim.state);
  const frozen = categories.length === 1 && categories[0] === 'C2';
  const recoursRequest = isRecoursRequestState(claim.state);
  const chosen = new Set(rows.map((r) => r.field));
  const fields = rows.map((r) => r.field);
  const documentRequired = fields.some((f) => RECTIFICATION_FIELD_CATEGORY[f] === 'C3e');
  const yes = t('common.yes');
  const no = t('common.no');

  const motifTextTrim = motifText.trim();
  const autreTooShort = motif === 'AUTRE' && motifTextTrim.length < MOTIF_AUTRE_MIN_LENGTH;
  const pvMissing = motif === 'DECISION_COMMISSION' && !PV_REFERENCE.test(motifTextTrim);
  const emptyValue = rows.some((r) => r.value.trim() === '');
  const valid = rows.length > 0 && rows.length <= MAX_RECTIFICATION_FIELDS && !emptyValue && !!motif && !autreTooShort && !pvMissing && (!documentRequired || !!documentId);

  function addField(field: string) {
    if (!field || chosen.has(field) || rows.length >= MAX_RECTIFICATION_FIELDS) return;
    const current = currentValueOf(field, claim, revisions);
    setRows((prev) => [...prev, { field, value: asCell(current) }]);
  }

  const mutation = useMutation({
    mutationKey: rectifyMutationKey(claim.id),
    mutationFn: (body: RectificationRequest) => apiPost<ClaimRevisionView>(apiPath`/claims/${claim.id}/rectifications`, body),
    onSuccess: (rev) => {
      toast(outcomeMessage(rev, t, locale, 'toast'), rev.status === 'APPLIQUEE' ? 'ok' : 'warn');
      // Fiche, liste et historique relus (`['claims', …]`) ; la file de visa et celle de l'adverse aussi.
      void queryClient.invalidateQueries({ queryKey: ['claims'] });
      void queryClient.invalidateQueries({ queryKey: ['rectifications'] });
      onDone(rev);
    },
    onError: (err: unknown) => {
      toast(describeRectificationError(err, t, t('rectification.toast.error')), 'ko');
      setIssues({ blocking: rectificationBlocking(err), errors: rectificationValueErrors(err) });
    },
  });

  function submit() {
    if (!valid || !motif) return;
    setIssues({ blocking: [], errors: [] });
    mutation.mutate({
      changes: Object.fromEntries(rows.map((r) => [r.field, r.value.trim()])),
      motif,
      ...(motifTextTrim ? { motifText: motifTextTrim } : {}),
      ...(documentId ? { documentId } : {}),
    });
  }

  // Retour client 2026-11-17 : la pièce justificative se dépose depuis la fenêtre (même appel que les
  // pièces de preuve du dossier : `POST /documents/upload`, catégorie obligatoire) et est aussitôt jointe.
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadCategory, setUploadCategory] = useState<ClaimEvidenceCategory | ''>('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const uploadMutation = useMutation({
    mutationKey: rectifyMutationKey(claim.id),
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      form.append('claimId', claim.id);
      form.append('category', uploadCategory);
      return apiPostForm<DocumentUploadResult>('/documents/upload', form);
    },
    onSuccess: (doc) => {
      setDocumentId(doc.id);
      setUploadOpen(false);
      setUploadFile(null);
      setUploadCategory('');
      toast(t('rectification.form.document.uploaded'), 'ok');
      void queryClient.invalidateQueries({ queryKey: ['documents', 'claim', claim.id] });
    },
    onError: (err: unknown) => toast(describeApiError(err, t, t('documents.attachments.toast.uploadError')), 'ko'),
  });

  // Aide de l'icône « i » (retour client 2026-11-17, `InfoTip`) : règle du visa hors recours (sous recours,
  // c'est l'encadré orangé qui la donne), puis la voie de correction des champs d'identité.
  // Retours 22/11 : plus de visa de la place — la note sur le visa n'a plus lieu d'être.
  const help = [t('rectification.form.identityNote'), t('rectification.form.otherNote')].join('\n\n');

  // Pendant un envoi (rectification ou pièce), la fenêtre ne se ferme pas (Annuler, croix, Échap) : l'issue
  // — appliquée, au visa, ou les blocages renvoyés par le back — doit rester lisible.
  const busy = mutation.isPending || uploadMutation.isPending;
  const close = () => {
    if (!busy) onClose();
  };

  const motifTextLabel = motif === 'AUTRE' ? t('rectification.form.motifText.autre') : motif === 'DECISION_COMMISSION' ? t('rectification.form.motifText.pv') : t('rectification.form.motifText');
  const titleId = `${uid}-title`;

  const footer = (
    <>
      <button type="button" className="btn-outline" disabled={busy} onClick={close}>
        {t('common.cancel')}
      </button>
      <button type="button" className="btn-primary" disabled={!valid || mutation.isPending} onClick={submit}>
        {t('rectification.form.submit')}
      </button>
    </>
  );

  return (
    <Modal open title={t('rectification.form.title')} onClose={close} footer={footer} dismissOnBackdrop={false}>
      <div className="rect-modal">
        <div className="rect-modal-head">
          <div className="rect-modal-heading">
            <div className="rect-modal-titlerow">
              <h2 id={titleId}>{t('rectification.form.title')}</h2>
              <InfoTip id={`${uid}-help`} text={help} label={t('rectification.form.info')} />
            </div>
            <p className="rect-modal-ref mono">{claim.numEconstat || claim.plateA || ''}</p>
          </div>
          <button type="button" className="rect-modal-close" aria-label={t('rectification.form.close')} disabled={busy} onClick={close}>
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="rect-modal-body">
          {/* Retour client 29/11 : l'encadré se limite à son titre et à sa phrase d'introduction (ni liste des cas,
              ni encadré sur le n° e-constat et les compagnies). */}
          {recoursRequest ? (
            <div className="rect-callout rect-callout-warn" role="note">
              <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
              <div>
                <strong className="rect-callout-title">{t('rectification.form.recours.title')}</strong>
                <p>{t('rectification.form.recours.lead')}</p>
              </div>
            </div>
          ) : null}
          {frozen ? (
            <p className="note warn rect-frozen" role="note">
              <span>{t('rectification.form.frozenNote')}</span>
            </p>
          ) : null}

          <div className="rect-section-head">
            <span className="rect-section-title">{t('rectification.form.fields')}</span>
            <span className="rect-count" aria-live="polite">
              {t(rows.length === 1 ? 'rectification.form.count.one' : 'rectification.form.count.other').replace('{n}', String(rows.length))}
            </span>
          </div>

          {rows.length === 0 ? <p className="rect-hint">{t('rectification.form.noFields')}</p> : null}
          {rows.map((r, i) => {
            const label = columns.label(r.field);
            const def = columns.byKey.get(r.field);
            const current = currentValueOf(r.field, claim, revisions);
            const cat = RECTIFICATION_FIELD_CATEGORY[r.field];
            const amount = isAmountField(r.field, def);
            return (
              <div key={r.field} className="rect-field" role="group" aria-label={label}>
                <div className="rect-field-head">
                  {/* L'unité est rappelée dans la saisie (« DA ») : le libellé du modèle d'import est allégé de « (DA) ». */}
                  <span className="rect-field-name">{amount ? label.replace(/\s*\(DA\)\s*$/, '') : label}</span>
                  {/* Seule la catégorie « Procédure » est signalée : elle exige un visa et une pièce. */}
                  {cat === 'C3e' ? <Tag tone="warn">{t(`rectification.category.${cat}` as TranslationKey)}</Tag> : null}
                  <button type="button" className="rect-field-remove" aria-label={`${t('rectification.form.remove')} : ${label}`} title={t('rectification.form.remove')} onClick={() => setRows((prev) => prev.filter((_, j) => j !== i))}>
                    <Trash2 size={16} strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
                <div className="rect-field-grid">
                  <div className="rect-field-col">
                    <span className="rect-field-label">{t('rectification.form.col.current')}</span>
                    <div className="rect-current">
                      {current === undefined ? (
                        <span className="rect-current-unknown">{t('rectification.form.current.unknown')}</span>
                      ) : amount ? (
                        (formatAmount(current, locale) ?? formatRevisionValue(current, yes, no, t('common.notSet')))
                      ) : (
                        formatRevisionValue(current, yes, no, t('common.notSet'))
                      )}
                    </div>
                  </div>
                  <ArrowRight className="rect-field-arrow" size={18} strokeWidth={2} aria-hidden="true" />
                  <div className="rect-field-col">
                    <span className="rect-field-label" aria-hidden="true">
                      {t('rectification.form.col.new')}
                    </span>
                    <ValueInput
                      def={def}
                      amount={amount}
                      ariaLabel={`${t('rectification.form.col.new')} : ${label}`}
                      value={r.value}
                      onChange={(v) => setRows((prev) => prev.map((x, j) => (j === i ? { ...x, value: v } : x)))}
                    />
                  </div>
                </div>
              </div>
            );
          })}

          {/* Liste native habillée en bouton « + Ajouter un champ » : champs groupés par catégorie, clavier natif. */}
          <div className="rect-add">
            <Plus className="rect-add-icon" size={16} strokeWidth={2.2} aria-hidden="true" />
            <select id={`${uid}-add`} aria-label={t('rectification.form.addField')} value="" disabled={rows.length >= MAX_RECTIFICATION_FIELDS} onChange={(e) => addField(e.target.value)}>
              <option value="">{t('rectification.form.addField.choose')}</option>
              {categories.map((cat) => (
                <optgroup key={cat} label={t(`rectification.category.${cat}` as TranslationKey)}>
                  {fieldsOfCategory(cat)
                    .filter((f) => !chosen.has(f))
                    .map((f) => (
                      <option key={f} value={f}>
                        {columns.label(f)}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </div>
          {emptyValue ? <p className="rect-hint">{t('rectification.form.emptyValue')}</p> : null}
          {rows.length >= MAX_RECTIFICATION_FIELDS ? <p className="rect-hint">{t('rectification.form.maxFields')}</p> : null}

          <div className="rect-control">
            <label htmlFor={`${uid}-motif`}>{t('rectification.form.motif')}</label>
            <select id={`${uid}-motif`} value={motif} onChange={(e) => setMotif(e.target.value as RectificationMotif | '')}>
              <option value="">{t('rectification.form.motif.choose')}</option>
              {RECTIFICATION_MOTIFS.map((m) => (
                <option key={m} value={m}>
                  {t(`rectification.motif.${m}` as TranslationKey)}
                </option>
              ))}
            </select>
          </div>

          <div className="rect-control">
            <label htmlFor={`${uid}-motif-text`}>
              <SplitLabel text={motifTextLabel} />
            </label>
            <textarea id={`${uid}-motif-text`} rows={3} maxLength={2000} value={motifText} aria-invalid={autreTooShort || pvMissing} onChange={(e) => setMotifText(e.target.value)} />
            {autreTooShort ? <p className="rect-hint">{t('rectification.form.motifText.tooShort')}</p> : null}
            {pvMissing ? <p className="rect-hint">{t('rectification.form.motifText.pvInvalid')}</p> : null}
          </div>

          <div className="rect-control">
            <label htmlFor={`${uid}-document`}>{t('rectification.form.document')}</label>
            <div className="rect-doc-row">
              <select id={`${uid}-document`} value={documentId} aria-invalid={documentRequired && !documentId} onChange={(e) => setDocumentId(e.target.value)}>
                <option value="">{t('rectification.form.document.none')}</option>
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.filename}
                    {d.category ? ` (${t(`documents.attachments.category.${d.category}` as TranslationKey)})` : ''}
                  </option>
                ))}
              </select>
              <button type="button" className="btn-outline rect-doc-upload" aria-expanded={uploadOpen} aria-controls={`${uid}-upload`} onClick={() => setUploadOpen((o) => !o)}>
                <Upload size={15} strokeWidth={2} aria-hidden="true" />
                {t('rectification.form.document.upload')}
              </button>
            </div>
            {documentsQuery.isSuccess && documents.length === 0 ? <p className="rect-hint">{t('rectification.form.document.empty')}</p> : null}
            {documentRequired && !documentId ? <p className="rect-hint">{t('rectification.form.document.required')}</p> : null}
            {uploadOpen ? (
              <div id={`${uid}-upload`} className="rect-upload">
                <div className="rect-control">
                  <label htmlFor={`${uid}-upload-category`}>{t('documents.attachments.categoryLabel')}</label>
                  <select id={`${uid}-upload-category`} value={uploadCategory} disabled={uploadMutation.isPending} onChange={(e) => setUploadCategory(e.target.value as ClaimEvidenceCategory | '')}>
                    <option value="">{t('documents.attachments.categoryPlaceholder')}</option>
                    {CLAIM_EVIDENCE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {t(`documents.attachments.category.${c}` as TranslationKey)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="rect-control">
                  <label htmlFor={`${uid}-upload-file`}>{t('rectification.form.document.file')}</label>
                  <input id={`${uid}-upload-file`} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" disabled={uploadMutation.isPending} onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)} />
                </div>
                <button type="button" className="btn-primary" disabled={!uploadFile || !uploadCategory || uploadMutation.isPending} onClick={() => uploadFile && uploadMutation.mutate(uploadFile)}>
                  {t('rectification.form.document.uploadSubmit')}
                </button>
                {/* Même limite que le dépôt d'une pièce de preuve du dossier (affichage seulement : le serveur refuse). */}
                <p className="rect-hint rect-upload-limits">
                  {t('documents.attachments.limits')
                    .replace('{formats}', 'PDF, JPEG, PNG, WEBP')
                    .replace('{size}', `${new Intl.NumberFormat(locale).format(CLAIM_EVIDENCE_MAX_SIZE_BYTES / (1024 * 1024))} ${t('documents.attachments.unit.MB')}`)}
                </p>
              </div>
            ) : null}
          </div>

          <IssueList title={t('rectification.blocking.title')} issues={issues.blocking} />
          <IssueList title={t('rectification.errors.title')} errors={issues.errors} />
        </div>
      </div>
    </Modal>
  );
}

/** Saisie au format des cellules d'import : oui/non, liste fermée, date AAAA-MM-JJ, texte (listes séparées par « ; »). */
function ValueInput({ def, amount, ariaLabel, value, onChange }: { def: ClaimColumnDef | undefined; amount: boolean; ariaLabel: string; value: string; onChange: (v: string) => void }) {
  const { t } = useI18n();
  if (def?.type === 'boolean') {
    return (
      <select aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('rectification.form.choose')}</option>
        <option value="oui">{t('common.yes')}</option>
        <option value="non">{t('common.no')}</option>
      </select>
    );
  }
  if (def?.type === 'enum' && def.enumValues) {
    return (
      <select aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('rectification.form.choose')}</option>
        {def.enumValues.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
    );
  }
  return (
    <>
      <span className={amount ? 'rect-input rect-input-unit' : 'rect-input'}>
        <input
          aria-label={ariaLabel}
          type={def?.type === 'date' ? 'date' : 'text'}
          inputMode={def?.type === 'number' ? 'decimal' : undefined}
          maxLength={500}
          placeholder={amount ? t('rectification.form.newAmount') : t('rectification.form.col.new')}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        {amount ? (
          <span className="rect-input-suffix" aria-hidden="true">
            DA
          </span>
        ) : null}
      </span>
      {def?.type === 'string[]' ? <span className="rect-hint">{t('rectification.form.listHint')}</span> : null}
    </>
  );
}

/**
 * Carte « Historique des versions » — frise (retours 23/11, maquette « Détail du dossier ») : du plus
 * récent au plus ancien (ordre du back). La version la plus récente et toute version encore en attente
 * (visa, adverse) sont dépliées ; les autres se déplient au clic et résument les champs modifiés.
 * Chaque version : changements « avant barré → après », motif, demandeur, pièce justificative, puis
 * verdict et état (« inchangés » le cas échéant) et les compléments (adverse, visa, rejet, alertes).
 * Le pied de frise rappelle la version initiale (création du dossier).
 */
export function RevisionHistory({ claimId, createdAt }: { claimId: string; createdAt?: string }) {
  const { t, locale } = useI18n();
  const columns = useImportColumns();
  const query = useRevisionHistory(claimId);
  const revisions = query.data ?? [];
  const documentsQuery = useClaimDocuments(claimId, revisions.some((r) => !!r.documentId));
  const titleId = useId();
  const currentId = revisions.find((r) => r.status === 'APPLIQUEE')?.id;
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const defaultOpen = (rev: ClaimRevisionView, i: number) => i === 0 || rev.status === 'A_VALIDER' || rev.status === 'A_ACCEPTER_ADVERSE';

  return (
    <section className="dd-card" aria-labelledby={titleId}>
      <div className="dd-card-head">
        <h2 id={titleId} className="dd-card-title">
          {t('rectification.history.title')}
        </h2>
        {revisions.length > 0 ? (
          <span className="dd-tl-count">{t(revisions.length > 1 ? 'rectification.history.count.other' : 'rectification.history.count.one').replace('{n}', String(revisions.length))}</span>
        ) : null}
      </div>
      {query.isLoading ? (
        <p className="dd-empty">{t('common.loading')}</p>
      ) : query.error ? (
        <div className="note ko" role="alert">
          <span>{t('common.error')}</span>
          <button type="button" onClick={() => query.refetch()}>
            {t('common.retry')}
          </button>
        </div>
      ) : (
        <>
        {revisions.length === 0 ? <p className="dd-empty">{t('rectification.history.empty')}</p> : null}
        <ol className="dd-tl">
          {revisions.map((rev, i) => {
            const open = toggled[rev.id] ?? defaultOpen(rev, i);
            const name = rev.version !== undefined ? `${t('rectification.history.version')} ${rev.version}` : t('rectification.history.version.none');
            const bodyId = `${titleId}-${rev.id}`;
            return (
              <li key={rev.id} className={rev.id === currentId ? 'dd-tl-item current' : 'dd-tl-item'}>
                <span className="dd-tl-dot" aria-hidden="true" />
                <article className="dd-tl-card" aria-label={`${t('rectification.history.version')} ${rev.version ?? ''}`}>
                  <button type="button" className="dd-tl-head" aria-expanded={open} aria-controls={bodyId} onClick={() => setToggled((m) => ({ ...m, [rev.id]: !open }))}>
                    <strong>{name}</strong>
                    <RevisionStatusTag status={rev.status} />
                    {rev.id === currentId ? <Tag tone="ok">{t('rectification.history.current')}</Tag> : null}
                    {!open ? <span className="dd-tl-summary">{rev.changes.map((ch) => columns.label(ch.field)).join(', ')}</span> : null}
                    <span className="dd-tl-at">{formatAt(rev.requestedAt, locale)}</span>
                    <ChevronDown size={16} aria-hidden="true" className="dd-tl-chev" />
                  </button>
                  {open ? (
                    <div id={bodyId} className="dd-tl-body">
                      <RevisionDiff changes={rev.changes} label={columns.label} />
                      <RevisionCore rev={rev} documents={documentsQuery.data} />
                      <RevisionFacts rev={rev} documents={documentsQuery.data} extrasOnly />
                    </div>
                  ) : null}
                </article>
              </li>
            );
          })}
          <li className="dd-tl-item initial">
            <span className="dd-tl-dot" aria-hidden="true" />
            <div className="dd-tl-initial">
              <span>
                <strong>{t('rectification.history.initial')}</strong> · {t('rectification.history.initialNote')}
              </span>
              <span className="dd-tl-at">{formatAt(createdAt, locale)}</span>
            </div>
          </li>
        </ol>
        </>
      )}
    </section>
  );
}

/** Changements d'une version : libellé du champ, ancienne valeur barrée → nouvelle valeur (ou « masquée »). */
function RevisionDiff({ changes, label }: { changes: ClaimRevisionView['changes']; label: (field: string) => string }) {
  const { t } = useI18n();
  const tOr = useTranslateOr();
  const yes = t('common.yes');
  const no = t('common.no');
  // Pièces fournies : libellés lisibles (« Carte grise ») plutôt que les codes du moteur d'éligibilité.
  const value = (field: string, v: unknown) =>
    field === 'piecesFournies' && Array.isArray(v) ? formatRevisionValue(v.map((p) => tOr(`dossiers.eligibility.piece.${String(p)}`, String(p))), yes, no, t('common.notSet')) : formatRevisionValue(v, yes, no, t('common.notSet'));
  return (
    <ul className="dd-diff" aria-label={t('rectification.history.changes')}>
      {changes.map((ch) => (
        <li key={ch.field}>
          <span className="dd-diff-field">{label(ch.field)}</span>
          {ch.masked ? (
            <span className="dd-muted">{t('rectification.history.masked')}</span>
          ) : (
            <span className="dd-diff-values">
              <del className="dd-diff-before mono">{value(ch.field, ch.before)}</del>
              <span aria-hidden="true">→</span>
              <ins className="dd-diff-after mono">{value(ch.field, ch.after)}</ins>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Motif, demandeur (initiales, nom, rôle), pièce justificative ; puis verdict et état de la version. */
function RevisionCore({ rev, documents }: { rev: ClaimRevisionView; documents?: DocumentView[] }) {
  const { t } = useI18n();
  const tOr = useTranslateOr();
  const initials = rev.requestedBy
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
  const label = (prefix: string, v?: string) => (v ? tOr(`${prefix}.${v}`, v) : t('common.notSet'));
  const unchanged = rev.verdictBefore === rev.verdictAfter && rev.stateBefore === rev.stateAfter;
  const decided = rev.status === 'APPLIQUEE';
  return (
    <>
      <dl className="dd-tl-core">
        <div>
          <dt>{t('rectification.history.motif')}</dt>
          <dd>
            {t(`rectification.motif.${rev.motif}` as TranslationKey)}
            {displayServerText(rev.motifText) ? ` : ${displayServerText(rev.motifText)}` : ''}
          </dd>
        </div>
        <div>
          <dt>{t('rectification.history.requestedBy')}</dt>
          <dd className="dd-tl-who">
            <span className="dd-tl-avatar" aria-hidden="true">
              {initials}
            </span>
            <span>
              {rev.requestedBy}
              <small>{tOr(`params.role.${rev.requestedByRole}`, rev.requestedByRole)}</small>
            </span>
          </dd>
        </div>
        <div>
          <dt>{t('rectification.history.document')}</dt>
          <dd>{rev.documentId ? <DocumentName documentId={rev.documentId} documents={documents} /> : t('rectification.history.document.none')}</dd>
        </div>
      </dl>
      {rev.verdictBefore || rev.verdictAfter || rev.stateBefore || rev.stateAfter ? (
        <p className="dd-tl-outcome">
          <Info size={14} aria-hidden="true" />
          {decided && unchanged ? (
            <>
              <span>{t('rectification.history.unchanged')}</span>
              {rev.verdictAfter ? <EligibilityVerdictTag verdict={rev.verdictAfter} /> : null}
            </>
          ) : (
            <>
              <span>
                {t('rectification.history.verdict')} : <span>{`${label('dossiers.eligibility', rev.verdictBefore)} → ${label('dossiers.eligibility', rev.verdictAfter)}`}</span>
              </span>
              <span>·</span>
              <span>
                {t('rectification.history.state')} : <span>{`${label('dossiers.state', rev.stateBefore)} → ${label('dossiers.state', rev.stateAfter)}`}</span>
              </span>
            </>
          )}
        </p>
      ) : null}
    </>
  );
}

function EligibilityVerdictTag({ verdict }: { verdict: string }) {
  const tOr = useTranslateOr();
  return <Tag tone={verdict === 'ELIGIBLE_IDA' ? 'ok' : verdict === 'HORS_IDA' ? 'ko' : 'a'}>{tOr(`dossiers.eligibility.${verdict}`, verdict)}</Tag>;
}
