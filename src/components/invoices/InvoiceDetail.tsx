import { useEffect, useState } from "react";
import { Download, Loader2, Pencil, Printer, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getInvoiceDocument, printBlob, saveBlob } from "@/lib/invoice-files";
import {
  CATEGORY_LABEL, formatMoney, invoiceStatus, itemTotal, paidAmount, parseNumber, remainingAmount,
  STATUS_LABEL, today, type Invoice, type InvoiceStatus,
} from "@/lib/invoices";

const db = supabase as any;

const STATUS_STYLE: Record<InvoiceStatus, string> = {
  paid: "bg-success/15 text-success",
  partial: "bg-warning/20 text-amber-700 dark:text-warning",
  unpaid: "bg-info/15 text-info",
  overdue: "bg-destructive/15 text-destructive",
};

export function StatusBadge({ status }: { status: InvoiceStatus }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${STATUS_STYLE[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

export function InvoiceDetail({ invoice: inv, onClose, onEdit, onChanged }: {
  invoice: Invoice;
  onClose: () => void;
  onEdit: () => void;
  onChanged: () => Promise<void>;
}) {
  const remaining = remainingAmount(inv);
  const [amount, setAmount] = useState(String(remaining).replace(".", ","));
  const [paidAt, setPaidAt] = useState(today());
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      toast.error((e as { message?: string })?.message ?? "Något gick fel");
    } finally {
      setBusy(false);
    }
  }

  const addPayment = (e: React.FormEvent) => {
    e.preventDefault();
    const value = parseNumber(amount);
    if (!Number.isFinite(value) || value === 0) return void toast.error("Ange ett giltigt belopp.");
    if (Math.abs(value) > Math.abs(remaining) || Math.sign(value) !== Math.sign(remaining))
      return void toast.error(`Det återstår ${formatMoney(remaining)} kr att betala.`);
    void run(async () => {
      const { error } = await db.from("invoice_payments").insert({ invoice_id: inv.id, amount: value, paid_at: paidAt });
      if (error) throw error;
      setAmount(String(Math.round((remaining - value) * 100) / 100).replace(".", ","));
      await onChanged();
    });
  };

  const removePayment = (id: string, value: number) => {
    if (!confirm(`Ta bort betalningen på ${formatMoney(value)} kr?`)) return;
    void run(async () => {
      const { error } = await db.from("invoice_payments").delete().eq("id", id);
      if (error) throw error;
      setAmount(String(Math.round((remaining + value) * 100) / 100).replace(".", ","));
      await onChanged();
    });
  };

  const remove = () => {
    if (!confirm(`Ta bort faktura ${inv.invoice_number} permanent, inklusive fil och betalningar?`)) return;
    void run(async () => {
      const { error } = await db.from("invoices").delete().eq("id", inv.id);
      if (error) throw error;
      if (inv.file_path) await supabase.storage.from("invoices").remove([inv.file_path]);
      toast.success("Fakturan är borttagen");
      onClose();
      await onChanged();
    });
  };

  const btn = "inline-flex items-center gap-1.5 px-3 py-2 rounded-md border text-sm hover:bg-muted disabled:opacity-40";

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl lg:max-w-6xl max-h-[92vh] overflow-y-auto lg:grid-cols-2 lg:gap-6">
        <div className="space-y-4 min-w-0">
          <DialogHeader>
            {/* The badge sits beside the title, not in it, so it keeps the normal text font. */}
            <div className="flex items-center gap-3">
              <DialogTitle>Faktura {inv.invoice_number}</DialogTitle>
              <StatusBadge status={invoiceStatus(inv)} />
            </div>
            <DialogDescription>
              {CATEGORY_LABEL[inv.category]} · {inv.counterparty} · {inv.invoice_date}, förfaller {inv.due_date}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap gap-2">
            <button className={btn} disabled={busy} onClick={() => run(async () => { const d = await getInvoiceDocument(inv); saveBlob(d.blob, d.name); })}><Download className="size-4" /> Ladda ner</button>
            <button className={btn} disabled={busy} onClick={() => run(async () => printBlob((await getInvoiceDocument(inv)).blob))}><Printer className="size-4" /> Skriv ut</button>
            <button className={btn} disabled={busy} onClick={onEdit}><Pencil className="size-4" /> Redigera</button>
            <button className={`${btn} text-destructive ml-auto`} disabled={busy} onClick={remove}><Trash2 className="size-4" /> Ta bort</button>
          </div>
          {!inv.file_path && inv.category !== "sale" && <p className="text-xs text-muted-foreground">Originalfakturan är inte uppladdad, så PDF:en skapas från uppgifterna du har fyllt i. Välj Redigera för att lägga till originalet.</p>}

          <ul className="divide-y rounded-lg border text-sm">
            {inv.items.map((i, n) => (
              <li key={n} className="flex justify-between gap-4 px-3 py-2">
                <span>{i.description}{i.reg_number && <span className="ml-2 font-mono text-xs text-muted-foreground">{i.reg_number}</span>}</span>
                <span className="tabular-nums whitespace-nowrap">{formatMoney(itemTotal(i))}</span>
              </li>
            ))}
            <li className="flex justify-between px-3 py-2 text-muted-foreground"><span>Moms</span><span className="tabular-nums">{formatMoney(inv.vat)}</span></li>
            <li className="flex justify-between px-3 py-2 font-semibold"><span>Totalt inkl. moms</span><span className="tabular-nums">{formatMoney(inv.total)} kr</span></li>
          </ul>
          {inv.notes && <p className="text-sm whitespace-pre-wrap text-muted-foreground">{inv.notes}</p>}

          <section className="space-y-3">
            <div className="flex justify-between text-sm">
              <h3 className="font-semibold">Betalningar</h3>
              <span className="text-muted-foreground tabular-nums">Betalt {formatMoney(paidAmount(inv))} kr · Kvar {formatMoney(remaining)} kr</span>
            </div>
            {inv.invoice_payments.map((p) => (
              <div key={p.id} className="flex items-center justify-between text-sm">
                <span>{p.paid_at}</span>
                <span className="flex items-center gap-2 tabular-nums">{formatMoney(p.amount)} kr
                  <button aria-label="Ta bort betalning" disabled={busy} onClick={() => removePayment(p.id, p.amount)} className="p-1 text-muted-foreground hover:text-destructive"><X className="size-4" /></button>
                </span>
              </div>
            ))}
            {remaining !== 0 && (
              <form onSubmit={addPayment} className="flex flex-wrap items-end gap-2">
                <label className="text-xs text-muted-foreground space-y-1"><span className="block">Belopp (kr)</span><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-36 px-3 py-2 rounded-md border bg-background text-sm text-foreground" /></label>
                <label className="text-xs text-muted-foreground space-y-1"><span className="block">Betalningsdatum</span><input required type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} className="px-3 py-2 rounded-md border bg-background text-sm text-foreground" /></label>
                <button type="submit" disabled={busy} className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm hover:opacity-90 disabled:opacity-50">
                  {busy && <Loader2 className="size-4 animate-spin" />} Registrera betalning
                </button>
              </form>
            )}
          </section>
        </div>

        <InvoicePreview invoice={inv} />
      </DialogContent>
    </Dialog>
  );
}

