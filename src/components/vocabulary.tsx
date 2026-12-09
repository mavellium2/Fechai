"use client";

import { createContext, useContext } from "react";
import { DEFAULT_VOCABULARY, vocabularyOf, type Vocabulary } from "@/lib/vocabulary";

const Context = createContext<Vocabulary>(DEFAULT_VOCABULARY);

export function VocabularyProvider({ niche, children }: { niche: string | null | undefined; children: React.ReactNode }) {
  return <Context.Provider value={vocabularyOf(niche)}>{children}</Context.Provider>;
}

export const useVocabulary = () => useContext(Context);

/** A palavra no meio de um texto de Server Component. */
export function Term({ k }: { k: keyof Vocabulary }) {
  return <>{useVocabulary()[k]}</>;
}
