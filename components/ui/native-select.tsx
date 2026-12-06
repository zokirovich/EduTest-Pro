import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Brauzerning o'z <select> elementi (Input bilan bir xil ko'rinishda).
 * Mobil qurilmalarda tizim tanlovchisi ochiladi, klaviatura va ekran o'quvchilar bilan to'liq ishlaydi.
 */
function NativeSelect({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      data-slot="select"
      className={cn(
        "border-input bg-card flex h-10 w-full min-w-0 rounded-md border px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none disabled:pointer-events-none disabled:opacity-50 md:text-sm",
        "focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]",
        "aria-invalid:border-destructive aria-invalid:ring-destructive/20",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export { NativeSelect };
