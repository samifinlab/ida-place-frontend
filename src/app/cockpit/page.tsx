'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useI18n } from '@/i18n/provider';

/** Retour client 14/12 : le cockpit de place est fusionné dans « Pilotage » — anciens liens et favoris redirigés. */
export default function CockpitRedirect() {
  const { t } = useI18n();
  const router = useRouter();
  useEffect(() => {
    router.replace('/pilotage');
  }, [router]);
  return <p>{t('common.loading')}</p>;
}
