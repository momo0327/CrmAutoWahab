import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";

export type Company = Database["public"]["Tables"]["companies"]["Row"];
export type CallLog = Database["public"]["Tables"]["call_logs"]["Row"];
export type Status = Database["public"]["Enums"]["company_status"];

export const STATUS_META: Record<Status, { label: string; emoji: string; tone: string; accent: string; dot: string }> = {
  new: { label: "Ny", emoji: "•", tone: "bg-muted text-foreground", accent: "var(--stage-new)", dot: "bg-[var(--stage-new)]" },
  not_interested: { label: "Ej sälja", emoji: "•", tone: "bg-destructive/10 text-destructive", accent: "var(--stage-lost)", dot: "bg-[var(--stage-lost)]" },
  follow_up: { label: "Vill sälja", emoji: "•", tone: "bg-info/10 text-info", accent: "var(--stage-contacted)", dot: "bg-[var(--stage-contacted)]" },
  sending_pictures: { label: "Skickar bilder", emoji: "•", tone: "bg-warning/15 text-warning-foreground", accent: "var(--stage-qualified)", dot: "bg-[var(--stage-qualified)]" },
  in_negotiation: { label: "Förhandlar", emoji: "•", tone: "bg-purple-500/15 text-purple-600 dark:text-purple-400", accent: "var(--stage-negotiating)", dot: "bg-[var(--stage-negotiating)]" },
  price_disagreement: { label: "Ej överens", emoji: "•", tone: "bg-warning/15 text-warning-foreground", accent: "var(--stage-lost)", dot: "bg-[var(--stage-lost)]" },
  deal_made: { label: "Köpt", emoji: "•", tone: "bg-success/15 text-success", accent: "var(--stage-closing)", dot: "bg-[var(--stage-closing)]" },
  called_no_answer: { label: "Ej svar", emoji: "•", tone: "bg-orange-500/15 text-orange-600 dark:text-orange-400", accent: "var(--stage-contacted)", dot: "bg-orange-500" },
};

export const STATUS_ORDER: Status[] = [
  "new", "called_no_answer", "not_interested", "follow_up", "sending_pictures", "in_negotiation", "price_disagreement", "deal_made",
];

export const PIPELINE_ORDER: Status[] = [
  "follow_up", "sending_pictures", "in_negotiation", "price_disagreement", "deal_made",
];

type CompaniesContextValue = {
  companies: Company[];
  loading: boolean;
  refresh: () => Promise<void>;
  upsertCompany: (row: Company) => void;
  removeCompanies: (ids: string[]) => void;
  refetchCompany: (id: string) => Promise<Company | null>;
};

const CompaniesContext = createContext<CompaniesContextValue | null>(null);

// Columns fetched for the list view — excludes research_raw (large scraped JSON), except its phone numbers.
// refetchCompany uses select("*") to get the full row when a drawer opens.
// vehicles excluded here — only needed in drawer (select("*")) and for truck-sort (fetched on demand).
export const LIST_COLUMNS = "id,name,status,custom_status_id,phones,email,email_category_id,fleet_size,address,org_number,website,contact_person,notes,last_contact,created_at,updated_at,user_id,trucks_info,researched_at,status_changed_at,archived_at,archived_folder_id,research_phones:research_raw->phones,known_phones:research_raw->known_phones" as const;

export function CompaniesProvider({ children }: { children: ReactNode }) {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);

  const upsertCompany = useCallback((row: Company) => {
    setCompanies((prev) => {
      const exists = prev.some((c) => c.id === row.id);
      return exists ? prev.map((c) => (c.id === row.id ? row : c)) : [row, ...prev];
    });
  }, []);

  const removeCompanies = useCallback((ids: string[]) => {
    const idSet = new Set(ids);
    setCompanies((prev) => prev.filter((c) => !idSet.has(c.id)));
  }, []);

  const refetchCompany = useCallback(async (id: string) => {
    const { data, error } = await supabase.from("companies").select("*").eq("id", id).single();
    if (error || !data) return null;
    const row = data as Company;
    upsertCompany(row);
    return row;
  }, [upsertCompany]);

  const refresh = useCallback(async () => {
    // Supabase caps at 1000 rows per request — paginate to load all.
    const pageSize = 1000;
    let from = 0;
    const all: Company[] = [];
    for (;;) {
      // Exclude research_raw (large scraped JSON) from the list query —
      // it's only needed in the drawer/call-mode, which do a full select("*") on open.
      const { data, error } = await supabase
        .from("companies")
        .select(LIST_COLUMNS)
        .is("archived_folder_id" as any, null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, from + pageSize - 1);
      if (error) {
        // Keep whatever is already on screen instead of showing a partial or empty list.
        toast.error(`Could not load companies: ${error.message}`);
        setLoading(false);
        return;
      }
      all.push(...(data as unknown as Company[]));
      if (data.length < pageSize) break;
      from += pageSize;
    }
    setCompanies(all);
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
    // Apply realtime changes incrementally so we don't re-download the entire
    // table on every row update (research, status changes, etc.).
    const channel = supabase
      .channel("companies-changes")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "companies" }, (payload) => {
        // REPLICA IDENTITY FULL means payload includes research_raw — refetch lightweight columns only.
        const id = (payload.new as any)?.id;
        if (!id) return;
        supabase.from("companies").select(LIST_COLUMNS).eq("id", id).single().then(({ data }) => {
          if (!data) return;
          const row = data as unknown as Company & { archived_folder_id?: string | null };
          if (!row.archived_folder_id) upsertCompany(row);
        });
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "companies" }, (payload) => {
        // REPLICA IDENTITY FULL means payload includes research_raw — refetch lightweight columns only.
        const id = (payload.new as any)?.id ?? (payload.old as any)?.id;
        if (!id) return;
        supabase.from("companies").select(LIST_COLUMNS).eq("id", id).single().then(({ data }) => {
          if (!data) return;
          const row = data as unknown as Company & { archived_folder_id?: string | null };
          if (row.archived_folder_id) removeCompanies([row.id]);
          else upsertCompany(row);
        });
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "companies" }, (payload) => {
        const oldRow = payload.old as { id?: string };
        if (!oldRow?.id) return;
        removeCompanies([oldRow.id]);
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [refresh, removeCompanies, upsertCompany]);

  const value = useMemo(
    () => ({ companies, loading, refresh, upsertCompany, removeCompanies, refetchCompany }),
    [companies, loading, refresh, upsertCompany, removeCompanies, refetchCompany],
  );

  return <CompaniesContext.Provider value={value}>{children}</CompaniesContext.Provider>;
}

