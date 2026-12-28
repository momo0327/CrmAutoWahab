import { useState } from "react";

const STAMP_RE = /^(\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}\])$/m;

/** Shows notes with quiet timestamps, and turns into a text box when clicked. */
export function NotesField({
  value,
  onChange,
  onBlur,
  placeholder,
  className,
  rows,
  stampClassName = "text-muted-foreground",
  readOnly = false,
}: {
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  placeholder: string;
  /** Sizing of the box. */
  className: string;
  rows?: number;
  stampClassName?: string;
  readOnly?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const box = `w-full px-3 py-2 rounded-md border bg-background text-sm ${className}`;

  if (editing || readOnly) {
    return (
      <textarea
        autoFocus={editing}
        readOnly={readOnly}
        rows={rows}
        onFocus={(e) => { if (!readOnly) e.target.setSelectionRange(value.length, value.length); }}
        aria-label="Notes"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => { setEditing(false); onBlur?.(); }}
        className={`${box} resize-none focus:outline-none focus:ring-1 focus:ring-ring`}
        placeholder={placeholder}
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
        className={`${box} text-muted-foreground cursor-text`}
      >
        {placeholder}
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
      className={`${box} cursor-text whitespace-pre-wrap overflow-y-auto leading-relaxed`}
    >
      {lines.map((line, i) =>
        STAMP_RE.test(line)
          ? <span key={i} className={`${stampClassName} text-xs`}>{line}{"\n"}</span>
          : <span key={i}>{line}{i < lines.length - 1 ? "\n" : ""}</span>
      )}
    </div>
  );
}
