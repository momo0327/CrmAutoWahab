import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Phone, SlidersHorizontal } from "lucide-react";
import { CompanySheet } from "@/components/call-mode/CompanySheet";
import { button } from "@/components/call-mode/styles";
import { CallModeSkeleton } from "@/components/PageSkeletons";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { STATUS_META, STATUS_ORDER, useCompanies, type Company, type Status } from "@/lib/companies";
import { useCustomStatuses } from "@/lib/custom-statuses";

export const Route = createFileRoute("/_app/call-mode")({ component: CallModePage });

const roundButton =
  "size-9 inline-flex items-center justify-center rounded-full border bg-card hover:bg-muted disabled:opacity-30 transition-colors";
const SORTS = { none: "Default order", most: "Most lastbilar first", least: "Fewest lastbilar first" };

const CALL_MODE_STATUS_KEY = "call_mode_last_status";
const CALL_MODE_COMPANY_KEY = "call_mode_last_company";

function CallModePage() {
  const { companies, upsertCompany, loading } = useCompanies();
  const { customStatuses } = useCustomStatuses();
  const [selectedStatus, setSelectedStatus] = useState<Status | `custom:${string}`>(() => {
    try {
      return (localStorage.getItem(CALL_MODE_STATUS_KEY) as Status | `custom:${string}`) || "new";
    } catch {
      return "new";
    }
  });

  function selectStatus(s: Status | `custom:${string}`) {
    setSelectedStatus(s);
    try { localStorage.setItem(CALL_MODE_STATUS_KEY, s); } catch { /* storage unavailable */ }
  }

  // Snapshot the queue when status or companies first load
  const [queue, setQueue] = useState<Company[]>([]);
  useEffect(() => {
    if (companies.length > 0) {
      const filtered = selectedStatus.startsWith("custom:")
        ? companies.filter((c) => c.custom_status_id === selectedStatus.slice(7))
        : companies.filter((c) => c.status === selectedStatus && !c.custom_status_id);
      setQueue(filtered);
      // Restore last company position by ID — use sorted order if sort is active
      try {
        const lastId = localStorage.getItem(CALL_MODE_COMPANY_KEY);
        if (lastId && truckSort && vehicleMap.size > 0) {
          const sorted = [...filtered].sort((a, b) => {
            const av = (vehicleMap.get(a.id) ?? []) as any[];
            const bv = (vehicleMap.get(b.id) ?? []) as any[];
            const diff = bv.filter((v: any) => v.type?.toLowerCase() === "lastbil").length
                       - av.filter((v: any) => v.type?.toLowerCase() === "lastbil").length;
            return truckSort === "most" ? diff : -diff;
          });
          const restored = sorted.findIndex((c) => c.id === lastId);
          setIdx(restored > 0 ? restored : 0);
        } else {
          const restored = lastId ? filtered.findIndex((c) => c.id === lastId) : -1;
          setIdx(restored > 0 ? restored : 0);
        }
      } catch {
        setIdx(0);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStatus, companies.length]);

  // Keep queue entries up-to-date when company data changes (e.g. status change)
  // but never remove entries — so swiping back still works.
  useEffect(() => {
    if (queue.length === 0) return;
    setQueue((prev) =>
      prev.map((q) => companies.find((c) => c.id === q.id) ?? q),
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companies]);

  const [idx, setIdx] = useState(0);
  const [direction, setDirection] = useState<"left" | "right" | null>(null);
  const [animating, setAnimating] = useState(false);
  const [truckSort, setTruckSort] = useState<"most" | "least" | null>(null);
  const [vehicleMap, setVehicleMap] = useState<Map<string, unknown[]>>(new Map());

  // Touch swipe
  const touchStartX = useRef<number | null>(null);

  // Fetch vehicles on-demand when truck sort activates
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

  const sortedQueue = useMemo(() => {
    if (!truckSort) return queue;
    return [...queue].sort((a, b) => {
      const av = (vehicleMap.get(a.id) ?? []) as any[];
      const bv = (vehicleMap.get(b.id) ?? []) as any[];
      const diff = bv.filter((v: any) => v.type?.toLowerCase() === "lastbil").length
                 - av.filter((v: any) => v.type?.toLowerCase() === "lastbil").length;
      return truckSort === "most" ? diff : -diff;
    });
  }, [queue, truckSort, vehicleMap]);

  const company = sortedQueue[idx] ?? null;

  // Persist last company ID whenever it changes
  useEffect(() => {
    if (company?.id) {
      try { localStorage.setItem(CALL_MODE_COMPANY_KEY, company.id); } catch { /* storage unavailable */ }
    }
  }, [company?.id]);

  function navigate(dir: "left" | "right") {
    if (animating) return;
    const next = dir === "right" ? idx + 1 : idx - 1;
    if (next < 0 || next >= sortedQueue.length) return;
    setDirection(dir);
    setAnimating(true);
    setTimeout(() => {
      setIdx(next);
      setDirection(null);
      setAnimating(false);
    }, 280);
  }

  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      // Arrow keys move the cursor while typing, and move within open menus and dialogs.
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, select, [role="textbox"], [role="dialog"], [role="menu"], [role="grid"]')) return;
      if (e.key === "ArrowRight") navigateRef.current("right");
      if (e.key === "ArrowLeft") navigateRef.current("left");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const isCustomSelected = selectedStatus.startsWith("custom:");
  const selectedCustom = isCustomSelected ? customStatuses.find((cs) => cs.id === selectedStatus.slice(7)) : null;
  const meta = isCustomSelected ? null : STATUS_META[selectedStatus as Status];

  const queueLabel = selectedCustom?.label ?? meta?.label;
  const total = sortedQueue.length;

  const slideClass = animating
    ? direction === "right"
      ? "-translate-x-16 opacity-0"
      : "translate-x-16 opacity-0"
    : "translate-x-0 opacity-100";

  if (loading) return <CallModeSkeleton />;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <header className="shrink-0 px-6 pt-5 pb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <h1 className="font-display text-3xl tracking-wide uppercase">Call mode</h1>
          <div className="flex gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className={button}>
                  <span className={`size-2 rounded-full ${meta?.dot ?? ""}`} style={selectedCustom ? { backgroundColor: selectedCustom.color } : undefined} />
                  {queueLabel}
                  <ChevronDown className="size-4 text-muted-foreground" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-48">
                <DropdownMenuRadioGroup value={selectedStatus} onValueChange={(v) => selectStatus(v as typeof selectedStatus)}>
                  {STATUS_ORDER.map((s) => (
                    <DropdownMenuRadioItem key={s} value={s} className="gap-2"><span className={`size-2 rounded-full ${STATUS_META[s].dot}`} />{STATUS_META[s].label}</DropdownMenuRadioItem>
                  ))}
                  {customStatuses.map((cs) => (
                    <DropdownMenuRadioItem key={cs.id} value={`custom:${cs.id}`} className="gap-2"><span className="size-2 rounded-full" style={{ backgroundColor: cs.color }} />{cs.label}</DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className={`inline-flex items-center gap-2 px-3 py-2 rounded-md border text-sm transition-colors ${truckSort ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-muted"}`}>
                  <SlidersHorizontal className="size-4" />
                  {truckSort === "most" ? "Most lastbilar" : truckSort === "least" ? "Fewest lastbilar" : "Lastbilar"}
                  <ChevronDown className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuRadioGroup value={truckSort ?? "none"} onValueChange={(v) => { setTruckSort(v === "none" ? null : (v as "most" | "least")); setIdx(0); }}>
                  {Object.entries(SORTS).map(([value, label]) => (
                    <DropdownMenuRadioItem key={value} value={value}>{label}</DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {total > 0 && (
          <div className="flex items-center gap-3">
            <button className={roundButton} title="Previous (left arrow key)" aria-label="Previous company" onClick={() => navigate("left")} disabled={idx === 0 || animating}>
              <ChevronLeft className="size-5" />
            </button>
            <div className="w-24 text-center">
              <div className="text-sm font-medium tabular-nums">{idx + 1} of {total}</div>
              <div className="mt-1 h-1 rounded-full bg-border overflow-hidden">
                <div className="h-full bg-primary transition-[width] duration-300" style={{ width: `${((idx + 1) / total) * 100}%` }} />
              </div>
            </div>
            <button className={roundButton} title="Next (right arrow key)" aria-label="Next company" onClick={() => navigate("right")} disabled={idx >= total - 1 || animating}>
              <ChevronRight className="size-5" />
            </button>
          </div>
        )}
      </header>

      <div className="flex-1 min-h-0 overflow-x-hidden overflow-y-auto px-6 pb-6">
        {company ? (
          <div
            className={`lg:h-full transition-all duration-280 ease-in-out motion-reduce:transition-none ${slideClass}`}
            onTouchStart={(e) => { touchStartX.current = e.touches[0].clientX; }}
            onTouchEnd={(e) => {
              if (touchStartX.current === null) return;
              const dx = e.changedTouches[0].clientX - touchStartX.current;
              touchStartX.current = null;
              if (Math.abs(dx) < 50) return;
              navigate(dx < 0 ? "right" : "left");
            }}
          >
            <CompanySheet key={company.id} company={company} customStatuses={customStatuses} onCompanyChange={upsertCompany} />
          </div>
        ) : (
          <div className="h-full rounded-xl border bg-card flex flex-col items-center justify-center gap-2 p-8 text-center">
            <Phone className="size-9 text-muted-foreground/50 mb-1" />
            <p className="text-sm font-medium">No companies in {queueLabel}</p>
            <p className="text-sm text-muted-foreground">Choose another list at the top to keep calling.</p>
          </div>
        )}
      </div>
    </div>
  );
}
