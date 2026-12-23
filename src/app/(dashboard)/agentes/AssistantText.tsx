import { Fragment, type ReactNode } from "react";

/** `**negrito**` dentro de uma linha. Só texto: nada de HTML vindo do modelo. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*\n]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>,
  );
}

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const HEADING = /^\s*(?:#{1,4}\s+(.*)|\*\*([^*\n]+)\*\*:?)\s*$/;

type Block = { kind: "p" | "h" | "ul" | "ol"; lines: string[] };

/** Quebra o texto em títulos, listas e parágrafos. */
export function parseAssistantText(text: string): Block[] {
  const blocks: Block[] = [];
  const push = (kind: Block["kind"], line: string) => {
    const last = blocks[blocks.length - 1];
    if (last && last.kind === kind && kind !== "h") last.lines.push(line);
    else blocks.push({ kind, lines: [line] });
  };
  for (const raw of text.split("\n")) {
    if (!raw.trim()) { blocks.push({ kind: "p", lines: [] }); continue; }
    const bullet = BULLET.exec(raw);
    const numbered = NUMBERED.exec(raw);
    const heading = HEADING.exec(raw);
    if (bullet) push("ul", bullet[1]);
    else if (numbered) push("ol", numbered[1]);
    else if (heading) push("h", (heading[1] ?? heading[2]).trim());
    else push("p", raw.trim());
  }
  return blocks.filter((b) => b.lines.length > 0);
}

/** Mensagem do assistente com títulos, listas e negrito legíveis. */
export function AssistantText({ text }: { text: string }) {
  return (
    <>
      {parseAssistantText(text).map((block, i) => {
        if (block.kind === "h") return <h4 key={i} className="assistant-text-h">{inline(block.lines[0])}</h4>;
        if (block.kind === "ul" || block.kind === "ol") {
          const Tag = block.kind;
          return <Tag key={i} className="assistant-text-list">{block.lines.map((line, j) => <li key={j}>{inline(line)}</li>)}</Tag>;
        }
        return <p key={i} className="assistant-text-p">{block.lines.map((line, j) => <Fragment key={j}>{j > 0 && <br />}{inline(line)}</Fragment>)}</p>;
      })}
    </>
  );
}
