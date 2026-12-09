/**
 * Client 06/12 (décision « supprimer la règle des quatre yeux » et document « feedback-commission ») :
 *  1. le prononcé signe automatiquement le PV de décision (plus de bouton « Signer le PV » ni de note des quatre yeux) ;
 *  2. issues du délibéré au sens du client (le « recours » est celui que la partie B porte devant la Commission) :
 *     « Recours rejeté » (montant réclamé dû), « Recours accepté » (montant à payer fixé par la Commission),
 *     « Classement sans suite » (recours annulé) ;
 *  3. transmission à la Commission : motif facultatif, acte de la partie qui transmet dans le fil ;
 *  4. décision de la Commission : entrée distincte du fil (décision, montant, PV).
 *
 * Bloc séparé de `translations.ts` (fusionné dans ses trois dictionnaires), mêmes règles que le dictionnaire
 * principal (garde-fou `translations.guard.test.ts`) : ni tiret cadratin, ni article ou annexe numérotés.
 */
export const COMMISSION_0612_FR = {
  'exchanges.transmission.motif.label': 'Motif de la transmission (facultatif)',
  'exchanges.transmission.confirm': 'Transmettre à la Commission',
  'exchanges.detail.timeline.commission.auto': 'Transmission automatique à la Commission',
  'exchanges.detail.timeline.commissionDecision.author': 'Commission UAR',
  'exchanges.detail.timeline.commissionDecision.RECOURS_FONDE': 'Décision de la Commission : recours rejeté',
  'exchanges.detail.timeline.commissionDecision.MONTANT_REVISE': 'Décision de la Commission : recours accepté',
  'exchanges.detail.timeline.commissionDecision.CLASSE_SANS_SUITE': 'Décision de la Commission : classement sans suite',
  'exchanges.detail.timeline.commissionDecision.RECOURS_REJETE': 'Décision de la Commission : demande rejetée',
  'exchanges.detail.timeline.commissionDecision.amount': 'Montant à payer : {amount}',
  'exchanges.detail.timeline.commissionDecision.previousAmount': '{amount} réclamés',
  'exchanges.detail.timeline.commissionDecision.pv': 'PV {ref}',
  'exchanges.detail.timeline.resolution.CLASSEMENT_COMMISSION': 'Classement sans suite par la Commission',
  'commission.decide.outcome.MONTANT_REVISE': 'Recours accepté',
  'commission.decide.amount': 'Montant à payer (DA)',
  'commission.decide.amount.hint': 'Fixé par la Commission, au plus le montant réclamé ({amount}) ; il remplace le montant du recours.',
  'commission.decide.amount.invalid': 'Saisissez un montant positif, au plus le montant réclamé.',
  'commission.decide.amountDecided': 'Montant à payer fixé par la Commission',
  'commission.pv.autoHint': 'Le PV est signé automatiquement au prononcé de la décision ; sa référence est générée par le serveur.',
  'commission.pv.signedBy': 'Signé par',
  'commission.pv.legacyHint': 'Décision prononcée avant la signature automatique : signez son PV pour clore le recours.',
  'error.code.MONTANT_DECIDE_INVALIDE': 'Recours accepté : le montant à payer est obligatoire et positif (deux décimales au plus) ; il ne se fixe que pour cette issue.',
  'error.code.MONTANT_DECIDE_PLAFOND': 'Le montant à payer ne peut pas dépasser le montant réclamé.',
  'error.code.PIECE_COMMISSION_RESERVEE': 'Les pièces d’une affaire de la Commission sont déposées par la Commission, pas par une compagnie.',
  'rectification.field.montantRecours': 'Montant du recours (DA)',
};

