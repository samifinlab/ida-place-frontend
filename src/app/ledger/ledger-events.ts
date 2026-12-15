import type { Locale } from '@/i18n/translations';

/**
 * Retour client 15/12 — titre lisible des événements du journal scellé (« Utilisateur créé », « Recours réglé »…), par
 * code d'entrée. Affichage seulement : le code reste visible dans le détail de l'entrée. Un code absent de la table
 * est mis en forme tel quel (`formatTypeLabel`), jamais masqué.
 */
const EVENTS: Record<string, [fr: string, ar: string, en: string]> = {
  SYSTEM: ['Événement système', 'حدث نظام', 'System event'],
  CLAIM: ['Dossier enregistré', 'تسجيل ملف', 'Case recorded'],
  MATCH: ['Appariement', 'مطابقة', 'Matching'],
  DOSSIER_DECLARE: ['Dossier déclaré', 'تصريح بملف', 'Case declared'],
  DOSSIER_RECTIFIE: ['Dossier rectifié', 'تصحيح ملف', 'Case corrected'],
  DOSSIER_ANNULE: ['Dossier annulé', 'إلغاء ملف', 'Case cancelled'],
  DECLARATION_CORRIGEE: ['Déclaration corrigée', 'تصحيح تصريح', 'Declaration corrected'],
  APPARIEMENT_DETACHE_CLE_EXACTE: ['Appariement détaché', 'فصل مطابقة', 'Match detached'],
  RBAC_MATRIX_CHARGEE: ['Matrice des rôles chargée', 'تحميل مصفوفة الأدوار', 'Role matrix loaded'],
  PLACE_USER_CREATED: ['Utilisateur créé', 'إنشاء مستخدم', 'User created'],
  PLACE_USER_UPDATED: ['Utilisateur modifié', 'تعديل مستخدم', 'User updated'],
  PLACE_USER_AGENCY_TRANSFER: ['Utilisateur changé d’agence', 'نقل مستخدم إلى وكالة أخرى', 'User moved to another agency'],
  MOT_DE_PASSE_MODIFIE: ['Mot de passe modifié', 'تغيير كلمة المرور', 'Password changed'],
  RECOURS_OUVERT: ['Recours ouvert', 'فتح طعن', 'Recourse opened'],
  RECOURS_TRANSITION: ['Recours mis à jour', 'تحديث طعن', 'Recourse updated'],
  RECOURS_REGLE: ['Recours réglé', 'تسوية طعن', 'Recourse settled'],
  RECOURS_FONDE: ['Recours déclaré fondé', 'طعن مؤسَّس', 'Recourse upheld'],
  RECOURS_REJETE: ['Recours rejeté', 'رفض طعن', 'Recourse rejected'],
  RECOURS_CLASSE: ['Recours classé', 'حفظ طعن', 'Recourse closed'],
  RECOURS_ANNULE: ['Recours annulé', 'إلغاء طعن', 'Recourse cancelled'],
  RECOURS_MONTANT_REDUIT: ['Montant du recours réduit', 'تخفيض مبلغ الطعن', 'Recourse amount reduced'],
  RECTIFICATION_DEMANDEE: ['Rectification demandée', 'طلب تصحيح', 'Correction requested'],
  RECTIFICATION_SOUMISE_ADVERSE: ['Rectification soumise à la partie adverse', 'عرض تصحيح على الطرف المقابل', 'Correction sent to the other party'],
  RECTIFICATION_ACCEPTEE_ADVERSE: ['Rectification acceptée par la partie adverse', 'قبول الطرف المقابل للتصحيح', 'Correction accepted by the other party'],
  RECTIFICATION_REFUSEE_ADVERSE: ['Rectification refusée par la partie adverse', 'رفض الطرف المقابل للتصحيح', 'Correction refused by the other party'],
  RECTIFICATION_REJETEE: ['Rectification rejetée', 'رفض تصحيح', 'Correction rejected'],
  RECTIFICATION_EXPIREE: ['Rectification expirée', 'انتهاء أجل تصحيح', 'Correction expired'],
  ANNULATION_PROPOSEE: ['Annulation proposée', 'اقتراح إلغاء', 'Cancellation proposed'],
  ANNULATION_APPLIQUEE: ['Annulation appliquée', 'تطبيق إلغاء', 'Cancellation applied'],
  ANNULATION_REJETEE: ['Annulation rejetée', 'رفض إلغاء', 'Cancellation rejected'],
  COMMISSION_SAISINE: ['Commission saisie', 'إحالة إلى اللجنة', 'Referred to the Commission'],
  COMMISSION_RAPPORT: ['Rapport de la Commission', 'تقرير اللجنة', 'Commission report'],
  COMMISSION_DELIBERE: ['Affaire mise en délibéré', 'إحالة القضية إلى المداولة', 'Case taken under deliberation'],
  COMMISSION_DECISION: ['Décision de la Commission', 'قرار اللجنة', 'Commission decision'],
  COMMISSION_PV: ['PV de la Commission signé', 'توقيع محضر اللجنة', 'Commission minutes signed'],
  COMMISSION_CLASSEMENT: ['Affaire classée sans suite', 'حفظ القضية', 'Case dismissed'],
  COMMISSION_REOUVERTURE: ['Affaire rouverte', 'إعادة فتح القضية', 'Case reopened'],
  COMMISSION_DEPORT: ['Déport d’un membre de la Commission', 'تنحي عضو في اللجنة', 'Commission member recused'],
  SANCTION_PROPOSEE: ['Sanction proposée', 'اقتراح عقوبة', 'Sanction proposed'],
  SANCTION_PRONONCEE: ['Sanction prononcée', 'النطق بعقوبة', 'Sanction imposed'],
  CLOTURE_MENSUELLE: ['Clôture mensuelle', 'إقفال شهري', 'Monthly closing'],
  CLOTURE_TRIMESTRIELLE: ['Clôture trimestrielle', 'إقفال فصلي', 'Quarterly closing'],
  ETAPE_LOT_TRIMESTRIEL: ['Étape du lot trimestriel', 'مرحلة الدفعة الفصلية', 'Quarterly batch step'],
  PAIEMENT_ASSURE_ENREGISTRE: ['Paiement de l’assuré enregistré', 'تسجيل دفع المؤمَّن له', 'Policyholder payment recorded'],
  PAIEMENT_ASSURE_ANNULE: ['Paiement de l’assuré annulé', 'إلغاء دفع المؤمَّن له', 'Policyholder payment cancelled'],
  AGENCE_CREEE: ['Agence créée', 'إنشاء وكالة', 'Agency created'],
  AGENCE_MODIFIEE: ['Agence modifiée', 'تعديل وكالة', 'Agency updated'],
  AGENCE_SUPPRIMEE: ['Agence supprimée', 'حذف وكالة', 'Agency deleted'],
  COMPANY_ADHESION: ['Adhésion d’une compagnie', 'انضمام شركة', 'Company joined'],
  COMPANY_PROFIL: ['Profil de compagnie modifié', 'تعديل ملف شركة', 'Company profile updated'],
  COMPANY_STATUT: ['Statut de compagnie modifié', 'تغيير وضعية شركة', 'Company status changed'],
  COMPANY_SUPPRESSION: ['Compagnie supprimée', 'حذف شركة', 'Company deleted'],
  COMPANY_GOUVERNANCE: ['Gouvernance de compagnie modifiée', 'تعديل حوكمة شركة', 'Company governance updated'],
  GRILLE_TARIFAIRE: ['Grille tarifaire modifiée', 'تعديل جدول التسعير', 'Pricing grid updated'],
  EXPERT_CREE: ['Expert créé', 'إنشاء خبير', 'Expert created'],
  EXPERT_MODIFIE: ['Expert modifié', 'تعديل خبير', 'Expert updated'],
  BAREME_VERSION_CREEE: ['Version du barème créée', 'إنشاء نسخة من الجدول', 'Scale version created'],
  BAREME_VERSION_MODIFIEE: ['Version du barème modifiée', 'تعديل نسخة من الجدول', 'Scale version updated'],
  BAREME_VERSION_VALIDEE: ['Version du barème validée', 'اعتماد نسخة من الجدول', 'Scale version approved'],
  BAREME_VERSION_ARCHIVEE: ['Version du barème archivée', 'أرشفة نسخة من الجدول', 'Scale version archived'],
};

const INDEX: Record<Locale, 0 | 1 | 2> = { fr: 0, ar: 1, en: 2 };

/** Mise en forme d'un code brut : « RECOURS_TRANSITION » → « Recours transition ». */
export function formatTypeLabel(type: string): string {
  const words = type.toLowerCase().split('_').filter(Boolean);
  if (words.length === 0) return type;
  const text = words.join(' ');
  return text[0].toUpperCase() + text.slice(1);
}

/** Titre lisible d'un événement du journal, dans la langue de l'interface. */
export function ledgerEventLabel(type: string, locale: Locale): string {
  const labels = EVENTS[type];
  return labels ? labels[INDEX[locale] ?? 0] : formatTypeLabel(type);
}
