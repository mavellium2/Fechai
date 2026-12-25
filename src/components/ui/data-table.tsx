import type { ReactNode } from "react";

type Alignment = "left" | "center" | "right";
const alignmentClasses: Record<Alignment, string> = {
  left: "text-left",
  center: "text-center",
  right: "text-right",
};

/** Tabela de leitura do painel, com contraste, números alinhados e rolagem em telas pequenas. */
export function DataTable({ head, rows, caption, headerAlign, columnAlign }: {
  head: string[];
  rows: { id: string; cells: ReactNode[] }[];
  caption: string;
  headerAlign?: Alignment;
  columnAlign?: Alignment[];
}) {
  return <div className="overflow-x-auto"><table className="w-full border-collapse text-sm">
    <caption className="sr-only">{caption}</caption>
    <thead><tr className="border-b border-line-strong text-muted">{head.map((label, i) => <th key={i} scope="col" className={`px-3 pb-3 font-medium ${i === 0 ? "pl-0" : ""} ${alignmentClasses[headerAlign ?? (i === 0 ? "left" : "right")]}`}>{label}</th>)}</tr></thead>
    <tbody className="text-fg-soft">{rows.map(({ id, cells }) => <tr key={id} className="border-b border-line last:border-0">{cells.map((cell, i) => i === 0 ? <th key={i} scope="row" className={`py-3 pr-6 font-medium ${alignmentClasses[columnAlign?.[i] ?? "left"]}`}>{cell}</th> : <td key={i} className={`px-3 py-3 tabular-nums ${alignmentClasses[columnAlign?.[i] ?? "right"]}`}>{cell}</td>)}</tr>)}</tbody>
  </table></div>;
}
