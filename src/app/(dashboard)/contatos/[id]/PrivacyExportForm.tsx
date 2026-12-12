import { Download } from "lucide-react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

const VERIFICATIONS = [
  { value: "titular", label: "Confirmei a identidade do titular." },
  { value: "representante", label: "Confirmei a identidade e os poderes do representante." },
] as const;

const ERRORS = {
  invalida: "Confirme quem solicitou os dados para gerar o arquivo.",
  indisponivel: "A exportação está indisponível. Tente novamente.",
  "arquivo-grande": "O histórico excede o limite do PDF. Baixe o JSON para obter a seleção completa.",
};

export function PrivacyExportForm({ contactId, error }: { contactId: string; error?: keyof typeof ERRORS }) {
  return (
    <form action={`/api/contatos/${encodeURIComponent(contactId)}/privacidade/exportar`} method="post" className="max-w-prose space-y-4">
      <p className="text-sm text-white/70">
        Revise o arquivo antes da entrega. As mensagens podem citar outras pessoas. Remova dados de terceiros quando necessário e entregue por um canal seguro.
      </p>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium text-white">Como a clínica verificou a solicitação?</legend>
        {VERIFICATIONS.map(({ value, label }) => (
          <label key={value} className="flex items-start gap-2 text-sm text-white/85">
            <input type="radio" name="identityVerification" value={value} required className="mt-1 size-4 shrink-0 accent-iris" />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      <FormFeedback error={error ? ERRORS[error] : undefined} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="action" name="format" value="json"><Download size={16} aria-hidden />Baixar JSON</Button>
        <Button type="submit" variant="outline" name="format" value="pdf"><Download size={16} aria-hidden />Baixar PDF</Button>
      </div>
    </form>
  );
}
