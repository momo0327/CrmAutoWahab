import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { DocumentInbox } from "@/components/documents/DocumentInbox";
import { DocumentLibrary } from "@/components/documents/DocumentLibrary";
import { DocumentsHeader } from "@/components/documents/shared";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useUserRole } from "@/lib/roles";

export const Route = createFileRoute("/_app/documents")({ component: DocumentsPage });

const TABS = { own: "My documents", received: "Received" };
type Tab = keyof typeof TABS;

function DocumentsPage() {
  const { isTeamLead } = useUserRole();
  const { user } = useAuth();
  const userId = user?.id;
  const [tab, setTab] = useState<Tab>("own");
  const [waiting, setWaiting] = useState(0);

  useEffect(() => {
    if (!isTeamLead || !userId) return;
    let cancelled = false;
    // document_shares is not in the generated types yet.
    (supabase as any)
      .from("document_shares")
      .select("id", { count: "exact", head: true })
      .eq("employee_id", userId)
      .is("imported_at", null)
      .then(({ count }: { count: number | null }) => { if (!cancelled) setWaiting(count ?? 0); });
    return () => { cancelled = true; };
  }, [isTeamLead, userId, tab]);

  if (!isTeamLead)
    return (
      <div className="p-8 space-y-6 w-full">
        <DocumentsHeader description="Company lists shared with you, ready to import." />
        <DocumentInbox />
      </div>
    );

  return (
    <div className="p-8 space-y-6 w-full">
      <DocumentsHeader description="Share company lists with your employees, or import ones shared with you." />
      <nav className="flex gap-1 border-b">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)} aria-current={tab === t ? "page" : undefined}
            className={`px-4 py-2 -mb-px text-sm font-medium border-b-2 ${tab === t ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {TABS[t]}{t === "received" && waiting > 0 && ` (${waiting})`}
          </button>
        ))}
      </nav>
      {tab === "own" ? <DocumentLibrary scope="own" /> : <DocumentInbox />}
    </div>
  );
}
