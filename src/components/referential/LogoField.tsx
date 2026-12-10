'use client';

import { ImageIcon, Upload } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '@/i18n/provider';
import { useCompanyLogoUrl } from '@/lib/company-logo';

/** Mêmes règles que l'API (`company-logo.rules.ts`) : images matricielles, 1 Mo. */
export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const LOGO_MAX_BYTES = 1024 * 1024;

function fileSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
}

/**
 * Choix du logo d'une compagnie : aperçu (logo actuel ou image choisie), « Choisir une image » / « Changer »,
 * « Retirer » pour abandonner l'image choisie, nom et poids du fichier. Type et taille contrôlés avant l'envoi ; le
 * fichier est envoyé par l'écran parent après l'enregistrement de la compagnie.
 */
export function LogoField({
  label,
  companyId,
  logoUpdatedAt,
  file,
  onChange,
}: {
  label: string;
  companyId?: string;
  logoUpdatedAt?: string;
  file: File | null;
  onChange: (file: File | null) => void;
}) {
  const { t } = useI18n();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  const currentUrl = useCompanyLogoUrl(companyId, logoUpdatedAt);
  const [pickedUrl, setPickedUrl] = useState<string>();

  useEffect(() => {
    if (!file) return setPickedUrl(undefined);
    const next = URL.createObjectURL(file);
    setPickedUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  function pick(picked: File | undefined) {
    if (inputRef.current) inputRef.current.value = '';
    if (!picked) return;
    if (!LOGO_TYPES.includes(picked.type)) return setError(t('referential.company.logo.badType'));
    if (picked.size > LOGO_MAX_BYTES) return setError(t('referential.company.logo.tooLarge'));
    setError(undefined);
    onChange(picked);
  }

  const preview = pickedUrl ?? currentUrl;

  return (
    <div className="ff-field">
      <span className="ff-label">{label}</span>
      <div className="ff-logo">
        <div className={preview ? 'ff-logo-preview has-image' : 'ff-logo-preview'}>
          {/* eslint-disable-next-line @next/next/no-img-element -- URL locale (blob:), hors optimiseur next/image */}
          {preview ? <img src={preview} alt="" /> : <ImageIcon size={22} aria-hidden="true" />}
        </div>
        <div className="ff-logo-side">
          <div className="ff-logo-actions">
            <label htmlFor={inputId} className="btn-outline btn-sm ff-logo-pick">
              <Upload size={15} aria-hidden="true" />
              {preview ? t('referential.company.logo.replace') : t('referential.company.logo.choose')}
            </label>
            <input
              ref={inputRef}
              id={inputId}
              type="file"
              accept={LOGO_TYPES.join(',')}
              aria-label={label}
              className="ff-logo-input"
              onChange={(e) => pick(e.target.files?.[0])}
            />
            {file ? (
              <button type="button" className="ff-link-danger" onClick={() => onChange(null)}>
                {t('referential.company.logo.cancel')}
              </button>
            ) : null}
          </div>
          <span className={error ? 'ff-logo-meta ff-error' : 'ff-logo-meta'} role={error ? 'alert' : undefined}>
            {error ?? (file ? `${file.name} · ${fileSize(file.size)}` : t('referential.company.logo.hint'))}
          </span>
        </div>
      </div>
    </div>
  );
}
