import { SidebarLogo } from "@/components/SidebarLogo";
import { useLocation } from "@tanstack/react-router";
import { Skeleton } from "@/components/ui/skeleton";

export function DashboardSkeleton() {
  return (
    <div className="p-8 space-y-8 max-w-7xl">
      <div className="space-y-2">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72" />
      </div>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="rounded-lg border bg-card p-4 space-y-3">
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="h-7 w-12" />
            <Skeleton className="h-3 w-20" />
          </div>
        ))}
      </div>
      <div className="space-y-3">
        <Skeleton className="h-6 w-40" />
        <div className="rounded-lg border bg-card divide-y">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="px-4 py-3 flex items-center gap-3">
              <Skeleton className="h-5 w-20 rounded-full" />
              <Skeleton className="h-4 flex-1 max-w-xs" />
              <Skeleton className="h-3 w-16" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CompaniesSkeleton() {
  return (
    <div className="p-8 space-y-6 max-w-7xl">
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-44" />
          <Skeleton className="h-4 w-28" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-9 w-24" />
        </div>
      </div>
      <Skeleton className="h-9 w-full max-w-md" />
      <div className="rounded-lg border bg-card overflow-hidden">
        <div className="bg-muted/50 px-4 py-3">
          <Skeleton className="h-3 w-full max-w-2xl" />
        </div>
        <div className="divide-y">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="px-4 py-3 flex items-center gap-4">
              <Skeleton className="size-4" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-3 w-24" />
              </div>
              <Skeleton className="h-7 w-24" />
              <Skeleton className="h-5 w-20 rounded-full" />
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-7 w-20" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function KanbanSkeleton() {
  return (
    <div className="p-8 space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-64" />
      </div>
      <div className="flex gap-4 overflow-x-auto pb-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="w-72 shrink-0 rounded-lg border bg-card flex flex-col">
            <div className="px-3 py-2.5 border-b flex items-center justify-between">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-6" />
            </div>
            <div className="p-2 space-y-2">
              {Array.from({ length: 3 }).map((_, j) => (
                <div key={j} className="bg-background rounded-md border p-3 space-y-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="h-3 w-full" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="p-8 w-full space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-64" />
      </div>
      <div className="rounded-xl border bg-card divide-y">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="grid gap-x-10 gap-y-4 p-6 lg:grid-cols-3">
            <div className="space-y-2">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-4 w-56 max-w-full" />
            </div>
            <div className="lg:col-span-2 max-w-xl w-full space-y-4">
              <Skeleton className="h-9 w-full" />
              {i === 0 && <Skeleton className="h-9 w-full" />}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CallHistorySkeleton() {
  return (
    <div className="p-8 space-y-6 w-full">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div className="space-y-2">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-4 w-28" />
        </div>
        <div className="flex gap-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-24 rounded-full" />
          ))}
        </div>
      </div>
      <Skeleton className="h-9 w-full max-w-sm" />
      <div className="rounded-lg border bg-card overflow-hidden">
        <div className="bg-muted/50 px-4 py-3">
          <Skeleton className="h-3 w-full max-w-xl" />
        </div>
        <div className="divide-y">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="px-4 py-3 flex items-center gap-4">
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-24" />
              </div>
              <Skeleton className="h-5 w-20 rounded-full" />
              <Skeleton className="h-3 w-14" />
              <Skeleton className="h-3 w-16" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CalendarSkeleton() {
  return (
    <div className="flex flex-col h-full p-6 gap-4">
      {/* Toolbar */}
      <div className="flex items-center gap-3 flex-wrap">
        <Skeleton className="h-8 w-16 rounded-md" />
        <div className="flex gap-1">
          <Skeleton className="size-8 rounded-md" />
          <Skeleton className="size-8 rounded-md" />
        </div>
        <Skeleton className="h-6 w-48 flex-1 max-w-xs" />
        <Skeleton className="h-8 w-36 rounded-md" />
      </div>
      {/* Month grid */}
      <div className="flex-1 min-h-0 rounded-lg border bg-card overflow-hidden">
        {/* Day headers */}
        <div className="grid grid-cols-7 border-b">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="px-2 py-2 border-r last:border-r-0">
              <Skeleton className="h-3 w-8 mx-auto" />
            </div>
          ))}
        </div>
        {/* Weeks */}
        {Array.from({ length: 5 }).map((_, week) => (
          <div key={week} className="grid grid-cols-7 border-b last:border-b-0" style={{ height: "calc((100% - 36px) / 5)" }}>
            {Array.from({ length: 7 }).map((_, day) => (
              <div key={day} className="p-2 border-r last:border-r-0 space-y-1.5">
                <Skeleton className="h-5 w-5 rounded-full" />
                {(week + day) % 3 === 0 && <Skeleton className="h-5 w-full rounded" />}
                {(week + day) % 5 === 0 && <Skeleton className="h-5 w-3/4 rounded" />}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function ValuationsSkeleton() {
  return (
    <div className="p-8 space-y-6 w-full">
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-52" />
          <Skeleton className="h-4 w-36" />
        </div>
        <Skeleton className="h-9 w-36" />
      </div>
      {/* Filters */}
      <div className="flex gap-2 flex-wrap">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-9 w-28 rounded-md" />
        ))}
      </div>
      {/* Grid */}
      <div className="grid grid-cols-2 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="rounded-xl border bg-card overflow-hidden">
            <Skeleton className="w-full aspect-[4/3]" />
            <div className="p-4 space-y-2">
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-4 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CallModeSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col h-full overflow-hidden">
      <div className="shrink-0 px-6 pt-5 pb-4 flex items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <Skeleton className="h-9 w-36" />
          <Skeleton className="h-9 w-28" />
          <Skeleton className="h-9 w-40" />
        </div>
        <div className="flex items-center gap-3">
          <Skeleton className="h-9 w-28" />
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-9 w-28" />
        </div>
      </div>
      <div className="flex-1 min-h-0 px-6 pb-6">
        <div className="h-full flex flex-col rounded-xl border bg-card overflow-hidden">
          <div className="px-6 py-5 space-y-4 border-b">
            <Skeleton className="h-9 w-72" />
            <Skeleton className="h-4 w-96 max-w-full" />
            <div className="flex flex-wrap gap-1.5">
              {Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-6 w-24 rounded-full" />)}
            </div>
          </div>
          <div className="flex-1 min-h-0 grid lg:grid-cols-2 lg:grid-rows-2">
            {["lg:border-r", "", "lg:border-r lg:border-t", "lg:border-t"].map((c, i) => (
              <div key={i} className={`px-6 py-5 space-y-3 ${c}`}>
                <Skeleton className="h-5 w-24" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function EmailsSkeleton() {
  return (
    <div className="p-8 space-y-6 w-full">
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-4 w-52" />
        </div>
      </div>
      {/* Tab bar */}
      <div className="flex gap-1 border-b pb-0">
        <Skeleton className="h-10 w-24 rounded-none rounded-t-sm" />
        <Skeleton className="h-10 w-28 rounded-none rounded-t-sm" />
      </div>
      {/* Filter pills */}
      <div className="flex gap-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-20 rounded-full" />
        ))}
      </div>
      {/* Search */}
      <Skeleton className="h-9 w-full max-w-sm" />
      {/* Table */}
      <div className="rounded-lg border bg-card overflow-hidden">
        <div className="bg-muted/50 px-4 py-3">
          <Skeleton className="h-3 w-full max-w-lg" />
        </div>
        <div className="divide-y">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="px-4 py-4 flex items-center gap-4">
              <Skeleton className="size-4" />
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-4 flex-1 max-w-xs" />
              <Skeleton className="h-5 w-20 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Rows inside an existing page, e.g. a list whose heading is already visible. */
export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="rounded-lg border bg-card divide-y overflow-hidden">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="px-4 py-3.5 flex items-center gap-4">
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/2 max-w-xs" />
            <Skeleton className="h-3 w-1/3 max-w-40" />
          </div>
          <Skeleton className="h-5 w-20 rounded-full" />
          <Skeleton className="h-3 w-16" />
        </div>
      ))}
    </div>
  );
}

export function TableRowsSkeleton({ columns, rows = 6 }: { columns: number; rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, row) => (
        <tr key={row}>
          {Array.from({ length: columns }).map((_, col) => (
            <td key={col} className="px-4 py-4">
              <Skeleton className={col === 0 ? "h-4 w-40 max-w-full" : "h-4 w-24 max-w-full"} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function CardGridSkeleton({ cards = 6 }: { cards?: number }) {
  return (
    <div role="status" aria-label="Loading" className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {Array.from({ length: cards }).map((_, i) => (
        <div key={i} className="bg-card border rounded-xl p-5 space-y-3">
          <Skeleton className="size-6" />
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      ))}
    </div>
  );
}

export function ValuationCardsSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="rounded-xl border bg-card overflow-hidden">
          <Skeleton className="w-full aspect-[4/3] rounded-none" />
          <div className="p-3 space-y-2">
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

function HeaderSkeleton() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-4 w-72 max-w-full" />
    </div>
  );
}

function ListPageSkeleton() {
  return (
    <div className="p-8 w-full space-y-6">
      <HeaderSkeleton />
      <Skeleton className="h-9 w-full max-w-md" />
      <ListSkeleton rows={8} />
    </div>
  );
}

function ArchivesSkeleton() {
  return (
    <div className="p-8 w-full space-y-6">
      <HeaderSkeleton />
      <CardGridSkeleton />
    </div>
  );
}

export function AdminDashboardSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="p-8 w-full space-y-8">
      <HeaderSkeleton />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="rounded-lg border bg-card p-5 space-y-3">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-9 w-20" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-lg border bg-card p-5 lg:col-span-2 space-y-4">
          <Skeleton className="h-5 w-40" />
          <div className="h-72 flex items-end gap-4">
            {["h-1/3", "h-2/3", "h-1/2", "h-5/6", "h-2/5", "h-3/4", "h-1/2"].map((h, i) => (
              <Skeleton key={i} className={`flex-1 ${h}`} />
            ))}
          </div>
        </div>
        <div className="rounded-lg border bg-card p-5 space-y-6">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="size-40 rounded-full mx-auto" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
        </div>
      </div>
      <ListSkeleton rows={6} />
    </div>
  );
}

export function EmployeeDetailSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="p-8 w-full space-y-6">
      <Skeleton className="h-4 w-36" />
      <HeaderSkeleton />
      <div className="flex gap-2 flex-wrap">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-7 w-24 rounded-full" />
        ))}
      </div>
      <ListSkeleton rows={8} />
    </div>
  );
}

/** Shown while the session and role are being checked, before the real menu can be decided. */
export function ShellSkeleton() {
  const { pathname } = useLocation();
  return (
    <div role="status" aria-label="Loading" className="flex h-screen bg-[#080E1E] overflow-hidden">
      <aside className="w-56 shrink-0 flex flex-col">
        <div className="px-4 pt-5 pb-4"><SidebarLogo /></div>
        <div className="flex-1 space-y-5 px-5 pt-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="size-4 rounded bg-white/10 animate-pulse" />
              <div className="h-3 w-28 rounded bg-white/10 animate-pulse" />
            </div>
          ))}
        </div>
        <div className="mx-2 px-2 py-4 flex items-center gap-3 border-t border-white/10">
          <div className="size-8 rounded-full bg-white/10 animate-pulse" />
          <div className="h-3 w-24 rounded bg-white/10 animate-pulse" />
        </div>
      </aside>
      <main className="flex-1 min-w-0 py-2 pr-2">
        <div className="h-full rounded-2xl bg-background overflow-hidden">
          <RouteSkeleton pathname={pathname} />
        </div>
      </main>
    </div>
  );
}

export function RouteSkeleton({ pathname = "/" }: { pathname?: string }) {
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  const page = isAdmin ? pathname.slice("/admin".length) : pathname;
  if (page.startsWith("/companies")) return <CompaniesSkeleton />;
  if (page.startsWith("/kanban")) return <KanbanSkeleton />;
  if (page.startsWith("/settings")) return <SettingsSkeleton />;
  if (page.startsWith("/emails")) return isAdmin ? <ListPageSkeleton /> : <EmailsSkeleton />;
  if (page.startsWith("/call-mode")) return <CallModeSkeleton />;
  if (page.startsWith("/calendar")) return <CalendarSkeleton />;
  if (page.startsWith("/valuations")) return <ValuationsSkeleton />;
  if (page.startsWith("/calls")) return <CallHistorySkeleton />;
  if (page.startsWith("/archives")) return <ArchivesSkeleton />;
  if (/^\/(documents|employees)/.test(page)) return <ListPageSkeleton />;
  if (page.startsWith("/invite")) return <SettingsSkeleton />;
  if (!isAdmin) return <DashboardSkeleton />;
  return page.length > 1 ? <EmployeeDetailSkeleton /> : <AdminDashboardSkeleton />;
}
