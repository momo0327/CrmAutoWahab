import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

// Cast to any because shared_documents / document_shares are not in the generated types yet
const db = supabase as any;
import { useAuth } from "@/lib/auth";
import {
  Upload,
  FileSpreadsheet,
  Trash2,
  Share2,
  CheckCircle2,
  Clock,
  X,
  Users,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";

export const Route = createFileRoute("/_admin/admin/documents")({
  component: AdminDocuments,
});

type Doc = {
  id: string;
  name: string;
  file_name: string;
  storage_path: string;
  file_size: number | null;
  mime_type: string | null;
  created_at: string;
};

type Share = {
  id: string;
  document_id: string;
  employee_id: string;
  shared_at: string;
  imported_at: string | null;
  employee_name: string | null;
  employee_email: string | null;
};

type Employee = {
  id: string;
  email: string;
  display_name: string | null;
};

function fmt(bytes: number | null) {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function AdminDocuments() {
  const { user } = useAuth();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [shares, setShares] = useState<Share[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [shareDoc, setShareDoc] = useState<Doc | null>(null);
  const [selectedEmployees, setSelectedEmployees] = useState<Set<string>>(new Set());
  const [sharing, setSharing] = useState(false);
  const [expandedDoc, setExpandedDoc] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!user) return;
    const [{ data: docsData }, { data: sharesRaw }] = await Promise.all([
      db
        .from("shared_documents")
        .select("*")
        .order("created_at", { ascending: false }),
      db
        .from("document_shares")
        .select("id,document_id,employee_id,shared_at,imported_at"),
    ]);
    setDocs((docsData as Doc[]) ?? []);

    // Enrich shares with employee profile
    const empIds: string[] = Array.from(new Set<string>((sharesRaw as any[] ?? []).map((s: any) => s.employee_id)));
    let profileMap: Record<string, { email: string; display_name: string | null }> = {};
    if (empIds.length > 0) {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("user_id,display_name")
        .in("user_id", empIds);
      (profiles ?? []).forEach((p: any) => {
        profileMap[p.user_id] = { email: "", display_name: p.display_name };
      });
    }
    // Fetch emails via admin.functions or just show user_id — we'll use profiles display_name
    const enriched: Share[] = (sharesRaw ?? []).map((s: any) => ({
      ...s,
      employee_name: profileMap[s.employee_id]?.display_name ?? null,
      employee_email: null,
    }));
    setShares(enriched);
    setLoading(false);
  }, [user]);

  const loadEmployees = useCallback(async () => {
    // Get all user IDs with the 'user' role (employees)
    const { data: roles } = await supabase
      .from("user_roles")
      .select("user_id")
      .eq("role", "user");
    const empIds = ((roles as any[]) ?? []).map((r: any) => r.user_id);
    if (empIds.length === 0) {
      setEmployees([]);
      return;
    }
    const { data: profiles } = await supabase
      .from("profiles")
      .select("user_id,display_name")
      .in("user_id", empIds)
      .order("display_name");
    setEmployees(
      ((profiles as any[]) ?? []).map((p: any) => ({
        id: p.user_id,
        email: "",
        display_name: p.display_name,
      })),
    );
  }, []);

  useEffect(() => {
    load();
    loadEmployees();
  }, [load, loadEmployees]);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || !user) return;
    setUploading(true);
    setUploadError(null);
    for (const file of Array.from(files)) {
      const path = `${user.id}/${Date.now()}_${file.name}`;
      const { error: storageErr } = await supabase.storage
        .from("documents")
        .upload(path, file);
      if (storageErr) {
        setUploadError(`Storage error: ${storageErr.message}`);
        continue;
      }
      const { error: dbErr } = await db.from("shared_documents").insert({
        uploader_id: user.id,
        name: file.name.replace(/\.[^.]+$/, ""),
        file_name: file.name,
        storage_path: path,
        file_size: file.size,
        mime_type: file.type,
      });
      if (dbErr) {
        setUploadError(`Database error: ${dbErr.message}`);
      }
    }
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
    load();
  }

  async function handleDelete(doc: Doc) {
    await supabase.storage.from("documents").remove([doc.storage_path]);
    await db.from("shared_documents").delete().eq("id", doc.id);
    load();
  }

  function openShareDialog(doc: Doc) {
    // Pre-select employees already shared with
    const already = shares.filter((s) => s.document_id === doc.id).map((s) => s.employee_id);
    setSelectedEmployees(new Set(already));
    setShareDoc(doc);
  }

  async function handleShare() {
    if (!shareDoc || !user) return;
    setSharing(true);

    const existing = shares.filter((s) => s.document_id === shareDoc.id).map((s) => s.employee_id);
    const toAdd = [...selectedEmployees].filter((id) => !existing.includes(id));
    const toRemove = existing.filter((id) => !selectedEmployees.has(id));

    if (toAdd.length > 0) {
      await db.from("document_shares").insert(
        toAdd.map((emp_id: string) => ({
          document_id: shareDoc.id,
          employee_id: emp_id,
          shared_by: user.id,
        })),
      );
    }
    if (toRemove.length > 0) {
      await db
        .from("document_shares")
        .delete()
        .eq("document_id", shareDoc.id)
        .in("employee_id", toRemove);
    }

    setSharing(false);
    setShareDoc(null);
    load();
  }

  function docShares(docId: string) {
    return shares.filter((s) => s.document_id === docId);
  }

  return (
    <div className="p-8 w-full max-w-4xl space-y-8">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl">Documents</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Upload Excel files and share them with employees.
          </p>
        </div>
        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.ods"
            multiple
            className="hidden"
            onChange={handleUpload}
          />
          <Button
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="gap-2"
          >
            <Upload className="size-4" />
            {uploading ? "Uploading…" : "Upload files"}
          </Button>
        </div>
      </header>

      {uploadError && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive flex items-start justify-between gap-3">
          <span>{uploadError}</span>
          <button onClick={() => setUploadError(null)} className="shrink-0 opacity-70 hover:opacity-100">
            <X className="size-4" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="text-muted-foreground text-sm">Loading…</div>
      ) : docs.length === 0 ? (
        <div className="rounded-lg border bg-card p-16 text-center">
          <FileSpreadsheet className="size-10 mx-auto text-muted-foreground/40 mb-3" />
          <p className="text-sm text-muted-foreground">
            No documents yet. Upload an Excel file to get started.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {docs.map((doc) => {
            const docShareList = docShares(doc.id);
            const pending = docShareList.filter((s) => !s.imported_at).length;
            const imported = docShareList.filter((s) => s.imported_at).length;
            const isExpanded = expandedDoc === doc.id;

            return (
              <div key={doc.id} className="rounded-lg border bg-card overflow-hidden">
                <div className="flex items-center gap-4 p-4">
                  <FileSpreadsheet className="size-8 text-emerald-500 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate">{doc.name}</div>
                    <div className="text-xs text-muted-foreground mt-0.5 flex items-center gap-3 flex-wrap">
                      <span>{doc.file_name}</span>
                      <span>{fmt(doc.file_size)}</span>
                      <span>{new Date(doc.created_at).toLocaleDateString()}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {docShareList.length > 0 && (
                      <button
                        onClick={() => setExpandedDoc(isExpanded ? null : doc.id)}
                        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
                      >
                        <Users className="size-3.5" />
                        <span>{docShareList.length} shared</span>
                        {pending > 0 && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 text-[10px]">
                            <Clock className="size-2.5" /> {pending} pending
                          </span>
                        )}
                        {imported > 0 && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-success/15 text-success text-[10px]">
                            <CheckCircle2 className="size-2.5" /> {imported} imported
                          </span>
                        )}
                        <ChevronDown
                          className={`size-3.5 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                        />
                      </button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5 h-8"
                      onClick={() => openShareDialog(doc)}
                    >
                      <Share2 className="size-3.5" /> Share
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                      onClick={() => handleDelete(doc)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>

                {isExpanded && docShareList.length > 0 && (
                  <div className="border-t px-4 py-3 bg-muted/30 space-y-2">
                    {docShareList.map((s) => (
                      <div key={s.id} className="flex items-center gap-3 text-sm">
                        {s.imported_at ? (
                          <CheckCircle2 className="size-4 text-success shrink-0" />
                        ) : (
                          <Clock className="size-4 text-amber-500 shrink-0" />
                        )}
                        <span className="flex-1 text-muted-foreground">
                          {s.employee_name ?? s.employee_id}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {s.imported_at
                            ? `Imported ${new Date(s.imported_at).toLocaleDateString()}`
                            : `Shared ${new Date(s.shared_at).toLocaleDateString()}`}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Share dialog */}
      <Dialog open={!!shareDoc} onOpenChange={(o) => !o && setShareDoc(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Share "{shareDoc?.name}"</DialogTitle>
            <DialogDescription>
              Select the employees who should receive this document.
            </DialogDescription>
          </DialogHeader>

          {employees.length === 0 ? (
            <p className="text-sm text-muted-foreground">No employees found.</p>
          ) : (
            <div className="space-y-1 max-h-64 overflow-y-auto">
              {employees.map((emp) => {
                const checked = selectedEmployees.has(emp.id);
                return (
                  <label
                    key={emp.id}
                    className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-muted/50 cursor-pointer"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(v) => {
                        setSelectedEmployees((prev) => {
                          const next = new Set(prev);
                          if (v) next.add(emp.id);
                          else next.delete(emp.id);
                          return next;
                        });
                      }}
                    />
                    <span className="text-sm flex-1">
                      {emp.display_name || emp.email || emp.id}
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setShareDoc(null)}>
              <X className="size-3.5 mr-1" /> Cancel
            </Button>
            <Button onClick={handleShare} disabled={sharing}>
              {sharing ? "Saving…" : "Save sharing"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
