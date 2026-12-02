"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { setTaskStatus } from "./actions";

// Marking a task done waits a few seconds before it saves, with an Undo toast.
// Waiting (instead of saving and then reversing) matters: finishing a repeating
// task creates its next one, so an undo after the save would leave a duplicate.

const WAIT_MS = 5000;
type Item = { id: string; title: string };
let push: ((item: Item) => void) | null = null;

/** Hide a task right away and save it as done after the undo window. */
export function queueDone(item: Item) {
  if (push) push(item);
  else void setTaskStatus(item.id, "done"); // No toast on this page: save straight away.
}

/** Lives in the team layout, so a pending save survives moving between team pages. */
export function UndoDone() {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const commit = async (id: string) => {
      timers.current.delete(id);
      await setTaskStatus(id, "done");
      setItems((xs) => xs.filter((x) => x.id !== id));
      router.refresh();
    };
    push = (item) => {
      if (timers.current.has(item.id)) return;
      setItems((xs) => [...xs, item]);
      timers.current.set(item.id, setTimeout(() => void commit(item.id), WAIT_MS));
    };
    // Leaving the site: save what's pending now rather than lose it.
    const flush = () => { for (const [id, t] of timers.current) { clearTimeout(t); void setTaskStatus(id, "done"); } timers.current.clear(); };
    window.addEventListener("pagehide", flush);
    return () => { push = null; window.removeEventListener("pagehide", flush); };
  }, [router]);

  const undo = (id: string) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setItems((xs) => xs.filter((x) => x.id !== id));
  };

  return (
    <>
      {/* Hidden by id, so the row stays hidden even if the page re-renders during the wait. */}
      {items.length > 0 && <style>{items.flatMap((x) => [`[data-task-row="${x.id}"]`, `[draggable]:has(> [data-task-row="${x.id}"])`]).join(",") + "{display:none !important}"}</style>}
      <div className="undo-stack" role="status" aria-live="polite">
        {items.map((x) => (
          <div key={x.id} className="undo-toast">
            <span className="undo-check" aria-hidden="true">✓</span>
            <span className="undo-text">Marked done: <b>{x.title}</b></span>
            <button type="button" onClick={() => undo(x.id)}>Undo</button>
          </div>
        ))}
      </div>
    </>
  );
}
