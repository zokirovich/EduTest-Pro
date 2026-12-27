"use client";

import {
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { messages } from "@/lib/i18n";

import { VERY_EASY_P, VERY_HARD_P } from "../lib/analysis";

const am = messages.analysis;
const AXIS = { fontSize: 12, fill: "var(--muted-foreground)" } as const;

export type AnalysisPoint = {
  label: string;
  text: string;
  p: number;
  d: number;
  attention: boolean;
};

/** Qiyinlik (x) va diskriminatsiya (y) — har nuqta bitta savol. Ekran o'quvchilari uchun jadval ham bor. */
export function AnalysisChart({ points }: { points: AnalysisPoint[] }) {
  const ok = points.filter((p) => !p.attention);
  const flagged = points.filter((p) => p.attention);
  return (
    <div className="h-72 w-full" data-testid="analysis-chart">
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 8, right: 16, bottom: 24, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis
            type="number"
            dataKey="p"
            domain={[0, 1]}
            tick={AXIS}
            name={am.chartDifficulty}
            label={{ value: am.chartDifficulty, position: "insideBottom", offset: -12, ...AXIS }}
          />
          <YAxis
            type="number"
            dataKey="d"
            domain={[-1, 1]}
            tick={AXIS}
            name={am.chartDiscrimination}
            width={44}
          />
          <ReferenceLine x={VERY_HARD_P} stroke="var(--warning)" strokeDasharray="4 4" />
          <ReferenceLine x={VERY_EASY_P} stroke="var(--warning)" strokeDasharray="4 4" />
          <ReferenceLine y={0.2} stroke="var(--destructive)" strokeDasharray="4 4" />
          <Tooltip
            cursor={{ strokeDasharray: "3 3" }}
            contentStyle={{
              background: "var(--card)",
              border: "1px solid var(--border)",
              borderRadius: 8,
              color: "var(--card-foreground)",
              fontSize: 12,
            }}
            formatter={(value: unknown) =>
              typeof value === "number" ? value.toFixed(2) : String(value)
            }
            labelFormatter={() => ""}
          />
          <Scatter name={am.flagOk} data={ok} fill="var(--chart-1)" />
          <Scatter name={am.statFlagged} data={flagged} fill="var(--destructive)" />
        </ScatterChart>
      </ResponsiveContainer>
      {/* sr-only o'rovchi div'da: <table> da width:1px ishlamaydi va sahifa telefonda cho'ziladi */}
      <div className="sr-only">
        <table>
          <caption>{am.chartTitle}</caption>
          <thead>
            <tr>
              <th scope="col">{am.colQuestion}</th>
              <th scope="col">{am.colDifficulty}</th>
              <th scope="col">{am.colDiscrimination}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.label}>
                <th scope="row">{p.text}</th>
                <td>{p.p.toFixed(2)}</td>
                <td>{p.d.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
