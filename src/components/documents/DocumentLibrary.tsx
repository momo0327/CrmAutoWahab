import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, Clock, FileSpreadsheet, Loader2, Search, Share2, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { ListSkeleton } from "@/components/PageSkeletons";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { EmptyState, errorMessage, formatDate, formatSize, LoadError } from "./shared";
import { ShareDialog } from "./ShareDialog";

// shared_documents / document_shares are not in the generated types yet.
const db = supabase as any;
const EXTENSIONS = ["xlsx", "xls", "csv", "ods"];

export type LibraryDoc = {
  id: string;
  uploader_id: string;
  name: string;
  file_name: string;
  storage_path: string;
  file_size: number | null;
  created_at: string;
  document_shares: { id: string; employee_id: string; shared_at: string; imported_at: string | null }[];
};
export type Employee = { id: string; name: string };

/** Upload and share documents. Admins see everyone's documents, team leads only their own. */
export function DocumentLibrary({ scope }: { scope: "all" | "own" }) {
  const { user } = useAuth();
  const userId = user?.id;
  const [docs, setDocs] = useState<LibraryDoc[] | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [sharing, setSharing] = useState<LibraryDoc | null>(null);
  const [deleting, setDeleting] = useState<LibraryDoc | null>(null);
  const [upload, setUpload] = useState<{ done: number; total: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      let query = db
        .from("shared_documents")
        .select("id,uploader_id,name,file_name,storage_path,file_size,created_at,document_shares(id,employee_id,shared_at,imported_at)")
        .order("created_at", { ascending: false });
      if (scope === "own") query = query.eq("uploader_id", userId);
      const [docsRes, rolesRes] = await Promise.all([
        query,
        supabase.from("user_roles").select("user_id").eq("role", "user"),
      ]);
      if (docsRes.error) throw docsRes.error;
      if (rolesRes.error) throw rolesRes.error;
      const { data: profiles, error: profilesError } = await supabase
        .from("profiles")
        .select("user_id,display_name")
        .in("user_id", rolesRes.data.map((r) => r.user_id))
        .order("display_name");
      if (profilesError) throw profilesError;
      setEmployees(profiles.map((p) => ({ id: p.user_id, name: p.display_name || "Unnamed employee" })));
      setDocs(docsRes.data as LibraryDoc[]);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [userId, scope]);

  useEffect(() => { void load(); }, [load]);

  async function uploadFiles(files: File[]) {
    if (!userId || upload || !files.length) return;
    const extension = (f: File) => f.name.split(".").pop()?.toLowerCase() ?? "";
    const accepted = files.filter((f) => EXTENSIONS.includes(extension(f)));
    if (accepted.length < files.length) toast.error("Only Excel, CSV and ODS files can be uploaded.");
    if (!accepted.length) return;

    let uploaded = 0;
    for (const [i, file] of accepted.entries()) {
      setUpload({ done: i, total: accepted.length });
      // Storage keys only allow a limited character set, so the original name is kept in the database instead.
      const path = `${userId}/${crypto.randomUUID()}.${extension(file)}`;
      const { error: storageError } = await supabase.storage.from("documents").upload(path, file);
      if (storageError) {
        toast.error(`${file.name}: ${storageError.message}`);
        continue;
      }
      const { error: dbError } = await db.from("shared_documents").insert({
        uploader_id: userId,
        name: file.name.replace(/\.[^.]+$/, ""),
        file_name: file.name,
        storage_path: path,
        file_size: file.size,
        mime_type: file.type,
      });
      if (dbError) {
        await supabase.storage.from("documents").remove([path]);
        toast.error(`${file.name}: ${dbError.message}`);
        continue;
      }
      uploaded++;
    }
    setUpload(null);
    if (uploaded) toast.success(uploaded === 1 ? "Document uploaded" : `${uploaded} documents uploaded`);
    await load();
  }

  async function remove(doc: LibraryDoc) {
    const { error } = await db.from("shared_documents").delete().eq("id", doc.id).select("id").single();
    if (error) {
      toast.error(errorMessage(error));
      return;
    }
    await supabase.storage.from("documents").remove([doc.storage_path]);
    toast.success("Document deleted");
    await load();
  }

  const names = new Map(employees.map((e) => [e.id, e.name]));
  const text = q.trim().toLowerCase();
  const visible = (docs ?? []).filter((d) => !text || d.name.toLowerCase().includes(text) || d.file_name.toLowerCase().includes(text));

  return (
    <div className="space-y-5">
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
        onDrop={(e) => { e.preventDefault(); setDragging(false); void uploadFiles(Array.from(e.dataTransfer.files)); }}
        className={`rounded-xl border-2 border-dashed px-6 py-7 flex flex-wrap items-center justify-between gap-4 transition-colors ${dragging ? "border-primary bg-primary/5" : "bg-card"}`}
      >
        <div className="flex items-center gap-4">
          <Upload className="size-6 text-muted-foreground shrink-0" />
          <div>
            <p className="text-sm font-medium">Drop files here to upload</p>
            <p className="text-sm text-muted-foreground">Excel, CSV or ODS. You can add several at once.</p>
          </div>
        </div>
        <input ref={fileInput} type="file" multiple accept={EXTENSIONS.map((e) => `.${e}`).join(",")} className="hidden"
          onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; void uploadFiles(files); }} />
        <Button onClick={() => fileInput.current?.click()} disabled={!!upload} className="gap-2">
          {upload ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
          {upload ? `Uploading ${upload.done + 1} of ${upload.total}` : "Choose files"}
        </Button>
      </div>

      {error && <LoadError message={error} onRetry={load} />}

      {!docs ? (
        !error && <ListSkeleton rows={6} />
      ) : docs.length === 0 ? (
        <EmptyState icon={FileSpreadsheet} title="No documents yet">Upload a file above, then share it with your employees.</EmptyState>
      ) : (
        <>
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <input aria-label="Search documents" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search documents" className="w-full pl-9 pr-3 py-2 rounded-md border bg-card text-sm" />
          </div>
          {visible.length === 0 ? (
            <EmptyState icon={Search} title="No documents match your search" />
          ) : (
            <div className="rounded-xl border bg-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="text-left font-medium px-4 py-3">Document</th>
                    <th className="text-left font-medium px-4 py-3">Uploaded</th>
                    <th className="text-left font-medium px-4 py-3">Shared with</th>
                    <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {visible.map((doc) => {
                    const shares = doc.document_shares;
                    const imported = shares.filter((s) => s.imported_at).length;
                    const open = expanded === doc.id && shares.length > 0;
                    return (
                      <Fragment key={doc.id}>
                        <tr className="hover:bg-muted/30">
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-3">
                              <FileSpreadsheet className="size-5 text-success shrink-0" />
                              <div className="min-w-0">
                                <div className="font-medium break-words">{doc.name}</div>
                                <div className="text-xs text-muted-foreground">{doc.file_name.split(".").pop()?.toUpperCase()}, {formatSize(doc.file_size)}</div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-muted-foreground whitespace-nowrap">{formatDate(doc.created_at)}</td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            {shares.length === 0 ? (
                              <span className="text-muted-foreground">Not shared</span>
                            ) : (
                              <button onClick={() => setExpanded(open ? null : doc.id)} aria-expanded={open} className="inline-flex items-center gap-2 hover:underline">
                                {imported === shares.length ? <CheckCircle2 className="size-4 text-success" /> : <Clock className="size-4 text-warning" />}
                                {imported} of {shares.length} imported
                                <ChevronDown className={`size-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
                              </button>
                            )}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center justify-end gap-2">
                              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setSharing(doc)}><Share2 className="size-3.5" /> Share</Button>
                              {doc.uploader_id === userId && (
                                <Button size="sm" variant="ghost" aria-label={`Delete ${doc.name}`} className="text-muted-foreground hover:text-destructive hover:bg-destructive/10" onClick={() => setDeleting(doc)}><Trash2 className="size-4" /></Button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {open && (
                          <tr className="bg-muted/30">
                            <td colSpan={4} className="px-4 py-3">
                              <ul className="grid gap-x-8 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
                                {shares.map((s) => (
                                  <li key={s.id} className="flex items-center gap-2">
                                    {s.imported_at ? <CheckCircle2 className="size-4 text-success shrink-0" /> : <Clock className="size-4 text-warning shrink-0" />}
                                    <span className="truncate">{names.get(s.employee_id) ?? "Former employee"}</span>
                                    <span className="ml-auto text-xs text-muted-foreground whitespace-nowrap">
                                      {s.imported_at ? `Imported ${formatDate(s.imported_at)}` : `Shared ${formatDate(s.shared_at)}`}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {sharing && userId && (
        <ShareDialog key={sharing.id} doc={sharing} userId={userId} employees={employees.filter((e) => e.id !== userId)}
          onClose={() => setSharing(null)} onSaved={() => { setSharing(null); void load(); }} />
      )}

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The file is removed for everyone it was shared with. Companies that were already imported from it are kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleting && void remove(deleting)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete document</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
