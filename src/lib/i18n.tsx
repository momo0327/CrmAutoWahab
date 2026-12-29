import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type Lang = "en" | "sv";

const STORAGE_KEY = "app:lang";

const dict: Record<Lang, Record<string, string>> = {
  en: {
    // Nav
    "nav.dashboard": "Dashboard",
    "nav.companies": "Companies",
    "nav.pipeline": "Pipeline",
    "nav.calendar": "Calendar",
    "nav.call_history": "Call history",
    "nav.call_mode": "Call Mode",
    "nav.archives": "Archives",
    "nav.emails": "Emails",
    "nav.valuations": "Valuations",
    "nav.invoices": "Invoices",
    "nav.settings": "Settings",
    "nav.employees": "Employees",
    "nav.invite_employee": "Invite employee",
    // Shell
    "shell.collapse_menu": "Collapse menu",
    "shell.expand_sidebar": "Expand sidebar",
    "shell.collapse_sidebar": "Collapse sidebar",
    "shell.sign_out": "Sign out",
    "shell.sign_out_q": "Sign out?",
    "shell.sign_out_desc": "You will be returned to the login screen.",
    "shell.cancel": "Cancel",
    "shell.role.senior_agent": "Senior Agent",
    "shell.role.admin": "Admin",
    "shell.loading": "Loading…",
    // Dashboard (admin)
    "admin.dash.title": "Dashboard",
    "admin.dash.subtitle": "Pipeline & call activity at a glance.",
    "admin.dash.total_calls": "Total calls",
    "admin.dash.answered": "Answered",
    "admin.dash.answer_rate": "{rate}% answer rate",
    "admin.dash.total_leads": "Total leads",
    "admin.dash.calls_week": "Calls this week",
    "admin.dash.calls_week_sub": "Daily call volume vs answered calls.",
    "admin.dash.calls": "Calls",
    "admin.dash.top_employees": "Top employees",
    "admin.dash.top_employees_sub": "Sorted by total calls made.",
    "admin.dash.view_all": "View all",
    "admin.dash.leads": "Leads",
    // Settings
    "settings.title": "Settings",
    "settings.subtitle": "Your profile, language and company data.",
    "settings.profile.title": "Profile",
    "settings.profile.subtitle": "Your name and the number you call from.",
    "settings.email": "Email",
    "settings.first_name": "First name",
    "settings.last_name": "Last name",
    "settings.language": "Language",
    "settings.language.desc": "Choose the language for the entire app.",
    "settings.lang.english": "English",
    "settings.lang.swedish": "Svenska",
    "settings.save_profile": "Save changes",
    "settings.saved": "Changes saved",
    "settings.admin.subtitle": "Your admin account and language.",
    "settings.account": "Account",
    "settings.account.desc": "The account you are signed in with.",
    "settings.role": "Role",
    "settings.sign_out.desc": "You'll need your email and password to sign in again.",
    "settings.retry": "Try again",
    "settings.cancel": "Cancel",
    "settings.caller_id": "Number shown when you call",
    "settings.caller_id.desc": "Include the country code, for example +46.",
    "settings.export": "Export companies",
    "settings.export.desc": "Download your active companies as a CSV file. Archived ones are not included.",
    "settings.export.button": "Download CSV",
    "settings.delete": "Delete companies",
    "settings.delete.desc": "Permanently deletes every company you have, including archived ones. This cannot be undone.",
    "settings.delete.button": "Delete all companies",
    "settings.delete.confirm": "Delete all your companies?",
    "settings.delete.done": "companies deleted",
  },
  sv: {
    "nav.dashboard": "Översikt",
    "nav.companies": "Företag",
    "nav.pipeline": "Pipeline",
    "nav.calendar": "Kalender",
    "nav.call_history": "Samtalshistorik",
    "nav.call_mode": "Samtalsläge",
    "nav.archives": "Arkiv",
    "nav.emails": "E-post",
    "nav.valuations": "Värderingar",
    "nav.invoices": "Fakturor",
    "nav.settings": "Inställningar",
    "nav.employees": "Anställda",
    "nav.invite_employee": "Bjud in anställd",
    "shell.collapse_menu": "Fäll ihop meny",
    "shell.expand_sidebar": "Expandera sidofält",
    "shell.collapse_sidebar": "Fäll ihop sidofält",
    "shell.sign_out": "Logga ut",
    "shell.sign_out_q": "Logga ut?",
    "shell.sign_out_desc": "Du kommer att skickas tillbaka till inloggningssidan.",
    "shell.cancel": "Avbryt",
    "shell.role.senior_agent": "Senior säljare",
    "shell.role.admin": "Administratör",
    "shell.loading": "Laddar…",
    "admin.dash.title": "Översikt",
    "admin.dash.subtitle": "Pipeline & samtalsaktivitet i ett ögonkast.",
    "admin.dash.total_calls": "Totalt antal samtal",
    "admin.dash.answered": "Besvarade",
    "admin.dash.answer_rate": "{rate}% svarsfrekvens",
    "admin.dash.total_leads": "Totalt antal leads",
    "admin.dash.calls_week": "Samtal denna vecka",
    "admin.dash.calls_week_sub": "Dagliga samtal jämfört med besvarade samtal.",
    "admin.dash.calls": "Samtal",
    "admin.dash.top_employees": "Toppanställda",
    "admin.dash.top_employees_sub": "Sorterat efter antal samtal.",
    "admin.dash.view_all": "Visa alla",
    "admin.dash.leads": "Leads",
    "settings.title": "Inställningar",
    "settings.subtitle": "Din profil, ditt språk och dina företag.",
    "settings.profile.title": "Profil",
    "settings.profile.subtitle": "Ditt namn och numret du ringer från.",
    "settings.email": "E-post",
    "settings.first_name": "Förnamn",
    "settings.last_name": "Efternamn",
    "settings.language": "Språk",
    "settings.language.desc": "Välj språk för hela appen.",
    "settings.lang.english": "English",
    "settings.lang.swedish": "Svenska",
    "settings.save_profile": "Spara ändringar",
    "settings.saved": "Ändringarna är sparade",
    "settings.admin.subtitle": "Ditt adminkonto och språk.",
    "settings.account": "Konto",
    "settings.account.desc": "Kontot du är inloggad med.",
    "settings.role": "Roll",
    "settings.sign_out.desc": "Du behöver din e-post och ditt lösenord för att logga in igen.",
    "settings.retry": "Försök igen",
    "settings.cancel": "Avbryt",
    "settings.caller_id": "Nummer som visas när du ringer",
    "settings.caller_id.desc": "Ange landskod, till exempel +46.",
    "settings.export": "Exportera företag",
    "settings.export.desc": "Ladda ner dina aktiva företag som en CSV-fil. Arkiverade ingår inte.",
    "settings.export.button": "Ladda ner CSV",
    "settings.delete": "Radera företag",
    "settings.delete.desc": "Raderar alla dina företag permanent, även arkiverade. Det går inte att ångra.",
    "settings.delete.button": "Radera alla företag",
    "settings.delete.confirm": "Radera alla dina företag?",
    "settings.delete.done": "företag raderade",
  },
};

type Ctx = {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
};

const I18nContext = createContext<Ctx | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const stored = window.localStorage.getItem(STORAGE_KEY) as Lang | null;
    if (stored === "en" || stored === "sv") setLangState(stored);
  }, []);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, l);
      document.documentElement.lang = l;
    }
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      let s = dict[lang][key] ?? dict.en[key] ?? key;
      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          s = s.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
        }
      }
      return s;
    },
    [lang],
  );

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside I18nProvider");
  return ctx;
}
