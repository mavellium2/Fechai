import { useId } from "react";
import { motion } from "motion/react";
import { Building2, Check, KeyRound, MapPin, Store } from "lucide-react";
import { Input } from "@/components/ui/input";
import { OTHER_DETAIL_MAX } from "@/lib/br-lead";
import type { Municipality } from "@/lib/br-address";
import { cn } from "@/lib/utils";
import { LabeledField, SelectField } from "../../_components/fields";
import type { StepNumber } from "./signup-form";

export const STEPS = [
  { n: 1, label: "Acesso", icon: KeyRound, title: "Comece pelo acesso", subtitle: "É com esses dados que você entra no painel." },
  { n: 2, label: "Empresa", icon: Building2, title: "Dados da empresa", subtitle: "O fechai é para empresas — precisamos do CNPJ." },
  { n: 3, label: "Negócio", icon: Store, title: "Sobre o seu negócio", subtitle: "Ajuda a gente a preparar o agente pro seu contexto." },
] as const;

export function Stepper({ step }: { step: StepNumber }) {
  const progress = (step / STEPS.length) * 100;

  return (
    <nav aria-label="Progresso do cadastro" className="mt-6">
      <div className="flex items-baseline justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-neutral">
          passo {step} de {STEPS.length}
        </p>
        <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-neutral">
          {Math.round(progress)}%
        </p>
      </div>

      <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-neutral/15">
        <motion.div
          className="h-full rounded-full bg-signal"
          initial={false}
          animate={{ width: `${progress}%` }}
          transition={{ duration: 0.35, ease: "easeOut" }}
        />
      </div>

      <ol className="mt-3 flex items-center gap-4">
        {STEPS.map((s) => {
          const done = s.n < step;
          const active = s.n === step;
          return (
            <li
              key={s.n}
              aria-current={active ? "step" : undefined}
              className={cn(
                "flex items-center gap-1.5 text-sm transition-colors",
                active ? "font-medium text-ink" : done ? "text-neutral" : "text-neutral/60",
              )}
            >
              <span
                className={cn(
                  "flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] transition-colors",
                  done && "bg-success text-white",
                  active && "bg-signal text-white",
                  !done && !active && "border border-neutral/30",
                )}
              >
                {done ? <Check size={11} strokeWidth={3} aria-hidden /> : s.n}
              </span>
              {s.label}
              {done && <span className="sr-only"> — concluído</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Campo de texto simples do formulário — a casca repetida do passo 3. */
export function TextField({
  label,
  name,
  value,
  onChange,
  placeholder,
  autoComplete,
  optional,
  error,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  optional?: boolean;
  error?: string;
}) {
  const id = useId();
  return (
    <LabeledField label={label} htmlFor={id} error={error} optional={optional}>
      <Input
        id={id}
        name={name}
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        required={!optional}
        aria-invalid={Boolean(error)}
        className={cn(error && "border-danger focus-visible:ring-danger")}
      />
    </LabeledField>
  );
}

/** Explicação do estado do campo de cidade — vai na bolinha ao lado do rótulo. */
const CITY_ABOUT = "A lista de municípios vem do estado: escolha a UF e as cidades aparecem aqui.";

/**
 * Cidade: um `<select>` com os municípios da UF escolhida.
 *
 * Sem UF o campo fica **desabilitado**, não escondido nem com um aviso fixo
 * embaixo: desabilitado já diz "ainda não é a sua vez" sem ocupar uma linha de
 * texto que some depois de ser lida uma vez. O porquê vai para a bolinha ao
 * lado do rótulo (`about`), que abre no hover, no clique e pelo teclado — quem
 * usa toque também alcança.
 *
 * Cai para campo de texto quando há UF mas não há lista (IBGE fora do ar). Um
 * select vazio seria um beco sem saída; digitar é pior que escolher, mas é
 * melhor que não conseguir terminar o cadastro.
 */
export function CityField({
  value,
  onChange,
  state,
  cities,
  loading,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  state: string;
  cities: Municipality[];
  loading: boolean;
  error?: string;
}) {
  const id = useId();

  // Sem UF ou carregando: o mesmo select, desabilitado. Manter o controle (em
  // vez de trocar por outro) evita o campo saltar de tipo no meio do caminho.
  if (!state || loading) {
    return (
      <SelectField
        label="Cidade"
        name="city"
        icon={MapPin}
        options={[]}
        value=""
        onChange={onChange}
        placeholder={loading ? "Carregando municípios…" : "Selecione a UF primeiro"}
        disabled
        about={CITY_ABOUT}
      />
    );
  }

  if (cities.length === 0) {
    return (
      <LabeledField label="Cidade" htmlFor={id} error={error}>
        <div className="relative">
          <MapPin
            size={16}
            className="pointer-events-none absolute inset-y-0 left-3 my-auto text-neutral"
            aria-hidden
          />
          <Input
            id={id}
            name="city"
            value={value}
            onChange={(e) => onChange(e.currentTarget.value)}
            placeholder="Ex: São Paulo"
            autoComplete="address-level2"
            required
            aria-invalid={Boolean(error)}
            className={cn("pl-10", error && "border-danger focus-visible:ring-danger")}
          />
        </div>
      </LabeledField>
    );
  }

  return (
    <SelectField
      label="Cidade"
      name="city"
      icon={MapPin}
      options={cities}
      value={value}
      onChange={onChange}
      placeholder="Selecione a cidade"
      about={CITY_ABOUT}
      error={error}
    />
  );
}

/**
 * Campo de texto que aparece depois de escolher "Outro".
 *
 * Entra com animação de altura para a lista abaixo não saltar — e sem ela
 * quando `prefers-reduced-motion` está ligado.
 */
export function OtherDetail({
  label,
  name,
  value,
  onChange,
  placeholder,
  error,
  reduced,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string;
  reduced: boolean | null;
}) {
  const id = useId();
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      // `overflow-hidden` é o que faz a altura animar sem a lista de baixo
      // saltar — mas ele também corta o anel de foco, que é desenhado PARA
      // FORA da borda. O padding devolve o espaço do anel e a margem negativa
      // tira esse espaço do fluxo, então o campo continua alinhado com os
      // outros. Sem o par, ou o foco aparece cortado ou o campo entra torto.
      //
      // O `pb-1` existe porque o input é o último filho: sem ele, a borda de
      // baixo do anel encosta no corte do `overflow`. Ele NÃO é compensado por
      // `-mb`, ao contrário do eixo horizontal — a margem negativa comia 4px
      // do `space-y-4` do passo e colava este campo no bloco seguinte, que é o
      // que se via na tela. 4px a mais de altura aqui não desalinham nada.
      className="-mx-1 overflow-hidden px-1 pb-1"
    >
      <LabeledField label={label} htmlFor={id} error={error}>
        <Input
          id={id}
          name={name}
          value={value}
          onChange={(e) => onChange(e.currentTarget.value)}
          placeholder={placeholder}
          maxLength={OTHER_DETAIL_MAX}
          required
          autoFocus
          aria-invalid={Boolean(error)}
          className={cn(error && "border-danger focus-visible:ring-danger")}
        />
      </LabeledField>
    </motion.div>
  );
}

/** Confirmação visual de que as duas senhas batem — some enquanto está vazio. */
export function PasswordMatch({ password, confirm }: { password: string; confirm: string }) {
  if (!password || !confirm) return null;
  const ok = password === confirm;
  return (
    <p
      aria-live="polite"
      className={cn("flex items-center gap-1.5 text-sm", ok ? "text-success" : "text-neutral")}
    >
      {ok ? (
        <>
          <Check size={14} strokeWidth={3} aria-hidden />
          As senhas conferem.
        </>
      ) : (
        "As senhas ainda não são iguais."
      )}
    </p>
  );
}

/**
 * Cartão de seleção múltipla dos papéis.
 *
 * É um `<input type="checkbox">` de verdade sob o `<label>` — teclado e
 * leitor de tela funcionam sem código extra. Não usa `RadioCards` porque lá as
 * opções são mutuamente exclusivas, e aqui marcar as duas é justamente o
 * caminho que o produto quer.
 */
export function RoleCard({
  icon: Icon,
  titulo,
  desc,
  checked,
  onToggle,
}: {
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
  titulo: string;
  desc: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <label
      className={cn(
        "group relative flex cursor-pointer gap-3 rounded-control border p-3 text-sm transition-all",
        "focus-within:ring-2 focus-within:ring-iris focus-within:ring-offset-2",
        checked ? "border-iris bg-iris/5" : "border-ink/15 hover:border-ink/30",
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        className="sr-only"
      />
      <span
        aria-hidden
        className={cn(
          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border transition-colors",
          checked ? "border-iris bg-iris text-white" : "border-ink/25",
        )}
      >
        {checked && <Check size={11} strokeWidth={3} />}
      </span>
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 font-medium text-ink">
          <Icon size={14} className={checked ? "text-iris" : "text-neutral"} />
          {titulo}
        </span>
        <span className="mt-0.5 block text-xs leading-relaxed text-neutral">{desc}</span>
      </span>
    </label>
  );
}
