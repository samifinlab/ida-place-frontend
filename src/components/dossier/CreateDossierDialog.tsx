'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Combobox, ComboboxOption } from '@/components/ui/Combobox';
import { Modal } from '@/components/ui/Modal';
import { Tag } from '@/components/ui/Tag';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet, apiPath, apiPost, apiPostForm } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { isCompanyRole } from '@/lib/auth/roles';
import { buildSingleRowCsv } from '@/lib/claim-row-csv';
import { companyDisplayLabel } from '@/lib/company-label';
import { useApiErrorMessage } from '@/lib/error-message';
import { clearDraft, loadDraft, saveDraft } from '@/lib/form-drafts';
import { AdverseAgency, AdverseCheckRequest, AdverseCheckResponse, AdverseDeclaredClaim, ClaimColumnDef, ClaimImportReport, CompanyListItem, Paginated, WilayaRef } from '@/lib/types';
import { DATE_MAX, DATE_MIN, FieldIssue, NO_FUTURE_DATES, REQUIRED_BY_STEP, RulesContext, StepKey, stepIssues } from './create-dossier-rules';
import { parseEligibilityReason } from '@/lib/eligibility-reasons';
import { AdverseClaimNotice, AdverseNearNotice, AlreadyDeclaredReport } from './AdverseDeclared';

/**
 * « Créer un dossier » (retour client 2026-11-11) — saisie d'un dossier SANS fichier Excel, en
 * plusieurs étapes. La saisie devient une ligne du modèle d'import (`buildSingleRowCsv`) envoyée à
 * `POST /claims/import` : mêmes règles qu'un import (éligibilité, anti-doublon, compagnie déclarante
 * du jeton, statut adverse au référentiel, appariement). Types des champs : ceux du modèle
 * (`GET /claims/import/columns/v2`).
 *
 * Retour client 2026-11-12 : heure en champ « heure », wilaya et commune en listes avec recherche ; libellés
 * propres au formulaire, sans « A »/« B » ; contrôles à chaque étape (`create-dossier-rules.ts`), message sous
 * le champ ; vérification présentée par sections, chacune avec « Modifier ».
 *
 * Retour client 2026-11-17 : rien n'est reproché à l'ouverture d'une étape ; dates futures non sélectionnables ;
 * un clic à côté ne ferme plus la fenêtre ; la saisie est gardée en brouillon (`lib/form-drafts`).
 *
 * Retour client 26/11 :
 *  - formulaire réduit aux colonnes du modèle Excel du client (N° e-constat, canal, GPS, téléphone, garantie,
 *    conducteur, véhicule immobilisé, catégorie, circonstances, montant estimé, expertise, constat, barème,
 *    exclusions, pièces, date de demande de recours et observations retirés) — ces champs ne sont plus envoyés,
 *    même depuis un brouillon enregistré avant (`FORM_FIELDS`) ; « Dommages corporels déclarés » passe à
 *    l'étape Accident ;
 *  - territoire « ETRANGER » : wilaya et commune vidées et désactivées ;
 *  - agence B : liste des compagnies, puis liste des agences de la compagnie choisie ;
 *  - « Montant expertisé » devient « Montant réclamé » ;
 *  - plus aucune alerte d'éligibilité pendant la saisie ni à la vérification : le dossier est classé après coup.
 *
 * Retour client 29/11 : le premier dossier déclaré fait foi. En quittant l'étape « Partie adverse (B) », le
 * formulaire demande au serveur (`POST /claims/adverse-check`) si la partie adverse a déjà déclaré ce même
 * accident ; si oui, la saisie s'arrête là (encart, « Ouvrir le dossier »). Un échec de cette vérification
 * laisse passer : le serveur refuse de toute façon la ligne à l'enregistrement (`alreadyDeclared` du rapport).
 */

interface CreateDossierDraft {
  step: number;
  values: Record<string, string>;
  company: string;
  /** Compagnie B choisie dans la première liste (l'agence, et donc la valeur envoyée, peut manquer encore). */
  companyB?: string;
  /**
   * Envoi lancé et non conclu (fenêtre fermée ou page rechargée pendant l'envoi) : le dossier a pu être créé
   * côté serveur. Repris, le brouillon le dit avant tout nouvel envoi — rien n'empêcherait un second dossier
   * identique.
   */
  sent?: boolean;
}

interface Step {
  key: StepKey;
  title: TranslationKey;
  fields: string[];
}

const STEPS: Step[] = [
  {
    key: 'accident',
    title: 'dossiers.create.step.accident',
    fields: ['dateAccident', 'heureAccident', 'dateDeclaration', 'nombreVehicules', 'territoire', 'wilaya', 'commune', 'lieuAccident', 'dommagesCorporelsDeclares'],
  },
  {
    key: 'partyA',
    title: 'dossiers.create.step.partyA',
    fields: ['assureAIdentite', 'numPoliceA', 'numAttestationA', 'validiteADebut', 'validiteAFin', 'immatriculationA'],
  },
  {
    key: 'partyB',
    title: 'dossiers.create.step.partyB',
    fields: ['compagnieB', 'assureBIdentite', 'numPoliceB', 'numAttestationB', 'validiteBDebut', 'validiteBFin', 'immatriculationB'],
  },
  {
    key: 'damages',
    title: 'dossiers.create.step.damages',
    fields: ['montantExpertise', 'responsabiliteDeclareeA', 'responsabiliteDeclareeB'],
  },
  { key: 'review', title: 'dossiers.create.step.review', fields: [] },
];

/** Seuls champs saisis — et donc envoyés : une valeur d'un ancien brouillon hors de cette liste est ignorée. */
const FORM_FIELDS: readonly string[] = STEPS.flatMap((s) => s.fields);

const FOREIGN = 'ETRANGER';

/** Saisie réduite aux champs du formulaire ; accident à l'étranger : ni wilaya ni commune. */
function formValues(values: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of FORM_FIELDS) if (typeof values[k] === 'string') out[k] = values[k];
  if (out.territoire === FOREIGN) {
    out.wilaya = '';
    out.commune = '';
  }
  return out;
}

