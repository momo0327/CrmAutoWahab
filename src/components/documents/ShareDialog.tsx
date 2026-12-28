import { useState } from "react";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errorMessage } from "./shared";
import type { Employee, LibraryDoc } from "./DocumentLibrary";

const db = supabase as any;

export function ShareDialog({ doc, employees, userId, onClose, onSaved }: {
  doc: LibraryDoc;
  employees: Employee[];
  userId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [selected, setSelected] = useState(() => new Set(doc.document_shares.map((s) => s.employee_id)));
  const [q, setQ] = useState("");
  const [saving, setSaving] = useState(false);

  const visible = employees.filter((e) => e.name.toLowerCase().includes(q.trim().toLowerCase()));
  const allSelected = visible.length > 0 && visible.every((e) => selected.has(e.id));
  const existing = doc.document_shares.map((s) => s.employee_id);
  const toAdd = [...selected].filter((id) => !existing.includes(id));
  const toRemove = existing.filter((id) => !selected.has(id));

  function toggle(ids: string[], on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) if (on) next.add(id); else next.delete(id);
      return next;
    });
  }

  async function save() {
    setSaving(true);
    try {
      if (toAdd.length) {
        const { error } = await db.from("document_shares").insert(
          toAdd.map((employee_id) => ({ document_id: doc.id, employee_id, shared_by: userId })),
        );
        if (error) throw error;
      }
      if (toRemove.length) {
        const { error } = await db.from("document_shares").delete().eq("document_id", doc.id).in("employee_id", toRemove);
        if (error) throw error;
      }
      toast.success("Sharing updated");
      onSaved();
    } catch (e) {
      toast.error(errorMessage(e));
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-6 break-words">Share {doc.name}</DialogTitle>
          <DialogDescription>Choose who should be able to import this document.</DialogDescription>
        </DialogHeader>

        {employees.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">There are no employees to share with yet.</p>
        ) : (
          <div className="space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <input aria-label="Search employees" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search employees" className="w-full pl-9 pr-3 py-2 rounded-md border bg-background text-sm" />
            </div>
            <div className="rounded-lg border overflow-hidden">
              <label className="flex items-center gap-3 px-3 py-2.5 border-b bg-muted/50 text-sm font-medium">
                <Checkbox checked={allSelected} disabled={visible.length === 0} onCheckedChange={(v) => toggle(visible.map((e) => e.id), v === true)} />
                Select all
              </label>
              <div className="max-h-64 overflow-y-auto divide-y">
                {visible.map((e) => {
                  const share = doc.document_shares.find((s) => s.employee_id === e.id);
                  return (
                    <label key={e.id} className="flex items-center gap-3 px-3 py-2.5 text-sm hover:bg-muted/50">
                      <Checkbox checked={selected.has(e.id)} onCheckedChange={(v) => toggle([e.id], v === true)} />
                      <span className="flex-1 min-w-0 truncate">{e.name}</span>
                      {share && <span className="text-xs text-muted-foreground">{share.imported_at ? "Imported" : "Already shared"}</span>}
                    </label>
                  );
                })}
                {visible.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">No employees match your search.</p>}
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-sm text-muted-foreground">{selected.size} selected</span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button onClick={save} disabled={saving || (!toAdd.length && !toRemove.length)} className="gap-2">
              {saving && <Loader2 className="size-4 animate-spin" />} Save sharing
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
