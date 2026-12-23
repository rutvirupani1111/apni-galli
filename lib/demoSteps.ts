// The demo script: three things to try, the same words on the home page, on /demo and in the demo inbox.
export type DemoStep = { key: "order" | "book" | "ask"; title: string; shop: string; inbox: string; href: string; button: string };

export const DEMO_STEPS: DemoStep[] = [
  {
    key: "order",
    title: "Order sweets",
    shop: "Order 2 boxes of kaju katli from Meethi Rasoi, a home bakery.",
    inbox: "In the inbox, open the order, then tap Mark paid.",
    href: "/w/meethi-rasoi/menu",
    button: "Open the bakery",
  },
  {
    key: "book",
    title: "Book a private lesson",
    shop: "Book a private lesson at Taal Studio, a dance class. The studio confirms each one.",
    inbox: "In the inbox, open the booking, then tap Confirm.",
    href: "/w/taal-studio/counter",
    button: "Open the dance class",
  },
  {
    key: "ask",
    title: "Ask about a wedding date",
    shop: "Send Rangrez Mehendi your wedding date, the venue and how many hands.",
    inbox: "In the inbox, open the question, write a reply and tap Send reply.",
    href: "/w/rangrez-mehendi/counter",
    button: "Open the mehendi artist",
  },
];

/** What the customer sees after each step. */
export const DEMO_AFTER = "Then open your own order, booking or question page again: it shows the change.";
