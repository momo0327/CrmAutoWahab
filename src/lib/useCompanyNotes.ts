import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Company } from "@/lib/companies";

function timestamp() {
  return new Date().toLocaleString("sv-SE", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  });
}

/**
 * Works out what to store when notes are saved.
 * Text added at the end gets a timestamp, and edits to earlier notes are kept as written.
 * `latest` is what the database holds now: a call may have added notes since `base` was loaded.
 */
export function mergeNotes(base: string, edited: string, latest: string) {
  if (edited.startsWith(base)) {
    const added = edited.slice(base.length).trim();
    if (!added) return latest;
    const block = `[${timestamp()}]\n${added}`;
    return latest ? `${latest}\n\n${block}` : block;
  }
  return latest.startsWith(base) ? edited + latest.slice(base.length) : edited;
}

/** Editable company notes that never overwrite notes saved from somewhere else in the meantime. */
export function useCompanyNotes(
  company: Pick<Company, "id" | "notes">,
  onSaved: (row: Company) => void,
) {
  const stored = company.notes ?? "";
  const [notes, setNotes] = useState(stored);
  const [saving, setSaving] = useState(false);
  const id = useRef(company.id);
  const base = useRef(stored);
  const draft = useRef(stored);

  function edit(value: string) {
    draft.current = value;
    setNotes(value);
  }

  useEffect(() => {
    const switched = id.current !== company.id;
    if (!switched && draft.current !== base.current) return; // keep unsaved typing
    id.current = company.id;
    base.current = stored;
    draft.current = stored;
    setNotes(stored);
  }, [company.id, stored]);

  /** Returns true when something was saved. Throws if saving failed. */
  async function save() {
    const companyId = company.id;
    const text = draft.current;
    if (text === base.current) return false;
    setSaving(true);
    try {
      const current = await supabase.from("companies").select("notes").eq("id", companyId).single();
      if (current.error) throw current.error;
      const merged = mergeNotes(base.current, text, current.data.notes ?? "");
      const { data, error } = await supabase
        .from("companies")
        .update({ notes: merged })
        .eq("id", companyId)
        .select()
        .single();
      if (error) throw error;
      if (id.current === companyId && draft.current === text) {
        base.current = merged;
        edit(merged);
      }
      onSaved(data);
      return true;
    } finally {
      setSaving(false);
    }
  }

  return { notes, setNotes: edit, save, saving };
}
