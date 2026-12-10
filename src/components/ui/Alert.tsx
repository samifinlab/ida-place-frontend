'use client';

import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useI18n } from '@/i18n/provider';

export type AlertTone = 'ko' | 'warn' | 'ok' | 'info';

const ICONS = { ko: XCircle, warn: AlertTriangle, ok: CheckCircle2, info: Info } as const;

/**
 * Message dans la page (erreur du serveur dans un formulaire, avertissement…) : fond teinté `.note`, pictogramme,
 * titre facultatif. Annoncé aux lecteurs d'écran (`role="alert"` pour une erreur, `status` sinon).
 */
export function Alert({ tone = 'ko', title, children, onDismiss }: { tone?: AlertTone; title?: string; children: React.ReactNode; onDismiss?: () => void }) {
  const { t } = useI18n();
  const Icon = ICONS[tone];
  return (
    <div className={`note ${tone} alert-box`} role={tone === 'ko' || tone === 'warn' ? 'alert' : 'status'}>
      <Icon size={18} aria-hidden="true" className="alert-box-icon" />
      <div className="alert-box-text">
        {title ? <strong>{title}</strong> : null}
        <span>{children}</span>
      </div>
      {onDismiss ? (
        <button type="button" className="alert-box-close" aria-label={t('common.close')} onClick={onDismiss}>
          <X size={16} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
