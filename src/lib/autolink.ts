// Full URLs, www. addresses, and bare domains on common endings (cali-ko.com, lucaszelnick.com/about).
const TLDS = "com|net|org|co|io|us|me|ly|app|dev|ai|biz|info|shop|store|studio|design|agency|live|tv|ca|uk|gl|gle|link|site|online";
const URL_RE = new RegExp(
  String.raw`(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:${TLDS})\b(?:\/[^\s<>"']*)?)`,
  "gi",
);

/** Splits text into plain parts and links. Trailing punctuation (a period at the end of a sentence) stays out of the link. */
export function findLinks(text: string): { text: string; href?: string }[] {
  const out: { text: string; href?: string }[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    // Part of an email address: leave it as text.
    if (text[start - 1] === "@" || text[start + m[0].length] === "@") continue;
    let raw = m[0];
    let trail = "";
    while (/[.,;:!?)\]}'"]$/.test(raw)) {
      // Keep a closing bracket when the link opened one, like a Wikipedia URL.
      const ch = raw.slice(-1);
      if (ch === ")" && (raw.match(/\(/g)?.length ?? 0) >= (raw.match(/\)/g)?.length ?? 0)) break;
      trail = ch + trail;
      raw = raw.slice(0, -1);
    }
    if (!raw) continue;
    if (start > last) out.push({ text: text.slice(last, start) });
    out.push({ text: raw, href: /^https?:\/\//i.test(raw) ? raw : `https://${raw}` });
    if (trail) out.push({ text: trail });
    last = start + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}
