"use client";

/** Prints (or saves as PDF) the top of the CEO dashboard: the headline numbers and both year tabs. */
export function ExportDashboard() {
  return (
    <button type="button" className="btn sm line no-print" onClick={() => {
      document.documentElement.classList.add("printing-ceo");
      const done = () => { document.documentElement.classList.remove("printing-ceo"); window.removeEventListener("afterprint", done); };
      window.addEventListener("afterprint", done);
      window.print();
    }}>Export PDF</button>
  );
}
