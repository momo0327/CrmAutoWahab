import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";

export type AppRole = "admin" | "user" | "team_lead" | "developer";

type UserRoleContextValue = {
  loading: boolean;
  roles: AppRole[];
  isAdmin: boolean;
  isTeamLead: boolean;
};

const UserRoleContext = createContext<UserRoleContextValue | null>(null);

export function UserRoleProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [loading, setLoading] = useState(true);

  // Depend on the id only: the user object changes on every token refresh, and reloading
  // the role then would tear down the app, including an ongoing call.
  const userId = user?.id;
  useEffect(() => {
    if (authLoading) return;
    if (!userId) {
      setRoles([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    async function load(id: string) {
      const { data, error } = await supabase.from("user_roles").select("role").eq("user_id", id);
      if (cancelled) return;
      if (error) {
        // Without the role an admin would land in the employee view, so try again.
        console.error("Could not load the user role", error);
        retry = setTimeout(() => void load(id), 2000);
        return;
      }
      setRoles((data as { role: AppRole }[]).map((r) => r.role));
      setLoading(false);
    }
    setLoading(true);
    void load(userId);
    return () => {
      cancelled = true;
      clearTimeout(retry);
    };
  }, [userId, authLoading]);

  const value = useMemo(() => ({
    loading: authLoading || loading,
    roles,
    isAdmin: roles.includes("admin"),
    isTeamLead: roles.includes("team_lead"),
  }), [authLoading, loading, roles]);

  return <UserRoleContext.Provider value={value}>{children}</UserRoleContext.Provider>;
}

export function useUserRole() {
  const context = useContext(UserRoleContext);
  if (!context) throw new Error("useUserRole must be used within UserRoleProvider");
  return context;
}