// An A4 page when stacked below, and as tall as the dialog when shown beside the details.
const PREVIEW_SIZE = "aspect-[210/297] lg:aspect-auto lg:h-[calc(92vh-7rem)]";

function InvoicePreview({ invoice }: { invoice: Invoice }) {
  const [preview, setPreview] = useState<{ url: string; isImage: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    setPreview(null);
    setError(null);
    getInvoiceDocument(invoice)
      .then(({ blob, name }) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setPreview({ url, isImage: !name.endsWith(".pdf") });
      })
      .catch((e) => {
        if (!cancelled) setError((e as { message?: string })?.message ?? "Okänt fel");
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
    // Registering a payment replaces the invoice object but not the document, so it must not reload the preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice.id, invoice.updated_at]);

  return (
    <section className="space-y-3 min-w-0 border-t pt-4 lg:border-t-0 lg:pt-0 lg:sticky lg:top-0 lg:self-start">
      <h3 className="text-sm font-semibold">Förhandsvisning</h3>
      {error ? (
        <p role="alert" className="text-sm text-destructive">Fakturan kunde inte visas: {error}</p>
      ) : !preview ? (
        <Skeleton className={`w-full ${PREVIEW_SIZE}`} />
      ) : preview.isImage ? (
        <img src={preview.url} alt={`Faktura ${invoice.invoice_number}`} className="w-full rounded-lg border lg:max-h-[calc(92vh-7rem)] lg:object-contain" />
      ) : (
        <iframe src={`${preview.url}#toolbar=0&navpanes=0&view=FitH`} title={`Faktura ${invoice.invoice_number}`} className={`w-full ${PREVIEW_SIZE} rounded-lg border bg-white`} />
      )}
    </section>
  );
}
