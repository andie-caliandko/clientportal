import { Fragment } from "react";
import { findLinks } from "@/lib/autolink";

export { findLinks };

/** Text with every link in it clickable, opening in a new tab. */
export function Linkify({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  return (
    <>
      {findLinks(text).map((p, i) => p.href
        ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="autolink">{p.text}</a>
        : <Fragment key={i}>{p.text}</Fragment>)}
    </>
  );
}
