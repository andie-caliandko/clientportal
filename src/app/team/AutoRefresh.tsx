"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Keeps the board current without a reload: new tasks appear and tasks move
 * lanes as dates change. Refreshes every minute and whenever the tab comes back.
 */
export function AutoRefresh({ everyMs = 60_000 }: { everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    // Not mid-drag or while a pop-up is open.
    const busy = () => document.hidden || !!document.querySelector(".dragging, [role=dialog], dialog[open]");
    const tick = () => { if (!busy()) router.refresh(); };
    const id = setInterval(tick, everyMs);
    const onShow = () => { if (!document.hidden) tick(); };
    document.addEventListener("visibilitychange", onShow);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onShow); };
  }, [router, everyMs]);
  return null;
}
