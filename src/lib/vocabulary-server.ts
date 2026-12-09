import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { vocabularyOf } from "./vocabulary";

/** O nicho do perfil vale mais que o do cadastro. Uma leitura por requisição. */
export const tenantVocabulary = cache(async (tenantId: string) => {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { businessSegment: true, profile: { select: { niche: true } } },
  });
  return vocabularyOf(tenant?.profile?.niche ?? tenant?.businessSegment);
});
