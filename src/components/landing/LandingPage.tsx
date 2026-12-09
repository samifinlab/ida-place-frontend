'use client';

import '@fontsource/caveat/500.css';
import '@fontsource/caveat/600.css';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent } from 'react';
import { useI18n } from '@/i18n/provider';
import type { Locale } from '@/i18n/translations';
import { sendContact, type ContactFields, type ContactOutcome } from '@/lib/contact';

/**
 * Page d'accueil publique d'IDA Place — site fourni par le client le 22/11/2026 (`ida-place-landing.zip`,
 * pages fr / ar / en), repris à l'identique : mise en page, styles et animations du designer
 * (`styles/screens/landing.css`, classes `lx-*`), textes dans `translations.ts` (`landing.*`).
 *
 * Rendue par `AuthProvider` hors de la coque applicative (voir `lib/landing.ts`) : aucun appel API authentifié
 * (seul le formulaire de contact appelle une route publique), aucune donnée réelle (les exemples d'écran sont
 * décoratifs). Branché sur l'application :
 *  - « Se connecter » (en-tête et bandeau) : connexion Keycloak, ou « Accéder à mon espace » une fois connecté ;
 *  - sélecteur de langue : langue de l'application (au lieu des trois pages séparées du designer) ;
 *  - fonctionnalités : onglets qui défilent seuls toutes les 3,5 s jusqu'au premier clic ;
 *  - formulaire de contact : message transmis à l'API (`POST /contact`), qui le fait suivre au support ;
 *  - logos des compagnies : site officiel de chacune, dans un nouvel onglet.
 */
