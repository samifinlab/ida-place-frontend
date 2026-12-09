'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { apiPatch, apiPath } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { isCompanyRole } from '@/lib/auth/roles';
import { agencyOptionLabel, useCompanyAgencies } from '@/lib/company-agencies';
import { describeApiError } from '@/lib/error-message';
import type { ClaimView } from '@/lib/types';

type AgencyKey = 'agency' | 'counterpartyAgency';

/**
 * Agences du dossier (retour client 2026-11-16) — « Code Agence Ass. Direct » / « Code Agence partie
 * Adv » des Annexes 7 et 8. Chaque compagnie renseigne SA propre agence (la déclarante : l'agence
 * gestionnaire ; la partie adverse : la sienne) ; un compte « Agence » n'y inscrit que la sienne ; les
 * rôles de la place (`matchDecide`) peuvent corriger les deux. Ailleurs, lecture seule.
 * Fiche dossier en page entière (retour client 2026-11-17) : une cellule par partie, placée dans la
 * colonne « Assuré déclarant » (`agency`) ou « Tiers » (`counterpartyAgency`) du tableau des parties.
 */
export function ClaimAgencyCell({ claim, field }: { claim: ClaimView; field: AgencyKey }) {
  const { t } = useI18n();
  const { me, hasPrivilege } = useAuth();
  const company = field === 'agency' ? claim.company : claim.counterpartyCompany || undefined;
  const label = field === 'agency' ? t('dossiers.detail.field.agency') : t('dossiers.detail.field.counterpartyAgency');
  const companyActor = isCompanyRole(me?.role);
  const editable =
    claim.state !== 'ANNULE' && !!company && (companyActor ? hasPrivilege('insert') && me?.company === company : hasPrivilege('matchDecide'));

  return (
    <AgencyRow
      claim={claim}
      field={field}
      company={company}
      label={label}
      // Revue 2026-11-16 : un compte « Agence » ne reprend pas un dossier déjà rattaché à une autre agence (403).
      editable={editable && (!companyActor || !me?.agency || !claim[field] || claim[field] === me.agency)}
      ownAgency={companyActor ? me?.agency : undefined}
    />
  );
}

function AgencyRow({
  claim,
  field,
  company,
  label,
  editable,
  ownAgency,
}: {
  claim: ClaimView;
  field: AgencyKey;
  company?: string;
  label: string;
  editable: boolean;
  ownAgency?: string;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const saved = claim[field] ?? '';
  const agencies = useCompanyAgencies(company, editable && !ownAgency);
  const mutation = useMutation({
    mutationFn: (next: string) => apiPatch<ClaimView>(apiPath`/claims/${claim.id}/agences`, { [field]: next || null }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['claims'] });
      toast(t('dossiers.detail.agency.saved'), 'ok');
    },
    onError: (err: unknown) => toast(describeApiError(err, t, t('dossiers.detail.agency.error')), 'ko'),
  });

  // Pendant l'enregistrement, la liste montre la valeur choisie (pas l'ancienne, jusqu'au rechargement).
  const value = mutation.isPending ? (mutation.variables ?? saved) : saved;
  const options = ownAgency ? [{ code: ownAgency, label: ownAgency }] : (agencies.data ?? []).map((a) => ({ code: a.code, label: agencyOptionLabel(a) }));
  if (value && !options.some((o) => o.code === value)) options.unshift({ code: value, label: value });

  return (
    <>
      {editable ? (
        <select
          className="dd-agency-select"
          aria-label={label}
          value={value}
          disabled={mutation.isPending || agencies.isLoading}
          onChange={(e) => mutation.mutate(e.target.value)}
        >
          {/* Un compte « Agence » ne rattache qu'à SON agence (403 sinon) : il n'efface pas un rattachement. */}
          {ownAgency && value ? null : <option value="">{t('dossiers.detail.agency.none')}</option>}
          {options.map((o) => (
            <option key={o.code} value={o.code}>
              {o.label}
            </option>
          ))}
        </select>
      ) : value ? (
        <span className="mono">{value}</span>
      ) : (
        <span className="dd-muted">{t('common.notSetF')}</span>
      )}
    </>
  );
}