export const COMMISSION_0612_AR: Record<keyof typeof COMMISSION_0612_FR, string> = {
  'exchanges.transmission.motif.label': 'سبب الإحالة (اختياري)',
  'exchanges.transmission.confirm': 'إحالة إلى اللجنة',
  'exchanges.detail.timeline.commission.auto': 'إحالة تلقائية إلى اللجنة',
  'exchanges.detail.timeline.commissionDecision.author': 'لجنة الاتحاد',
  'exchanges.detail.timeline.commissionDecision.RECOURS_FONDE': 'قرار اللجنة: رفض الطعن',
  'exchanges.detail.timeline.commissionDecision.MONTANT_REVISE': 'قرار اللجنة: قبول الطعن',
  'exchanges.detail.timeline.commissionDecision.CLASSE_SANS_SUITE': 'قرار اللجنة: الحفظ دون متابعة',
  'exchanges.detail.timeline.commissionDecision.RECOURS_REJETE': 'قرار اللجنة: رفض الطلب',
  'exchanges.detail.timeline.commissionDecision.amount': 'المبلغ الواجب دفعه: {amount}',
  'exchanges.detail.timeline.commissionDecision.previousAmount': '{amount} مطالَب بها',
  'exchanges.detail.timeline.commissionDecision.pv': 'المحضر {ref}',
  'exchanges.detail.timeline.resolution.CLASSEMENT_COMMISSION': 'حفظ دون متابعة من طرف اللجنة',
  'commission.decide.outcome.MONTANT_REVISE': 'قبول الطعن',
  'commission.decide.amount': 'المبلغ الواجب دفعه (دج)',
  'commission.decide.amount.hint': 'تحدده اللجنة، في حدود المبلغ المطالَب به ({amount})؛ ويحل محل مبلغ الرجوع.',
  'commission.decide.amount.invalid': 'أدخل مبلغًا موجبًا لا يتجاوز المبلغ المطالَب به.',
  'commission.decide.amountDecided': 'المبلغ الواجب دفعه الذي حددته اللجنة',
  'commission.pv.autoHint': 'يُوقَّع المحضر تلقائيًا عند صدور القرار؛ ويُولَّد مرجعه من الخادم.',
  'commission.pv.signedBy': 'وقّعه',
  'commission.pv.legacyHint': 'قرار صدر قبل التوقيع التلقائي: وقّع محضره لإغلاق الرجوع.',
  'error.code.MONTANT_DECIDE_INVALIDE': 'قبول الطعن: المبلغ الواجب دفعه إلزامي وموجب (رقمان عشريان على الأكثر)؛ ولا يُحدَّد إلا لهذا القرار.',
  'error.code.MONTANT_DECIDE_PLAFOND': 'لا يمكن أن يتجاوز المبلغ الواجب دفعه المبلغ المطالَب به.',
  'error.code.PIECE_COMMISSION_RESERVEE': 'تودع اللجنة مستندات قضاياها، وليس الشركة.',
  'rectification.field.montantRecours': 'مبلغ الرجوع (دج)',
};

export const COMMISSION_0612_EN: Record<keyof typeof COMMISSION_0612_FR, string> = {
  'exchanges.transmission.motif.label': 'Reason for the referral (optional)',
  'exchanges.transmission.confirm': 'Refer to the Commission',
  'exchanges.detail.timeline.commission.auto': 'Automatic referral to the Commission',
  'exchanges.detail.timeline.commissionDecision.author': 'UAR Commission',
  'exchanges.detail.timeline.commissionDecision.RECOURS_FONDE': 'Commission decision: appeal rejected',
  'exchanges.detail.timeline.commissionDecision.MONTANT_REVISE': 'Commission decision: appeal accepted',
  'exchanges.detail.timeline.commissionDecision.CLASSE_SANS_SUITE': 'Commission decision: dismissal',
  'exchanges.detail.timeline.commissionDecision.RECOURS_REJETE': 'Commission decision: claim rejected',
  'exchanges.detail.timeline.commissionDecision.amount': 'Amount to pay: {amount}',
  'exchanges.detail.timeline.commissionDecision.previousAmount': '{amount} claimed',
  'exchanges.detail.timeline.commissionDecision.pv': 'Minutes {ref}',
  'exchanges.detail.timeline.resolution.CLASSEMENT_COMMISSION': 'Dismissed by the Commission',
  'commission.decide.outcome.MONTANT_REVISE': 'Appeal accepted',
  'commission.decide.amount': 'Amount to pay (DZD)',
  'commission.decide.amount.hint': 'Set by the Commission, at most the claimed amount ({amount}); it replaces the recourse amount.',
  'commission.decide.amount.invalid': 'Enter a positive amount, at most the claimed amount.',
  'commission.decide.amountDecided': 'Amount to pay set by the Commission',
  'commission.pv.autoHint': 'The minutes are signed automatically when the decision is issued; their reference is generated by the server.',
  'commission.pv.signedBy': 'Signed by',
  'commission.pv.legacyHint': 'Decision issued before automatic signing: sign its minutes to close the recourse claim.',
  'error.code.MONTANT_DECIDE_INVALIDE': 'Appeal accepted: the amount to pay is required and positive (two decimals at most); it is only set for this outcome.',
  'error.code.MONTANT_DECIDE_PLAFOND': 'The amount to pay cannot exceed the claimed amount.',
  'error.code.PIECE_COMMISSION_RESERVEE': 'Documents of a Commission case are filed by the Commission, not by a company.',
  'rectification.field.montantRecours': 'Recourse amount (DZD)',
};
