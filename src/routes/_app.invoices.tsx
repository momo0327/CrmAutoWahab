import { createFileRoute, Navigate } from "@tanstack/react-router";
import { InvoicesPage } from "@/components/invoices/InvoicesPage";
import { useUserRole } from "@/lib/roles";

export const Route = createFileRoute("/_app/invoices")({ component: TeamLeadInvoices });

function TeamLeadInvoices() {
  const { isTeamLead } = useUserRole();
  return isTeamLead ? <InvoicesPage /> : <Navigate to="/" />;
}
