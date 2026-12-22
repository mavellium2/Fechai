import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { listMunicipalities, lookupCep, type Municipality } from "@/lib/br-address";
import type { FormErrors, FormState } from "./signup-form";

/** Situação da busca por CEP — o que a tela mostra abaixo do campo. */
type CepStatus = "idle" | "loading" | "found" | "notfound" | "failed";

export const CEP_HINT: Record<CepStatus, string | undefined> = {
  idle: "Preenchemos o endereço pra você.",
  loading: "Buscando endereço…",
  found: undefined, // o endereço preenchido na tela já é o retorno visível
  notfound: "Não achamos esse CEP. Pode preencher o endereço à mão.",
  failed: "Busca indisponível agora. Pode preencher o endereço à mão.",
};

/** Busca do endereço pelo CEP e dos municípios pela UF, com o preenchimento do formulário. */
export function useSignupAddress(
  setForm: Dispatch<SetStateAction<FormState>>,
  setErrors: Dispatch<SetStateAction<FormErrors>>,
) {
  const [cepStatus, setCepStatus] = useState<CepStatus>("idle");
  const [cities, setCities] = useState<Municipality[]>([]);
  const [citiesLoading, setCitiesLoading] = useState(false);
  /**
   * Toda busca por CEP e por municípios recebe um número. Só a resposta do
   * número mais recente é aplicada: digitar dois CEPs em sequência dispara duas
   * requisições, e sem isso a mais lenta (a antiga) sobrescreveria a mais nova.
   */
  const cepRun = useRef(0);
  const cityRun = useRef(0);

  /**
   * Carrega os municípios de uma UF. Vazio (falha ou UF em branco) deixa a
   * cidade como campo de texto — o cadastro não trava porque o IBGE caiu.
   */
  const loadCities = useCallback(async (uf: string) => {
    const run = ++cityRun.current;
    if (!uf) {
      setCities([]);
      setCitiesLoading(false);
      return;
    }
    setCitiesLoading(true);
    const list = await listMunicipalities(uf);
    if (cityRun.current !== run) return; // outra UF foi escolhida no meio
    setCities(list);
    setCitiesLoading(false);
  }, []);

  /** UF escolhida à mão: troca a lista e limpa a cidade da UF anterior. */
  function selectState(uf: string) {
    setForm((f) => ({ ...f, state: uf, city: "" }));
    setErrors((e) => ({ ...e, state: undefined, city: undefined }));
    void loadCities(uf);
  }

  /**
   * Busca o endereço do CEP e preenche o resto. O retorno **não** é imposto:
   * todo campo continua editável, porque CEP de cidade inteira não traz
   * logradouro e endereço de verdade tem exceção que a base não conhece.
   */
  const fetchAddress = useCallback(
    async (cep: string) => {
      const run = ++cepRun.current;
      setCepStatus("loading");
      const found = await lookupCep(cep);
      if (cepRun.current !== run) return; // outro CEP foi digitado no meio

      if (!found) {
        // `lookupCep` devolve null tanto para CEP inexistente quanto para
        // serviço fora do ar; o texto muda, o caminho (digitar à mão) não.
        setCepStatus("notfound");
        return;
      }

      setForm((f) => ({
        ...f,
        street: found.street || f.street,
        neighborhood: found.neighborhood || f.neighborhood,
        city: found.city,
        state: found.state,
      }));
      setErrors((e) => ({ ...e, zipCode: undefined, city: undefined, state: undefined }));
      setCepStatus("found");
      // A lista de municípios da UF vem junto: se a pessoa corrigir a cidade
      // depois, o select já está pronto com as opções certas.
      void loadCities(found.state);
    },
    [loadCities, setForm, setErrors],
  );

  /** Mexeu no CEP: o resultado anterior não vale mais. */
  function resetCep() {
    if (cepStatus !== "idle") setCepStatus("idle");
  }

  return { cepStatus, cities, citiesLoading, selectState, fetchAddress, resetCep };
}
export type SignupAddress = ReturnType<typeof useSignupAddress>;
