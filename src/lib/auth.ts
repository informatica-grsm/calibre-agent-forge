import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { sessionLifetimeSeconds } from "./user-session-policy";

// BETTER_AUTH_URL must be the origin only (no path). The sub-path prefix is stripped
// in src/app/api/auth/[...all]/route.ts, so the server keeps the default /api/auth.
export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
    },
  }),
  emailAndPassword: {
    enabled: true,
    // Las cuentas solo las crea el Super Admin; no hay registro público.
    disableSignUp: true,
    minPasswordLength: 8,
  },
  user: {
    additionalFields: {
      role: { type: "string", required: false, defaultValue: "WORKER", input: false },
      active: { type: "boolean", required: false, defaultValue: true, input: false },
      mustChangePassword: { type: "boolean", required: false, defaultValue: false, input: false },
    },
  },
  session: {
    expiresIn: sessionLifetimeSeconds(process.env.USER_SESSION_HOURS),
    disableSessionRefresh: true,
  },
  databaseHooks: {
    session: {
      create: {
        // Se ejecuta después de validar la clave: una cuenta desactivada no obtiene sesión
        // (y quien no conoce la clave sigue viendo «correo o clave incorrectos»).
        before: async (session) => {
          const [u] = await db.select({ active: schema.user.active }).from(schema.user).where(eq(schema.user.id, session.userId));
          if (u && !u.active) {
            throw new APIError("FORBIDDEN", { code: "ACCOUNT_DISABLED", message: "Tu cuenta está desactivada" });
          }
        },
      },
    },
  },
  rateLimit: { enabled: true, window: 60, max: 30 },
  plugins: [nextCookies()],
});

export type AuthSession = typeof auth.$Infer.Session;
