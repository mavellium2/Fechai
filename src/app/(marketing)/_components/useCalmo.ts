import { useMidia } from "./useMidia";

/**
 * A pessoa pediu menos movimento? O `useReducedMotion` do Motion já responde na primeira
 * renderização, e o HTML deixaria de bater com o que veio pronto.
 */
export const useCalmo = () => useMidia("(prefers-reduced-motion: reduce)");
