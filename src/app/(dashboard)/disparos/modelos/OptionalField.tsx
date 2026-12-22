import { X } from "lucide-react";

/** Parte da mensagem que pode ser retirada (topo, rodapé). */
export function OptionalField({
  id,
  label,
  onRemove,
  error,
  children,
}: {
  id: string;
  label: string;
  onRemove: () => void;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-sm text-white/80">
          {label} <span className="text-white/45">(opcional)</span>
        </label>
        <button
          type="button"
          onClick={onRemove}
          className="inline-flex items-center gap-1 rounded-control text-xs text-white/55 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
          aria-label={`Remover ${label.toLowerCase()}`}
        >
          <X size={12} aria-hidden />
          Remover
        </button>
      </div>
      <div className="mt-2">{children}</div>
      {error && <p className="mt-1 text-sm text-danger">{error}</p>}
    </div>
  );
}
