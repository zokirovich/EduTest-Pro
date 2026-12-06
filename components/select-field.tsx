import * as React from "react";

import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";

type Props = React.ComponentProps<typeof NativeSelect> & {
  name: string;
  label: string;
  hint?: string;
  errors?: string[];
};

/** Label + select + yordamchi matn + maydon xatolari (FormField bilan bir xil tuzilma). */
export function SelectField({ name, label, hint, errors, id, children, ...props }: Props) {
  const selectId = id ?? `f-${name}`;
  const hintId = hint ? `${selectId}-hint` : undefined;
  const errorId = errors?.length ? `${selectId}-error` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={selectId}>{label}</Label>
      <NativeSelect
        id={selectId}
        name={name}
        aria-invalid={errors?.length ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(" ") || undefined}
        {...props}
      >
        {children}
      </NativeSelect>
      {hint ? (
        <p id={hintId} className="text-muted-foreground text-xs">
          {hint}
        </p>
      ) : null}
      {errorId ? (
        <p id={errorId} className="text-destructive text-xs">
          {errors?.join(" ")}
        </p>
      ) : null}
    </div>
  );
}
