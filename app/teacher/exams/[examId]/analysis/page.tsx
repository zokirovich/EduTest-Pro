import {
  ArrowLeft,
  ChartColumn,
  Clock,
  ListChecks,
  Sigma,
  Target,
  TriangleAlert,
  Trophy,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDuration } from "@/features/exam-taking/lib/result";
import { AnalysisChart } from "@/features/results/components/analysis-chart";
import {
  discriminationLevel,
  formatIndex,
  itemFlags,
  LOW_SAMPLE,
  needsAttention,
  sharePercent,
  type ItemFlag,
} from "@/features/results/lib/analysis";
import { itemAnalysis } from "@/features/results/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { auditAfterResponse } from "@/lib/http/staff-route";
import { messages, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: messages.analysis.title };

const am = messages.analysis;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function flagText(f: ItemFlag): string {
  switch (f.kind) {
    case "very_easy":
      return am.flagVeryEasy;
    case "very_hard":
      return am.flagVeryHard;
    case "poor_discrimination":
      return am.flagPoorDiscrimination;
    case "negative_discrimination":
      return am.flagNegativeDiscrimination;
    case "non_functional":
      return t("analysis.flagNonFunctional", { labels: f.labels.join(", ") });
    case "reversed_distractor":
      return t("analysis.flagReversedDistractor", { labels: f.labels.join(", ") });
  }
}

const LEVEL_TEXT = {
  excellent: am.discriminationExcellent,
  good: am.discriminationGood,
  fair: am.discriminationFair,
  poor: am.discriminationPoor,
  negative: am.flagNegativeDiscrimination,
} as const;

