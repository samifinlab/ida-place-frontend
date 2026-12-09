'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { Download, FileText, Paperclip, Plus, ShieldCheck, Upload } from 'lucide-react';
import { AttachmentsPanel, attachmentsQuery } from '@/components/documents/AttachmentsPanel';
import Link from 'next/link';
import { AlreadyDeclaredReport, claimHref } from '@/components/dossier/AdverseDeclared';
import { Modal } from '@/components/ui/Modal';
import { Table, Column } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { Tag, TagTone } from '@/components/ui/Tag';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet, apiGetBlob, apiPostForm } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { isCompanyRole } from '@/lib/auth/roles';
import { companyDisplayLabel } from '@/lib/company-label';
import { useApiErrorMessage } from '@/lib/error-message';
import { saveBlob } from '@/lib/save-blob';
import { ClaimImportReport, ClaimImportRowResult, ClaimImportWarning, ClaimColumnDef, CompanyListItem, Paginated } from '@/lib/types';
import { formatDateTime } from '@/lib/date-format';
import { parseEligibilityReason } from '@/lib/eligibility-reasons';

const PAGE_SIZE = 6; // pagination fixe 6/p — A.5

const WARNING_LABELS: Record<ClaimImportWarning['code'], TranslationKey> = {
  BAREME_NON_PUBLIE: 'import.warning.BAREME_NON_PUBLIE',
  CIRCONSTANCE_INVALIDE: 'import.warning.CIRCONSTANCE_INVALIDE',
  FORMULE_NEUTRALISEE: 'import.warning.FORMULE_NEUTRALISEE',
  DECLARATION_CORRIGEE: 'import.warning.DECLARATION_CORRIGEE',
  AGENCE_B_NON_RENSEIGNEE: 'import.warning.AGENCE_B_NON_RENSEIGNEE',
  COLONNE_INCONNUE: 'import.warning.COLONNE_INCONNUE',
  COLONNE_SANS_TITRE: 'import.warning.COLONNE_SANS_TITRE',
  WILAYA_COMMUNE_IGNOREES: 'import.warning.WILAYA_COMMUNE_IGNOREES',
  DOSSIER_PROCHE: 'import.warning.DOSSIER_PROCHE',
};

function warningTone(code: ClaimImportWarning['code']): TagTone {
  return code === 'FORMULE_NEUTRALISEE' || code === 'DECLARATION_CORRIGEE' || code === 'AGENCE_B_NON_RENSEIGNEE' || code === 'COLONNE_INCONNUE' || code === 'COLONNE_SANS_TITRE' || code === 'WILAYA_COMMUNE_IGNOREES' || code === 'DOSSIER_PROCHE' ? 'warn' : 'a';
}

