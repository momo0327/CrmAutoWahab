import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { ImportDialog } from "@/components/ImportDialog";
import { AddCompanyDialog } from "@/components/AddCompanyDialog";
import { CompanyDrawer } from "@/components/CompanyDrawer";
import { ArchiveDialog } from "@/components/ArchiveDialog";
import { PhoneButtons } from "@/components/PhoneButtons";
import { DialerButton } from "@/components/DialerButton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";


import { useCompanies, STATUS_META, STATUS_ORDER, type Company, type Status } from "@/lib/companies";
import { CompanyStatusBadge } from "@/components/CompanyStatusBadge";
import { useCustomStatuses } from "@/lib/custom-statuses";
import { CompaniesSkeleton } from "@/components/PageSkeletons";
import { researchCompanyFn, deleteCompaniesFn } from "@/lib/research.functions";
import { Plus, Loader2, Sparkles, Search, UserPlus, Trash2, Archive as ArchiveIcon, SlidersHorizontal, ChevronDown } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/companies")({ component: CompaniesPage });

const countTrucks = (c: { vehicles?: unknown }) =>
  ((c.vehicles as any[]) ?? []).filter((v: any) => v.type?.toLowerCase() === "lastbil").length;

function CompaniesPage() {
  const { companies, loading, refresh, upsertCompany, refetchCompany, removeCompanies } = useCompanies();
  const [importOpen, setImportOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [selected, setSelected] = useState<Company | null>(null);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkProgress, setBulkProgress] = useState({ done: 0, total: 0 });
  const cancelRef = useRef(false);
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<Status | "all" | `custom:${string}`>("all");
  const { customStatuses } = useCustomStatuses();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [visibleCount, setVisibleCount] = useState(100);
  const [truckSort, setTruckSort] = useState<"most" | "least" | null>(null);
  const [truckSortOpen, setTruckSortOpen] = useState(false);
  // vehicles fetched on-demand when truck sort activates — not in the main list query
  const [vehicleMap, setVehicleMap] = useState<Map<string, unknown[]>>(new Map());

  useEffect(() => {
    if (!truckSort) return;
    supabase.from("companies").select("id,vehicles").is("archived_folder_id" as any, null)
      .then(({ data }) => {
        if (!data) return;
        const m = new Map<string, unknown[]>();
        for (const r of data as { id: string; vehicles: unknown[] }[]) m.set(r.id, r.vehicles ?? []);
        setVehicleMap(m);
      });
  }, [truckSort]);
  const research = useServerFn(researchCompanyFn);
  const deleteMany = useServerFn(deleteCompaniesFn);

  const { statusCounts, customStatusCounts } = useMemo(() => {
    const sc = {} as Record<Status, number>;
    for (const s of STATUS_ORDER) sc[s] = 0;
    const cc = new Map<string, number>();
    for (const c of companies) {
      if (c.custom_status_id) {
        cc.set(c.custom_status_id, (cc.get(c.custom_status_id) ?? 0) + 1);
      } else {
        sc[c.status] = (sc[c.status] ?? 0) + 1;
      }
    }
    return { statusCounts: sc, customStatusCounts: cc };
  }, [companies]);

  const filtered = useMemo(() => {
    const qLower = q.toLowerCase();
    let result = companies.filter((c) => {
      if (statusFilter === "all") {
        // ok
      } else if (statusFilter.startsWith("custom:")) {
        if (c.custom_status_id !== statusFilter.slice(7)) return false;
      } else {
        if (c.status !== statusFilter || c.custom_status_id) return false;
      }
      if (q && !c.name.toLowerCase().includes(qLower) && !c.org_number?.includes(q)) return false;
      return true;
    });

    if (truckSort && vehicleMap.size > 0) {
      result = [...result].sort((a, b) => {
        const av = (vehicleMap.get(a.id) ?? []) as any[];
        const bv = (vehicleMap.get(b.id) ?? []) as any[];
        const diff = bv.filter((v) => v.type?.toLowerCase() === "lastbil").length
                   - av.filter((v) => v.type?.toLowerCase() === "lastbil").length;
        return truckSort === "most" ? diff : -diff;
      });
    }

    return result;
  }, [companies, statusFilter, q, truckSort, vehicleMap]);

  // Reset window when filters change so we don't render a stale large slice.
  useEffect(() => { setVisibleCount(100); }, [statusFilter, q, truckSort]);

  const visible = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount]);

  async function researchOne(id: string) {
    setBusyIds((s) => new Set(s).add(id));
    try {
      const res = await research({ data: { companyId: id } });
      if (res.ok) await refetchCompany(id);
      else toast.error(res.error ?? "Research failed");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusyIds((s) => { const n = new Set(s); n.delete(id); return n; });
    }
  }

  async function researchAll() {
    const targets = companies.filter((c) => !c.researched_at);
    if (!targets.length) return toast.info("Nothing to research");
    if (!confirm(`Research ${targets.length} companies? This may take a while.`)) return;
    cancelRef.current = false;
    setBulkProgress({ done: 0, total: targets.length });
    setBulkBusy(true);
    const CONCURRENCY = 1;
    const queue = [...targets];
    let done = 0;
    async function worker() {
      while (queue.length) {
        if (cancelRef.current) break;
        const c = queue.shift();
        if (!c) break;
        await researchOne(c.id);
        done++;
        setBulkProgress({ done, total: targets.length });
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    setBulkBusy(false);
    if (cancelRef.current) toast.message(`Research cancelled (${done}/${targets.length})`);
    else toast.success(`Research batch finished (${done})`);
  }

  if (loading) return <CompaniesSkeleton />;

  return (
    <div className="p-6 md:p-8 space-y-6 w-full max-w-none">
      <header className="flex items-end justify-between gap-4 flex-wrap">
        <div className="flex items-end gap-4 flex-wrap">
          <h1 className="font-display text-3xl tracking-wide">Companies</h1>
          <p className="text-sm text-muted-foreground mb-1">{companies.length} imported</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {selectedIds.size > 0 && (
            <>
              <button
                onClick={() => setArchiveOpen(true)}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-md border bg-card text-sm hover:bg-muted"
              >
                <ArchiveIcon className="size-4" /> Archive {selectedIds.size}
              </button>
              <button
                onClick={async () => {
                  if (!confirm(`Delete ${selectedIds.size} selected companies?`)) return;
                  const ids = Array.from(selectedIds);
                  try {
                    const CHUNK = 500;
                    let deleted = 0;
                    for (let i = 0; i < ids.length; i += CHUNK) {
                      const res = await deleteMany({ data: { ids: ids.slice(i, i + CHUNK) } });
                      deleted += res.deleted;
                    }
                    toast.success(`Deleted ${deleted} companies`);
                    setSelectedIds(new Set());
                    removeCompanies(ids);
                  } catch (e: any) {
                    toast.error(e.message ?? "Failed to delete");
                  }
                }}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-md border border-destructive/30 text-destructive text-sm hover:bg-destructive/10"
              >
                <Trash2 className="size-4" /> Delete {selectedIds.size}
              </button>
            </>
          )}
          <DialerButton />
          <button
            onClick={researchAll}
            disabled={bulkBusy}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-md border bg-card text-sm hover:bg-muted disabled:opacity-50"
          >
            {bulkBusy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
            Research All
          </button>
          <button
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-md border bg-card text-sm hover:bg-muted"
          >
            <UserPlus className="size-4" /> Add company
          </button>
          <button
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-md bg-primary text-primary-foreground text-sm hover:opacity-90"
          >
            <Plus className="size-4" /> Import
          </button>
        </div>
      </header>

      <div className="space-y-4">
        <div className="flex gap-3 overflow-x-auto pb-1">
          <button
            onClick={() => setStatusFilter("all")}
            className={`inline-flex shrink-0 items-center gap-3 rounded-full border px-5 py-3 text-sm font-medium transition ${
              statusFilter === "all" ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"
            }`}
          >
            All
            <span className={`rounded-full px-2 py-0.5 text-xs ${statusFilter === "all" ? "bg-primary-foreground/20" : "bg-muted text-muted-foreground"}`}>
              {companies.length}
            </span>
          </button>
          {STATUS_ORDER.map((status) => {
            const meta = STATUS_META[status];
            const active = statusFilter === status;
            return (
              <button
                key={status}
                onClick={() => setStatusFilter(status)}
                className={`inline-flex shrink-0 items-center gap-3 rounded-full border px-5 py-3 text-sm font-medium transition ${
                  active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"
                }`}
              >
                <span className={`size-2 rounded-full shrink-0 ${meta.dot}`} />
                {meta.label}
                <span className={`rounded-full px-2 py-0.5 text-xs ${active ? "bg-primary-foreground/20" : "bg-muted text-muted-foreground"}`}>
                  {statusCounts[status]}
                </span>
              </button>
            );
          })}
          {customStatuses.map((cs) => {
            const key = `custom:${cs.id}` as const;
            const active = statusFilter === key;
            const count = customStatusCounts.get(cs.id) ?? 0;
            return (
              <button
                key={cs.id}
                onClick={() => setStatusFilter(key)}
                className={`inline-flex shrink-0 items-center gap-3 rounded-full border px-5 py-3 text-sm font-medium transition ${
                  active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"
                }`}
              >
                <span className="size-2 rounded-full shrink-0" style={{ backgroundColor: cs.color }} />
                {cs.label}
                <span className={`rounded-full px-2 py-0.5 text-xs ${active ? "bg-primary-foreground/20" : "bg-muted text-muted-foreground"}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by name or org number…"
              className="w-full max-w-md pl-9 pr-3 py-2 rounded-md border bg-card text-sm"
            />
          </div>

          {/* Lastbil sort filter */}
          <div className="relative">
            <button
              onClick={() => setTruckSortOpen((o) => !o)}
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-md border text-sm transition-colors ${truckSort ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-muted"}`}
            >
              <SlidersHorizontal className="size-4" />
              {truckSort === "most" ? "Most lastbilar" : truckSort === "least" ? "Fewest lastbilar" : "Lastbilar"}
              <ChevronDown className="size-3.5" />
            </button>
            {truckSortOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setTruckSortOpen(false)} />
                <div className="absolute left-0 mt-1 z-50 w-52 rounded-md border bg-popover shadow-md overflow-hidden">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground px-3 py-2">Sort by lastbilar</p>
                  {([
                    { value: "most", label: "Most lastbilar first" },
                    { value: "least", label: "Fewest lastbilar first" },
                  ] as const).map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => { setTruckSort(truckSort === opt.value ? null : opt.value); setTruckSortOpen(false); }}
                      className={`w-full flex items-center justify-between px-3 py-2 text-sm hover:bg-muted text-left ${truckSort === opt.value ? "font-semibold" : ""}`}
                    >
                      {opt.label}
                      {truckSort === opt.value && <span className="text-xs text-muted-foreground">✓</span>}
                    </button>
                  ))}
                  {truckSort && (
                    <>
                      <div className="border-t" />
                      <button
                        onClick={() => { setTruckSort(null); setTruckSortOpen(false); }}
                        className="w-full px-3 py-2 text-sm hover:bg-muted text-left text-muted-foreground"
                      >
                        Clear sort
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-lg border bg-card overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3 w-10">
                <input
                  type="checkbox"
                  checked={filtered.length > 0 && filtered.every((c) => selectedIds.has(c.id))}
                  ref={(el) => {
                    if (el) {
                      const some = filtered.some((c) => selectedIds.has(c.id));
                      const all = filtered.length > 0 && filtered.every((c) => selectedIds.has(c.id));
                      el.indeterminate = some && !all;
                    }
                  }}
                  onChange={(e) => {
                    if (e.target.checked) setSelectedIds(new Set(filtered.map((c) => c.id)));
                    else setSelectedIds(new Set());
                  }}
                  className="size-4 cursor-pointer"
                />
              </th>
              <th className="text-left px-4 py-3 text-[11px] font-medium tracking-[0.18em] uppercase w-[30%]">Company</th>
              <th className="text-left px-4 py-3 text-[11px] font-medium tracking-[0.18em] uppercase w-[22%]">Primary Contact</th>
              <th className="text-left px-4 py-3 text-[11px] font-medium tracking-[0.18em] uppercase w-[22%]">Phone</th>
              <th className="text-left px-4 py-3 text-[11px] font-medium tracking-[0.18em] uppercase w-[18%]">Status</th>
              <th className="text-right px-4 py-3 w-[60px]"></th>
            </tr>

          </thead>
          <tbody className="divide-y">
            {visible.map((c) => {
              const busy = busyIds.has(c.id);
              const city = c.address?.split(",")[0]?.trim() || "";
              return (
                <tr key={c.id} className="hover:bg-muted/30 cursor-pointer" onClick={() => setSelected(c)}>
                  <td className="px-4 py-6 w-10" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selectedIds.has(c.id)}
                      onChange={(e) => {
                        setSelectedIds((prev) => {
                          const n = new Set(prev);
                          if (e.target.checked) n.add(c.id);
                          else n.delete(c.id);
                          return n;
                        });
                      }}
                      className="size-4 cursor-pointer"
                    />
                  </td>
                  <td className="px-4 py-6">
                    <div className="font-medium truncate">{c.name}</div>
                    <div className="text-xs text-muted-foreground truncate">
                      {[city, c.org_number].filter(Boolean).join(" · ") || "—"}
                    </div>
                  </td>
                  <td className="px-4 py-6">
                    <div className="font-medium text-sm">{c.contact_person || "—"}</div>
                  </td>
                  <td className="px-4 py-6" onClick={(e) => e.stopPropagation()}>
                    <PhoneButtons phones={c.phones ?? []} companyId={c.id} contactName={c.name} compact readOnly />
                  </td>
                  <td className="px-4 py-6">
                    <div className="flex flex-col gap-1">
                      <CompanyStatusBadge company={c} />
                      {c.status !== "new" && c.status_changed_at && (
                        <span className="text-[10px] text-muted-foreground/40 pl-1">
                          {new Date(c.status_changed_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-6 text-right w-[60px]" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => researchOne(c.id)}
                      disabled={busy}
                      title={c.researched_at ? "Refresh research" : "Research"}
                      className="inline-flex items-center justify-center size-8 rounded-md border hover:bg-muted disabled:opacity-50"
                    >
                      {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                    </button>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-muted-foreground text-sm">
                  No companies. Click <strong>Import</strong> to add your Excel list.
                </td>
              </tr>
            )}
            {visible.length < filtered.length && (
              <tr>
                <td colSpan={6} className="px-4 py-4 text-center">
                  <button
                    onClick={() => setVisibleCount((n) => n + 200)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-md border bg-card text-sm hover:bg-muted"
                  >
                    Load more ({filtered.length - visible.length} remaining)
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>


      {importOpen && <ImportDialog onClose={() => setImportOpen(false)} onImported={refresh} />}
      {addOpen && (
        <AddCompanyDialog
          onClose={() => setAddOpen(false)}
          onAdded={(id) => { researchOne(id); }}
        />
      )}
      {selected && (
        <CompanyDrawer
          company={companies.find((c) => c.id === selected.id) ?? selected}
          onClose={() => setSelected(null)}
          onCompanyChange={(company) => {
            upsertCompany(company);
            setSelected(company);
          }}
          onCompanyDeleted={(id) => removeCompanies([id])}
        />
      )}
      {archiveOpen && (
        <ArchiveDialog
          companyIds={Array.from(selectedIds)}
          onClose={() => setArchiveOpen(false)}
          onArchived={() => {
            removeCompanies(Array.from(selectedIds));
            setSelectedIds(new Set());
          }}
        />
      )}
      <Dialog open={bulkBusy}>
        <DialogContent
          className="sm:max-w-md"
          onPointerDownOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" /> Researching companies
            </DialogTitle>
            <DialogDescription>
              Please don't close this window. Scraping and enriching company data — this can take a while.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Progress value={bulkProgress.total ? (bulkProgress.done / bulkProgress.total) * 100 : 0} />
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>{bulkProgress.done} / {bulkProgress.total}</span>
              <span>{bulkProgress.total ? Math.round((bulkProgress.done / bulkProgress.total) * 100) : 0}%</span>
            </div>
            <div className="flex justify-end pt-2">
              <button
                onClick={() => { cancelRef.current = true; }}
                disabled={cancelRef.current}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-md border border-destructive/30 text-destructive text-sm hover:bg-destructive/10 disabled:opacity-50"
              >
                {cancelRef.current ? "Cancelling…" : "Cancel"}
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
