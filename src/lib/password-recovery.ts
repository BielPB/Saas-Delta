import "server-only";
import { createClient as createPlainClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { appOrigin } from "@/lib/origin";

export async function sendRecoveryEmail(email: string) {
  // Implicit flow on purpose: a PKCE link only works in the same browser that asked for it
  // (the code verifier lives in a cookie there), so opening the e-mail on the phone failed
  // with "link expirado ou já usado". The implicit link carries the session itself and
  // lands on /auth/concluir (or /auth/confirmar when the template uses the token hash).
  const env = publicEnv();
  const sb = createPlainClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return sb.auth.resetPasswordForEmail(email, { redirectTo: `${await appOrigin()}/auth/callback?next=/redefinir-senha` });
}
