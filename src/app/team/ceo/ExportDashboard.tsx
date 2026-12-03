"use client";

import { printAs } from "../clients/[id]/report/PrintButton";

/** Prints (or saves as PDF) the top of the CEO dashboard: the headline numbers and both year tabs. */
export function ExportDashboard({ title }: { title?: string }) {
  return (
    <button type="button" className="btn sm line no-print" onClick={() => printAs(title,
      () => document.documentElement.classList.add("printing-ceo"),
      () => document.documentElement.classList.remove("printing-ceo"))}>Export PDF</button>
  );
}
