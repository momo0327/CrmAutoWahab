import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useCompanies, STATUS_META, STATUS_ORDER, type Company, type Status } from "@/lib/companies";
import { CompanyStatusBadge } from "@/components/CompanyStatusBadge";
import { useCustomStatuses } from "@/lib/custom-statuses";
import { supabase } from "@/integrations/supabase/client";
import {
  ChevronLeft,
  ChevronRight,
  Phone,
  CalendarIcon,
  Plus,
  ExternalLink,
  Trash2,
  Copy,
  Check,
  ChevronDown,
  Mail,
  Loader2,
  Send,
  SlidersHorizontal,
} from "lucide-react";
import { EmailComposer } from "@/components/EmailComposer";
import { toast } from "sonner";
import { PhoneButtons } from "@/components/PhoneButtons";
import { CallModeSkeleton } from "@/components/PageSkeletons";
import { VehiclesTable, type Vehicle } from "@/components/VehiclesTable";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  listSchedulesForCompany,
  createSchedule,
  deleteSchedule,
  toggleScheduleDone,
  type ScheduledCall,
} from "@/lib/schedule";

export const Route = createFileRoute("/_app/call-mode")({ component: CallModePage });

const countTrucksInVehicles = (c: { vehicles?: unknown }) =>
  ((c.vehicles as any[]) ?? []).filter((v: any) => v.type?.toLowerCase() === "lastbil").length;

// ─── Auto-answer helpers (shared with CompanyDrawer) ──────────────────────────
const AUTO_ANSWERS_KEY = "schedule_auto_answers";
const DEFAULT_ANSWERS = ["Follow-up call", "Återkoppla", "Prisförfrågan", "Boka möte"];
function loadAutoAnswers(): string[] {
  try {
    const raw = localStorage.getItem(AUTO_ANSWERS_KEY);
    if (raw) return JSON.parse(raw) as string[];
  } catch {}
  return DEFAULT_ANSWERS;
}
function saveAutoAnswers(list: string[]) {
  localStorage.setItem(AUTO_ANSWERS_KEY, JSON.stringify(list));
}

