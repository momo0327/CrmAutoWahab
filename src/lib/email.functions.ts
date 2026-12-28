import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// The database only lets people change their own templates, and answers with no rows otherwise.
const NOT_YOURS = "Du kan bara ändra dina egna mallar.";

function escapeHtml(text: string) {
  return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

// ─── Send Email ───────────────────────────────────────────────────────────────

export const sendEmailFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({
      companyId: z.string().uuid().optional(),
      toEmail: z.string().email(),
      toName: z.string().optional(),
      subject: z.string().min(1),
      body: z.string().min(1),
      templateId: z.string().uuid().optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    // Get sender's email from auth
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.email) return { ok: false, error: "No sender email found" };

    const userEmail = user.email;
    const userName = user.user_metadata?.display_name || user.user_metadata?.full_name || userEmail;

    // SendGrid domain auth covers @autowahab.se — use user's address if it matches,
    // otherwise fall back to info@autowahab.se as from and set user as reply-to.
    const isAutowahab = userEmail.toLowerCase().endsWith("@autowahab.se");
    const fromEmail = isAutowahab ? userEmail : "info@autowahab.se";
    const fromName = isAutowahab ? userName : `${userName} via Autowahab`;

    const apiKey = process.env["SENDGRID_API_KEY"];
    if (!apiKey) return { ok: false, error: "SendGrid API key not configured" };

    // Call SendGrid API
    const sgRes = await fetch("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        personalizations: [{
          to: [{ email: data.toEmail, name: data.toName ?? data.toEmail }],
        }],
        from: { email: fromEmail, name: fromName },
        reply_to: { email: userEmail, name: userName },
        subject: data.subject,
        content: [
          { type: "text/plain", value: data.body },
          { type: "text/html", value: `<!DOCTYPE html><html><body style="font-family:sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;padding:24px">${escapeHtml(data.body).replace(/\n/g, "<br>")}</body></html>` },
        ],
      }),
    });

    if (!sgRes.ok) {
      console.error("SendGrid error", sgRes.status, await sgRes.text());
      return { ok: false, error: `The email could not be sent (SendGrid error ${sgRes.status}).` };
    }

    // Log the sent email
    const { error: logError } = await supabase.from("email_logs" as any).insert({
      user_id: userId,
      company_id: data.companyId ?? null,
      from_email: userEmail,
      to_email: data.toEmail,
      subject: data.subject,
      body: data.body,
      template_id: data.templateId ?? null,
    });
    // The email has already gone out, so this must not look like a failed send.
    if (logError) console.error("Could not save the sent email to the history", logError);

    return { ok: true };
  });

// ─── Templates CRUD ───────────────────────────────────────────────────────────

export const getEmailTemplatesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data, error } = await supabase
      .from("email_templates" as any)
      .select("*")
      .or(`user_id.eq.${userId},is_shared.eq.true`)
      .order("name");
    if (error) throw new Error(error.message);
    return { templates: data ?? [] };
  });

export const saveEmailTemplateFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({
      id: z.string().uuid().optional(),
      name: z.string().min(1),
      subject: z.string().min(1),
      body: z.string().min(1),
      isShared: z.boolean().default(false),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const payload = { name: data.name, subject: data.subject, body: data.body, is_shared: data.isShared };
    if (data.id) {
      const { data: rows, error } = await supabase.from("email_templates" as any).update(payload).eq("id", data.id).select("id");
      if (error) return { ok: false, error: error.message };
      if (!rows?.length) return { ok: false, error: NOT_YOURS };
    } else {
      const { error } = await supabase.from("email_templates" as any).insert({ ...payload, user_id: userId });
      if (error) return { ok: false, error: error.message };
    }
    return { ok: true };
  });

export const deleteEmailTemplateFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: rows, error } = await supabase.from("email_templates" as any).delete().eq("id", data.id).select("id");
    if (error) return { ok: false, error: error.message };
    if (!rows?.length) return { ok: false, error: NOT_YOURS };
    return { ok: true };
  });

// ─── All sent emails for current user ────────────────────────────────────────

export const getSentEmailsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context;
    const { data: logs, error } = await supabase
      .from("email_logs" as any)
      .select("*")
      .order("sent_at", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return { logs: logs ?? [] };
  });

// ─── Email Logs for a company ─────────────────────────────────────────────────

export const getCompanyEmailLogsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ companyId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: logs, error } = await supabase
      .from("email_logs" as any)
      .select("*")
      .eq("company_id", data.companyId)
      .order("sent_at", { ascending: false });
    if (error) throw new Error(error.message);
    return { logs: logs ?? [] };
  });
