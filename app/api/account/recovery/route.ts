import { randomInt } from "node:crypto";
import { currentOwner } from "@/lib/auth";
import { withSystem } from "@/lib/db";
import { hashPassword } from "@/lib/crypto";
import { json, route } from "@/lib/http";

// letters and digits that cannot be mistaken for each other (no 0/O, 1/I/L)
const ABC = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** A new one-time recovery code for the logged-in owner. Shown once; only its scrambled form is kept. */
export const POST = route(async () => {
  const me = await currentOwner();
  if (!me) return json({ error: "Please log in again." }, 401);
  const raw = Array.from({ length: 16 }, () => ABC[randomInt(ABC.length)]).join("");
  const hash = await hashPassword(raw);
  await withSystem((q) => q.query("update owners set recovery_hash = $2 where id = $1", [me.id, hash]));
  return json({ code: raw.match(/.{4}/g)!.join("-") });
});
