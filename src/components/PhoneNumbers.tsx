import { useState } from "react";
import { Loader2, Phone, Plus } from "lucide-react";
import { toast } from "sonner";
import { PhoneButtons } from "@/components/PhoneButtons";
import { addedPhones, addPhone, deletePhone, type Company } from "@/lib/companies";

const TOAST = { position: "bottom-right" } as const;

/** A company's phone numbers, with adding and deleting. Used in both call mode and the company drawer. */
export function PhoneNumbers({ company, onChange, readOnly, size = "md" }: {
  company: Company;
  onChange: (row: Company) => void;
  readOnly?: boolean;
  size?: "sm" | "md";
}) {
  const [number, setNumber] = useState("");
  const [saving, setSaving] = useState(false);
  const small = size === "sm";

  async function add() {
    if (!number.trim() || saving) return;
    setSaving(true);
    const { data, error, duplicate } = await addPhone(company.id, number);
    setSaving(false);
    if (duplicate) return toast.info("That number is already saved", TOAST);
    if (error || !data) return toast.error(error?.message ?? "Could not save the number", TOAST);
    onChange(data);
    setNumber("");
    toast.success("Phone number added", TOAST);
  }

  async function remove(phone: string) {
    if (!confirm(`Delete the number ${phone}?`)) return;
    const { data, error } = await deletePhone(company.id, phone);
    if (error || !data) return toast.error(error?.message ?? "Could not delete the number", TOAST);
    onChange(data);
    toast.success("Phone number deleted", TOAST);
  }

  return (
    <div className="space-y-3">
      {(readOnly || company.phones?.length > 0) && (
        <PhoneButtons
          phones={company.phones ?? []}
          added={addedPhones(company)}
          companyId={company.id}
          contactName={company.name}
          onDelete={readOnly ? undefined : remove}
        />
      )}
      {!readOnly && (
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <div className="relative flex-1 min-w-0">
            <Phone className={`absolute top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none ${small ? "left-2.5 size-3.5" : "left-3 size-4"}`} />
            <input
              type="tel"
              aria-label="New phone number"
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              placeholder="Add phone number…"
              className={`w-full rounded-md border bg-background focus:outline-none focus:ring-2 focus:ring-ring ${small ? "pl-8 pr-2.5 py-1.5 text-xs" : "pl-9 pr-3 py-2 text-sm"}`}
            />
          </div>
          {number.trim() && (
            <button
              type="submit"
              disabled={saving}
              className={`inline-flex items-center justify-center rounded-md border bg-card hover:bg-muted disabled:opacity-50 ${small ? "gap-1 px-2.5 py-1.5 text-xs" : "gap-2 px-3 py-2 text-sm"}`}
            >
              {saving ? <Loader2 className={`animate-spin ${small ? "size-3.5" : "size-4"}`} /> : <Plus className={small ? "size-3.5" : "size-4"} />} Add
            </button>
          )}
        </form>
      )}
    </div>
  );
}
