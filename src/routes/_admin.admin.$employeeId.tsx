import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Fragment, useState, useMemo, useEffect, useRef } from "react";
import { toast } from "sonner";
import { getEmployeeCompaniesFn, getEmployeeDetailFn, deleteEmployeeFn } from "@/lib/admin.functions";
import { addedPhones, STATUS_META, STATUS_ORDER, type Company, type Status } from "@/lib/companies";
import { EmployeeDetailSkeleton, TableRowsSkeleton } from "@/components/PageSkeletons";
import { useLoadMoreOnScroll } from "@/lib/useLoadMoreOnScroll";
import { PhoneButtons } from "@/components/PhoneButtons";
import { CompanyDrawer } from "@/components/CompanyDrawer";
import { ArrowLeft, Mail, Phone, Building2, PhoneCall, Trash2, RefreshCw, Search } from "lucide-react";

export const Route = createFileRoute("/_admin/admin/$employeeId")({
  component: EmployeeDetail,
});

type Tab = "companies" | "calls";

function EmployeeDetail() {
  const { employeeId } = Route.useParams();
  const navigate = useNavigate();
  const fetchDetail = useServerFn(getEmployeeDetailFn);
  const deleteEmployee = useServerFn(deleteEmployeeFn);
  const fetchCompanies = useServerFn(getEmployeeCompaniesFn);
  const { data, error, refetch } = useQuery({
    queryKey: ["admin-employee", employeeId],
    queryFn: () => fetchDetail({ data: { employeeId } }),
    staleTime: 0,
  });

  const [tab, setTab] = useState<Tab>("companies");
  const [statusFilter, setStatusFilter] = useState<Status | "all" | `custom:${string}`>("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const companiesQuery = useInfiniteQuery({
    queryKey: ["admin-employee-companies", employeeId, statusFilter, search],
    queryFn: ({ pageParam }) =>
      fetchCompanies({ data: { employeeId, offset: pageParam, filter: statusFilter, search } }),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextOffset,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
  const { fetchNextPage, hasNextPage, isFetching, isError: companiesFailed } = companiesQuery;
  // Offsets shift if the employee edits companies meanwhile, so a row can appear on two pages.
  const companies = useMemo(
    () => [
      ...new Map(
        (companiesQuery.data?.pages ?? []).flatMap((p) => p.companies as Company[]).map((c) => [c.id, c]),
      ).values(),
    ],
    [companiesQuery.data],
  );
  const firstArchived = companies.findIndex((c) => c.archived_folder_id);

  const loadMoreRef = useLoadMoreOnScroll(hasNextPage && !isFetching && !companiesFailed, companies.length, () => void fetchNextPage());

  const tableRef = useRef<HTMLDivElement>(null);
  useEffect(() => { tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [statusFilter]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [selected, setSelected] = useState<Company | null>(null);

  async function submitDelete(e: React.FormEvent) {
    e.preventDefault();
    setDeleting(true);
    try {
      const res = await deleteEmployee({ data: { employeeId, password } });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Employee account deleted");
      setConfirmOpen(false);
      setPassword("");
      navigate({ to: "/admin" });
    } catch (err: any) {
      toast.error(err.message ?? "Failed to delete employee");
    } finally {
      setDeleting(false);
    }
  }

  if (error && !data) {
    return (
      <div role="alert" className="p-8 text-sm text-destructive">
        Could not load this employee: {error.message}{" "}
        <button onClick={() => refetch()} className="underline">Try again</button>
      </div>
    );
  }
  if (!data) {
    return <EmployeeDetailSkeleton />;
  }

  const { employee, calls, customStatuses, activeCounts } = data;

  return (
    <div className="p-8 w-full space-y-6">
      <div>
        <Link
          to="/admin/employees"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Back to employees
        </Link>
      </div>

      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-3xl">
            {employee.displayName || employee.email || "—"}
          </h1>
          <div className="text-sm text-muted-foreground mt-1 flex items-center gap-4 flex-wrap">
            <span className="inline-flex items-center gap-1.5">
              <Mail className="size-3.5" /> {employee.email}
            </span>
            {employee.phoneNumber && (
              <span className="inline-flex items-center gap-1.5">
                <Phone className="size-3.5" /> {employee.phoneNumber}
              </span>
            )}
          </div>
        </div>
        <button
          onClick={() => setConfirmOpen(true)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-sm border border-destructive/30 text-destructive hover:bg-destructive/10"
        >
          <Trash2 className="size-4" /> Delete account
        </button>
      </header>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={submitDelete}
            className="w-full max-w-md bg-card rounded-lg border shadow-lg p-6 space-y-4"
          >
            <div>
              <h3 className="font-display text-lg">Delete employee account</h3>
              <p className="text-sm text-muted-foreground mt-1">
                This permanently removes <strong>{employee.email}</strong> and all of
                their companies and call logs. Enter your admin password to confirm.
              </p>
            </div>
            <input
              type="password"
              required
              autoFocus
              placeholder="Your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2.5 rounded-md border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmOpen(false);
                  setPassword("");
                }}
                className="px-3 py-2 rounded-md text-sm hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={deleting}
                className="px-3 py-2 rounded-md text-sm bg-destructive text-destructive-foreground hover:opacity-90 disabled:opacity-50"
              >
                {deleting ? "Deleting…" : "Delete account"}
              </button>
            </div>
          </form>
        </div>
      )}

      <div ref={tableRef} className="rounded-lg border bg-card overflow-hidden">
        <div className="flex items-center gap-1 border-b px-2 bg-muted/30">
          <TabButton active={tab === "companies"} onClick={() => setTab("companies")} icon={Building2}>
            Companies ({activeCounts.all})
          </TabButton>
          <TabButton active={tab === "calls"} onClick={() => setTab("calls")} icon={PhoneCall}>
            Call log ({calls.length})
          </TabButton>
        </div>

        {tab === "companies" && (
          <>
            <div className="relative px-4 pt-3 bg-muted/20">
              <Search className="absolute left-7 top-[1.4rem] size-4 text-muted-foreground" />
              <input
                aria-label="Search companies"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search name, org number or contact, including archived"
                className="w-full max-w-md pl-9 pr-3 py-2 rounded-md border bg-background text-sm"
              />
            </div>
            <div className="flex gap-2 flex-wrap px-4 py-3 border-b bg-muted/20 overflow-x-auto">
              <button
                onClick={() => setStatusFilter("all")}
                className={`inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors border ${
                  statusFilter === "all" ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"
                }`}
              >
                All <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${statusFilter === "all" ? "bg-primary-foreground/20" : "bg-muted text-muted-foreground"}`}>{activeCounts.all}</span>
              </button>
              {STATUS_ORDER.map((s) => {
                const meta = STATUS_META[s];
                const active = statusFilter === s;
                return (
                  <button
                    key={s}
                    onClick={() => setStatusFilter(s)}
                    className={`inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors border ${
                      active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"
                    }`}
                  >
                    <span className={`size-2 rounded-full shrink-0 ${meta.dot}`} />
                    {meta.label} <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${active ? "bg-primary-foreground/20" : "bg-muted text-muted-foreground"}`}>{activeCounts[s] ?? 0}</span>
                  </button>
                );
              })}
              {customStatuses.map((cs) => {
                const key = `custom:${cs.id}` as const;
                const active = statusFilter === key;
                const count = activeCounts[key] ?? 0;
                return (
                  <button
                    key={cs.id}
                    onClick={() => setStatusFilter(key)}
                    className={`inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors border ${
                      active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"
                    }`}
                  >
                    <span className="size-2 rounded-full shrink-0" style={{ backgroundColor: cs.color }} />
                    {cs.label} <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${active ? "bg-primary-foreground/20" : "bg-muted text-muted-foreground"}`}>{count}</span>
                  </button>
                );
              })}
            </div>
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="text-left px-4 py-3 text-[11px] font-medium tracking-[0.18em] uppercase">Company</th>
                  <th className="text-left px-4 py-3 text-[11px] font-medium tracking-[0.18em] uppercase">Primary Contact</th>
                  <th className="text-left px-4 py-3 text-[11px] font-medium tracking-[0.18em] uppercase">Phone</th>
                  <th className="text-left px-4 py-3 text-[11px] font-medium tracking-[0.18em] uppercase">Status</th>
                  <th className="text-left px-4 py-3 text-[11px] font-medium tracking-[0.18em] uppercase">Last contact</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${companiesQuery.isPlaceholderData ? "opacity-50" : ""}`}>
                {companies.map((c, index) => {
                  const customStatus = c.custom_status_id ? customStatuses.find((cs) => cs.id === c.custom_status_id) : null;
                  const meta = STATUS_META[c.status as keyof typeof STATUS_META] ?? { label: c.status ?? "—", tone: "bg-muted text-foreground", dot: "bg-muted-foreground" };
                  const city = c.address?.split(",")[0]?.trim() || "";
                  return (
                    <Fragment key={c.id}>
                    {index === firstArchived && (
                      <tr className="bg-muted/50">
                        <td colSpan={5} className="px-4 py-2 text-xs font-medium text-muted-foreground">Archived</td>
                      </tr>
                    )}
                    <tr className="hover:bg-muted/30 cursor-pointer" onClick={() => setSelected(c)}>
                      <td className="px-4 py-3">
                        <div className="font-medium truncate">{c.name}</div>
                        <div className="text-xs text-muted-foreground truncate">
                          {[city, c.org_number].filter(Boolean).join(" · ") || "—"}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-sm">{c.contact_person || "—"}</div>
                      </td>
                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <PhoneButtons phones={c.phones ?? []} added={addedPhones(c)} companyId={c.id} contactName={c.name} compact />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-1">
                          {customStatus ? (
                            <span
                              className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-[0.12em] uppercase px-2.5 py-1 rounded-full w-fit"
                              style={{ backgroundColor: `${customStatus.color}22`, color: customStatus.color }}
                            >
                              <span className="size-1.5 rounded-full shrink-0" style={{ backgroundColor: customStatus.color }} />
                              {customStatus.label}
                            </span>
                          ) : (
                            <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium tracking-[0.12em] uppercase px-2.5 py-1 rounded-full w-fit ${meta.tone}`}>
                              <span className={`size-1.5 rounded-full ${meta.dot}`} />
                              {meta.label}
                            </span>
                          )}
                          {c.status !== "new" && c.status_changed_at && (
                            <span className="text-[10px] text-muted-foreground/40 pl-1">
                              {new Date(c.status_changed_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                        {c.last_contact ? new Date(c.last_contact).toLocaleString() : "—"}
                      </td>
                    </tr>
                    </Fragment>
                  );
                })}
                {isFetching && !companiesFailed && (companies.length === 0 || companiesQuery.isFetchingNextPage) && <TableRowsSkeleton columns={5} />}
                {companies.length === 0 && !isFetching && !companiesFailed && (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-muted-foreground text-sm">
                      No companies found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {companiesFailed ? (
              <div role="alert" className="px-4 py-4 text-center text-sm text-destructive">
                Could not load companies.{" "}
                <button
                  onClick={() => (companiesQuery.isFetchNextPageError ? fetchNextPage() : companiesQuery.refetch())}
                  className="underline"
                >
                  Try again
                </button>
              </div>
            ) : null}
            <div ref={loadMoreRef} />
          </>
        )}

        {tab === "calls" && (
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="text-left px-4 py-3 text-[11px] font-medium tracking-[0.18em] uppercase">When</th>
                <th className="text-left px-4 py-3 text-[11px] font-medium tracking-[0.18em] uppercase">Company</th>
                <th className="text-left px-4 py-3 text-[11px] font-medium tracking-[0.18em] uppercase">Type</th>
                <th className="text-left px-4 py-3 text-[11px] font-medium tracking-[0.18em] uppercase">Duration</th>
                <th className="text-left px-4 py-3 text-[11px] font-medium tracking-[0.18em] uppercase">Status</th>
                <th className="text-left px-4 py-3 text-[11px] font-medium tracking-[0.18em] uppercase">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {(calls as any[]).map((c) => {
                const isStatusChange = c.outcome === "status_change";
                return (
                  <tr key={c.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                      {new Date(c.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-sm font-medium truncate max-w-[180px]">
                      {c.companyName ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      {isStatusChange ? (
                        <span className="inline-flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                          <RefreshCw className="size-3" /> Status change
                        </span>
                      ) : (
                        <span className="text-muted-foreground text-xs">
                          {c.direction === "inbound" ? "Inbound" : "Outbound"}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {isStatusChange ? "—" : c.duration ? `${c.duration}s` : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={c.status} outcome={c.outcome} />
                    </td>
                    <td className="px-4 py-3 text-muted-foreground text-xs max-w-md truncate">
                      {c.note || "—"}
                    </td>
                  </tr>
                );
              })}
              {calls.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-muted-foreground text-sm">
                    No calls logged.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {selected && (
        <CompanyDrawer
          company={selected}
          readOnly
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon: Icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-2 px-4 py-3 text-sm border-b-2 -mb-px transition-colors ${
        active
          ? "border-primary text-foreground font-medium"
          : "border-transparent text-muted-foreground hover:text-foreground"
      }`}
    >
      <Icon className="size-4" /> {children}
    </button>
  );
}

function StatusBadge({ status, outcome }: { status: string | null; outcome: string | null }) {
  if (outcome === "status_change") {
    return <span className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary">Status change</span>;
  }
  const resolved = outcome ?? status;
  const tone =
    resolved === "answered" || resolved === "success"
      ? "bg-success/15 text-success"
      : resolved === "no-answer" || resolved === "noanswer" || resolved === "failed" || resolved === "busy"
        ? "bg-destructive/10 text-destructive"
        : "bg-muted text-foreground";
  const label =
    resolved === "answered" ? "Answered"
    : resolved === "no-answer" || resolved === "noanswer" ? "No answer"
    : resolved === "success" ? "Answered"
    : resolved === "failed" ? "Failed"
    : resolved === "busy" ? "Busy"
    : resolved ?? "—";
  return (
    <span className={`text-xs px-2 py-0.5 rounded-full ${tone}`}>{label}</span>
  );
}
