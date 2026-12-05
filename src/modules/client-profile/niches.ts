/**
 * Opções que mudam por nicho. Nicho novo é só uma entrada aqui.
 * Importável por client component (sem Prisma).
 */
export const NICHES = {
  odontologia: {
    label: "Odontologia",
    professionalLabel: "Dentistas",
    usesServiceModel: true,
    specialties: [
      { value: "clinica_geral", label: "Clínica geral" },
      { value: "implante", label: "Implante" },
      { value: "ortodontia", label: "Ortodontia" },
      { value: "estetica", label: "Estética" },
      { value: "endodontia", label: "Endodontia" },
      { value: "periodontia", label: "Periodontia" },
      { value: "protese", label: "Prótese" },
      { value: "odontopediatria", label: "Odontopediatria" },
      { value: "harmonizacao", label: "Harmonização" },
    ],
  },
  imobiliaria: {
    label: "Imobiliária",
    professionalLabel: "Corretores",
    usesServiceModel: false,
    specialties: [
      { value: "venda", label: "Venda" },
      { value: "locacao", label: "Locação" },
      { value: "lancamentos", label: "Lançamentos" },
      { value: "administracao", label: "Administração" },
    ],
  },
  outro: { label: "Outro", professionalLabel: "Profissionais", usesServiceModel: false, specialties: [] },
} as const satisfies Record<string, NicheConfig>;

type NicheConfig = {
  label: string;
  professionalLabel: string;
  usesServiceModel: boolean;
  specialties: readonly { value: string; label: string }[];
};

export type NicheKey = keyof typeof NICHES;

export const NICHE_OPTIONS = Object.entries(NICHES).map(([value, config]) => ({ value, label: config.label }));

export function nicheOf(value: string | null | undefined): NicheConfig | null {
  return value && Object.hasOwn(NICHES, value) ? NICHES[value as NicheKey] : null;
}
