import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

/** URL query'ni saqlagan holda sahifa havolasi (bo'sh qiymatlar tashlanadi). */
export function pageHref(
  basePath: string,
  params: Record<string, string | undefined>,
  page: number,
): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v);
  if (page > 1) sp.set("page", String(page));
  const qs = sp.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

/** Server-side sahifalash: "1–20 / jami 57" va Oldingi/Keyingi havolalari. */
export function Pagination({
  page,
  pageSize,
  total,
  basePath,
  params,
}: {
  page: number;
  pageSize: number;
  total: number;
  basePath: string;
  params: Record<string, string | undefined>;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <nav
      aria-label="Sahifalash"
      className="flex flex-wrap items-center justify-between gap-3 text-sm"
      data-testid="pagination"
    >
      <p className="text-muted-foreground" data-testid="pagination-summary">
        {t("common.shown", { from, to, total })}
      </p>
      {pages > 1 ? (
        <div className="flex items-center gap-2">
          {page > 1 ? (
            <Button asChild variant="outline" size="sm">
              <Link href={pageHref(basePath, params, page - 1)} rel="prev">
                <ChevronLeft aria-hidden />
                {t("common.prev")}
              </Link>
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled>
              <ChevronLeft aria-hidden />
              {t("common.prev")}
            </Button>
          )}
          <span className="text-muted-foreground px-1">{t("common.pageOf", { page, pages })}</span>
          {page < pages ? (
            <Button asChild variant="outline" size="sm">
              <Link href={pageHref(basePath, params, page + 1)} rel="next">
                {t("common.next")}
                <ChevronRight aria-hidden />
              </Link>
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled>
              {t("common.next")}
              <ChevronRight aria-hidden />
            </Button>
          )}
        </div>
      ) : null}
    </nav>
  );
}
