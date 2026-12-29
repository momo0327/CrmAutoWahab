import { useNavigate } from "@tanstack/react-router";
import { LayoutGrid, Users, Columns3, Settings, CalendarDays, ArchiveIcon, Headphones, Mail, ClipboardList, History, FolderOpen, ReceiptText } from "lucide-react";
import { useEffect, useMemo } from "react";
import { useAuth } from "@/lib/auth";
import { useUserRole } from "@/lib/roles";
import { useDocumentNotifications } from "@/lib/useDocumentNotifications";
import { useI18n } from "@/lib/i18n";
import { SoftphoneProvider } from "@/components/softphone/SoftphoneProvider";
import { SoftphonePanel } from "@/components/softphone/SoftphonePanel";
import { CompaniesProvider } from "@/lib/companies";
import { CustomStatusesProvider } from "@/lib/custom-statuses";
import { ShellSkeleton } from "@/components/PageSkeletons";
import { Shell, type ShellNavItem } from "@/components/Shell";

export function AppShell({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const { user, loading } = useAuth();
  const { isAdmin, isTeamLead, loading: roleLoading } = useUserRole();
  const navigate = useNavigate();
  const { pendingCount } = useDocumentNotifications();

  const nav = useMemo<readonly ShellNavItem[]>(
    () => [
      { to: "/", label: t("nav.dashboard"), icon: LayoutGrid, exact: true },
      { to: "/companies", label: t("nav.companies"), icon: Users, section: "CRM" },
      { to: "/kanban", label: t("nav.pipeline"), icon: Columns3, section: "CRM" },
      { to: "/calendar", label: t("nav.calendar"), icon: CalendarDays, section: "CRM" },
      { to: "/call-mode", label: t("nav.call_mode"), icon: Headphones, section: "Outreach" },
      { to: "/calls", label: t("nav.call_history"), icon: History, section: "Outreach" },
      { to: "/emails", label: t("nav.emails"), icon: Mail, section: "Outreach" },
      { to: "/archives", label: t("nav.archives"), icon: ArchiveIcon, section: "Other" },
      { to: "/documents", label: "Documents", icon: FolderOpen, section: "Other", badge: pendingCount || undefined },
      ...(isTeamLead
        ? [
            { to: "/valuations", label: t("nav.valuations"), icon: ClipboardList, section: "Other" },
            { to: "/invoices", label: t("nav.invoices"), icon: ReceiptText, section: "Other" },
          ]
        : []),
      { to: "/settings", label: t("nav.settings"), icon: Settings, bottomPin: true },
    ],
    [t, isTeamLead, pendingCount],
  );


  useEffect(() => {
    if (!loading && !user) navigate({ to: "/login" });
  }, [loading, user, navigate]);

  useEffect(() => {
    if (!loading && user && user.user_metadata?.needs_password_setup) {
      navigate({ to: "/accept-invite" });
    }
  }, [loading, user, navigate]);

  useEffect(() => {
    if (!roleLoading && user && isAdmin) navigate({ to: "/admin" });
  }, [roleLoading, user, isAdmin, navigate]);

  if (loading || roleLoading || !user || isAdmin) {
    return <ShellSkeleton />;
  }

  return (
    <SoftphoneProvider>
      <Shell user={user} nav={nav} roleLabel={t("shell.role.senior_agent")}>
        <CustomStatusesProvider><CompaniesProvider>{children}</CompaniesProvider></CustomStatusesProvider>
      </Shell>
      <SoftphonePanel />
    </SoftphoneProvider>
  );
}
