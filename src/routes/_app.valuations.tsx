import { useEffect } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ValuationsSkeleton } from "@/components/PageSkeletons";
import { Valuations } from "@/components/valuations/Valuations";
import { useUserRole } from "@/lib/roles";

export const Route = createFileRoute("/_app/valuations")({ component: ValuationsPage });

function ValuationsPage() {
  const { isTeamLead, loading } = useUserRole();
  const navigate = useNavigate();
  const allowed = !loading && isTeamLead;

  useEffect(() => {
    if (!loading && !isTeamLead) navigate({ to: "/" });
  }, [loading, isTeamLead, navigate]);

  return allowed ? <Valuations /> : <ValuationsSkeleton />;
}
