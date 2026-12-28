import { useEffect, useState } from "react";
import { CalendarIcon, Check, ChevronDown, Plus, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import {
  createSchedule, deleteSchedule, listSchedulesForCompany, toggleScheduleDone, type ScheduledCall,
} from "@/lib/schedule";
import { field, primaryButton } from "./styles";


export function NextCall({ companyId }: { companyId: string }) {
  const [schedules, setSchedules] = useState<ScheduledCall[]>([]);
  const [loading, setLoading] = useState(true);
  const [schedTitle, setSchedTitle] = useState("Call");
  const [schedDate, setSchedDate] = useState<Date | undefined>(new Date());
  const [schedTime, setSchedTime] = useState("09:00");

  useEffect(() => {
    let cancelled = false;
    listSchedulesForCompany(companyId)
      .then((list) => { if (!cancelled) setSchedules(list); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [companyId]);

  const reload = () => listSchedulesForCompany(companyId).then(setSchedules).catch(() => {});

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      await reload();
    } catch (e) {
      toast.error((e as { message?: string }).message ?? "Something went wrong", { position: "bottom-right" });
    }
  }

  async function addSchedule() {
    if (!schedDate) return toast.error("Pick a date", { position: "bottom-right" });
    const [hh, mm] = schedTime.split(":").map(Number);
    const dt = new Date(schedDate);
    dt.setHours(hh || 9, mm || 0, 0, 0);
    try {
      await createSchedule({ company_id: companyId, scheduled_at: dt.toISOString(), title: schedTitle.trim() || "Call" });
      toast.success("Scheduled", { position: "bottom-right" });
      setSchedDate(new Date());
      setSchedTitle("Call");
      void reload();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to schedule", { position: "bottom-right" });
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <div className="col-span-2 flex gap-2">
          <input aria-label="Title" value={schedTitle} onChange={(e) => setSchedTitle(e.target.value)} placeholder="Title" className={`${field} flex-1 min-w-0`} />
          <TitlePicker onSelect={setSchedTitle} />
        </div>
        <Popover>
          <PopoverTrigger asChild>
            <button className={`${field} inline-flex items-center gap-2`}>
              <CalendarIcon className="size-4 text-muted-foreground" />
              {schedDate ? schedDate.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : "Pick a date"}
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar mode="single" selected={schedDate} onSelect={setSchedDate} defaultMonth={schedDate ?? new Date()} className="p-3 pointer-events-auto" />
          </PopoverContent>
        </Popover>
        <input aria-label="Time" type="time" value={schedTime} onChange={(e) => setSchedTime(e.target.value)} className={field} />
        <button onClick={addSchedule} className={`${primaryButton} col-span-2`}><Plus className="size-4" /> Add</button>
      </div>

      {loading && <Skeleton className="h-10 w-full" />}
      {schedules.length > 0 && (
        <ul className="divide-y border-t">
          {schedules.map((s) => {
            const dt = new Date(s.scheduled_at);
            return (
              <li key={s.id} className="flex items-center gap-1 py-2">
                <div className="flex-1 min-w-0">
                  <div className={`text-sm font-medium truncate ${s.done ? "line-through text-muted-foreground" : ""}`}>{s.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {dt.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}, {dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </div>
                </div>
                <button className="size-7 inline-flex items-center justify-center rounded border hover:bg-muted" title={s.done ? "Mark as not done" : "Mark as done"} aria-label={s.done ? "Mark as not done" : "Mark as done"} onClick={() => run(() => toggleScheduleDone(s.id, !s.done))}>
                  {s.done ? <Undo2 className="size-3.5" /> : <Check className="size-3.5" />}
                </button>
                <button className="size-7 inline-flex items-center justify-center rounded border hover:bg-destructive/10 text-destructive" title="Delete" aria-label={`Delete ${s.title}`} onClick={() => { if (confirm("Delete this scheduled call?")) void run(() => deleteSchedule(s.id)); }}>
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// Saved titles are shared with CompanyDrawer through localStorage.
const AUTO_ANSWERS_KEY = "schedule_auto_answers";
const DEFAULT_ANSWERS = ["Follow-up call", "Återkoppla", "Prisförfrågan", "Boka möte"];
function loadAutoAnswers(): string[] {
  try {
    const raw = localStorage.getItem(AUTO_ANSWERS_KEY);
    if (raw) return JSON.parse(raw) as string[];
  } catch {
    // Fall back to the defaults below.
  }
  return DEFAULT_ANSWERS;
}
function saveAutoAnswers(list: string[]) {
  localStorage.setItem(AUTO_ANSWERS_KEY, JSON.stringify(list));
}

function TitlePicker({ onSelect }: { onSelect: (v: string) => void }) {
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
        <button type="button" title="Saved titles" aria-label="Saved titles" className="shrink-0 w-10 inline-flex items-center justify-center rounded-md border bg-background hover:bg-muted transition-colors">
          <ChevronDown className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2 space-y-2">
        <p className="text-sm font-medium px-2 pt-1">Saved titles</p>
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
