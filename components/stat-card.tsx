import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

const TONES = {
  primary: "bg-secondary text-secondary-foreground",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-destructive-soft text-destructive",
  muted: "bg-muted text-muted-foreground",
} as const;

/** Dashboard statistika kartasi. */
export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "primary",
  testId,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: LucideIcon;
  tone?: keyof typeof TONES;
  testId?: string;
}) {
  return (
    <div
      className="bg-card flex items-start gap-3 rounded-xl border p-4 shadow-xs transition-shadow hover:shadow-md"
      data-testid={testId}
    >
      <div
        className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg", TONES[tone])}
      >
        <Icon className="size-5" aria-hidden />
      </div>
      <div className="min-w-0">
        <p className="text-muted-foreground truncate text-sm">{label}</p>
        <p
          className="text-2xl font-semibold tracking-tight tabular-nums"
          data-testid={testId ? `${testId}-value` : undefined}
        >
          {value}
        </p>
        {hint ? <p className="text-muted-foreground truncate text-xs">{hint}</p> : null}
      </div>
    </div>
  );
}
