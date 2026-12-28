import { Link, useLocation, useNavigate, useRouterState } from "@tanstack/react-router";
import { LogOut, PanelLeftClose, PanelLeftOpen, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SidebarLogo } from "@/components/SidebarLogo";
import { signOut } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { RouteSkeleton } from "@/components/PageSkeletons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export type ShellNavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  section?: string;
  bottomPin?: boolean;
  badge?: number;
};

export function Shell({
  user,
  nav,
  roleLabel,
  children,
}: {
  user: { id?: string; email?: string | null };
  nav: readonly ShellNavItem[];
  roleLabel: string;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const loc = useLocation();
  const pendingPathname = useRouterState({
    select: (state) => (state.status === "pending" ? state.location.pathname : null),
  });
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("appshell:collapsed") === "1";
  });
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [firstName, setFirstName] = useState<string | null>(null);
  const [lastName, setLastName] = useState<string | null>(null);
  const dragStartX = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem("appshell:collapsed", collapsed ? "1" : "0");
    }
  }, [collapsed]);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    supabase
      .from("profiles")
      .select("first_name,last_name")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        setFirstName((data as any).first_name ?? null);
        setLastName((data as any).last_name ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const fullName = [firstName, lastName].filter(Boolean).join(" ").trim();
  const displayName = fullName || user.email?.split("@")[0] || "User";
  const initials = (fullName
    ? `${firstName?.[0] ?? ""}${lastName?.[0] ?? ""}`
    : user.email ?? "?"
  )
    .slice(0, 2)
    .toUpperCase();



  return (
    <div className="flex h-screen bg-[#080E1E] overflow-hidden">
      {/* Sidebar — full height, edge-flush */}
      <aside
        className={cn(
          "shrink-0 bg-sidebar text-sidebar-foreground flex flex-col transition-[width] duration-200 overflow-hidden",
          collapsed ? "w-[60px]" : "w-56",
        )}
      >
        {!collapsed && (
          <Link to={nav[0].to} title={nav[0].label} className="shrink-0 px-4 pt-5 pb-4">
            <SidebarLogo />
          </Link>
        )}

        {/* Nav items */}
        <nav className={cn("flex-1 px-2 overflow-y-auto flex flex-col gap-0.5", collapsed && "pt-5")}>
          {(() => {
            const mainItems = nav.filter((n) => !n.bottomPin);
            const rendered: React.ReactNode[] = [];
            let lastSection: string | undefined = undefined;
            mainItems.forEach((n) => {
              const active = n.exact ? loc.pathname === n.to : loc.pathname === n.to || loc.pathname.startsWith(n.to + "/");
              const Icon = n.icon;
              if (!collapsed && n.section && n.section !== lastSection) {
                rendered.push(
                  <p key={`section-${n.section}`} className="text-[10px] font-semibold uppercase tracking-widest text-white/20 px-3 pt-4 pb-1 select-none">
                    {n.section}
                  </p>
                );
                lastSection = n.section;
              }
              rendered.push(
                <Link
                  key={n.to}
                  to={n.to}
                  title={collapsed ? n.label : undefined}
                  className={cn(
                    "relative flex items-center gap-3 py-2 rounded-lg text-[13px] transition-all duration-150",
                    collapsed ? "justify-center px-0" : "px-3",
                    active
                      ? "bg-white/10 text-white"
                      : "text-white/50 hover:text-white/80 hover:bg-white/5",
                  )}
                >
                  <span className="relative shrink-0">
                    <Icon
                      className={cn(collapsed ? "size-5" : "size-4")}
                      strokeWidth={1.75}
                      style={{ color: "white" }}
                    />
                    {!!n.badge && collapsed && (
                      <span className="absolute -top-1 -right-1 size-2 rounded-full bg-amber-500" />
                    )}
                  </span>
                  {!collapsed && <span className="truncate flex-1">{n.label}</span>}
                  {!collapsed && !!n.badge && (
                    <span className="ml-auto shrink-0 rounded-full bg-amber-500 text-white text-[10px] font-semibold px-1.5 py-0.5 leading-none">
                      {n.badge}
                    </span>
                  )}
                </Link>
              );
            });
            return rendered;
          })()}
        </nav>

        {/* Collapse toggle */}
        <div className="px-2">
          <button
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? t("shell.expand_sidebar") : t("shell.collapse_sidebar")}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-lg text-white/50 hover:text-white/80 hover:bg-white/5 transition-all text-[13px]",
              collapsed && "justify-center px-0",
            )}
          >
            {collapsed
              ? <PanelLeftOpen className="size-5" strokeWidth={1.75} />
              : <><PanelLeftClose className="size-4" strokeWidth={1.75} /><span>Collapse</span></>
            }
          </button>
        </div>

        {/* Bottom-pinned items (Settings) */}
        <div className="px-2 pt-0.5">
          {nav.filter((n) => n.bottomPin).map((n) => {
            const active = n.exact ? loc.pathname === n.to : loc.pathname === n.to || loc.pathname.startsWith(n.to + "/");
            const Icon = n.icon;
            return (
              <Link
                key={n.to}
                to={n.to}
                title={collapsed ? n.label : undefined}
                className={cn(
                  "flex items-center gap-3 py-2 rounded-lg text-[13px] transition-all duration-150",
                  collapsed ? "justify-center px-0" : "px-3",
                  active ? "bg-white/10 text-white" : "text-white/50 hover:text-white/80 hover:bg-white/5",
                )}
              >
                <Icon className={cn("shrink-0", collapsed ? "size-5" : "size-4")} strokeWidth={1.75} style={{ color: "white" }} />
                {!collapsed && <span className="truncate">{n.label}</span>}
              </Link>
            );
          })}
        </div>

        <div className="mt-2 px-2 pt-2 pb-3 border-t border-white/10">
          <button
            onClick={() => setConfirmSignOut(true)}
            title={t("shell.sign_out")}
            className={cn(
              "w-full flex items-center gap-3 py-2 rounded-lg text-left hover:bg-white/5 transition-colors",
              collapsed ? "justify-center px-0" : "px-2",
            )}
          >
            <span className="relative shrink-0 inline-flex items-center justify-center size-8 rounded-full bg-white/10 text-[11px] font-semibold text-white">
              {initials}
              <span className="absolute bottom-0 right-0 size-2 rounded-full bg-success ring-2 ring-sidebar" />
            </span>
            {!collapsed && (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium text-white truncate">{displayName}</span>
                  <span className="block text-[11px] text-white/50 truncate">{roleLabel}</span>
                </span>
                <LogOut className="size-4 shrink-0 text-white/50" />
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Drag handle on sidebar edge */}
      <div
        className="w-1 shrink-0 cursor-col-resize hover:bg-white/10 transition-colors"
        onMouseDown={(e) => {
          e.preventDefault();
          dragStartX.current = e.clientX;
          const onUp = (ev: MouseEvent) => {
            if (dragStartX.current === null) return;
            const dx = ev.clientX - dragStartX.current;
            dragStartX.current = null;
            if (dx < -40) setCollapsed(true);
            if (dx > 40) setCollapsed(false);
            window.removeEventListener("mouseup", onUp);
          };
          window.addEventListener("mouseup", onUp);
        }}
      />

      {/* Main content — rounded card sitting on the dark sidebar bg */}
      <main className="flex-1 min-w-0 py-2 pr-2 overflow-hidden">
        <div className="h-full rounded-2xl bg-background overflow-auto">
          {pendingPathname ? <RouteSkeleton pathname={pendingPathname} /> : children}
        </div>
      </main>

      <AlertDialog open={confirmSignOut} onOpenChange={setConfirmSignOut}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("shell.sign_out_q")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("shell.sign_out_desc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("shell.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => signOut().then(() => navigate({ to: "/login" }))}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t("shell.sign_out")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
