/**
 * Ritmo da importação em segundo plano. O Clinicorp limita as chamadas por
 * conta, e o agente precisa da mesma cota para consultar horários: a importação
 * não tem pressa e fica bem abaixo do que já estourou (cerca de 700 em minutos).
 */
export const IMPORT_CALLS_PER_HOUR = 120;
/** Recusa por excesso de chamadas: a cota parece ser de horas. */
const LIMIT_PAUSE_MS = 6 * 3_600_000;
const FAILURE_PAUSE_MS = 3_600_000;
const CALL_GAP_MS = 1_000;

/** Quanto esperar depois de `calls` chamadas para respeitar o ritmo por hora. */
export const cooldownMs = (calls: number) => Math.ceil((calls * 3_600_000) / IMPORT_CALLS_PER_HOUR);

export const failurePauseMs = (error: string) => (/\b429\b|rate limit/i.test(error) ? LIMIT_PAUSE_MS : FAILURE_PAUSE_MS);

/** Respiro entre chamadas seguidas, para não chegar em rajada. */
export const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, CALL_GAP_MS));
