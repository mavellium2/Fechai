import { turnstileSiteKey } from "@/lib/turnstile";
import { readDraft } from "@/modules/signup/draft";
import type { DraftForm } from "@/modules/signup/draft-form";
import { CadastroForm } from "./CadastroForm";

/**
 * Server Component para ler a chave do Turnstile em execução e, no link do
 * follow-up (`?retomar=`), o cadastro que ficou pela metade.
 */
export default async function CadastroPage({ searchParams }: { searchParams: Promise<{ retomar?: string }> }) {
  const { retomar } = await searchParams;
  const draft = typeof retomar === "string" ? await readDraft(retomar) : null;
  const saved = draft?.data as { form: DraftForm; step: number } | undefined;
  return <CadastroForm turnstileSiteKey={turnstileSiteKey()} resumed={saved ? { ...saved, token: retomar } : null} />;
}
