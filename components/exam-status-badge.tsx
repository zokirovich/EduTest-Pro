import { Badge } from "@/components/ui/badge";
import type { ExamStatus } from "@/lib/supabase/database.types";
import { messages } from "@/lib/i18n";

const VARIANT = {
  draft: "default",
  scheduled: "primary",
  active: "warning",
  completed: "success",
  archived: "outline",
} as const satisfies Record<ExamStatus, "default" | "primary" | "warning" | "success" | "outline">;

export function ExamStatusBadge({ status }: { status: ExamStatus }) {
  return (
    <Badge variant={VARIANT[status]} data-testid="exam-status">
      {messages.status.exam[status]}
    </Badge>
  );
}
