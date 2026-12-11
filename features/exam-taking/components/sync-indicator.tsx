"use client";

import { CloudCheck, Loader2, WifiOff } from "lucide-react";

import { messages, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import type { SyncState } from "./use-exam-sync";

const m = messages.examRoom;

export function SyncIndicator({ state, queueSize }: { state: SyncState; queueSize: number }) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="sync-indicator"
      data-state={state}
      className={cn(
        "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium",
        state === "offline" && "border-warning/40 bg-warning-soft",
        state === "syncing" && "border-primary/30 bg-accent text-accent-foreground",
        state === "saved" && "border-success/30 bg-success-soft text-success",
      )}
    >
      {state === "offline" ? (
        <WifiOff className="size-4" aria-hidden />
      ) : state === "syncing" ? (
        <Loader2 className="size-4 animate-spin" aria-hidden />
      ) : (
        <CloudCheck className="size-4" aria-hidden />
      )}
      <span>
        {state === "offline"
          ? m.syncOffline
          : state === "syncing"
            ? t("examRoom.syncSyncing", { n: queueSize })
            : m.syncSaved}
      </span>
    </div>
  );
}
