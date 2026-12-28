import { allVariableDefinitions, type ConversationVariables as Values, type VariableDefinition } from "@/modules/crm/variable-definitions";

export function ConversationVariables({ definitions, values }: { definitions: VariableDefinition[]; values: Values }) {
  const rows = allVariableDefinitions(definitions);
  return <details className="rounded-control border border-line bg-soft">
    <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-fg-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris">
      Variáveis <span className="ml-1 text-xs text-subtle">({rows.length})</span>
    </summary>
    <dl className="max-h-[min(50vh,24rem)] overflow-y-auto border-t border-line px-3 py-1">
      {rows.map((row) => <div key={row.key} className="border-b border-line py-2 last:border-b-0">
        <dt className="font-mono text-xs text-iris">{`{{${row.key}}}`}</dt>
        <dd className="mt-0.5 break-words text-sm text-fg-soft">{values[row.key] || <span className="text-subtle">não informado</span>}</dd>
        <p className="mt-0.5 text-xs text-subtle">{row.description}</p>
      </div>)}
    </dl>
  </details>;
}
