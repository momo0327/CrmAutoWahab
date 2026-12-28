import { useEffect, useState, useContext } from "react";
import { X, Loader2, RefreshCw, ExternalLink, Trash2, Calendar as CalendarIcon, Plus, PhoneCall, Check, ChevronDown, Mail, Send } from "lucide-react";
import { EmailComposer } from "./EmailComposer";
import { getCompanyEmailLogsFn } from "@/lib/email.functions";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { researchCompanyFn } from "@/lib/research.functions";
import { STATUS_META, STATUS_ORDER, updateCustomStatus, updateStatus, type Company, type CallLog, type Status } from "@/lib/companies";
import { isAnswered, isNotAnswered } from "@/lib/call-status";
import { CopyButton } from "@/components/CopyButton";
import { NotesField } from "@/components/NotesField";
import { useCompanyNotes } from "@/lib/useCompanyNotes";
import { useCustomStatuses, STATUS_COLORS, type CustomStatus } from "@/lib/custom-statuses";
import { Skeleton } from "@/components/ui/skeleton";
import { PhoneButtons } from "./PhoneButtons";
import { TitlePicker } from "./TitlePicker";
import { VehiclesTable, type Vehicle } from "./VehiclesTable";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  listSchedulesForCompany,
  createSchedule,
  deleteSchedule,
  toggleScheduleDone,
  type ScheduledCall,
} from "@/lib/schedule";
import { toast } from "sonner";
import { SoftphoneContext } from "@/components/softphone/SoftphoneProvider";

type Props = {
  company: Company;
  onClose: () => void;
  onCompanyChange?: (company: Company) => void;
  onCompanyDeleted?: (id: string) => void;
  readOnly?: boolean;
};

const message = (e: unknown) => (e as { message?: string }).message ?? "Something went wrong";

/** Keyed by company, so nothing typed for one company can end up on another. */
export function CompanyDrawer(props: Props) {
  return <CompanyDrawerContent key={props.company.id} {...props} />;
}

