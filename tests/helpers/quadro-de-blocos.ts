import { CAMPOS, filma, type Quadro } from "@/app/(marketing)/_components/blocos/blocos";
import { naTela } from "@/app/(marketing)/_components/blocos/camera";

/** Onde começam e terminam os blocos na largura do canvas, de 0 a 1. */
export function ladosDe({ blocos, total, vista }: Quadro, proporcao: number) {
  const camera = filma(vista(proporcao), proporcao);
  const cantos = Array.from({ length: total }, (_, i) => blocos.subarray(i * CAMPOS, (i + 1) * CAMPOS)).flatMap(
    ([x, y, z, largura, altura, fundo]) =>
      [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => naTela(camera, [x + a * largura, y + b * altura, z + c * fundo])[0]))),
  );
  return [Math.min(...cantos), Math.max(...cantos)];
}