/** Libellés du formulaire — identiques dans les deux onglets « partie » (la partie est dite par l'onglet). */
const FORM_LABELS: Record<string, TranslationKey> = {
  assureAIdentite: 'dossiers.create.f.identite',
  assureBIdentite: 'dossiers.create.f.identite',
  numPoliceA: 'dossiers.create.f.police',
  numPoliceB: 'dossiers.create.f.police',
  numAttestationA: 'dossiers.create.f.attestation',
  numAttestationB: 'dossiers.create.f.attestation',
  validiteADebut: 'dossiers.create.f.validiteDebut',
  validiteBDebut: 'dossiers.create.f.validiteDebut',
  validiteAFin: 'dossiers.create.f.validiteFin',
  validiteBFin: 'dossiers.create.f.validiteFin',
  immatriculationA: 'dossiers.create.f.immatriculation',
  immatriculationB: 'dossiers.create.f.immatriculation',
  compagnieB: 'dossiers.create.f.compagnieB',
  montantExpertise: 'dossiers.create.f.montantReclame',
  responsabiliteDeclareeA: 'dossiers.create.f.respA',
  responsabiliteDeclareeB: 'dossiers.create.f.respB',
};

/** Identifiants des deux listes de l'agence B (le second porte la valeur envoyée, colonne 20). */
const COMPANY_B_ID = 'create-compagnieB-company';
const AGENCY_B_ID = 'create-compagnieB';
const FOREIGN_NOTE_ID = 'create-territoire-foreign';

type ImportJobAccepted = { jobId: string; status: 'EN_COURS' };
type ImportJobStatus = { status: 'EN_COURS' | 'TERMINE' | 'ECHEC'; report?: ClaimImportReport; error?: string };
interface CommuneRef {
  code?: string;
  name: string;
  nameAr?: string;
}

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Compagnie d'une valeur de colonne 20 (`COMPAGNIE/AGENCE`, ou `COMPAGNIE` seule). */
function companyOf(agencyValue: string | undefined): string {
  return (agencyValue ?? '').split('/')[0].trim();
}

/**
 * Retour client 26/11 : plus d'alerte d'éligibilité pendant la saisie — les valeurs habituelles sont donc
 * préremplies (modifiables) pour qu'un champ laissé vide ne classe pas le dossier hors IDA par oubli.
 */
export const CREATE_DOSSIER_DEFAULTS: Readonly<Record<string, string>> = { nombreVehicules: '2', territoire: 'ALGERIE', dommagesCorporelsDeclares: 'non' };

/** Corps de `POST /claims/adverse-check` tiré de la saisie (polices omises quand elles sont vides). */
export function adverseCheckBody(values: Record<string, string>): AdverseCheckRequest {
  const opt = (v: string | undefined) => (v?.trim() ? v.trim() : undefined);
  return {
    dateAccident: (values.dateAccident ?? '').trim(),
    immatriculationA: (values.immatriculationA ?? '').trim(),
    immatriculationB: (values.immatriculationB ?? '').trim(),
    numPoliceA: opt(values.numPoliceA),
    numPoliceB: opt(values.numPoliceB),
    compagnieB: (values.compagnieB ?? '').trim(),
  };
}

