import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { findNewCompanies, importCompanies, parseExcelBlob, type ParsedRow } from "@/lib/document-import";
import { toast } from "sonner";
import { Upload, X, Loader2 } from "lucide-react";

export function ImportDialog({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const { user } = useAuth();
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [skippedCount, setSkippedCount] = useState(0);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  async function handleFile(file: File) {
    if (!user) return;
    setFileName(file.name);
    setRows([]);
    setSkippedCount(0);
    try {
      const found = await parseExcelBlob(file);
      if (!found.length) {
        toast.error("No companies found in this file. It needs a 'Namn' and an 'Organisationsnr' column.");
        return;
      }
      const fresh = await findNewCompanies(user.id, found);
      setSkippedCount(found.length - fresh.length);
      setRows(fresh);
    } catch (e) {
      toast.error(`Could not read the file: ${(e as { message?: string }).message ?? "unknown error"}`);
    }
  }

  async function importNow() {
    if (!user || !rows.length) return;
    setBusy(true);
    try {
      const { inserted } = await importCompanies(user.id, rows, (done, total) => setProgress({ done, total }));
      toast.success(
        `Imported ${inserted} companies. Use "Research All" on the Companies page when you're ready.`,
      );
      onImported();
      onClose();
    } catch (e) {
      toast.error((e as { message?: string }).message ?? "Import failed");
      onImported(); // earlier batches may already be saved
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => !busy && onClose()}>
      <div
        className="bg-card rounded-lg shadow-xl w-full max-w-2xl p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-display text-xl">Import companies</h3>
            <p className="text-sm text-muted-foreground">
              Upload an Excel file. Only the <strong>Namn</strong> and <strong>Organisationsnr</strong> columns
              are used. Rows are imported quickly — run AI research later from the Companies page.
            </p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground" disabled={busy}>
            <X className="size-5" />
          </button>
        </div>

        <label className="flex items-center justify-center gap-2 border-2 border-dashed rounded-md py-6 cursor-pointer hover:bg-muted/50">
          <Upload className="size-4" />
          <span className="text-sm">{fileName || "Choose .xlsx, .xls or .csv"}</span>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void handleFile(file);
            }}
          />
        </label>

        {(rows.length > 0 || skippedCount > 0) && (
          <div className="rounded-md border bg-muted/30 max-h-64 overflow-y-auto">
            <div className="px-3 py-2 text-xs text-muted-foreground border-b sticky top-0 bg-muted/50 flex items-center justify-between gap-3">
              <span>{rows.length} new companies to import</span>
              {skippedCount > 0 && (
                <span className="text-warning-foreground bg-warning/15 px-1.5 py-0.5 rounded">
                  {skippedCount} already exist — skipped
                </span>
              )}
            </div>
            <ul className="divide-y text-sm">
              {rows.slice(0, 50).map((r, i) => (
                <li key={i} className="px-3 py-1.5 flex justify-between gap-3">
                  <span className="truncate">{r.name}</span>
                  <span className="text-xs text-muted-foreground shrink-0">{r.org_number ?? "—"}</span>
                </li>
              ))}
              {rows.length > 50 && (
                <li className="px-3 py-1.5 text-xs text-muted-foreground italic">
                  …and {rows.length - 50} more
                </li>
              )}
            </ul>
          </div>
        )}

        {progress && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Upload className="size-3" /> Importing companies…
              </span>
              <span>
                {progress.done} / {progress.total}
              </span>
            </div>
            <div className="h-1.5 bg-muted rounded-full overflow-hidden">
              <div
                className="h-full bg-primary transition-all"
                style={{ width: `${(progress.done / Math.max(progress.total, 1)) * 100}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm rounded-md hover:bg-muted disabled:opacity-50"
            disabled={busy}
          >
            Cancel
          </button>
          <button
            onClick={importNow}
            disabled={busy || !rows.length}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
            {busy ? "Importing…" : `Import ${rows.length || ""}`}
          </button>
        </div>
      </div>
    </div>
  );
}
