import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { DOCUMENTS_RECEIVED, fetchReceivedDocuments, type ReceivedDoc } from "@/lib/received-documents";
import { useUserRole } from "@/lib/roles";

const CHECK_EVERY_MS = 30_000;
const seenKey = (userId: string) => `documents_seen_${userId}`;
const notifiedKey = (userId: string) => `documents_notified_${userId}`;
const stored = (key: string) => Number(localStorage.getItem(key)) || 0;
const sharedAt = (doc: ReceivedDoc) => Date.parse(doc.shared_at);

function announce(docs: ReceivedDoc[], onView: () => void) {
  const names = new Set(docs.map((d) => d.shared_by_name));
  const sender = (names.size === 1 && docs[0].shared_by_name) || (names.size === 1 ? "Someone" : "Your colleagues");
  const verb = names.size === 1 ? "has" : "have";
  toast.info(`${sender} ${verb} shared ${docs.length === 1 ? "a file" : `${docs.length} files`} with you`, {
    description: docs.map((d) => d.name).filter(Boolean).slice(0, 3).join(", ") || undefined,
    action: { label: "View", onClick: onView },
    duration: 10_000,
  });
}

/** Tells the user about newly shared documents, and counts those shared since they last opened the Documents page. */
export function useDocumentNotifications() {
  const userId = useAuth().user?.id;
  const { isAdmin, loading } = useUserRole();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const onDocumentsPage = useRouterState({ select: (state) => state.location.pathname.startsWith("/documents") });
  // When each document that is not imported yet was shared, in milliseconds.
  const [pending, setPending] = useState<number[]>([]);
  const [seenUntil, setSeenUntil] = useState(0);

  useEffect(() => {
    setPending([]);
    setSeenUntil(userId ? stored(seenKey(userId)) : 0);
  }, [userId]);

  const check = useCallback(async () => {
    if (!userId || isAdmin || loading) return;
    let docs: ReceivedDoc[];
    try {
      docs = (await fetchReceivedDocuments(userId)).filter((d) => !d.imported_at);
    } catch (e) {
      console.error("Could not check for shared documents", e);
      return;
    }
    setPending(docs.map(sharedAt));
    // Each document is announced once, also when it was shared while the user was signed out.
    const known = Math.max(stored(notifiedKey(userId)), stored(seenKey(userId)));
    const fresh = docs.filter((d) => sharedAt(d) > known);
    if (!fresh.length) return;
    localStorage.setItem(notifiedKey(userId), String(Math.max(...fresh.map(sharedAt))));
    announce(fresh, () => void navigateRef.current({ to: "/documents", search: { tab: "received" } }));
    window.dispatchEvent(new Event(DOCUMENTS_RECEIVED));
  }, [userId, isAdmin, loading]);

  useEffect(() => {
    if (!userId || isAdmin || loading) return;
    void check();
    const channel = supabase
      .channel(`doc-shares-${userId}`)
      .on(
        "postgres_changes" as any,
        { event: "*", schema: "public", table: "document_shares", filter: `employee_id=eq.${userId}` },
        () => void check(),
      )
      .subscribe();
    // Live updates can be off or drop out, so also look regularly and when the user comes back to the tab.
    const checkIfVisible = () => { if (!document.hidden) void check(); };
    const timer = setInterval(checkIfVisible, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", checkIfVisible);
    return () => {
      supabase.removeChannel(channel);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", checkIfVisible);
    };
  }, [userId, isAdmin, loading, check]);

  // Opening the page counts as having seen everything shared so far.
  useEffect(() => {
    if (!onDocumentsPage || !userId || !pending.length) return;
    const latest = Math.max(...pending);
    if (latest <= seenUntil) return;
    localStorage.setItem(seenKey(userId), String(latest));
    setSeenUntil(latest);
  }, [onDocumentsPage, userId, pending, seenUntil]);

  return { pendingCount: onDocumentsPage ? 0 : pending.filter((time) => time > seenUntil).length };
}
