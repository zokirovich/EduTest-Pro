"use client";

import { Loader2, Play } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";
import { useHydrated } from "@/lib/use-hydrated";

import { startExamAction } from "../actions";

const m = messages.examRoom;

export function StartExamButton({ examId, resume }: { examId: string; resume: boolean }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-3" data-ready={hydrated ? "true" : "false"}>
      <Button
        type="button"
        size="lg"
        className="h-12 w-full text-base sm:w-auto"
        disabled={!hydrated || pending}
        data-testid="exam-start"
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const res = await startExamAction(examId);
            if (res.ok) router.push(`/exam/${res.data.attemptId}`);
            else setError(res.error.message);
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Play aria-hidden />}
        {pending ? m.starting : resume ? m.continue : m.start}
      </Button>
      {error ? (
        <Alert variant="destructive" data-testid="exam-start-error">
          {error}
        </Alert>
      ) : null}
    </div>
  );
}
