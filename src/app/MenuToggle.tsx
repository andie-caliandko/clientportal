"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/** Phones: the three-line button that opens and closes the side menu. Hidden on wider screens. */
export function MenuToggle() {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const path = usePathname();
  // The menu belongs to the sidebar this button sits in.
  const side = () => btn.current?.closest(".side") as HTMLElement | null;
  useEffect(() => { side()?.toggleAttribute("data-open", open); }, [open]);
  // Going to another page closes it.
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  return (
    <button ref={btn} type="button" className="menu-toggle" aria-expanded={open} aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen(!open)}>
      <span aria-hidden="true" />
    </button>
  );
}
