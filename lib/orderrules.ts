// Order rules the server enforces and the browser shows, kept in one place so the two always agree.

/** One person can hold at most this many of a stock-capped item per pickup day (or the cap, if smaller). */
export const PER_SENDER_MAX = 5;
/** An order nobody confirmed or marked paid gives its stock back after this long. */
export const UNPAID_HOURS = { real: 12, demo: 2 };
