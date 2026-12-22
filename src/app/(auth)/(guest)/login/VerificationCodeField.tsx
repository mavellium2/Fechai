import { useId } from "react";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export function VerificationCodeField() {
  const id = useId();

  return (
    <Field
      label="Código de verificação"
      htmlFor={id}
      hint="Informe os 6 dígitos do aplicativo autenticador ou um código de recuperação."
    >
      <Input
        {...fieldProps(id, { hint: true })}
        name="code"
        type="text"
        autoComplete="one-time-code"
        spellCheck={false}
        maxLength={64}
        required
        autoFocus
      />
    </Field>
  );
}
