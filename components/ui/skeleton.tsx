import { cn } from "@/lib/utils";

/** Yuklanish joy egallovchisi. Ekran o'quvchilar uchun yashirilgan (aria-hidden). */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden
      className={cn("bg-muted animate-pulse rounded-md", className)}
      {...props}
    />
  );
}

export { Skeleton };
