/**
 * Escolha de unidade do WhatsApp (SEG-07). Lógica pura, sem banco: a tela só
 * entrega as unidades e o `?unidade=` recebido.
 */

type UnitLike = { id: string };

/** Unidade pedida na URL; id desconhecido (URL editável) cai na principal (a primeira). */
export function resolveUnit<U extends UnitLike>(units: U[], requested?: string | null): U | undefined {
  return units.find((u) => u.id === requested) ?? units[0];
}

/** Linha sem unidade (de antes das unidades) é da principal. */
export function instancesOfUnit<I extends { unitId: string | null }>(
  instances: I[],
  units: UnitLike[],
  unitId: string | undefined,
): I[] {
  return instances.filter((i) => (i.unitId ?? units[0]?.id) === unitId);
}

/** Link do seletor: a principal usa a URL limpa. */
export function whatsappUnitHref(units: UnitLike[], id: string): string {
  return id === units[0]?.id ? "/integracoes/whatsapp" : `/integracoes/whatsapp?unidade=${id}`;
}

/** Link do seletor da API oficial da Meta: a principal usa a URL limpa. */
export function metaUnitHref(units: UnitLike[], id: string): string {
  return id === units[0]?.id ? "/integracoes/whatsapp-oficial" : `/integracoes/whatsapp-oficial?unidade=${id}`;
}

/** Link do seletor do Instagram: a principal usa a URL limpa. */
export function instagramUnitHref(units: UnitLike[], id: string): string {
  return id === units[0]?.id ? "/integracoes/instagram" : `/integracoes/instagram?unidade=${id}`;
}

/** O seletor só existe com mais de uma unidade. */
export function showUnitSwitcher(units: UnitLike[]): boolean {
  return units.length > 1;
}
