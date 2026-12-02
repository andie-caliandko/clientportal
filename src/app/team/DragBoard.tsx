"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { moveTaskToLane, setTaskStatus } from "./actions";
import { queueDone } from "./UndoDone";

// Drag task cards between columns (To do, In progress, Waiting on client) or
// onto Done. The buttons on each card still work for phones and keyboards.

type Ctx = { dragging: string | null; setDragging: (id: string | null) => void; enabled: boolean; drop: (status: string) => void };
const DragCtx = createContext<Ctx | null>(null);

export function DragBoard({ enabled, className = "board", children }: { enabled: boolean; className?: string; children: React.ReactNode }) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const drop = (status: string) => {
    const id = dragging;
    setDragging(null);
    if (!id) return;
    // Dropped on Done: same few seconds to undo as the check circle.
    if (status === "done") {
      const title = document.querySelector(`[data-task-row="${id}"] .task-link`)?.textContent ?? "Task";
      queueDone({ id, title });
      return;
    }
    startTransition(async () => {
      // Lanes (the Tasks board) move by date; plain columns change the status.
      if (status.startsWith("lane:")) await moveTaskToLane(id, status.slice(5));
      else await setTaskStatus(id, status);
      router.refresh();
    });
  };
  return (
    <DragCtx.Provider value={{ dragging, setDragging, enabled, drop }}>
      <div className={pending ? `${className} saving` : className}>{children}</div>
      {enabled && dragging && <DoneZone />}
    </DragCtx.Provider>
  );
}

function DoneZone() {
  const ctx = useContext(DragCtx)!;
  const [over, setOver] = useState(false);
  return (
    <div className={`done-zone ${over ? "over" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); ctx.drop("done"); }}>
      Drop here to mark done
    </div>
  );
}

export function DropColumn({ status, id, className = "col", children }: { status: string; id?: string; className?: string; children: React.ReactNode }) {
  const ctx = useContext(DragCtx)!;
  const [over, setOver] = useState(false);
  return (
    <div id={id} className={`${className} ${over ? "drop-over" : ""}`}
      onDragOver={(e) => { if (ctx.enabled && ctx.dragging) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); ctx.drop(status); }}>
      {children}
    </div>
  );
}

export function DragCard({ id, tags, children }: { id: string; /** Due-date filter tags, e.g. "overdue week". */ tags?: string; children: React.ReactNode }) {
  const ctx = useContext(DragCtx)!;
  return (
    <div draggable={ctx.enabled} data-due={tags} className={ctx.dragging === id ? "dragging" : undefined}
      onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", id); ctx.setDragging(id); }}
      onDragEnd={() => ctx.setDragging(null)}>
      {children}
    </div>
  );
}
