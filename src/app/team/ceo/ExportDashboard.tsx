"use client";

import { useEffect, useRef, useState } from "react";
import { printAs } from "../clients/[id]/report/PrintButton";

/**
 * One Export button with a choice: the dashboard as a PDF (prints the headline numbers and both
 * year tabs), or the year's profit and loss statement as a CSV for Excel, Numbers or Google Sheets.
 */
export function ExportDashboard({ title, year }: { title?: string; year: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const pdf = () => {
    setOpen(false);
    printAs(title,
      () => document.documentElement.classList.add("printing-ceo"),
      () => document.documentElement.classList.remove("printing-ceo"));
  };
  return (
    <div className="export-menu no-print" ref={box}>
      <button type="button" className="btn sm line" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Export <span aria-hidden="true" className="export-caret">▾</span>
      </button>
      {open && (
        <div className="export-list" role="menu">
          <button type="button" role="menuitem" onClick={pdf}>
            <b>PDF</b><span>This dashboard, to print or save</span>
          </button>
          <a role="menuitem" href={`/team/ceo/pl.csv?year=${year}`} download onClick={() => setOpen(false)}>
            <b>CSV</b><span>{year} profit &amp; loss, for Excel or Sheets</span>
          </a>
        </div>
      )}
    </div>
  );
}
