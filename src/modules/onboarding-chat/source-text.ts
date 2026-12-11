/**
 * HTML em texto corrido. Varredura com `indexOf`, sem regex sobre o documento
 * inteiro: a página é de terceiro e pode ser montada para travar o servidor.
 */
const HIDDEN = new Set(["script", "style", "noscript", "svg", "template", "iframe"]);
const BLOCK = new Set(["p", "div", "br", "li", "tr", "h1", "h2", "h3", "h4", "section", "article", "header", "footer", "ul", "ol", "table", "address"]);
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-" };
const ACCENTS: Record<string, string> = { grave: "̀", acute: "́", circ: "̂", tilde: "̃", uml: "̈", cedil: "̧" };

export const MAX_SOURCE_CHARS = 30_000;

const decodeEntities = (text: string) =>
  text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code = Number(name[1]?.toLowerCase() === "x" ? `0${name.slice(1)}` : name.slice(1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    const accent = ACCENTS[name.slice(1).toLowerCase()];
    return ENTITIES[name.toLowerCase()] ?? (accent ? (name[0] + accent).normalize("NFC") : whole);
  });

export function htmlToText(html: string): string {
  const lower = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const text: string[] = [];
  /** Dados estruturados (endereço e horário costumam estar aqui). */
  const structured: string[] = [];
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf("<", at);
    if (open < 0) {
      text.push(html.slice(at));
      break;
    }
    text.push(html.slice(at, open));
    if (html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4);
      if (end < 0) break;
      at = end + 3;
      continue;
    }
    const close = html.indexOf(">", open + 1);
    if (close < 0) break;
    const tag = html.slice(open, close + 1);
    const name = /^<\/?([a-z][a-z0-9]*)/i.exec(tag.slice(0, 20))?.[1]?.toLowerCase() ?? "";
    at = close + 1;

    if (HIDDEN.has(name) && tag[1] !== "/" && !tag.endsWith("/>")) {
      const end = lower.indexOf(`</${name}`, at);
      if (end < 0) break;
      if (name === "script" && tag.includes("ld+json")) structured.push(html.slice(at, end).slice(0, 4000));
      const after = html.indexOf(">", end);
      at = after < 0 ? html.length : after + 1;
      continue;
    }
    if (name === "meta" && /name=["']description["']/i.test(tag)) {
      text.push(`\n${/content=["']([^"']*)["']/i.exec(tag)?.[1] ?? ""}\n`);
    }
    text.push(BLOCK.has(name) ? "\n" : " ");
  }

  const visible = decodeEntities(text.join(""))
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  // Os dados estruturados vão na frente para não caírem no corte.
  return [...structured, visible].join("\n").trim().slice(0, MAX_SOURCE_CHARS);
}
