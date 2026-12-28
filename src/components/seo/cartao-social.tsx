import { ImageResponse } from "next/og";

/**
 * Imagem de compartilhamento (Open Graph / Twitter) das páginas públicas, gerada no build.
 *
 * Vale para SEO indiretamente: link com card visual tem CTR muito maior no
 * WhatsApp/LinkedIn, e tráfego + engajamento realimentam o ranqueamento.
 * Usa as cores da marca direto (ink/signal) — o runtime de OG não enxerga o
 * Tailwind nem as CSS custom properties do @theme.
 */

export const TAMANHO_DO_CARTAO = { width: 1200, height: 630 };

type Cartao = {
  /** A cena 3D da página, em PNG e base64: o gerador não lê WebP. */
  cena: { png: string; largura: number; altura: number; direita: number; topo: number };
  titulo: readonly string[];
  texto: string;
  rodape: string;
};

export function cartaoSocial({ cena, titulo, texto, rodape }: Cartao) {
  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#14171F",
          padding: "72px",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- aqui não existe next/image */}
        <img
          alt=""
          src={`data:image/png;base64,${cena.png}`}
          width={cena.largura}
          height={cena.altura}
          style={{ position: "absolute", right: cena.direita, top: cena.topo }}
        />

        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#FF6B4A" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6 9 17l-5-5" />
          </svg>
          {/* Satori exige display explícito em qualquer div com >1 filho. */}
          <div
            style={{
              display: "flex",
              fontSize: 34,
              fontWeight: 700,
              color: "white",
              letterSpacing: "-0.02em",
            }}
          >
            fechai<span style={{ color: "#FF6B4A" }}>.</span>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              fontSize: 76,
              fontWeight: 700,
              color: "white",
              lineHeight: 1.04,
              letterSpacing: "-0.035em",
            }}
          >
            {titulo.map((linha) => (
              <span key={linha}>{linha}</span>
            ))}
          </div>
          <div
            style={{
              display: "flex",
              marginTop: 28,
              fontSize: 30,
              color: "rgba(255,255,255,0.7)",
              maxWidth: 560,
              lineHeight: 1.4,
            }}
          >
            {texto}
          </div>
        </div>

        <div style={{ display: "flex", fontSize: 26, color: "rgba(255,255,255,0.6)" }}>{rodape}</div>
      </div>
    ),
    TAMANHO_DO_CARTAO,
  );
}
