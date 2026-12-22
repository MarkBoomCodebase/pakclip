"use client";

import React, { useEffect, useRef } from "react";
import { useThemeMode } from "@/components/theme-provider";

export interface TrendPoint {
  date: string;
  value: number | null;
}

export function LazyTrendChart({
  title,
  unitLabel,
  points,
  emptyMessageTh,
}: {
  title: string;
  unitLabel: string;
  points: TrendPoint[];
  emptyMessageTh: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { resolved } = useThemeMode();
  const hasRealPoints = points.some((p) => p.value !== null);

  useEffect(() => {
    if (!hasRealPoints || !containerRef.current) return;
    let disposed = false;
    let chartInstance: { dispose: () => void; resize: () => void } | null = null;

    // Lazy-loaded ECharts only when this chart renders (per Master Spec Section 08)
    import("echarts").then((echarts) => {
      if (disposed || !containerRef.current) return;
      const chart = echarts.init(containerRef.current);
      chartInstance = chart;

      const isDark = resolved === "dark";
      const textColor = isDark ? "#C6D3E1" : "#33465B";
      const gridColor = isDark ? "#26374B" : "#D4DEE7";
      const accentColor = isDark ? "#2DD4BF" : "#0F6C62";

      chart.setOption({
        backgroundColor: "transparent",
        tooltip: {
          trigger: "axis",
          backgroundColor: isDark ? "#1E2D40" : "#FFFFFF",
          borderColor: gridColor,
          textStyle: { color: isDark ? "#ECF2F8" : "#142436", fontSize: 12 },
          valueFormatter: (v: unknown) =>
            v === null || v === undefined ? "ไม่มีข้อมูล" : `${Number(v).toLocaleString("th-TH")} ${unitLabel}`,
        },
        grid: { left: 48, right: 16, top: 20, bottom: 28 },
        xAxis: {
          type: "category",
          data: points.map((p) => p.date),
          axisLabel: { color: textColor, fontSize: 11 },
          axisLine: { lineStyle: { color: gridColor } },
        },
        yAxis: {
          type: "value",
          axisLabel: { color: textColor, fontSize: 11 },
          splitLine: { lineStyle: { color: gridColor, type: "dashed" } },
        },
        series: [
          {
            name: title,
            type: "line",
            smooth: false,
            connectNulls: false,
            symbolSize: 7,
            data: points.map((p) => p.value),
            lineStyle: { color: accentColor, width: 2.5 },
            itemStyle: { color: accentColor },
            areaStyle: {
              color: isDark ? "rgba(45, 212, 191, 0.14)" : "rgba(15, 108, 98, 0.10)",
            },
          },
        ],
      });

      const onResize = () => chart.resize();
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
    });

    return () => {
      disposed = true;
      chartInstance?.dispose();
    };
  }, [hasRealPoints, points, resolved, title, unitLabel]);

  if (!hasRealPoints) {
    return (
      <div className="flex h-[220px] flex-col items-center justify-center rounded-lg border border-dashed border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 p-4 text-center">
        <p className="text-sm font-semibold text-[var(--pk-text)]">{title}</p>
        <p className="mt-1 max-w-md text-xs text-[var(--pk-text-muted)]">{emptyMessageTh}</p>
      </div>
    );
  }

  return (
    <div className="w-full">
      <div className="mb-1 flex items-center justify-between text-xs text-[var(--pk-text-muted)]">
        <span className="font-semibold text-[var(--pk-text)]">{title}</span>
        <span>หน่วย: {unitLabel}</span>
      </div>
      <div ref={containerRef} role="img" className="h-[220px] w-full" aria-label={`กราฟ ${title}`} />
    </div>
  );
}
