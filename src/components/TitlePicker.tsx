import { useState } from "react";
import { Trash2, type LucideIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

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

/** Saved titles for scheduled calls, remembered in this browser. */
export function TitlePicker({ onSelect, icon: Icon, className = "" }: {
  onSelect: (v: string) => void;
  icon: LucideIcon;
  className?: string;
}) {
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
        <button type="button" title="Saved titles" aria-label="Saved titles" className={`shrink-0 inline-flex items-center justify-center rounded-md border bg-background hover:bg-muted transition-colors ${className}`}>
          <Icon className="size-4" />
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
