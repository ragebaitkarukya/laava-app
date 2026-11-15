/**
 * Contact details as a page itself publishes them: e-mail addresses and phone numbers read from the page's own
 * HTML (its mailto: and tel: links, its structured data, and the words of the whole page, footer included).
 *
 * Research never lets a model write a contact detail (owner, 2026-11-16: it gave "contact@pw.live", which does
 * not exist). A detail reaches the user only when it was found here, on a page that was really read, and it is
 * shown with that page.
 */

export interface Contact {
  kind: 'email' | 'phone';
  value: string;
  /** The page it was read on. */
  url: string;
}

const EMAIL = /[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,24}/gi;
/** Addresses that are not anyone's contact: placeholders, image names ("logo@2x.png"), error trackers. */
const NOT_A_CONTACT = /@(?:example\.(?:com|org|net)|domain\.com|email\.com|yourdomain|sentry|wixpress\.com|[\w.-]*sentry\.io)|\.(?:png|jpe?g|gif|svg|webp|css|js)$|^(?:name|user|your|you|email|someone)@/i;

/** A phone number as people write it: a country code or a leading 0, digits in groups, 8 to 15 digits in all. */
const PHONE = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,5}\)[\s.-]?)?\d{2,5}(?:[\s.-]\d{2,5}){1,4}|\+\d{8,15}|\b1800\d{6,8}\b|\b0\d{9,11}\b/g;

const digits = (s: string) => s.replace(/\D/g, '');

/** A number that looks like a phone number rather than a year range, a price or an id. */
export function looksLikePhone(raw: string): boolean {
  const d = digits(raw);
  if (d.length < 8 || d.length > 15) return false;
  if (/^(?:19|20)\d{2}\D+(?:19|20)\d{2}$/.test(raw.trim())) return false; // 2019-2026
  if (/^(\d)\1+$/.test(d)) return false; // 00000000
  // Written as a phone is written: a country code, a 0 or 1800 in front, or groups of digits.
  return /^\+/.test(raw.trim()) || /^0|^1800/.test(d) || /[\s.-]/.test(raw.trim()) || d.length === 10;
}

function cleanEmail(raw: string): string | null {
  const value = raw.trim().replace(/^mailto:/i, '').split('?')[0].replace(/[.,;:]+$/, '').toLowerCase();
  if (!value.match(new RegExp(`^${EMAIL.source}$`, 'i')) || NOT_A_CONTACT.test(value)) return null;
  return value;
}

function cleanPhone(raw: string): string | null {
  const value = raw.trim().replace(/^tel:/i, '').replace(/%20/g, ' ').replace(/\s+/g, ' ');
  return looksLikePhone(value) ? value : null;
}

/** Every value in a JSON-LD block under these keys (structured data: "email", "telephone", nested contact points). */
function structured(doc: Document, keys: readonly string[]): string[] {
  const out: string[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      if (keys.includes(key) && typeof value === 'string') out.push(value);
      else if (keys.includes(key) && Array.isArray(value)) value.forEach((v) => typeof v === 'string' && out.push(v));
      else walk(value);
    }
  };
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      walk(JSON.parse(script.textContent ?? ''));
    } catch {
      // A broken block is skipped; the page's links and words are still read.
    }
  }
  return out;
}

/** The contact details this page publishes, each once, e-mails first. */
export function contactsOn(html: string, url: string): Contact[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const emails = new Set<string>();
  const phones = new Map<string, string>();
  const addEmail = (raw: string) => {
    const value = cleanEmail(raw);
    if (value) emails.add(value);
  };
  const addPhone = (raw: string) => {
    const value = cleanPhone(raw);
    if (value && !phones.has(digits(value).slice(-10))) phones.set(digits(value).slice(-10), value);
  };

  for (const a of doc.querySelectorAll('a[href^="mailto:" i]')) addEmail(decodeURIComponent(a.getAttribute('href') ?? ''));
  for (const a of doc.querySelectorAll('a[href^="tel:" i]')) addPhone(decodeURIComponent(a.getAttribute('href') ?? ''));
  structured(doc, ['email']).forEach(addEmail);
  structured(doc, ['telephone', 'faxNumber']).forEach(addPhone);

  // The words a visitor sees, footer included (that is where most sites put them); never scripts or styles.
  for (const el of doc.querySelectorAll('script, style, noscript, svg, template')) el.remove();
  const words = (doc.body?.textContent ?? '').replace(/\s+/g, ' ');
  for (const m of words.matchAll(EMAIL)) addEmail(m[0]);
  // Only numbers next to a word that says what they are, so prices, ids and dates are left alone.
  for (const m of words.matchAll(new RegExp(`(?:phone|call|tel|mobile|whatsapp|helpline|toll[ -]?free|contact|support)[^0-9+]{0,24}(${PHONE.source})`, 'gi'))) addPhone(m[1]);

  return [...[...emails].map((value) => ({ kind: 'email' as const, value, url })), ...[...phones.values()].map((value) => ({ kind: 'phone' as const, value, url }))];
}

/** Any e-mail address or phone number in a text (to take out of what a model wrote). */
export function stripContacts(text: string): string {
  return text.replace(EMAIL, '').replace(PHONE, (m) => (looksLikePhone(m) ? '' : m));
}
