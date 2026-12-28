import type { ReactNode } from "react";
import { useI18n, type Lang } from "@/lib/i18n";

export const settingsInput =
  "w-full px-3 py-2 rounded-md border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring";

export function SettingsPageLayout({ subtitle, children }: { subtitle: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="p-8 w-full space-y-6">
      <header>
        <h1 className="font-display text-3xl tracking-wide uppercase">{t("settings.title")}</h1>
        <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>
      </header>
      <div className="rounded-xl border bg-card divide-y">{children}</div>
    </div>
  );
}

/** One settings group: what it is on the left, its controls on the right. */
export function SettingsSection({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-10 gap-y-4 p-6 lg:grid-cols-3">
      <div>
        <h2 className="text-lg">{title}</h2>
        <p className="text-sm text-muted-foreground mt-1 max-w-xs">{description}</p>
      </div>
      <div className="lg:col-span-2 max-w-xl w-full">{children}</div>
    </section>
  );
}

export function LanguageSection() {
  const { t, lang, setLang } = useI18n();
  return (
    <SettingsSection title={t("settings.language")} description={t("settings.language.desc")}>
      <select aria-label={t("settings.language")} value={lang} onChange={(e) => setLang(e.target.value as Lang)} className={`${settingsInput} max-w-xs`}>
        <option value="en">{t("settings.lang.english")}</option>
        <option value="sv">{t("settings.lang.swedish")}</option>
      </select>
    </SettingsSection>
  );
}
