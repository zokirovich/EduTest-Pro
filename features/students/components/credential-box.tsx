"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";

/** Kirish ma'lumotlari (maktab kodi, login, parol) — belgilab olish yoki nusxalash mumkin. */
export function CredentialBox({
  orgSlug,
  login,
  password,
}: {
  orgSlug: string;
  login: string;
  password: string;
}) {
  const [copied, setCopied] = useState(false);
  const text = `${messages.auth.orgSlugLabel}: ${orgSlug}\n${messages.students.login}: ${login}\n${messages.auth.passwordLabel}: ${password}`;
  return (
    <div className="flex flex-col gap-2">
      <pre className="bg-muted rounded px-3 py-2 font-mono text-sm whitespace-pre-wrap select-all">
        {text}
      </pre>
      <div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
            } catch {
              /* clipboard ruxsati yo'q — matn baribir belgilanadi */
            }
          }}
        >
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied ? messages.teacher.copied : messages.teacher.copy}
        </Button>
      </div>
    </div>
  );
}
