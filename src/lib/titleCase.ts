/** The first letter of every word capitalized ("Daily Engagement"), for headings and file names. */
export const titleCase = (s: string) => s.replace(/(^|[\s(])(\p{Ll})/gu, (_, pre: string, ch: string) => pre + ch.toUpperCase());

/** A download header for a file name: every word capitalized, accented letters kept (é in Vanité), quotes and slashes dropped. */
export function attachment(name: string) {
  const clean = titleCase(name.replace(/[^\p{L}\p{N}\s&.,()-]/gu, "").replace(/\s+/g, " ").trim());
  const ascii = clean.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7e]/g, "");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(clean)}`;
}
