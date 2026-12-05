import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Tailwind klasslarini birlashtirish (shadcn/ui standarti). */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
