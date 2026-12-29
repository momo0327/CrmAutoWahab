import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { DocumentInbox } from "@/components/documents/DocumentInbox";
import { DocumentLibrary } from "@/components/documents/DocumentLibrary";
import { DocumentsHeader } from "@/components/documents/shared";
import { ListSkeleton } from "@/components/PageSkeletons";
import { useAuth } from "@/lib/auth";
import { DOCUMENTS_RECEIVED, fetchReceivedDocuments } from "@/lib/received-documents";
import { useUserRole } from "@/lib/roles";

const TABS = { own: "My documents", received: "Received" };
type Tab = keyof typeof TABS;

export const Route = createFileRoute("/_app/documents")({
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } =>
    search.tab === "own" || search.tab === "received" ? { tab: search.tab } : {},
  component: DocumentsPage,
});

function DocumentsPage() {
  const { isTeamLead } = useUserRole();
  const userId = useAuth().user?.id;
  const navigate = Route.useNavigate();
  const chosen = Route.useSearch().tab;
  // Null until it is known, so the page can open on the tab where something is waiting.
  const [waiting, setWaiting] = useState<number | null>(null);
  const [startTab, setStartTab] = useState<Tab | null>(null);
  const tab = chosen ?? startTab;

  useEffect(() => {
    if (!isTeamLead || !userId) return;
    let cancelled = false;
    async function count() {
      const docs = await fetchReceivedDocuments(userId!).catch(() => []);
      if (cancelled) return;
      const left = docs.filter((d) => !d.imported_at).length;
      setWaiting(left);
      setStartTab((current) => current ?? (left > 0 ? "received" : "own"));
    }
    void count();
    window.addEventListener(DOCUMENTS_RECEIVED, count);
    return () => {
      cancelled = true;
      window.removeEventListener(DOCUMENTS_RECEIVED, count);
    };
  }, [isTeamLead, userId, chosen]);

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
          <button key={t} onClick={() => navigate({ search: { tab: t }, replace: true })} aria-current={tab === t ? "page" : undefined}
            className={`px-4 py-2 -mb-px text-sm font-medium border-b-2 ${tab === t ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {TABS[t]}{t === "received" && !!waiting && ` (${waiting})`}
          </button>
        ))}
      </nav>
      {!tab ? <ListSkeleton rows={6} /> : tab === "own" ? <DocumentLibrary scope="own" /> : <DocumentInbox />}
    </div>
  );
}
