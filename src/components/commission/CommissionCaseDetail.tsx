'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, FolderOpen } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';
import { FolioHeader } from '@/components/FolioHeader';
import { ClassementBox, DecisionBox, RapportBox } from '@/components/commission/CaseDecisionBoxes';
import { ART24_CONCILIATION_DAYS, DAY_MS, PhaseTag, formatDay, formatDzd, shortRef } from '@/components/commission/commission-shared';
import { AttachmentsPanel } from '@/components/documents/AttachmentsPanel';
import { ExchangeEvent, ExchangeThread } from '@/components/shared/ExchangeThread';
import { CoChip } from '@/components/ui/CoChip';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { TranslationKey } from '@/i18n/translations';
import { apiGet, apiGetBlob, apiPath, apiPost } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { useApiErrorMessage } from '@/lib/error-message';
import { isCompanyActor } from '@/lib/recours-actions';
import { buildRecoursExchangeEvents, oppositionBody } from '@/lib/recours-timeline';
import { saveBlob } from '@/lib/save-blob';
import { CommissionCase, CommissionPvSignResult, CompanyView, DocumentView, OppositionMotif, Paginated, RecoursItem } from '@/lib/types';
import { formatDateTime } from '@/lib/date-format';


/**
 * Fiche d'une affaire de la Commission (`/commission/[id]`) — retour client 2026-11-08 : le
 * détail d'une affaire s'ouvre sur sa propre page au lieu d'un panneau sous le rôle (même
 * scission que `/exchanges/[id]`). Même logique métier qu'avant (aucun calcul ni requête
 * changé), à une différence près, aussi demandée : un bloc d'action dont l'utilisateur n'a pas
 * le privilège n'est plus affiché puis bloqué, il est masqué.
 */
