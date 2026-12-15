import {
  Award,
  Ban,
  Building2,
  CalendarDays,
  ChartColumn,
  Coins,
  Database,
  FilePen,
  FileText,
  FolderOpen,
  Gauge,
  LayoutGrid,
  Link,
  LucideIcon,
  Network,
  Scale,
  Server,
  Settings,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { TranslationKey } from '@/i18n/translations';

/**
 * Pastille de compteur affichée à droite d'un item de navigation — toujours
 * un compteur RÉEL renvoyé par l'API (jamais une valeur décorative) :
 * - `matching` : déclarations « à confirmer » (`GET /matching/queue/counters`) ;
 * - `exchanges` : recours en attente de réponse (`GET /recours/counters`) ;
 * - `commission` : affaires pendantes (`GET /commission/summary`) ;
 * - `payments` : assurés non payés dont le délai de 10 jours est dépassé (`GET /payments`).
 */
export type NavBadgeSource = 'matching' | 'exchanges' | 'commission' | 'payments';

/** Rubriques de la barre latérale (refonte UX 14/12), dans l'ordre d'affichage. */
export const NAV_GROUPS = ['overview', 'cases', 'recourse', 'control', 'admin'] as const;
export type NavGroup = (typeof NAV_GROUPS)[number];

export const NAV_GROUP_LABELS: Record<NavGroup, TranslationKey> = {
  overview: 'nav.group.overview',
  cases: 'nav.group.cases',
  recourse: 'nav.group.recourse',
  control: 'nav.group.control',
  admin: 'nav.group.admin',
};

export interface NavItem {
  href: string;
  /** Rubrique de la barre latérale. */
  group: NavGroup;
  labelKey: TranslationKey;
  /** Libellé long (titre de page de l'en-tête). */
  titleKey: TranslationKey;
  icon: LucideIcon;
  mono: string; // monogramme compact pour la barre mobile
  badge?: NavBadgeSource;
  /** Écran réservé aux rôles de la place (le backend répond 403 à un rôle compagnie) : masqué dans la navigation d'un profil compagnie. */
  placeOnly?: boolean;
  /** Retours 22/11 : écran proposé aux seules compagnies (variante `company`), plus aux rôles de place. */
  companyOnly?: boolean;
  /** Privilège sans lequel l'écran n'affiche qu'un « Accès réservé » : masqué dans la navigation. Une liste = l'un OU l'autre suffit. */
  privilege?: string | readonly string[];
  /** Rôles qui voient l'écran même sans `privilege` (consultation restreinte, l'écran limite lui-même ce qu'il montre). */
  roles?: readonly string[];
  /**
   * Variante pour un profil compagnie (même route, autre file) : libellés et privilège propres ;
   * l'item n'est alors plus réservé à la place pour ce profil.
   */
  company?: Pick<NavItem, 'labelKey' | 'titleKey' | 'privilege'>;
  /** Rôles auxquels l'écran est fermé (le backend leur répond 403). */
  hiddenForRoles?: readonly string[];
}

function hasNavPrivilege(item: NavItem, hasPrivilege: (p: string) => boolean, role?: string): boolean {
  if (!item.privilege) return true;
  if (role && item.roles?.includes(role)) return true;
  return typeof item.privilege === 'string' ? hasPrivilege(item.privilege) : item.privilege.some((p) => hasPrivilege(p));
}

/** Inventaire des 16 écrans — A.4 + onglet Pilotage (revue UX + métier 2026-10-27) + écran Dossiers (2026-11-02). Ordre = ordre de la barre latérale. */
export const NAV_ITEMS: NavItem[] = [
  // --- Vue d'ensemble ---
  { href: '/cockpit', group: 'overview', labelKey: 'nav.cockpit', titleKey: 'cockpit.title', icon: LayoutGrid, mono: 'CO', placeOnly: true },
  { href: '/pilotage', group: 'overview', labelKey: 'nav.pilotage', titleKey: 'pilotage.title', icon: Gauge, mono: 'PI', placeOnly: true },
  // Retour client 24/11 (convention IDA : confrontation par les agences) : « Mes agences » — supervision
  // d'une compagnie (correspondant IDA, trésorier) ; la place l'ouvre en choisissant la compagnie. Fermé
  // au rôle AGENCE (une agence ne supervise pas les autres agences).
  {
    href: '/agences',
    group: 'overview',
    labelKey: 'nav.agencies.place',
    titleKey: 'agencies.title.place',
    icon: Building2,
    mono: 'AG',
    // Retour client 14/12 : « Agences des compagnies » retiré du menu Admin (OPERATEUR_PLACE, ADMIN_UAR).
    hiddenForRoles: ['AGENCE', 'OPERATEUR_PLACE', 'ADMIN_UAR'],
    company: { labelKey: 'nav.agencies', titleKey: 'agencies.title' },
  },
  { href: '/stats', group: 'overview', labelKey: 'nav.stats', titleKey: 'nav.stats', icon: ChartColumn, mono: 'ST' },
  // --- Dossiers ---
  // Retour client 24/11 : pour une compagnie, la file de confrontation est réservée à qui décide des
  // appariements (`matchDecide` — rôle AGENCE) ; le correspondant IDA, devenu superviseur, ne la voit plus.
  {
    href: '/matching',
    group: 'cases',
    labelKey: 'nav.matching',
    titleKey: 'nav.matching',
    icon: Link,
    mono: 'MA',
    badge: 'matching',
    company: { labelKey: 'nav.matching', titleKey: 'nav.matching', privilege: 'matchDecide' },
  },
  // Retour client 2026-11-04 : retiré de la navigation latérale — `/import` reste atteignable par
  // le bouton « Importer des dossiers » de l'écran Dossiers (`src/app/dossiers/page.tsx`). La
  // route elle-même n'est pas supprimée.
  // Demande utilisateur 2026-11-02 : lecteur de documents + informations complètes d'un dossier,
  // visible pour CORRESPONDANT_IDA (ses dossiers) et MEMBRE_COMMISSION (tous les dossiers, rôle
  // place) — aucune restriction `placeOnly`/`privilege` : chaque rôle voit son périmètre réel via
  // le scoping déjà fait par `GET /claims`/`GET /documents` (B.7).
  { href: '/dossiers', group: 'cases', labelKey: 'nav.dossiers', titleKey: 'nav.dossiers', icon: FolderOpen, mono: 'DO' },
  // Retours client 30/11 : « Rectifications » — toutes les demandes de l'appelant (envoyées, reçues, acceptées,
  // refusées), pour tout compte connecté : une compagnie (agences et correspondant) voit son périmètre, la place
  // les consulte toutes (`GET /rectifications`, périmètre appliqué par le serveur). Accepter ou refuser reste
  // réservé à la compagnie adverse (`canDecide`, privilège `exchange` côté serveur).
  { href: '/rectifications', group: 'cases', labelKey: 'nav.rectifications', titleKey: 'rectifications.title', icon: FilePen, mono: 'RV' },
  // --- Recours & règlements ---
  // Retour client 24/11 : registre des recours d'une compagnie réservé à qui échange ou ouvre des recours
  // (`exchange` / `insert` — rôle AGENCE) ; inchangé pour la place.
  {
    href: '/exchanges',
    group: 'recourse',
    labelKey: 'nav.exchanges',
    titleKey: 'nav.exchanges',
    icon: Network,
    mono: 'EX',
    badge: 'exchanges',
    company: { labelKey: 'nav.exchanges', titleKey: 'nav.exchanges', privilege: ['exchange', 'insert'] },
  },
  // Retour client 2026-11-11 : suivi du paiement des assurés (délai de 10 jours après règlement) —
  // assureur direct et rôles de place ; fermé à la commission (`GET /payments` répond 403).
  { href: '/paiements', group: 'recourse', labelKey: 'nav.payments', titleKey: 'payments.title', icon: Wallet, mono: 'PY', badge: 'payments', hiddenForRoles: ['MEMBRE_COMMISSION'] },
  { href: '/monthly', group: 'recourse', labelKey: 'nav.monthly', titleKey: 'nav.monthly', icon: CalendarDays, mono: 'CY' },
  { href: '/quarter', group: 'recourse', labelKey: 'nav.quarter', titleKey: 'nav.quarter', icon: Coins, mono: 'CT' },
  // --- Contrôle ---
  { href: '/commission', group: 'control', labelKey: 'nav.commission', titleKey: 'nav.commission', icon: Scale, mono: 'CM', badge: 'commission' },
  // Retour client 30/11 : retiré de l'interface de la compagnie (correspondant, trésorier, agence) : place seulement.
  { href: '/monitoring', group: 'control', labelKey: 'nav.monitoring', titleKey: 'nav.monitoring', icon: ShieldCheck, mono: 'MO', placeOnly: true },
  { href: '/fraude', group: 'control', labelKey: 'nav.fraude', titleKey: 'nav.fraude', icon: FileText, mono: 'AF' },
  // Incident 2026-11-09 (INC-2026-11-09-01) : annulations logiques à quatre yeux — rôles de place
  // disposant de `cancelPropose` ou `cancelApprove` (le backend répond 403 sinon).
  { href: '/annulations', group: 'control', labelKey: 'nav.annulations', titleKey: 'cancellations.title', icon: Ban, mono: 'AN', placeOnly: true, privilege: ['cancelPropose', 'cancelApprove'] },
  // --- Administration ---
  // « Compagnies & agences » (ex-Référentiel de place) : administrateur seulement (`onboardCompany`), qui y crée
  // compagnies et agences. Une compagnie gère ses agences depuis « Mes agences » (création et modification).
  { href: '/compagnies-agences', group: 'admin', labelKey: 'nav.referential', titleKey: 'referential.title', icon: Database, mono: 'RF', placeOnly: true, privilege: 'onboardCompany' },
  { href: '/metering', group: 'admin', labelKey: 'nav.metering', titleKey: 'nav.metering', icon: Server, mono: 'ME', hiddenForRoles: ['AGENCE'] },
  { href: '/ledger', group: 'admin', labelKey: 'nav.ledger', titleKey: 'nav.ledger', icon: Award, mono: 'JS', placeOnly: true },
  // Q3, avis expert 30/11 : la Supervision (AUDITEUR_CSA) consulte la liste des comptes en lecture seule
  // (le backend lui ouvre `GET /admin/users`) ; l'onglet « Rôles & privilèges » n'existe plus.
  // Retours « Paramétrage » 23/11 : le gestionnaire de comptes d'une compagnie (`accountCreate`) y crée les comptes de ses agences.
  // Retour client 30/11 : pour la compagnie et l'agence, l'entrée s'appelle « Utilisateurs » (seul paramètre).
  { href: '/params', group: 'admin', labelKey: 'nav.params', titleKey: 'nav.params', icon: Settings, mono: 'PA', privilege: ['admin', 'accountCreate'], roles: ['AUDITEUR_CSA'], company: { labelKey: 'nav.users', titleKey: 'nav.users', privilege: ['admin', 'accountCreate'] } },
];

/** Accueil d'un profil compagnie opérationnel : sa file de confrontation (le cockpit de place lui est fermé). */
export const COMPANY_HOME = '/matching';
/** Retour client 24/11 — accueil d'un profil compagnie de supervision (correspondant IDA) : « Mes agences ». */
export const SUPERVISION_HOME = '/agences';

/**
 * Écran d'accueil selon le profil : cockpit pour la place ; pour une compagnie, la file de confrontation
 * si le compte décide des appariements (`matchDecide`), sinon « Mes agences » (supervision) — ou la
 * liste de ses dossiers pour un compte AGENCE privé de `matchDecide` (« Mes agences » lui est fermé).
 */
/** Retour client 01/12 : le profil « Commission UAR » ne voit que ces trois écrans (accueil : Commission). */
export const COMMISSION_NAV_HREFS: readonly string[] = ['/monthly', '/quarter', '/commission'];
export const COMMISSION_HOME = '/commission';

export function homePath(companyActor: boolean, hasPrivilege: (p: string) => boolean = () => true, role?: string): string {
  if (role === 'MEMBRE_COMMISSION') return COMMISSION_HOME;
  if (!companyActor) return '/cockpit';
  if (hasPrivilege('matchDecide')) return COMPANY_HOME;
  return role === 'AGENCE' ? '/dossiers' : SUPERVISION_HOME;
}

/**
 * Écrans proposés dans la navigation : sans les écrans réservés à la place
 * pour un profil compagnie, ni ceux dont le privilège manque. Affichage
 * seulement : chaque écran garde son garde et le backend reste seul juge.
 */
export function visibleNavItems(companyActor: boolean, hasPrivilege: (p: string) => boolean = () => true, role?: string): NavItem[] {
  return NAV_ITEMS.flatMap((i) => {
    const item: NavItem = companyActor && i.company ? { ...i, ...i.company, placeOnly: false } : i;
    if (role && item.hiddenForRoles?.includes(role)) return [];
    // Retour client 01/12 : « Commission UAR » = Cycle mensuel, Compensation trimestrielle, Commission.
    if (role === 'MEMBRE_COMMISSION' && !COMMISSION_NAV_HREFS.includes(item.href)) return [];
    if (i.companyOnly && !companyActor) return [];
    return !(companyActor && item.placeOnly) && hasNavPrivilege(item, hasPrivilege, role) ? [item] : [];
  });
}

/** Écrans visibles répartis par rubrique, dans l'ordre de `NAV_GROUPS` ; une rubrique sans écran visible est omise. */
export function groupNavItems(items: NavItem[]): Array<{ group: NavGroup; items: NavItem[] }> {
  return NAV_GROUPS.map((group) => ({ group, items: items.filter((i) => i.group === group) })).filter((g) => g.items.length > 0);
}

/** Barre mobile inférieure — 4 items principaux explicitement désignés par A.3 + "Plus". */
export const MOBILE_PRIMARY_HREFS = ['/cockpit', '/exchanges', '/quarter', '/ledger'];

/** Item de navigation correspondant au chemin courant (titre de l'en-tête). */
export function currentNavItem(pathname: string | null): NavItem | undefined {
  return NAV_ITEMS.find((i) => pathname?.startsWith(i.href));
}
