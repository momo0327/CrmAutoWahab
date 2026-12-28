import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getTelnyxCredentialsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const username = process.env.TELNYX_SIP_USERNAME?.trim();
    const password = process.env.TELNYX_SIP_PASSWORD?.trim();

    if (!username || !password) {
      return { ok: false as const, error: "Telnyx SIP credentials not configured" };
    }

    return { ok: true as const, username, password };
  });
