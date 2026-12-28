import { createFileRoute, useSearch } from "@tanstack/react-router";
import { CalendarSkeleton } from "@/components/PageSkeletons";
import { useEffect, useMemo, useState } from "react";
import { useCompanies } from "@/lib/companies";
import {
  listSchedules,
  deleteSchedule,
  toggleScheduleDone,
  isSameDay,
  type ScheduledCall,
} from "@/lib/schedule";
import { supabase } from "@/integrations/supabase/client";
import {
  Trash2,
  Check,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  LayoutGrid,
} from "lucide-react";
import { toast } from "sonner";
import { CompanyDrawer } from "@/components/CompanyDrawer";
import type { Company } from "@/lib/companies";

export const Route = createFileRoute("/_app/calendar")({
  validateSearch: (s: Record<string, unknown>): { date?: string } => ({
    date: typeof s.date === "string" ? s.date : undefined,
  }),
  component: CalendarPage,
});

type View = "month" | "week";

const HOUR_HEIGHT = 56; // px per hour in week view
// Normal opening hours. The week view stretches when a call is booked outside them.
const DAY_START = 7;
const DAY_END = 20;
const EVENT_MIN_H = 36;
const EVENT_GAP = 2;

function CalendarPage() {
  const { companies, upsertCompany, removeCompanies } = useCompanies();
  const { date: dateParam } = useSearch({ from: "/_app/calendar" });
  const [items, setItems] = useState<ScheduledCall[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<View>(dateParam ? "week" : "month");
  const [cursor, setCursor] = useState<Date>(() => {
    if (dateParam) { const d = new Date(`${dateParam}T00:00`); if (!isNaN(d.getTime())) return d; }
    return new Date();
  });
  const [selectedCompany, setSelectedCompany] = useState<Company | null>(null);

  const companyById = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of companies) m.set(c.id, c.name);
    return m;
  }, [companies]);

  async function refresh() {
    try {
      const list = await listSchedules();
      setItems(list);
    } catch (e: any) {
      toast.error(e.message ?? "Failed to load");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    const ch = (supabase as any)
      .channel("schedules-cal")
      .on("postgres_changes", { event: "*", schema: "public", table: "scheduled_calls" }, () =>
        refresh(),
      )
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  async function change(action: () => Promise<void>) {
    try {
      await action();
    } catch (e) {
      toast.error((e as { message?: string }).message ?? "Something went wrong");
    }
    await refresh();
  }

  function navigate(dir: -1 | 1) {
    setCursor((prev) => {
      const d = new Date(prev);
      if (view === "month") {
        d.setDate(1); // from the 31st, the next month would otherwise be skipped
        d.setMonth(d.getMonth() + dir);
      } else {
        d.setDate(d.getDate() + dir * 7);
      }
      return d;
    });
  }

  async function openCompany(id: string) {
    const listed = companies.find((c) => c.id === id);
    if (listed) return setSelectedCompany(listed);
    // Archived companies are not in the list.
    const { data } = await supabase.from("companies").select("*").eq("id", id).maybeSingle();
    if (data) setSelectedCompany(data);
    else toast.error("This company no longer exists");
  }

  function goToday() { setCursor(new Date()); }

  const headerLabel = useMemo(() => {
    if (view === "month") {
      return cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    }
    const week = getWeekDays(cursor);
    const first = week[0];
    const last = week[6];
    const sameMonth = first.getMonth() === last.getMonth();
    if (sameMonth) {
      return `${first.toLocaleDateString(undefined, { month: "long" })} ${first.getDate()}–${last.getDate()}, ${first.getFullYear()}`;
    }
    return `${first.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${last.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
  }, [cursor, view]);

  return (
    <div className="flex flex-col h-full p-6 gap-4">
      {/* Toolbar */}
      <div className="flex items-center gap-3 flex-wrap">
        <button
          onClick={goToday}
          className="px-3 py-1.5 text-sm border rounded-md hover:bg-muted transition-colors"
        >
          Today
        </button>
        <div className="flex items-center gap-1">
          <button
            onClick={() => navigate(-1)}
            className="size-8 inline-flex items-center justify-center rounded-md border hover:bg-muted transition-colors"
          >
            <ChevronLeft className="size-4" />
          </button>
          <button
            onClick={() => navigate(1)}
            className="size-8 inline-flex items-center justify-center rounded-md border hover:bg-muted transition-colors"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
        <h1 className="font-display text-xl tracking-wide flex-1 min-w-0 truncate">{headerLabel}</h1>
        <div className="flex items-center gap-1 border rounded-md p-0.5">
          <button
            onClick={() => setView("month")}
            className={`flex items-center gap-1.5 px-3 py-1 text-sm rounded transition-colors ${view === "month" ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
          >
            <LayoutGrid className="size-3.5" />
            Month
          </button>
          <button
            onClick={() => setView("week")}
            className={`flex items-center gap-1.5 px-3 py-1 text-sm rounded transition-colors ${view === "week" ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
          >
            <CalendarDays className="size-3.5" />
            Week
          </button>
        </div>
      </div>

      {/* Views */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {loading ? (
          <CalendarSkeleton />
        ) : view === "month" ? (
          <MonthView
            cursor={cursor}
            items={items}
            companyById={companyById}
            onDayClick={(d) => { setCursor(d); setView("week"); }}
            onDelete={(id) => change(() => deleteSchedule(id))}
            onToggle={(id, done) => change(() => toggleScheduleDone(id, done))}
            onCompanyClick={openCompany}
          />
        ) : (
          <WeekView
            cursor={cursor}
            items={items}
            companyById={companyById}
            onDelete={(id) => change(() => deleteSchedule(id))}
            onToggle={(id, done) => change(() => toggleScheduleDone(id, done))}
            onCompanyClick={openCompany}
          />
        )}
      </div>

      {selectedCompany && (
        <CompanyDrawer
          company={companies.find((c) => c.id === selectedCompany.id) ?? selectedCompany}
          onClose={() => setSelectedCompany(null)}
          onCompanyChange={(c: Company) => { upsertCompany(c); setSelectedCompany((open) => (open?.id === c.id ? c : open)); }}
          onCompanyDeleted={(id: string) => { removeCompanies([id]); setSelectedCompany(null); }}
        />
      )}
    </div>
  );
}

// ─── Month View ────────────────────────────────────────────────────────────────

function MonthView({
  cursor,
  items,
  companyById,
  onDayClick,
  onDelete,
  onToggle,
  onCompanyClick,
}: {
  cursor: Date;
  items: ScheduledCall[];
  companyById: Map<string, string>;
  onDayClick: (d: Date) => void;
  onDelete: (id: string) => void;
  onToggle: (id: string, done: boolean) => void;
  onCompanyClick: (companyId: string) => void;
}) {
  const today = new Date();
  const grid = buildMonthGrid(cursor);

  return (
    <div className="h-full flex flex-col border rounded-xl overflow-hidden bg-card">
      {/* Day-of-week headers */}
      <div className="grid grid-cols-7 border-b bg-muted/40">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div key={d} className="py-2 text-center text-xs font-semibold tracking-widest uppercase text-muted-foreground">
            {d}
          </div>
        ))}
      </div>

      {/* Weeks */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="grid grid-cols-7" style={{ gridAutoRows: "minmax(100px, 1fr)" }}>
          {grid.map((day, i) => {
            const inMonth = day.getMonth() === cursor.getMonth();
            const isToday = isSameDay(day, today);
            const dayItems = items
              .filter((s) => isSameDay(new Date(s.scheduled_at), day))
              .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));

            return (
              <div
                key={i}
                className={`border-b border-r p-1.5 flex flex-col gap-1 cursor-pointer hover:bg-muted/30 transition-colors ${!inMonth ? "bg-muted/10" : ""}`}
                onClick={() => onDayClick(day)}
              >
                <div className="flex items-center">
                  <span
                    className={`text-xs w-6 h-6 flex items-center justify-center rounded-full font-medium ${
                      isToday
                        ? "bg-primary text-primary-foreground"
                        : inMonth
                        ? "text-foreground"
                        : "text-muted-foreground"
                    }`}
                  >
                    {day.getDate()}
                  </span>
                </div>
                <div className="space-y-0.5 overflow-hidden">
                  {dayItems.slice(0, 3).map((s) => (
                    <EventChip
                      key={s.id}
                      schedule={s}
                      companyById={companyById}
                      onDelete={onDelete}
                      onToggle={onToggle}
                      onCompanyClick={onCompanyClick}
                    />
                  ))}
                  {dayItems.length > 3 && (
                    <div className="text-[10px] text-muted-foreground pl-1">
                      +{dayItems.length - 3} more
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function EventChip({
  schedule: s,
  companyById,
  onDelete,
  onToggle,
  onCompanyClick,
}: {
  schedule: ScheduledCall;
  companyById: Map<string, string>;
  onDelete: (id: string) => void;
  onToggle: (id: string, done: boolean) => void;
  onCompanyClick: (companyId: string) => void;
}) {
  const time = new Date(s.scheduled_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const company = companyById.get(s.company_id) ?? s.title;

  return (
    <div
      className={`group flex items-center gap-1 rounded px-1 py-0.5 text-[10px] truncate cursor-pointer ${
        s.done
          ? "bg-muted text-muted-foreground line-through"
          : "bg-primary/10 text-primary border border-primary/20"
      }`}
      onClick={(e) => { e.stopPropagation(); onCompanyClick(s.company_id); }}
    >
      <span className="tabular-nums shrink-0">{time}</span>
      <span className="truncate flex-1">{company}</span>
      <button
        onClick={(e) => { e.stopPropagation(); onToggle(s.id, !s.done); }}
        className="opacity-0 group-hover:opacity-100 shrink-0 transition-opacity"
        title={s.done ? "Mark not done" : "Mark done"}
      >
        <Check className="size-2.5" />
      </button>
      <button
        onClick={(e) => { e.stopPropagation(); if (confirm("Delete?")) onDelete(s.id); }}
        className="opacity-0 group-hover:opacity-100 shrink-0 text-destructive transition-opacity"
      >
        <Trash2 className="size-2.5" />
      </button>
    </div>
  );
}

// ─── Week View ────────────────────────────────────────────────────────────────

function WeekView({
  cursor,
  items,
  companyById,
  onDelete,
  onToggle,
  onCompanyClick,
}: {
  cursor: Date;
  items: ScheduledCall[];
  companyById: Map<string, string>;
  onDelete: (id: string) => void;
  onToggle: (id: string, done: boolean) => void;
  onCompanyClick: (companyId: string) => void;
}) {
  const today = new Date();
  const week = getWeekDays(cursor);

  const itemsByDay = week.map((day) => items.filter((s) => isSameDay(new Date(s.scheduled_at), day)));
  const eventHours = itemsByDay.flat().map((s) => new Date(s.scheduled_at).getHours());
  const dayStart = Math.min(DAY_START, ...eventHours);
  const dayEnd = Math.max(DAY_END, ...eventHours.map((h) => h + 1));

  // Each hour is as tall as its busiest day needs.
  const slots: HourSlot[] = [];
  let totalHeight = 0;
  for (let hour = dayStart; hour < dayEnd; hour++) {
    const busiest = Math.max(
      ...itemsByDay.map((list) => list.filter((s) => new Date(s.scheduled_at).getHours() === hour).length),
    );
    const height = Math.max(HOUR_HEIGHT, busiest * (EVENT_MIN_H + EVENT_GAP) + EVENT_GAP + 4);
    slots.push({ hour, top: totalHeight, height });
    totalHeight += height;
  }

  return (
    <div className="h-full flex flex-col border rounded-xl overflow-hidden bg-card">
      {/* Day header row */}
      <div className="flex border-b bg-muted/40 shrink-0">
        <div className="w-14 shrink-0" />
        {week.map((day) => {
          const isToday = isSameDay(day, today);
          return (
            <div key={day.toISOString()} className="flex-1 py-2 text-center border-l">
              <div className="text-[10px] font-semibold tracking-widest uppercase text-muted-foreground">
                {day.toLocaleDateString(undefined, { weekday: "short" })}
              </div>
              <div
                className={`mx-auto mt-0.5 w-7 h-7 flex items-center justify-center rounded-full text-sm font-medium ${
                  isToday ? "bg-primary text-primary-foreground" : ""
                }`}
              >
                {day.getDate()}
              </div>
            </div>
          );
        })}
      </div>

      {/* Time grid */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="flex" style={{ minHeight: totalHeight }}>
          {/* Hour labels */}
          <div className="w-14 shrink-0 relative" style={{ height: totalHeight }}>
            {slots.map(({ hour: h, top }) => (
              <div
                key={h}
                className="absolute w-full pr-2 text-right text-[10px] text-muted-foreground"
                style={{ top: top + 4 }}
              >
                {h === 0 ? "12 AM" : h === 12 ? "12 PM" : h > 12 ? `${h - 12} PM` : `${h} AM`}
              </div>
            ))}
          </div>

          {/* Day columns */}
          {week.map((day, dayIndex) => {
            const isToday = isSameDay(day, today);

            return (
              <div
                key={day.toISOString()}
                className={`flex-1 relative border-l ${isToday ? "bg-primary/5" : ""}`}
                style={{ height: totalHeight }}
              >
                {/* Hour lines */}
                {slots.map(({ hour, top }) => (
                  <div
                    key={hour}
                    className="absolute w-full border-t border-border/40"
                    style={{ top }}
                  />
                ))}

                {/* Current time indicator */}
                {isToday && <CurrentTimeLine slots={slots} />}

                {/* Events — stacked within their expanded hour slot */}
                {stackEvents(itemsByDay[dayIndex], slots).map(({ schedule: s, top, height }) => (
                  <WeekEvent
                    key={s.id}
                    schedule={s}
                    top={top}
                    height={height}
                    companyById={companyById}
                    onDelete={onDelete}
                    onToggle={onToggle}
                    onCompanyClick={onCompanyClick}
                  />
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

type HourSlot = { hour: number; top: number; height: number };

/** Stacks the calls of one day inside their hour. */
function stackEvents(events: ScheduledCall[], slots: HourSlot[]) {
  return slots.flatMap(({ hour, top, height }) => {
    const group = events
      .filter((s) => new Date(s.scheduled_at).getHours() === hour)
      .sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime());
    const itemHeight = Math.max(32, Math.floor((height - EVENT_GAP) / group.length) - EVENT_GAP);
    return group.map((schedule, i) => ({
      schedule,
      top: top + EVENT_GAP + i * (itemHeight + EVENT_GAP),
      height: itemHeight,
    }));
  });
}

function WeekEvent({
  schedule: s,
  top,
  height,
  companyById,
  onDelete,
  onToggle,
  onCompanyClick,
}: {
  schedule: ScheduledCall;
  top: number;
  height: number;
  companyById: Map<string, string>;
  onDelete: (id: string) => void;
  onToggle: (id: string, done: boolean) => void;
  onCompanyClick: (companyId: string) => void;
}) {
  const d = new Date(s.scheduled_at);
  const company = companyById.get(s.company_id) ?? s.title;
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  return (
    <div
      className={`group absolute left-1 right-1 rounded-md px-2 py-1 text-xs overflow-hidden cursor-pointer ${
        s.done
          ? "bg-muted border border-border text-muted-foreground"
          : "bg-primary/15 border border-primary/30 text-primary"
      }`}
      style={{ top, height }}
      onClick={() => onCompanyClick(s.company_id)}
    >
      <div className="flex items-start justify-between gap-1">
        <div className="min-w-0">
          <div className={`font-medium truncate ${s.done ? "line-through" : ""}`}>{company}</div>
          <div className="text-[10px] tabular-nums opacity-70">{time}</div>
          {s.note && <div className="text-[10px] opacity-60 truncate">{s.note}</div>}
        </div>
        <div className="flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
          <button
            onClick={(e) => { e.stopPropagation(); onToggle(s.id, !s.done); }}
            className="size-5 flex items-center justify-center rounded hover:bg-black/10"
            title={s.done ? "Mark not done" : "Mark done"}
          >
            <Check className="size-3" />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); if (confirm("Delete?")) onDelete(s.id); }}
            className="size-5 flex items-center justify-center rounded hover:bg-destructive/20 text-destructive"
          >
            <Trash2 className="size-3" />
          </button>
        </div>
      </div>
    </div>
  );
}

function CurrentTimeLine({ slots }: { slots: HourSlot[] }) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  const slot = slots.find((s) => s.hour === now.getHours());
  if (!slot) return null;
  const top = slot.top + (now.getMinutes() / 60) * slot.height;

  return (
    <div className="absolute left-0 right-0 z-10 flex items-center pointer-events-none" style={{ top }}>
      <div className="w-2 h-2 rounded-full bg-red-500 -ml-1 shrink-0" />
      <div className="flex-1 border-t border-red-500" />
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildMonthGrid(cursor: Date): Date[] {
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startOffset = firstDay.getDay(); // 0=Sun
  const endPad = (7 - ((startOffset + lastDay.getDate()) % 7)) % 7;

  const grid: Date[] = [];
  for (let i = startOffset; i > 0; i--) {
    const d = new Date(year, month, 1 - i);
    grid.push(d);
  }
  for (let d = 1; d <= lastDay.getDate(); d++) {
    grid.push(new Date(year, month, d));
  }
  for (let i = 1; i <= endPad; i++) {
    grid.push(new Date(year, month + 1, i));
  }
  return grid;
}

function getWeekDays(cursor: Date): Date[] {
  const d = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
  const day = d.getDay(); // 0=Sun
  const sunday = new Date(d);
  sunday.setDate(d.getDate() - day);
  return Array.from({ length: 7 }, (_, i) => {
    const dd = new Date(sunday);
    dd.setDate(sunday.getDate() + i);
    return dd;
  });
}
