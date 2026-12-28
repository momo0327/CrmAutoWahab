import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy, ExternalLink, Loader2, Mail, Plus, Send } from "lucide-react";
import { toast } from "sonner";
import { CompanyStatusBadge } from "@/components/CompanyStatusBadge";
import { EmailComposer } from "@/components/EmailComposer";
import { PhoneButtons } from "@/components/PhoneButtons";
import { Skeleton } from "@/components/ui/skeleton";
import { VehiclesTable, type Vehicle } from "@/components/VehiclesTable";
import { supabase } from "@/integrations/supabase/client";
import { STATUS_META, STATUS_ORDER, type Company, type Status } from "@/lib/companies";
import { button, field, primaryButton } from "./styles";
import { NextCall } from "./NextCall";
import { NotesField } from "./NotesField";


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
  const [notes, setNotes] = useState(initial.notes ?? "");
  const [detailsLoading, setDetailsLoading] = useState(true);
  const [savingNotes, setSavingNotes] = useState(false);

  // Email state
  const [email, setEmail] = useState((initial as any).email ?? "");
  const [emailFocused, setEmailFocused] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const [showEmailComposer, setShowEmailComposer] = useState(false);

  // Custom phone state
  const [newPhone, setNewPhone] = useState("");
  const [addingPhone, setAddingPhone] = useState(false);
  const [savingPhone, setSavingPhone] = useState(false);

  // Reset when company changes
  useEffect(() => {
    setCompany(initial);
    setNotes(initial.notes ?? "");
    setEmail((initial as any).email ?? "");
    setEmailFocused(false);
    setShowEmailComposer(false);
    setNewPhone("");
    let cancelled = false;
    setDetailsLoading(true);
    // Fetch full row (including research_raw) since list query omits it.
    supabase.from("companies").select("*").eq("id", initial.id).single().then(({ data }) => {
      if (cancelled) return;
      setDetailsLoading(false);
      if (data) setCompany(data as Company);
    });
    return () => { cancelled = true; };
  }, [initial.id]);

  async function changeStatus(status: Status) {
    const { data, error } = await supabase
      .from("companies")
      .update({ status, custom_status_id: null, last_contact: new Date().toISOString() })
      .eq("id", company.id)
      .select()
      .single();
    if (error) return toast.error(error.message, { position: "bottom-right" });
    const row = data as Company;
    setCompany(row);
    onCompanyChange(row);
    toast.success(`Status: ${STATUS_META[status].label}`, { position: "bottom-right" });
    const { data: u } = await supabase.auth.getUser();
    if (u.user) {
      await supabase.from("call_logs").insert({
        company_id: company.id,
        user_id: u.user.id,
        outcome: "status_change",
        note: `Status changed to ${STATUS_META[status].label}`,
      });
    }
  }

  async function saveNotes() {
    const saved = company.notes ?? "";
    if (notes === saved) return;
    setSavingNotes(true);
    const stamp = new Date().toLocaleString("sv-SE", {
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit",
    }).replace("T", " ");
    // Text added at the end gets a timestamp. Edits to earlier notes are saved as written.
    const newContent = notes.startsWith(saved) ? notes.slice(saved.length).trim() : "";
    const stamped = newContent
      ? (saved ? `${saved}\n\n[${stamp}]\n${newContent}` : `[${stamp}]\n${newContent}`)
      : notes;
    const { data, error } = await supabase.from("companies").update({ notes: stamped }).eq("id", company.id).select().single();
    setSavingNotes(false);
    if (error) return toast.error(error.message, { position: "bottom-right" });
    const row = data as Company;
    setNotes(stamped);
    setCompany(row);
    onCompanyChange(row);
    toast.success("Notes saved", { position: "bottom-right" });
  }

  async function changeCustomStatus(customStatusId: string, label: string) {
    const { data, error } = await supabase
      .from("companies")
      .update({ custom_status_id: customStatusId, last_contact: new Date().toISOString() })
      .eq("id", company.id)
      .select()
      .single();
    if (error) return toast.error(error.message, { position: "bottom-right" });
    const row = data as Company;
    setCompany(row);
    onCompanyChange(row);
    toast.success(`Status: ${label}`, { position: "bottom-right" });
    const { data: u } = await supabase.auth.getUser();
    if (u.user) {
      await supabase.from("call_logs").insert({
        company_id: company.id,
        user_id: u.user.id,
        outcome: "status_change",
        note: `Status changed to ${label}`,
      });
    }
  }

  async function saveEmail() {
    setEmailFocused(false);
    if (email === ((company as any).email ?? "")) return;
    setSavingEmail(true);
    const { error } = await supabase.from("companies").update({ email: email.trim() || null }).eq("id", company.id);
    setSavingEmail(false);
    if (error) return toast.error(error.message, { position: "bottom-right" });
    const updated = { ...company, email: email.trim() || null } as any;
    setCompany(updated);
    onCompanyChange(updated);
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
    const row = data as Company;
    setCompany(row);
    onCompanyChange(row);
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
              <StatusButton key={cs.id} active={active} onClick={() => changeCustomStatus(cs.id, cs.label)} style={{ color: cs.color, backgroundColor: `${cs.color}22` }}>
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
                  <input
                    autoFocus={emailFocused}
                    type="email"
                    aria-label="Email address"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onFocus={() => setEmailFocused(true)}
                    onBlur={saveEmail}
                    onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    placeholder="Add an email address"
                    className={`${field} flex-1 min-w-0`}
                  />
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
          <NotesField value={notes} onChange={setNotes} onBlur={saveNotes} />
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

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  function copy(e: React.MouseEvent) {
    e.stopPropagation();
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }
  return (
    <button
      onClick={copy}
      title="Copy"
      aria-label={`Copy ${text}`}
      className="shrink-0 size-7 inline-flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
    >
      {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
    </button>
  );
}
