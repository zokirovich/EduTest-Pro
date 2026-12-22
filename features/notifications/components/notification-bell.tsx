"use client";

import { Bell, CheckCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { messages, t } from "@/lib/i18n";
import { formatDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";

import { markNotificationsReadAction } from "../actions";
import { safeLink } from "../lib/link";
import type { NotificationItem } from "../schemas";

const nm = messages.notifications;

/** Yuqori paneldagi qo'ng'iroqcha: o'qilmaganlar soni, ro'yxat, "o'qildi" belgisi. */
export function NotificationBell({ items, unread }: { items: NotificationItem[]; unread: number }) {
  const [open, setOpen] = useState(false);
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(new Set());
  const [allRead, setAllRead] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  const isRead = (n: NotificationItem) => allRead || n.read_at !== null || readIds.has(n.id);
  const localUnread = allRead
    ? 0
    : Math.max(0, unread - items.filter((n) => n.read_at === null && readIds.has(n.id)).length);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const markOne = useCallback((id: string) => {
    setReadIds((prev) => new Set(prev).add(id));
    void markNotificationsReadAction([id]);
  }, []);

  const markAll = () => {
    setAllRead(true);
    startTransition(async () => {
      await markNotificationsReadAction();
      router.refresh();
    });
  };

  return (
    <div className="relative" ref={rootRef}>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={
          localUnread > 0
            ? `${nm.open} (${t("notifications.unread", { n: localUnread })})`
            : nm.open
        }
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        data-testid="notifications-button"
        className="relative"
      >
        <Bell aria-hidden />
        {localUnread > 0 ? (
          <span
            className="bg-destructive absolute -top-0.5 -right-0.5 flex min-w-4.5 items-center justify-center rounded-full px-1 text-[10px] leading-4.5 font-semibold text-white dark:text-slate-950"
            data-testid="notifications-count"
          >
            {localUnread > 9 ? "9+" : localUnread}
          </span>
        ) : null}
      </Button>
      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label={nm.title}
          className="bg-card text-card-foreground absolute right-0 z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border shadow-lg"
          data-testid="notifications-panel"
        >
          <div className="flex items-center justify-between gap-2 border-b px-4 py-2.5">
            <p className="text-sm font-semibold">{nm.title}</p>
            {localUnread > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={markAll}
                disabled={pending}
                data-testid="notifications-mark-all"
              >
                <CheckCheck aria-hidden />
                {nm.markAll}
              </Button>
            ) : null}
          </div>
          {items.length === 0 ? (
            <p className="text-muted-foreground px-4 py-6 text-center text-sm">{nm.empty}</p>
          ) : (
            <ul className="max-h-96 overflow-y-auto">
              {items.map((n) => {
                const read = isRead(n);
                const href = safeLink(n.link);
                const content = (
                  <>
                    <span className="flex items-start justify-between gap-2">
                      <span className={cn("text-sm", !read && "font-semibold")}>{n.title}</span>
                      {!read ? (
                        <span
                          className="bg-primary mt-1.5 size-2 shrink-0 rounded-full"
                          aria-hidden
                        />
                      ) : null}
                    </span>
                    {n.body ? (
                      <span className="text-muted-foreground block text-sm">{n.body}</span>
                    ) : null}
                    <span className="text-muted-foreground block text-xs">
                      {formatDateTime(n.created_at)}
                    </span>
                  </>
                );
                const cls =
                  "block w-full px-4 py-3 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none";
                return (
                  <li
                    key={n.id}
                    className="border-b last:border-0"
                    data-testid="notification-item"
                    data-read={read ? "true" : "false"}
                    data-type={n.type}
                  >
                    {href ? (
                      <Link
                        href={href}
                        className={cls}
                        onClick={() => {
                          if (!read) markOne(n.id);
                          setOpen(false);
                        }}
                      >
                        {content}
                      </Link>
                    ) : (
                      <button type="button" className={cls} onClick={() => !read && markOne(n.id)}>
                        {content}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
