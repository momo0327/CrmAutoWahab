import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { getEmployeesOverviewFn } from "@/lib/admin.functions";

/** Team overview for the admin pages, kept up to date while the page is open. */
export function useAdminOverview() {
  const fetchOverview = useServerFn(getEmployeesOverviewFn);
  const query = useQuery({
    queryKey: ["admin-employees"],
    queryFn: () => fetchOverview({}),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  const { refetch } = query;

  useEffect(() => {
    // The overview reads the whole team's data, so a burst of changes triggers one reload.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reloadSoon = () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        void refetch();
      }, 2000);
    };
    const channel = supabase
      .channel("admin-overview")
      .on("postgres_changes", { event: "*", schema: "public", table: "call_logs" }, reloadSoon)
      .on("postgres_changes", { event: "*", schema: "public", table: "companies" }, reloadSoon)
      .subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [refetch]);

  return query;
}
