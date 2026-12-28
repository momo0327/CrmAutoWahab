import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";

const NAME_KEYS = ["namn", "name", "company", "företag", "foretag", "company name"];
const ORG_KEYS = ["organisationsnr", "orgnr", "org number", "org_number", "organisationsnummer", "org no", "org"];

function normalizeOrg(s: string | null | undefined): string | null {
  if (!s) return null;
  const digits = String(s).replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length === 10) return `${digits.slice(0, 6)}-${digits.slice(6)}`;
  return digits;
}

export type ParsedRow = { name: string; org_number: string | null };

export async function parseExcelBlob(blob: Blob): Promise<ParsedRow[]> {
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

/** Leaves out the companies the user already has. */
export async function findNewCompanies(userId: string, rows: ParsedRow[]) {
  const PAGE = 1000;
  const existing = new Set<string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("companies")
      .select("org_number")
      .eq("user_id", userId)
      .not("org_number", "is", null)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    for (const c of data) {
      const org = normalizeOrg(c.org_number);
      if (org) existing.add(org);
    }
    if (data.length < PAGE) break;
  }
  return rows.filter((r) => !r.org_number || !existing.has(r.org_number));
}

/** Adds the companies the user does not already have. */
export async function importCompanies(
  userId: string,
  rows: ParsedRow[],
  onProgress: (done: number, total: number) => void,
) {
  const BATCH = 500;
  const fresh = await findNewCompanies(userId, rows);
  for (let i = 0; i < fresh.length; i += BATCH) {
    const batch = fresh.slice(i, i + BATCH);
    const { error } = await supabase
      .from("companies")
      .insert(batch.map((r) => ({ ...r, user_id: userId })));
    if (error) throw error;
    onProgress(i + batch.length, fresh.length);
  }
  return { inserted: fresh.length, skipped: rows.length - fresh.length };
}
