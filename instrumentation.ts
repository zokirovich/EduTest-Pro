import { log } from "@/lib/log";
import { captureException } from "@/lib/monitoring/sentry";

/**
 * Next.js instrumentation: serverdagi har qanday kutilmagan xato (Server Component, Route Handler,
 * Server Action, middleware) shu yerga keladi — strukturalangan logga yoziladi va SENTRY_DSN
 * berilgan bo'lsa Sentry'ga yuboriladi. https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation
 */
export function register() {
  // Hozircha qo'shimcha sozlash kerak emas (OpenTelemetry ishlatilmaydi).
}

type RequestInfo = { path: string; method: string };
type ErrorContext = {
  routerKind?: string;
  routePath?: string;
  routeType?: string;
  renderSource?: string;
};

export async function onRequestError(err: unknown, request: RequestInfo, context: ErrorContext) {
  // Query string'da qidiruv so'zi, ism va hokazo bo'lishi mumkin — faqat yo'l yoziladi.
  const path = request.path.split("?")[0];
  const fields = {
    path,
    method: request.method,
    routePath: context.routePath,
    routeType: context.routeType,
    renderSource: context.renderSource,
  };
  log.error("request.error", { ...fields, err });
  await captureException(err, {
    path: context.routePath ?? path,
    method: request.method,
    tags: { routeType: context.routeType ?? "unknown" },
    extra: fields,
  });
}
