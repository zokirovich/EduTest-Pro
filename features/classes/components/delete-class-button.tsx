"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";

import { ConfirmButton } from "@/components/confirm-button";
import { messages } from "@/lib/i18n";

import { deleteClassAction } from "../actions";

export function DeleteClassButton({ classId }: { classId: string }) {
  const router = useRouter();
  return (
    <ConfirmButton
      label={messages.common.delete}
      icon={<Trash2 aria-hidden />}
      testId="class-delete"
      onConfirm={async () => {
        const res = await deleteClassAction({ classId });
        if (!res.ok) return res.error.message;
        router.push("/teacher/classes?saved=deleted");
        router.refresh();
        return null;
      }}
    />
  );
}
