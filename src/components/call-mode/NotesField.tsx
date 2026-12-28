import { useState } from "react";

const STAMP_RE = /^(\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}\])$/m;

/** Shows notes with quiet timestamps, and turns into a text box when clicked. */
export function NotesField({
  value,
  onChange,
  onBlur,
}: {
  value: string;
  onChange: (v: string) => void;
  onBlur: () => void;
}) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <textarea
        autoFocus
        onFocus={(e) => e.target.setSelectionRange(value.length, value.length)}
        aria-label="Notes"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => { setEditing(false); onBlur(); }}
        className="w-full h-full min-h-32 px-3 py-2 rounded-md border bg-background text-sm resize-none focus:outline-none focus:ring-1 focus:ring-ring"
        placeholder="Write what was said on the call"
      />
    );
  }

  if (!value) {
    return (
      <div
        role="textbox"
        tabIndex={0}
        aria-label="Notes"
        onFocus={() => setEditing(true)}
        onClick={() => setEditing(true)}
        className="w-full h-full min-h-32 px-3 py-2 rounded-md border bg-background text-sm text-muted-foreground cursor-text"
      >
        Write what was said on the call
      </div>
    );
  }

  const lines = value.split("\n");
  return (
    <div
      role="textbox"
      tabIndex={0}
      aria-label="Notes"
      onFocus={() => setEditing(true)}
      onClick={() => setEditing(true)}
      className="w-full h-full min-h-32 px-3 py-2 rounded-md border bg-background text-sm cursor-text whitespace-pre-wrap overflow-y-auto leading-relaxed"
    >
      {lines.map((line, i) =>
        STAMP_RE.test(line)
          ? <span key={i} className="text-muted-foreground text-xs">{line}{"\n"}</span>
          : <span key={i}>{line}{i < lines.length - 1 ? "\n" : ""}</span>
      )}
    </div>
  );
}
