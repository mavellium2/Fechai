import type { CSSProperties } from "react";
import { motion, useMotionTemplate, useSpring, useTransform, type MotionValue } from "motion/react";
import { FACES } from "./faces";
import { GRAUS_POR_FACE, patamar } from "./geometria";
import type { Segmento } from "./segmentos";

/**
 * Prisma de seis faces girado pela rolagem: um momento por face. O recuo de um raio
 * deixa a face da frente exatamente no plano da tela, sem borrar o texto.
 */
export function Tambor({
  posicao,
  ativo,
  segmento,
}: {
  posicao: MotionValue<number>;
  ativo: number;
  segmento: Segmento;
}) {
  const alvo = useTransform(posicao, (x) => patamar(x) * GRAUS_POR_FACE);
  const giro = useSpring(alvo, { stiffness: 170, damping: 26, mass: 0.6 });
  const transform = useMotionTemplate`translateZ(calc(var(--raio) * -1)) rotateX(${giro}deg)`;

  return (
    <div className="jornada-cena">
      <motion.div className="jornada-tambor" style={{ transform }}>
        {FACES.map((Face, i) => (
          <div key={i} className="jornada-face" data-ativo={i === ativo} style={{ "--i": i } as CSSProperties}>
            <Face s={segmento} />
          </div>
        ))}
      </motion.div>
    </div>
  );
}
