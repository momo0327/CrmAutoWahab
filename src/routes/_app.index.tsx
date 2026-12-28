import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useCompanies, type CallLog } from "@/lib/companies";
import { DashboardSkeleton } from "@/components/PageSkeletons";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { listSchedules, getWeekFromToday, type ScheduledCall } from "@/lib/schedule";
import { Building2, PhoneCall, TrendingUp, CheckCircle2, Search, ArrowRight, PhoneIncoming, PhoneOutgoing, PhoneMissed, Calendar as CalendarIcon } from "lucide-react";

export const Route = createFileRoute("/_app/")({ component: Dashboard });

function getGreeting() {
  const h = new Date().getHours();
  if (h < 10) return "God morgon";
  if (h < 17) return "God dag";
  return "God kväll";
}

// Stable — computed once at module load, never changes within a session.
const THIS_WEEK = getWeekFromToday();

function Dashboard() {
  const { companies, loading } = useCompanies();
  const { user } = useAuth();
  const [firstName, setFirstName] = useState<string | null>(null);
  const [calls, setCalls] = useState<CallLog[]>([]);
  const [callsLoading, setCallsLoading] = useState(true);
  const [schedulesLoading, setSchedulesLoading] = useState(true);
  const [callsTodayCount, setCallsTodayCount] = useState(0);
  const [schedules, setSchedules] = useState<ScheduledCall[]>([]);

  useEffect(() => {
    if (!user?.id) return;
    supabase.from("profiles").select("first_name").eq("user_id", user.id).maybeSingle().then(({ data }) => {
      if (data) setFirstName((data as any).first_name ?? null);
    });
  }, [user?.id]);

  useEffect(() => {
    listSchedules().then(setSchedules).catch(() => {}).finally(() => setSchedulesLoading(false));
    const ch = (supabase as any)
      .channel("dash-schedules")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "scheduled_calls" },
        () => listSchedules().then(setSchedules).catch(() => {}),
      )
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  useEffect(() => {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    async function fetchCalls() {
      const [{ data: recent }, { count }] = await Promise.all([
        supabase.from("call_logs").select("id,direction,outcome,status,duration,created_at,company_id,to_number,note").order("created_at", { ascending: false }).limit(10),
        supabase.from("call_logs").select("*", { count: "exact", head: true }).gte("created_at", todayStart.toISOString()),
      ]);
      setCalls((recent ?? []) as CallLog[]);
      setCallsTodayCount(count ?? 0);
    }
    fetchCalls().finally(() => setCallsLoading(false));

    const channel = supabase
      .channel("dash-calls")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "call_logs" }, (p) => {
        setCalls((prev) => [p.new as CallLog, ...prev].slice(0, 10));
        if (new Date(p.new.created_at).toDateString() === new Date().toDateString()) {
          setCallsTodayCount((n) => n + 1);
        }
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, []);

  const companyById = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of companies) m.set(c.id, c.name);
    return m;
  }, [companies]);

  const kpiItems = useMemo(() => {
    let researched = 0, inProgress = 0, closed = 0;
    for (const c of companies) {
      if (c.researched_at) researched++;
      if (c.status === "deal_made") closed++;
      else if (["follow_up", "sending_pictures", "in_negotiation", "price_disagreement"].includes(c.status)) inProgress++;
    }
    return [
      { label: "Companies", value: companies.length, icon: Building2 },
      { label: "Researched", value: researched, icon: Search },
      { label: "Calls today", value: callsTodayCount, icon: PhoneCall },
      { label: "In progress", value: inProgress, icon: TrendingUp },
      { label: "Deals closed", value: closed, icon: CheckCircle2 },
    ];
  }, [companies, callsTodayCount]);

  if (loading || callsLoading || schedulesLoading) return <DashboardSkeleton />;


  return (
    <div className="p-8 space-y-6 w-full">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl tracking-wide uppercase">
            {getGreeting()}{firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">Pipeline & call activity at a glance.</p>
        </div>
      </header>

      {/* KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {kpiItems.map((it) => {
          const Icon = it.icon;
          return (
            <div key={it.label} className="bg-card border rounded-xl p-5">
              <div className="flex items-start justify-between">
                <div className="text-[11px] font-medium tracking-[0.18em] uppercase text-muted-foreground">
                  {it.label}
                </div>
                <Icon className="size-4 text-muted-foreground" />
              </div>
              <div className="mt-3 font-display text-4xl leading-none">{it.value}</div>
            </div>
          );
        })}
      </div>

      {/* This week's calendar preview */}
      <WeekPreview schedules={schedules} companyById={companyById} />


      {/* Recent calls */}
      <section className="bg-card border rounded-xl p-6">
        <header className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-display text-xl tracking-wide uppercase">Recent calls</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              The latest activity from your softphone.
            </p>
          </div>
          <Link
            to="/calls"
            className="text-xs text-primary inline-flex items-center gap-1 hover:underline"
          >
            View all <ArrowRight className="size-3" />
          </Link>
        </header>
        <ul className="divide-y">
          {calls.length === 0 && (
            <li className="py-8 text-center text-sm text-muted-foreground">No calls yet.</li>
          )}
          {calls.map((c) => {
            const isOutbound = c.direction !== "inbound";
            const answered = c.outcome === "answered" || (!c.outcome && (["answered", "success", "completed"].includes(c.status ?? "") || (c.duration ?? 0) > 0));
            const notAnswered = c.outcome === "no-answer" || (!c.outcome && ["no-answer", "noanswer", "missed", "failed", "busy"].includes(c.status ?? ""));
            const Icon = notAnswered ? PhoneMissed : isOutbound ? PhoneOutgoing : PhoneIncoming;
            const tone = notAnswered
              ? "bg-destructive/10 text-destructive"
              : answered
                ? "bg-success/15 text-success"
                : "bg-muted text-muted-foreground";
            const label = notAnswered ? "not answered" : answered ? "answered" : (c.status ?? "—");
            const name = (c.company_id && companyById.get(c.company_id)) || "Unknown";
            return (
              <li key={c.id} className="py-3 flex items-center gap-3">
                <span className={`inline-flex items-center justify-center size-9 rounded-full ${tone}`}>
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-sm truncate">{name}</div>
                  <div className="text-[11px] font-mono text-muted-foreground">{c.to_number ?? "—"}</div>
                </div>
                <div className="text-xs text-muted-foreground hidden sm:block capitalize">
                  {label}
                </div>
                <div className="text-xs text-muted-foreground tabular-nums">
                  {new Date(c.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function WeekPreview({
  schedules,
  companyById,
}: {
  schedules: ScheduledCall[];
  companyById: Map<string, string>;
}) {
  // Group schedules by date string once instead of filtering 7× per render.
  const byDay = useMemo(() => {
    const m = new Map<string, ScheduledCall[]>();
    for (const s of schedules) {
      const d = new Date(s.scheduled_at);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (!m.has(key)) m.set(key, []);
      m.get(key)!.push(s);
    }
    for (const list of m.values()) list.sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
    return m;
  }, [schedules]);

  return (
    <section className="bg-card border rounded-xl p-6">
      <header className="flex items-center justify-between mb-5">
        <div>
          <h2 className="font-display text-xl tracking-wide uppercase">This week</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Your scheduled calls for the next 7 days.
          </p>
        </div>
        <Link
          to="/calendar"
          search={{}}
          className="text-xs text-primary inline-flex items-center gap-1 hover:underline"
        >
          Open calendar <ArrowRight className="size-3" />
        </Link>
      </header>
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {THIS_WEEK.map((day, idx) => {
          const key = `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`;
          const dayItems = byDay.get(key) ?? [];
          const isToday = idx === 0;
          const dateStr = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
          return (
            <Link
              key={day.toISOString()}
              to="/calendar"
              search={{ date: dateStr }}
              className={`rounded-lg border bg-background/50 p-3 flex flex-col gap-2 min-h-[120px] hover:border-primary/40 transition-colors ${isToday ? "border-primary/50" : ""}`}
            >
              <div className="flex items-baseline justify-between">
                <div className="text-[10px] font-semibold tracking-[0.18em] uppercase text-muted-foreground">
                  {day.toLocaleDateString(undefined, { weekday: "short" })}
                </div>
                <div className={`text-lg font-display ${isToday ? "text-primary" : ""}`}>
                  {day.getDate()}
                </div>
              </div>
              <div className="space-y-1.5">
                {dayItems.length === 0 && (
                  <div className="text-[11px] text-muted-foreground italic">—</div>
                )}
                {dayItems.slice(0, 3).map((s) => (
                  <div
                    key={s.id}
                    className="block bg-card border rounded-md px-2 py-1.5"
                  >
                    <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground tabular-nums">
                      <CalendarIcon className="size-2.5" />
                      {new Date(s.scheduled_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </div>
                    <div className="text-xs font-medium truncate">
                      {companyById.get(s.company_id) ?? s.title}
                    </div>
                  </div>
                ))}
                {dayItems.length > 3 && (
                  <div className="text-[10px] text-muted-foreground">+{dayItems.length - 3} more</div>
                )}
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