export function useCompanies() {
  const context = useContext(CompaniesContext);
  if (!context) throw new Error("useCompanies must be used within CompaniesProvider");
  return context;
}

type PhoneSource = { phones?: string[] | null; known_phones?: string[] | null };

/**
 * The numbers someone added by hand, which are shown in blue. All other numbers come from research.
 * Works on full rows (research_raw) and on list rows (research_phones / known_phones).
 */
export function addedPhones(company: Pick<Company, "phones" | "researched_at">): string[] {
  const row = company as typeof company & { research_raw?: unknown; research_phones?: string[] | null; known_phones?: string[] | null };
  const raw = row.research_raw as PhoneSource | null | undefined;
  const found = raw?.phones ?? raw?.known_phones ?? row.research_phones ?? row.known_phones;
  const phones = row.phones ?? [];
  if (found) return phones.filter((p) => !found.includes(p));
  // Older research did not store which numbers it found, so those cannot be told apart.
  return row.researched_at ? [] : phones;
}

const phoneKey = (phone: string) => phone.replace(/\(0\)/g, "").replace(/[^\d+]/g, "").replace(/^(\+|00)46/, "0");

/** Saves a number someone typed in. `duplicate` is true when the company already has it. */
export async function addPhone(companyId: string, number: string) {
  const phone = number.trim();
  const { data: current, error } = await supabase
    .from("companies")
    .select("phones,researched_at,research_raw")
    .eq("id", companyId)
    .single();
  if (error) return { data: null, error, duplicate: false };
  const phones = current.phones ?? [];
  if (phones.some((p) => p === phone || (phoneKey(p) !== "" && phoneKey(p) === phoneKey(phone)))) {
    return { data: null, error: null, duplicate: true };
  }
  const raw = current.research_raw as (PhoneSource & Record<string, unknown>) | null;
  // Older research: remember the numbers that were there before, so the new one can be told apart.
  const remember = current.researched_at && !raw?.phones && !raw?.known_phones;
  const result = await supabase
    .from("companies")
    .update({ phones: [...phones, phone], ...(remember ? { research_raw: { ...raw, known_phones: phones } as Json } : {}) })
    .eq("id", companyId)
    .select()
    .single();
  return { ...result, duplicate: false };
}

/** Removes one saved number. Reads the numbers again first, so ones added elsewhere are kept. */
export async function deletePhone(companyId: string, phone: string) {
  const { data: current, error } = await supabase.from("companies").select("phones").eq("id", companyId).single();
  if (error) return { data: null, error };
  return supabase
    .from("companies")
    .update({ phones: (current.phones ?? []).filter((p) => p !== phone) })
    .eq("id", companyId)
    .select()
    .single();
}

/** Status changes are logged as calls, because staff also call from their own phones. */
async function saveStatus(id: string, change: { status?: Status; custom_status_id: string | null }, label: string) {
  const result = await supabase
    .from("companies")
    .update({ ...change, last_contact: new Date().toISOString() })
    .eq("id", id)
    .select()
    .single();
  if (!result.error) {
    const { data } = await supabase.auth.getSession();
    if (data.session) {
      const { error } = await supabase.from("call_logs").insert({
        company_id: id,
        user_id: data.session.user.id,
        outcome: "status_change",
        note: `Status changed to ${label}`,
      });
      if (error) console.error("Could not log the status change", error);
    }
  }
  return result;
}

export function updateStatus(id: string, status: Status) {
  return saveStatus(id, { status, custom_status_id: null }, STATUS_META[status].label);
}

export function updateCustomStatus(id: string, custom: { id: string; label: string }) {
  return saveStatus(id, { custom_status_id: custom.id }, custom.label);
}

/** Number of trucks ("lastbil") per company. Fetched only when sorting, since vehicle lists are large. */
export async function fetchTruckCounts() {
  const PAGE = 1000;
  const counts = new Map<string, number>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("companies")
      .select("id,vehicles")
      .is("archived_folder_id", null)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    for (const row of data) {
      const vehicles = (row.vehicles ?? []) as { type?: string }[];
      counts.set(row.id, vehicles.filter((v) => v.type?.toLowerCase() === "lastbil").length);
    }
    if (data.length < PAGE) return counts;
  }
}

export function sortByTrucks(companies: Company[], counts: Map<string, number>, order: "most" | "least") {
  const direction = order === "most" ? -1 : 1;
  return [...companies].sort((a, b) => direction * ((counts.get(a.id) ?? 0) - (counts.get(b.id) ?? 0)));
}