export function CommissionCaseDetail({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const { me, hasPrivilege } = useAuth();
  const { toast } = useToast();
  const errorMessage = useApiErrorMessage();
  const queryClient = useQueryClient();
  const meCompany = isCompanyActor(me) ? me?.company : undefined;

  const caseQuery = useQuery({
    queryKey: ['commission', 'cases', 'detail', id],
    queryFn: () => apiGet<CommissionCase>(apiPath`/commission/cases/${id}`),
  });
  const current = caseQuery.data;
  // Une affaire classée sans suite n'a pas de prononcé : pas de PV initial à signer.
  // Q3b, avis expert 30/11 : un membre déporté (sa compagnie est partie) ne signe pas (403 DEPORT_COMMISSION).
  // Client 06/12 : le prononcé signe le PV ; « Signer le PV » ne reste que pour une affaire prononcée AVANT ce
  // changement dont le PV attend encore sa signature (par tout membre non déporté, auteur du prononcé compris).
  const canSignPv = hasPrivilege('pvSign') && current?.status !== 'CLASSE_SANS_SUITE' && !current?.deporte;
  const legacyUnsignedPv = current?.status === 'PRONONCE' && !current.pv;
  // Client 06/12 : les pièces d'une affaire (PV de commission) sont déposées par la Commission ; une compagnie ou une
  // agence partie ne voit plus ce bloc (le serveur refuse son dépôt, 403 PIECE_COMMISSION_RESERVEE).
  const placeViewer = !!me && !isCompanyActor(me);

  /** Noms/couleurs réels des compagnies (SEC-26/SEC-50) — cartes des parties. */
  const companiesQuery = useQuery({
    queryKey: ['referential', 'companies', 'all'],
    queryFn: () => apiGet<Paginated<CompanyView>>('/referential/companies', { page: 1, pageSize: 100 }),
  });
  const companyByCode = useMemo(() => new Map((companiesQuery.data?.items ?? []).map((c) => [c.code, c])), [companiesQuery.data]);

  /** Recours lié — fil d'échanges partagé et phrases réelles des cartes des parties. */
  const linkedRecoursQuery = useQuery({
    queryKey: ['recours', 'detail', current?.recoursId],
    queryFn: () => apiGet<RecoursItem>(apiPath`/recours/${current!.recoursId}`),
    enabled: !!current,
  });
  const linkedRecours = linkedRecoursQuery.data;

  /** Retour client 2026-11-12 : « Consulter le dossier IDA » ouvre la fiche du dossier IDA (`/matching/[id]`),
   *  pas la liste ; repli sur la fiche du dossier (`/dossiers/[id]`) s'il n'a pas de dossier IDA. */
  const matchQuery = useQuery({
    queryKey: ['matching', 'by-claim', current?.claimId],
    queryFn: () => apiGet<{ id: string }>(apiPath`/matching/by-claim/${current!.claimId}`),
    enabled: !!current?.claimId,
    retry: false,
  });
  const claimHref = matchQuery.data?.id
    ? `/matching/${encodeURIComponent(matchQuery.data.id)}`
    : current?.claimId
      ? `/dossiers/${encodeURIComponent(current.claimId)}`
      : null;

  const motifsQuery = useQuery({
    queryKey: ['referential', 'opposition-motifs'],
    queryFn: () => apiGet<OppositionMotif[]>('/referential/opposition-motifs'),
  });
  const motifLabels = useMemo(() => new Map((motifsQuery.data ?? []).map((m) => [m.code, m.label])), [motifsQuery.data]);

  /** Pièces du dossier — même clé de requête que `AttachmentsPanel` (cache partagé). */
  const documentsQuery = useQuery({
    queryKey: ['documents', 'commissionCase', id],
    queryFn: () => apiGet<DocumentView[]>('/documents', { commissionCaseId: id }),
  });
  const documents = documentsQuery.data ?? [];

  function refreshCase(updated?: CommissionCase) {
    if (updated) queryClient.setQueryData(['commission', 'cases', 'detail', id], updated);
    void queryClient.invalidateQueries({ queryKey: ['commission'] });
  }

  const pvSignMutation = useMutation({
    mutationFn: () => apiPost<CommissionPvSignResult>(apiPath`/commission/cases/${id}/pv-sign`, {}),
    onSuccess: (result) => {
      refreshCase(result);
      toast(t('commission.toast.pvSignOk'), 'ok');
    },
    onError: (err: unknown) => toast(errorMessage(err, t('commission.toast.pvSignError')), 'ko'),
  });

  // Retour client 2026-11-09 : le PV de commission (PDF) est généré dès la décision prononcée et
  // le PV signé — GET authentifié (le jeton accompagne la requête), enregistré sous sa référence.
  const pvDownload = useMutation({
    mutationFn: () => apiGetBlob(apiPath`/commission/cases/${id}/pv.pdf`),
    onSuccess: (blob) => saveBlob(blob, `${current?.pv?.ref ?? 'PV-commission'}.pdf`),
    onError: (err: unknown) => toast(errorMessage(err, t('commission.pv.downloadError')), 'ko'),
  });

  /** Phrase réelle de la carte « Assureur direct » (`companyA`) — annexes réellement émises. */
  function directPartySummary(): string | undefined {
    if (!linkedRecours) return undefined;
    const parts = [t('commission.party.demandIndemnisation')];
    if (linkedRecours.contestation) parts.push(t('commission.party.contesteOpposition'));
    return parts.join(' ');
  }

  /** Phrase réelle de la carte « Assureur tiers » (`companyB`) — motif d'opposition réel. */
  function tiersPartySummary(): string | undefined {
    if (!linkedRecours?.opposition) return undefined;
    const body = oppositionBody(linkedRecours.opposition, motifLabels);
    return body ? `${t('commission.party.oppose')} ${body}` : undefined;
  }

  const threadEvents = useMemo<ExchangeEvent[]>(() => {
    const events: ExchangeEvent[] = linkedRecours ? buildRecoursExchangeEvents(linkedRecours, { t, motifLabels, meCompany, locale }) : [];
    const documentEvents: ExchangeEvent[] = documents.map((d) => ({
      key: d.id,
      at: d.uploadedAt,
      side: 'center',
      tone: 'neutral',
      authorLabel: d.uploadedBy,
      label: t('documents.attachments.title'),
      attachments: [{ id: d.id, filename: d.filename, sizeBytes: d.sizeBytes }],
    }));
    return [...events, ...documentEvents];
  }, [linkedRecours, documents, t, motifLabels, meCompany, locale]);

  // Bloc « Procès-verbal » : affiché seulement si l'utilisateur peut signer, ou s'il y a un PV signé à montrer.
  const showPvBox = !!current && (canSignPv || !!current.pv);

  return (
    <div className="cm-screen">
      <FolioHeader
        title={t('commission.title')}
        actions={
          <>
            {/* Retour client 2026-11-11 : les membres de la commission consultent le dossier IDA lui-même
                (déclaration, éligibilité, barème, pièces de preuve) avant de décider. */}
            {claimHref && !matchQuery.isPending ? (
              <Link href={claimHref} className="btn-outline">
                <FolderOpen size={16} strokeWidth={2} aria-hidden="true" />
                {t('commission.detail.openClaim')}
              </Link>
            ) : null}
            <Link href="/commission" className="ex-back-link">
              <ArrowLeft size={16} strokeWidth={2.2} aria-hidden="true" />
              {t('matching.detail.back')}
            </Link>
          </>
        }
      />

      <div className="sheet cm-detail">
        <div className="sheet-head">
          <span>
            {t('commission.detail.titlePrefix')}
            {current ? (
              <span className="mono" title={current.id}>
                {current.reference}
              </span>
            ) : null}
          </span>
          {current ? <PhaseTag status={current.status} label={t(`commission.status.${current.status}` as TranslationKey)} /> : null}
        </div>
        <div className="sheet-body">
          {caseQuery.isLoading ? (
            <p className="muted">{t('common.loading')}</p>
          ) : !current ? (
            <div className="note ko" role="alert">
              <span>{t('common.error')}</span>
              <button type="button" onClick={() => caseQuery.refetch()}>
                {t('common.retry')}
              </button>
            </div>
          ) : (
            <>
              <div className="cm-meta">
                <span>
                  {t('commission.col.scheduledAt')} : {formatDateTime(current.scheduledAt)}
                </span>
                <span className="cm-meta-right">
                  {t('commission.detail.saisine')} {formatDay(current.createdAt, locale)} · {t('commission.detail.deadline')}{' '}
                  {formatDay(new Date(new Date(current.createdAt).getTime() + ART24_CONCILIATION_DAYS * DAY_MS).toISOString(), locale)}
                </span>
              </div>

              <div className="cm-parties-grid">
                <PartyCard
                  title={t('commission.party.direct')}
                  code={current.companyA}
                  name={companyByCode.get(current.companyA)?.name}
                  color={companyByCode.get(current.companyA)?.color}
                  summary={directPartySummary()}
                />
                <PartyCard
                  title={t('commission.party.tiers')}
                  code={current.companyB}
                  name={companyByCode.get(current.companyB)?.name}
                  color={companyByCode.get(current.companyB)?.color}
                  summary={tiersPartySummary()}
                />
              </div>

              <div className="cm-thread-head">
                <h3>{t('commission.thread.title')}</h3>
                <span className="cm-count">
                  {documents.length} {t('commission.pieces.count')}
                </span>
              </div>
              <div className="cm-thread">
                <ExchangeThread events={threadEvents} locale={locale} emptyLabel={t('commission.thread.empty')} />
              </div>

              <div className="cm-decide">
                {/* Q3b, avis expert 30/11 : déport — le membre consulte l'affaire, sans aucune action (masquées). */}
                {current.deporte ? (
                  <div className="note warn" role="status">
                    <div>
                      <strong style={{ display: 'block', marginBottom: 4 }}>{t('commission.deport.title')}</strong>
                      <span>{t('commission.deport.hint')}</span>
                    </div>
                  </div>
                ) : null}
                <DecisionBox commissionCase={current} onUpdated={refreshCase} />

                {/* Incident 2026-11-09 : actes à quatre yeux — classement sans suite (avant le prononcé)
                    et PV rectificatif (prononcé au PV signé). */}
                <ClassementBox commissionCase={current} onUpdated={refreshCase} />
                <RapportBox commissionCase={current} onUpdated={refreshCase} />

                {/* Retour client 2026-11-11 (convention IDA) : la commission examine le dossier et rend sa
                    décision — elle ne prononce ni pénalité ni sanction. Formulaires retirés ; il reste le
                    procès-verbal (signature à quatre yeux, téléchargement). */}
                {showPvBox ? (
                  <div className="cm-box">
                    <h3>{t('commission.pv.title')}</h3>
                    <dl className="cm-dl">
                      <Field label={t('commission.col.amount')}>
                        <span className="mono">{formatDzd(current.amount, locale)}</span>
                      </Field>
                      <Field label={t('commission.detail.recours')}>
                        <span className="mono" title={current.recoursId}>
                          {current.recoursReference ?? shortRef(current.recoursId)}
                        </span>
                      </Field>
                    </dl>

                    {current.pv ? (
                      <>
                        <p className="note ok">
                          <strong>{t('commission.decision.pvSigned')}</strong> : {formatDateTime(current.pv.signedAt)} ({current.pv.ref})
                          {current.pv.signedBy ? ` · ${t('commission.pv.signedBy')} ${current.pv.signedBy}` : ''}
                        </p>
                        <div className="cm-actions">
                          <button type="button" className="btn-outline" disabled={pvDownload.isPending} onClick={() => pvDownload.mutate()}>
                            {t('commission.pv.download')}
                          </button>
                        </div>
                      </>
                    ) : null}

                    {/* Client 06/12 : plus de règle des quatre yeux — le PV est signé au prononcé. Seule une affaire
                        prononcée avant ce changement, PV non signé, garde « Signer le PV » (rattrapage). */}
                    {canSignPv && legacyUnsignedPv ? (
                      <>
                        <div className="cm-actions">
                          <button type="button" className="btn-primary" disabled={pvSignMutation.isPending} onClick={() => pvSignMutation.mutate()}>
                            {t('commission.action.pvSign')}
                          </button>
                        </div>
                        <p className="cm-hint">{t('commission.pv.legacyHint')}</p>
                      </>
                    ) : null}
                    {canSignPv && !current.pv && !legacyUnsignedPv ? <p className="cm-hint">{t('commission.pv.autoHint')}</p> : null}
                  </div>
                ) : null}

                {/* QUESTIONS_UAR.md §9 : pièces manuelles (PV de commission) attachées à CE dossier. Client 06/12 :
                    réservé à la Commission et à la place, masqué aux comptes « Compagnie » et « Agence ». */}
                {placeViewer ? (
                  <div className="cm-box">
                    <h3>{t('commission.detail.attachments')}</h3>
                    <AttachmentsPanel commissionCaseId={current.id} />
                  </div>
                ) : null}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Carte d'une partie au dossier (assureur direct = `companyA`, assureur tiers = `companyB`) — nom/couleur réels (SEC-26/SEC-50). */
function PartyCard({ title, code, name, color, summary }: { title: string; code: string; name?: string; color?: string; summary?: string }) {
  return (
    <div className="cm-party">
      <div className="cm-party-head">
        <CoChip code={code} color={color} name={name} />
        <div>
          <strong>{name ?? code}</strong>
          <span>{title}</span>
        </div>
      </div>
      {summary ? <p>{summary}</p> : null}
    </div>
  );
}
