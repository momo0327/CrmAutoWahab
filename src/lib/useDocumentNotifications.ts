import { useCallback, useEffect, useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useUserRole } from "@/lib/roles";
import { toast } from "sonner";

const db = supabase as any;

const seenKey = (userId: string) => `documents_seen_${userId}`;

/** Tells the user about newly shared documents, and counts those shared since they last opened the Documents page. */
export function useDocumentNotifications() {
  const userId = useAuth().user?.id;
  const { isAdmin } = useUserRole();
  const navigate = useNavigate();
  const onDocumentsPage = useRouterState({ select: (state) => state.location.pathname.startsWith("/documents") });
  // When each document that is not imported yet was shared, in milliseconds.
  const [pending, setPending] = useState<number[]>([]);
  const [seenUntil, setSeenUntil] = useState(0);

  useEffect(() => {
    setPending([]);
    setSeenUntil(userId ? Number(localStorage.getItem(seenKey(userId))) || 0 : 0);
  }, [userId]);

  const fetchPending = useCallback(async () => {
    if (!userId || isAdmin) return;
    const { data } = await db
      .from("document_shares")
      .select("shared_at")
      .eq("employee_id", userId)
      .is("imported_at", null);
    if (data) setPending((data as { shared_at: string }[]).map((share) => Date.parse(share.shared_at)));
  }, [userId, isAdmin]);

  useEffect(() => {
    fetchPending();
  }, [fetchPending]);

  // Opening the page counts as having seen everything shared so far.
  useEffect(() => {
    if (!onDocumentsPage || !userId || !pending.length) return;
    const latest = Math.max(...pending);
    if (latest <= seenUntil) return;
    localStorage.setItem(seenKey(userId), String(latest));
    setSeenUntil(latest);
  }, [onDocumentsPage, userId, pending, seenUntil]);

  useEffect(() => {
    if (!userId || isAdmin) return;

    const channel = supabase
      .channel(`doc-shares-${userId}`)
      .on(
        "postgres_changes" as any,
        {
          event: "INSERT",
          schema: "public",
          table: "document_shares",
          filter: `employee_id=eq.${userId}`,
        },
        async (payload: any) => {
          fetchPending();
          // Fetch the document name and sharer name
          const docId = payload.new?.document_id;
          const sharedBy = payload.new?.shared_by;

          let docName = "a document";
          let sharerName = "Your team lead";

          if (docId) {
            const { data } = await db.from("shared_documents").select("name").eq("id", docId).maybeSingle();
            if (data?.name) docName = `"${data.name}"`;
          }
          if (sharedBy) {
            const { data } = await supabase.from("profiles").select("display_name").eq("user_id", sharedBy).maybeSingle();
            if ((data as any)?.display_name) sharerName = (data as any).display_name;
          }

          toast.info(`${sharerName} shared ${docName} with you`, {
            description: "Go to Documents to import it into your pipeline.",
            action: { label: "View", onClick: () => navigate({ to: "/documents" }) },
            duration: 8000,
          });

        },
      )
      .on(
        "postgres_changes" as any,
        {
          event: "UPDATE",
          schema: "public",
          table: "document_shares",
          filter: `employee_id=eq.${userId}`,
        },
        () => {
          // Recount when imported_at is set
          fetchPending();
        },
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [userId, isAdmin, fetchPending, navigate]);

  return { pendingCount: onDocumentsPage ? 0 : pending.filter((sharedAt) => sharedAt > seenUntil).length };
}
