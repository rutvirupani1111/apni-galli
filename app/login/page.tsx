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

async function logout() {
  "use server";
  await destroySession();
  redirect("/");
}

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const me = await currentOwner();
  const signupMode = sp.mode === "signup";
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
            <h1 className="mast t-mast mt-8">{signupMode ? "Create account" : "Log in"}</h1>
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
              <p className="mt-3 text-sm text-[#4a4038]">Your password is stored so that even we cannot read it. You stay logged in for 30 days.</p>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
