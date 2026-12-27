"use client";

import { ErrorView } from "@/components/error-view";

/** Sahifa yoki layout'dagi xato (root layout'dan tashqari). */
export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <ErrorView error={error} reset={reset} />;
}
