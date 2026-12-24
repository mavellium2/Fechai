import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TenantShell } from "@/components/shell/TenantShell";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const route = vi.hoisted(() => ({ current: "" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.current }));

/** Valores do escuro novo, lidos do próprio CSS. O que ele não troca vem do tema base. */
const css = readFileSync("src/app/paleta.css", "utf8");
const dark = css.match(/\[data-surface="dark"\]:has\(\[data-paleta="nova"\]\) \{([\s\S]*?)\r?\n\}/)![1];
const values = dark + readFileSync("src/app/globals.css", "utf8");

function hex(name: string) {
  const value = values.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))?.[1];
  if (!value) throw new Error(`--${name} não tem valor no escuro novo`);
  return value;
}

/** Cor de um `color-mix` do CSS sobre a área da página, que é o fundo de todos eles. */
function overMain(name: string, rule: RegExp) {
  const share = Number(css.match(rule)![1]) / 100;
  const [top, main] = [hex(name), hex("main")].map((color) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)));
  return `#${top.map((c, i) => Math.round(c * share + main[i] * (1 - share)).toString(16).padStart(2, "0")).join("")}`;
}

function luminance(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(color.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [light, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (darker + 0.05);
}

const BACKGROUNDS = {
  ...Object.fromEntries(["main", "surface", "raised", "overlay", "toast"].map((name) => [name, hex(name)])),
  // No ponto mais forte de cada brilho.
  "brilho do topo": overMain("iris-solid", /120% 70%.*--iris-solid\) (\d+)%/),
  "brilho do canto": overMain("color-signal", /70% 60%.*--color-signal\) (\d+)%/),
  "item ativo do menu": overMain("iris-solid", /--tenant-nav-active:.*--iris-solid\) (\d+)%/),
};

describe("paleta escura", () => {
  it.each(["fg", "fg-soft", "muted", "subtle", "color-iris", "color-signal", "color-success", "color-warn", "color-danger"])(
    "%s tem contraste AA em todos os fundos",
    (text) => {
      for (const [name, color] of Object.entries(BACKGROUNDS)) expect(contrast(hex(text), color), name).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(["iris-solid", "danger-solid"])("texto branco tem contraste AA sobre %s", (fill) => {
    expect(contrast("#ffffff", hex(fill))).toBeGreaterThanOrEqual(4.5);
  });

  it("cada superfície é mais clara que a de trás", () => {
    const steps = ["canvas", "main", "surface", "overlay", "raised", "toast"].map((s) => luminance(hex(s)));
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
  });
});

describe("telas com a paleta nova", () => {
  const props = {
    navItems: [], brandHref: "/inicio", brandSubtitle: "Clínica", footerLabel: "Clínica", userLabel: "Pessoa",
    signOutAction: async () => {}, onSignOut: () => {}, children: null,
  };
  const usesNewPalette = (pathname: string) => {
    route.current = pathname;
    return renderToStaticMarkup(createElement(TenantShell, props)).includes('data-paleta="nova"');
  };

  it("a moldura marca a tela migrada e só ela", () => {
    expect(["/inicio", "/inicio/qualquer", "/inicios", "/contatos"].map(usesNewPalette)).toEqual([true, true, false, false]);
  });
});

describe("papéis de cor no cn()", () => {
  it("substitui um papel pelo outro sem perder o tamanho do texto", () => {
    expect(cn("text-micro text-muted", "text-fg")).toBe("text-micro text-fg");
    expect(cn("text-micro text-iris-ink", "text-muted")).toBe("text-micro text-muted");
    expect(cn("border border-line bg-surface", "border-line-strong bg-raised")).toBe("border border-line-strong bg-raised");
  });

  it.each(["ghost", "outline"] as const)("a cor passada ao botão %s vale só no claro, inclusive no hover", (variant) => {
    const classes = cn(buttonVariants({ variant }), "text-danger").split(" ");
    expect(classes).toEqual(expect.arrayContaining(["text-danger", "panel:text-fg-soft", "panel:enabled:hover:text-fg"]));
    expect(classes.filter((c) => c.startsWith("enabled:hover:text-"))).toEqual([]);
  });
});
