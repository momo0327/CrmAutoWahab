import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useUserRole } from "@/lib/roles";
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
  Inbox,
  Loader2,
  ArrowRight,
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
import { toast } from "sonner";

// Cast to any because shared_documents / document_shares are not in the generated types yet
const db = supabase as any;

// ─── Excel parsing (mirrors ImportDialog logic) ───────────────────────────────
const NAME_KEYS = ["namn", "name", "company", "företag", "foretag", "company name"];
const ORG_KEYS = ["organisationsnr", "orgnr", "org number", "org_number", "organisationsnummer", "org no", "org"];

function normalizeOrg(s: string | null | undefined): string | null {
  if (!s) return null;
  const digits = String(s).replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length === 10) return `${digits.slice(0, 6)}-${digits.slice(6)}`;
  return digits;
}

type ParsedRow = { name: string; org_number: string | null };

async function parseExcelBlob(blob: Blob): Promise<ParsedRow[]> {
  const buf = await blob.arrayBuffer();
  const wb = XLSX.read(buf);
  const collected: ParsedRow[] = [];
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const aoa: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false });
    if (!aoa.length) continue;
    const norm = (aoa[0] ?? []).map((h: any) => String(h ?? "").trim().toLowerCase());
    const nameIdx = norm.findIndex((h: string) => NAME_KEYS.some((k) => h === k || h.includes(k)));
    const orgIdx = norm.findIndex((h: string) => ORG_KEYS.some((k) => h === k || h.includes(k)));
    if (nameIdx === -1) continue;
    for (let i = 1; i < aoa.length; i++) {
      const r = aoa[i];
      if (!r) continue;
      const rawName = r[nameIdx];
      if (rawName == null || String(rawName).trim() === "") continue;
      const name = String(rawName).trim();
      const org = orgIdx !== -1 ? normalizeOrg(r[orgIdx] != null ? String(r[orgIdx]) : null) : null;
      if (!org) continue;
      const firstDigit = org.replace(/\D/g, "")[0];
      if (!firstDigit || !["2", "3", "5"].includes(firstDigit)) continue;
      collected.push({ name, org_number: org });
    }
  }
  const seen = new Set<string>();
  return collected.filter((r) => {
    const key = (r.org_number || r.name).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const Route = createFileRoute("/_app/documents")({
  component: DocumentsPage,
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
};

type Employee = {
  id: string;
  display_name: string | null;
};

type SharedDoc = {
  share_id: string;
  document_id: string;
  shared_at: string;
  imported_at: string | null;
  name: string;
  file_name: string;
  storage_path: string;
  file_size: number | null;
};

function fmt(bytes: number | null) {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function DocumentsPage() {
  const { isTeamLead } = useUserRole();
  return isTeamLead ? <TeamLeadDocuments /> : <EmployeeDocuments />;
}

// ─── Team lead view ───────────────────────────────────────────────────────────

function TeamLeadDocuments() {
  const { user } = useAuth();
  const [tab, setTab] = useState<"mine" | "received">("mine");
  const [docs, setDocs] = useState<Doc[]>([]);
  const [shares, setShares] = useState<Share[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [receivedDocs, setReceivedDocs] = useState<SharedDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [shareDoc, setShareDoc] = useState<Doc | null>(null);
  const [selectedEmployees, setSelectedEmployees] = useState<Set<string>>(new Set());
  const [sharing, setSharing] = useState(false);
  const [expandedDoc, setExpandedDoc] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [receivedImportPreview, setReceivedImportPreview] = useState<{ doc: SharedDoc; rows: ParsedRow[] } | null>(null);
  const [receivedImporting, setReceivedImporting] = useState(false);
  const [receivedImportProgress, setReceivedImportProgress] = useState<{ done: number; total: number } | null>(null);
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!user) return;
    const [{ data: docsData }, { data: sharesRaw }] = await Promise.all([
      db
        .from("shared_documents")
        .select("*")
        .eq("uploader_id", user.id)
        .order("created_at", { ascending: false }),
      db
        .from("document_shares")
        .select("id,document_id,employee_id,shared_at,imported_at")
        .eq("shared_by", user.id),
    ]);
    setDocs((docsData as Doc[]) ?? []);

    const empIds: string[] = Array.from(
      new Set<string>((sharesRaw as any[] ?? []).map((s: any) => s.employee_id)),
    );
    let profileMap: Record<string, string | null> = {};
    if (empIds.length > 0) {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("user_id,display_name")
        .in("user_id", empIds);
      (profiles ?? []).forEach((p: any) => {
        profileMap[p.user_id] = p.display_name;
      });
    }
    const enriched: Share[] = (sharesRaw as any[] ?? []).map((s: any) => ({
      ...s,
      employee_name: profileMap[s.employee_id] ?? null,
    }));
    setShares(enriched);

    // Also load documents shared with this team lead by others
    const { data: inboundShares } = await db
      .from("document_shares")
      .select("id,document_id,shared_at,imported_at")
      .eq("employee_id", user.id);
    if (inboundShares && (inboundShares as any[]).length > 0) {
      const inboundDocIds = (inboundShares as any[]).map((s: any) => s.document_id);
      const { data: inboundDocRows } = await db
        .from("shared_documents")
        .select("id,name,file_name,storage_path,file_size")
        .in("id", inboundDocIds);
      const inboundDocMap: Record<string, any> = {};
      (inboundDocRows ?? []).forEach((d: any) => (inboundDocMap[d.id] = d));
      setReceivedDocs(
        (inboundShares as any[])
          .map((s: any) => {
            const doc = inboundDocMap[s.document_id];
            if (!doc) return null;
            return {
              share_id: s.id,
              document_id: s.document_id,
              shared_at: s.shared_at,
              imported_at: s.imported_at,
              name: doc.name,
              file_name: doc.file_name,
              storage_path: doc.storage_path,
              file_size: doc.file_size,
            };
          })
          .filter(Boolean) as SharedDoc[],
      );
    } else {
      setReceivedDocs([]);
    }

    setLoading(false);
  }, [user]);

  const loadEmployees = useCallback(async () => {
    if (!user) return;
    const { data: roles } = await supabase
      .from("user_roles")
      .select("user_id,role");
    const empIds = ((roles as any[]) ?? [])
      .filter((r: any) => r.role === "user")
      .map((r: any) => r.user_id)
      .filter((id: string) => id !== user.id);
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
        display_name: p.display_name,
      })),
    );
  }, [user]);

  useEffect(() => {
    load();
    loadEmployees();
  }, [load, loadEmployees]);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || !user) return;
    setUploading(true);
    setUploadError(null);
    let hadError = false;
    for (const file of Array.from(files)) {
      const path = `${user.id}/${Date.now()}_${file.name}`;
      const { error: storageErr } = await supabase.storage
        .from("documents")
        .upload(path, file);
      if (storageErr) {
        setUploadError(`Storage error: ${storageErr.message}`);
        hadError = true;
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
        hadError = true;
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
    const already = shares.filter((s) => s.document_id === doc.id).map((s) => s.employee_id);
    setSelectedEmployees(new Set(already));
    setShareDoc(doc);
  }

  async function handleShare() {
    if (!shareDoc || !user) return;
    setSharing(true);

    const existing = shares
      .filter((s) => s.document_id === shareDoc.id)
      .map((s) => s.employee_id);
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

  async function handleImportReceived(doc: SharedDoc) {
    if (!user) return;
    setDownloading(doc.share_id);
    const { data: urlData } = supabase.storage.from("documents").getPublicUrl(doc.storage_path);
    const res = await fetch(urlData.publicUrl);
    if (!res.ok) {
      toast.error("Failed to load file: " + res.statusText);
      setDownloading(null);
      return;
    }
    const data = await res.blob();
    const rows = await parseExcelBlob(data);
    setDownloading(null);
    if (!rows.length) {
      toast.error("No companies found in this file. Make sure it has a 'Namn' and 'Organisationsnr' column.");
      return;
    }
    setReceivedImportPreview({ doc, rows });
  }

  async function confirmReceivedImport() {
    if (!user || !receivedImportPreview) return;
    setReceivedImporting(true);
    const existingOrgs = new Set<string>();
    let from = 0;
    const PAGE = 1000;
    for (;;) {
      const { data } = await supabase.from("companies").select("org_number").eq("user_id", user.id).not("org_number", "is", null).range(from, from + PAGE - 1);
      if (!data || data.length === 0) break;
      for (const c of data) if (c.org_number) existingOrgs.add(c.org_number.toLowerCase());
      if (data.length < PAGE) break;
      from += PAGE;
    }
    const fresh = receivedImportPreview.rows.filter((r) => !r.org_number || !existingOrgs.has(r.org_number.toLowerCase()));
    const skipped = receivedImportPreview.rows.length - fresh.length;
    if (fresh.length === 0) {
      toast.info(`All ${skipped} companies already exist.`);
      setReceivedImporting(false);
      setReceivedImportPreview(null);
      return;
    }
    let inserted = 0;
    const BATCH = 500;
    for (let i = 0; i < fresh.length; i += BATCH) {
      const { data, error } = await supabase.from("companies").insert(fresh.slice(i, i + BATCH).map((r) => ({ ...r, user_id: user.id }))).select("id");
      if (error) { toast.error(error.message); setReceivedImporting(false); setReceivedImportProgress(null); return; }
      inserted += data?.length ?? 0;
      setReceivedImportProgress({ done: inserted, total: fresh.length });
    }
    await db.from("document_shares").update({ imported_at: new Date().toISOString() }).eq("id", receivedImportPreview.doc.share_id);
    toast.success(`Imported ${inserted} companies${skipped ? ` (${skipped} already existed)` : ""}.`);
    setReceivedImporting(false);
    setReceivedImportProgress(null);
    setReceivedImportPreview(null);
    load();
    navigate({ to: "/companies" });
  }

  const pendingReceived = receivedDocs.filter((d) => !d.imported_at);
  const importedReceived = receivedDocs.filter((d) => d.imported_at);

  return (
    <div className="p-8 w-full max-w-4xl space-y-8">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl">Documents</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Upload and share files, or view documents shared with you.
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

      {/* Tab switcher */}
      <div className="flex gap-1 border-b">
        <button
          onClick={() => setTab("mine")}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${tab === "mine" ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
        >
          My Documents
        </button>
        <button
          onClick={() => setTab("received")}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${tab === "received" ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
        >
          Received
          {pendingReceived.length > 0 && (
            <span className="rounded-full bg-amber-500/20 text-amber-600 text-[10px] px-1.5 py-0.5 font-medium">
              {pendingReceived.length}
            </span>
          )}
        </button>
      </div>

      {uploadError && tab === "mine" && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive flex items-start justify-between gap-3">
          <span>{uploadError}</span>
          <button onClick={() => setUploadError(null)} className="shrink-0 opacity-70 hover:opacity-100">
            <X className="size-4" />
          </button>
        </div>
      )}

      {/* Received tab */}
      {tab === "received" && (
        loading ? (
          <div className="text-muted-foreground text-sm">Loading…</div>
        ) : receivedDocs.length === 0 ? (
          <div className="rounded-lg border bg-card p-16 text-center">
            <Inbox className="size-10 mx-auto text-muted-foreground/40 mb-3" />
            <p className="text-sm text-muted-foreground">No documents have been shared with you yet.</p>
          </div>
        ) : (
          <div className="space-y-6">
            {pendingReceived.length > 0 && (
              <section>
                <h2 className="text-xs uppercase tracking-widest text-muted-foreground mb-3 flex items-center gap-2">
                  <Clock className="size-3.5" /> Awaiting import
                  <span className="rounded-full bg-amber-500/20 text-amber-600 text-[10px] px-1.5 py-0.5 font-medium">{pendingReceived.length}</span>
                </h2>
                <div className="space-y-2">
                  {pendingReceived.map((doc) => (
                    <DocRow key={doc.share_id} doc={doc} onImport={handleImportReceived} downloading={downloading === doc.share_id} />
                  ))}
                </div>
              </section>
            )}
            {importedReceived.length > 0 && (
              <section>
                <h2 className="text-xs uppercase tracking-widest text-muted-foreground mb-3 flex items-center gap-2">
                  <CheckCircle2 className="size-3.5 text-success" /> Imported
                </h2>
                <div className="space-y-2">
                  {importedReceived.map((doc) => (
                    <DocRow key={doc.share_id} doc={doc} onImport={handleImportReceived} downloading={downloading === doc.share_id} done />
                  ))}
                </div>
              </section>
            )}
          </div>
        )
      )}

      {/* My Documents tab */}
      {tab === "mine" && loading ? (
        <div className="text-muted-foreground text-sm">Loading…</div>
      ) : tab === "mine" && docs.length === 0 ? (
        <div className="rounded-lg border bg-card p-16 text-center">
          <FileSpreadsheet className="size-10 mx-auto text-muted-foreground/40 mb-3" />
          <p className="text-sm text-muted-foreground">
            No documents yet. Upload an Excel file to get started.
          </p>
        </div>
      ) : tab === "mine" ? (
        <div className="space-y-2">
          {docs.map((doc) => {
            const docShareList = docShares(doc.id);
            const pendingCount = docShareList.filter((s) => !s.imported_at).length;
            const importedCount = docShareList.filter((s) => s.imported_at).length;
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
                        {pendingCount > 0 && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 text-[10px]">
                            <Clock className="size-2.5" /> {pendingCount} pending
                          </span>
                        )}
                        {importedCount > 0 && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-success/15 text-success text-[10px]">
                            <CheckCircle2 className="size-2.5" /> {importedCount} imported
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
      ) : null}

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
                      {emp.display_name || emp.id}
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

      {/* Received import preview dialog */}
      <Dialog open={!!receivedImportPreview} onOpenChange={(o) => !o && !receivedImporting && setReceivedImportPreview(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Import "{receivedImportPreview?.doc.name}" to Companies</DialogTitle>
            <DialogDescription>{receivedImportPreview?.rows.length} companies found.</DialogDescription>
          </DialogHeader>
          <div className="rounded-md border bg-muted/30 max-h-56 overflow-y-auto text-sm">
            <div className="px-3 py-2 text-xs text-muted-foreground border-b sticky top-0 bg-muted/50">Preview</div>
            <ul className="divide-y">
              {(receivedImportPreview?.rows ?? []).slice(0, 50).map((r, i) => (
                <li key={i} className="px-3 py-1.5 flex justify-between gap-3">
                  <span className="truncate">{r.name}</span>
                  <span className="text-xs text-muted-foreground shrink-0">{r.org_number ?? "—"}</span>
                </li>
              ))}
              {(receivedImportPreview?.rows.length ?? 0) > 50 && (
                <li className="px-3 py-1.5 text-xs text-muted-foreground italic">…and {(receivedImportPreview?.rows.length ?? 0) - 50} more</li>
              )}
            </ul>
          </div>
          {receivedImportProgress && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Importing…</span>
                <span>{receivedImportProgress.done} / {receivedImportProgress.total}</span>
              </div>
              <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                <div className="h-full bg-primary transition-all" style={{ width: `${(receivedImportProgress.done / Math.max(receivedImportProgress.total, 1)) * 100}%` }} />
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => setReceivedImportPreview(null)} disabled={receivedImporting}>Cancel</Button>
            <Button onClick={confirmReceivedImport} disabled={receivedImporting} className="gap-2">
              {receivedImporting ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
              {receivedImporting ? "Importing…" : `Import ${receivedImportPreview?.rows.length ?? ""} companies`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── Employee inbox view ──────────────────────────────────────────────────────

function EmployeeDocuments() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [docs, setDocs] = useState<SharedDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [importPreview, setImportPreview] = useState<{ doc: SharedDoc; rows: ParsedRow[] } | null>(null);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    const { data: shares } = await db
      .from("document_shares")
      .select("id,document_id,shared_at,imported_at,shared_by")
      .eq("employee_id", user.id)
      .order("shared_at", { ascending: false });

    if (!shares || shares.length === 0) {
      setDocs([]);
      setLoading(false);
      return;
    }

    const docIds = (shares as any[]).map((s) => s.document_id);
    const { data: docRows } = await db
      .from("shared_documents")
      .select("id,name,file_name,storage_path,file_size")
      .in("id", docIds);

    const docMap: Record<string, any> = {};
    (docRows ?? []).forEach((d: any) => (docMap[d.id] = d));

    const enriched: SharedDoc[] = (shares as any[])
      .map((s) => {
        const doc = docMap[s.document_id];
        if (!doc) return null;
        return {
          share_id: s.id,
          document_id: s.document_id,
          shared_at: s.shared_at,
          imported_at: s.imported_at,
          name: doc.name,
          file_name: doc.file_name,
          storage_path: doc.storage_path,
          file_size: doc.file_size,
        };
      })
      .filter(Boolean) as SharedDoc[];

    setDocs(enriched);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleImport(doc: SharedDoc) {
    if (!user) return;
    setDownloading(doc.share_id);
    const { data: urlData } = supabase.storage.from("documents").getPublicUrl(doc.storage_path);
    const res = await fetch(urlData.publicUrl);
    if (!res.ok) {
      toast.error("Failed to load file: " + res.statusText);
      setDownloading(null);
      return;
    }
    const data = await res.blob();
    const rows = await parseExcelBlob(data);
    setDownloading(null);
    if (!rows.length) {
      toast.error("No companies found in this file. Make sure it has a 'Namn' and 'Organisationsnr' column.");
      return;
    }
    setImportPreview({ doc, rows });
  }

  async function confirmImport() {
    if (!user || !importPreview) return;
    setImporting(true);
    // Dedupe against existing companies
    const existingOrgs = new Set<string>();
    let from = 0;
    const PAGE = 1000;
    for (;;) {
      const { data } = await supabase.from("companies").select("org_number").eq("user_id", user.id).not("org_number", "is", null).range(from, from + PAGE - 1);
      if (!data || data.length === 0) break;
      for (const c of data) if (c.org_number) existingOrgs.add(c.org_number.toLowerCase());
      if (data.length < PAGE) break;
      from += PAGE;
    }
    const fresh = importPreview.rows.filter((r) => !r.org_number || !existingOrgs.has(r.org_number.toLowerCase()));
    const skipped = importPreview.rows.length - fresh.length;
    if (fresh.length === 0) {
      toast.info(`All ${skipped} companies already exist in your pipeline.`);
      setImporting(false);
      setImportPreview(null);
      return;
    }
    let inserted = 0;
    const BATCH = 500;
    for (let i = 0; i < fresh.length; i += BATCH) {
      const slice = fresh.slice(i, i + BATCH).map((r) => ({ ...r, user_id: user.id }));
      const { data, error } = await supabase.from("companies").insert(slice).select("id");
      if (error) { toast.error(error.message); setImporting(false); return; }
      inserted += data?.length ?? 0;
      setImportProgress({ done: inserted, total: fresh.length });
    }
    // Mark share as imported
    await db.from("document_shares").update({ imported_at: new Date().toISOString() }).eq("id", importPreview.doc.share_id);
    toast.success(`Imported ${inserted} companies${skipped ? ` (${skipped} already existed)` : ""}.`);
    setImporting(false);
    setImportProgress(null);
    setImportPreview(null);
    load();
    navigate({ to: "/companies" });
  }

  const pending = docs.filter((d) => !d.imported_at);
  const imported = docs.filter((d) => d.imported_at);

  return (
    <div className="p-8 w-full max-w-3xl space-y-8">
      <header>
        <h1 className="font-display text-3xl">Shared Documents</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Documents your team lead has shared with you.
        </p>
      </header>

      {loading ? (
        <div className="text-muted-foreground text-sm">Loading…</div>
      ) : docs.length === 0 ? (
        <div className="rounded-lg border bg-card p-16 text-center">
          <Inbox className="size-10 mx-auto text-muted-foreground/40 mb-3" />
          <p className="text-sm text-muted-foreground">
            No documents have been shared with you yet.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {pending.length > 0 && (
            <section>
              <h2 className="text-xs uppercase tracking-widest text-muted-foreground mb-3 flex items-center gap-2">
                <Clock className="size-3.5" /> Awaiting import
                <span className="rounded-full bg-amber-500/20 text-amber-600 text-[10px] px-1.5 py-0.5 font-medium">
                  {pending.length}
                </span>
              </h2>
              <div className="space-y-2">
                {pending.map((doc) => (
                  <DocRow
                    key={doc.share_id}
                    doc={doc}
                    onImport={handleImport}
                    downloading={downloading === doc.share_id}
                  />
                ))}
              </div>
            </section>
          )}

          {imported.length > 0 && (
            <section>
              <h2 className="text-xs uppercase tracking-widest text-muted-foreground mb-3 flex items-center gap-2">
                <CheckCircle2 className="size-3.5 text-success" /> Imported
              </h2>
              <div className="space-y-2">
                {imported.map((doc) => (
                  <DocRow
                    key={doc.share_id}
                    doc={doc}
                    onImport={handleImport}
                    downloading={downloading === doc.share_id}
                    done
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Import preview dialog */}
      <Dialog open={!!importPreview} onOpenChange={(o) => !o && !importing && setImportPreview(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Import "{importPreview?.doc.name}" to Companies</DialogTitle>
            <DialogDescription>
              {importPreview?.rows.length} companies found. They will be added to your pipeline.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md border bg-muted/30 max-h-56 overflow-y-auto text-sm">
            <div className="px-3 py-2 text-xs text-muted-foreground border-b sticky top-0 bg-muted/50">
              Preview — first 50 shown
            </div>
            <ul className="divide-y">
              {(importPreview?.rows ?? []).slice(0, 50).map((r, i) => (
                <li key={i} className="px-3 py-1.5 flex justify-between gap-3">
                  <span className="truncate">{r.name}</span>
                  <span className="text-xs text-muted-foreground shrink-0">{r.org_number ?? "—"}</span>
                </li>
              ))}
              {(importPreview?.rows.length ?? 0) > 50 && (
                <li className="px-3 py-1.5 text-xs text-muted-foreground italic">
                  …and {(importPreview?.rows.length ?? 0) - 50} more
                </li>
              )}
            </ul>
          </div>
          {importProgress && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Importing…</span>
                <span>{importProgress.done} / {importProgress.total}</span>
              </div>
              <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                <div className="h-full bg-primary transition-all" style={{ width: `${(importProgress.done / Math.max(importProgress.total, 1)) * 100}%` }} />
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => setImportPreview(null)} disabled={importing}>Cancel</Button>
            <Button onClick={confirmImport} disabled={importing} className="gap-2">
              {importing ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
              {importing ? "Importing…" : `Import ${importPreview?.rows.length ?? ""} companies`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DocRow({
  doc,
  onImport,
  downloading,
  done,
}: {
  doc: SharedDoc;
  onImport: (d: SharedDoc) => void;
  downloading: boolean;
  done?: boolean;
}) {
  return (
    <div
      className={`flex items-center gap-4 rounded-lg border bg-card p-4 ${
        done ? "opacity-70" : ""
      }`}
    >
      <FileSpreadsheet
        className={`size-8 shrink-0 ${done ? "text-muted-foreground" : "text-emerald-500"}`}
      />
      <div className="flex-1 min-w-0">
        <div className="font-medium truncate">{doc.name}</div>
        <div className="text-xs text-muted-foreground mt-0.5 flex items-center gap-3 flex-wrap">
          <span>{doc.file_name}</span>
          <span>{fmt(doc.file_size)}</span>
          <span>Shared {new Date(doc.shared_at).toLocaleDateString()}</span>
          {done && doc.imported_at && (
            <span className="text-success">
              Imported {new Date(doc.imported_at).toLocaleDateString()}
            </span>
          )}
        </div>
      </div>

      <Button
        size="sm"
        variant={done ? "outline" : "default"}
        className="gap-1.5 h-8 shrink-0"
        onClick={() => onImport(doc)}
        disabled={downloading}
      >
        {downloading ? <Loader2 className="size-3.5 animate-spin" /> : <ArrowRight className="size-3.5" />}
        {downloading ? "Loading…" : done ? "Import again" : "Import to Companies"}
      </Button>
    </div>
  );
}
