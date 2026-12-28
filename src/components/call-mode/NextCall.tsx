import { useEffect, useState } from "react";
import { CalendarIcon, Check, ChevronDown, Plus, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TitlePicker } from "@/components/TitlePicker";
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
    if (!schedDate || !schedTime) return toast.error("Pick a date and time", { position: "bottom-right" });
    const [hh, mm] = schedTime.split(":").map(Number);
    const dt = new Date(schedDate);
    dt.setHours(hh ?? 9, mm ?? 0, 0, 0);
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
          <TitlePicker onSelect={setSchedTitle} icon={ChevronDown} className="w-10" />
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
