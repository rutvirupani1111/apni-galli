// Every message a visitor can see when something goes wrong, in plain English.
// Validation never echoes field paths, enum values or library text back to the browser.

export const MSG = {
  name: "Please enter your name.",
  contact: "Enter a WhatsApp number or an email we can reply to.",
  email: "Please enter a valid email address.",
  holdExpired: "Your 10-minute hold ran out. Please pick the time again.",
  rate: "Too many tries. Please wait a minute and try again.",
  badDay: "We do not do pickups on that day. Please choose another day.",
  noShop: "This shop does not exist.",
  server: "Something went wrong. Please try again.",
  emptyOrder: "Add at least one item first.",
  pickTime: "Please choose a time.",
  note: "Your note is too long. Please keep it under 300 characters.",
  quantity: "Please choose a quantity between 1 and 50.",
  crossOrigin: "This request did not come from Apni Galli.",
} as const;

const FIELD_MSG: Record<string, string> = {
  name: MSG.name,
  contact: MSG.contact,
  email: MSG.email,
  pickupDay: MSG.badDay,
  lines: MSG.emptyOrder,
  holdToken: MSG.holdExpired,
  service: MSG.pickTime,
  start: MSG.pickTime,
  date: MSG.pickTime,
  note: MSG.note,
};

/** One plain sentence for a failed schema check, chosen by the field that failed, never by the library's text. */
export function fieldMessage(path: readonly PropertyKey[]): string {
  const head = String(path[0] ?? "");
  if (head === "lines" && path.includes("qty")) return MSG.quantity;
  return FIELD_MSG[head] ?? MSG.server;
}
