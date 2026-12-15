'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { apiErrorMessage } from '@/components/referential/fields';
import { roleLabel } from '@/components/shell/Topbar';
import { useTheme } from '@/components/theme-provider';
import { useToast } from '@/components/ui/Toast';
import type { Locale } from '@/i18n/translations';
import { useI18n } from '@/i18n/provider';
import { apiPatch, apiPost } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

const NAME_MIN = 2;
const NAME_MAX = 255;
/** Bornes alignées sur `ChangeOwnPasswordDto` (backend). */
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;

/** Langues de l'interface, chacune dans sa propre langue (maquette 15/12). */
const LANGUAGES: { value: Locale; label: string; lang: string }[] = [
  { value: 'fr', label: 'Français', lang: 'fr' },
  { value: 'ar', label: 'العربية', lang: 'ar' },
  { value: 'en', label: 'English', lang: 'en' },
];

/**
 * Refonte UX 15/12 — « Paramètres » du menu du compte, pour tout utilisateur. Maquette : une section par bloc (titre et
 * aide à gauche, carte à droite) — profil (e-mail, rôle, rattachement en lecture ; nom modifiable), préférences (langue,
 * mode sombre) et sécurité (mot de passe, changé dans l'application quand Keycloak est administrable).
 */
export default function AccountPage() {
  const { t, locale, setLocale } = useI18n();
  const { theme, toggle } = useTheme();
  const { me } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  useEffect(() => {
    if (me) setName(me.user.name);
  }, [me]);

  const trimmed = name.trim();
  const nameError = trimmed.length < NAME_MIN ? t('account.name.tooShort') : undefined;
  const dirty = !!me && trimmed !== me.user.name;

  const save = useMutation({
    mutationFn: () => apiPatch<{ name: string }>('/me/account', { name: trimmed }),
    onSuccess: () => {
      toast(t('account.name.saved'), 'ok');
      void queryClient.invalidateQueries({ queryKey: ['me'] });
    },
    onError: (err) => toast(apiErrorMessage(err, t('account.name.error'), t), 'ko'),
  });

  if (!me) return <p>{t('common.loading')}</p>;

  return (
    <div className="acct-screen">
      <h1 className="acct-title">{t('account.title')}</h1>

      <AccountSection id="acct-profile" title={t('account.profile')} description={t('account.profile.desc')}>
        <dl className="acct-readonly">
          {me.user.email ? (
            <div>
              <dt>{t('account.email')}</dt>
              <dd>{me.user.email}</dd>
            </div>
          ) : null}
          <div>
            <dt>{t('account.role')}</dt>
            <dd>{roleLabel(t, me.role)}</dd>
          </div>
          {me.company ? (
            <div>
              <dt>{t('account.scope')}</dt>
              <dd>{me.agency ? `${me.company} · ${me.agency}` : me.company}</dd>
            </div>
          ) : null}
        </dl>
        <p className="acct-hint">
          <Lock size={12} strokeWidth={2} aria-hidden="true" />
          {t('account.adminManaged')}
        </p>

        <form
          className="acct-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!nameError && dirty) save.mutate();
          }}
        >
          <AccountField label={t('account.name')} value={name} onChange={setName} maxLength={NAME_MAX} autoComplete="name" error={dirty ? nameError : undefined} />
          <div className="acct-actions">
            <button type="submit" className="btn-primary acct-submit" disabled={!dirty || !!nameError || save.isPending}>
              {save.isPending ? t('common.loading') : t('account.save')}
            </button>
            {dirty ? (
              <button type="button" className="acct-cancel" onClick={() => setName(me.user.name)}>
                {t('account.cancel')}
              </button>
            ) : null}
          </div>
        </form>
      </AccountSection>

      <AccountSection id="acct-prefs" title={t('account.preferences')} description={t('account.preferences.desc')}>
        <div className="acct-row">
          <span className="acct-row-label">
            <strong>{t('shell.language')}</strong>
            <small>{t('account.language.hint')}</small>
          </span>
          <div className="acct-lang" role="group" aria-label={t('shell.language')}>
            {LANGUAGES.map((l) => (
              <button key={l.value} type="button" lang={l.lang} aria-pressed={locale === l.value} className={locale === l.value ? 'on' : undefined} onClick={() => setLocale(l.value)}>
                {l.label}
              </button>
            ))}
          </div>
        </div>
        <button type="button" role="switch" aria-checked={theme === 'dark'} className="acct-row acct-toggle" onClick={toggle}>
          <span className="acct-row-label">
            <strong>{t('theme.darkMode')}</strong>
            <small>{t('account.theme.hint')}</small>
          </span>
          <span className={`tb-switch${theme === 'dark' ? ' on' : ''}`} aria-hidden="true" />
        </button>
      </AccountSection>

      <AccountSection id="acct-security" title={t('account.security')} description={t('account.security.desc')}>
        {me.passwordManaged ? <PasswordForm /> : <p className="acct-hint acct-hint-solo">{t('account.password.unavailable')}</p>}
      </AccountSection>
    </div>
  );
}

