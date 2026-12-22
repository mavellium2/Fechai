import Link from "next/link";
import { ArrowLeft, Check, ChevronDown, Clock, PlayCircle } from "lucide-react";
import { EmailConfirmationNotice } from "@/components/auth/EmailConfirmationNotice";
import { pendingEmailOwner } from "@/modules/auth/email-verification";
import { INTEGRATION_GUIDES, type GuideId } from "@/modules/integrations/guides";
import { GUIDE_HREF } from "@/modules/integrations/routes";
import { GuideIcon } from "./GuideIcon";

/**
 * Moldura comum das sub-rotas de /integracoes, no estilo da página de um plugin:
 * link de volta ao diretório, cabeçalho com o logotipo, o que é a integração,
 * como conectar (e o vídeo, quando houver) e, abaixo, a configuração de verdade.
 * Cada tela cuida só do seu conteúdo e dos seus dados.
 */
export async function IntegrationShell({
  tenantId,
  impersonating,
  guide: guideId,
  status,
  connected = false,
  aside: asideTop,
  hideAbout = false,
  hideDetails = false,
  children,
}: {
  tenantId: string;
  impersonating?: boolean;
  guide: GuideId;
  /** Estado da conexão, mostrado à direita do nome (um só lugar para dizer se está conectado). */
  status?: React.ReactNode;
  /** Conectado: o guia "Sobre" começa recolhido, porque já foi lido. */
  connected?: boolean;
  /** Cartões da coluna lateral, acima dos detalhes (ex.: regras do atendimento). */
  aside?: React.ReactNode;
  /** Esconde o bloco recolhível "Sobre esta integração" (a tela já se explica sozinha). */
  hideAbout?: boolean;
  /** Esconde o cartão "Detalhes" (tempo, requisitos, segurança), por exemplo depois de conectar. */
  hideDetails?: boolean;
  children: React.ReactNode;
}) {
  const unconfirmed = impersonating ? null : await pendingEmailOwner(tenantId);
  const guide = INTEGRATION_GUIDES[guideId];
  return (
    <div className="w-full space-y-8">
      <Link
        href="/integracoes"
        className="inline-flex items-center gap-1.5 rounded-control text-sm text-white/65 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
      >
        <ArrowLeft size={16} aria-hidden />
        Integrações
      </Link>

      <header className="flex flex-wrap items-center gap-4">
        <span aria-hidden className="flex size-16 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.06]">
          <GuideIcon id={guideId} size={30} />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-2xl font-semibold text-white">{guide.name}</h1>
          <p className="mt-0.5 text-sm text-white/70">{guide.tagline}</p>
        </div>
        {status && <div className="shrink-0">{status}</div>}
      </header>

      {unconfirmed && <EmailConfirmationNotice email={unconfirmed.email} />}

      {/* A configuração vem primeiro: quem abre a página quer conectar ou conferir.
          O guia e os detalhes ficam ao lado e abaixo, para quem precisa deles. */}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="min-w-0 space-y-6">
          {children}

          {!hideAbout && <details open={!connected} className="group rounded-2xl border border-white/10 bg-white/[0.03]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-5 py-4 font-display text-base font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris [&::-webkit-details-marker]:hidden">
              Sobre esta integração
              <ChevronDown size={18} aria-hidden className="text-white/60 transition-transform group-open:rotate-180" />
            </summary>
            <div className="space-y-6 border-t border-white/10 px-5 pb-5 pt-4">
              <div className="space-y-3">
                {guide.about.map((paragraph) => (
                  <p key={paragraph} className="text-sm leading-relaxed text-white/80">{paragraph}</p>
                ))}
                <ul className="space-y-1.5 pt-1">
                  {guide.does.map((item) => (
                    <li key={item} className="flex items-start gap-2 text-sm text-white/75">
                      <Check size={16} aria-hidden className="mt-0.5 shrink-0 text-success" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>

              {(guide.steps.length > 0 || guide.videoUrl) && (
                <section aria-labelledby="como-conectar" className="space-y-4">
                  <h2 id="como-conectar" className="font-display text-base font-semibold text-white">Como conectar</h2>
                  {guide.videoUrl && (
                    <a
                      href={guide.videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 transition-colors hover:border-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
                    >
                      <PlayCircle size={28} aria-hidden className="shrink-0 text-iris" />
                      <span>
                        <span className="block text-sm font-medium text-white">Assistir ao tutorial</span>
                        <span className="block text-xs text-white/70">Veja o passo a passo em vídeo</span>
                      </span>
                    </a>
                  )}
                  <ol className="space-y-3">
                    {guide.steps.map((step, index) => (
                      <li key={step.title} className="flex gap-3">
                        <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full border border-white/20 text-xs font-medium text-white/80">
                          {index + 1}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-white">{step.title}</span>
                          <span className="block text-sm text-white/70">{step.text}</span>
                        </span>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </div>
          </details>}
        </div>

        <div className="space-y-6 lg:sticky lg:top-6">
          {asideTop}
          {!hideDetails && <aside aria-label="Detalhes" className="space-y-5 rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-sm">
            <Detail label="Tempo para conectar">
              <span className="inline-flex items-center gap-1.5 text-white/85"><Clock size={14} aria-hidden />{guide.time}</span>
            </Detail>
            <Detail label="O que você precisa">
              <ul className="space-y-1.5 text-white/85">
                {guide.requirements.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </Detail>
            <Detail label="Segurança e acesso">
              <p className="text-white/85">{guide.security}</p>
            </Detail>
          </aside>}
        </div>
      </div>

      {guide.related.length > 0 && (
        <section aria-labelledby="relacionadas" className="space-y-4 border-t border-white/10 pt-8">
          <h2 id="relacionadas" className="font-display text-lg font-semibold text-white">Integrações relacionadas</h2>
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {guide.related.map((id) => (
              <li key={id}>
                <Link
                  href={GUIDE_HREF[id]}
                  className="flex h-full items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 transition-colors hover:border-white/25 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
                >
                  <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.06]">
                    <GuideIcon id={id} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-white">{INTEGRATION_GUIDES[id].name}</span>
                    <span className="mt-0.5 line-clamp-2 block text-xs text-white/60">{INTEGRATION_GUIDES[id].tagline}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <h3 className="text-xs font-medium uppercase tracking-wide text-white/60">{label}</h3>
      {children}
    </div>
  );
}