function CompanyDrawerContent({ company: initial, onClose, onCompanyChange, onCompanyDeleted, readOnly = false }: Props) {
  const [company, setCompany] = useState<Company>(initial);
  const [calls, setCalls] = useState<CallLog[]>([]);
  const [detailsLoading, setDetailsLoading] = useState(true);
  const [callsLoading, setCallsLoading] = useState(true);
  const [emailsLoading, setEmailsLoading] = useState(true);
  const [schedulesLoading, setSchedulesLoading] = useState(true);
  const [note, setNote] = useState("");
  const { notes, setNotes, save: storeNotes } = useCompanyNotes(company, applyRow);
  const [researching, setResearching] = useState(false);
  const [schedules, setSchedules] = useState<ScheduledCall[]>([]);
  const [schedDate, setSchedDate] = useState<Date | undefined>(new Date());
  const [schedTime, setSchedTime] = useState("09:00");
  const [schedTitle, setSchedTitle] = useState("Call");
  const [dialNumber, setDialNumber] = useState("");
  const [addingPhone, setAddingPhone] = useState(false);
  const [newPhone, setNewPhone] = useState("");
  const [savingPhone, setSavingPhone] = useState(false);
  const [email, setEmail] = useState(initial.email ?? "");
  const [savingEmail, setSavingEmail] = useState(false);
  const [emailFocused, setEmailFocused] = useState(false);
  const [contactPerson, setContactPerson] = useState(initial.contact_person ?? "");
  const [contactFocused, setContactFocused] = useState(false);
  const [savingContact, setSavingContact] = useState(false);
  const [showEmailComposer, setShowEmailComposer] = useState(false);
  const [emailLogs, setEmailLogs] = useState<any[]>([]);
  const [expandedEmailLog, setExpandedEmailLog] = useState<string | null>(null);
  const getEmailLogs = useServerFn(getCompanyEmailLogsFn);
  const softphone = useContext(SoftphoneContext);
  const research = useServerFn(researchCompanyFn);
  const { customStatuses, createCustomStatus, deleteCustomStatus } = useCustomStatuses();
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [creatingStatus, setCreatingStatus] = useState(false);
  const [newStatusLabel, setNewStatusLabel] = useState("");
  const [newStatusColor, setNewStatusColor] = useState(STATUS_COLORS[0].value);

  function applyRow(row: Company) {
    setCompany(row);
    onCompanyChange?.(row);
  }

  // Fetch the full row (including research_raw), since the list query omits it.
  useEffect(() => {
    let cancelled = false;
    supabase.from("companies").select("*").eq("id", initial.id).single().then(({ data }) => {
      if (cancelled) return;
      setDetailsLoading(false);
      if (!data) return;
      setCompany(data);
      setContactPerson(data.contact_person ?? "");
      setEmail(data.email ?? "");
    });
    return () => { cancelled = true; };
  }, [initial.id]);

  // Notes written in the call window arrive through the company list.
  useEffect(() => {
    setCompany((c) => ({ ...c, notes: initial.notes }));
  }, [initial.notes]);

  useEffect(() => {
    setCallsLoading(true);
    supabase
      .from("call_logs")
      .select("*")
      .eq("company_id", company.id)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (error) toast.error(`Could not load the call log: ${error.message}`);
        setCalls(data ?? []);
        setCallsLoading(false);
      });
  }, [company.id]);

  function refreshEmailLogs() {
    getEmailLogs({ data: { companyId: company.id } })
      .then((r) => setEmailLogs(r.logs))
      .catch(() => {})
      .finally(() => setEmailsLoading(false));
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { refreshEmailLogs(); }, [company.id]);

  async function refreshSchedules() {
    try {
      const list = await listSchedulesForCompany(company.id);
      setSchedules(list);
    } catch {
      // Schedules are supplementary; the drawer stays usable without them.
    } finally {
      setSchedulesLoading(false);
    }
  }
  useEffect(() => {
    setSchedulesLoading(true);
    refreshSchedules();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company.id]);

  async function changeSchedule(action: () => Promise<void>) {
    try {
      await action();
    } catch (e) {
      toast.error(message(e));
    }
    await refreshSchedules();
  }

  async function addSchedule() {
    if (!schedDate || !schedTime) return toast.error("Pick a date and time");
    const [hh, mm] = schedTime.split(":").map(Number);
    const dt = new Date(schedDate);
    dt.setHours(hh ?? 9, mm ?? 0, 0, 0);
    try {
      await createSchedule({
        company_id: company.id,
        scheduled_at: dt.toISOString(),
        title: schedTitle.trim() || "Call",
      });
      toast.success("Scheduled");
      setSchedDate(undefined);
      setSchedTitle("Call");
      refreshSchedules();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to schedule");
    }
  }

  async function refetchCompany() {
    const { data, error } = await supabase.from("companies").select("*").eq("id", company.id).single();
    if (error) return toast.error(error.message);
    applyRow(data);
    setContactPerson(data.contact_person ?? "");
  }

  async function doResearch() {
    setResearching(true);
    try {
      const res = await research({ data: { companyId: company.id } });
      if (res.ok) {
        toast.success("Research complete");
        await refetchCompany();
      } else toast.error(res.error ?? "Research failed");
    } catch (e: any) {
      toast.error(e.message ?? "Research failed");
    } finally {
      setResearching(false);
    }
  }

  async function changeStatus(status: Status) {
    const { data, error } = await updateStatus(company.id, status);
    if (error) return toast.error(error.message);
    applyRow(data);
  }

  async function changeCustomStatus(cs: CustomStatus) {
    const { data, error } = await updateCustomStatus(company.id, cs);
    if (error) return toast.error(error.message);
    applyRow(data);
  }

  async function addPhone(number: string) {
    const phone = number.trim();
    if (!phone || savingPhone) return false;
    if (company.phones.includes(phone)) {
      toast.info("That number is already saved");
      return false;
    }
    setSavingPhone(true);
    const { data, error } = await supabase
      .from("companies")
      .update({ phones: [...company.phones, phone] })
      .eq("id", company.id)
      .select()
      .single();
    setSavingPhone(false);
    if (error) {
      toast.error(error.message);
      return false;
    }
    applyRow(data);
    toast.success("Number saved");
    return true;
  }

  async function saveNewPhone() {
    if (await addPhone(newPhone)) {
      setNewPhone("");
      setAddingPhone(false);
    }
  }

  async function saveEmail() {
    setEmailFocused(false);
    const next = email.trim() || null;
    if (next === (company.email ?? null)) return;
    setSavingEmail(true);
    const { error } = await supabase.from("companies").update({ email: next }).eq("id", company.id);
    setSavingEmail(false);
    if (error) return toast.error(error.message);
    applyRow({ ...company, email: next });
    toast.success("Email saved");
  }

  function dial() {
    const number = dialNumber.trim();
    if (!number) return;
    softphone?.startCall({ number, contactName: company.name, companyId: company.id });
    setDialNumber("");
  }

  async function saveContactPerson() {
    setContactFocused(false);
    const trimmed = contactPerson.trim();
    if (trimmed === (company.contact_person ?? "")) return;
    setSavingContact(true);
    const { data, error } = await supabase.from("companies").update({ contact_person: trimmed || null }).eq("id", company.id).select().single();
    setSavingContact(false);
    if (error) return toast.error(error.message);
    applyRow(data);
    toast.success("Kontaktperson sparad");
  }

  async function saveNotes() {
    try {
      if (await storeNotes()) toast.success("Notes saved");
    } catch (e) {
      toast.error(message(e));
    }
  }

  async function addCall() {
    if (!note.trim()) return;
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return;
    const { data, error } = await supabase
      .from("call_logs")
      .insert({ company_id: company.id, user_id: u.user.id, note })
      .select()
      .single();
    if (error) return toast.error(error.message);
    setCalls((c) => [data, ...c]);
    setNote("");
    const { data: updated } = await supabase
      .from("companies")
      .update({ last_contact: new Date().toISOString() })
      .eq("id", company.id)
      .select()
      .single();
    if (updated) applyRow(updated);
  }

  async function deleteCompany() {
    if (!confirm("Delete this company?")) return;
    const { error } = await supabase.from("companies").delete().eq("id", company.id);
    if (error) return toast.error(error.message);
    onCompanyDeleted?.(company.id);
    onClose();
  }

  const sources = (company.research_raw as any)?.sources as string[] | undefined;

  return (
    <div className="fixed inset-0 z-40 bg-black/40 flex justify-end" onClick={onClose}>
      <div
        className="bg-card w-full max-w-xl h-full overflow-y-auto shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-card border-b px-6 py-4 flex items-center justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="font-display text-xl truncate">{company.name}</h3>
              <CopyButton size="sm" text={company.name} />
            </div>
            <div className="flex items-center gap-1.5">
              <p className="text-xs text-muted-foreground">Org: {company.org_number ?? "—"}</p>
              {company.org_number && <CopyButton size="sm" text={company.org_number} />}
            </div>
          </div>
          <div className="flex items-center gap-1">
            {!readOnly && (
              <button onClick={deleteCompany} className="p-2 rounded-md hover:bg-destructive/10 text-destructive">
                <Trash2 className="size-4" />
              </button>
            )}
            <button onClick={onClose} className="p-2 rounded-md hover:bg-muted">
              <X className="size-5" />
            </button>
          </div>

        </div>

        <div className="p-6 space-y-6">
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Phone numbers</h4>
              {!readOnly && (
                <button
                  onClick={doResearch}
                  disabled={researching}
                  className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50"
                >
                  {researching ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" />}
                  {company.researched_at ? "Re-research" : "Research with AI"}
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <PhoneButtons
                phones={company.phones ?? []}
                researchPhones={(company.research_raw as any)?.phones ?? undefined}
                companyId={company.id}
                contactName={company.name}
              />
              {!readOnly && (
                addingPhone ? (
                  <div className="flex gap-1.5">
                    <input
                      autoFocus
                      value={newPhone}
                      onChange={(e) => setNewPhone(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") { setAddingPhone(false); setNewPhone(""); }
                        if (e.key === "Enter") void saveNewPhone();
                      }}
                      placeholder="+46 70 000 00 00"
                      className="flex-1 px-2.5 py-1.5 text-xs border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <button
                      disabled={!newPhone.trim() || savingPhone}
                      onClick={saveNewPhone}
                      className="px-2.5 py-1.5 rounded-md border bg-background text-xs font-medium hover:bg-muted disabled:opacity-40 transition-colors"
                    >
                      {savingPhone ? <Loader2 className="size-3.5 animate-spin" /> : "Save"}
                    </button>
                    <button onClick={() => { setAddingPhone(false); setNewPhone(""); }} className="px-2.5 py-1.5 rounded-md text-xs text-muted-foreground hover:bg-muted">
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button onClick={() => setAddingPhone(true)} className="text-xs text-muted-foreground hover:text-foreground">
                    + Add number
                  </button>
                )
              )}
            </div>

            {softphone && (
              <div className="flex gap-1.5 mt-1 items-center">
                <input
                  value={dialNumber}
                  onChange={(e) => setDialNumber(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") dial(); }}
                  placeholder="+46 70 000 00 00"
                  className="w-56 px-2.5 py-1.5 text-xs border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <button
                  disabled={!dialNumber.trim()}
                  onClick={dial}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border bg-background text-xs font-medium hover:bg-muted disabled:opacity-40 transition-colors"
                >
                  <PhoneCall className="size-3.5" /> Call
                </button>
                {!readOnly && (
                  <button
                    disabled={!dialNumber.trim() || savingPhone}
                    onClick={() => addPhone(dialNumber)}
                    className="px-2.5 py-1.5 rounded-md border bg-background text-xs font-medium hover:bg-muted disabled:opacity-40 transition-colors"
                  >
                    {savingPhone ? <Loader2 className="size-3.5 animate-spin" /> : "Save"}
                  </button>
                )}
              </div>
            )}

            {/* Email */}
            <div className="space-y-1.5">
              <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Mail</h4>
              {email.trim() && !emailFocused ? (
                <div className="flex items-center gap-1.5">
                  <Mail className="size-3.5 text-muted-foreground shrink-0" />
                  <span
                    className="text-sm cursor-text"
                    onClick={() => !readOnly && setEmailFocused(true)}
                  >
                    {email}
                  </span>
                  <CopyButton size="sm" text={email.trim()} />
                  <button
                    onClick={() => setShowEmailComposer(true)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-primary text-primary-foreground text-xs hover:opacity-90 ml-1"
                  >
                    <Send className="size-3" /> Skicka mejl
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Mail className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
                    <input
                      autoFocus={emailFocused}
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onFocus={() => setEmailFocused(true)}
                      onBlur={saveEmail}
                      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                      readOnly={readOnly}
                      placeholder="Email address"
                      className="w-full pl-8 pr-2.5 py-1.5 text-xs border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                  {savingEmail && <Loader2 className="size-3.5 animate-spin text-muted-foreground shrink-0" />}
                </div>
              )}
            </div>

            {company.website && (
              <a href={company.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-info hover:underline">
                <ExternalLink className="size-3" /> {company.website}
              </a>
            )}
            {company.address && <p className="text-sm text-muted-foreground">{company.address}</p>}
            {!readOnly && (
              <div className="flex items-center gap-1.5">
                {contactFocused ? (
                  <div className="flex items-center gap-1.5 flex-1">
                    <input
                      autoFocus
                      value={contactPerson}
                      onChange={(e) => setContactPerson(e.target.value)}
                      onBlur={saveContactPerson}
                      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { setContactPerson(company.contact_person ?? ""); setContactFocused(false); } }}
                      placeholder="Kontaktperson…"
                      className="flex-1 px-2 py-1 rounded-md border bg-background text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                    {savingContact && <Loader2 className="size-3.5 animate-spin text-muted-foreground shrink-0" />}
                  </div>
                ) : (
                  <button
                    onClick={() => setContactFocused(true)}
                    className="text-sm text-left hover:text-foreground transition-colors group flex items-center gap-1.5"
                  >
                    {contactPerson ? (
                      <>
                        <span className="text-muted-foreground">Kontakt:</span>
                        <span>{contactPerson}</span>
                      </>
                    ) : (
                      <span className="text-muted-foreground italic">+ Lägg till kontaktperson</span>
                    )}
                  </button>
                )}
              </div>
            )}
            {readOnly && company.contact_person && (
              <p className="text-sm"><span className="text-muted-foreground">Kontakt:</span> {company.contact_person}</p>
            )}
          </section>

          <section className="space-y-2">
            <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Fleet</h4>
            {detailsLoading && !company.vehicles
              ? <Skeleton className="h-24 w-full" />
              : <VehiclesTable vehicles={((company.vehicles as unknown) as Vehicle[]) ?? []} />}
          </section>

          {sources && sources.length > 0 && (
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">Sources ({sources.length})</summary>
              <ul className="mt-1 space-y-0.5">
                {sources.map((s) => (
                  <li key={s}><a href={s} target="_blank" rel="noreferrer" className="hover:underline">{s}</a></li>
                ))}
              </ul>
            </details>
          )}

          <section className="space-y-2">
            <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Status</h4>
            {readOnly ? (
              <div className="px-3 py-2 rounded-md border bg-background text-sm opacity-70">
                {company.custom_status_id
                  ? (customStatuses.find((cs) => cs.id === company.custom_status_id)?.label ?? "Custom")
                  : STATUS_META[company.status].label}
              </div>
            ) : (
              <div className="relative">
                <button
                  onClick={() => setStatusMenuOpen((o) => !o)}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md border bg-background text-sm hover:bg-muted/50 transition-colors"
                >
                  <div className="flex items-center gap-2">
                    {company.custom_status_id ? (
                      <>
                        <span
                          className="size-2 rounded-full shrink-0"
                          style={{ backgroundColor: customStatuses.find((cs) => cs.id === company.custom_status_id)?.color ?? "#6366f1" }}
                        />
                        {customStatuses.find((cs) => cs.id === company.custom_status_id)?.label ?? "Custom"}
                      </>
                    ) : (
                      <>
                        <span className={`size-2 rounded-full shrink-0 ${STATUS_META[company.status].dot}`} />
                        {STATUS_META[company.status].label}
                      </>
                    )}
                  </div>
                  <ChevronDown className="size-3.5 text-muted-foreground shrink-0" />
                </button>

                {statusMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => { setStatusMenuOpen(false); setCreatingStatus(false); }} />
                    <div className="absolute left-0 right-0 top-full mt-1 z-50 bg-card border rounded-lg shadow-lg py-1 max-h-80 overflow-y-auto">
                      {/* Built-in statuses */}
                      <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground px-3 py-1.5">Default</p>
                      {STATUS_ORDER.map((s) => {
                        const m = STATUS_META[s];
                        const active = !company.custom_status_id && company.status === s;
                        return (
                          <button
                            key={s}
                            onClick={() => { changeStatus(s); setStatusMenuOpen(false); }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted transition-colors text-left"
                          >
                            <span className={`size-2 rounded-full shrink-0 ${m.dot}`} />
                            <span className="flex-1">{m.label}</span>
                            {active && <Check className="size-3.5 text-primary shrink-0" />}
                          </button>
                        );
                      })}

                      {/* Custom statuses */}
                      {customStatuses.length > 0 && (
                        <>
                          <div className="border-t my-1" />
                          <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground px-3 py-1.5">Custom</p>
                          {customStatuses.map((cs) => {
                            const active = company.custom_status_id === cs.id;
                            return (
                              <div key={cs.id} className="group flex items-center gap-2 px-3 py-2 hover:bg-muted transition-colors">
                                <button
                                  onClick={() => { changeCustomStatus(cs); setStatusMenuOpen(false); }}
                                  className="flex items-center gap-2 flex-1 text-sm text-left"
                                >
                                  <span className="size-2 rounded-full shrink-0" style={{ backgroundColor: cs.color }} />
                                  <span className="flex-1">{cs.label}</span>
                                  {active && <Check className="size-3.5 text-primary shrink-0" />}
                                </button>
                                <button
                                  onClick={() => {
                                    if (!confirm(`Delete the status "${cs.label}"? Companies using it go back to their default status.`)) return;
                                    deleteCustomStatus(cs.id).catch((e) => toast.error(message(e)));
                                  }}
                                  className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-opacity"
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              </div>
                            );
                          })}
                        </>
                      )}

                      {/* Create new */}
                      <div className="border-t my-1" />
                      {!creatingStatus ? (
                        <button
                          onClick={() => setCreatingStatus(true)}
                          className="w-full flex items-center gap-2 px-3 py-2 text-sm text-primary hover:bg-muted transition-colors text-left"
                        >
                          <Plus className="size-3.5" /> Create new status
                        </button>
                      ) : (
                        <div className="px-3 py-2 space-y-2">
                          <input
                            autoFocus
                            value={newStatusLabel}
                            onChange={(e) => setNewStatusLabel(e.target.value)}
                            placeholder="Status name…"
                            className="w-full px-2 py-1.5 rounded-md border bg-background text-sm"
                            onKeyDown={(e) => { if (e.key === "Escape") setCreatingStatus(false); }}
                          />
                          <div className="flex flex-wrap gap-1.5">
                            {STATUS_COLORS.map((c) => (
                              <button
                                key={c.value}
                                onClick={() => setNewStatusColor(c.value)}
                                className="size-5 rounded-full border-2 transition-all"
                                style={{
                                  backgroundColor: c.value,
                                  borderColor: newStatusColor === c.value ? "white" : "transparent",
                                  boxShadow: newStatusColor === c.value ? `0 0 0 2px ${c.value}` : "none",
                                }}
                                title={c.label}
                              />
                            ))}
                          </div>
                          <div className="flex gap-2">
                            <button
                              onClick={async () => {
                                if (!newStatusLabel.trim()) return;
                                try {
                                  const cs = await createCustomStatus(newStatusLabel.trim(), newStatusColor);
                                  await changeCustomStatus(cs);
                                  setNewStatusLabel("");
                                  setCreatingStatus(false);
                                  setStatusMenuOpen(false);
                                } catch (e: any) { toast.error(e.message); }
                              }}
                              disabled={!newStatusLabel.trim()}
                              className="flex-1 px-2 py-1.5 rounded-md bg-primary text-primary-foreground text-xs hover:opacity-90 disabled:opacity-40"
                            >
                              Save
                            </button>
                            <button
                              onClick={() => setCreatingStatus(false)}
                              className="px-2 py-1.5 rounded-md border text-xs hover:bg-muted"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Notes</h4>
            <NotesField
              value={notes}
              onChange={setNotes}
              onBlur={readOnly ? undefined : saveNotes}
              readOnly={readOnly}
              placeholder={readOnly ? "No notes" : "Internal notes…"}
              className="min-h-[80px]"
              rows={5}
              stampClassName="text-muted-foreground/50"
            />
          </section>

          <section className="space-y-3">
            <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Schedule a call
            </h4>
            {!readOnly && (
              <div className="space-y-2">
                <div className="flex gap-2 items-center">
                  <input
                    value={schedTitle}
                    onChange={(e) => setSchedTitle(e.target.value)}
                    placeholder="Title (e.g. Follow-up call)"
                    className="flex-1 px-3 py-2 rounded-md border bg-background text-sm"
                  />
                  <TitlePicker onSelect={setSchedTitle} icon={Plus} className="size-8" />
                </div>
                <div className="flex gap-2">
                  <Popover>
                    <PopoverTrigger asChild>
                      <button className="flex-1 inline-flex items-center justify-between gap-2 px-3 py-2 rounded-md border bg-background text-sm">
                        <span className="inline-flex items-center gap-2">
                          <CalendarIcon className="size-4" />
                          {schedDate
                            ? schedDate.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })
                            : "Pick a date"}
                        </span>
                      </button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={schedDate}
                        onSelect={setSchedDate}
                        defaultMonth={schedDate ?? new Date()}
                        className="p-3 pointer-events-auto"
                      />
                    </PopoverContent>
                  </Popover>
                  <input
                    type="time"
                    value={schedTime}
                    onChange={(e) => setSchedTime(e.target.value)}
                    className="px-3 py-2 rounded-md border bg-background text-sm w-32"
                  />
                  <button
                    onClick={addSchedule}
                    className="inline-flex items-center gap-1 px-3 py-2 text-sm rounded-md bg-primary text-primary-foreground hover:opacity-90"
                  >
                    <Plus className="size-4" /> Add
                  </button>
                </div>
              </div>
            )}
            <ul className="space-y-1.5">
              {schedulesLoading && <li><Skeleton className="h-10 w-full" /></li>}
              {!schedulesLoading && schedules.length === 0 && (
                <li className="text-sm text-muted-foreground italic">No calls scheduled.</li>
              )}
              {!schedulesLoading && schedules.map((s) => {
                const dt = new Date(s.scheduled_at);
                return (
                  <li key={s.id} className="flex items-center gap-2 text-sm border rounded-md px-3 py-2">
                    <CalendarIcon className="size-3.5 text-muted-foreground shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className={`font-medium truncate ${s.done ? "line-through text-muted-foreground" : ""}`}>
                        {s.title}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {dt.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}
                        {" · "}
                        {dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </div>
                    </div>
                    {!readOnly && (
                      <>
                        <button
                          onClick={() => changeSchedule(() => toggleScheduleDone(s.id, !s.done))}
                          className="text-xs px-2 py-1 rounded border hover:bg-muted"
                        >
                          {s.done ? "Undo" : "Done"}
                        </button>
                        <button
                          onClick={() => {
                            if (confirm("Delete this scheduled call?")) void changeSchedule(() => deleteSchedule(s.id));
                          }}
                          className="size-7 inline-flex items-center justify-center rounded border hover:bg-destructive/10 text-destructive"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {emailsLoading && <Skeleton className="h-10 w-full" />}
          {emailLogs.length > 0 && (
            <section className="space-y-2">
              <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Mejlhistorik</h4>
              <ul className="space-y-1.5">
                {emailLogs.map((log: any) => {
                  const expanded = expandedEmailLog === log.id;
                  return (
                    <li key={log.id} className="rounded-md border overflow-hidden">
                      <button
                        className="w-full text-left px-3 py-2.5 hover:bg-muted/40 transition-colors"
                        onClick={() => setExpandedEmailLog(expanded ? null : log.id)}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-sm font-medium truncate">{log.subject}</span>
                          <span className="text-[10px] text-muted-foreground shrink-0 mt-0.5">{expanded ? "▲" : "▼"}</span>
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5">
                          {new Date(log.sent_at).toLocaleString()} · {log.from_email}
                        </div>
                      </button>
                      {expanded && (
                        <div className="px-3 py-3 border-t bg-muted/20">
                          <pre className="text-sm whitespace-pre-wrap font-sans leading-relaxed">{log.body}</pre>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className="space-y-2">
            <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Call log</h4>
            {!readOnly && (
              <div className="flex gap-2">
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && addCall()}
                  placeholder="Log a call note…"
                  className="flex-1 px-3 py-2 rounded-md border bg-background text-sm"
                />
                <button onClick={addCall} className="px-3 py-2 text-sm rounded-md bg-primary text-primary-foreground">
                  Add
                </button>
              </div>
            )}
            <ul className="space-y-2">
              {callsLoading && [0, 1, 2].map((i) => <li key={i}><Skeleton className="h-14 w-full" /></li>)}
              {!callsLoading && calls.map((c) => {
                const isStatusChange = c.outcome === "status_change";
                const answered = isAnswered(c);
                const notAnswered = isNotAnswered(c);
                async function setOutcome(next: "answered" | "no-answer") {
                  const { data, error } = await supabase
                    .from("call_logs")
                    .update({ status: next, outcome: next })
                    .eq("id", c.id)
                    .select()
                    .single();
                  if (error) return toast.error(error.message);
                  setCalls((prev) => prev.map((x) => (x.id === c.id ? (data as CallLog) : x)));
                }
                return (
                  <li key={c.id} className="text-sm border-l-2 border-primary/30 pl-3">
                    <div>{c.note || (c.to_number ? `Call to ${c.to_number}` : "Call")}</div>
                    <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-2 mt-0.5">
                      <span>{new Date(c.created_at).toLocaleString()}</span>
                      <span className={`uppercase tracking-wide ${notAnswered ? "text-destructive" : answered ? "text-success" : ""}`}>
                        · {answered ? "answered" : notAnswered ? "not answered" : isStatusChange ? "status change" : (c.status ?? "pending")}
                      </span>
                      {typeof c.duration === "number" && c.duration > 0 && <span>· {c.duration}s</span>}
                    </div>
                    {!readOnly && !isStatusChange && (
                      <div className="flex gap-1.5 mt-1.5">
                        <button
                          onClick={() => setOutcome("answered")}
                          className={`inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded border ${answered ? "bg-success text-success-foreground border-success" : "bg-success/10 text-success border-success/30 hover:bg-success/20"}`}
                        >
                          ✓ Answered
                        </button>
                        <button
                          onClick={() => setOutcome("no-answer")}
                          className={`inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded border ${notAnswered ? "bg-destructive text-destructive-foreground border-destructive" : "bg-destructive/10 text-destructive border-destructive/30 hover:bg-destructive/20"}`}
                        >
                          ✕ Not answered
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
              {!callsLoading && calls.length === 0 && <li className="text-sm text-muted-foreground italic">No calls logged.</li>}
            </ul>
          </section>

        </div>
      </div>

      {showEmailComposer && (
        <EmailComposer
          companyId={company.id}
          companyName={company.name}
          contactName={contactPerson || company.contact_person}
          toEmail={email.trim()}
          onClose={() => setShowEmailComposer(false)}
          onSent={refreshEmailLogs}
        />
      )}
    </div>
  );
}