/** Une section de la page : titre et aide à gauche, carte à droite (empilés sur petit écran). */
function AccountSection({ id, title, description, children }: { id: string; title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="acct-section" aria-labelledby={id}>
      <header className="acct-section-head">
        <h2 id={id}>{title}</h2>
        <p>{description}</p>
      </header>
      <div className="acct-card">{children}</div>
    </section>
  );
}

/** Champ de la page (libellé au-dessus, contrôle pleine largeur) ; `password` ajoute le bouton afficher / masquer. */
function AccountField({
  label,
  value,
  onChange,
  maxLength,
  autoComplete,
  error,
  password,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  maxLength: number;
  autoComplete: string;
  error?: string;
  password?: boolean;
}) {
  const { t } = useI18n();
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="acct-field">
      <label htmlFor={id}>{label}</label>
      <div className="acct-control">
        <input
          id={id}
          type={password && !visible ? 'password' : 'text'}
          value={value}
          maxLength={maxLength}
          autoComplete={autoComplete}
          required
          spellCheck={password ? false : undefined}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-err` : undefined}
        />
        {password ? (
          <button type="button" className="acct-eye" onClick={() => setVisible((v) => !v)} aria-label={visible ? t('account.password.hide') : t('account.password.show')} aria-pressed={visible}>
            {visible ? <EyeOff size={16} strokeWidth={1.8} aria-hidden="true" /> : <Eye size={16} strokeWidth={1.8} aria-hidden="true" />}
          </button>
        ) : null}
      </div>
      {error ? (
        <span id={`${id}-err`} className="acct-error">
          {error}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Changement du mot de passe dans l'application : le backend vérifie l'actuel auprès de Keycloak puis applique le
 * nouveau (`POST /me/password`). Les champs sont vidés après succès, et le mot de passe actuel après un échec.
 */
function PasswordForm() {
  const { t } = useI18n();
  const { toast } = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');

  const nextError = next && next.length < PASSWORD_MIN ? t('account.password.tooShort') : next && next === current ? t('account.password.same') : undefined;
  const confirmError = confirm && confirm !== next ? t('account.password.mismatch') : undefined;
  const ready = !!current && next.length >= PASSWORD_MIN && next === confirm && next !== current;

  const change = useMutation({
    mutationFn: () => apiPost<{ otherSessionsClosed?: number | null }>('/me/password', { currentPassword: current, newPassword: next }),
    onSuccess: (res) => {
      // Retour sécurité 15/12 : les autres sessions sont fermées par le serveur ; un échec est signalé, pas masqué.
      const closed = res?.otherSessionsClosed;
      if (closed === null) toast(t('account.password.sessionsFailed'), 'warn');
      else if (closed && closed > 0) toast(t('account.password.sessionsClosed').replace('{count}', String(closed)), 'ok');
      else toast(t('account.password.saved'), 'ok');
      setCurrent('');
      setNext('');
      setConfirm('');
    },
    onError: (err) => {
      toast(apiErrorMessage(err, t('account.password.error'), t), 'ko');
      setCurrent('');
    },
  });

  return (
    <form
      className="acct-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !change.isPending) change.mutate();
      }}
    >
      <AccountField password label={t('account.password.current')} value={current} onChange={setCurrent} maxLength={PASSWORD_MAX} autoComplete="current-password" />
      <AccountField password label={t('account.password.new')} value={next} onChange={setNext} maxLength={PASSWORD_MAX} autoComplete="new-password" error={nextError} />
      <AccountField password label={t('account.password.confirm')} value={confirm} onChange={setConfirm} maxLength={PASSWORD_MAX} autoComplete="new-password" error={confirmError} />
      <div className="acct-actions">
        <button type="submit" className="btn-primary acct-submit" disabled={!ready || change.isPending}>
          {change.isPending ? t('common.loading') : t('account.password.change')}
        </button>
      </div>
    </form>
  );
}
