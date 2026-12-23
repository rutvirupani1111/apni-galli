import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy, in plain words" };

export default function Privacy() {
  const items: [string, string][] = [
    ["What a customer sends", "When you ask a question, book a time, place an order or sign up for email updates, the shop owner gets what you typed. Nobody else does."],
    ["No tracking cookies", "Websites count visits as daily totals per page. There are no cookies for this, no IP addresses stored and no record per visitor. To stop spam, we keep a scrambled form of your connection's address for one day. It cannot be turned back into the address."],
    ["Demo shops", "On a demo shop we set one cookie so the demo inbox can show what you sent. Demo records are deleted after 24 hours."],
    ["Payments", "UPI payments go from your UPI app straight to the shop. Apni Galli never sees or holds money, and never asks for card numbers, OTPs, passwords, Aadhaar or PAN."],
    ["Email updates", "A shop can only send you updates after you confirm your sign-up from the email it sends you. Every email has a one-click unsubscribe. We keep a record of when you agreed and from which form."],
    ["Deleting", "A customer can delete their own message or order from its page. An owner can export everything from Settings, and deleting a website removes its bookings, questions, orders and sign-ups."],
    ["Owners", "Your password is stored scrambled, so even we cannot read it. You stay logged in for 30 days on each device. A recovery code, if you make one, is stored the same way."],
  ];
  return (
    <main className="mx-auto max-w-2xl px-4 py-12">
      <a href="/" className="tap underline">
        Apni Galli home
      </a>
      <h1 className="mast t-mast mt-4">Privacy, in plain words</h1>
      <dl className="mt-6 space-y-5">
        {items.map(([k, v]) => (
          <div key={k}>
            <dt className="text-xl font-semibold">{k}</dt>
            <dd className="mt-1">{v}</dd>
          </div>
        ))}
      </dl>
    </main>
  );
}
