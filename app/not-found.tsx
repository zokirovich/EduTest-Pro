import Link from "next/link";

import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-primary text-6xl font-bold">404</p>
      <h1 className="text-2xl font-semibold">{messages.errors.notFoundTitle}</h1>
      <p className="text-muted-foreground">{messages.errors.notFoundText}</p>
      <Button asChild>
        <Link href="/">{messages.common.home}</Link>
      </Button>
    </main>
  );
}
