import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { LanguageSection, SettingsPageLayout, SettingsSection } from "@/components/SettingsLayout";
import { Button } from "@/components/ui/button";
import { signOut, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_admin/admin/settings")({ component: AdminSettings });

function AdminSettings() {
  const { user } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();

  return (
    <SettingsPageLayout subtitle={t("settings.admin.subtitle")}>
      <SettingsSection title={t("settings.account")} description={t("settings.account.desc")}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-8 gap-y-3 text-sm">
          <dt className="text-muted-foreground">{t("settings.email")}</dt>
          <dd className="font-medium break-all">{user?.email ?? "—"}</dd>
          <dt className="text-muted-foreground">{t("settings.role")}</dt>
          <dd className="font-medium">{t("shell.role.admin")}</dd>
        </dl>
      </SettingsSection>
      <LanguageSection />
      <SettingsSection title={t("shell.sign_out")} description={t("settings.sign_out.desc")}>
        <Button variant="outline" className="gap-2" onClick={() => signOut().then(() => navigate({ to: "/login" }))}>
          <LogOut className="size-4" /> {t("shell.sign_out")}
        </Button>
      </SettingsSection>
    </SettingsPageLayout>
  );
}
