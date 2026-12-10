// The one rule for "how can the shop reply to you": an email address, or a phone number of 10 to 13 digits
// (an optional + in front) once spaces, dashes and brackets are taken out. Shared by every form and the server.

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isEmailAddress(s: string): boolean {
  return EMAIL_RE.test(s.trim());
}

export function isPhone(s: string): boolean {
  return /^\+?\d{10,13}$/.test(s.trim().replace(/[\s\-()]/g, ""));
}

export function isValidContact(s: string): boolean {
  return isEmailAddress(s) || isPhone(s);
}

export const CONTACT_ERROR = "Enter a WhatsApp number or an email we can reply to.";
