import { supabase } from "@/integrations/supabase/client";

export type ReceivedDoc = {
  id: string;
  shared_at: string;
  imported_at: string | null;
  // Null when the document's details could not be read. The row is still shown, never silently left out.
  name: string | null;
  storage_path: string | null;
  file_size: number | null;
  shared_by_name: string | null;
};

/** Sent on window when something new has been shared, so an open Documents page can refresh. */
export const DOCUMENTS_RECEIVED = "documents-received";

/** Everything shared with the signed-in user, newest first. */
export async function fetchReceivedDocuments(userId: string): Promise<ReceivedDoc[]> {
  // These tables and the function are not in the generated types yet.
  const db = supabase as any;
  const { data, error } = await db.rpc("received_documents");
  if (!error) return data ?? [];
  // PGRST202: the function is not in the database yet (20261229230000_received_documents.sql).
  if (error.code !== "PGRST202") throw error;
  const old = await db
    .from("document_shares")
    .select("id,shared_at,imported_at,shared_documents(name,storage_path,file_size)")
    .eq("employee_id", userId)
    .order("shared_at", { ascending: false });
  if (old.error) throw old.error;
  return (old.data as any[]).map(({ shared_documents: file, ...share }) => ({
    ...share,
    name: file?.name ?? null,
    storage_path: file?.storage_path ?? null,
    file_size: file?.file_size ?? null,
    shared_by_name: null,
  }));
}
