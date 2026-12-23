import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { withSystem } from "@/lib/db";
import { checkPassword, hashPassword, ipHash } from "@/lib/crypto";
import { createSession, currentOwner, destroySession } from "@/lib/auth";
import { take } from "@/lib/ratelimit";
import { isEmail } from "@/lib/email";

export const metadata: Metadata = { title: "Log in", robots: { index: false } };

async function ipKey() {
  const h = await headers();
  return ipHash((h.get("x-forwarded-for") ?? "local").split(",")[0].trim());
}
/** Where to go after logging in: a path on this site only. A backslash or a second slash would let a link send people elsewhere. */
const back = (next: string) => (/^\/(?![/\\])[\w\-./?=&%#]*$/.test(next) ? next : "/studio");

/** Error messages come from this list by code, so a link can never put its own words on this page. */
const ERRORS: Record<string, string> = {
  rate_signup: "Too many new accounts from here. Please try again in an hour.",
  email: "Please enter a valid email address.",
  password: "Your password needs at least 8 characters.",
  exists: "There is already an account with this email. Please log in.",
  rate_login: "Too many tries. Please wait 15 minutes and try again.",
  wrong: "The email or password is wrong.",
  rate_reset: "Too many tries. Please wait 15 minutes and try again.",
  code: "The email or recovery code is wrong.",
};

async function signup(f: FormData) {
  "use server";
  const email = String(f.get("email") ?? "").trim().toLowerCase();
  const pw = String(f.get("password") ?? "");
  const name = String(f.get("name") ?? "").trim().slice(0, 60);
  const next = back(String(f.get("next") ?? "/studio"));
  const err = (code: keyof typeof ERRORS) => redirect(`/login?mode=signup&err=${code}&next=${encodeURIComponent(next)}`);
  if (!(await take(`signup:${await ipKey()}`, 5, 3600))) err("rate_signup");
  if (!isEmail(email) || email.length > 160) err("email");
  if (pw.length < 8 || pw.length > 200) err("password");
  const hash = await hashPassword(pw);
  const r = await withSystem((q) =>
    q.query<{ id: string }>("insert into owners (email, password_hash, display_name) values ($1,$2,$3) on conflict do nothing returning id", [email, hash, name || null]),
  );
  if (!r[0]) err("exists");
  await createSession(r[0].id);
  redirect(next);
}

async function login(f: FormData) {
  "use server";
  const email = String(f.get("email") ?? "").trim().toLowerCase();
  const pw = String(f.get("password") ?? "");
  const next = back(String(f.get("next") ?? "/studio"));
  const err = (code: keyof typeof ERRORS) => redirect(`/login?err=${code}&next=${encodeURIComponent(next)}`);
  if (!(await take(`login:${await ipKey()}`, 10, 900))) err("rate_login");
  const r = await withSystem((q) => q.query<{ id: string; password_hash: string; is_demo: boolean }>("select id, password_hash, is_demo from owners where lower(email) = $1", [email]));
  const ok = r[0] && !r[0].is_demo && (await checkPassword(pw, r[0].password_hash).catch(() => false));
  if (!ok) err("wrong");
  await createSession(r[0].id);
  redirect(next);
}

/** A forgotten password: the one-time recovery code from the Studio sets a new one. The code is used up. */
async function reset(f: FormData) {
  "use server";
  const email = String(f.get("email") ?? "").trim().toLowerCase();
  const code = String(f.get("code") ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const pw = String(f.get("password") ?? "");
  const err = (c: keyof typeof ERRORS) => redirect(`/login?mode=reset&err=${c}`);
  if (!(await take(`reset:${await ipKey()}`, 5, 900))) err("rate_reset");
  if (pw.length < 8 || pw.length > 200) err("password");
  const r = await withSystem((q) => q.query<{ id: string; recovery_hash: string | null; is_demo: boolean }>("select id, recovery_hash, is_demo from owners where lower(email) = $1", [email]));
  const o = r[0];
  const ok = !!o && !o.is_demo && !!o.recovery_hash && code.length === 16 && (await checkPassword(code, o.recovery_hash).catch(() => false));
  if (!ok) err("code");
  const hash = await hashPassword(pw);
  await withSystem(async (q) => {
    await q.query("update owners set password_hash = $2, recovery_hash = null where id = $1", [o.id, hash]);
    // every other device is logged out
    await q.query("delete from sessions where owner_id = $1", [o.id]);
  });
  await createSession(o.id);
  redirect("/studio?reset=1");
}

async function logout() {
  "use server";
  await destroySession();
  redirect("/");
}

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const me = await currentOwner();
  const signupMode = sp.mode === "signup";
  const resetMode = sp.mode === "reset";
  const next = back(sp.next ?? "/studio");
  const error = sp.err ? ERRORS[sp.err] : undefined;
  return (
    <main className="min-h-dvh px-4 py-10" style={{ background: "linear-gradient(var(--sky-1), var(--chalk) 60%)" }}>
      <div className="mx-auto max-w-md">
        <a href="/" className="sign inline-flex min-h-11 items-center rounded border-2 border-[#1e1b18] name-plate px-3 text-xl leading-none" style={{ boxShadow: "var(--shadow-paper-sm)" }}>
          Apni Galli
        </a>
        {me ? (
          <div className="chit mt-8 px-5 pb-5 pt-6 text-[#1e1b18]">
            <p className="text-2xl font-semibold">You are logged in</p>
            <p className="mt-1">{me.email}</p>
            <div className="mt-4 flex gap-2">
              <a className="cta" href="/studio">
                Go to my websites
              </a>
              <form action={logout}>
                <button className="btn">Log out</button>
              </form>
            </div>
          </div>
        ) : (
          <>
            <h1 className="mast t-mast mt-8">{resetMode ? "Set a new password" : signupMode ? "Create account" : "Log in"}</h1>
            <nav className="mt-4 flex gap-2" aria-label="Log in or create an account">
              <a className="btn" aria-current={!signupMode ? "page" : undefined} aria-pressed={!signupMode} href={`/login?next=${encodeURIComponent(next)}`}>
                Log in
              </a>
              <a className="btn" aria-current={signupMode ? "page" : undefined} aria-pressed={signupMode} href={`/login?mode=signup&next=${encodeURIComponent(next)}`}>
                Create account
              </a>
            </nav>
            {error && (
              <p role="alert" className="mt-4 rounded border-2 border-[var(--sindoor)] bg-[var(--chalk)] p-2 text-[var(--sindoor)]">
                {error}
              </p>
            )}
            {resetMode ? (
              <form action={reset} className="chit mt-4 px-5 pb-5 pt-6">
                <p className="text-sm text-[#4a4038]">Use the recovery code you made in the Studio. Each code works once.</p>
                <label className="lbl" htmlFor="r-email">
                  Email
                </label>
                <input id="r-email" name="email" type="email" required className="field" autoComplete="email" maxLength={160} />
                <label className="lbl" htmlFor="r-code">
                  Recovery code
                </label>
                <input id="r-code" name="code" required className="field font-mono uppercase" autoComplete="off" maxLength={24} placeholder="XXXX-XXXX-XXXX-XXXX" />
                <label className="lbl" htmlFor="r-pw">
                  New password (at least 8 characters)
                </label>
                <input id="r-pw" name="password" type="password" required minLength={8} className="field" autoComplete="new-password" />
                <button className="cta mt-5 w-full">Set new password</button>
                <p className="mt-3 text-sm text-[#4a4038]">No recovery code? Then the password cannot be reset yet. Keep trying the passwords you might have used.</p>
              </form>
            ) : (
            <form action={signupMode ? signup : login} className="chit mt-4 px-5 pb-5 pt-6">
              <input type="hidden" name="next" value={next} />
              {signupMode && (
                <>
                  <label className="lbl" htmlFor="name">
                    Your name
                  </label>
                  <input id="name" name="name" className="field" autoComplete="name" maxLength={60} />
                </>
              )}
              <label className="lbl" htmlFor="email">
                Email
              </label>
              <input id="email" name="email" type="email" required className="field" autoComplete="email" maxLength={160} />
              <label className="lbl" htmlFor="password">
                Password {signupMode && "(at least 8 characters)"}
              </label>
              <input id="password" name="password" type="password" required minLength={signupMode ? 8 : 1} className="field" autoComplete={signupMode ? "new-password" : "current-password"} />
              <button className="cta mt-5 w-full">{signupMode ? "Create account" : "Log in"}</button>
              {!signupMode && (
                <p className="mt-3">
                  <a className="tap underline" href="/login?mode=reset">
                    Forgot your password?
                  </a>
                </p>
              )}
              <p className="mt-3 text-sm text-[#4a4038]">Your password is stored so that even we cannot read it. You stay logged in for 30 days.</p>
            </form>
            )}
          </>
        )}
      </div>
    </main>
  );
}
