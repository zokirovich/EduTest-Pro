"use client";

import { BarChart3 } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { EmptyState } from "@/components/empty-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { messages } from "@/lib/i18n";
import { formatDate } from "@/lib/time";

import type { TeacherDashboard } from "../schemas";

const m = messages.dashboard;

const AXIS = { fontSize: 12, fill: "var(--muted-foreground)" } as const;
const TOOLTIP = {
  contentStyle: {
    background: "var(--card)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    color: "var(--card-foreground)",
    fontSize: 12,
  },
  labelStyle: { color: "var(--card-foreground)", fontWeight: 600 },
  cursor: { fill: "var(--muted)" },
} as const;
const PALETTE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];

function short(text: string, max = 18): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Ekran o'quvchilar uchun grafik ma'lumotlari jadvali (vizual ko'rinmaydi).
 * `sr-only` jadvalning O'ZIGA emas, o'rovchi div'ga beriladi: brauzerlar <table> da `width: 1px`
 * ni e'tiborsiz qoldiradi va ko'rinmas jadval sahifani telefonda gorizontal cho'zib yuborardi.
 */
function SrTable({ caption, rows }: { caption: string; rows: [string, string][] }) {
  return (
    <div className="sr-only">
      <table>
        <caption>{caption}</caption>
        <tbody>
          {rows.map(([k, v], i) => (
            <tr key={`${k}-${i}`}>
              <th scope="row">{k}</th>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ChartCard({
  title,
  empty,
  children,
  testId,
}: {
  title: string;
  empty: boolean;
  children: React.ReactNode;
  testId: string;
}) {
  return (
    <Card data-testid={testId}>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {empty ? (
          <EmptyState
            icon={BarChart3}
            title={m.chartEmpty}
            description={m.chartEmptyHint}
            className="py-8"
          />
        ) : (
          <div className="h-64 w-full">{children}</div>
        )}
      </CardContent>
    </Card>
  );
}

const pct = (v: unknown) => `${Number(v).toFixed(1)}%`;

export function TeacherCharts({ data }: { data: TeacherDashboard }) {
  const byExam = [...data.examAverages].reverse().map((e) => ({ ...e, label: short(e.title) }));
  const trend = data.trend.map((t) => ({ ...t, label: formatDate(t.date) }));

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <ChartCard title={m.chartByExam} empty={byExam.length === 0} testId="chart-by-exam">
        <SrTable caption={m.chartByExam} rows={byExam.map((e) => [e.title, pct(e.avgPercent)])} />
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={byExam} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval={0} />
            <YAxis domain={[0, 100]} tick={AXIS} tickLine={false} axisLine={false} unit="%" />
            <Tooltip {...TOOLTIP} formatter={(v: unknown) => [pct(v), m.percent]} />
            <Bar dataKey="avgPercent" fill="var(--chart-1)" radius={[6, 6, 0, 0]} maxBarSize={48} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard
        title={m.chartByClass}
        empty={data.classAverages.length === 0}
        testId="chart-by-class"
      >
        <SrTable
          caption={m.chartByClass}
          rows={data.classAverages.map((c) => [c.name, pct(c.avgPercent)])}
        />
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data.classAverages} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis dataKey="name" tick={AXIS} tickLine={false} axisLine={false} />
            <YAxis domain={[0, 100]} tick={AXIS} tickLine={false} axisLine={false} unit="%" />
            <Tooltip {...TOOLTIP} formatter={(v: unknown) => [pct(v), m.percent]} />
            <Bar dataKey="avgPercent" radius={[6, 6, 0, 0]} maxBarSize={56}>
              {data.classAverages.map((c, i) => (
                <Cell key={c.name} fill={PALETTE[i % PALETTE.length]} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard title={m.chartTop} empty={data.topStudents.length === 0} testId="chart-top">
        <SrTable
          caption={m.chartTop}
          rows={data.topStudents.map((s) => [s.fullName, pct(s.avgPercent)])}
        />
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data.topStudents.map((s) => ({ ...s, label: short(s.fullName, 22) }))}
            layout="vertical"
            margin={{ top: 0, right: 16, left: 8, bottom: 0 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
            <XAxis
              type="number"
              domain={[0, 100]}
              tick={AXIS}
              tickLine={false}
              axisLine={false}
              unit="%"
            />
            <YAxis
              type="category"
              dataKey="label"
              tick={AXIS}
              tickLine={false}
              axisLine={false}
              width={120}
            />
            <Tooltip {...TOOLTIP} formatter={(v: unknown) => [pct(v), m.percent]} />
            <Bar dataKey="avgPercent" fill="var(--chart-3)" radius={[0, 6, 6, 0]} maxBarSize={22} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard title={m.chartTrend} empty={trend.length === 0} testId="chart-trend">
        <SrTable
          caption={m.chartTrend}
          rows={trend.map((t) => [`${t.label} · ${t.title}`, pct(t.avgPercent)])}
        />
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={trend} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
            <YAxis domain={[0, 100]} tick={AXIS} tickLine={false} axisLine={false} unit="%" />
            <Tooltip
              {...TOOLTIP}
              cursor={{ stroke: "var(--border)" }}
              formatter={(v: unknown) => [pct(v), m.percent]}
              labelFormatter={(_: unknown, items: ReadonlyArray<{ payload?: unknown }>) =>
                (items?.[0]?.payload as { title?: string } | undefined)?.title ?? ""
              }
            />
            <Line
              type="monotone"
              dataKey="avgPercent"
              stroke="var(--chart-2)"
              strokeWidth={2.5}
              dot={{ r: 4, fill: "var(--chart-2)" }}
              activeDot={{ r: 6 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>
    </div>
  );
}
