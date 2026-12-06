"use client";

import { Loader2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { FormField } from "@/components/form-field";
import { SelectField } from "@/components/select-field";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useHydrated } from "@/lib/use-hydrated";
import { messages } from "@/lib/i18n";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

import { createImportAction, processImportAction } from "../import-actions";
import { checkDeclaredFile } from "../import/file-types";
import { DIFFICULTIES, type Difficulty } from "../import/types";

const im = messages.importQuestions;
const qm = messages.questions;

type Step = "idle" | "uploading" | "parsing";

/**
 * Import boshlanishi:
 *  1. standart qiymatlar (fan/mavzu/qiyinlik/ball) — bir marta;
 *  2. server ish yaratadi va bitta fayl uchun imzolangan yuklash URL'ini beradi;
 *  3. fayl brauzerdan to'g'ridan-to'g'ri yopiq Storage bucket'ga yuklanadi;
 *  4. server faylni (haqiqiy baytlarini) tekshiradi va tahlil qiladi → preview sahifasi.
 */
export function ImportStart({
  bankId,
  defaultSubject,
}: {
  bankId: string;
  defaultSubject: string | null;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [defaults, setDefaults] = useState({
    subject: defaultSubject ?? "",
    topic: "",
    difficulty: "medium" as Difficulty,
    points: "1",
  });
  const [file, setFile] = useState<File | null>(null);
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<string | null>(null);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!file) {
      setError(messages.importStudents.fileRequired);
      return;
    }
    const declared = checkDeclaredFile({ name: file.name, size: file.size, mime: file.type });
    if (!declared.ok) {
      setError(declared.error);
      return;
    }

    setStep("uploading");
    const ticket = await createImportAction({
      bankId,
      fileName: file.name,
      size: file.size,
      mime: file.type,
      defaults: {
        subject: defaults.subject || null,
        topic: defaults.topic || null,
        difficulty: defaults.difficulty,
        points: Number(defaults.points.replace(",", ".")),
      },
    });
    if (!ticket.ok) {
      setError(ticket.error.fieldErrors?.file?.[0] ?? ticket.error.message);
      setStep("idle");
      return;
    }

    const supabase = createSupabaseBrowserClient();
    const { error: upError } = await supabase.storage
      .from("question-imports")
      .uploadToSignedUrl(ticket.data.path, ticket.data.token, file, {
        contentType: ticket.data.contentType,
        upsert: false,
      });
    if (upError) {
      setError(`Fayl yuklanmadi: ${upError.message}`);
      setStep("idle");
      return;
    }

    setStep("parsing");
    const res = await processImportAction({ jobId: ticket.data.jobId });
    if (!res.ok) {
      setError(res.error.message);
      setStep("idle");
      return;
    }
    router.push(`/teacher/banks/${bankId}/import/${ticket.data.jobId}`);
  }

  const busy = step !== "idle";

  return (
    <form
      onSubmit={run}
      className="flex flex-col gap-6"
      noValidate
      data-testid="import-start"
      data-ready={hydrated ? "true" : "false"}
    >
      <fieldset disabled={!hydrated} className="contents">
        <Card>
          <CardHeader>
            <CardTitle>{im.defaultsTitle}</CardTitle>
            <CardDescription>{im.defaultsHint}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <FormField
              name="defSubject"
              label={qm.subject}
              value={defaults.subject}
              onChange={(e) => setDefaults({ ...defaults, subject: e.target.value })}
              maxLength={200}
            />
            <FormField
              name="defTopic"
              label={qm.topic}
              value={defaults.topic}
              onChange={(e) => setDefaults({ ...defaults, topic: e.target.value })}
              maxLength={200}
            />
            <SelectField
              name="defDifficulty"
              label={qm.difficulty}
              value={defaults.difficulty}
              onChange={(e) =>
                setDefaults({ ...defaults, difficulty: e.target.value as Difficulty })
              }
            >
              {DIFFICULTIES.map((d) => (
                <option key={d} value={d}>
                  {qm.difficulties[d]}
                </option>
              ))}
            </SelectField>
            <FormField
              name="defPoints"
              label={qm.points}
              inputMode="decimal"
              value={defaults.points}
              onChange={(e) => setDefaults({ ...defaults, points: e.target.value })}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{im.fileTitle}</CardTitle>
            <CardDescription>{im.fileHint}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="question-file">{im.file}</Label>
              <Input
                id="question-file"
                type="file"
                accept=".txt,.csv,.xlsx,.docx,.pdf"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                disabled={busy}
                data-testid="question-file"
              />
              <p className="text-muted-foreground text-xs">{im.formatHelp}</p>
            </div>
            {error ? (
              <Alert variant="destructive" data-testid="import-start-error">
                {error}
              </Alert>
            ) : null}
            <div>
              <Button type="submit" disabled={busy} data-testid="question-upload">
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />}
                {step === "uploading" ? im.uploading : step === "parsing" ? im.parsing : im.upload}
              </Button>
            </div>
          </CardContent>
        </Card>
      </fieldset>
    </form>
  );
}
