/**
 * Retour client 01/12, cas 50/50 (responsabilité partagée) : deux recours croisés sur le même accident, présentés
 * sur une même fiche (« Notre demande » / « Demande adverse »), et badge de répartition au registre.
 *
 * Bloc séparé de `translations.ts` (fusionné dans ses trois dictionnaires), mêmes règles que le dictionnaire
 * principal (garde-fou `translations.guard.test.ts`) : ni tiret cadratin, ni article ou annexe numérotés.
 * `{creditor}`, `{debtor}` : parts de responsabilité en %. Client 06/12 : les montants sont saisis, jamais divisés.
 */
export const CROISES_FR = {
  'exchanges.split.badge': 'Responsabilité partagée · {creditor} % / {debtor} %',
  'exchanges.split.short': '{creditor} / {debtor}',
  'exchanges.split.hint': 'Responsabilité partagée : chaque compagnie présente à l’autre sa propre demande d’indemnisation, du montant qu’elle saisit.',
  'exchanges.crossed.badge': 'Croisé',
  'exchanges.crossed.hint': 'Recours croisé : l’autre compagnie présente aussi une demande sur cet accident.',
  'exchanges.crossed.switch': 'Demandes croisées sur le même accident',
  'exchanges.crossed.ours': 'Notre demande',
  'exchanges.crossed.adverse': 'Demande adverse',
  'exchanges.crossed.direction': 'Demande {from} → {to}',
  'exchanges.detail.amountFact': 'Montant',
} as const;

type CroisesKey = keyof typeof CROISES_FR;

export const CROISES_AR: Record<CroisesKey, string> = {
  'exchanges.split.badge': 'مسؤولية مشتركة · {creditor} % / {debtor} %',
  'exchanges.split.short': '{creditor} / {debtor}',
  'exchanges.split.hint': 'مسؤولية مشتركة: تقدّم كل شركة للأخرى طلب تعويضها الخاص، بالمبلغ الذي تُدخله.',
  'exchanges.crossed.badge': 'متقاطع',
  'exchanges.crossed.hint': 'رجوع متقاطع: الشركة الأخرى تقدّم أيضًا طلبًا بشأن هذا الحادث.',
  'exchanges.crossed.switch': 'طلبات متقاطعة بشأن الحادث نفسه',
  'exchanges.crossed.ours': 'طلبنا',
  'exchanges.crossed.adverse': 'طلب الطرف الخصم',
  'exchanges.crossed.direction': 'طلب {from} → {to}',
  'exchanges.detail.amountFact': 'المبلغ',
};

export const CROISES_EN: Record<CroisesKey, string> = {
  'exchanges.split.badge': 'Shared liability · {creditor} % / {debtor} %',
  'exchanges.split.short': '{creditor} / {debtor}',
  'exchanges.split.hint': 'Shared liability: each company presents its own compensation claim to the other, for the amount it enters.',
  'exchanges.crossed.badge': 'Crossed',
  'exchanges.crossed.hint': 'Crossed recourse: the other company also files a claim on this accident.',
  'exchanges.crossed.switch': 'Crossed claims on the same accident',
  'exchanges.crossed.ours': 'Our claim',
  'exchanges.crossed.adverse': 'Opposing claim',
  'exchanges.crossed.direction': 'Claim {from} → {to}',
  'exchanges.detail.amountFact': 'Amount',
};