export function CreateDossierDialog({ open, onClose, onOpenClaim }: { open: boolean; onClose: () => void; onOpenClaim?: (claimId: string) => void }) {
  const { t } = useI18n();
  const { me } = useAuth();
  const errorMessage = useApiErrorMessage();
  const queryClient = useQueryClient();
  const placeUser = !!me && !isCompanyRole(me.role);

  const [step, setStep] = useState(0);
  const [values, setValues] = useState<Record<string, string>>({ ...CREATE_DOSSIER_DEFAULTS });
  const [company, setCompany] = useState('');
  /** Compagnie B choisie (première liste) ; l'agence choisie ensuite donne `values.compagnieB`. */
  const [companyB, setCompanyB] = useState('');
  const [report, setReport] = useState<ClaimImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingJob, setPendingJob] = useState<string | null>(null);
  /** Étapes où « Suivant » a été demandé : les champs exigés vides n'y sont signalés qu'à partir de là. */
  const [attempted, setAttempted] = useState<Set<StepKey>>(new Set());
  /** Arrivée sur la vérification par « Modifier » : « Suivant » y ramène directement. */
  const [editingFromReview, setEditingFromReview] = useState(false);
  /** Saisie reprise d'un brouillon à l'ouverture (message + « Recommencer »). */
  const [draftRestored, setDraftRestored] = useState<'restored' | 'sent' | null>(null);
  /** Retour client 29/11 : dossier déjà déclaré par la partie adverse pour ce même accident (saisie bloquée). */
  const [adverseExisting, setAdverseExisting] = useState<AdverseDeclaredClaim | null>(null);
  /** Avis expert 30/11 : dossiers PROCHES de la partie adverse au dernier contrôle (avertissement, jamais bloquant). */
  const [adverseNear, setAdverseNear] = useState<AdverseDeclaredClaim[]>([]);
  const [adverseChecking, setAdverseChecking] = useState(false);
  /**
   * Données de rapprochement (date, immatriculations, polices, agence B, compagnie déclarante) au dernier contrôle
   * sans dossier adverse : une modification depuis la vérification finale impose un nouveau contrôle avant l'envoi.
   */
  const [adverseCheckedKey, setAdverseCheckedKey] = useState<string | null>(null);
  const draftKey = me ? `create-dossier.${me.user.id}` : null;

  // Reprise du brouillon à l'ouverture — réduite aux champs du formulaire actuel (un brouillon antérieur au
  // 26/11 peut porter des champs retirés depuis : ils ne reviennent pas, et ne sont donc jamais envoyés).
  useEffect(() => {
    if (!open || !draftKey) return;
    const draft = loadDraft<CreateDossierDraft>(draftKey);
    if (!draft) return;
    const restored = formValues(draft.values ?? {});
    if (Object.values(restored).every((v) => !v?.trim())) return;
    setValues(restored);
    setCompany(draft.company ?? '');
    setCompanyB(draft.companyB ?? companyOf(restored.compagnieB));
    setStep(Math.min(Math.max(0, draft.step ?? 0), STEPS.length - 1));
    setDraftRestored(draft.sent ? 'sent' : 'restored');
  }, [open, draftKey]);

  const columnsQuery = useQuery({
    queryKey: ['claims', 'import', 'columns', 'v2'],
    queryFn: () => apiGet<ClaimColumnDef[]>('/claims/import/columns/v2'),
    enabled: open,
  });
  const byKey = useMemo(() => new Map((columnsQuery.data ?? []).map((c) => [c.key, c])), [columnsQuery.data]);

  // SEC-07/21 : un rôle de place reçoit les fiches complètes (il désigne la compagnie déclarante) ; un rôle
  // compagnie la projection publique de ses concurrentes (code, nom, statut — SEC-26), suffisante pour la
  // liste des compagnies B (retour client 26/11).
  const companiesQuery = useQuery({
    queryKey: ['referential', 'companies', 'import-picker'],
    queryFn: () => apiGet<Paginated<CompanyListItem>>('/referential/companies', { page: 1, pageSize: 100 }),
    enabled: open,
  });
  const activeCompanies = useMemo(() => (companiesQuery.data?.items ?? []).filter((c) => c.status === 'ACTIF'), [companiesQuery.data]);
  // Retour client 25/11 : la déclaration est adressée directement à une AGENCE de la compagnie B — annuaire public
  // des agences actives. Retour client 01/12 : l'annuaire renvoie aussi les Directions régionales (`type: 'DR'`,
  // ex. les « Succursales » CAAT), jamais la DG.
  const agenciesQuery = useQuery({
    queryKey: ['referential', 'agencies', 'adverses'],
    queryFn: () => apiGet<AdverseAgency[]>('/referential/agencies/adverses'),
    enabled: open,
  });

  const wilayasQuery = useQuery({
    queryKey: ['referential', 'wilayas'],
    queryFn: () => apiGet<WilayaRef[]>('/referential/wilayas'),
    enabled: open,
  });
  const foreign = values.territoire === FOREIGN;
  const wilayaCode = foreign ? '' : (values.wilaya ?? '');
  const communesQuery = useQuery({
    queryKey: ['referential', 'wilayas', wilayaCode, 'communes'],
    queryFn: () => apiGet<CommuneRef[]>(apiPath`/referential/wilayas/${wilayaCode}/communes`),
    enabled: open && /^\d{2}$/.test(wilayaCode),
    retry: false,
  });

  const wilayaOptions: ComboboxOption[] = useMemo(
    () => (wilayasQuery.data ?? []).map((w) => ({ id: w.code, label: `${w.code} · ${w.name}`, searchText: `${w.code} ${w.name}`.toLowerCase() })),
    [wilayasQuery.data],
  );
  const communeOptions: ComboboxOption[] = useMemo(
    () => (communesQuery.data ?? []).map((c) => ({ id: c.name, label: c.name, searchText: `${c.name} ${c.nameAr ?? ''}`.toLowerCase() })),
    [communesQuery.data],
  );

  // ---- Agence B (retour client 26/11) : compagnie, puis agence de cette compagnie --------------------------
  const declarant = placeUser ? company : me?.company;
  /** Q4, avis expert 30/11 : agence déclarante (compte « Agence ») — jamais proposée comme agence B. */
  const declarantAgency = placeUser ? undefined : me?.agency;
  /**
   * Entités actives de l'annuaire (agences et, retour client 01/12, Directions régionales), par compagnie. Une DG
   * n'est jamais proposée (le serveur ne l'envoie pas : écartée ici par précaution).
   */
  const agenciesByCompany = useMemo(() => {
    const map = new Map<string, AdverseAgency[]>();
    for (const a of agenciesQuery.data ?? []) if (a.type !== 'DG') map.set(a.company, [...(map.get(a.company) ?? []), a]);
    return map;
  }, [agenciesQuery.data]);
  /** Nom de chaque compagnie connue (référentiel des compagnies, à défaut annuaire des agences). */
  const companyNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agenciesQuery.data ?? []) map.set(a.company, a.companyName);
    for (const c of activeCompanies) map.set(c.code, c.name);
    return map;
  }, [agenciesQuery.data, activeCompanies]);
  const companyLabel = (code: string) => companyDisplayLabel(code, companyNames.get(code));
  /**
   * Retour client 01/12 : entités proposées pour une compagnie B — toutes ses agences et DR ; pour sa propre
   * compagnie, toutes sauf l'agence déclarante.
   */
  const entitiesOf = useCallback(
    (code: string) => (agenciesByCompany.get(code) ?? []).filter((a) => !(code === declarant && declarantAgency && a.code.toUpperCase() === declarantAgency.toUpperCase())),
    [agenciesByCompany, declarant, declarantAgency],
  );
  /**
   * Compagnies B proposées : toutes les compagnies adhérentes actives — y compris celles sans agence au
   * référentiel. Q4, avis expert 30/11 : la compagnie déclarante y figure si elle a d'AUTRES entités à l'annuaire
   * (retour client 01/12 : accident entre deux de ses agences = dossier IDA ordinaire). Une valeur déjà choisie
   * reste affichée même si elle sort de la liste.
   */
  const companyBChoices = useMemo(() => {
    const codes = [...activeCompanies.map((c) => c.code), ...[...agenciesByCompany.keys()].filter((c) => !activeCompanies.some((x) => x.code === c))].filter(
      (c) => c !== declarant || entitiesOf(c).length > 0,
    );
    if (companyB && !codes.includes(companyB)) codes.push(companyB);
    return codes;
  }, [activeCompanies, agenciesByCompany, declarant, companyB, entitiesOf]);
  /** Q4, avis expert 30/11 : agences (et DR) de la compagnie choisie, sans l'agence déclarante (sa propre compagnie). */
  const agenciesOfB = useMemo(() => entitiesOf(companyB), [entitiesOf, companyB]);
  /** État de la seconde liste pour la compagnie choisie. */
  const agencyListState: 'pickCompany' | 'loading' | 'list' | 'none' | 'unavailable' = !companyB
    ? 'pickCompany'
    : agenciesQuery.isLoading
      ? 'loading'
      : agenciesQuery.isError
        ? 'unavailable'
        : agenciesOfB.length > 0
          ? 'list'
          : 'none';
  const wilayaNames = useMemo(() => new Map((wilayasQuery.data ?? []).map((w) => [w.code, w.name])), [wilayasQuery.data]);
  const agencyOptions: ComboboxOption[] = useMemo(() => {
    // Retour client 01/12 : une Direction régionale est signalée comme telle à la suite de son nom.
    const opts = agenciesOfB.map((a) => ({
      id: `${a.company}/${a.code}`,
      label: a.type === 'DR' ? `${a.name} (${a.code}) · ${t('dossiers.create.agencyB.typeDR')}` : `${a.name} (${a.code})`,
      searchText: `${a.name} ${a.code} ${a.wilaya ?? ''} ${a.wilaya ? (wilayaNames.get(a.wilaya) ?? '') : ''}`.toLowerCase(),
    }));
    // Agence déjà choisie devenue inactive : affichée, jamais masquée.
    const current = values.compagnieB ?? '';
    if (current.includes('/') && companyOf(current) === companyB && !opts.some((o) => o.id === current)) opts.push({ id: current, label: current.slice(current.indexOf('/') + 1), searchText: current.toLowerCase() });
    return opts;
  }, [agenciesOfB, companyB, wilayaNames, values.compagnieB, t]);

  // Compagnie sans agence au référentiel (ou annuaire indisponible) : la déclaration est adressée à la compagnie
  // (valeur `COMPAGNIE` seule, admise par l'import). Compagnie avec agences : une agence doit être choisie.
  useEffect(() => {
    if (!companyB || agencyListState === 'loading') return;
    setValues((prev) => {
      const cur = prev.compagnieB ?? '';
      const want = agencyListState === 'list' ? (cur.includes('/') && companyOf(cur) === companyB ? cur : '') : companyB;
      return cur === want ? prev : { ...prev, compagnieB: want };
    });
  }, [companyB, agencyListState]);

  const ctx: RulesContext = {
    today: localToday(),
    declarant: placeUser ? company || undefined : me?.company,
    declarantAgency,
  };

  const draftOf = (extra: Partial<CreateDossierDraft> = {}): CreateDossierDraft => ({ step, values, company, companyB, ...extra });

  // Brouillon : enregistré à chaque modification tant que le dossier n'est pas créé.
  useEffect(() => {
    if (!open || !draftKey || report) return;
    if (Object.values(values).every((v) => !v?.trim()) && !company && !companyB) return;
    saveDraft(draftKey, { step, values, company, companyB } satisfies CreateDossierDraft);
  }, [open, draftKey, report, step, values, company, companyB]);

  function discardDraft() {
    if (draftKey) clearDraft(draftKey);
    reset();
  }

  function reset() {
    setDraftRestored(null);
    setStep(0);
    setValues({ ...CREATE_DOSSIER_DEFAULTS });
    setCompany('');
    setCompanyB('');
    setReport(null);
    setError(null);
    setPendingJob(null);
    setAttempted(new Set());
    setEditingFromReview(false);
    setAdverseExisting(null);
    setAdverseNear([]);
    setAdverseChecking(false);
    setAdverseCheckedKey(null);
  }

  function close() {
    reset();
    onClose();
  }

  const finish = (r: ClaimImportReport) => {
    setPendingJob(null);
    setReport(r);
    // Dossier créé : le brouillon n'a plus lieu d'être. Un refus (ou un rapport sans ligne) le garde, pour
    // « Corriger la saisie », sans la marque d'envoi en cours.
    if (draftKey) {
      const row0 = r.rows[0];
      if (row0 && !row0.rejected) clearDraft(draftKey);
      else saveDraft(draftKey, draftOf());
    }
    void queryClient.invalidateQueries({ queryKey: ['claims'] });
    void queryClient.invalidateQueries({ queryKey: ['matching'] });
  };

  const submitMutation = useMutation({
    mutationFn: () => {
      const csv = buildSingleRowCsv(columnsQuery.data ?? [], formValues(values));
      const form = new FormData();
      form.append('file', new File([csv], 'saisie-manuelle.csv', { type: 'text/csv' }));
      return apiPostForm<ClaimImportReport | ImportJobAccepted>('/claims/import', form, placeUser ? { company } : undefined);
    },
    onSuccess: (result) => {
      setError(null);
      if ('jobId' in result) setPendingJob(result.jobId);
      else finish(result);
    },
    onError: (err: unknown) => {
      setError(errorMessage(err, t('dossiers.create.error')));
      if (draftKey) saveDraft(draftKey, draftOf());
    },
  });

  // Import différé (IMPORT_QUEUE_ENABLED côté API) : rapport obtenu par relecture du job.
  useEffect(() => {
    if (!pendingJob) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const s = await apiGet<ImportJobStatus>(`/claims/import/jobs/${pendingJob}`);
        if (cancelled) return;
        if (s.status === 'TERMINE' && s.report) finish(s.report);
        else if (s.status === 'ECHEC') {
          setPendingJob(null);
          setError(s.error || t('dossiers.create.error'));
        } else timer = setTimeout(poll, 1500);
      } catch {
        if (!cancelled) timer = setTimeout(poll, 3000);
      }
    };
    timer = setTimeout(poll, 600);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingJob]);

  const current = STEPS[step];
  /** Contrôles d'une étape, limités aux champs que le modèle d'import propose réellement. */
  const issuesFor = (s: StepKey): FieldIssue[] => stepIssues(s, values, ctx).filter((i) => byKey.has(i.field));
  const required = new Set(REQUIRED_BY_STEP[current.key].filter((k) => byKey.has(k)));
  const companyMissing = current.key === 'accident' && placeUser && !company;

  /** Problèmes à afficher sous les champs : un champ resté vide n'est signalé qu'après un essai de « Suivant ». */
  function visibleIssues(s: StepKey): FieldIssue[] {
    return issuesFor(s).filter((i) => !i.missing || (i.level === 'error' && attempted.has(s)));
  }
  const issues = visibleIssues(current.key);
  const issueOf = (k: string) => issues.find((i) => i.field === k && i.level === 'error') ?? issues.find((i) => i.field === k);
  const errorCount = issuesFor(current.key).filter((i) => i.level === 'error').length;

  /**
   * Agence B en erreur : la faute est sur la compagnie (aucune choisie, ou sa propre compagnie sans autre agence
   * proposée) ou sur l'agence (Q4 : l'agence déclarante elle-même, ou aucune autre agence choisie).
   */
  function companyBAtFault(issue: FieldIssue | undefined): boolean {
    return !!issue && issue.level === 'error' && (!companyB || (issue.message === 'dossiers.create.err.ownCompanyAgency' && agencyListState !== 'list'));
  }

  function label(k: string): string {
    const key = FORM_LABELS[k];
    return key ? t(key) : (byKey.get(k)?.label ?? k);
  }

  /**
   * Retour client 29/11 : la partie adverse a-t-elle déjà déclaré cet accident ? Dossier renvoyé : saisie bloquée.
   * Réseau ou serveur en échec : on laisse passer (le serveur refusera la ligne à l'enregistrement).
   */
  async function adverseAlreadyDeclared(): Promise<AdverseDeclaredClaim | null> {
    const key = adverseKey;
    setAdverseChecking(true);
    try {
      const res = await apiPost<AdverseCheckResponse>('/claims/adverse-check', adverseCheckBody(values), placeUser && company ? { company } : undefined);
      const existing = res?.existing ?? null;
      setAdverseCheckedKey(existing ? null : key);
      setAdverseNear(existing ? [] : (res?.near ?? []));
      return existing;
    } catch {
      // Contrôle en échec : laissé passer, mais refait au prochain passage (le serveur refusera de toute façon).
      setAdverseCheckedKey(null);
      setAdverseNear([]);
      return null;
    } finally {
      setAdverseChecking(false);
    }
  }

  /** Clé des données de rapprochement envoyées à `adverse-check` (et de la compagnie déclarante d'un rôle de place). */
  const adverseKey = JSON.stringify([adverseCheckBody(values), placeUser ? company : '']);

  /** « Ouvrir le dossier » existant : la fenêtre se ferme et le brouillon est effacé (aucun second dossier). */
  function openExisting(claimId: string) {
    if (draftKey) clearDraft(draftKey);
    close();
    if (onOpenClaim) onOpenClaim(claimId);
    else window.location.assign(`/dossiers/${encodeURIComponent(claimId)}`);
  }

  async function goNext() {
    if (adverseChecking) return;
    setAttempted((prev) => new Set(prev).add(current.key));
    if (errorCount > 0 || companyMissing) {
      // Focus sur le premier champ en erreur, dans l'ordre de la saisie.
      const firstBad = companyMissing ? 'company' : current.fields.find((k) => issuesFor(current.key).some((i) => i.field === k && i.level === 'error'));
      const targetId =
        firstBad === 'compagnieB'
          ? companyBAtFault(issuesFor(current.key).find((i) => i.field === 'compagnieB' && i.level === 'error'))
            ? COMPANY_B_ID
            : AGENCY_B_ID
          : firstBad
            ? `create-${firstBad}`
            : undefined;
      if (targetId) setTimeout(() => document.getElementById(targetId)?.focus(), 0);
      return;
    }
    if (current.key === 'partyB') {
      const existing = await adverseAlreadyDeclared();
      setAdverseExisting(existing);
      if (existing) return;
    }
    if (editingFromReview) {
      setEditingFromReview(false);
      setStep(STEPS.length - 1);
    } else setStep(step + 1);
  }

  /** Envoi : toutes les étapes sont revérifiées (une modification peut en invalider une autre) ; la
   *  première étape fautive est rouverte, ses erreurs affichées. */
  async function submit() {
    if (adverseChecking) return;
    const bad = STEPS.findIndex((s) => s.key !== 'review' && (issuesFor(s.key).some((i) => i.level === 'error') || (s.key === 'accident' && placeUser && !company)));
    if (bad >= 0) {
      setAttempted((prev) => new Set(prev).add(STEPS[bad].key));
      setEditingFromReview(true);
      setStep(bad);
      return;
    }
    // Retour client 29/11 (relecture) : données de rapprochement modifiées depuis le dernier contrôle (« Modifier »
    // depuis la vérification, brouillon repris) : nouveau contrôle avant l'envoi, même encart bloquant.
    if (adverseCheckedKey !== adverseKey) {
      const existing = await adverseAlreadyDeclared();
      setAdverseExisting(existing);
      if (existing) return;
    }
    if (draftKey) saveDraft(draftKey, draftOf({ sent: true }));
    setDraftRestored(null);
    submitMutation.mutate();
  }

  function goBack() {
    // « Précédent » quitte le mode « modification depuis la vérification » : on reprend le parcours normal.
    setEditingFromReview(false);
    if (step === 0) {
      // « Annuler » est un abandon voulu : le brouillon part avec ; la croix et Échap le gardent.
      if (draftKey) clearDraft(draftKey);
      close();
    } else setStep(step - 1);
  }

  function editStep(i: number) {
    setEditingFromReview(true);
    setStep(i);
  }

  function setValue(k: string, v: string) {
    // Une clé de l'accident modifiée : le dossier adverse trouvé n'est peut-être plus le même (revérifié à « Suivant »).
    setAdverseExisting(null);
    setValues((prev) => {
      const next = { ...prev, [k]: v };
      // Changer de wilaya efface une commune qui n'en fait plus partie.
      if (k === 'wilaya' && prev.wilaya !== v) next.commune = '';
      // Accident à l'étranger : ni wilaya ni commune (retour client 26/11).
      if (k === 'territoire' && v === FOREIGN) {
        next.wilaya = '';
        next.commune = '';
      }
      return next;
    });
  }

  /** Changer de compagnie B efface l'agence choisie (elle appartenait à l'ancienne compagnie). */
  function chooseCompanyB(code: string) {
    setAdverseExisting(null);
    setCompanyB(code);
    setValues((prev) => ({ ...prev, compagnieB: '' }));
  }

  function displayValue(k: string): string {
    const v = values[k] ?? '';
    if (v === 'oui') return t('common.yes');
    if (v === 'non') return t('common.no');
    if (k === 'wilaya') return wilayaOptions.find((o) => o.id === v)?.label ?? v;
    // Agence B relue « Compagnie — Agence », pas sous son code COMPAGNIE/AGENCE.
    if (k === 'compagnieB') {
      const co = companyOf(v);
      const slash = v.indexOf('/');
      if (slash < 0) return `${companyLabel(co)} · ${t('dossiers.create.agencyB.noneShort')}`;
      const code = v.slice(slash + 1).trim();
      const agency = agenciesByCompany.get(co)?.find((a) => a.code === code);
      return `${companyLabel(co)} · ${agency ? `${agency.name} (${agency.code})` : code}`;
    }
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (byKey.get(k)?.type === 'date' && iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
    return v;
  }

  /** Agence B : deux listes — compagnie (toutes les adhérentes sauf la déclarante), puis ses agences. */
  function renderAgencyB(): ReactNode {
    const issue = issueOf('compagnieB');
    const msgId = issue ? `${AGENCY_B_ID}-msg` : undefined;
    const onCompany = companyBAtFault(issue);
    const companyInvalid = issue?.level === 'error' && onCompany;
    const agencyInvalid = issue?.level === 'error' && !onCompany;
    const agencyRequired = agencyListState !== 'none' && agencyListState !== 'unavailable';
    const noteKey: TranslationKey | null =
      agencyListState === 'none' ? 'dossiers.create.agencyB.none' : agencyListState === 'unavailable' ? 'dossiers.create.agencyB.unavailable' : null;
    const noteId = noteKey ? `${AGENCY_B_ID}-note` : undefined;
    const message = issue ? (
      <small id={msgId} className={issue.level === 'error' ? 'cd-msg cd-msg-error' : 'cd-msg cd-msg-warn'}>
        {t(issue.message)}
      </small>
    ) : null;
    const companiesLoading = companiesQuery.isLoading && agenciesQuery.isLoading;
    return (
      <Fragment key="compagnieB">
        <div className={`cd-field${companyInvalid ? ' is-invalid' : ''}`}>
          <div className="cd-label-row">
            <label htmlFor={COMPANY_B_ID} className="cd-label">
              {t('dossiers.create.f.companyB')}
              <span className="cd-req" aria-hidden="true">
                {' '}
                *
              </span>
            </label>
          </div>
          <select
            id={COMPANY_B_ID}
            value={companyB}
            onChange={(e) => chooseCompanyB(e.target.value)}
            aria-required="true"
            aria-invalid={companyInvalid || undefined}
            aria-describedby={companyInvalid ? msgId : undefined}
          >
            <option value="">{companiesLoading ? t('common.loading') : t('dossiers.create.companyB.placeholder')}</option>
            {companyBChoices.map((code) => (
              <option key={code} value={code}>
                {companyLabel(code)}
              </option>
            ))}
          </select>
          {companyInvalid ? message : null}
        </div>
        <div className={`cd-field${agencyInvalid ? ' is-invalid' : issue && !companyInvalid ? ' is-warn' : ''}`}>
          <div className="cd-label-row">
            <label htmlFor={AGENCY_B_ID} className="cd-label">
              {label('compagnieB')}
              {agencyRequired ? (
                <span className="cd-req" aria-hidden="true">
                  {' '}
                  *
                </span>
              ) : null}
            </label>
          </div>
          <Combobox
            id={AGENCY_B_ID}
            options={agencyOptions}
            value={agencyListState === 'list' || agencyListState === 'loading' ? (values.compagnieB ?? '') : ''}
            onChange={(v) => setValue('compagnieB', v)}
            placeholder={agencyListState === 'pickCompany' ? t('dossiers.create.agencyB.pickCompany') : agencyListState === 'list' ? t('dossiers.create.agencyB.placeholder') : ''}
            emptyLabel={t('dossiers.create.combobox.empty')}
            loading={agencyListState === 'loading'}
            loadingLabel={t('common.loading')}
            disabled={agencyListState !== 'list'}
            required={agencyRequired}
            invalid={agencyInvalid}
            describedBy={[agencyInvalid ? msgId : undefined, noteId].filter(Boolean).join(' ') || undefined}
          />
          {noteKey ? (
            <small id={noteId} className="cd-hint">
              {t(noteKey)}
            </small>
          ) : null}
          {!companyInvalid ? message : null}
        </div>
        {/* Retour client 01/12 : plus de note « déclaration seule » pour sa propre compagnie (dossier IDA ordinaire). */}
      </Fragment>
    );
  }

  function renderField(k: string) {
    const col = byKey.get(k);
    if (!col) return null;
    if (k === 'compagnieB') return renderAgencyB();
    const id = `create-${k}`;
    const value = values[k] ?? '';
    const issue = issueOf(k);
    const msgId = issue ? `${id}-msg` : undefined;
    // Accident à l'étranger : wilaya et commune désactivées, avec l'explication liée aux deux champs.
    const foreignNote = foreign && (k === 'wilaya' || k === 'commune') ? FOREIGN_NOTE_ID : undefined;
    const describedBy = [msgId, foreignNote].filter(Boolean).join(' ') || undefined;
    const invalid = issue?.level === 'error';
    const common = { id, 'aria-invalid': invalid || undefined, 'aria-describedby': describedBy, 'aria-required': required.has(k) || undefined };

    let control: ReactNode;
    if (k === 'wilaya') {
      control = (
        <Combobox
          id={id}
          options={wilayaOptions}
          value={foreign ? '' : value}
          onChange={(v) => setValue(k, v)}
          placeholder={foreign ? '' : t('dossiers.create.wilaya.placeholder')}
          emptyLabel={t('dossiers.create.combobox.empty')}
          loading={wilayasQuery.isLoading}
          loadingLabel={t('common.loading')}
          disabled={foreign}
          invalid={invalid}
          describedBy={describedBy}
        />
      );
    } else if (k === 'commune' && !foreign && (communesQuery.data?.length ?? 0) > 0) {
      control = (
        <Combobox
          id={id}
          options={communeOptions}
          value={value}
          onChange={(v) => setValue(k, v)}
          placeholder={t('dossiers.create.commune.placeholder')}
          emptyLabel={t('dossiers.create.combobox.empty')}
          invalid={invalid}
          describedBy={describedBy}
        />
      );
    } else if (k === 'commune') {
      // Sans wilaya choisie, ou sans liste publiée pour elle : saisie libre, jamais bloquée.
      control = (
        <input
          {...common}
          type="text"
          value={foreign ? '' : value}
          disabled={foreign || !wilayaCode || communesQuery.isLoading}
          placeholder={foreign ? '' : !wilayaCode ? t('dossiers.create.commune.pickWilaya') : communesQuery.isLoading ? t('common.loading') : ''}
          onChange={(e) => setValue(k, e.target.value)}
        />
      );
    } else if (col.type === 'boolean') {
      control = (
        <select {...common} value={value} onChange={(e) => setValue(k, e.target.value)}>
          <option value="">{t('common.choose')}</option>
          <option value="oui">{t('common.yes')}</option>
          <option value="non">{t('common.no')}</option>
        </select>
      );
    } else if (col.type === 'enum') {
      control = (
        <select {...common} value={value} onChange={(e) => setValue(k, e.target.value)}>
          <option value="">{t('common.choose')}</option>
          {(col.enumValues ?? []).map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      );
    } else {
      const type = k === 'heureAccident' ? 'time' : col.type === 'date' ? 'date' : col.type === 'number' ? 'number' : 'text';
      control = (
        <input
          {...common}
          type={type}
          inputMode={col.type === 'number' ? 'decimal' : undefined}
          value={value}
          // Retour client 01/12 : calendrier borné à 1950–2100 (la saisie au clavier reste contrôlée par `stepIssues`).
          min={type === 'date' ? DATE_MIN : undefined}
          max={type === 'date' ? (NO_FUTURE_DATES.includes(k) ? ctx.today : DATE_MAX) : undefined}
          onChange={(e) => setValue(k, e.target.value)}
        />
      );
    }

    return (
      <div key={k} className={`cd-field${invalid ? ' is-invalid' : issue ? ' is-warn' : ''}`}>
        <div className="cd-label-row">
          <label htmlFor={id} className="cd-label">
            {label(k)}
            {required.has(k) ? (
              <span className="cd-req" aria-hidden="true">
                {' '}
                *
              </span>
            ) : null}
          </label>
        </div>
        {control}
        {k === 'wilaya' && foreign ? (
          <small id={FOREIGN_NOTE_ID} className="cd-hint">
            {t('dossiers.create.territory.foreign')}
          </small>
        ) : null}
        {issue ? (
          <small id={msgId} className={issue.level === 'error' ? 'cd-msg cd-msg-error' : 'cd-msg cd-msg-warn'}>
            {t(issue.message).replace('{n}', String(issue.params?.n ?? ''))}
          </small>
        ) : null}
      </div>
    );
  }

  const busy = submitMutation.isPending || !!pendingJob;
  const row = report?.rows[0];
  const shown = formValues(values);
  /** Résultat : accident déjà déclaré par la partie adverse (le serveur n'a pas créé de dossier). */
  const alreadyDeclared = report?.alreadyDeclared ?? [];

  const footer = report ? (
    <div className="cd-actions">
      {row?.claimId && onOpenClaim ? (
        <button
          type="button"
          className="btn-outline"
          onClick={() => {
            const id = row.claimId!;
            close();
            onOpenClaim(id);
          }}
        >
          {t('dossiers.create.openClaim')}
        </button>
      ) : null}
      {/* Profils prédéfinis, client 30/11 : un dossier d'une autre agence de sa compagnie ne s'ouvre pas (non publié). */}
      {alreadyDeclared.length === 1 && !alreadyDeclared[0].withheld ? (
        <button type="button" className="btn-outline" onClick={() => openExisting(alreadyDeclared[0].claimId)}>
          {t('adverseCheck.open')}
        </button>
      ) : null}
      {row?.rejected && alreadyDeclared.length === 0 ? (
        <button type="button" className="btn-outline" onClick={() => setReport(null)}>
          {t('dossiers.create.fix')}
        </button>
      ) : null}
      <button type="button" className="btn-primary" onClick={close}>
        {t('dossiers.create.close')}
      </button>
    </div>
  ) : (
    <div className="cd-actions">
      <button type="button" className="btn-outline" onClick={goBack} disabled={busy}>
        {step === 0 ? t('dossiers.create.cancel') : t('dossiers.create.back')}
      </button>
      {current.key === 'review' ? (
        <button type="button" className="btn-primary" onClick={() => void submit()} disabled={busy || adverseChecking || !columnsQuery.data} aria-busy={adverseChecking || undefined}>
          {busy ? t('dossiers.create.sending') : adverseChecking ? t('adverseCheck.checking') : t('dossiers.create.submit')}
        </button>
      ) : (
        <button type="button" className="btn-primary" onClick={() => void goNext()} disabled={adverseChecking} aria-busy={adverseChecking || undefined}>
          {adverseChecking ? t('adverseCheck.checking') : editingFromReview ? t('dossiers.create.backToReview') : t('dossiers.create.next')}
        </button>
      )}
    </div>
  );

  return (
    <Modal open={open} title={t('dossiers.create.title')} onClose={busy ? () => undefined : close} footer={footer} dismissOnBackdrop={false}>
      <ol className="cd-steps" aria-label={t('dossiers.create.steps')}>
        {STEPS.map((s, i) => (
          <li key={s.key} className={i === step ? 'on' : i < step ? 'done' : undefined} aria-current={i === step ? 'step' : undefined}>
            <span className="cd-step-n">{i + 1}</span>
            <span className="cd-step-t">{t(s.title)}</span>
          </li>
        ))}
      </ol>
      {/* Brouillon repris : affiché au-dessus de toute étape, vérification comprise. */}
      {draftRestored && !report ? (
        <div className={`note cd-draft${draftRestored === 'sent' ? ' warn' : ''}`} role="status">
          <span>{t(draftRestored === 'sent' ? 'dossiers.create.draft.sent' : 'dossiers.create.draft.restored')}</span>
          <button type="button" className="btn-soft" onClick={discardDraft}>
            {t('dossiers.create.draft.discard')}
          </button>
        </div>
      ) : null}

      {columnsQuery.isLoading ? (
        <p className="muted">{t('common.loading')}</p>
      ) : columnsQuery.error ? (
        <p className="note ko" role="alert">
          {t('common.error')}
        </p>
      ) : report && alreadyDeclared.length > 0 ? (
        <div className="cd-result" role="status">
          <AlreadyDeclaredReport items={alreadyDeclared} onOpen={openExisting} showRows={false} />
        </div>
      ) : report && row ? (
        <div className="cd-result" role="status">
          {row.rejected ? (
            <p className="note ko">{t('dossiers.create.result.rejected')}</p>
          ) : (
            <p className="note ok">
              {/* Retour client 01/12 : plus de badge « Hors recours, même compagnie » (dossier IDA ordinaire). */}
              {t('dossiers.create.result.created')} <Tag tone={row.verdict === 'ELIGIBLE_IDA' ? 'ok' : 'ko'}>{t(`dossiers.eligibility.${row.verdict}` as TranslationKey)}</Tag>
            </p>
          )}
          {row.reasons.length > 0 ? (
            <ul className="cd-reasons">
              {row.reasons.map((r) => (
                <li key={r}>{parseEligibilityReason(r).text}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : current.key === 'review' ? (
        <div className="cd-review">
          {adverseExisting ? <AdverseClaimNotice existing={adverseExisting} onOpen={() => openExisting(adverseExisting.claimId)} /> : null}
          {!adverseExisting && adverseCheckedKey === adverseKey ? <AdverseNearNotice near={adverseNear} /> : null}
          <p className="muted">{t('dossiers.create.review.hint')}</p>
          {STEPS.slice(0, -1).map((s, i) => {
            const filled = s.fields.filter((k) => shown[k]?.trim());
            return (
              <section key={s.key} className="cd-sec" aria-labelledby={`cd-sec-${s.key}`}>
                <header className="cd-sec-head">
                  <h3 id={`cd-sec-${s.key}`}>{t(s.title)}</h3>
                  <button type="button" className="btn-soft cd-sec-edit" onClick={() => editStep(i)} aria-label={`${t('dossiers.create.review.edit')} : ${t(s.title)}`}>
                    {t('dossiers.create.review.edit')}
                  </button>
                </header>
                {s.key === 'accident' && placeUser ? (
                  <dl>
                    <div>
                      <dt>{t('import.company.label')}</dt>
                      <dd className="mono">{company}</dd>
                    </div>
                  </dl>
                ) : null}
                {filled.length === 0 ? (
                  <p className="muted cd-sec-empty">{t('dossiers.create.review.empty')}</p>
                ) : (
                  <dl>
                    {filled.map((k) => (
                      <div key={k}>
                        <dt>{label(k)}</dt>
                        <dd>{displayValue(k)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </section>
            );
          })}
          {error ? (
            <p className="note ko" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="cd-grid">
          {current.key === 'partyB' && adverseExisting ? (
            <div className="cd-wide">
              <AdverseClaimNotice existing={adverseExisting} onOpen={() => openExisting(adverseExisting.claimId)} />
            </div>
          ) : null}
          {/* Avis expert 30/11 : un dossier proche est signalé sans bloquer (étapes suivant le contrôle, données inchangées). */}
          {current.key !== 'partyB' && current.key !== 'accident' && !adverseExisting && adverseCheckedKey === adverseKey && adverseNear.length > 0 ? (
            <div className="cd-wide">
              <AdverseNearNotice near={adverseNear} />
            </div>
          ) : null}
          {current.key === 'accident' && placeUser ? (
            <div className={`cd-field cd-wide${attempted.has('accident') && companyMissing ? ' is-invalid' : ''}`}>
              <label htmlFor="create-company" className="cd-label">
                {t('import.company.label')}{' '}
                <span className="cd-req" aria-hidden="true">
                  *
                </span>
              </label>
              <select id="create-company" value={company} onChange={(e) => setCompany(e.target.value)} required aria-invalid={(attempted.has('accident') && companyMissing) || undefined}>
                <option value="">{companiesQuery.isLoading ? t('common.loading') : t('import.company.placeholder')}</option>
                {activeCompanies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {companyDisplayLabel(c.code, c.name)}
                  </option>
                ))}
              </select>
              {attempted.has('accident') && companyMissing ? <small className="cd-msg cd-msg-error">{t('dossiers.create.err.required')}</small> : null}
            </div>
          ) : null}
          {current.fields.map((k) => renderField(k))}
        </div>
      )}
    </Modal>
  );
}
