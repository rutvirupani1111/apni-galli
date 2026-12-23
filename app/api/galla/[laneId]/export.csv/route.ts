import { deskFor } from "@/lib/scope";
import { feed } from "@/lib/galla";

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  // neutralise spreadsheet formulas
  const safe = /^[=+\-@]/.test(s) ? "'" + s : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

// CSV of the current view (same filters as the feed).
export async function GET(req: Request, { params }: { params: Promise<{ laneId: string }> }) {
  const { laneId } = await params;
  const desk = await deskFor(laneId);
  if (!desk) return new Response("Please log in again.", { status: 401 });
  const u = new URL(req.url).searchParams;
  const out = await desk.run((q) => feed(q, desk.scope, { type: u.get("type") ?? "", status: u.get("status") ?? "", q: u.get("q") ?? "", day: (u.get("day") ?? "") as "" }));
  const rows = [["type", "status", "created_at", "name", "contact", "detail", "total_rupees", "when"].join(",")];
  for (const i of out.items) {
    const d = i.data as Record<string, unknown> & { fields?: Record<string, unknown>; service?: { en?: string } };
    const name = d.fields?.name ?? d.name ?? d.email ?? "";
    const contact = d.fields?.contact ?? d.contact ?? d.email ?? "";
    // a question's answers as readable "Label: value" pairs, never raw JSON
    const answers = Object.entries(d.fields ?? {})
      .filter(([k, v]) => k !== "name" && k !== "contact" && v !== null && String(v).trim() !== "")
      .map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`)
      .join("; ");
    const detail = i.type === "chit" ? (d.lines ? (d.lines as { qty: number; name: string }[]).map((l) => `${l.qty} x ${l.name}`).join("; ") : answers) : i.type === "booking" ? d.service?.en : "email sign-up";
    const total = typeof d.total === "number" ? (d.total / 100).toFixed(2) : "";
    rows.push([i.type, i.status, i.at, name, contact, detail, total, d.start ?? d.pickup_day ?? ""].map(cell).join(","));
  }
  return new Response(rows.join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="inbox-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" },
  });
}
