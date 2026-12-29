import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, FileSpreadsheet, Inbox, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { ListSkeleton } from "@/components/PageSkeletons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth";
import { importCompanies, parseExcelBlob, type ParsedRow } from "@/lib/document-import";
import { DOCUMENTS_RECEIVED, fetchReceivedDocuments, type ReceivedDoc } from "@/lib/received-documents";
import { EmptyState, errorMessage, formatDate, formatSize, LoadError } from "./shared";

const db = supabase as any;
const PREVIEW_ROWS = 50;

async function downloadDocument(path: string) {
  const { data, error } = await supabase.storage.from("documents").download(path);
  if (error || !data) throw new Error("The file could not be downloaded.");
  return data;
}

/** Documents shared with the signed-in user, which can be imported into their companies. */
export function DocumentInbox() {
  const { user } = useAuth();
  const userId = user?.id;
  const navigate = useNavigate();
  const [docs, setDocs] = useState<ReceivedDoc[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ doc: ReceivedDoc; rows: ParsedRow[] } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      setDocs(await fetchReceivedDocuments(userId));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [userId]);

  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener(DOCUMENTS_RECEIVED, refresh);
    return () => window.removeEventListener(DOCUMENTS_RECEIVED, refresh);
  }, [load]);

  async function openPreview(doc: ReceivedDoc) {
    if (!doc.storage_path) return;
    setOpening(doc.id);
    try {
      const rows = await parseExcelBlob(await downloadDocument(doc.storage_path));
      if (rows.length) setPreview({ doc, rows });
      else toast.error("No companies found in this file. It needs a 'Namn' and an 'Organisationsnr' column.");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setOpening(null);
  }

  async function confirmImport() {
    if (!userId || !preview) return;
    setProgress({ done: 0, total: preview.rows.length });
    try {
      const { inserted, skipped } = await importCompanies(userId, preview.rows, (done, total) => setProgress({ done, total }));
      const { error } = await db.from("document_shares").update({ imported_at: new Date().toISOString() }).eq("id", preview.doc.id);
      if (error) throw error;
      if (inserted) toast.success(`Imported ${inserted} companies${skipped ? `. ${skipped} already existed` : ""}.`);
      else toast.info("You already have all the companies in this document.");
      setPreview(null);
      if (inserted) navigate({ to: "/companies" });
      else await load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setProgress(null);
  }

  if (error && !docs) return <LoadError message={error} onRetry={load} />;
  if (!docs) return <ListSkeleton rows={6} />;
  if (docs.length === 0)
    return <EmptyState icon={Inbox} title="Nothing shared with you yet">You'll get a notification when a document arrives.</EmptyState>;

  const sections = [
    { title: "Waiting to be imported", docs: docs.filter((d) => !d.imported_at) },
    { title: "Imported", docs: docs.filter((d) => d.imported_at) },
  ];
  const extra = (preview?.rows.length ?? 0) - PREVIEW_ROWS;

  return (
    <div className="space-y-8">
      {sections.filter((s) => s.docs.length > 0).map((section) => (
        <section key={section.title} className="space-y-3">
          <h2 className="text-lg">{section.title} ({section.docs.length})</h2>
          <ul className="rounded-xl border bg-card divide-y">
            {section.docs.map((d) => {
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5">
                  <FileSpreadsheet className={`size-5 shrink-0 ${d.imported_at ? "text-muted-foreground" : "text-success"}`} />
                  <div className="flex-1 min-w-48">
                    <div className="text-sm font-medium break-words">{d.name ?? "Shared document"}</div>
                    <div className="text-xs text-muted-foreground">
                      {d.storage_path
                        ? <>{formatSize(d.file_size)}, shared {d.shared_by_name && `by ${d.shared_by_name} `}{formatDate(d.shared_at)}{d.imported_at && `, imported ${formatDate(d.imported_at)}`}</>
                        : "This file can't be opened. Ask the person who shared it to share it again."}
                    </div>
                  </div>
                  <Button size="sm" variant={d.imported_at ? "outline" : "default"} className="gap-1.5" disabled={opening !== null || !d.storage_path} onClick={() => openPreview(d)}>
                    {opening === d.id ? <Loader2 className="size-3.5 animate-spin" /> : <ArrowRight className="size-3.5" />}
                    {d.imported_at ? "Import again" : "Import to companies"}
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <Dialog open={!!preview} onOpenChange={(o) => !o && !progress && setPreview(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="pr-6 break-words">Import {preview?.doc.name}</DialogTitle>
            <DialogDescription>{preview?.rows.length} companies found. Ones you already have are skipped.</DialogDescription>
          </DialogHeader>
          <ul className="rounded-lg border max-h-64 overflow-y-auto divide-y text-sm">
            {preview?.rows.slice(0, PREVIEW_ROWS).map((r, i) => (
              <li key={i} className="px-3 py-2 flex justify-between gap-3">
                <span className="truncate">{r.name}</span>
                <span className="text-muted-foreground tabular-nums shrink-0">{r.org_number ?? "—"}</span>
              </li>
            ))}
            {extra > 0 && <li className="px-3 py-2 text-muted-foreground">and {extra} more</li>}
          </ul>
          {progress && (
            <div className="space-y-1.5">
              <div className="text-xs text-muted-foreground tabular-nums">{progress.done} of {progress.total} companies</div>
              <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                <div className="h-full bg-primary transition-all" style={{ width: `${(progress.done / Math.max(progress.total, 1)) * 100}%` }} />
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setPreview(null)} disabled={!!progress}>Cancel</Button>
            <Button onClick={confirmImport} disabled={!!progress} className="gap-2">
              {progress && <Loader2 className="size-4 animate-spin" />} Import companies
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
