"use client";

import { titleCase } from "@/lib/titleCase";

/** Print or save as PDF. The saved file is named from `title`, with every word capitalized. */
export function printAs(title: string | undefined, before?: () => void, after?: () => void) {
  const was = document.title;
  if (title) document.title = titleCase(title);
  before?.();
  const done = () => { document.title = was; after?.(); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  window.print();
}

export function PrintButton({ title }: { title?: string }) {
  return <button type="button" className="btn sm" onClick={() => printAs(title)}>Print or save as PDF</button>;
}