// ─── Page ──────────────────────────────────────────────────────────────────────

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
  const [statusOpen, setStatusOpen] = useState(false);

  function selectStatus(s: Status | `custom:${string}`) {
    setSelectedStatus(s);
    try { localStorage.setItem(CALL_MODE_STATUS_KEY, s); } catch {}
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
  const [truckSortOpen, setTruckSortOpen] = useState(false);
  const [vehicleMap, setVehicleMap] = useState<Map<string, unknown[]>>(new Map());
  const cardRef = useRef<HTMLDivElement>(null);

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
      try { localStorage.setItem(CALL_MODE_COMPANY_KEY, company.id); } catch {}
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
      if (e.key === "ArrowRight") navigateRef.current("right");
      if (e.key === "ArrowLeft") navigateRef.current("left");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const isCustomSelected = selectedStatus.startsWith("custom:");
  const selectedCustom = isCustomSelected ? customStatuses.find((cs) => cs.id === selectedStatus.slice(7)) : null;
  const meta = isCustomSelected ? null : STATUS_META[selectedStatus as Status];

  const slideClass = animating
    ? direction === "right"
      ? "-translate-x-16 opacity-0"
      : "translate-x-16 opacity-0"
    : "translate-x-0 opacity-100";

  if (loading) return <CallModeSkeleton />;

  return (
    <div className="relative flex flex-col h-full bg-background overflow-hidden">
      {/* Header */}
      <div className="shrink-0 border-b px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl tracking-wide uppercase">Call Mode</h1>
          <div className="relative mt-0.5">
            <button
              onClick={() => setStatusOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              {selectedCustom
                ? <span className="size-1.5 rounded-full" style={{ backgroundColor: selectedCustom.color }} />
                : <span className={`size-1.5 rounded-full ${meta?.dot}`} />}
              {selectedCustom?.label ?? meta?.label} · {queue.length} companies
              <ChevronDown className="size-3" />
            </button>
            {statusOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setStatusOpen(false)} />
                <div className="absolute top-full left-0 mt-1 z-50 bg-card border rounded-lg shadow-lg py-1 min-w-[160px]">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground px-3 py-1.5">Default</p>
                  {STATUS_ORDER.map((s) => {
                    const m = STATUS_META[s];
                    return (
                      <button
                        key={s}
                        onClick={() => { selectStatus(s); setStatusOpen(false); }}
                        className={`w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted transition-colors text-left ${selectedStatus === s ? "font-semibold" : ""}`}
                      >
                        <span className={`size-2 rounded-full ${m.dot}`} />
                        {m.label}
                        {selectedStatus === s && <Check className="size-3 ml-auto" />}
                      </button>
                    );
                  })}
                  {customStatuses.length > 0 && (
                    <>
                      <div className="border-t my-1" />
                      <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground px-3 py-1.5">Custom</p>
                      {customStatuses.map((cs) => {
                        const key = `custom:${cs.id}` as const;
                        return (
                          <button
                            key={cs.id}
                            onClick={() => { selectStatus(key); setStatusOpen(false); }}
                            className={`w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted transition-colors text-left ${selectedStatus === key ? "font-semibold" : ""}`}
                          >
                            <span className="size-2 rounded-full" style={{ backgroundColor: cs.color }} />
                            {cs.label}
                            {selectedStatus === key && <Check className="size-3 ml-auto" />}
                          </button>
                        );
                      })}
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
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
                <div className="absolute right-0 mt-1 z-50 w-52 rounded-md border bg-popover shadow-md overflow-hidden">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground px-3 py-2">Sort by lastbilar</p>
                  {([
                    { value: "most", label: "Most lastbilar first" },
                    { value: "least", label: "Fewest lastbilar first" },
                  ] as const).map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => { setTruckSort(truckSort === opt.value ? null : opt.value); setTruckSortOpen(false); setIdx(0); }}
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
                        onClick={() => { setTruckSort(null); setTruckSortOpen(false); setIdx(0); }}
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
          <button
            onClick={() => navigate("left")}
            disabled={idx === 0 || animating}
            className="size-9 inline-flex items-center justify-center rounded-full border hover:bg-muted disabled:opacity-30 transition-colors"
          >
            <ChevronLeft className="size-5" />
          </button>
          <span className="text-sm text-muted-foreground tabular-nums w-16 text-center">
            {idx + 1} / {sortedQueue.length}
          </span>
          <button
            onClick={() => navigate("right")}
            disabled={idx === sortedQueue.length - 1 || animating}
            className="size-9 inline-flex items-center justify-center rounded-full border hover:bg-muted disabled:opacity-30 transition-colors"
          >
            <ChevronRight className="size-5" />
          </button>
        </div>
      </div>

      {/* Progress bar */}
      <div className="shrink-0 h-1 bg-muted">
        <div
          className="h-full bg-primary transition-all duration-300"
          style={{ width: `${((idx + 1) / sortedQueue.length) * 100}%` }}
        />
      </div>

      {/* Content area */}
      <div className="flex-1 min-h-0 relative overflow-hidden">
        {sortedQueue.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-4 text-muted-foreground">
            <Phone className="size-12 opacity-20" />
            <p className="text-lg font-medium">No companies with status "{selectedCustom?.label ?? meta?.label}"</p>
            <p className="text-sm">All caught up!</p>
          </div>
        ) : (
          <div
            ref={cardRef}
            className={`h-full transition-all duration-280 ease-in-out ${slideClass}`}
            onTouchStart={(e) => { touchStartX.current = e.touches[0].clientX; }}
            onTouchEnd={(e) => {
              if (touchStartX.current === null) return;
              const dx = e.changedTouches[0].clientX - touchStartX.current;
              touchStartX.current = null;
              if (Math.abs(dx) < 50) return;
              navigate(dx < 0 ? "right" : "left");
            }}
          >
            {company && (
              <CompanyCard
                key={company.id}
                company={company}
                customStatuses={customStatuses}
                onCompanyChange={(c) => upsertCompany(c)}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Copy button ──────────────────────────────────────────────────────────────

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  function copy(e: React.MouseEvent) {
    e.stopPropagation();
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }
  return (
    <button
      onClick={copy}
      title="Copy"
      className="shrink-0 size-6 inline-flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
    >
      {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
    </button>
  );
}

// ─── Company Card ─────────────────────────────────────────────────────────────

function CompanyCard({
  company: initial,
  customStatuses,
  onCompanyChange,
}: {
  company: Company;
  customStatuses: { id: string; label: string; color: string }[];
  onCompanyChange: (c: Company) => void;
}) {
  const [company, setCompany] = useState(initial);
  const [notes, setNotes] = useState(initial.notes ?? "");
  const [schedules, setSchedules] = useState<ScheduledCall[]>([]);
  const [schedTitle, setSchedTitle] = useState("Call");
  const [schedDate, setSchedDate] = useState<Date | undefined>(new Date());
  const [schedTime, setSchedTime] = useState("09:00");
  const [savingNotes, setSavingNotes] = useState(false);

  // Email state
  const [email, setEmail] = useState((initial as any).email ?? "");
  const [emailFocused, setEmailFocused] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const [showEmailComposer, setShowEmailComposer] = useState(false);

  // Custom phone state
  const [newPhone, setNewPhone] = useState("");
  const [savingPhone, setSavingPhone] = useState(false);

  // Reset when company changes
  useEffect(() => {
    setCompany(initial);
    setNotes(initial.notes ?? "");
    setEmail((initial as any).email ?? "");
    setEmailFocused(false);
    setShowEmailComposer(false);
    setNewPhone("");
    setSchedTitle("Call");
    setSchedDate(new Date());
    setSchedTime("09:00");
    listSchedulesForCompany(initial.id).then(setSchedules).catch(() => {});
    // Fetch full row (including research_raw) since list query omits it.
    supabase.from("companies").select("*").eq("id", initial.id).single().then(({ data }) => {
      if (data) setCompany(data as Company);
    });
  }, [initial.id]);

  async function changeStatus(status: Status) {
    const { data, error } = await supabase
      .from("companies")
      .update({ status, custom_status_id: null, last_contact: new Date().toISOString() })
      .eq("id", company.id)
      .select()
      .single();
    if (error) return toast.error(error.message, { position: "bottom-right" });
    const row = data as Company;
    setCompany(row);
    onCompanyChange(row);
    toast.success(`Status: ${STATUS_META[status].label}`, { position: "bottom-right" });
    const { data: u } = await supabase.auth.getUser();
    if (u.user) {
      await supabase.from("call_logs").insert({
        company_id: company.id,
        user_id: u.user.id,
        outcome: "status_change",
        note: `Status changed to ${STATUS_META[status].label}`,
      });
    }
  }

  async function saveNotes() {
    const saved = company.notes ?? "";
    if (notes === saved) return;
    setSavingNotes(true);
    const stamp = new Date().toLocaleString("sv-SE", {
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit",
    }).replace("T", " ");
    // Only stamp the new content the user added, then append to existing notes
    const newContent = notes.slice(saved.length).trim();
    const stamped = newContent
      ? (saved ? `${saved}\n\n[${stamp}]\n${newContent}` : `[${stamp}]\n${newContent}`)
      : notes;
    const { data, error } = await supabase.from("companies").update({ notes: stamped }).eq("id", company.id).select().single();
    setSavingNotes(false);
    if (error) return toast.error(error.message, { position: "bottom-right" });
    const row = data as Company;
    setNotes(stamped);
    setCompany(row);
    onCompanyChange(row);
    toast.success("Notes saved", { position: "bottom-right" });
  }

  async function addSchedule() {
    if (!schedDate) return toast.error("Pick a date", { position: "bottom-right" });
    const [hh, mm] = schedTime.split(":").map(Number);
    const dt = new Date(schedDate);
    dt.setHours(hh || 9, mm || 0, 0, 0);
    try {
      await createSchedule({ company_id: company.id, scheduled_at: dt.toISOString(), title: schedTitle.trim() || "Call" });
      toast.success("Scheduled", { position: "bottom-right" });
      setSchedDate(new Date());
      setSchedTitle("Call");
      listSchedulesForCompany(company.id).then(setSchedules).catch(() => {});
    } catch (e: any) {
      toast.error(e.message ?? "Failed to schedule", { position: "bottom-right" });
    }
  }

  async function changeCustomStatus(customStatusId: string, label: string) {
    const { data, error } = await supabase
      .from("companies")
      .update({ custom_status_id: customStatusId, last_contact: new Date().toISOString() })
      .eq("id", company.id)
      .select()
      .single();
    if (error) return toast.error(error.message, { position: "bottom-right" });
    const row = data as Company;
    setCompany(row);
    onCompanyChange(row);
    toast.success(`Status: ${label}`, { position: "bottom-right" });
    const { data: u } = await supabase.auth.getUser();
    if (u.user) {
      await supabase.from("call_logs").insert({
        company_id: company.id,
        user_id: u.user.id,
        outcome: "status_change",
        note: `Status changed to ${label}`,
      });
    }
  }

  async function saveEmail() {
    setEmailFocused(false);
    if (email === ((company as any).email ?? "")) return;
    setSavingEmail(true);
    const { error } = await supabase.from("companies").update({ email: email.trim() || null }).eq("id", company.id);
    setSavingEmail(false);
    if (error) return toast.error(error.message, { position: "bottom-right" });
    const updated = { ...company, email: email.trim() || null } as any;
    setCompany(updated);
    onCompanyChange(updated);
    toast.success("Email saved", { position: "bottom-right" });
  }

  async function addPhone() {
    const trimmed = newPhone.trim();
    if (!trimmed) return;
    setSavingPhone(true);
    const phones = [...(company.phones ?? []), trimmed];
    const { data, error } = await supabase.from("companies").update({ phones }).eq("id", company.id).select().single();
    setSavingPhone(false);
    if (error) return toast.error(error.message, { position: "bottom-right" });
    const row = data as Company;
    setCompany(row);
    onCompanyChange(row);
    setNewPhone("");
    toast.success("Phone number added", { position: "bottom-right" });
  }

  const researchPhones = (company.research_raw as any)?.phones as string[] | undefined;
  const vehicles = (company.vehicles as unknown) as Vehicle[] | undefined;

  return (
    <div className="h-full grid grid-cols-2 grid-rows-1 gap-0 p-4 gap-4">

      {/* ── Left column ── */}
      <div className="flex flex-col gap-3 min-h-0">

        {/* Identity */}
        <div className="bg-card border rounded-xl p-4 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="font-display text-xl tracking-wide truncate">{company.name}</h2>
                <CopyButton text={company.name} />
              </div>
              {company.org_number && (
                <div className="flex items-center gap-1.5 mt-0.5">
                  <p className="text-xs text-muted-foreground">{company.org_number}</p>
                  <CopyButton text={company.org_number} />
                </div>
              )}
              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                {company.address && <span>{company.address}</span>}
                {company.fleet_size && <span>{company.fleet_size} fordon</span>}
                {company.contact_person && <span>{company.contact_person}</span>}
                {company.website && (
                  <a href={company.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-foreground">
                    <ExternalLink className="size-3" /> Website
                  </a>
                )}
              </div>
            </div>
            <CompanyStatusBadge company={company} />
          </div>
          <div className="mt-3">
            <PhoneButtons
              phones={company.phones ?? []}
              researchPhones={researchPhones}
              companyId={company.id}
              contactName={company.name}
            />
          </div>

          {/* Add custom phone number */}
          <div className="mt-2 flex gap-1.5">
            <input
              type="tel"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") addPhone(); }}
              placeholder="Add phone number…"
              className="flex-1 px-2.5 py-1 rounded-md border bg-background text-xs focus:outline-none focus:ring-1 focus:ring-ring"
            />
            <button
              onClick={addPhone}
              disabled={!newPhone.trim() || savingPhone}
              className="px-2.5 py-1 rounded-md border bg-background text-xs hover:bg-muted disabled:opacity-40 transition-colors shrink-0 inline-flex items-center gap-1"
            >
              {savingPhone ? <Loader2 className="size-3 animate-spin" /> : <Plus className="size-3" />}
              Add
            </button>
          </div>

          {/* Email */}
          <div className="mt-2">
            {email.trim() && !emailFocused ? (
              <div className="flex items-center gap-1.5">
                <Mail className="size-3.5 text-muted-foreground shrink-0" />
                <span
                  className="text-xs truncate flex-1 cursor-text"
                  onClick={() => setEmailFocused(true)}
                >
                  {email}
                </span>
                <CopyButton text={email} />
                <button
                  onClick={() => setShowEmailComposer(true)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-primary text-primary-foreground text-xs hover:opacity-90 shrink-0"
                >
                  <Send className="size-3" /> Skicka mejl
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Mail className="absolute left-2 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
                  <input
                    autoFocus={emailFocused}
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onFocus={() => setEmailFocused(true)}
                    onBlur={saveEmail}
                    onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                    placeholder="Add email address…"
                    className="w-full pl-7 pr-2 py-1 rounded-md border bg-background text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                </div>
                {savingEmail && <Loader2 className="size-3.5 animate-spin text-muted-foreground shrink-0" />}
              </div>
            )}
          </div>
        </div>

        {/* Status change */}
        <div className="bg-card border rounded-xl p-4 shrink-0">
          <h3 className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">Change Status</h3>
          <div className="flex flex-wrap gap-2">
            {STATUS_ORDER.filter((s) => s !== "new").map((s) => {
              const m = STATUS_META[s];
              return (
                <button
                  key={s}
                  onClick={() => changeStatus(s)}
                  className={`inline-flex items-center gap-1.5 text-[11px] font-medium tracking-[0.12em] uppercase px-3 py-1.5 rounded-full border transition-colors hover:opacity-80 cursor-pointer ${m.tone}`}
                >
                  <span className={`size-1.5 rounded-full ${m.dot}`} />
                  {m.label}
                </button>
              );
            })}
            {customStatuses.map((cs) => (
              <button
                key={cs.id}
                onClick={() => changeCustomStatus(cs.id, cs.label)}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-[0.12em] uppercase px-3 py-1.5 rounded-full border transition-colors hover:opacity-80 cursor-pointer"
                style={{ borderColor: cs.color + "66", color: cs.color, backgroundColor: cs.color + "1a" }}
              >
                <span className="size-1.5 rounded-full" style={{ backgroundColor: cs.color }} />
                {cs.label}
              </button>
            ))}
          </div>
        </div>

        {/* Vehicles (if any) */}
        {vehicles && vehicles.length > 0 && (
          <div className="bg-card border rounded-xl p-4 flex-1 min-h-0 overflow-y-auto">
            <h3 className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">Vehicles</h3>
            <VehiclesTable vehicles={vehicles} />
          </div>
        )}
      </div>

      {/* ── Right column ── */}
      <div className="flex flex-col gap-3 min-h-0">

        {/* Notes */}
        <div className="bg-card border rounded-xl p-4 flex-1 min-h-0 flex flex-col">
          <h3 className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2 shrink-0">Internal Notes</h3>
          <div className="flex-1 min-h-0">
            <CallModeNotesField value={notes} onChange={setNotes} onBlur={saveNotes} saving={savingNotes} />
          </div>
        </div>

        {/* Schedule */}
        <div className="bg-card border rounded-xl p-4 shrink-0">
          <h3 className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">Schedule a Call</h3>
          <div className="flex gap-2 items-center mb-2">
            <input
              value={schedTitle}
              onChange={(e) => setSchedTitle(e.target.value)}
              placeholder="Title"
              className="flex-1 px-3 py-1.5 rounded-md border bg-background text-sm"
            />
            <CallModeAutoAnswerPicker onSelect={setSchedTitle} />
          </div>
          <div className="flex gap-2 flex-wrap">
            <Popover>
              <PopoverTrigger asChild>
                <button className="flex-1 min-w-[130px] inline-flex items-center gap-2 px-3 py-1.5 rounded-md border bg-background text-sm">
                  <CalendarIcon className="size-3.5 text-muted-foreground" />
                  {schedDate
                    ? schedDate.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })
                    : "Pick a date"}
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  selected={schedDate}
                  onSelect={setSchedDate}
                  defaultMonth={schedDate ?? new Date()}
                  className="p-3 pointer-events-auto"
                />
              </PopoverContent>
            </Popover>
            <input
              type="time"
              value={schedTime}
              onChange={(e) => setSchedTime(e.target.value)}
              className="px-3 py-1.5 rounded-md border bg-background text-sm w-28"
            />
            <button
              onClick={addSchedule}
              className="px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-sm hover:opacity-90 inline-flex items-center gap-1"
            >
              <Plus className="size-4" /> Add
            </button>
          </div>

          {schedules.length > 0 && (
            <ul className="space-y-1.5 mt-2 max-h-36 overflow-y-auto">
              {schedules.map((s) => {
                const dt = new Date(s.scheduled_at);
                return (
                  <li key={s.id} className="flex items-center gap-2 text-sm border rounded-md px-3 py-1.5">
                    <CalendarIcon className="size-3.5 text-muted-foreground shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className={`font-medium truncate text-xs ${s.done ? "line-through text-muted-foreground" : ""}`}>{s.title}</div>
                      <div className="text-[10px] text-muted-foreground">
                        {dt.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}
                        {" · "}
                        {dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </div>
                    </div>
                    <button
                      onClick={async () => { await toggleScheduleDone(s.id, !s.done); listSchedulesForCompany(company.id).then(setSchedules).catch(() => {}); }}
                      className="text-xs px-2 py-1 rounded border hover:bg-muted shrink-0"
                    >
                      {s.done ? "Undo" : "Done"}
                    </button>
                    <button
                      onClick={async () => {
                        if (!confirm("Delete?")) return;
                        await deleteSchedule(s.id);
                        listSchedulesForCompany(company.id).then(setSchedules).catch(() => {});
                      }}
                      className="size-6 inline-flex items-center justify-center rounded border hover:bg-destructive/10 text-destructive shrink-0"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {showEmailComposer && email.trim() && (
        <EmailComposer
          companyId={company.id}
          companyName={company.name}
          contactName={(company as any).contact_person}
          toEmail={email.trim()}
          onClose={() => setShowEmailComposer(false)}
        />
      )}
    </div>
  );
}

// ─── Notes field with faded timestamps ────────────────────────────────────────

const STAMP_RE = /^(\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}\])$/m;

function CallModeNotesField({
  value,
  onChange,
  onBlur,
  saving,
}: {
  value: string;
  onChange: (v: string) => void;
  onBlur: () => void;
  saving: boolean;
}) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <textarea
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => { setEditing(false); onBlur(); }}
        className="w-full h-full px-3 py-2 rounded-md border bg-background text-sm resize-none focus:outline-none focus:ring-1 focus:ring-ring"
        placeholder="Internal notes…"
      />
    );
  }

  if (!value) {
    return (
      <div
        onClick={() => setEditing(true)}
        className="w-full h-full px-3 py-2 rounded-md border bg-background text-sm text-muted-foreground cursor-text"
      >
        Internal notes…
      </div>
    );
  }

  const lines = value.split("\n");
  return (
    <div
      onClick={() => setEditing(true)}
      className="w-full h-full px-3 py-2 rounded-md border bg-background text-sm cursor-text whitespace-pre-wrap overflow-y-auto leading-relaxed"
    >
      {lines.map((line, i) =>
        STAMP_RE.test(line)
          ? <span key={i} className="text-muted-foreground/50 text-xs">{line}{"\n"}</span>
          : <span key={i}>{line}{i < lines.length - 1 ? "\n" : ""}</span>
      )}
    </div>
  );
}

// ─── Auto-answer picker ───────────────────────────────────────────────────────

function CallModeAutoAnswerPicker({ onSelect }: { onSelect: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [answers, setAnswers] = useState<string[]>(loadAutoAnswers);
  const [newAnswer, setNewAnswer] = useState("");

  function pick(a: string) { onSelect(a); setOpen(false); }

  function add() {
    const trimmed = newAnswer.trim();
    if (!trimmed || answers.includes(trimmed)) return;
    const updated = [...answers, trimmed];
    setAnswers(updated);
    saveAutoAnswers(updated);
    setNewAnswer("");
    onSelect(trimmed);
    setOpen(false);
  }

  function remove(a: string, e: React.MouseEvent) {
    e.stopPropagation();
    const updated = answers.filter((x) => x !== a);
    setAnswers(updated);
    saveAutoAnswers(updated);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" title="Quick titles" className="shrink-0 size-9 inline-flex items-center justify-center rounded-md border bg-background hover:bg-muted transition-colors">
          <Plus className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2 space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground px-1">Quick titles</p>
        <ul className="space-y-0.5">
          {answers.map((a) => (
            <li key={a}>
              <button type="button" onClick={() => pick(a)} className="group w-full flex items-center justify-between gap-2 text-sm px-2 py-1.5 rounded-md hover:bg-muted text-left">
                <span className="truncate">{a}</span>
                <span role="button" onClick={(e) => remove(a, e)} className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-opacity shrink-0">
                  <Trash2 className="size-3" />
                </span>
              </button>
            </li>
          ))}
          {answers.length === 0 && <li className="text-xs text-muted-foreground italic px-2 py-1">No saved titles yet.</li>}
        </ul>
        <div className="flex gap-1.5 pt-1 border-t">
          <input
            value={newAnswer}
            onChange={(e) => setNewAnswer(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") add(); }}
            placeholder="New title…"
            className="flex-1 px-2 py-1 text-xs rounded-md border bg-background"
          />
          <button type="button" onClick={add} disabled={!newAnswer.trim()} className="px-2 py-1 text-xs rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40">
            Save
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
