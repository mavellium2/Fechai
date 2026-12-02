import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SelectMenu, type SelectMenuOption } from "@/components/ui/select-menu";

type Props<Key extends string> = {
  open: boolean;
  title: string;
  placeholder: string;
  fields: readonly { key: Key; label: string; options: SelectMenuOption[] }[];
  selected: Record<Key, string[]>;
  labels: Record<string, Record<string, string>>;
  onClose: () => void;
  onClear: () => void;
  onApply: () => void;
  onRemove: (key: Key, value: string) => void;
  onChange: (key: Key, values: string[]) => void;
};

export function FilterSelectionDialog<Key extends string>({
  open, title, placeholder, fields, selected, labels, onClose, onClear, onApply, onRemove, onChange,
}: Props<Key>) {
  const count = fields.reduce((total, field) => total + selected[field.key].length, 0);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description="Dentro de um campo, vale qualquer um dos marcados. Entre campos, todos."
      size="wide"
    >
      <div className="space-y-6">
        {fields.map(({ key, label, options }) => {
          const chosen = selected[key];
          return (
            <div key={key}>
              <p className="mb-2 text-sm font-medium text-white/85">{label}</p>
              {chosen.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {chosen.map((value) => {
                    const optionLabel = labels[key][value] ?? value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => onRemove(key, value)}
                        aria-label={`Remover ${optionLabel} de ${label}`}
                        className="inline-flex items-center gap-1.5 rounded-full border border-iris/40 bg-iris/15 py-1 pl-3 pr-2 text-sm text-white transition-colors hover:border-iris/60 hover:bg-iris/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
                      >
                        {optionLabel}
                        <X size={13} aria-hidden className="text-white/60" />
                      </button>
                    );
                  })}
                </div>
              )}
              <SelectMenu
                multiple
                label={label}
                value={chosen}
                onChange={(next) => onChange(key, next)}
                placeholder={placeholder}
                options={options}
              />
            </div>
          );
        })}

        <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-5">
          <Button variant="ghost" size="sm" disabled={count === 0} onClick={onClear}>
            Limpar
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button onClick={onApply}>
              Aplicar{count > 0 ? ` (${count})` : ""}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
