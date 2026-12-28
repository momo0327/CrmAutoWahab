import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { inviteEmployeeFn } from "@/lib/admin.functions";
import { Check, Loader2, Mail, Send, ShieldCheck, User } from "lucide-react";

export const Route = createFileRoute("/_admin/admin/invite")({
  component: InviteEmployee,
});

const ROLES = [
  { value: "user", label: "Employee", description: "Works with their own companies, calls and emails.", icon: User },
  { value: "admin", label: "Admin", description: "Sees every employee and can manage accounts.", icon: ShieldCheck },
] as const;

function InviteEmployee() {
  const invite = useServerFn(inviteEmployeeFn);
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"user" | "admin">("user");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await invite({ data: { email, role } });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Invitation sent to ${email}`);
      setEmail("");
      setRole("user");
      navigate({ to: "/admin/employees" });
    } catch (err: any) {
      toast.error(err.message ?? "Failed to send invite");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="p-8 w-full space-y-6">
      <header>
        <h1 className="font-display text-3xl tracking-wide uppercase">Invite employee</h1>
        <p className="text-sm text-muted-foreground mt-1">Give someone their own account in the CRM.</p>
      </header>

      <div className="grid gap-6 lg:grid-cols-3 items-start">
        <form onSubmit={submit} className="lg:col-span-2 rounded-xl border bg-card">
          <div className="p-6 space-y-6">
            <label className="block space-y-2">
              <span className="block text-sm font-medium">Email address</span>
              <span className="relative block">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                <input
                  type="email"
                  required
                  autoFocus
                  placeholder="name@example.com"
                  value={email}
                  onChange={(ev) => setEmail(ev.target.value)}
                  className="w-full pl-10 pr-3 py-2.5 rounded-md border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </span>
            </label>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium mb-2">Role</legend>
              <div className="grid sm:grid-cols-2 gap-3">
                {ROLES.map(({ value, label, description, icon: Icon }) => (
                  <label
                    key={value}
                    className="flex gap-3 rounded-lg border p-4 hover:bg-muted/50 has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
                  >
                    <input
                      type="radio"
                      name="role"
                      value={value}
                      checked={role === value}
                      onChange={() => setRole(value)}
                      className="sr-only"
                    />
                    <Icon className={`size-5 shrink-0 mt-0.5 ${role === value ? "text-primary" : "text-muted-foreground"}`} />
                    <span className="flex-1">
                      <span className="block text-sm font-medium">{label}</span>
                      <span className="block text-sm text-muted-foreground mt-0.5">{description}</span>
                    </span>
                    <Check className={`size-4 shrink-0 text-primary ${role === value ? "" : "invisible"}`} />
                  </label>
                ))}
              </div>
            </fieldset>
          </div>

          <div className="flex justify-end gap-2 border-t px-6 py-4">
            <button
              type="button"
              onClick={() => navigate({ to: "/admin/employees" })}
              className="px-4 py-2 rounded-md border text-sm hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !email}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-50"
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              Send invite
            </button>
          </div>
        </form>

        <aside className="rounded-xl border bg-card p-6">
          <h2 className="text-lg mb-4">What happens next</h2>
          <ol className="space-y-4 text-sm list-decimal pl-5 marker:text-muted-foreground marker:font-medium">
            <li>They get an email with a link that works once.</li>
            <li>They open it and choose their name and password.</li>
            <li>They can sign in, and appear under Employees.</li>
          </ol>
        </aside>
      </div>
    </div>
  );
}
