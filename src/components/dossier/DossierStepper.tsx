import { Check } from 'lucide-react';
import { TranslationKey } from '@/i18n/translations';
import { DossierStage } from '@/lib/dossier-stage';

const STEPS: TranslationKey[] = [
  'matching.dossier.step.declaration',
  'matching.dossier.step.appariement',
  'matching.dossier.step.annexe2',
  'matching.dossier.step.reponse',
  'matching.dossier.step.litige',
  'matching.dossier.step.cloture',
];

/** Barre d'étapes du parcours unique d'un dossier (déclaration → clôture). */
export function DossierStepper({ stage, noAdverse, t }: { stage: DossierStage; noAdverse: boolean; t: (key: TranslationKey) => string }) {
  return (
    <ol className="mt-steps" aria-label={t('matching.dossier.steps')}>
      {STEPS.map((key, i) => {
        const state = stage.done || i < stage.step ? 'done' : i === stage.step ? 'current' : 'todo';
        return (
          <li key={key} className={`mt-step is-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="mt-step-dot" aria-hidden="true">
              {state === 'done' ? <Check size={12} strokeWidth={2.6} /> : i + 1}
            </span>
            <span className="mt-step-label">
              {t(key)}
              {i === 1 && noAdverse ? <small>{t('matching.dossier.step.noAdverse')}</small> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