export default function ImportPage() {
  const { t, locale } = useI18n();
  const { me, hasPrivilege } = useAuth();
  const { toast } = useToast();
  const errorMessage = useApiErrorMessage();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [reportPage, setReportPage] = useState(1);
  const [warningsPage, setWarningsPage] = useState(1);
  // Client 06/12 : onglet « Historique des lots » retiré — seul le dernier rapport (onglet « Aperçu ») est gardé.
  const [latestReport, setLatestReport] = useState<ClaimImportReport | undefined>(undefined);
  const [importError, setImportError] = useState<string | null>(null);
  /** Import différé (202) : identifiant du job BullMQ en cours de traitement, null sinon. */
  const [pendingJob, setPendingJob] = useState<string | null>(null);
  /** Rôle place : compagnie déclarante désignée explicitement (SEC-02, 400 COMPAGNIE_REQUISE sinon). */
  const [declaringCompany, setDeclaringCompany] = useState('');
  /** Décision Product Owner 2026-10-25 : id du Claim dont la modale « Pièces jointes » (Phases 0/1) est ouverte, null sinon. */
  const [evidenceClaimId, setEvidenceClaimId] = useState<string | null>(null);
  // Écran découpé en onglets (2026-11-02, demande utilisateur « pages trop longues ») : une seule
  // section visible à la fois au lieu d'un long défilement. « Déposer » reste l'onglet par défaut
  // (le message « Accès réservé » doit rester visible sans clic, voir page.test.tsx). Client 06/12 :
  // onglets « Preuves de l'accident » et « Historique des lots » retirés — les pièces de preuve se
  // joignent ligne par ligne depuis « Aperçu des lignes » (bouton de la colonne « Pièces de preuve »).
  const [activeTab, setActiveTab] = useState<'upload' | 'preview'>('upload');

  const canImport = hasPrivilege('import');
  // SEC-02 : un rôle compagnie importe pour SA compagnie (portée par le jeton) ;
  // un rôle place doit désigner la compagnie déclarante (`?company=`).
  const companyRole = isCompanyRole(me?.role);
  const placeImporter = !!me && canImport && !companyRole;
  const targetCompany = companyRole ? me?.company ?? '' : declaringCompany;
  const ready = canImport && !!targetCompany;

  // SEC-07/21 : lecture minimisée par rôle — `GET /referential/companies` n'est appelée que pour
  // un rôle place (qui choisit la compagnie déclarante), jamais pour un rôle compagnie (sa
  // compagnie est imposée par le jeton, voir `company.test.tsx` : aucun appel à cette route pour
  // ce rôle). La bannière "Compagnies admises" (capture) n'est donc affichée, elle aussi, que
  // pour un rôle place — elle réutilise la même liste que le sélecteur, pas un second appel.
  const companiesQuery = useQuery({
    queryKey: ['referential', 'companies', 'import-picker'],
    queryFn: () => apiGet<Paginated<CompanyListItem>>('/referential/companies', { page: 1, pageSize: 100 }),
    enabled: placeImporter,
  });
  const activeCompanies = (companiesQuery.data?.items ?? []).filter((c) => c.status === 'ACTIF');
  const companyOptions = activeCompanies;

  // Un seul jeu de colonnes désormais exposé au téléchargement (retour client 2026-11-04) : le
  // modèle « v2 étendu » (le plus complet) — `GET /claims/import/columns` (v1) n'est plus
  // interrogé depuis cet écran. Le backend continue d'accepter les deux formats en entrée.
  const columnsV2Query = useQuery({
    queryKey: ['claims', 'import', 'columns', 'v2'],
    queryFn: () => apiGet<ClaimColumnDef[]>('/claims/import/columns/v2'),
  });

  // Réponse 202 = import déposé en file d'attente (IMPORT_QUEUE_ENABLED côté API) :
  // le rapport arrive par polling de GET /claims/import/jobs/:jobId.
  type ImportJobAccepted = { jobId: string; status: 'EN_COURS' };
  type ImportJobStatus = { status: 'EN_COURS' | 'TERMINE' | 'ECHEC'; report?: ClaimImportReport; error?: string };

  const importMutation = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      // Rôle compagnie : aucun paramètre, le backend retient la compagnie du jeton.
      return apiPostForm<ClaimImportReport | ImportJobAccepted>('/claims/import', form, placeImporter ? { company: declaringCompany } : undefined);
    },
    onSuccess: (result) => {
      if ('jobId' in result) {
        setPendingJob(result.jobId);
        return;
      }
      setImportError(null);
      setLatestReport(result);
      setReportPage(1);
      setWarningsPage(1);
      toast(t('import.toast.success'), 'ok');
    },
    onError: (err: unknown) => {
      const message = errorMessage(err, t('import.toast.error'));
      setImportError(message);
      toast(message, 'ko');
    },
  });

  // Polling du job d'import différé jusqu'au rapport final (robustesse : le
  // traitement ne bloque plus l'interface ni le serveur pendant l'analyse).
  useEffect(() => {
    if (!pendingJob) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const s = await apiGet<ImportJobStatus>(`/claims/import/jobs/${pendingJob}`);
        if (cancelled) return;
        if (s.status === 'TERMINE' && s.report) {
          setImportError(null);
          setLatestReport(s.report as ClaimImportReport);
          setReportPage(1);
          setWarningsPage(1);
          toast(t('import.toast.success'), 'ok');
          setPendingJob(null);
        } else if (s.status === 'ECHEC') {
          const message = s.error || t('import.toast.error');
          setImportError(message);
          toast(message, 'ko');
          setPendingJob(null);
        } else {
          timer = setTimeout(poll, 1500);
        }
      } catch {
        if (!cancelled) timer = setTimeout(poll, 3000);
      }
    };
    timer = setTimeout(poll, 800);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingJob]);

  const handleFiles = useCallback(
    (files: FileList | null) => {
      if (!ready || pendingJob || !files || files.length === 0) return;
      importMutation.mutate(files[0]);
      if (fileInputRef.current) fileInputRef.current.value = '';
    },
    [ready, pendingJob, importMutation],
  );

  /**
   * Modèle à remplir : classeur `.xlsx` mis en forme (charte graphique IDA — fond anthracite,
   * filet orange, logo IDA), généré par le backend (`GET /claims/import/template.xlsx`,
   * SEC-43 : non confidentiel, mêmes colonnes que `GET /claims/import/columns/v2`). Un seul
   * modèle proposé (retour client 2026-11-04) : le jeu de colonnes « v2 étendu » (le plus
   * complet) — le backend continue d'accepter `.xlsx` ET `.csv` en entrée, seul le choix du
   * modèle à télécharger est simplifié. Retour client 2026-11-05 : Excel mis en forme plutôt
   * qu'un CSV brut (`apiGetBlob`/`saveBlob`, même schéma que le téléchargement des pièces jointes).
   */
  async function onDownloadTemplate() {
    const cols = columnsV2Query.data;
    if (!cols) return;
    try {
      const blob = await apiGetBlob('/claims/import/template.xlsx');
      // Retour client 26/11 : canevas du client (25 colonnes lues d'après leur titre) — nom de fichier sans nombre de colonnes.
      saveBlob(blob, 'modele-import-IDA.xlsx');
    } catch (err) {
      toast(errorMessage(err, t('import.toast.error')), 'ko');
    }
  }

  // Après un import : l'écran bascule sur l'onglet « Aperçu » pour montrer le résultat sans action
  // supplémentaire (l'import a pu être lancé depuis l'onglet « Déposer ») ; les pièces de preuve se
  // joignent depuis chaque ligne.
  useEffect(() => {
    if (latestReport) setActiveTab('preview');
  }, [latestReport]);
  const reportRowsTotal = latestReport?.rows.length ?? 0;
  const reportRows = latestReport ? latestReport.rows.slice((reportPage - 1) * PAGE_SIZE, reportPage * PAGE_SIZE) : [];

  const warnings = latestReport?.warnings ?? [];
  const columnLabel = new Map((columnsV2Query.data ?? []).map((c) => [c.index, c.label]));
  // Retour client 26/11 : colonnes lues d'après leur titre — le n° de colonne du fichier ne désigne plus forcément
  // la même colonne du modèle ; le libellé se lit d'abord par la clé.
  const columnLabelByKey = new Map((columnsV2Query.data ?? []).map((c) => [c.key, c.label]));
  const warningColumns: Column<ClaimImportWarning>[] = [
    // Retour client 26/11 : un avertissement d'en-tête (colonne non reconnue) porte la ligne 0.
    { key: 'rowNumber', header: t('import.col.row'), render: (w) => (w.rowNumber === 0 ? t('import.warnings.headerRow') : <span className="mono">{w.rowNumber}</span>) },
    {
      key: 'column',
      header: t('import.warnings.col.column'),
      // Avis expert 30/11 : un dossier proche ne vise aucune colonne.
      render: (w) =>
        w.code === 'DOSSIER_PROCHE' ? null : (
        <>
          {/* Lecture par titre (26/11) : le n° affiché est celui du FICHIER importé quand il est connu. */}
          <span className="mono">{w.fileColumn ?? w.column}</span> · {columnLabelByKey.get(w.columnKey) ?? (w.columnKey || columnLabel.get(w.column))}
        </>
      ),
    },
    {
      key: 'code',
      header: t('import.warnings.col.code'),
      align: 'center', // retour client 2026-11-05 : badge centré dans une colonne large
      render: (w) => <Tag tone={warningTone(w.code)}>{WARNING_LABELS[w.code] ? t(WARNING_LABELS[w.code]) : w.code}</Tag>,
    },
    {
      key: 'message',
      header: t('import.warnings.col.message'),
      // Avis expert 30/11 : un dossier proche s'ouvre d'un clic (avertissement, jamais bloquant).
      render: (w) =>
        w.code === 'DOSSIER_PROCHE' && w.claimId ? (
          <>
            {w.message}{' '}
            <Link className="im-link" href={claimHref(w.claimId)}>
              {t('adverseCheck.near.open')}
            </Link>
          </>
        ) : (
          w.message
        ),
    },
  ];

  const reportColumns: Column<ClaimImportRowResult>[] = [
    { key: 'rowNumber', header: t('import.col.row'), render: (r) => <span className="mono">{r.rowNumber}</span> },
    {
      key: 'verdict',
      header: t('import.col.verdict'),
      align: 'center', // retour client 2026-11-05 : badge centré dans une colonne large
      render: (r) => (
        <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
          {/* Retour client 01/12 : plus de badge « Hors recours, même compagnie » (dossier IDA ordinaire). */}
          <Tag tone={r.verdict === 'ELIGIBLE_IDA' ? 'ok' : 'ko'}>{r.verdict === 'ELIGIBLE_IDA' ? t('import.verdict.eligible') : t('import.verdict.ineligible')}</Tag>
          {r.rejected ? <Tag tone="warn">{t('import.verdict.rejected')}</Tag> : null}
        </span>
      ),
    },
    {
      key: 'reasons',
      header: t('import.col.reasons'),
      // Motifs du moteur affichés sans article, dates en JJ/MM/AAAA (même découpage que la fiche dossier).
      render: (r) => (r.reasons.length > 0 ? r.reasons.map((x) => parseEligibilityReason(x).text).join(' · ') : null),
    },
    {
      key: 'evidence',
      header: t('import.col.evidence'),
      // Client 06/12 : bouton pilule de ligne (même hauteur que les autres actions de ligne), avec le nombre de pièces.
      render: (r) => (r.claimId ? <EvidenceButton claimId={r.claimId} onOpen={() => setEvidenceClaimId(r.claimId as string)} /> : null),
    },
  ];


  // Bouton d'en-tête : un seul modèle proposé (retour client 2026-11-04) — le jeu de colonnes
  // « v2 étendu » (le plus complet, barème Art. 14), seul CSV À REMPLIR téléchargeable désormais
  // (une ligne d'en-tête : les libellés des colonnes). Le second modèle (« v1 ») et le lien
  // « Dictionnaire des colonnes » ont été retirés de cet écran à la demande du client — le
  // parseur backend continue d'accepter les deux formats en entrée (`POST /claims/import`).
  const templateData = columnsV2Query.data;

  return (
    <div className="im-screen">
      <FolioHeader
        title={t('import.title')}
        actions={
          <button
            type="button"
            className="btn-primary im-btn"
            onClick={onDownloadTemplate}
            disabled={!templateData}
            title={t('import.template.note')}
          >
            <Download size={15} strokeWidth={2} aria-hidden="true" />
            {t('import.template.v2.short')}
          </button>
        }
      />

      <Tabs
        items={[
          { key: 'upload', label: t('import.tab.upload') },
          { key: 'preview', label: t('import.tab.preview') },
        ]}
        activeKey={activeTab}
        onChange={(key) => setActiveTab(key as typeof activeTab)}
      />

      {!canImport && activeTab === 'upload' ? (
        <div className="note warn im-forbidden" role="alert">
          <strong>{t('import.forbidden.title')}</strong>
          <span>{t('import.forbidden.body')}</span>
        </div>
      ) : null}

      {canImport && activeTab === 'upload' ? (
        <div className="sheet im-upload">
          <div className="sheet-body">
            {/* SEC-02 : compagnie déclarante — choisie par un rôle place, imposée par le jeton pour un rôle compagnie. */}
            <div className="im-company">
              {placeImporter ? (
                companiesQuery.error ? (
                  <div className="note ko" role="alert">
                    <span>{t('common.error')}</span>
                    <button type="button" onClick={() => companiesQuery.refetch()}>
                      {t('common.retry')}
                    </button>
                  </div>
                ) : (
                  <label className="im-field">
                    <span className="im-field-label">{t('import.company.label')}</span>
                    <select
                      className="im-select"
                      value={declaringCompany}
                      required
                      disabled={companiesQuery.isLoading || importMutation.isPending}
                      onChange={(e) => setDeclaringCompany(e.target.value)}
                    >
                      <option value="">{companiesQuery.isLoading ? t('common.loading') : t('import.company.placeholder')}</option>
                      {companyOptions.map((c) => (
                        <option key={c.code} value={c.code}>
                          {companyDisplayLabel(c.code, c.name)}
                        </option>
                      ))}
                    </select>
                  </label>
                )
              ) : companyRole ? (
                <p className="im-own">
                  {t('import.company.own')} <strong className="mono">{me?.company ?? t('common.notSetF')}</strong>
                </p>
              ) : null}
            </div>

            {/* Bandeau d'information (capture) — liste RÉELLE des compagnies actives
                (`GET /referential/companies`), jamais une liste figée en dur. Rôle place
                uniquement (même périmètre que le sélecteur ci-dessus, SEC-07/21). Volontairement
                SANS « fichier lu localement / aucun envoi réseau » : le fichier est transmis à
                l'API (`POST /claims/import`) — la règle d'attribution SEC-02 la remplace. */}
            {placeImporter ? (
              <p className="im-notice" role="note">
                <ShieldCheck size={15} strokeWidth={2} aria-hidden="true" />
                <span>
                  {t('import.company.placeHint')} {t('import.notice.companies')}{' '}
                  {companiesQuery.isLoading ? t('import.notice.companiesLoading') : activeCompanies.map((c) => c.code).join(' · ') || t('common.notSet')}
                </span>
              </p>
            ) : null}

            {/* Zone de dépôt drag-drop (A.4, écran 3) — inactive tant que la compagnie déclarante n'est pas choisie ou qu'un import est en cours. */}
            <div
              role="button"
              tabIndex={ready && !pendingJob ? 0 : -1}
              aria-disabled={!ready || !!pendingJob}
              aria-label={t('import.dropzone.title')}
              className={`im-drop${dragOver ? ' is-over' : ''}${ready && !pendingJob ? '' : ' is-disabled'}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                handleFiles(e.dataTransfer.files);
              }}
              onClick={() => ready && !pendingJob && fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (ready && !pendingJob && (e.key === 'Enter' || e.key === ' ')) fileInputRef.current?.click();
              }}
            >
              <Upload className="im-drop-icon" size={24} strokeWidth={1.8} aria-hidden="true" />
              <strong className="im-drop-title">{t('import.dropzone.title')}</strong>
              <p className="im-drop-sub">{ready ? (pendingJob ? t('import.progress') : t('import.dropzone.subtitle')) : t('import.company.required')}</p>
              <button
                type="button"
                className="btn-primary im-btn"
                disabled={!ready || importMutation.isPending || !!pendingJob}
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
              >
                <FileText size={15} strokeWidth={2} aria-hidden="true" />
                {t('import.dropzone.button')}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                aria-hidden="true"
                style={{ display: 'none' }}
                onChange={(e) => handleFiles(e.target.files)}
              />
            </div>

            {importMutation.isPending ? (
              <p role="status" className="im-status">
                {t('import.uploading')}
              </p>
            ) : importError ? (
              <p className="note ko im-status" role="alert">
                {importError}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* "Aperçu des lignes importées" (capture) — verdict d'éligibilité IDA réel par ligne
          (API, ligne à ligne), pas de donnée recalculée côté front (C.1). */}
      {activeTab === 'preview' ? (
      <div className="sheet im-preview">
        <div className="sheet-head">
          <span>{t('import.preview.title')}</span>
        </div>
        <div className="sheet-body">
          {!latestReport ? (
            <p className="im-empty">{t('import.preview.empty')}</p>
          ) : (
            <>
              <dl className="im-report">
                <Field label={t('import.report.file')}>
                  <span className="mono">{latestReport.fileName}</span>
                </Field>
                <Field label={t('import.report.company')}>
                  <span className="mono">{latestReport.company ?? t('common.notSetF')}</span>
                </Field>
                <Field label={t('import.report.importedAt')}>{formatDateTime(latestReport.importedAt)}</Field>
                <Field label={t('import.report.total')}>{latestReport.totalRows}</Field>
                <Field label={t('import.report.eligible')}>
                  <Tag tone="ok">{latestReport.eligibleCount}</Tag>
                </Field>
                <Field label={t('import.report.ineligible')}>
                  <Tag tone="ko">{latestReport.ineligibleCount}</Tag>
                </Field>
                <Field label={t('import.report.rejected')}>
                  <Tag tone={latestReport.rejectedCount > 0 ? 'warn' : 'a'}>{latestReport.rejectedCount ?? 0}</Tag>
                </Field>
              </dl>
              {latestReport.rejectedCount > 0 ? (
                <p className="note warn im-note" role="status">
                  {t('import.report.rejectedNote')}
                </p>
              ) : null}

              <Table
                columns={reportColumns}
                rows={reportRows}
                page={reportPage}
                total={reportRowsTotal}
                pageSize={PAGE_SIZE}
                onPageChange={setReportPage}
                getRowKey={(r) => String(r.rowNumber)}
              />

              {warnings.length > 0 ? (
                <section aria-label={t('import.warnings.title')} className="im-warnings">
                  <strong className="im-warnings-title">
                    {t('import.warnings.title')} ({warnings.length})
                  </strong>
                  <p className="im-warnings-note">{t('import.warnings.note')}</p>
                  <Table
                    columns={warningColumns}
                    rows={warnings.slice((warningsPage - 1) * PAGE_SIZE, warningsPage * PAGE_SIZE)}
                    page={warningsPage}
                    total={warnings.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setWarningsPage}
                    getRowKey={(w) => `${w.rowNumber}-${w.column}`}
                  />
                </section>
              ) : null}

              {/* Retour client 29/11 : bilan des accidents déjà déclarés par la partie adverse (aucun dossier créé). */}
              <AlreadyDeclaredReport items={latestReport.alreadyDeclared} />
            </>
          )}
        </div>
      </div>
      ) : null}

      <Modal open={evidenceClaimId !== null} title={t('import.evidence.title')} onClose={() => setEvidenceClaimId(null)}>
        {evidenceClaimId ? <AttachmentsPanel claimId={evidenceClaimId} /> : null}
      </Modal>
    </div>
  );
}

/**
 * Client 06/12 — bouton « Pièces de preuve » d'une ligne importée : pilule en pointillés « + Ajouter des
 * pièces » sans pièce, pilule pleine « 2 pièces » sinon. Nombre lu par la MÊME requête que le panneau des
 * pièces (`attachmentsQuery`, cache partagé : il se met à jour après un ajout ou une suppression).
 */
function EvidenceButton({ claimId, onOpen }: { claimId: string; onOpen: () => void }) {
  const { t } = useI18n();
  const { queryKey, queryFn } = attachmentsQuery({ claimId });
  const docs = useQuery({ queryKey, queryFn });
  const count = docs.data?.length;
  if (count === 0) {
    return (
      <button type="button" className="im-evidence-btn is-empty" onClick={onOpen} title={t('import.evidence.title')}>
        <Plus size={14} strokeWidth={2} aria-hidden="true" />
        {t('import.evidence.add')}
      </button>
    );
  }
  return (
    <button type="button" className="im-evidence-btn" onClick={onOpen} title={t('import.evidence.title')}>
      <Paperclip size={14} strokeWidth={2} aria-hidden="true" />
      {count === undefined ? t('import.evidence.button') : count === 1 ? t('import.evidence.count.one') : t('import.evidence.count.many').replace('{n}', String(count))}
    </button>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="im-report-label">{label}</dt>
      <dd className="im-report-value">{children}</dd>
    </div>
  );
}
