"use client";

import { Loader2, Power, PowerOff, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { ConfirmButton } from "@/components/confirm-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";

import { deleteStudentAction, setStudentActiveAction } from "../actions";

const sm = messages.students;

export function StudentStatusActions({
  studentId,
  isActive,
}: {
  studentId: string;
  isActive: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Badge variant={isActive ? "success" : "danger"} data-testid="student-status">
          {isActive ? sm.statusActive : sm.statusInactive}
        </Badge>
        <p className="text-muted-foreground text-sm">{isActive ? sm.activeNow : sm.inactiveNow}</p>
      </div>
      <div>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          data-testid={isActive ? "student-deactivate" : "student-activate"}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const res = await setStudentActiveAction({ studentId, active: !isActive });
              if (!res.ok) setError(res.error.message);
              else router.refresh();
            })
          }
        >
          {pending ? (
            <Loader2 className="animate-spin" aria-hidden />
          ) : isActive ? (
            <PowerOff aria-hidden />
          ) : (
            <Power aria-hidden />
          )}
          {isActive ? sm.deactivate : sm.activate}
        </Button>
        {error ? (
          <p className="text-destructive mt-2 text-sm" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className="flex flex-col gap-2 border-t pt-4">
        <p className="font-medium">{sm.deleteTitle}</p>
        <p className="text-muted-foreground text-sm">{sm.deleteHint}</p>
        <div>
          <ConfirmButton
            label={messages.common.delete}
            icon={<Trash2 aria-hidden />}
            testId="student-delete"
            onConfirm={async () => {
              const res = await deleteStudentAction({ studentId });
              if (!res.ok) return res.error.message;
              router.push("/teacher/students?saved=deleted");
              router.refresh();
              return null;
            }}
          />
        </div>
      </div>
    </div>
  );
}
