import { useNavigate } from "@tanstack/react-router";
import { LayoutGrid, Users, UserPlus, Settings, Mail, ClipboardList, FolderOpen, ReceiptText } from "lucide-react";
import { useEffect, useMemo } from "react";
import { useAuth } from "@/lib/auth";
import { useUserRole } from "@/lib/roles";
import { useI18n } from "@/lib/i18n";
import { ShellSkeleton } from "@/components/PageSkeletons";
import { Shell, type ShellNavItem } from "@/components/Shell";
import { CustomStatusesProvider } from "@/lib/custom-statuses";

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const { user, loading } = useAuth();
  const { isAdmin, loading: roleLoading } = useUserRole();
  const navigate = useNavigate();

  const nav = useMemo<readonly ShellNavItem[]>(
    () => [
      { to: "/admin", label: t("nav.dashboard"), icon: LayoutGrid, exact: true },
      { to: "/admin/employees", label: t("nav.employees"), icon: Users, section: "Team" },
      { to: "/admin/invite", label: t("nav.invite_employee"), icon: UserPlus, section: "Team" },
      { to: "/admin/emails", label: t("nav.emails"), icon: Mail, section: "Outreach" },
      { to: "/admin/documents", label: "Documents", icon: FolderOpen, section: "Other" },
      { to: "/admin/valuations", label: t("nav.valuations"), icon: ClipboardList, section: "Other" },
      { to: "/admin/invoices", label: t("nav.invoices"), icon: ReceiptText, section: "Other" },
      { to: "/admin/settings", label: t("nav.settings"), icon: Settings, bottomPin: true },
    ],
    [t],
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
    if (!roleLoading && user && !isAdmin) navigate({ to: "/" });
  }, [roleLoading, user, isAdmin, navigate]);

  if (loading || roleLoading || !user || !isAdmin) {
    return <ShellSkeleton />;
  }

  return (
    <CustomStatusesProvider>
      <Shell user={user} nav={nav} roleLabel={t("shell.role.admin")}>
        {children}
      </Shell>
    </CustomStatusesProvider>
  );
}
