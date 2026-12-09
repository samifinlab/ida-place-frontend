'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { homePath } from '@/components/shell/nav-items';
import { useI18n } from '@/i18n/provider';
import { useAuth } from '@/lib/auth-context';
import { isCompanyActor } from '@/lib/recours-actions';

/**
 * Accueil (`/`) : même destination que le clic sur le logo (`homePath`,
 * Topbar.tsx) — une compagnie (correspondant/trésorier) atterrit sur sa file
 * de confrontation (`/matching`), un rôle place sur `/cockpit`. Avant cette
 * correction, `/` redirigeait tout le monde vers `/cockpit` en dur : deux
 * accueils différents pour la même personne selon qu'elle vient de se
 * connecter ou qu'elle clique le logo.
 *
 * Retour client 24/11 : un correspondant IDA (supervision, sans `matchDecide`) atterrit sur « Mes agences ».
 */
export default function RootPage() {
  const { t } = useI18n();
  const { me, isLoading, hasPrivilege } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isLoading && !me) return;
    router.replace(homePath(isCompanyActor(me), hasPrivilege, me?.role));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, me]);

  return <p>{t('common.loading')}</p>;
}
