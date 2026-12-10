// Structured data goes into a <script> tag. Owner text inside it must never be able to close that tag,
// so every character that HTML treats specially is written as a JSON unicode escape.
const LS = new RegExp(String.fromCharCode(0x2028), "g");
const PS = new RegExp(String.fromCharCode(0x2029), "g");

export function safeJsonLd(o: unknown): string {
  return JSON.stringify(o)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(LS, "\\u2028")
    .replace(PS, "\\u2029");
}
