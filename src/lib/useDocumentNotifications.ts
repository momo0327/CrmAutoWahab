import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useUserRole } from "@/lib/roles";
import { toast } from "sonner";

const db = supabase as any;

export function useDocumentNotifications() {
  const userId = useAuth().user?.id;
  const { isAdmin } = useUserRole();
  const navigate = useNavigate();
  const [pendingCount, setPendingCount] = useState(0);

  const fetchCount = useCallback(async () => {
    if (!userId || isAdmin) return;
    const { data } = await db
      .from("document_shares")
      .select("id")
      .eq("employee_id", userId)
      .is("imported_at", null);
    setPendingCount((data as any[] ?? []).length);
  }, [userId, isAdmin]);

  useEffect(() => {
    fetchCount();
  }, [fetchCount]);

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

          setPendingCount((c) => c + 1);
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
          fetchCount();
        },
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [userId, isAdmin, fetchCount, navigate]);

  return { pendingCount };
}
