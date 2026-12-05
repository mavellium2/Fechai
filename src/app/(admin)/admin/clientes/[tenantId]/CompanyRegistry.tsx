"use client";

import { useId, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { onlyDigits } from "@/lib/br-lead";
import { companyDataLines, maskCnae, type Cnae, type CompanyData } from "@/modules/client-profile/fields";

/** CNAEs (o primeiro é o principal) e o que a Receita informa. Vêm do CNPJ; os CNAEs também se editam à mão. */
export function CompanyRegistry({ cnaes, companyData, onChange }: { cnaes: Cnae[]; companyData: CompanyData | null; onChange: (cnaes: Cnae[]) => void }) {
  const id = useId();
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const ready = onlyDigits(code).length === 7 && !cnaes.some((item) => item.code === onlyDigits(code));

  function add() {
    if (!ready) return;
    onChange([...cnaes, { code: onlyDigits(code), description: description.trim() }]);
    setCode("");
    setDescription("");
  }
  // Enter aqui adiciona o CNAE, não salva a seção.
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Enter") { event.preventDefault(); add(); }
  };

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3 border-t border-white/10 pt-4">
      <h3 id={`${id}-title`} className="text-sm font-semibold text-white">CNAEs e dados na Receita</h3>
      {cnaes.length ? (
        <ul className="divide-y divide-white/10 rounded-control border border-white/10">
          {cnaes.map((item, index) => (
            <li key={item.code} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="shrink-0 font-mono text-xs text-white/80">{maskCnae(item.code)}</span>
              <span className="min-w-0 flex-1 break-words text-white/90">{item.description || "Sem descrição"}</span>
              {index === 0 ? <span className="shrink-0 text-xs font-medium text-white">Principal</span>
                : <button type="button" onClick={() => onChange([item, ...cnaes.filter((other) => other !== item)])} className="shrink-0 cursor-pointer text-xs text-white/60 underline hover:text-white">Tornar principal</button>}
              <button type="button" aria-label={`Remover CNAE ${maskCnae(item.code)}`} onClick={() => onChange(cnaes.filter((other) => other !== item))} className="shrink-0 cursor-pointer rounded-control p-1 text-white/60 hover:bg-white/10 hover:text-white">
                <X size={14} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-white/60">Nenhum CNAE. Digite o CNPJ ou use “Buscar dados pelo CNPJ”.</p>}
      <div className="flex flex-wrap gap-2">
        <Input aria-label="Código do CNAE" inputMode="numeric" placeholder="0000-0/00" className="w-32" value={code} onChange={(event) => setCode(maskCnae(event.target.value))} onKeyDown={onKeyDown} />
        <Input aria-label="Descrição do CNAE" placeholder="Descrição (opcional)" maxLength={200} className="min-w-48 flex-1" value={description} onChange={(event) => setDescription(event.target.value)} onKeyDown={onKeyDown} />
        <Button type="button" size="sm" variant="outline" disabled={!ready} onClick={add}><Plus size={14} aria-hidden />Adicionar CNAE</Button>
      </div>
      {companyData && (
        <dl className="grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
          {companyDataLines(companyData).map(([label, value]) => (
            <div key={label}><dt className="text-xs text-white/55">{label}</dt><dd className="mt-1 break-words text-white">{value}</dd></div>
          ))}
        </dl>
      )}
    </section>
  );
}