export function LandingPage({ signedIn = false, onLogin, onEnter }: { signedIn?: boolean; onLogin?: () => void; onEnter?: () => void }) {
  const { t, locale, setLocale } = useI18n();
  const rtl = locale === 'ar';
  const rootRef = useRef<HTMLDivElement>(null);
  useAnchorScroll(rootRef);

  const primaryLabel = signedIn ? t('landing.enter') : t('auth.login');
  function primary(e: MouseEvent) {
    e.preventDefault();
    (signedIn ? onEnter : onLogin)?.();
  }

  // Fonctionnalités : un onglet toutes les 3,5 s, jusqu'à ce que le visiteur en choisisse un.
  const [tab, setTab] = useState(0);
  const [manual, setManual] = useState(false);
  function pickTab(i: number) {
    setTab(i);
    setManual(true);
  }
  useEffect(() => {
    if (manual || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => setTab((x) => (x + 1) % 3), 3500);
    return () => window.clearInterval(id);
  }, [manual]);

  // Retour client 24/11 : « Envoyer » transmet le message à l'API, qui le fait suivre au support (plus de brouillon
  // à ouvrir dans Gmail / Outlook / la messagerie). En cas d'échec, les champs saisis sont conservés.
  const [contact, setContact] = useState<ContactFields>(EMPTY_CONTACT);
  const [sendState, setSendState] = useState<'idle' | 'sending' | ContactOutcome>('idle');
  async function submitContact(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sendState === 'sending') return;
    setSendState('sending');
    const outcome = await sendContact(contact);
    if (outcome === 'sent') setContact(EMPTY_CONTACT);
    setSendState(outcome);
  }
  const sending = sendState === 'sending';

  const langMenu = (
    <details className="lx-lng">
      <summary aria-label={t('landing.header.9')}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#39444A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
        </svg>
        <span>{locale.toUpperCase()}</span>
        <svg className="lx-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6B7378" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </summary>
      <div className="lx-lng-menu" role="menu">
        {LANGUAGES.map((l) => (
          <a
            key={l.value}
            role="menuitem"
            href={`#lang-${l.value}`}
            lang={l.value}
            aria-current={locale === l.value ? 'true' : undefined}
            className={locale === l.value ? 'lx-on' : undefined}
            onClick={(e) => {
              e.preventDefault();
              e.currentTarget.closest('details')?.removeAttribute('open');
              setLocale(l.value);
            }}
          >
            <span dir={l.value === 'ar' ? 'rtl' : undefined}>{l.label}</span>
            <span className="lx-code">{l.value.toUpperCase()}</span>
          </a>
        ))}
      </div>
    </details>
  );

  // Nuage « Cas IDA » de l'illustration : l'ordre des mots dépend de la langue.
  const caseText =
    locale === 'en' ? (
      <>
        <tspan fill="#EF7515">IDA</tspan>
        {` ${t('landing.sky.case')}`}
      </>
    ) : (
      <>
        {`${t('landing.sky.case')} `}
        <tspan fill="#EF7515">IDA</tspan>
      </>
    );

  return (
    <div
      ref={rootRef}
      id="top"
      className={rtl ? 'lx lx-rtl' : 'lx'}
      dir={rtl ? 'rtl' : 'ltr'}
      lang={locale}
      style={{
        fontFamily: rtl ? "'IBM Plex Sans Arabic', 'DM Sans Variable', system-ui, sans-serif" : "'DM Sans Variable', 'DM Sans', system-ui, sans-serif",
        color: '#39444A',
        background: '#FFFFFF',
      }}
    >
      <header className="lx-hdr" style={{position: "sticky", top: "0", zIndex: "20", background: "rgba(255,255,255,0.86)", backdropFilter: "blur(12px)", borderBottom: "1px solid #ECEDEE"}}>
        <div className="lx-hdr-in" style={{maxWidth: "1240px", margin: "0 auto", padding: "12px 24px", boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "16px", flexWrap: "wrap"}}>
          <img className="lx-hdr-logo" src="/landing/site/ida-assurance.webp" alt="IDA Assurance" style={{height: "36px", width: "auto", display: "block"}} />
          <nav className="lx-dnav" aria-label={t("landing.header.1")} style={{display: "flex", alignItems: "center", flexWrap: "wrap"}}>
            <a className="lx-navl" href="#ida" style={{padding: "12px", fontSize: "14px", fontWeight: "500", color: "#4A5257", textDecoration: "none"}}>
              {t("landing.header.2")}
            </a>
            <a className="lx-navl" href="#membres" style={{padding: "12px", fontSize: "14px", fontWeight: "500", color: "#4A5257", textDecoration: "none"}}>
              {t("landing.header.3")}
            </a>
            <a className="lx-navl" href="#convention" style={{padding: "12px", fontSize: "14px", fontWeight: "500", color: "#4A5257", textDecoration: "none"}}>
              {t("landing.header.4")}
            </a>
            <a className="lx-navl" href="#fonctionnalites" style={{padding: "12px", fontSize: "14px", fontWeight: "500", color: "#4A5257", textDecoration: "none"}}>
              {t("landing.header.5")}
            </a>
            <a className="lx-navl" href="#documents" style={{padding: "12px", fontSize: "14px", fontWeight: "500", color: "#4A5257", textDecoration: "none"}}>
              {t("landing.header.6")}
            </a>
            <a className="lx-navl" href="#contact" style={{padding: "12px", fontSize: "14px", fontWeight: "500", color: "#4A5257", textDecoration: "none"}}>
              {t("landing.header.7")}
            </a>
          </nav>
          <div style={{display: "flex", alignItems: "center", gap: "10px"}}>
            <details className="lx-burger">
              <summary aria-label="Menu">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#39444A" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                  <path className="lx-b1" d="M4 7h16" />
                  <path className="lx-b2" d="M4 12h16" />
                  <path className="lx-b3" d="M4 17h16" />
                </svg>
              </summary>
              <nav className="lx-mpanel" aria-label={t("landing.header.8")}>
                <a href="#ida">
                  {t("landing.header.2")}
                </a>
                <a href="#membres">
                  {t("landing.header.3")}
                </a>
                <a href="#convention">
                  {t("landing.header.4")}
                </a>
                <a href="#fonctionnalites">
                  {t("landing.header.5")}
                </a>
                <a href="#documents">
                  {t("landing.header.6")}
                </a>
                <a href="#contact">
                  {t("landing.header.7")}
                </a>
              </nav>
            </details>
            {langMenu}
            <a className="lx-btn lx-btn-p" href="#top" onClick={primary} style={{display: "inline-flex", alignItems: "center", gap: "6px", height: "44px", padding: "0 18px", borderRadius: "22px", background: "#EF7515", color: "#FFFFFF", fontSize: "14px", fontWeight: "600", textDecoration: "none"}}>
              {primaryLabel}
            </a>
          </div>
        </div>
      </header>
      <section style={{backgroundColor: "#FAFAFA", backgroundImage: "radial-gradient(#DADDDF 1px, transparent 1px)", backgroundSize: "18px 18px", borderBottom: "1px solid #ECEDEE", overflow: "hidden"}}>
        <div style={{maxWidth: "1320px", margin: "0 auto", padding: "56px 24px 88px", boxSizing: "border-box", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: "40px 32px"}}>
          <div className="lx-hero-side" style={{flex: "1 1 260px", maxWidth: "320px", minWidth: "0", display: "flex", flexDirection: "column", gap: "36px", alignItems: "flex-start"}}>
            <div className="lx-rise" style={{"--d": "900ms"} as CSSProperties}>
              <div className="lx-float" style={{position: "relative", width: "220px", background: "#FFE58A", padding: "26px 20px 22px", boxSizing: "border-box", transform: "rotate(-5deg)", boxShadow: "0 14px 30px rgba(20,24,26,0.12), 0 2px 6px rgba(20,24,26,0.08)"}}>
                <div aria-hidden="true" style={{position: "absolute", top: "-7px", left: "50%", marginLeft: "-8px", width: "16px", height: "16px", borderRadius: "8px", background: "#D8452B", boxShadow: "0 2px 3px rgba(0,0,0,0.25)"}}></div>
                <div style={{fontFamily: "'Caveat', cursive", fontSize: "24px", fontWeight: "600", lineHeight: "1.15", color: "#4A3A06"}}>
                  {t("landing.hero.1")}
                </div>
              </div>
            </div>
            <div className="lx-rise" style={{"--d": "300ms", width: "100%"} as CSSProperties}>
              <figure className="lx-float lx-f2" style={{width: "100%", margin: "0", background: "#FFFFFF", borderRadius: "18px", padding: "14px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: "10px", transform: "rotate(3deg)", boxShadow: "0 18px 40px rgba(20,24,26,0.12), 0 2px 6px rgba(20,24,26,0.08)"}}>
                <div style={{fontSize: "13px", fontWeight: "700"}}>
                  {t("landing.hero.2")}
                </div>
                <div style={{borderRadius: "10px", overflow: "hidden", backgroundColor: "#FFFDF8", backgroundImage: "linear-gradient(#EDE6D6 1px, transparent 1px), linear-gradient(90deg, #EDE6D6 1px, transparent 1px)", backgroundSize: "16px 16px", border: "1px solid #E6DECB"}}>
                  <svg role="img" aria-label={t("landing.hero.3")} viewBox="0 0 440 280" style={{width: "100%", height: "auto", display: "block"}}>
                    <rect x="0" y="105" width="440" height="72" fill="#D8D3C6" />
                    <rect x="262" y="0" width="72" height="280" fill="#D8D3C6" />
                    <line x1="0" y1="141" x2="262" y2="141" stroke="#FFFFFF" strokeWidth="3" strokeDasharray="14 10" />
                    <line x1="334" y1="141" x2="440" y2="141" stroke="#FFFFFF" strokeWidth="3" strokeDasharray="14 10" />
                    <line x1="298" y1="0" x2="298" y2="105" stroke="#FFFFFF" strokeWidth="3" strokeDasharray="14 10" />
                    <line x1="298" y1="177" x2="298" y2="280" stroke="#FFFFFF" strokeWidth="3" strokeDasharray="14 10" />
                    <g className="lx-carA">
                      <path d="M30 159 H 140" fill="none" stroke="#2F62B8" strokeWidth="2.5" strokeDasharray="6 5" />
                      <path d="M134 153 L 144 159 L 134 165" fill="none" stroke="#2F62B8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                      <rect x="164" y="145" width="96" height="28" rx="9" fill="#DCE7FA" stroke="#2F62B8" strokeWidth="2.5" />
                      <rect x="228" y="149" width="16" height="20" rx="3" fill="#FFFFFF" stroke="#2F62B8" strokeWidth="2" />
                      <rect x="180" y="149" width="12" height="20" rx="3" fill="#FFFFFF" stroke="#2F62B8" strokeWidth="2" />
                      <circle cx="190" cy="118" r="15" fill="#2F62B8" />
                      <text x="190" y="124" textAnchor="middle" style={{ fontFamily: "'DM Sans Variable', 'DM Sans', sans-serif" }} fontSize="16" fontWeight="700" fill="#FFFFFF">
                        {"A"}
                      </text>
                    </g>
                    <g className="lx-carB">
                      <path d="M316 272 V 236" fill="none" stroke="#B88A00" strokeWidth="2.5" strokeDasharray="6 5" />
                      <path d="M310 242 L 316 232 L 322 242" fill="none" stroke="#B88A00" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                      <rect x="302" y="132" width="28" height="94" rx="9" fill="#FCF0C4" stroke="#B88A00" strokeWidth="2.5" />
                      <rect x="306" y="140" width="20" height="16" rx="3" fill="#FFFFFF" stroke="#B88A00" strokeWidth="2" />
                      <rect x="306" y="200" width="20" height="12" rx="3" fill="#FFFFFF" stroke="#B88A00" strokeWidth="2" />
                      <circle cx="360" cy="214" r="15" fill="#B88A00" />
                      <text x="360" y="220" textAnchor="middle" style={{ fontFamily: "'DM Sans Variable', 'DM Sans', sans-serif" }} fontSize="16" fontWeight="700" fill="#FFFFFF">
                        {"B"}
                      </text>
                    </g>
                    <path className="lx-pop" d="M281 150 l6 -12 l3 10 l10 -6 l-5 11 l11 3 l-11 4 l5 10 l-10 -5 l-3 10 l-4 -11 l-10 4 l5 -9 l-10 -4 z" fill="#EF7515" />
                  </svg>
                </div>
                <figcaption style={{display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "#4A5257"}}>
                  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#14573A" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  {t("landing.hero.4")}
                </figcaption>
              </figure>
            </div>
          </div>
          <div className="lx-hero-main" style={{flex: "2 1 500px", maxWidth: "620px", minWidth: "0", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: "26px", alignSelf: "flex-start"}}>
            <h1 className="lx-rise lx-hero-h1" style={{"--d": "120ms", margin: "0", fontSize: "62px", fontWeight: "600", lineHeight: "1.04", letterSpacing: "-0.035em", color: "#39444A"} as CSSProperties}>
              {t("landing.hero.5")}
              {' '}
              <span style={{position: "relative", whiteSpace: "nowrap"}}>
                {t("landing.hero.6")}
                <svg aria-hidden="true" viewBox="0 0 200 14" preserveAspectRatio="none" style={{position: "absolute", left: "0", bottom: "-10px", width: "100%", height: "14px"}}>
                  <path className="lx-draw" d="M3 9 C 50 3, 120 2, 197 7" fill="none" stroke="#EF7515" strokeWidth="5" strokeLinecap="round" />
                </svg>
              </span>
              {t("landing.hero.7")}
              <br />
              <span style={{color: "#8E989E"}}>
                {t("landing.hero.8")}
              </span>
            </h1>
            <p className="lx-rise" style={{"--d": "240ms", margin: "0", fontSize: "18px", lineHeight: "1.55", color: "#4A5257", maxWidth: "460px"} as CSSProperties}>
              {t("landing.hero.9")}
            </p>
            <div className="lx-rise" style={{"--d": "360ms", display: "flex", gap: "12px", flexWrap: "wrap", justifyContent: "center"} as CSSProperties}>
              <a className="lx-btn lx-btn-p" href="#top" onClick={primary} style={{display: "inline-flex", alignItems: "center", gap: "8px", height: "50px", padding: "0 24px", borderRadius: "25px", background: "#EF7515", color: "#FFFFFF", fontSize: "15px", fontWeight: "600", textDecoration: "none"}}>
                {primaryLabel}
              </a>
              <a className="lx-btn lx-btn-g" href="#fonctionnalites" style={{display: "inline-flex", alignItems: "center", height: "50px", padding: "0 24px", borderRadius: "25px", background: "#FFFFFF", border: "1px solid #C9CFCC", color: "#39444A", fontSize: "15px", fontWeight: "600", textDecoration: "none"}}>
                {t("landing.hero.10")}
              </a>
            </div>
            <div className="lx-rise" style={{"--d": "480ms", display: "flex", flexDirection: "column", alignItems: "center", gap: "12px", paddingTop: "10px"} as CSSProperties}>
              <div className="lx-hp" style={{display: "flex", flexDirection: "column", alignItems: "center", gap: "14px"}}>
                <img src="/landing/site/ministere-finances.webp" alt={t("landing.hero.11")} style={{height: "72px", width: "auto", maxWidth: "100%", display: "block"}} />
                <div style={{display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: "12px 36px"}}>
                  <img src="/landing/site/uar.webp" alt={t("landing.hero.12")} style={{height: "44px", width: "auto", display: "block"}} />
                  <img src="/landing/site/algeria-finlab.webp" alt="Algeria FinLab" style={{height: "36px", width: "auto", display: "block"}} />
                </div>
              </div>
            </div>
          </div>
          <div className="lx-hero-side" style={{flex: "1 1 260px", maxWidth: "320px", minWidth: "0", display: "flex", flexDirection: "column", gap: "28px", alignItems: "flex-end"}}>
            <div className="lx-rise" style={{"--d": "500ms"} as CSSProperties}>
              <div className="lx-float lx-f3" style={{width: "240px", background: "#FFFFFF", borderRadius: "18px", padding: "16px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: "12px", transform: "rotate(4deg)", boxShadow: "0 14px 30px rgba(20,24,26,0.12), 0 2px 6px rgba(20,24,26,0.08)"}}>
                <div style={{display: "flex", alignItems: "center", gap: "12px"}}>
                  <div aria-hidden="true" style={{width: "40px", height: "40px", borderRadius: "12px", background: "#FDEBD8", display: "flex", alignItems: "center", justifyContent: "center", flex: "none"}}>
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#B5560B" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="13" r="8" />
                      <path d="M12 9v4l2.500 2M10 2h4M12 2v3" />
                    </svg>
                  </div>
                  <div style={{display: "flex", flexDirection: "column", gap: "1px"}}>
                    <div style={{fontSize: "13px", fontWeight: "700"}}>
                      {t("landing.hero.13")}
                    </div>
                    <div style={{fontSize: "12px", color: "#B5560B", fontWeight: "600"}}>
                      {t("landing.hero.14")}
                    </div>
                  </div>
                </div>
                <div aria-hidden="true" style={{display: "grid", gridTemplateColumns: "repeat(10, minmax(0, 1fr))", gap: "3px"}}>
                  <div style={{height: "8px", borderRadius: "3px", background: "#EF7515"}}></div>
                  <div style={{height: "8px", borderRadius: "3px", background: "#EF7515"}}></div>
                  <div style={{height: "8px", borderRadius: "3px", background: "#EF7515"}}></div>
                  <div style={{height: "8px", borderRadius: "3px", background: "#EF7515"}}></div>
                  <div style={{height: "8px", borderRadius: "3px", background: "#ECEDEE"}}></div>
                  <div style={{height: "8px", borderRadius: "3px", background: "#ECEDEE"}}></div>
                  <div style={{height: "8px", borderRadius: "3px", background: "#ECEDEE"}}></div>
                  <div style={{height: "8px", borderRadius: "3px", background: "#ECEDEE"}}></div>
                  <div style={{height: "8px", borderRadius: "3px", background: "#ECEDEE"}}></div>
                  <div style={{height: "8px", borderRadius: "3px", background: "#ECEDEE"}}></div>
                </div>
              </div>
            </div>
            <div className="lx-rise" style={{"--d": "650ms"} as CSSProperties}>
              <div className="lx-float" style={{width: "260px", background: "#FFFFFF", borderRadius: "18px", padding: "16px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: "10px", transform: "rotate(-3deg)", boxShadow: "0 14px 30px rgba(20,24,26,0.12), 0 2px 6px rgba(20,24,26,0.08)"}}>
                <div style={{fontSize: "12px", fontWeight: "600", color: "#6B7378"}}>
                  {t("landing.hero.15")}
                </div>
                <div style={{display: "flex", gap: "10px"}}>
                  <div aria-hidden="true" style={{width: "8px", height: "8px", borderRadius: "4px", background: "#39444A", marginTop: "5px", flex: "none"}}></div>
                  <div style={{fontSize: "13px", fontWeight: "600"}}>
                    {t("landing.hero.16")}
                  </div>
                </div>
                <div style={{display: "flex", gap: "10px"}}>
                  <div aria-hidden="true" className="lx-pulse" style={{width: "8px", height: "8px", borderRadius: "4px", background: "#EF7515", marginTop: "5px", flex: "none"}}></div>
                  <div style={{display: "flex", flexDirection: "column", gap: "1px"}}>
                    <div style={{fontSize: "13px", fontWeight: "600"}}>
                      {t("landing.hero.17")}
                    </div>
                    <div style={{fontSize: "12px", color: "#B5560B"}}>
                      {t("landing.hero.18")}
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div className="lx-rise" style={{"--d": "800ms"} as CSSProperties}>
              <div className="lx-float lx-f2" style={{width: "210px", background: "#39444A", color: "#FFFFFF", borderRadius: "18px", padding: "16px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: "4px", transform: "rotate(2deg)", boxShadow: "0 14px 30px rgba(20,24,26,0.18), 0 2px 6px rgba(20,24,26,0.1)"}}>
                <div style={{fontSize: "12px", fontWeight: "600", color: "#CDD4D8"}}>
                  {t("landing.hero.19")}
                </div>
                <div style={{fontSize: "22px", fontWeight: "700", fontVariantNumeric: "tabular-nums"}}>
                  {t("landing.hero.20")}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section id="ida" style={{position: "relative", overflow: "hidden", background: "#FFFFFF"}}>
        <div aria-hidden="true" className="lx-ida-bg"></div>
        <div aria-hidden="true" className="lx-ida-glow lx-g1"></div>
        <div aria-hidden="true" className="lx-ida-glow lx-g2"></div>
        <div style={{position: "relative", maxWidth: "1240px", margin: "0 auto", padding: "104px 24px", boxSizing: "border-box", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "48px 64px"}}>
          <div data-reveal="" style={{flex: "1 1 380px", minWidth: "0", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "22px"}}>
            <div style={{fontSize: "13px", fontWeight: "500", color: "#4A5257", background: "#FFFFFF", border: "1px solid #E1E3E4", borderRadius: "999px", padding: "6px 14px"}}>
              {t("landing.ida.1")}
            </div>
            <h2 style={{margin: "0", fontSize: "46px", fontWeight: "600", lineHeight: "1.08", letterSpacing: "-0.025em"}}>
              {t("landing.ida.2")}
              <br />
              <span className="lx-ida-ul" style={{color: "#8E989E"}}>
                {t("landing.ida.3")}
              </span>
            </h2>
            <p style={{margin: "0", maxWidth: "440px", fontSize: "17px", lineHeight: "1.6", color: "#4A5257"}}>
              {t("landing.ida.4")}
            </p>
            <ul className="lx-pillars" style={{listStyle: "none", margin: "4px 0 0", padding: "0", display: "flex", flexWrap: "wrap", gap: "10px"}}>
              <li>
                {t("landing.ida.5")}
              </li>
              <li>
                {t("landing.ida.6")}
              </li>
              <li>
                {t("landing.ida.7")}
              </li>
            </ul>
          </div>
          <ul className="lx-bgrid" style={{flex: "1 1 520px", minWidth: "0", listStyle: "none", margin: "0", padding: "0", display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "16px"}}>
            <li data-reveal="" className="lx-bcard lx-feat" style={{"--d": "0ms"} as CSSProperties}>
              <span className="lx-bnum" aria-hidden="true">
                {"01"}
              </span>
              <span className="lx-bico" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#EF7515" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path className="lx-bolt" d="M13 3L5 14h6l-1 7 8-11h-6z" />
                </svg>
              </span>
              <span className="lx-bt">
                {t("landing.ida.8")}
              </span>
              <span className="lx-bd">
                {t("landing.ida.9")}
              </span>
            </li>
            <li data-reveal="" className="lx-bcard" style={{"--d": "90ms"} as CSSProperties}>
              <span className="lx-bnum" aria-hidden="true">
                {"02"}
              </span>
              <span className="lx-bico" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#EF7515" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="13" r="8" />
                  <path d="M9 2h6" />
                  <path className="lx-hand" d="M12 13V8.5" />
                </svg>
              </span>
              <span className="lx-bt">
                {t("landing.ida.10")}
              </span>
              <span className="lx-bd">
                <b>
                  {t("landing.ida.11")}
                </b>
                {' '}
                {t("landing.ida.12")}
                {' '}
                <b>
                  {t("landing.ida.13")}
                </b>
                {' '}
                {t("landing.ida.14")}
                {' '}
                <b>
                  {t("landing.ida.15")}
                </b>
                {' '}
                {t("landing.ida.16")}
              </span>
              <span className="lx-tl" aria-hidden="true">
                <i></i>
                <i></i>
                <i></i>
              </span>
            </li>
            <li data-reveal="" className="lx-bcard" style={{"--d": "180ms"} as CSSProperties}>
              <span className="lx-bnum" aria-hidden="true">
                {"03"}
              </span>
              <span className="lx-bico" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#EF7515" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <g className="lx-eye">
                    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
                    <circle cx="12" cy="12" r="3" />
                  </g>
                </svg>
              </span>
              <span className="lx-bt">
                {t("landing.ida.17")}
              </span>
              <span className="lx-bd">
                {t("landing.ida.18")}
              </span>
            </li>
            <li data-reveal="" className="lx-bcard" style={{"--d": "270ms"} as CSSProperties}>
              <span className="lx-bnum" aria-hidden="true">
                {"04"}
              </span>
              <span className="lx-bico" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#EF7515" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 3v18M8 21h8" />
                  <g className="lx-beam">
                    <path d="M5 7h14M5 7l-3 7a3.5 3.5 0 0 0 6 0zM19 7l-3 7a3.5 3.5 0 0 0 6 0z" />
                  </g>
                </svg>
              </span>
              <span className="lx-bt">
                {t("landing.ida.19")}
              </span>
              <span className="lx-bd">
                {t("landing.ida.20")}
              </span>
            </li>
          </ul>
        </div>
      </section>
      <section id="membres" className="lx-galaxy">
        <div aria-hidden="true" className="lx-nebula"></div>
        <div aria-hidden="true" className="lx-stars"></div>
        <div aria-hidden="true" className="lx-stars lx-s2"></div>
        <div aria-hidden="true" className="lx-shoot"></div>
        <div aria-hidden="true" className="lx-shoot lx-k2"></div>
        <div style={{position: "relative", maxWidth: "1240px", margin: "0 auto", padding: "104px 24px", boxSizing: "border-box", display: "flex", flexDirection: "column", alignItems: "center", gap: "36px"}}>
          <div data-reveal="" style={{display: "flex", flexDirection: "column", alignItems: "center", gap: "20px", textAlign: "center"}}>
            <div style={{fontSize: "13px", fontWeight: "500", color: "#E7EBED", background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.16)", borderRadius: "999px", padding: "6px 14px"}}>
              {t("landing.header.3")}
            </div>
            <h2 style={{margin: "0", fontSize: "46px", fontWeight: "600", lineHeight: "1.08", letterSpacing: "-0.025em", color: "#FFFFFF"}}>
              {t("landing.members.1")}
              <br />
              <span style={{color: "#A9B4BA"}}>
                {t("landing.members.2")}
                {' '}
                <span style={{color: "#F59A4A"}}>
                  {"IDA"}
                </span>
              </span>
            </h2>
          </div>
          <div data-reveal="" className="lx-stage" role="group" aria-label={t("landing.members.3")}>
            <div aria-hidden="true" style={{position: "absolute", left: "50%", top: "50%", width: "760px", height: "760px", margin: "-380px 0 0 -380px", borderRadius: "50%", pointerEvents: "none", background: "radial-gradient(circle, rgba(239,117,21,0.16) 0, rgba(239,117,21,0.05) 30%, transparent 60%)"}}></div>
            <div aria-hidden="true" className="lx-track" style={{width: "calc(var(--r1) * 2)", height: "calc(var(--r1) * 2)", margin: "calc(var(--r1) * -1) 0 0 calc(var(--r1) * -1)"}}></div>
            <div aria-hidden="true" className="lx-track" style={{width: "calc(var(--r2) * 2)", height: "calc(var(--r2) * 2)", margin: "calc(var(--r2) * -1) 0 0 calc(var(--r2) * -1)"}}></div>
            <div style={{position: "absolute", left: "50%", top: "50%", width: "clamp(140px, 30vw, 224px)", height: "clamp(140px, 30vw, 224px)", translate: "-50% -50%"}}>
              <div aria-hidden="true" className="lx-ripple" style={{borderRadius: "50%"}}></div>
              <div aria-hidden="true" className="lx-ripple lx-r2" style={{borderRadius: "50%"}}></div>
              <div className="lx-sphere lx-sun" style={{position: "relative", width: "100%", height: "100%", borderRadius: "50%", background: "#FFFFFF", boxShadow: "0 24px 50px rgba(239,117,21,0.18), 0 6px 16px rgba(57,68,74,0.08)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "2px", textAlign: "center"}}>
                {/* Retour client 23/11 : le logo central renvoie au site d'Algeria FinLab, comme les logos des compagnies. */}
                <a className="lx-orbt-link lx-sun-link" href="https://algeriafinlab.dz/" target="_blank" rel="noopener noreferrer">
                  <img src="/landing/site/algeria-finlab.webp" alt="Algeria FinLab" style={{width: "74%", height: "auto", display: "block"}} />
                  <span className="lx-sr">{t('landing.newTab')}</span>
                </a>
              </div>
            </div>
            <ul className="lx-ring lx-o">
              <li className="lx-orb" style={{"--a": "0.0deg"} as CSSProperties}>
                <div className="lx-up">
                  <div className="lx-orbt lx-logo">
                    <a className="lx-orbt-link" href="https://gig.dz/" target="_blank" rel="noopener noreferrer">
                      <img src="/landing/site/gig.webp" alt="GIG Algeria" />
                      <span className="lx-sr">{t('landing.newTab')}</span>
                    </a>
                  </div>
                </div>
              </li>
              <li className="lx-orb" style={{"--a": "51.43deg"} as CSSProperties}>
                <div className="lx-up">
                  <div className="lx-orbt lx-logo">
                    <a className="lx-orbt-link" href="https://gam.dz/" target="_blank" rel="noopener noreferrer">
                      <img src="/landing/site/gam.webp" alt="GAM Assurances" />
                      <span className="lx-sr">{t('landing.newTab')}</span>
                    </a>
                  </div>
                </div>
              </li>
              <li className="lx-orb" style={{"--a": "102.86deg"} as CSSProperties}>
                <div className="lx-up">
                  <div className="lx-orbt lx-logo">
                    <a className="lx-orbt-link" href="https://www.allianceassurances.com.dz/" target="_blank" rel="noopener noreferrer">
                      <img src="/landing/site/alliance.webp" alt="Alliance Assurances" />
                      <span className="lx-sr">{t('landing.newTab')}</span>
                    </a>
                  </div>
                </div>
              </li>
              <li className="lx-orb" style={{"--a": "154.29deg"} as CSSProperties}>
                <div className="lx-up">
                  <div className="lx-orbt lx-logo">
                    <a className="lx-orbt-link" href="https://www.axa.dz/" target="_blank" rel="noopener noreferrer">
                      <img src="/landing/site/axa.webp" alt="AXA" />
                      <span className="lx-sr">{t('landing.newTab')}</span>
                    </a>
                  </div>
                </div>
              </li>
              <li className="lx-orb" style={{"--a": "205.71deg"} as CSSProperties}>
                <div className="lx-up">
                  <div className="lx-orbt lx-logo">
                    <a className="lx-orbt-link" href="https://salama-assurances.dz/" target="_blank" rel="noopener noreferrer">
                      <img src="/landing/site/salama.webp" alt="Salama Assurances Algérie" />
                      <span className="lx-sr">{t('landing.newTab')}</span>
                    </a>
                  </div>
                </div>
              </li>
              <li className="lx-orb" style={{"--a": "257.14deg"} as CSSProperties}>
                <div className="lx-up">
                  <div className="lx-orbt lx-logo">
                    <a className="lx-orbt-link" href="https://trust-dz.com/" target="_blank" rel="noopener noreferrer">
                      <img src="/landing/site/trust.webp" alt="Trust Algeria" />
                      <span className="lx-sr">{t('landing.newTab')}</span>
                    </a>
                  </div>
                </div>
              </li>
              <li className="lx-orb" style={{"--a": "308.57deg"} as CSSProperties}>
                <div className="lx-up">
                  <div className="lx-orbt lx-logo">
                    <a className="lx-orbt-link" href="https://eldjazair-takaful.dz/" target="_blank" rel="noopener noreferrer">
                      <img src="/landing/site/el-djazair-takaful.webp" alt="El Djazair Takaful" />
                      <span className="lx-sr">{t('landing.newTab')}</span>
                    </a>
                  </div>
                </div>
              </li>
            </ul>
            <ul className="lx-ring lx-i">
              <li className="lx-orb" style={{"--a": "30.0deg"} as CSSProperties}>
                <div className="lx-up">
                  <div className="lx-orbt lx-logo">
                    <a className="lx-orbt-link" href="https://www.saa.dz/" target="_blank" rel="noopener noreferrer">
                      <img src="/landing/site/saa.webp" alt="SAA" />
                      <span className="lx-sr">{t('landing.newTab')}</span>
                    </a>
                  </div>
                </div>
              </li>
              <li className="lx-orb" style={{"--a": "90.0deg"} as CSSProperties}>
                <div className="lx-up">
                  <div className="lx-orbt lx-logo">
                    <a className="lx-orbt-link" href="https://www.caat.dz/" target="_blank" rel="noopener noreferrer">
                      <img src="/landing/site/caat-emblem.webp" alt="CAAT" />
                      <span className="lx-sr">{t('landing.newTab')}</span>
                    </a>
                  </div>
                </div>
              </li>
              <li className="lx-orb" style={{"--a": "150.0deg"} as CSSProperties}>
                <div className="lx-up">
                  <div className="lx-orbt lx-logo">
                    <a className="lx-orbt-link" href="https://caar.dz/" target="_blank" rel="noopener noreferrer">
                      <img src="/landing/site/caar.webp" alt="CAAR" />
                      <span className="lx-sr">{t('landing.newTab')}</span>
                    </a>
                  </div>
                </div>
              </li>
              <li className="lx-orb" style={{"--a": "210.0deg"} as CSSProperties}>
                <div className="lx-up">
                  <div className="lx-orbt lx-logo">
                    <a className="lx-orbt-link" href="https://www.cash-assurances.dz/" target="_blank" rel="noopener noreferrer">
                      <img src="/landing/site/cash.webp" alt="CASH Assurances" />
                      <span className="lx-sr">{t('landing.newTab')}</span>
                    </a>
                  </div>
                </div>
              </li>
              <li className="lx-orb" style={{"--a": "270.0deg"} as CSSProperties}>
                <div className="lx-up">
                  <div className="lx-orbt lx-logo">
                    <a className="lx-orbt-link" href="https://www.cnma.dz/" target="_blank" rel="noopener noreferrer">
                      <img src="/landing/site/cnma.webp" alt="CNMA · Mutualité Agricole" />
                      <span className="lx-sr">{t('landing.newTab')}</span>
                    </a>
                  </div>
                </div>
              </li>
              <li className="lx-orb" style={{"--a": "330.0deg"} as CSSProperties}>
                <div className="lx-up">
                  <div className="lx-orbt lx-logo">
                    <a className="lx-orbt-link" href="https://www.laciar.com/" target="_blank" rel="noopener noreferrer">
                      <img src="/landing/site/ciar.webp" alt="CIAR" />
                      <span className="lx-sr">{t('landing.newTab')}</span>
                    </a>
                  </div>
                </div>
              </li>
            </ul>
          </div>
        </div>
      </section>
      <section id="convention" style={{position: "relative", overflow: "hidden", background: "#FAFAFA", borderTop: "1px solid #ECEDEE", borderBottom: "1px solid #ECEDEE"}}>
        <div aria-hidden="true" className="lx-grid-bg" style={{position: "absolute", inset: "0", pointerEvents: "none", backgroundImage: "radial-gradient(circle, #C9CFD2 1.6px, transparent 2px), linear-gradient(#E9EBEC 1px, transparent 1px), linear-gradient(90deg, #E9EBEC 1px, transparent 1px)", backgroundSize: "64px 64px, 64px 64px, 64px 64px", backgroundPosition: "0 0, 32px 32px, 32px 32px", WebkitMaskImage: "radial-gradient(ellipse 70% 65% at 50% 60%, #000 25%, transparent 78%)", maskImage: "radial-gradient(ellipse 70% 65% at 50% 60%, #000 25%, transparent 78%)"}}></div>
        <div aria-hidden="true" style={{position: "absolute", left: "50%", top: "62%", width: "1100px", height: "1100px", margin: "-550px 0 0 -550px", pointerEvents: "none", borderRadius: "50%", background: "radial-gradient(circle, rgba(239,117,21,0.13) 0, rgba(239,117,21,0.05) 22%, transparent 45%)"}}></div>
        <div aria-hidden="true" className="lx-orbit" style={{position: "absolute", left: "50%", top: "62%", width: "1100px", height: "1100px", margin: "-550px 0 0 -550px", pointerEvents: "none", borderRadius: "50%", background: "repeating-radial-gradient(circle, transparent 0 139px, rgba(239,117,21,0.16) 140px 141px, transparent 142px 180px)", WebkitMaskImage: "conic-gradient(#000 0 30%, transparent 30% 38%, #000 38% 70%, transparent 70% 76%, #000 76%)", maskImage: "conic-gradient(#000 0 30%, transparent 30% 38%, #000 38% 70%, transparent 70% 76%, #000 76%)"}}></div>
        <div style={{position: "relative", maxWidth: "1240px", margin: "0 auto", padding: "104px 24px", boxSizing: "border-box", display: "flex", flexDirection: "column", alignItems: "center", gap: "40px"}}>
          <div data-reveal="" style={{display: "flex", flexDirection: "column", alignItems: "center", gap: "20px", textAlign: "center"}}>
            <div style={{fontSize: "13px", fontWeight: "500", color: "#4A5257", background: "#FFFFFF", border: "1px solid #E1E3E4", borderRadius: "999px", padding: "6px 14px"}}>
              {t("landing.header.4")}
            </div>
            <h2 style={{margin: "0", fontSize: "46px", fontWeight: "600", lineHeight: "1.08", letterSpacing: "-0.025em"}}>
              {t("landing.convention.1")}
              <br />
              <span style={{color: "#8E989E"}}>
                {t("landing.convention.2")}
              </span>
            </h2>
          </div>
          <div style={{width: "100%", display: "flex", flexWrap: "wrap", alignItems: "stretch", justifyContent: "center", gap: "24px 44px"}}>
            <ul style={{flex: "1 1 280px", maxWidth: "360px", minWidth: "0", listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "16px"}}>
              <li data-reveal="" className="lx-role lx-act" style={{"--act": "0s", "--d": "0ms", background: "#FFFFFF", border: "1px solid #EEEFF0", borderRadius: "22px", padding: "18px 20px", display: "flex", alignItems: "center", gap: "14px"} as CSSProperties}>
                <div aria-hidden="true" className="lx-ico" style={{width: "48px", height: "48px", borderRadius: "14px", background: "#FDEBD8", display: "flex", alignItems: "center", justifyContent: "center", flex: "none"}}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#B5560B" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6" />
                  </svg>
                </div>
                <div style={{display: "flex", flexDirection: "column", gap: "2px", minWidth: "0"}}>
                  <div style={{fontSize: "17px", fontWeight: "600"}}>
                    {t("landing.convention.3")}
                  </div>
                  <div style={{fontSize: "14px", color: "#6B7378"}}>
                    {t("landing.convention.4")}
                  </div>
                </div>
                <div aria-hidden="true" className="lx-conn lx-r"></div>
              </li>
              <li data-reveal="" className="lx-role lx-act" style={{"--act": "2.5s", "--d": "100ms", background: "#FFFFFF", border: "1px solid #EEEFF0", borderRadius: "22px", padding: "18px 20px", display: "flex", alignItems: "center", gap: "14px"} as CSSProperties}>
                <div aria-hidden="true" className="lx-ico" style={{width: "48px", height: "48px", borderRadius: "14px", background: "#FDEBD8", display: "flex", alignItems: "center", justifyContent: "center", flex: "none"}}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#B5560B" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4 21c1.500-4 4.500-6 8-6s6.500 2 8 6" />
                  </svg>
                </div>
                <div style={{display: "flex", flexDirection: "column", gap: "2px", minWidth: "0"}}>
                  <div style={{fontSize: "17px", fontWeight: "600"}}>
                    {t("landing.convention.5")}
                  </div>
                  <div style={{fontSize: "14px", color: "#6B7378"}}>
                    {t("landing.convention.6")}
                  </div>
                </div>
                <div aria-hidden="true" className="lx-conn lx-r"></div>
              </li>
              <li data-reveal="" className="lx-role lx-act" style={{"--act": "10s", "--d": "200ms", background: "#FFFFFF", border: "1px solid #EEEFF0", borderRadius: "22px", padding: "18px 20px", display: "flex", alignItems: "center", gap: "14px"} as CSSProperties}>
                <div aria-hidden="true" className="lx-ico" style={{width: "48px", height: "48px", borderRadius: "14px", background: "#FDEBD8", display: "flex", alignItems: "center", justifyContent: "center", flex: "none"}}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#B5560B" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="6" width="18" height="13" rx="2" />
                    <path d="M3 10h18M16 15h2" />
                  </svg>
                </div>
                <div style={{display: "flex", flexDirection: "column", gap: "2px", minWidth: "0"}}>
                  <div style={{fontSize: "17px", fontWeight: "600"}}>
                    {t("landing.convention.7")}
                  </div>
                  <div style={{fontSize: "14px", color: "#6B7378"}}>
                    {t("landing.convention.8")}
                  </div>
                </div>
                <div aria-hidden="true" className="lx-conn lx-r"></div>
              </li>
            </ul>
            <div data-reveal="" style={{"--d": "150ms", flex: "0 1 320px", minWidth: "0", position: "relative", display: "flex"} as CSSProperties}>
              <div aria-hidden="true" className="lx-ripple"></div>
              <div aria-hidden="true" className="lx-ripple lx-r2"></div>
              <div className="lx-hub" style={{position: "relative", width: "100%", background: "#FFFFFF", color: "#39444A", border: "1px solid #F1E7DC", borderRadius: "28px", padding: "24px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: "20px", boxShadow: "0 30px 60px rgba(239,117,21,0.10), 0 8px 20px rgba(57,68,74,0.06)"}}>
                <div style={{display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px"}}>
                  <span style={{fontSize: "15px", fontWeight: "600", color: "#39444A"}}>
                    {"IDA Place"}
                  </span>
                  <span style={{display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "12px", fontWeight: "600", color: "#B5560B", background: "#FDF1E6", padding: "5px 10px 5px 9px", borderRadius: "999px"}}>
                    <span aria-hidden="true" style={{position: "relative", width: "7px", height: "7px", flex: "none"}}>
                      <span className="lx-breathe" style={{position: "absolute", inset: "0", borderRadius: "4px", background: "#EF7515"}}></span>
                      <span style={{position: "absolute", inset: "0", borderRadius: "4px", background: "#EF7515"}}></span>
                    </span>
                    {t("landing.convention.9")}
                  </span>
                </div>
                <div style={{display: "flex", flexDirection: "column", gap: "4px"}}>
                  <div style={{fontSize: "17px", fontWeight: "600"}}>
                    {t("landing.convention.10")}
                  </div>
                  <div style={{fontSize: "13px", color: "#6B7378"}}>
                    {t("landing.convention.11")}
                  </div>
                </div>
                <ul aria-label={t("landing.convention.12")} style={{listStyle: "none", margin: "0", padding: "0", position: "relative", height: "150px", background: "#FBF7F2", borderRadius: "20px", overflow: "hidden"}}>
                  <li className="lx-tick" style={{animationDelay: "0s", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "8px", textAlign: "center", padding: "0 16px"}}>
                    <span aria-hidden="true" style={{width: "44px", height: "44px", borderRadius: "22px", background: "#FFFFFF", boxShadow: "0 4px 12px rgba(239,117,21,0.12)", display: "flex", alignItems: "center", justifyContent: "center"}}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#EF7515" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6" />
                      </svg>
                    </span>
                    <span style={{fontSize: "12px", fontWeight: "600", color: "#B5560B"}}>
                      {t("landing.convention.13")}
                    </span>
                    <span style={{fontSize: "16px", fontWeight: "500"}}>
                      {t("landing.convention.14")}
                    </span>
                  </li>
                  <li className="lx-tick" style={{animationDelay: "2.5s", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "8px", textAlign: "center", padding: "0 16px"}}>
                    <span aria-hidden="true" style={{width: "44px", height: "44px", borderRadius: "22px", background: "#FFFFFF", boxShadow: "0 4px 12px rgba(239,117,21,0.12)", display: "flex", alignItems: "center", justifyContent: "center"}}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#EF7515" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="8" r="4" />
                        <path d="M4 21c1.500-4 4.500-6 8-6s6.500 2 8 6" />
                      </svg>
                    </span>
                    <span style={{fontSize: "12px", fontWeight: "600", color: "#B5560B"}}>
                      {t("landing.convention.15")}
                    </span>
                    <span style={{fontSize: "16px", fontWeight: "500"}}>
                      {t("landing.convention.16")}
                    </span>
                  </li>
                  <li className="lx-tick" style={{animationDelay: "5s", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "8px", textAlign: "center", padding: "0 16px"}}>
                    <span aria-hidden="true" style={{width: "44px", height: "44px", borderRadius: "22px", background: "#FFFFFF", boxShadow: "0 4px 12px rgba(239,117,21,0.12)", display: "flex", alignItems: "center", justifyContent: "center"}}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#EF7515" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="2.500" />
                        <circle cx="5" cy="5" r="2" />
                        <circle cx="19" cy="5" r="2" />
                        <circle cx="5" cy="19" r="2" />
                        <circle cx="19" cy="19" r="2" />
                        <path d="M6.500 6.500l3.700 3.700M17.500 6.500l-3.700 3.700M6.500 17.500l3.700-3.700M17.500 17.500l-3.700-3.700" />
                      </svg>
                    </span>
                    <span style={{fontSize: "12px", fontWeight: "600", color: "#B5560B"}}>
                      {"UAR"}
                    </span>
                    <span style={{fontSize: "16px", fontWeight: "500"}}>
                      {t("landing.convention.17")}
                    </span>
                  </li>
                  <li className="lx-tick" style={{animationDelay: "7.5s", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "8px", textAlign: "center", padding: "0 16px"}}>
                    <span aria-hidden="true" style={{width: "44px", height: "44px", borderRadius: "22px", background: "#FFFFFF", boxShadow: "0 4px 12px rgba(239,117,21,0.12)", display: "flex", alignItems: "center", justifyContent: "center"}}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#EF7515" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 3v18M6 21h12M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z" />
                      </svg>
                    </span>
                    <span style={{fontSize: "12px", fontWeight: "600", color: "#B5560B"}}>
                      {t("landing.convention.18")}
                    </span>
                    <span style={{fontSize: "16px", fontWeight: "500"}}>
                      {t("landing.convention.19")}
                    </span>
                  </li>
                  <li className="lx-tick" style={{animationDelay: "10s", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "8px", textAlign: "center", padding: "0 16px"}}>
                    <span aria-hidden="true" style={{width: "44px", height: "44px", borderRadius: "22px", background: "#FFFFFF", boxShadow: "0 4px 12px rgba(239,117,21,0.12)", display: "flex", alignItems: "center", justifyContent: "center"}}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#EF7515" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="6" width="18" height="13" rx="2" />
                        <path d="M3 10h18M16 15h2" />
                      </svg>
                    </span>
                    <span style={{fontSize: "12px", fontWeight: "600", color: "#B5560B"}}>
                      {t("landing.convention.20")}
                    </span>
                    <span style={{fontSize: "16px", fontWeight: "500"}}>
                      {t("landing.convention.21")}
                    </span>
                  </li>
                  <li className="lx-tick" style={{animationDelay: "12.5s", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "8px", textAlign: "center", padding: "0 16px"}}>
                    <span aria-hidden="true" style={{width: "44px", height: "44px", borderRadius: "22px", background: "#FFFFFF", boxShadow: "0 4px 12px rgba(239,117,21,0.12)", display: "flex", alignItems: "center", justifyContent: "center"}}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#EF7515" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 3l8 3v6c0 4.500-3.200 7.800-8 9-4.800-1.200-8-4.500-8-9V6z" />
                        <path d="M9 12l2 2 4-4" />
                      </svg>
                    </span>
                    <span style={{fontSize: "12px", fontWeight: "600", color: "#B5560B"}}>
                      {t("landing.convention.22")}
                    </span>
                    <span style={{fontSize: "16px", fontWeight: "500"}}>
                      {t("landing.convention.23")}
                    </span>
                  </li>
                </ul>
                <div aria-hidden="true" style={{display: "flex", justifyContent: "center", alignItems: "center", gap: "6px"}}>
                  <span className="lx-pip" style={{animationDelay: "0s"}}></span>
                  <span className="lx-pip" style={{animationDelay: "2.5s"}}></span>
                  <span className="lx-pip" style={{animationDelay: "5s"}}></span>
                  <span className="lx-pip" style={{animationDelay: "7.5s"}}></span>
                  <span className="lx-pip" style={{animationDelay: "10s"}}></span>
                  <span className="lx-pip" style={{animationDelay: "12.5s"}}></span>
                </div>
                <div style={{fontSize: "12px", color: "#6B7378", textAlign: "center"}}>
                  {t("landing.convention.24")}
                </div>
              </div>
            </div>
            <ul style={{flex: "1 1 280px", maxWidth: "360px", minWidth: "0", listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "16px"}}>
              <li data-reveal="" className="lx-role lx-act" style={{"--act": "5s", "--d": "100ms", background: "#FFFFFF", border: "1px solid #EEEFF0", borderRadius: "22px", padding: "18px 20px", display: "flex", alignItems: "center", gap: "14px"} as CSSProperties}>
                <div aria-hidden="true" className="lx-conn lx-l"></div>
                <div aria-hidden="true" className="lx-ico" style={{width: "48px", height: "48px", borderRadius: "14px", background: "#FDEBD8", display: "flex", alignItems: "center", justifyContent: "center", flex: "none"}}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#B5560B" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="2.500" />
                    <circle cx="5" cy="5" r="2" />
                    <circle cx="19" cy="5" r="2" />
                    <circle cx="5" cy="19" r="2" />
                    <circle cx="19" cy="19" r="2" />
                    <path d="M6.500 6.500l3.700 3.700M17.500 6.500l-3.700 3.700M6.500 17.500l3.700-3.700M17.500 17.500l-3.700-3.700" />
                  </svg>
                </div>
                <div style={{display: "flex", flexDirection: "column", gap: "2px", minWidth: "0"}}>
                  <div style={{fontSize: "17px", fontWeight: "600"}}>
                    {"UAR"}
                  </div>
                  <div style={{fontSize: "14px", color: "#6B7378"}}>
                    {t("landing.convention.25")}
                  </div>
                </div>
              </li>
              <li data-reveal="" className="lx-role lx-act" style={{"--act": "7.5s", "--d": "200ms", background: "#FFFFFF", border: "1px solid #EEEFF0", borderRadius: "22px", padding: "18px 20px", display: "flex", alignItems: "center", gap: "14px"} as CSSProperties}>
                <div aria-hidden="true" className="lx-conn lx-l"></div>
                <div aria-hidden="true" className="lx-ico" style={{width: "48px", height: "48px", borderRadius: "14px", background: "#FDEBD8", display: "flex", alignItems: "center", justifyContent: "center", flex: "none"}}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#B5560B" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 3v18M6 21h12M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z" />
                  </svg>
                </div>
                <div style={{display: "flex", flexDirection: "column", gap: "2px", minWidth: "0"}}>
                  <div style={{fontSize: "17px", fontWeight: "600"}}>
                    {t("landing.convention.18")}
                  </div>
                  <div style={{fontSize: "14px", color: "#6B7378"}}>
                    {t("landing.convention.26")}
                  </div>
                </div>
              </li>
              <li data-reveal="" className="lx-role lx-act" style={{"--act": "12.5s", "--d": "300ms", background: "#FFFFFF", border: "1px solid #EEEFF0", borderRadius: "22px", padding: "18px 20px", display: "flex", alignItems: "center", gap: "14px"} as CSSProperties}>
                <div aria-hidden="true" className="lx-conn lx-l"></div>
                <div aria-hidden="true" className="lx-ico" style={{width: "48px", height: "48px", borderRadius: "14px", background: "#FDEBD8", display: "flex", alignItems: "center", justifyContent: "center", flex: "none"}}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#B5560B" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 3l8 3v6c0 4.500-3.200 7.800-8 9-4.800-1.200-8-4.500-8-9V6z" />
                    <path d="M9 12l2 2 4-4" />
                  </svg>
                </div>
                <div style={{display: "flex", flexDirection: "column", gap: "2px", minWidth: "0"}}>
                  <div style={{fontSize: "17px", fontWeight: "600"}}>
                    {t("landing.convention.22")}
                  </div>
                  <div style={{fontSize: "14px", color: "#6B7378"}}>
                    {t("landing.convention.27")}
                  </div>
                </div>
              </li>
            </ul>
          </div>
        </div>
      </section>
      <section id="fonctionnalites" style={{maxWidth: "1240px", margin: "0 auto", padding: "104px 24px", boxSizing: "border-box", display: "flex", flexDirection: "column", alignItems: "center", gap: "40px"}}>
        <div data-reveal="" style={{display: "flex", flexDirection: "column", alignItems: "center", gap: "20px", textAlign: "center"}}>
          <div style={{fontSize: "13px", fontWeight: "500", color: "#4A5257", background: "#FFFFFF", border: "1px solid #E1E3E4", borderRadius: "999px", padding: "6px 14px"}}>
            {t("landing.header.5")}
          </div>
          <h2 style={{margin: "0", fontSize: "46px", fontWeight: "600", lineHeight: "1.08", letterSpacing: "-0.025em"}}>
            {t("landing.features.1")}
            <br />
            <span style={{color: "#8E989E"}}>
              {t("landing.features.2")}
            </span>
          </h2>
        </div>
        <div data-reveal="" style={{width: "100%", background: "#F4F4F3", borderRadius: "30px", padding: "14px", boxSizing: "border-box", display: "flex", flexWrap: "wrap", gap: "14px"}}>
          <div role="tablist" aria-label="Fonctionnalités" style={{flex: "1 1 300px", minWidth: "0", display: "flex", flexDirection: "column", gap: "8px", padding: "4px"}}>
            <button role="tab" aria-selected={tab === 0} data-tab="0" className={tab === 0 ? "lx-ftab lx-on" : "lx-ftab"} onClick={() => pickTab(0)} type="button">
              <span aria-hidden="true" className="lx-ficon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#EF7515" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 7h11M11 3l4 4-4 4M20 17H9M13 13l-4 4 4 4" />
                </svg>
              </span>
              <span style={{flex: "1", minWidth: "0", display: "flex", flexDirection: "column", gap: "4px"}}>
                <span style={{fontSize: "18px", fontWeight: "600", color: "#39444A"}}>
                  {t("landing.features.3")}
                </span>
                <span style={{fontSize: "14px", lineHeight: "1.45", color: "#6B7378"}}>
                  {t("landing.features.4")}
                </span>
                <span hidden={manual || tab !== 0} style={{display: "contents"}}>
                  <span aria-hidden="true" className="lx-ftrack">
                    <span className="lx-frun"></span>
                  </span>
                </span>
              </span>
            </button>
            <button role="tab" aria-selected={tab === 1} data-tab="1" className={tab === 1 ? "lx-ftab lx-on" : "lx-ftab"} onClick={() => pickTab(1)} type="button">
              <span aria-hidden="true" className="lx-ficon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#EF7515" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="13" r="8" />
                  <path d="M12 9v4l2.500 2M10 2h4M12 2v3" />
                </svg>
              </span>
              <span style={{flex: "1", minWidth: "0", display: "flex", flexDirection: "column", gap: "4px"}}>
                <span style={{fontSize: "18px", fontWeight: "600", color: "#39444A"}}>
                  {t("landing.features.5")}
                </span>
                <span style={{fontSize: "14px", lineHeight: "1.45", color: "#6B7378"}}>
                  {t("landing.features.6")}
                </span>
                <span hidden={manual || tab !== 1} style={{display: "contents"}}>
                  <span aria-hidden="true" className="lx-ftrack">
                    <span className="lx-frun"></span>
                  </span>
                </span>
              </span>
            </button>
            <button role="tab" aria-selected={tab === 2} data-tab="2" className={tab === 2 ? "lx-ftab lx-on" : "lx-ftab"} onClick={() => pickTab(2)} type="button">
              <span aria-hidden="true" className="lx-ficon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#EF7515" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 3v18M5 8h14M7 8l-3 7h6zM17 8l-3 7h6z" />
                </svg>
              </span>
              <span style={{flex: "1", minWidth: "0", display: "flex", flexDirection: "column", gap: "4px"}}>
                <span style={{fontSize: "18px", fontWeight: "600", color: "#39444A"}}>
                  {t("landing.features.7")}
                </span>
                <span style={{fontSize: "14px", lineHeight: "1.45", color: "#6B7378"}}>
                  {t("landing.features.8")}
                </span>
                <span hidden={manual || tab !== 2} style={{display: "contents"}}>
                  <span aria-hidden="true" className="lx-ftrack">
                    <span className="lx-frun"></span>
                  </span>
                </span>
              </span>
            </button>
          </div>
          <div role="tabpanel" className="lx-fpanel" style={{flex: "2 1 520px", minWidth: "0", minHeight: "420px", position: "relative", overflow: "hidden", backgroundColor: "#FFFFFF", backgroundImage: "radial-gradient(#E4E7E9 1px, transparent 1px)", backgroundSize: "16px 16px", borderRadius: "22px", padding: "32px", boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "center"}}>
            <div aria-hidden="true" style={{position: "absolute", right: "-120px", top: "-120px", width: "360px", height: "360px", borderRadius: "50%", background: "radial-gradient(circle, rgba(239,117,21,0.14), transparent 65%)", pointerEvents: "none"}}></div>
            <div hidden={tab !== 0} style={{display: "contents"}}>
              <div className="lx-swap" role="img" aria-label={t("landing.features.9")} style={{position: "relative", width: "100%", maxWidth: "440px", background: "#FFFFFF", border: "1px solid #EEEFF0", borderRadius: "20px", padding: "22px 24px", boxSizing: "border-box", boxShadow: "0 24px 50px rgba(57,68,74,0.10)", display: "flex", flexDirection: "column", gap: "16px"}}>
                <div style={{display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px"}}>
                  <div style={{display: "flex", flexDirection: "column", gap: "2px"}}>
                    <div style={{fontSize: "15px", fontWeight: "600"}}>
                      {t("landing.hero.15")}
                    </div>
                    <div style={{fontSize: "12px", color: "#6B7378"}}>
                      {t("landing.features.10")}
                    </div>
                  </div>
                  <span style={{fontSize: "12px", fontWeight: "600", background: "#FDEBD8", color: "#8F430A", padding: "4px 10px", borderRadius: "12px"}}>
                    {t("landing.features.11")}
                  </span>
                </div>
                <div style={{display: "flex", flexDirection: "column"}}>
                  <div style={{display: "flex", gap: "14px"}}>
                    <div style={{display: "flex", flexDirection: "column", alignItems: "center", width: "12px", flex: "none"}}>
                      <div style={{width: "12px", height: "12px", borderRadius: "6px", background: "#39444A", marginTop: "4px"}}></div>
                      <div style={{flex: "1", width: "2px", background: "#ECEDEE", margin: "4px 0"}}></div>
                    </div>
                    <div style={{flex: "1", paddingBottom: "16px", display: "flex", justifyContent: "space-between", gap: "10px"}}>
                      <span style={{fontSize: "14px", fontWeight: "600"}}>
                        {t("landing.features.12")}
                      </span>
                      <span style={{fontSize: "12px", color: "#6B7378"}}>
                        {"08:55"}
                      </span>
                    </div>
                  </div>
                  <div style={{display: "flex", gap: "14px"}}>
                    <div style={{display: "flex", flexDirection: "column", alignItems: "center", width: "12px", flex: "none"}}>
                      <div style={{width: "12px", height: "12px", borderRadius: "6px", background: "#39444A", marginTop: "4px"}}></div>
                      <div style={{flex: "1", width: "2px", background: "#ECEDEE", margin: "4px 0"}}></div>
                    </div>
                    <div style={{flex: "1", paddingBottom: "16px", display: "flex", justifyContent: "space-between", gap: "10px"}}>
                      <span style={{fontSize: "14px", fontWeight: "600"}}>
                        {t("landing.convention.16")}
                      </span>
                      <span style={{fontSize: "12px", color: "#6B7378"}}>
                        {"08:57"}
                      </span>
                    </div>
                  </div>
                  <div style={{display: "flex", gap: "14px"}}>
                    <div style={{display: "flex", flexDirection: "column", alignItems: "center", width: "12px", flex: "none"}}>
                      <div style={{width: "12px", height: "12px", borderRadius: "6px", background: "#39444A", marginTop: "4px"}}></div>
                      <div style={{flex: "1", width: "2px", background: "#ECEDEE", margin: "4px 0"}}></div>
                    </div>
                    <div style={{flex: "1", paddingBottom: "16px", display: "flex", justifyContent: "space-between", gap: "10px"}}>
                      <span style={{fontSize: "14px", fontWeight: "600"}}>
                        {t("landing.features.13")}
                      </span>
                      <span style={{fontSize: "12px", color: "#6B7378"}}>
                        {"09:00"}
                      </span>
                    </div>
                  </div>
                  <div style={{display: "flex", gap: "14px"}}>
                    <div style={{width: "12px", flex: "none"}}>
                      <div className="lx-pulse" style={{width: "12px", height: "12px", borderRadius: "6px", background: "#EF7515", marginTop: "4px"}}></div>
                    </div>
                    <div style={{flex: "1", display: "flex", justifyContent: "space-between", gap: "10px"}}>
                      <span style={{fontSize: "14px", fontWeight: "600"}}>
                        {t("landing.hero.17")}
                      </span>
                      <span style={{fontSize: "12px", color: "#B5560B"}}>
                        {t("landing.hero.18")}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div hidden={tab !== 1} style={{display: "contents"}}>
              <div className="lx-swap" role="img" aria-label={t("landing.features.14")} style={{position: "relative", width: "100%", maxWidth: "440px", display: "flex", flexDirection: "column", gap: "12px"}}>
                <div style={{background: "#FFFFFF", border: "1px solid #EEEFF0", borderRadius: "20px", padding: "22px 24px", boxShadow: "0 24px 50px rgba(57,68,74,0.10)", display: "flex", flexDirection: "column", gap: "16px"}}>
                  <div style={{display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: "12px"}}>
                    <div style={{display: "flex", flexDirection: "column", gap: "2px"}}>
                      <div style={{fontSize: "26px", fontWeight: "700", letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums"}}>
                        {t("landing.features.15")}
                      </div>
                      <div style={{fontSize: "12px", color: "#6B7378"}}>
                        {t("landing.features.16")}
                      </div>
                    </div>
                    <span style={{fontSize: "12px", fontWeight: "600", background: "#FDEBD8", color: "#8F430A", padding: "4px 10px", borderRadius: "12px"}}>
                      {t("landing.hero.14")}
                    </span>
                  </div>
                  <div aria-hidden="true" style={{display: "grid", gridTemplateColumns: "repeat(10, minmax(0, 1fr))", gap: "4px"}}>
                    <div style={{height: "28px", borderRadius: "6px", background: "#F0F1F2", overflow: "hidden"}}>
                      <div className="lx-cellg" style={{"--d": "150ms", height: "28px", background: "#EF7515"} as CSSProperties}></div>
                    </div>
                    <div style={{height: "28px", borderRadius: "6px", background: "#F0F1F2", overflow: "hidden"}}>
                      <div className="lx-cellg" style={{"--d": "300ms", height: "28px", background: "#EF7515"} as CSSProperties}></div>
                    </div>
                    <div style={{height: "28px", borderRadius: "6px", background: "#F0F1F2", overflow: "hidden"}}>
                      <div className="lx-cellg" style={{"--d": "450ms", height: "28px", background: "#EF7515"} as CSSProperties}></div>
                    </div>
                    <div style={{height: "28px", borderRadius: "6px", background: "#F0F1F2", overflow: "hidden"}}>
                      <div className="lx-cellg" style={{"--d": "600ms", height: "28px", background: "#EF7515"} as CSSProperties}></div>
                    </div>
                    <div style={{height: "28px", borderRadius: "6px", background: "#F0F1F2"}}></div>
                    <div style={{height: "28px", borderRadius: "6px", background: "#F0F1F2"}}></div>
                    <div style={{height: "28px", borderRadius: "6px", background: "#F0F1F2"}}></div>
                    <div style={{height: "28px", borderRadius: "6px", background: "#F0F1F2"}}></div>
                    <div style={{height: "28px", borderRadius: "6px", background: "#F0F1F2"}}></div>
                    <div style={{height: "28px", borderRadius: "6px", background: "#F0F1F2"}}></div>
                  </div>
                  <div style={{display: "flex", justifyContent: "space-between", fontSize: "12px", color: "#6B7378"}}>
                    <span>
                      {t("landing.features.17")}
                    </span>
                    <span>
                      {t("landing.features.18")}
                    </span>
                  </div>
                </div>
                <div style={{background: "#FFFFFF", border: "1px solid #F1C9C3", borderRadius: "16px", padding: "14px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", boxShadow: "0 12px 26px rgba(57,68,74,0.06)", margin: "0 18px"}}>
                  <span style={{fontSize: "16px", fontWeight: "700", fontVariantNumeric: "tabular-nums"}}>
                    {t("landing.features.19")}
                  </span>
                  <span style={{fontSize: "12px", fontWeight: "600", background: "#FBE3E0", color: "#8A1F14", padding: "4px 10px", borderRadius: "12px"}}>
                    {t("landing.features.20")}
                  </span>
                </div>
              </div>
            </div>
            <div hidden={tab !== 2} style={{display: "contents"}}>
              <div className="lx-swap" style={{position: "relative", width: "100%", maxWidth: "460px", display: "flex", flexDirection: "column", gap: "12px"}}>
                <div className="lx-ctab-box" style={{background: "#FFFFFF", border: "1px solid #EEEFF0", borderRadius: "20px", padding: "10px 8px", boxShadow: "0 24px 50px rgba(57,68,74,0.10)", overflowX: "auto"}}>
                  <table className="lx-ctab" style={{width: "100%", borderCollapse: "collapse", fontSize: "14px", fontVariantNumeric: "tabular-nums"}}>
                    <thead>
                      <tr>
                        <th scope="col" style={{textAlign: "left", padding: "12px 14px", fontSize: "12px", fontWeight: "600", color: "#6B7378", borderBottom: "1px solid #F0F1F2"}}>
                          <span className="lx-lgl">
                            {t("landing.features.21")}
                          </span>
                          <span className="lx-sml" aria-hidden="true">
                            {t("landing.features.22")}
                          </span>
                        </th>
                        <th scope="col" style={{textAlign: "right", padding: "12px 14px", fontSize: "12px", fontWeight: "600", color: "#6B7378", borderBottom: "1px solid #F0F1F2"}}>
                          {t("landing.features.23")}
                        </th>
                        <th scope="col" style={{textAlign: "right", padding: "12px 14px", fontSize: "12px", fontWeight: "600", color: "#6B7378", borderBottom: "1px solid #F0F1F2"}}>
                          {t("landing.features.24")}
                        </th>
                        <th scope="col" style={{textAlign: "right", padding: "12px 14px", fontSize: "12px", fontWeight: "600", color: "#6B7378", borderBottom: "1px solid #F0F1F2"}}>
                          {t("landing.features.25")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th scope="row" style={{textAlign: "left", padding: "12px 14px", fontWeight: "600", borderBottom: "1px solid #F0F1F2"}}>
                          {"A"}
                        </th>
                        <td style={{textAlign: "right", padding: "12px 14px", borderBottom: "1px solid #F0F1F2"}}>
                          {t("landing.features.26")}
                        </td>
                        <td style={{textAlign: "right", padding: "12px 14px", borderBottom: "1px solid #F0F1F2"}}>
                          {t("landing.features.27")}
                        </td>
                        <td style={{textAlign: "right", padding: "12px 14px", fontWeight: "700", color: "#14573A", borderBottom: "1px solid #F0F1F2"}}>
                          {t("landing.features.28")}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" style={{textAlign: "left", padding: "12px 14px", fontWeight: "600", borderBottom: "1px solid #F0F1F2"}}>
                          {"B"}
                        </th>
                        <td style={{textAlign: "right", padding: "12px 14px", borderBottom: "1px solid #F0F1F2"}}>
                          {t("landing.features.29")}
                        </td>
                        <td style={{textAlign: "right", padding: "12px 14px", borderBottom: "1px solid #F0F1F2"}}>
                          {t("landing.features.30")}
                        </td>
                        <td style={{textAlign: "right", padding: "12px 14px", fontWeight: "700", color: "#8A1F14", borderBottom: "1px solid #F0F1F2"}}>
                          {t("landing.features.31")}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" style={{textAlign: "left", padding: "12px 14px", fontWeight: "600"}}>
                          {"C"}
                        </th>
                        <td style={{textAlign: "right", padding: "12px 14px"}}>
                          {t("landing.features.32")}
                        </td>
                        <td style={{textAlign: "right", padding: "12px 14px"}}>
                          {t("landing.features.33")}
                        </td>
                        <td style={{textAlign: "right", padding: "12px 14px", fontWeight: "700", color: "#8A1F14"}}>
                          {t("landing.features.34")}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <div style={{alignSelf: "center", display: "inline-flex", alignItems: "center", gap: "10px", background: "#39444A", color: "#FFFFFF", borderRadius: "999px", padding: "10px 18px", boxShadow: "0 12px 26px rgba(57,68,74,0.18)"}}>
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#F59A4A" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  <span style={{fontSize: "13px", fontWeight: "600"}}>
                    {t("landing.features.35")}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section aria-label={t("landing.figures.1")} style={{padding: "0 24px"}}>
        <div data-reveal="" style={{position: "relative", overflow: "hidden", maxWidth: "1192px", margin: "0 auto", background: "#39444A", color: "#FFFFFF", borderRadius: "28px", padding: "44px 44px 132px", boxSizing: "border-box", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "28px 40px"}}>
          <div style={{display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: "6px"}}>
            <div style={{fontSize: "56px", fontWeight: "700", letterSpacing: "-0.03em", lineHeight: "1", fontVariantNumeric: "tabular-nums"}}>
              {"13"}
            </div>
            <div style={{fontSize: "15px", color: "#CDD4D8"}}>
              {t("landing.figures.2")}
            </div>
          </div>
          <div style={{display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: "6px"}}>
            <div style={{fontSize: "56px", fontWeight: "700", letterSpacing: "-0.03em", lineHeight: "1", color: "#F59A4A", fontVariantNumeric: "tabular-nums"}}>
              {"10"}
              {' '}
              <span style={{fontSize: "26px", letterSpacing: "0"}}>
                {t("landing.figures.3")}
              </span>
            </div>
            <div style={{fontSize: "15px", color: "#CDD4D8"}}>
              {t("landing.figures.4")}
            </div>
          </div>
          <div style={{display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: "6px"}}>
            <div style={{fontSize: "56px", fontWeight: "700", letterSpacing: "-0.03em", lineHeight: "1", fontVariantNumeric: "tabular-nums"}}>
              {"4"}
              {' '}
              <span style={{fontSize: "26px", letterSpacing: "0"}}>
                {t("landing.figures.5")}
              </span>
            </div>
            <div style={{fontSize: "15px", color: "#CDD4D8"}}>
              {t("landing.figures.6")}
            </div>
          </div>
          <div aria-hidden="true" style={{position: "absolute", left: "0", right: "0", bottom: "0", height: "92px", pointerEvents: "none"}}>
            <div style={{position: "absolute", left: "0", right: "0", bottom: "0", height: "74px", background: "#323B40"}}></div>
            <div style={{position: "absolute", left: "0", right: "0", bottom: "36px", borderTop: "3px dashed #5E6A72"}}></div>
            <div className="lx-drive2" style={{left: "62%", bottom: "44px"}}>
              <svg width="88" height="32" viewBox="0 0 100 36" style={{display: "block", transform: "scaleX(-1)"}}>
                <path d="M4 28 V20 Q4 16 10 15 L24 13 Q33 4 47 4 H60 Q73 4 82 13 L90 14 Q97 16 97 22 V28 Q97 30 95 30 H6 Q4 30 4 28 Z" fill="#CDD4D8" />
                <path d="M33 13 Q40 7 48 7 H52 V13 Z" fill="#323B40" />
                <path d="M56 7 H60 Q69 7 75 13 H56 Z" fill="#323B40" />
                <rect x="90" y="18" width="6" height="4" rx="1.5" fill="#FFE2A8" />
                <circle cx="24" cy="30" r="6.5" fill="#1F2528" />
                <circle cx="24" cy="30" r="2.6" fill="#8E989E" />
                <circle cx="76" cy="30" r="6.5" fill="#1F2528" />
                <circle cx="76" cy="30" r="2.6" fill="#8E989E" />
              </svg>
            </div>
            <div className="lx-drive" style={{left: "18%", bottom: "6px"}}>
              <svg width="96" height="35" viewBox="0 0 100 36" style={{display: "block"}}>
                <path d="M4 28 V20 Q4 16 10 15 L24 13 Q33 4 47 4 H60 Q73 4 82 13 L90 14 Q97 16 97 22 V28 Q97 30 95 30 H6 Q4 30 4 28 Z" fill="#EF7515" />
                <path d="M33 13 Q40 7 48 7 H52 V13 Z" fill="#323B40" />
                <path d="M56 7 H60 Q69 7 75 13 H56 Z" fill="#323B40" />
                <rect x="90" y="18" width="6" height="4" rx="1.5" fill="#FFE2A8" />
                <circle cx="24" cy="30" r="6.5" fill="#1F2528" />
                <circle cx="24" cy="30" r="2.6" fill="#CDD4D8" />
                <circle cx="76" cy="30" r="6.5" fill="#1F2528" />
                <circle cx="76" cy="30" r="2.6" fill="#CDD4D8" />
              </svg>
            </div>
          </div>
        </div>
      </section>
      <section id="documents" style={{position: "relative", overflow: "hidden", background: "#FFFFFF"}}>
        <div aria-hidden="true" style={{position: "absolute", left: "-160px", top: "40px", width: "520px", height: "520px", borderRadius: "50%", pointerEvents: "none", background: "radial-gradient(circle, rgba(239,117,21,0.10), transparent 65%)"}}></div>
        <div aria-hidden="true" style={{position: "absolute", right: "-200px", bottom: "-120px", width: "600px", height: "600px", borderRadius: "50%", pointerEvents: "none", background: "radial-gradient(circle, rgba(57,68,74,0.07), transparent 65%)"}}></div>
        <div style={{position: "relative", maxWidth: "1240px", margin: "0 auto", padding: "104px 24px 56px", boxSizing: "border-box", display: "flex", flexDirection: "column", alignItems: "center", gap: "40px"}}>
          <div data-reveal="" style={{display: "flex", flexDirection: "column", alignItems: "center", gap: "20px", textAlign: "center"}}>
            <div style={{fontSize: "13px", fontWeight: "500", color: "#4A5257", background: "#FFFFFF", border: "1px solid #E1E3E4", borderRadius: "999px", padding: "6px 14px"}}>
              {t("landing.header.6")}
            </div>
            <h2 style={{margin: "0", fontSize: "46px", fontWeight: "600", lineHeight: "1.08", letterSpacing: "-0.025em"}}>
              {t("landing.docs.1")}
              <br />
              <span style={{color: "#8E989E"}}>
                {t("landing.docs.2")}
              </span>
            </h2>
          </div>
          <ul style={{listStyle: "none", margin: "0 auto", padding: "0", width: "100%", maxWidth: "880px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(250px, 100%), 1fr))", gap: "20px"}}>
            <li data-reveal="" style={{"--d": "90ms"} as CSSProperties}>
              <div className="lx-doc2">
                <span aria-hidden="true" className="lx-sheets" style={{background: "#FCEEEC"}}>
                  <span className="lx-sheet lx-s3"></span>
                  <span className="lx-sheet lx-s2"></span>
                  <span className="lx-sheet lx-s1" style={{display: "flex", flexDirection: "column", gap: "6px", padding: "14px"}}>
                    <span style={{alignSelf: "center", width: "56%", height: "8px", borderRadius: "4px", background: "#D9473A"}}></span>
                    <span style={{alignSelf: "center", width: "36%", height: "5px", borderRadius: "3px", background: "#F0C9C4", marginBottom: "4px"}}></span>
                    <span style={{display: "grid", gridTemplateColumns: "2fr 1fr", gap: "4px"}}>
                      <span style={{height: "8px", borderRadius: "2px", background: "#FBE3E0"}}></span>
                      <span style={{height: "8px", borderRadius: "2px", background: "#FBE3E0"}}></span>
                      <span style={{height: "8px", borderRadius: "2px", background: "#F2F0EE"}}></span>
                      <span style={{height: "8px", borderRadius: "2px", background: "#F2F0EE"}}></span>
                      <span style={{height: "8px", borderRadius: "2px", background: "#F2F0EE"}}></span>
                      <span style={{height: "8px", borderRadius: "2px", background: "#F2F0EE"}}></span>
                    </span>
                    <span style={{display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginTop: "4px"}}>
                      <span style={{width: "40%", height: "5px", borderRadius: "3px", background: "#E6E3DF"}}></span>
                      <span style={{width: "24px", height: "24px", borderRadius: "50%", border: "2px solid #D9473A", boxSizing: "border-box", opacity: "0.7"}}></span>
                    </span>
                  </span>
                </span>
                <span style={{display: "flex", alignItems: "center", gap: "12px"}}>
                  <span style={{flex: "1", minWidth: "0", display: "flex", flexDirection: "column", gap: "6px"}}>
                    <span style={{fontSize: "16px", fontWeight: "600", lineHeight: "1.3"}}>
                      {t("landing.docs.3")}
                    </span>
                    <span style={{alignSelf: "flex-start", fontSize: "11px", fontWeight: "700", background: "#FBE3E0", color: "#8A1F14", padding: "3px 8px", borderRadius: "7px"}}>
                      {"PDF"}
                    </span>
                  </span>
                </span>
              </div>
            </li>
            <li data-reveal="" style={{"--d": "180ms"} as CSSProperties}>
              <div className="lx-doc2">
                <span aria-hidden="true" className="lx-sheets" style={{background: "#EDF2FA"}}>
                  <span className="lx-sheet lx-s3"></span>
                  <span className="lx-sheet lx-s2"></span>
                  <span className="lx-sheet lx-s1" style={{display: "flex", flexDirection: "column", gap: "7px", padding: "14px"}}>
                    <span style={{width: "62%", height: "8px", borderRadius: "4px", background: "#2F62B8"}}></span>
                    <span style={{width: "100%", height: "5px", borderRadius: "3px", background: "#E6E3DF"}}></span>
                    <span style={{width: "92%", height: "5px", borderRadius: "3px", background: "#E6E3DF"}}></span>
                    <span style={{width: "96%", height: "5px", borderRadius: "3px", background: "#E6E3DF"}}></span>
                    <span style={{height: "30px", borderRadius: "4px", background: "#DCE7FA", margin: "2px 0"}}></span>
                    <span style={{width: "88%", height: "5px", borderRadius: "3px", background: "#E6E3DF"}}></span>
                    <span style={{width: "70%", height: "5px", borderRadius: "3px", background: "#E6E3DF"}}></span>
                  </span>
                </span>
                <span style={{display: "flex", alignItems: "center", gap: "12px"}}>
                  <span style={{flex: "1", minWidth: "0", display: "flex", flexDirection: "column", gap: "6px"}}>
                    <span style={{fontSize: "16px", fontWeight: "600", lineHeight: "1.3"}}>
                      {t("landing.docs.4")}
                    </span>
                    <span style={{alignSelf: "flex-start", fontSize: "11px", fontWeight: "700", background: "#E4ECF8", color: "#1E4687", padding: "3px 8px", borderRadius: "7px"}}>
                      {"DOCX"}
                    </span>
                  </span>
                </span>
              </div>
            </li>
            <li data-reveal="" style={{"--d": "270ms"} as CSSProperties}>
              <div className="lx-doc2">
                <span aria-hidden="true" className="lx-sheets" style={{background: "#EAF5EF"}}>
                  <span className="lx-sheet lx-s3"></span>
                  <span className="lx-sheet lx-s2"></span>
                  <span className="lx-sheet lx-s1" style={{display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gridAutoRows: "16px", gap: "4px", padding: "12px", alignContent: "start"}}>
                    <span style={{borderRadius: "3px", background: "#2E8B57"}}></span>
                    <span style={{borderRadius: "3px", background: "#2E8B57"}}></span>
                    <span style={{borderRadius: "3px", background: "#2E8B57"}}></span>
                    <span style={{borderRadius: "3px", background: "#E3F1E9"}}></span>
                    <span style={{borderRadius: "3px", background: "#F2F0EE"}}></span>
                    <span style={{borderRadius: "3px", background: "#F2F0EE"}}></span>
                    <span style={{borderRadius: "3px", background: "#E3F1E9"}}></span>
                    <span style={{borderRadius: "3px", background: "#F2F0EE"}}></span>
                    <span style={{borderRadius: "3px", background: "#F2F0EE"}}></span>
                    <span style={{borderRadius: "3px", background: "#E3F1E9"}}></span>
                    <span style={{borderRadius: "3px", background: "#F2F0EE"}}></span>
                    <span style={{borderRadius: "3px", background: "#F2F0EE"}}></span>
                    <span style={{borderRadius: "3px", background: "#E3F1E9"}}></span>
                    <span style={{borderRadius: "3px", background: "#F2F0EE"}}></span>
                    <span style={{borderRadius: "3px", background: "#F2F0EE"}}></span>
                  </span>
                </span>
                <span style={{display: "flex", alignItems: "center", gap: "12px"}}>
                  <span style={{flex: "1", minWidth: "0", display: "flex", flexDirection: "column", gap: "6px"}}>
                    <span style={{fontSize: "16px", fontWeight: "600", lineHeight: "1.3"}}>
                      {t("landing.docs.5")}
                    </span>
                    <span style={{alignSelf: "flex-start", fontSize: "11px", fontWeight: "700", background: "#DDF1E6", color: "#14573A", padding: "3px 8px", borderRadius: "7px"}}>
                      {"CSV"}
                    </span>
                  </span>
                </span>
              </div>
            </li>
          </ul>
        </div>
      </section>
      <section id="contact" style={{maxWidth: "1240px", margin: "0 auto", padding: "48px 24px 104px", boxSizing: "border-box"}}>
        <div data-reveal="" style={{background: "#F4F4F3", borderRadius: "28px", padding: "40px", boxSizing: "border-box", display: "flex", flexWrap: "wrap", gap: "32px 56px", alignItems: "center"}}>
          <div style={{flex: "1 1 340px", minWidth: "0", display: "flex", flexDirection: "column", gap: "22px"}}>
            <div style={{alignSelf: "flex-start", fontSize: "13px", fontWeight: "500", color: "#4A5257", background: "#FFFFFF", border: "1px solid #E1E3E4", borderRadius: "999px", padding: "6px 14px"}}>
              {t("landing.header.7")}
            </div>
            <h2 style={{margin: "0", fontSize: "40px", fontWeight: "600", lineHeight: "1.08", letterSpacing: "-0.025em"}}>
              {t("landing.contact.1")}
              <br />
              <span style={{color: "#8E989E"}}>
                {t("landing.contact.2")}
              </span>
            </h2>
            <p style={{margin: "0", fontSize: "16px", color: "#4A5257"}}>
              {t("landing.contact.3")}
            </p>
            <div aria-hidden="true" className="lx-chat" style={{background: "#FFFFFF", borderRadius: "22px", padding: "16px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: "12px", boxShadow: "0 12px 30px rgba(20,24,26,0.06)", maxWidth: "440px"}}>
              <div style={{display: "flex", alignItems: "center", gap: "10px", paddingBottom: "12px", borderBottom: "1px solid #F0F0EF"}}>
                <span style={{width: "34px", height: "34px", flex: "none", borderRadius: "50%", background: "#EF7515", color: "#FFFFFF", fontSize: "13px", fontWeight: "700", display: "flex", alignItems: "center", justifyContent: "center"}}>
                  {"IP"}
                </span>
                <span style={{flex: "1", minWidth: "0", display: "flex", flexDirection: "column"}}>
                  <span style={{fontSize: "14px", fontWeight: "600"}}>
                    {t("landing.contact.4")}
                  </span>
                  <span style={{display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "#6B7378"}}>
                    <span style={{position: "relative", width: "7px", height: "7px"}}>
                      <span className="lx-breathe" style={{position: "absolute", inset: "0", borderRadius: "4px", background: "#2E8B57"}}></span>
                      <span style={{position: "absolute", inset: "0", borderRadius: "4px", background: "#2E8B57"}}></span>
                    </span>
                    {t("landing.contact.5")}
                  </span>
                </span>
              </div>
              <div className="lx-m1" style={{alignSelf: "flex-end", maxWidth: "78%", background: "#39444A", color: "#FFFFFF", fontSize: "14px", lineHeight: "1.45", padding: "10px 14px", borderRadius: "16px 16px 4px 16px"}}>
                {t("landing.contact.6")}
              </div>
              <div className="lx-m2" style={{alignSelf: "flex-start", maxWidth: "78%", background: "#FDF1E6", color: "#39444A", fontSize: "14px", lineHeight: "1.45", padding: "10px 14px", borderRadius: "16px 16px 16px 4px"}}>
                {t("landing.contact.7")}
              </div>
              <div className="lx-typing" style={{alignSelf: "flex-start", display: "inline-flex", gap: "4px", background: "#F4F4F3", padding: "12px 14px", borderRadius: "16px 16px 16px 4px"}}>
                <span></span>
                <span></span>
                <span></span>
              </div>
            </div>
          </div>
          <form style={{flex: "1 1 420px", minWidth: "0", background: "#FFFFFF", borderRadius: "22px", padding: "28px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: "16px", boxShadow: "0 12px 30px rgba(20,24,26,0.08)"}} onSubmit={submitContact}>
            <div style={{display: "flex", gap: "14px", flexWrap: "wrap"}}>
              <div style={{flex: "1 1 180px", minWidth: "0", display: "flex", flexDirection: "column", gap: "6px"}}>
                <label htmlFor="c-nom" style={{fontSize: "13px", fontWeight: "600"}}>
                  {t("landing.contact.8")}
                </label>
                <input id="c-nom" type="text" style={{height: "46px", border: "1px solid #DDE0E2", borderRadius: "12px", padding: "0 14px", fontFamily: "inherit", fontSize: "15px", background: "#FAFAFA", boxSizing: "border-box"}} name="name" autoComplete="name" required maxLength={120} value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} />
              </div>
              <div style={{flex: "1 1 180px", minWidth: "0", display: "flex", flexDirection: "column", gap: "6px"}}>
                <label htmlFor="c-cie" style={{fontSize: "13px", fontWeight: "600"}}>
                  {t("landing.features.21")}
                </label>
                <input id="c-cie" type="text" style={{height: "46px", border: "1px solid #DDE0E2", borderRadius: "12px", padding: "0 14px", fontFamily: "inherit", fontSize: "15px", background: "#FAFAFA", boxSizing: "border-box"}} name="company" autoComplete="organization" maxLength={120} value={contact.company} onChange={(e) => setContact({ ...contact, company: e.target.value })} />
              </div>
            </div>
            <div style={{display: "flex", flexDirection: "column", gap: "6px"}}>
              <label htmlFor="c-mail" style={{fontSize: "13px", fontWeight: "600"}}>
                {t("landing.contact.9")}
              </label>
              <input id="c-mail" type="email" placeholder={t("landing.contact.10")} style={{height: "46px", border: "1px solid #DDE0E2", borderRadius: "12px", padding: "0 14px", fontFamily: "inherit", fontSize: "15px", background: "#FAFAFA", boxSizing: "border-box"}} name="email" autoComplete="email" required maxLength={160} value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} dir="ltr" />
            </div>
            <div style={{display: "flex", flexDirection: "column", gap: "6px"}}>
              <label htmlFor="c-msg" style={{fontSize: "13px", fontWeight: "600"}}>
                {t("landing.contact.11")}
              </label>
              <textarea id="c-msg" rows={4} style={{border: "1px solid #DDE0E2", borderRadius: "12px", padding: "12px 14px", fontFamily: "inherit", fontSize: "15px", background: "#FAFAFA", resize: "vertical", boxSizing: "border-box"}} name="message" autoComplete="off" required maxLength={1500} value={contact.message} onChange={(e) => setContact({ ...contact, message: e.target.value })} />
            </div>
            {/* Piège à robots : invisible et hors du parcours clavier ; un humain le laisse vide. */}
            <div className="lx-contact-trap" aria-hidden="true">
              <input type="text" name="website" tabIndex={-1} autoComplete="off" value={contact.website} onChange={(e) => setContact({ ...contact, website: e.target.value })} />
            </div>
            <button className="lx-btn lx-btn-p" style={{alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: "8px", height: "48px", padding: "0 24px", border: "none", background: "#EF7515", color: "#FFFFFF", borderRadius: "24px", fontFamily: "inherit", fontSize: "15px", fontWeight: "600", cursor: sending ? "progress" : "pointer", opacity: sending ? 0.75 : 1}} type="submit" disabled={sending} aria-busy={sending}>
              {sending ? t('landing.contact.sending') : t("landing.contact.12")}
            </button>
            {sendState === 'sent' ? (
              <div className="lx-contact-msg lx-contact-ok" role="status">
                <strong>{t('landing.contact.sent.title')}</strong>
                <p className="lx-contact-note">{t('landing.contact.sent.text')}</p>
              </div>
            ) : null}
            {sendState === 'tooMany' || sendState === 'invalid' || sendState === 'failed' ? (
              <div className="lx-contact-msg lx-contact-err" role="alert">
                {sendState === 'tooMany' ? (
                  <p className="lx-contact-note">{t('landing.contact.error.tooMany')}</p>
                ) : sendState === 'invalid' ? (
                  <p className="lx-contact-note">{t('landing.contact.error.invalid')}</p>
                ) : (
                  <p className="lx-contact-note">
                    {t('landing.contact.error.failed')}{' '}
                    <a href={`mailto:${CONTACT.email}`} dir="ltr">
                      {CONTACT.email}
                    </a>
                  </p>
                )}
              </div>
            ) : null}
          </form>
        </div>
      </section>
      {/* (IDA Place) Hauteur proportionnelle à la largeur (au moins 280 px) : au-delà de 1 440 px de large, le dessin
          s'agrandit en entier au lieu d'être rogné par le haut (sommets des monuments, nuages) ; en dessous, il garde
          280 px et ses côtés sont rognés comme dans la maquette (`slice`). Voir `.lx-sky svg` dans landing.css. */}
      <div aria-hidden="true" className="lx-sky" style={{lineHeight: "0", background: "#FFFFFF"}}>
        <svg viewBox="0 0 1440 280" preserveAspectRatio="xMidYMax slice" style={{display: "block", width: "100%", height: "auto", aspectRatio: "1440 / 280", minHeight: "280px"}}>
          <path d="M0 222 Q 240 176 480 206 T 960 196 T 1440 182 V320 H0 Z" fill="#EEF0F1" />
          <g className="lx-cloud" style={{"--cd": "70s", "--cy": "0px"} as CSSProperties}>
            <path d="M180 70 a16 16 0 0 1 30 -6 a20 20 0 0 1 38 4 a13 13 0 0 1 2 26 h-66 a12 12 0 0 1 -4 -24 z" fill="#F1F3F4" />
          </g>
          <g className="lx-cloud" style={{"--cd": "95s", "--cy": "0px", animationDelay: "-40s"} as CSSProperties}>
            <path d="M760 44 a14 14 0 0 1 26 -5 a17 17 0 0 1 32 3 a11 11 0 0 1 2 22 h-56 a10 10 0 0 1 -4 -20 z" fill="#F1F3F4" />
          </g>
          <g className="lx-cloud" style={{"--cd": "110s", animationDelay: "-20s"} as CSSProperties}>
            <path d="M420 30 a12 12 0 0 1 22 -4 a15 15 0 0 1 28 3 a10 10 0 0 1 2 19 h-48 a9 9 0 0 1 -4 -18 z" fill="#EEF1F2" />
          </g>
          <g className="lx-cloud" style={{"--cd": "80s", animationDelay: "-60s"} as CSSProperties}>
            <path d="M1080 62 a18 18 0 0 1 34 -7 a22 22 0 0 1 42 4 a14 14 0 0 1 2 28 h-74 a13 13 0 0 1 -4 -25 z" fill="#F3F5F6" />
          </g>
          <g className="lx-cloud" style={{"--cd": "130s", animationDelay: "-85s"} as CSSProperties}>
            <path d="M600 86 a10 10 0 0 1 18 -3 a12 12 0 0 1 22 2 a8 8 0 0 1 2 16 h-38 a7 7 0 0 1 -4 -15 z" fill="#EEF1F2" />
          </g>
          <g className="lx-cloud" style={{"--cd": "100s", animationDelay: "-10s"} as CSSProperties}>
            <path d="M40 40 a14 14 0 0 1 26 -5 a18 18 0 0 1 34 3 a11 11 0 0 1 2 22 h-60 a10 10 0 0 1 -4 -20 z" fill="#F1F3F4" />
          </g>
          <g className="lx-cloud" style={{"--cd": "120s", animationDelay: "-100s"} as CSSProperties}>
            <path d="M1320 30 a12 12 0 0 1 22 -4 a14 14 0 0 1 26 3 a9 9 0 0 1 2 18 h-46 a8 8 0 0 1 -4 -17 z" fill="#EEF1F2" />
          </g>
          <g className="lx-bird" style={{"--bd": "18s", animationDelay: "-0s"} as CSSProperties}>
            <g className="lx-wing">
              <path d="M486 58 q8 -9 16 0 q8 -9 16 0" fill="none" stroke="#A9B2B7" strokeWidth="2.2" strokeLinecap="round" />
            </g>
          </g>
          <g className="lx-bird" style={{"--bd": "23s", animationDelay: "-6s"} as CSSProperties}>
            <g className="lx-wing">
              <path d="M526 40 q6 -7 12 0 q6 -7 12 0" fill="none" stroke="#A9B2B7" strokeWidth="2.2" strokeLinecap="round" />
            </g>
          </g>
          <g className="lx-bird" style={{"--bd": "28s", animationDelay: "-12s"} as CSSProperties}>
            <g className="lx-wing">
              <path d="M1300 76 q7 -8 14 0 q7 -8 14 0" fill="none" stroke="#A9B2B7" strokeWidth="2.2" strokeLinecap="round" />
            </g>
          </g>
          <g fill="#CDD3D6">
            <rect x="336" y="222" width="34" height="56" />
            <rect x="366" y="206" width="30" height="72" />
            <rect x="392" y="216" width="36" height="62" />
            <rect x="424" y="198" width="28" height="80" />
            <rect x="448" y="212" width="34" height="66" />
            <rect x="478" y="204" width="30" height="74" />
            <rect x="504" y="222" width="40" height="56" />
            <rect x="904" y="214" width="40" height="64" />
            <rect x="940" y="198" width="30" height="80" />
            <rect x="966" y="220" width="44" height="58" />
            <rect x="1278" y="204" width="40" height="74" />
            <rect x="1314" y="222" width="52" height="56" />
            <rect x="1362" y="196" width="34" height="82" />
            <rect x="1392" y="214" width="48" height="64" />
          </g>
          <g className="lx-rise lx-r1">
            <rect x="14" y="238" width="44" height="40" fill="#D3C09F" />
            <rect x="268" y="244" width="26" height="34" fill="#D3C09F" />
            <rect x="54" y="200" width="216" height="78" fill="#FFE9B7" />
            <rect x="48" y="194" width="228" height="8" fill="#D3C09F" />
            <rect x="54" y="202" width="216" height="6" fill="#EAD5A4" />
            <rect x="114" y="166" width="96" height="30" fill="#FFE9B7" />
            <path d="M100 196 L114 166 V196 Z" fill="#EAD5A4" />
            <path d="M224 196 L210 166 V196 Z" fill="#EAD5A4" />
            <rect x="108" y="162" width="108" height="6" fill="#D3C09F" />
            <path d="M110 164 C110 118, 150 100, 162 96 C174 100, 214 118, 214 164 Z" fill="#FFE9B7" />
            <g fill="none" stroke="#D3C09F" strokeWidth="1.6">
              <path d="M162 98 V162" />
              <path d="M150 102 C134 118, 128 140, 128 162" />
              <path d="M174 102 C190 118, 196 140, 196 162" />
              <path d="M140 108 C120 124, 116 146, 116 162" opacity=".6" />
              <path d="M184 108 C204 124, 208 146, 208 162" opacity=".6" />
            </g>
            <rect x="156" y="84" width="12" height="14" fill="#D3C09F" />
            <path d="M154 86 C154 76, 170 76, 170 86 Z" fill="#FFE9B7" />
            <rect x="161" y="62" width="2.4" height="16" fill="#D3C09F" />
            <path d="M166 60 a5 5 0 1 1 -7 -4 a4 4 0 1 0 7 4 z" fill="#D3C09F" />
            <g fill="#8A765B">
              <rect x="124" y="174" width="5" height="14" rx="2.5" />
              <rect x="138" y="174" width="5" height="14" rx="2.5" />
              <rect x="152" y="174" width="5" height="14" rx="2.5" />
              <rect x="167" y="174" width="5" height="14" rx="2.5" />
              <rect x="181" y="174" width="5" height="14" rx="2.5" />
              <rect x="195" y="174" width="5" height="14" rx="2.5" />
            </g>
            <g fill="#8A765B">
              <path d="M64 278 V246.8 Q64 239.78 70.0 236 Q76 239.78 76 246.8 V278 Z" />
              <path d="M82 278 V246.8 Q82 239.78 88.0 236 Q94 239.78 94 246.8 V278 Z" />
              <path d="M100 278 V246.8 Q100 239.78 106.0 236 Q112 239.78 112 246.8 V278 Z" />
              <path d="M118 278 V246.8 Q118 239.78 124.0 236 Q130 239.78 130 246.8 V278 Z" />
              <path d="M194 278 V246.8 Q194 239.78 200.0 236 Q206 239.78 206 246.8 V278 Z" />
              <path d="M212 278 V246.8 Q212 239.78 218.0 236 Q224 239.78 224 246.8 V278 Z" />
              <path d="M230 278 V246.8 Q230 239.78 236.0 236 Q242 239.78 242 246.8 V278 Z" />
              <path d="M248 278 V246.8 Q248 239.78 254.0 236 Q260 239.78 260 246.8 V278 Z" />
              <path d="M140 278 V253.6 Q140 227.86 162.0 214 Q184 227.86 184 253.6 V278 Z" />
            </g>
            <rect x="136" y="210" width="52" height="4" fill="#D3C09F" />
            <g fill="#8A765B">
              <path d="M19 278 V260.1 Q19 254.835 23.5 252 Q28 254.835 28 260.1 V278 Z" />
              <path d="M31 278 V260.1 Q31 254.835 35.5 252 Q40 254.835 40 260.1 V278 Z" />
              <path d="M43 278 V260.1 Q43 254.835 47.5 252 Q52 254.835 52 260.1 V278 Z" />
              <path d="M272 278 V263.2 Q272 258.52 276.0 256 Q280 258.52 280 263.2 V278 Z" />
              <path d="M282 278 V263.2 Q282 258.52 286.0 256 Q290 258.52 290 263.2 V278 Z" />
            </g>
            <rect x="294" y="66" width="34" height="212" fill="#FFE9B7" />
            <rect x="318" y="66" width="10" height="212" fill="#EAD5A4" />
            <g stroke="#D3C09F" strokeWidth="1.4">
              <path d="M301 74 V272" />
              <path d="M308 74 V272" />
              <path d="M315 74 V272" />
            </g>
            <g fill="#D3C09F">
              <rect x="292" y="120" width="38" height="4" />
              <rect x="292" y="170" width="38" height="4" />
              <rect x="292" y="220" width="38" height="4" />
            </g>
            <rect x="289" y="54" width="44" height="12" fill="#D3C09F" />
            <rect x="292" y="22" width="38" height="32" fill="#FFE9B7" />
            <rect x="320" y="22" width="10" height="32" fill="#EAD5A4" />
            <g fill="#8A765B">
              <path d="M297 52 V33.2 Q297 28.52 301.0 26 Q305 28.52 305 33.2 V52 Z" />
              <path d="M308 52 V33.2 Q308 28.52 312.0 26 Q316 28.52 316 33.2 V52 Z" />
            </g>
            <rect x="289" y="16" width="44" height="7" fill="#D3C09F" />
            <path d="M300 17 C300 6, 322 6, 322 17 Z" fill="#FFE9B7" />
            <rect x="310" y="0" width="2.4" height="9" fill="#D3C09F" />
          </g>
          <g fill="#39444A">
            <rect x="546" y="232" width="28" height="46" />
            <rect x="872" y="230" width="36" height="48" />
          </g>
          <g className="lx-rise lx-r2">
            <g transform="translate(420 0)">
              <rect x="566" y="176" width="78" height="102" fill="#FFE9B7" />
              <rect x="796" y="176" width="78" height="102" fill="#FFE9B7" />
              <rect x="566" y="172" width="78" height="6" fill="#D3C09F" />
              <rect x="796" y="172" width="78" height="6" fill="#D3C09F" />
              <g fill="#D3C09F">
                <path d="M568 172 v-6 l3 -3 l3 3 v6 z" />
                <path d="M578 172 v-6 l3 -3 l3 3 v6 z" />
                <path d="M588 172 v-6 l3 -3 l3 3 v6 z" />
                <path d="M598 172 v-6 l3 -3 l3 3 v6 z" />
                <path d="M608 172 v-6 l3 -3 l3 3 v6 z" />
                <path d="M618 172 v-6 l3 -3 l3 3 v6 z" />
                <path d="M628 172 v-6 l3 -3 l3 3 v6 z" />
                <path d="M638 172 v-6 l3 -3 l3 3 v6 z" />
                <path d="M798 172 v-6 l3 -3 l3 3 v6 z" />
                <path d="M808 172 v-6 l3 -3 l3 3 v6 z" />
                <path d="M818 172 v-6 l3 -3 l3 3 v6 z" />
                <path d="M828 172 v-6 l3 -3 l3 3 v6 z" />
                <path d="M838 172 v-6 l3 -3 l3 3 v6 z" />
                <path d="M848 172 v-6 l3 -3 l3 3 v6 z" />
                <path d="M858 172 v-6 l3 -3 l3 3 v6 z" />
                <path d="M868 172 v-6 l3 -3 l3 3 v6 z" />
              </g>
              <rect x="558" y="150" width="18" height="128" fill="#D3C09F" />
              <path d="M556 152 C556 136, 578 136, 578 152 Z" fill="#FFE9B7" />
              <rect x="566" y="126" width="2.4" height="12" fill="#D3C09F" />
              <rect x="866" y="150" width="18" height="128" fill="#D3C09F" />
              <path d="M864 152 C864 136, 886 136, 886 152 Z" fill="#FFE9B7" />
              <rect x="874" y="126" width="2.4" height="12" fill="#D3C09F" />
              <rect x="644" y="118" width="152" height="160" fill="#FFE9B7" />
              <rect x="626" y="96" width="22" height="182" fill="#FFE9B7" />
              <rect x="640" y="96" width="8" height="182" fill="#EAD5A4" />
              <rect x="623" y="90" width="28" height="7" fill="#D3C09F" />
              <rect x="627" y="66" width="20" height="24" fill="#FFE9B7" />
              <g fill="#8A765B">
                <path d="M629.2 88 V78 A3.6 3.6 0 1 1 634.8 78 V88 Z" />
                <path d="M639.2 88 V78 A3.6 3.6 0 1 1 644.8 78 V88 Z" />
              </g>
              <rect x="624" y="62" width="26" height="5" fill="#D3C09F" />
              <path d="M627 63 C627 44, 647 44, 647 63 Z" fill="#FFE9B7" />
              <rect x="635.8" y="36" width="2.4" height="12" fill="#D3C09F" />
              <g fill="#8A765B">
                <rect x="633" y="112" width="8" height="16" rx="4" />
                <rect x="633" y="146" width="8" height="16" rx="4" />
              </g>
              <rect x="792" y="96" width="22" height="182" fill="#FFE9B7" />
              <rect x="806" y="96" width="8" height="182" fill="#EAD5A4" />
              <rect x="789" y="90" width="28" height="7" fill="#D3C09F" />
              <rect x="793" y="66" width="20" height="24" fill="#FFE9B7" />
              <g fill="#8A765B">
                <path d="M795.2 88 V78 A3.6 3.6 0 1 1 800.8 78 V88 Z" />
                <path d="M805.2 88 V78 A3.6 3.6 0 1 1 810.8 78 V88 Z" />
              </g>
              <rect x="790" y="62" width="26" height="5" fill="#D3C09F" />
              <path d="M793 63 C793 44, 813 44, 813 63 Z" fill="#FFE9B7" />
              <rect x="801.8" y="36" width="2.4" height="12" fill="#D3C09F" />
              <g fill="#8A765B">
                <rect x="799" y="112" width="8" height="16" rx="4" />
                <rect x="799" y="146" width="8" height="16" rx="4" />
              </g>
              <path d="M688 120 C688 92, 752 92, 752 120 Z" fill="#D3C09F" />
              <rect x="718" y="78" width="4" height="16" fill="#D3C09F" />
              <rect x="644" y="114" width="152" height="6" fill="#D3C09F" />
              <g fill="#D3C09F">
                <path d="M646 114 v-6 l3 -3 l3 3 v6 z" />
                <path d="M656 114 v-6 l3 -3 l3 3 v6 z" />
                <path d="M666 114 v-6 l3 -3 l3 3 v6 z" />
                <path d="M676 114 v-6 l3 -3 l3 3 v6 z" />
                <path d="M686 114 v-6 l3 -3 l3 3 v6 z" />
                <path d="M696 114 v-6 l3 -3 l3 3 v6 z" />
                <path d="M706 114 v-6 l3 -3 l3 3 v6 z" />
                <path d="M716 114 v-6 l3 -3 l3 3 v6 z" />
                <path d="M726 114 v-6 l3 -3 l3 3 v6 z" />
                <path d="M736 114 v-6 l3 -3 l3 3 v6 z" />
                <path d="M746 114 v-6 l3 -3 l3 3 v6 z" />
                <path d="M756 114 v-6 l3 -3 l3 3 v6 z" />
                <path d="M766 114 v-6 l3 -3 l3 3 v6 z" />
                <path d="M776 114 v-6 l3 -3 l3 3 v6 z" />
                <path d="M786 114 v-6 l3 -3 l3 3 v6 z" />
              </g>
              <rect x="650" y="178" width="140" height="5" fill="#D3C09F" />
              <g fill="#8A765B">
                <path d="M660.5 170 V150 A7 7 0 1 1 671.5 150 V170 Z" />
                <path d="M687.5 170 V150 A7 7 0 1 1 698.5 150 V170 Z" />
                <path d="M714.5 170 V150 A7 7 0 1 1 725.5 150 V170 Z" />
                <path d="M741.5 170 V150 A7 7 0 1 1 752.5 150 V170 Z" />
                <path d="M768.5 170 V150 A7 7 0 1 1 779.5 150 V170 Z" />
              </g>
              <g fill="#D3C09F">
                <rect x="659" y="170" width="14" height="3" />
                <rect x="686" y="170" width="14" height="3" />
                <rect x="713" y="170" width="14" height="3" />
                <rect x="740" y="170" width="14" height="3" />
                <rect x="767" y="170" width="14" height="3" />
              </g>
              <g fill="#D3C09F">
                <path d="M655.4 262 V218 A22 22 0 1 1 690.6 218 V262 Z" />
                <path d="M702.4 262 V218 A22 22 0 1 1 737.6 218 V262 Z" />
                <path d="M749.4 262 V218 A22 22 0 1 1 784.6 218 V262 Z" />
              </g>
              <g fill="#8A765B">
                <path d="M659.0 262 V218 A18 18 0 1 1 687.0 218 V262 Z" />
                <path d="M706.0 262 V218 A18 18 0 1 1 734.0 218 V262 Z" />
                <path d="M753.0 262 V218 A18 18 0 1 1 781.0 218 V262 Z" />
              </g>
              <path d="M640 278 L652 262 H788 L800 278 Z" fill="#D3C09F" />
              <g stroke="#EAD5A4" strokeWidth="1.5">
                <path d="M648 268 H792" />
                <path d="M644 273 H796" />
              </g>
              <g fill="#8A765B">
                <path d="M579.3 224 V206 A6 6 0 1 1 588.7 206 V224 Z" />
                <path d="M599.3 224 V206 A6 6 0 1 1 608.7 206 V224 Z" />
                <path d="M619.3 224 V206 A6 6 0 1 1 628.7 206 V224 Z" />
                <path d="M811.3 224 V206 A6 6 0 1 1 820.7 206 V224 Z" />
                <path d="M831.3 224 V206 A6 6 0 1 1 840.7 206 V224 Z" />
                <path d="M851.3 224 V206 A6 6 0 1 1 860.7 206 V224 Z" />
                <path d="M579.3 262 V240 A6 6 0 1 1 588.7 240 V262 Z" />
                <path d="M599.3 262 V240 A6 6 0 1 1 608.7 240 V262 Z" />
                <path d="M619.3 262 V240 A6 6 0 1 1 628.7 240 V262 Z" />
                <path d="M811.3 262 V240 A6 6 0 1 1 820.7 240 V262 Z" />
                <path d="M831.3 262 V240 A6 6 0 1 1 840.7 240 V262 Z" />
                <path d="M851.3 262 V240 A6 6 0 1 1 860.7 240 V262 Z" />
              </g>
            </g>
          </g>
          <image className="lx-rise lx-r3" href="/landing/site/maqam-echahid.webp" x="554" y="28" width="332" height="250" preserveAspectRatio="xMidYMax meet" />
          <g fill="none" stroke="#39444A" strokeLinecap="round">
            <path d="M486 278 Q478 222 492 184" strokeWidth="6" />
            <g className="lx-frond" style={{transformOrigin: "492px 184px", animationDuration: "3s"}}>
              <path d="M492 184 Q462 168 444 184" strokeWidth="5" />
              <path d="M492 184 Q522 166 540 180" strokeWidth="5" />
              <path d="M492 184 Q474 154 458 150" strokeWidth="5" />
              <path d="M492 184 Q508 152 528 148" strokeWidth="5" />
            </g>
            <g transform="translate(-70 0)">
              <path d="M990 278 Q984 228 996 194" strokeWidth="6" />
              <g className="lx-frond" style={{transformOrigin: "996px 194px", animationDuration: "3.6s", animationDelay: "-1s"}}>
                <path d="M996 194 Q968 180 952 194" strokeWidth="5" />
                <path d="M996 194 Q1024 178 1040 190" strokeWidth="5" />
                <path d="M996 194 Q980 166 966 162" strokeWidth="5" />
                <path d="M996 194 Q1010 164 1028 160" strokeWidth="5" />
              </g>
            </g>
            <g transform="translate(76 0)">
              <path d="M1268 278 Q1264 236 1274 208" strokeWidth="5" />
              <g className="lx-frond" style={{transformOrigin: "1274px 208px", animationDuration: "3.3s", animationDelay: "-2s"}}>
                <path d="M1274 208 Q1252 196 1238 208" strokeWidth="4" />
                <path d="M1274 208 Q1296 194 1310 204" strokeWidth="4" />
                <path d="M1274 208 Q1260 184 1248 182" strokeWidth="4" />
                <path d="M1274 208 Q1286 184 1302 180" strokeWidth="4" />
              </g>
            </g>
          </g>
          <g className="lx-crash">
            <g className="lx-crA">
              <g transform="translate(-90 247) scale(0.8)">
                <path d="M4 28 V20 Q4 16 10 15 L24 13 Q33 4 47 4 H60 Q73 4 82 13 L90 14 Q97 16 97 22 V28 Q97 30 95 30 H6 Q4 30 4 28 Z" fill="#EF7515" />
                <path d="M33 13 Q40 7 48 7 H52 V13 Z" fill="#323B40" />
                <path d="M56 7 H60 Q69 7 75 13 H56 Z" fill="#323B40" />
                <rect x="90" y="18" width="6" height="4" rx="1.5" fill="#FFE2A8" />
                <circle cx="24" cy="30" r="6.5" fill="#1F2528" />
                <circle cx="24" cy="30" r="2.6" fill="#CDD4D8" />
                <circle cx="76" cy="30" r="6.5" fill="#1F2528" />
                <circle cx="76" cy="30" r="2.6" fill="#CDD4D8" />
              </g>
            </g>
            <g className="lx-crB">
              <g transform="translate(1530 247) scale(-0.8 0.8)">
                <path d="M4 28 V20 Q4 16 10 15 L24 13 Q33 4 47 4 H60 Q73 4 82 13 L90 14 Q97 16 97 22 V28 Q97 30 95 30 H6 Q4 30 4 28 Z" fill="#5B8DD6" />
                <path d="M33 13 Q40 7 48 7 H52 V13 Z" fill="#2B3A52" />
                <path d="M56 7 H60 Q69 7 75 13 H56 Z" fill="#2B3A52" />
                <rect x="90" y="18" width="6" height="4" rx="1.5" fill="#FFE2A8" />
                <circle cx="24" cy="30" r="6.5" fill="#1F2528" />
                <circle cx="24" cy="30" r="2.6" fill="#CDD4D8" />
                <circle cx="76" cy="30" r="6.5" fill="#1F2528" />
                <circle cx="76" cy="30" r="2.6" fill="#CDD4D8" />
              </g>
            </g>
            <g className="lx-boom">
              <g transform="translate(720 258) scale(1.7) translate(-450 -265)">
                <path d="M450 252 l4 6 7 -3 -3 7 7 3 -7 3 3 7 -7 -3 -4 6 -4 -6 -7 3 3 -7 -7 -3 7 -3 -3 -7 7 3 z" fill="#F5A35C" />
                <circle cx="450" cy="265" r="3.5" fill="#FFFFFF" />
              </g>
            </g>
            <g className="lx-ok">
              <g transform="translate(731 218) scale(0.74) translate(-731 -218)">
                <g className="lx-okb">
                  <g fill="#DCE3E7" transform="translate(0 5)">
                    <circle cx="676" cy="198" r="20" />
                    <circle cx="701" cy="180" r="26" />
                    <circle cx="733" cy="171" r="30" />
                    <circle cx="765" cy="183" r="24" />
                    <circle cx="787" cy="199" r="17" />
                    <rect x="658" y="194" width="146" height="24" rx="12" />
                    <circle cx="742" cy="234" r="6.5" />
                    <circle cx="752" cy="247" r="4" />
                  </g>
                  <g fill="#FFFFFF">
                    <circle cx="676" cy="198" r="20" />
                    <circle cx="701" cy="180" r="26" />
                    <circle cx="733" cy="171" r="30" />
                    <circle cx="765" cy="183" r="24" />
                    <circle cx="787" cy="199" r="17" />
                    <rect x="658" y="194" width="146" height="24" rx="12" />
                    <circle cx="742" cy="234" r="6.5" />
                    <circle cx="752" cy="247" r="4" />
                  </g>
                  <text x="736" y="186" textAnchor="middle" dominantBaseline="middle" style={{ fontFamily: "'DM Sans Variable', 'DM Sans', system-ui, sans-serif" }} fontSize="19" fontWeight="700" fill="#39444A" letterSpacing="-0.3">
                    {caseText}
                  </text>
                </g>
              </g>
            </g>
          </g>
          <g className="lx-lit" fill="#F5A35C">
            <rect x="880" y="240" width="6" height="7" />
          </g>
          <rect x="0" y="276" width="1440" height="4" fill="#39444A" />
        </svg>
      </div>
      <footer className="lx-ft" style={{background: "#39444A", color: "#CDD4D8"}}>
        <div style={{maxWidth: "1240px", margin: "0 auto", padding: "64px 24px 28px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: "48px"}}>
          <div style={{display: "flex", flexWrap: "wrap", gap: "40px 64px"}}>
            <div style={{flex: "2 1 320px", minWidth: "0", display: "flex", flexDirection: "column", gap: "18px"}}>
              <div style={{fontSize: "22px", fontWeight: "600", color: "#FFFFFF", letterSpacing: "-0.01em"}}>
                {t("landing.footer.1")}
                {' '}
                <span style={{color: "#F59A4A"}}>
                  {t("landing.footer.2")}
                </span>
              </div>
              <div style={{fontSize: "14px", lineHeight: "1.6", maxWidth: "320px"}}>
                {t("landing.hero.9")}
              </div>
              <div style={{display: "flex", gap: "10px"}}>
                <a className="lx-ft-soc" href={CONTACT.linkedin} aria-label="LinkedIn" target="_blank" rel="noopener noreferrer">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M5 3.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM3.3 9h3.4v11.5H3.3zM9 9h3.3v1.6c.5-.9 1.7-1.9 3.6-1.9 3.5 0 4.1 2.2 4.1 5.2v6.6h-3.4v-5.9c0-1.4 0-3.1-1.9-3.1s-2.3 1.5-2.3 3v6H9z" />
                  </svg>
                </a>
                <a className="lx-ft-soc" href={CONTACT.facebook} aria-label="Facebook" target="_blank" rel="noopener noreferrer">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M13.5 21v-7.5H16l.4-3h-2.9V8.6c0-.9.3-1.5 1.5-1.5h1.5V4.4c-.3 0-1.2-.1-2.2-.1-2.2 0-3.7 1.3-3.7 3.8v2.4H8v3h2.6V21z" />
                  </svg>
                </a>
                <a className="lx-ft-soc" href={CONTACT.site} aria-label="algeriafinlab.dz" target="_blank" rel="noopener noreferrer">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
                  </svg>
                </a>
              </div>
            </div>
            <nav aria-label="Plateforme" style={{flex: "1 1 170px", display: "flex", flexDirection: "column", gap: "4px"}}>
              <div className="lx-ft-h">
                {t("landing.footer.3")}
              </div>
              <a className="lx-ft-l" href="#fonctionnalites">
                {t("landing.footer.4")}
              </a>
              <a className="lx-ft-l" href="#fonctionnalites">
                {t("landing.footer.5")}
              </a>
              <a className="lx-ft-l" href="#fonctionnalites">
                {t("landing.features.5")}
              </a>
              <a className="lx-ft-l" href="#fonctionnalites">
                {t("landing.footer.6")}
              </a>
            </nav>
            <nav aria-label="Convention" style={{flex: "1 1 140px", display: "flex", flexDirection: "column", gap: "4px"}}>
              <div className="lx-ft-h">
                {t("landing.footer.7")}
              </div>
              <a className="lx-ft-l" href="#convention">
                {t("landing.header.4")}
              </a>
              <a className="lx-ft-l" href="#membres">
                {t("landing.header.3")}
              </a>
              <a className="lx-ft-l" href="#documents">
                {t("landing.header.6")}
              </a>
            </nav>
            <div style={{flex: "1 1 200px", display: "flex", flexDirection: "column", gap: "4px"}}>
              <div className="lx-ft-h">
                {t("landing.header.7")}
              </div>
              <a className="lx-ft-l" href="mailto:support.ida@algeriafinlab.dz">
                {"support.ida@algeriafinlab.dz"}
              </a>
              <a className="lx-ft-l" href="tel:+21320070974">
                {"+213 20 07 09 74"}
              </a>
              <span style={{padding: "6px 0", fontSize: "14px"}}>
                {t("landing.footer.8")}
              </span>
            </div>
          </div>
          <div style={{borderTop: "1px solid #525E66", paddingTop: "20px", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "12px 24px", fontSize: "13px"}}>
            <span>
              {t("landing.footer.9")}
            </span>
            <a className="lx-ft-top" href="#top">
              {t("landing.footer.10")}
              {' '}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 19V5M6 11l6-6 6 6" />
              </svg>
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}

const CONTACT = {
  email: 'support.ida@algeriafinlab.dz',
  linkedin: 'https://www.linkedin.com/company/gie-algeria-finlab/posts/?feedView=all',
  facebook: 'https://www.facebook.com/share/1XxfVPnw3z/',
  site: 'https://algeriafinlab.dz/',
};

const EMPTY_CONTACT: ContactFields = { name: '', company: '', email: '', message: '', website: '' };

const LANGUAGES: { value: Locale; label: string }[] = [
  { value: 'fr', label: 'Français' },
  { value: 'ar', label: 'العربية' },
  { value: 'en', label: 'English' },
];

/**
 * Liens internes (`#section`) : défilement doux sous l'en-tête collant, menus déroulants refermés — comme le
 * script du designer. Sans effet sur les boutons de connexion et le sélecteur de langue (gérés à part).
 */
function useAnchorScroll(rootRef: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    function onClick(e: globalThis.MouseEvent) {
      const a = (e.target as Element | null)?.closest?.('a[href^="#"]') as HTMLAnchorElement | null;
      if (!a || !root?.contains(a) || a.classList.contains('lx-btn-p') || a.closest('.lx-lng')) return;
      e.preventDefault();
      a.closest('details')?.removeAttribute('open');
      const id = a.getAttribute('href')!.slice(1);
      const target = id && id !== 'top' ? document.getElementById(id) : null;
      const offset = root.querySelector('header')?.getBoundingClientRect().height ?? 0;
      const y = target ? target.getBoundingClientRect().top + window.scrollY - offset : 0;
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: Math.max(0, y), behavior: reduce ? 'auto' : 'smooth' });
    }
    root.addEventListener('click', onClick);
    return () => root.removeEventListener('click', onClick);
  }, [rootRef]);
}
