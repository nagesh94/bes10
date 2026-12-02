import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { db } from "./db";
import { APP_URL, AUTH_SECRET, AUTH_URL, PUBLIC_URL, isProduction } from "./env";
import { account, session, user, verification } from "./db/schema";

/**
 * Email and password only.
 *
 * Accounts are created by an admin — there is no self-registration, including
 * for channel partners. Two-factor is deferred rather than ruled out: Better
 * Auth's TOTP plugin can be switched on later without migrating anybody.
 */
export const auth = betterAuth({
  appName: "BHIM Solar CRM",
  secret: AUTH_SECRET,
  baseURL: AUTH_URL,

  /**
   * Better Auth rejects a sign-in whose Origin is not listed here, which is
   * what stops another site from driving this one with the user's cookie.
   * Behind nginx the browser's origin is the public hostname, not localhost,
   * so AUTH_URL must be the real https:// URL in production.
   *
   * In development the port is not knowable in advance: `next dev` takes the
   * next free one when 3000 is busy, which it is whenever a second copy of
   * the app is already running. Pinning 3000 meant sign-in on :3001 failed
   * with a 403 that the form reports as "email and password do not match" —
   * an hour lost to a wrong password that was never wrong. Any loopback
   * origin is trusted there instead. Production is unchanged: the list stays
   * exactly the configured hostnames, so this cannot widen a deployed site.
   */
  trustedOrigins: isProduction
    ? ([AUTH_URL, PUBLIC_URL, APP_URL].filter(
        (u, i, all) => u && all.indexOf(u) === i,
      ) as string[])
    : [AUTH_URL, PUBLIC_URL, APP_URL, "http://localhost:*", "http://127.0.0.1:*"].filter(
        (u, i, all) => u && all.indexOf(u) === i,
      ) as string[],

  advanced: {
    /**
     * `__Secure-` prefix and SameSite=Lax over HTTPS. The prefix is enforced
     * by the browser: a cookie named this way is refused unless it is Secure
     * and sent from a secure origin, so a misconfigured plaintext deployment
     * fails to log anybody in instead of sending session cookies in clear.
     */
    useSecureCookies: isProduction,
  },

  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user, session, account, verification },
  }),

  emailAndPassword: {
    enabled: true,
    /**
     * Creating an account must never sign anybody in.
     *
     * Accounts here are made by an admin for somebody else, on a page the
     * admin is standing on. Left on, this hands the new person's session to
     * whoever created it: the cookies plugin writes the new session cookie
     * over the admin's own, so the admin is signed out and the browser is
     * suddenly the new user — on the admin screen, which that user cannot
     * reach. `inviteUser` writes the credential itself and so never passed
     * through here, but the seed scripts do, and the endpoint below is
     * mounted whenever email and password are on. Off, account creation
     * creates an account and nothing else.
     */
    autoSignIn: false,
    minPasswordLength: 10,
  },

  user: {
    additionalFields: {
      /**
       * Declared so the session is typed with it, but never read for a
       * permission decision — `getActor` reads the column. `input: false`
       * is what stops a sign-up payload from naming its own roles.
       */
      roles: {
        type: "string[]",
        required: false,
        defaultValue: ["EMPLOYEE"],
        input: false,
      },
      phone: { type: "string", required: false },
      active: { type: "boolean", required: false, defaultValue: true, input: false },
      locale: { type: "string", required: false, defaultValue: "en" },
      theme: { type: "string", required: false, defaultValue: "system" },
      partnerId: { type: "string", required: false, input: false },
    },
  },

  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    /**
     * A signed copy of the session in a short-lived cookie, so a page view
     * does not have to fetch the session row from the database first.
     *
     * Every page starts with this lookup, and the database is a round trip
     * of ~70 ms away (far more when a connection has to be opened) — it was
     * a large part of the wait on every click.
     *
     * What stays live: `getActor` still reads the user row on every request,
     * so a deactivated account or a role change takes effect immediately.
     * What is delayed: a session deleted on the server (signed out on
     * another device) can still read pages from this browser for up to
     * `maxAge`. Signing out here clears the cookie at once.
     */
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60,
    },
  },

  plugins: [nextCookies()],
});

export type Session = typeof auth.$Infer.Session;
