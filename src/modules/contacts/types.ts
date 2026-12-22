/** Tipos que a equipe marca no contato. Paciente e lead saem da situação. */
export const CONTACT_TYPES = [
  { value: "influenciador", label: "Influenciador", plural: "Influenciadores" },
  { value: "parceiro", label: "Parceiro", plural: "Parceiros" },
  { value: "fornecedor", label: "Fornecedor", plural: "Fornecedores" },
] as const;

export const parseContactTypes = (values: unknown[]): string[] =>
  CONTACT_TYPES.map(({ value }) => value).filter((value) => values.includes(value));
