import type { LucideIcon } from "lucide-react";

export function formatSize(bytes: number | null) {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

export const errorMessage = (e: unknown) =>
  (e as { message?: string } | null)?.message ?? "Something went wrong";

export function DocumentsHeader({ description, children }: { description: string; children?: React.ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-4 flex-wrap">
      <div>
        <h1 className="font-display text-3xl tracking-wide uppercase">Documents</h1>
        <p className="text-sm text-muted-foreground mt-1">{description}</p>
      </div>
      {children}
    </header>
  );
}

export function EmptyState({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-card px-6 py-14 text-center">
      <Icon className="size-9 mx-auto text-muted-foreground/50 mb-3" />
      <p className="text-sm font-medium">{title}</p>
      {children && <p className="text-sm text-muted-foreground mt-1">{children}</p>}
    </div>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
      Could not load documents: {message}{" "}
      <button onClick={onRetry} className="underline">Try again</button>
    </div>
  );
}
