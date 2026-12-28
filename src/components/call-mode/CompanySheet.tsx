import { useEffect, useState, type ReactNode } from "react";
import { ExternalLink, Loader2, Mail, Plus, Send } from "lucide-react";
import { toast } from "sonner";
import { CompanyStatusBadge } from "@/components/CompanyStatusBadge";
import { EmailComposer } from "@/components/EmailComposer";
import { PhoneButtons } from "@/components/PhoneButtons";
import { Skeleton } from "@/components/ui/skeleton";
import { VehiclesTable, type Vehicle } from "@/components/VehiclesTable";
import { supabase } from "@/integrations/supabase/client";
import { STATUS_META, STATUS_ORDER, updateCustomStatus, updateStatus, type Company, type Status } from "@/lib/companies";
import { useCompanyNotes } from "@/lib/useCompanyNotes";
import { button, field, primaryButton } from "./styles";
import { NextCall } from "./NextCall";
import { CopyButton } from "@/components/CopyButton";
import { NotesField } from "@/components/NotesField";

/** One company in call mode. Rendered with the company id as key, so its state starts fresh for each company. */
export function CompanySheet({
  company: initial,
  customStatuses,
  onCompanyChange,
}: {
  company: Company;
  customStatuses: { id: string; label: string; color: string }[];
  onCompanyChange: (c: Company) => void;
}) {
  const [company, setCompany] = useState(initial);
  const [detailsLoading, setDetailsLoading] = useState(true);
  const { notes, setNotes, save: storeNotes, saving: savingNotes } = useCompanyNotes(company, applyRow);

  // Email state
  const [email, setEmail] = useState(initial.email ?? "");
  const [emailFocused, setEmailFocused] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const [showEmailComposer, setShowEmailComposer] = useState(false);

  // Custom phone state
  const [newPhone, setNewPhone] = useState("");
  const [addingPhone, setAddingPhone] = useState(false);
  const [savingPhone, setSavingPhone] = useState(false);

  function applyRow(row: Company) {
    setCompany(row);
    onCompanyChange(row);
  }

  // Fetch the full row (including research_raw), since the list query omits it.
  useEffect(() => {
    let cancelled = false;
    supabase.from("companies").select("*").eq("id", initial.id).single().then(({ data }) => {
      if (cancelled) return;
      setDetailsLoading(false);
      if (data) setCompany(data);
    });
    return () => { cancelled = true; };
  }, [initial.id]);

  // Notes written in the call window arrive through the company list.
  useEffect(() => {
    setCompany((c) => ({ ...c, notes: initial.notes }));
  }, [initial.notes]);

  async function changeStatus(status: Status) {
    const { data, error } = await updateStatus(company.id, status);
    if (error) return toast.error(error.message, { position: "bottom-right" });
    applyRow(data);
    toast.success(`Status: ${STATUS_META[status].label}`, { position: "bottom-right" });
  }

  async function changeCustomStatus(custom: { id: string; label: string }) {
    const { data, error } = await updateCustomStatus(company.id, custom);
    if (error) return toast.error(error.message, { position: "bottom-right" });
    applyRow(data);
    toast.success(`Status: ${custom.label}`, { position: "bottom-right" });
  }

  async function saveNotes() {
    try {
      if (await storeNotes()) toast.success("Notes saved", { position: "bottom-right" });
    } catch (e) {
      toast.error((e as { message?: string }).message ?? "Could not save the notes", { position: "bottom-right" });
    }
  }

  async function saveEmail() {
    setEmailFocused(false);
    if (email === (company.email ?? "")) return;
    setSavingEmail(true);
    const { error } = await supabase.from("companies").update({ email: email.trim() || null }).eq("id", company.id);
    setSavingEmail(false);
    if (error) return toast.error(error.message, { position: "bottom-right" });
    applyRow({ ...company, email: email.trim() || null });
    toast.success("Email saved", { position: "bottom-right" });
  }

  async function addPhone() {
    const trimmed = newPhone.trim();
    if (!trimmed) return;
    setSavingPhone(true);
    const phones = [...(company.phones ?? []), trimmed];
    const { data, error } = await supabase.from("companies").update({ phones }).eq("id", company.id).select().single();
    setSavingPhone(false);
    if (error) return toast.error(error.message, { position: "bottom-right" });
    applyRow(data);
    setNewPhone("");
    setAddingPhone(false);
    toast.success("Phone number added", { position: "bottom-right" });
  }

  const researchPhones = (company.research_raw as any)?.phones as string[] | undefined;
  const vehicles = (company.vehicles as unknown) as Vehicle[] | undefined;

  return (
    <div className="flex flex-col rounded-xl border bg-card lg:h-full lg:min-h-[680px]">
      <div className="shrink-0 px-6 pt-5 pb-5 space-y-4 border-b">
        <div>
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="font-display text-3xl tracking-wide truncate" title={company.name}>{company.name}</h2>
              <CopyButton text={company.name} />
            </div>
            <div className="shrink-0"><CompanyStatusBadge company={company} /></div>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-muted-foreground">
            {company.org_number && (
              <span className="inline-flex items-center gap-1 tabular-nums">{company.org_number}<CopyButton text={company.org_number} /></span>
            )}
            {company.contact_person && <span>{company.contact_person}</span>}
            {company.address && <span>{company.address}</span>}
            {company.fleet_size && <span>{company.fleet_size} fordon</span>}
            {company.website && (
              <a href={company.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 hover:text-foreground">
                Website <ExternalLink className="size-3.5" />
              </a>
            )}
          </div>
        </div>

        <div role="group" aria-label="Change status" className="flex flex-wrap gap-1.5">
          {STATUS_ORDER.filter((s) => s !== "new").map((s) => {
            const active = company.status === s && !company.custom_status_id;
            return (
              <StatusButton key={s} active={active} onClick={() => changeStatus(s)} className={STATUS_META[s].tone}>
                <span className={`size-1.5 shrink-0 rounded-full ${STATUS_META[s].dot}`} />
                {STATUS_META[s].label}
              </StatusButton>
            );
          })}
          {customStatuses.map((cs) => {
            const active = company.custom_status_id === cs.id;
            return (
              <StatusButton key={cs.id} active={active} onClick={() => changeCustomStatus(cs)} style={{ color: cs.color, backgroundColor: `${cs.color}22` }}>
                <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: cs.color }} />
                {cs.label}
              </StatusButton>
            );
          })}
        </div>
      </div>

      <div className="flex-1 min-h-0 grid lg:grid-cols-2 lg:grid-rows-[repeat(2,minmax(0,1fr))]">
        <Section
          title="Contact"
          className="lg:border-r"
          action={
            <button className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground" onClick={() => setAddingPhone((v) => !v)}>
              <Plus className="size-4" /> Add number
            </button>
          }
        >
          <div className="space-y-3">
            <PhoneButtons phones={company.phones ?? []} researchPhones={researchPhones} companyId={company.id} contactName={company.name} />
            {addingPhone && (
                <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void addPhone(); }}>
                  <input autoFocus type="tel" aria-label="New phone number" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="+46701234567" className={`${field} flex-1 min-w-0`} />
                  <button type="submit" className={`${button} disabled:opacity-50`} disabled={!newPhone.trim() || savingPhone}>
                    {savingPhone ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Add
                  </button>
                </form>
            )}
            <div className="flex items-center gap-2">
              {email.trim() && !emailFocused ? (
                <>
                  <Mail className="size-4 shrink-0 text-muted-foreground" />
                  <button onClick={() => setEmailFocused(true)} title="Edit email address" className="flex-1 min-w-0 truncate text-left text-sm hover:underline">{email}</button>
                  <CopyButton text={email} />
                  <button className={primaryButton} onClick={() => setShowEmailComposer(true)}>
                    <Send className="size-4" /> Skicka mejl
                  </button>
                </>
              ) : (
                <>
                  <div className="relative flex-1 min-w-0">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
                    <input
                      autoFocus={emailFocused}
                      type="email"
                      aria-label="Email address"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onFocus={() => setEmailFocused(true)}
                      onBlur={saveEmail}
                      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                      placeholder="Add email address…"
                      className={`${field} w-full pl-9`}
                    />
                  </div>
                  {savingEmail && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
                </>
              )}
            </div>
          </div>
        </Section>

        <Section title="Vehicles">
          {detailsLoading && !vehicles ? (
            <Skeleton className="h-full min-h-32 w-full" />
          ) : vehicles?.length ? (
            <VehiclesTable vehicles={vehicles} fill />
          ) : (
            <p className="text-sm text-muted-foreground">No vehicles found for this company.</p>
          )}
        </Section>

        <Section
          title="Notes"
          className="lg:border-r lg:border-t"
          action={savingNotes && <span className="text-sm text-muted-foreground">Saving…</span>}
        >
          <NotesField
            value={notes}
            onChange={setNotes}
            onBlur={saveNotes}
            placeholder="Write what was said on the call"
            className="h-full min-h-32"
          />
        </Section>

        <Section title="Next call" className="lg:border-t">
          <NextCall companyId={company.id} />
        </Section>
      </div>

      {showEmailComposer && email.trim() && (
        <EmailComposer
          companyId={company.id}
          companyName={company.name}
          contactName={company.contact_person ?? undefined}
          toEmail={email.trim()}
          onClose={() => setShowEmailComposer(false)}
        />
      )}
    </div>
  );
}

function Section({ title, action, className = "", children }: { title: string; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`flex flex-col min-h-0 min-w-0 max-lg:border-b max-lg:last:border-b-0 ${className}`}>
      <div className="shrink-0 h-12 px-6 pt-2 flex items-center justify-between gap-3">
        <h3 className="text-lg">{title}</h3>
        {action}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-6 pt-1 pb-5">{children}</div>
    </section>
  );
}

function StatusButton({ active, className = "", ...props }: React.ComponentProps<"button"> & { active: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-medium tracking-[0.12em] uppercase whitespace-nowrap transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "border-current" : ""} ${className}`}
      {...props}
    />
  );
}