export default async function ExamAnalysisPage({
  params,
}: {
  params: Promise<{ examId: string }>;
}) {
  const user = await requireUser(STAFF_ROLES);
  const { examId } = await params;
  if (!UUID.test(examId)) notFound();
  const data = await itemAnalysis(examId);
  if (!data) notFound();

  await auditAfterResponse(
    user,
    "results.item_analysis",
    { attempts: data.attempts, questions: data.items.length },
    { type: "exam", id: examId },
  );

  const analysed = data.items.map((item) => {
    const flags = itemFlags(item);
    return { item, flags, attention: needsAttention(flags) };
  });
  const flaggedCount = analysed.filter((a) => a.attention).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link href={`/teacher/exams/${examId}`}>
            <ArrowLeft aria-hidden />
            {am.back}
          </Link>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link href={`/teacher/results?exam=${examId}`} data-testid="analysis-results">
            <Trophy aria-hidden />
            {am.toResults}
          </Link>
        </Button>
      </div>
      <PageHeader
        title={am.title}
        description={t("analysis.subtitle", { exam: data.examTitle, n: data.attempts })}
        testId="analysis-title"
      />

      {data.attempts === 0 || data.items.length === 0 ? (
        <EmptyState icon={ChartColumn} title={am.empty} description={am.emptyHint} />
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              icon={Sigma}
              label={am.statAttempts}
              value={data.attempts}
              testId="analysis-attempts"
            />
            <StatCard
              icon={Target}
              label={am.statAvg}
              value={data.avgPercent === null ? "—" : `${data.avgPercent.toFixed(1)}%`}
            />
            <StatCard icon={ListChecks} label={am.statQuestions} value={data.items.length} />
            <StatCard
              icon={TriangleAlert}
              tone={flaggedCount > 0 ? "warning" : "success"}
              label={am.statFlagged}
              value={flaggedCount}
              testId="analysis-flagged"
            />
          </section>

          {data.attempts < LOW_SAMPLE ? (
            <Alert className="flex items-start gap-2" data-testid="analysis-low-sample">
              <TriangleAlert className="text-warning mt-0.5 size-4 shrink-0" aria-hidden />
              {t("analysis.lowSample", { n: data.attempts })}
            </Alert>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>{am.chartTitle}</CardTitle>
              <p className="text-muted-foreground text-sm">{am.chartHint}</p>
            </CardHeader>
            <CardContent>
              <AnalysisChart
                points={analysed
                  .filter((a) => a.item.discrimination !== null)
                  .map((a, i) => ({
                    label: String(i + 1),
                    text: a.item.text,
                    p: a.item.difficulty,
                    d: a.item.discrimination ?? 0,
                    attention: a.attention,
                  }))}
              />
              <p className="text-muted-foreground mt-3 text-xs">{am.legend}</p>
              {data.groupSize > 0 ? (
                <p className="text-muted-foreground mt-1 text-xs">
                  {t("analysis.groupNote", { k: data.groupSize })}
                </p>
              ) : null}
            </CardContent>
          </Card>

          <ol className="flex flex-col gap-3">
            {analysed.map(({ item, flags, attention }) => {
              const level = discriminationLevel(item.discrimination);
              return (
                <li key={item.questionId}>
                  <Card
                    data-testid="analysis-item"
                    data-attention={attention ? "true" : "false"}
                    data-flags={flags.map((f) => f.kind).join(" ")}
                    className={cn(attention && "border-warning")}
                  >
                    <CardContent className="flex flex-col gap-3">
                      <p className="font-medium whitespace-pre-line" data-testid="analysis-text">
                        {item.text}
                      </p>
                      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                        <div>
                          <dt className="text-muted-foreground">{am.colResponses}</dt>
                          <dd className="font-medium tabular-nums">
                            {item.correct} / {item.responses}
                            {item.unanswered > 0 ? (
                              <span className="text-muted-foreground ml-1">
                                ({t("analysis.unanswered", { n: item.unanswered })})
                              </span>
                            ) : null}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">{am.colDifficulty}</dt>
                          <dd className="flex items-center gap-2">
                            <span className="font-semibold tabular-nums" data-testid="analysis-p">
                              {formatIndex(item.difficulty)}
                            </span>
                            <span
                              className="bg-muted h-2 w-20 overflow-hidden rounded-full"
                              aria-hidden
                            >
                              <span
                                className="bg-primary block h-full rounded-full"
                                style={{ width: `${Math.round(item.difficulty * 100)}%` }}
                              />
                            </span>
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">{am.colDiscrimination}</dt>
                          <dd className="flex items-center gap-2">
                            <span className="font-semibold tabular-nums" data-testid="analysis-d">
                              {formatIndex(item.discrimination)}
                            </span>
                            {level ? (
                              <Badge
                                variant={
                                  level === "excellent" || level === "good"
                                    ? "success"
                                    : level === "fair"
                                      ? "warning"
                                      : "danger"
                                }
                              >
                                {LEVEL_TEXT[level]}
                              </Badge>
                            ) : null}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">{am.colTime}</dt>
                          <dd className="flex items-center gap-1 tabular-nums">
                            <Clock className="text-muted-foreground size-3.5" aria-hidden />
                            {item.avgTimeSeconds ? formatDuration(item.avgTimeSeconds) : "—"}
                          </dd>
                        </div>
                      </dl>
                      <div className="flex flex-wrap gap-1" data-testid="analysis-flags">
                        {flags.length === 0 ? (
                          <Badge variant="success">{am.flagOk}</Badge>
                        ) : (
                          flags.map((f) => (
                            <Badge
                              key={f.kind}
                              variant={f.kind === "non_functional" ? "outline" : "warning"}
                              data-flag={f.kind}
                            >
                              {flagText(f)}
                            </Badge>
                          ))
                        )}
                      </div>
                      <details className="group rounded-lg border">
                        <summary className="cursor-pointer px-3 py-2 text-sm font-medium select-none">
                          {am.distractors}
                        </summary>
                        <ul className="flex flex-col gap-2 px-3 pb-3">
                          {item.options.map((o) => {
                            const isKey = o.id === item.correctOptionId;
                            const share = sharePercent(o.count, item.responses);
                            return (
                              <li
                                key={o.id}
                                className="text-sm"
                                data-testid="analysis-option"
                                data-correct={isKey ? "true" : undefined}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span>
                                    <span className="mr-1 font-semibold">{o.label})</span>
                                    {o.text}
                                    {isKey ? (
                                      <Badge variant="success" className="ml-2">
                                        {am.optionCorrect}
                                      </Badge>
                                    ) : null}
                                  </span>
                                  <span className="text-muted-foreground tabular-nums">
                                    {t("analysis.optionChosen", { n: o.count, percent: share })} ·{" "}
                                    {t("analysis.optionUpperLower", {
                                      upper: o.upper,
                                      lower: o.lower,
                                    })}
                                  </span>
                                </div>
                                <span
                                  className="bg-muted mt-1 block h-1.5 overflow-hidden rounded-full"
                                  aria-hidden
                                >
                                  <span
                                    className={cn(
                                      "block h-full rounded-full",
                                      isKey ? "bg-success" : "bg-destructive/70",
                                    )}
                                    style={{ width: `${share}%` }}
                                  />
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </details>
                    </CardContent>
                  </Card>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </div>
  );
}
