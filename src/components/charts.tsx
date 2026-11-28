"use client";
import { scaleLinear, scalePoint } from "d3-scale";
import { line } from "d3-shape";
import { useEffect, useRef, useState } from "react";
import type { GroupStat, ScorePoint } from "@/lib/analytics";
import { formatDate } from "@/lib/client/format";
import { LevelBadge, ProgressBar } from "./ui";

/** Score of each completed examination, oldest to newest. */
export function ScoreChart({ points }: { points: ScorePoint[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry!.contentRect.width)));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const shown = points.slice(-30);
  const height = 220;
  const margin = { top: 12, right: 14, bottom: 26, left: 40 };
  const x = scalePoint<number>().domain(shown.map((_, i) => i)).range([margin.left, width - margin.right]).padding(0.4);
  const y = scaleLinear().domain([0, 100]).range([height - margin.bottom, margin.top]);
  const path = line<ScorePoint>().x((_, i) => x(i)!).y((p) => y(p.percentage))(shown) ?? "";
  const step = Math.max(1, Math.ceil(shown.length / Math.max(1, Math.floor(width / 70))));
  const focus = shown[active ?? shown.length - 1];

  return (
    <div ref={box} className="w-full min-w-0 overflow-hidden">
      <svg width={width} height={height} role="img" aria-label={`Score progression over ${shown.length} examinations. Latest score ${shown[shown.length - 1]?.percentage}%.`}>
        {[0, 25, 50, 75, 100].map((tick) => (
          <g key={tick}>
            <line x1={margin.left} x2={width - margin.right} y1={y(tick)} y2={y(tick)} className="stroke-slate-200" />
            <text x={margin.left - 8} y={y(tick) + 4} textAnchor="end" className="fill-slate-500 text-[11px]">
              {tick}%
            </text>
          </g>
        ))}
        <path d={path} fill="none" strokeWidth={2} className="stroke-indigo-600" />
        {shown.map((p, i) => (
          <g key={p.examId}>
            <circle cx={x(i)} cy={y(p.percentage)} r={active === i ? 6 : 4} className="fill-white stroke-indigo-600" strokeWidth={2} />
            <circle cx={x(i)} cy={y(p.percentage)} r={14} fill="transparent" tabIndex={0} aria-label={`${p.subject}, ${formatDate(p.date)}: ${p.percentage}%`} onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)} onClick={() => setActive(i)} />
            {i % step === 0 && (
              <text x={x(i)} y={height - 8} textAnchor="middle" className="fill-slate-500 text-[11px]">
                #{points.length - shown.length + i + 1}
              </text>
            )}
          </g>
        ))}
      </svg>
      {focus && (
        <p className="mt-1 text-xs text-slate-600" aria-live="polite">
          {focus.subject} · {formatDate(focus.date)} · <strong>{focus.percentage}%</strong>
        </p>
      )}
    </div>
  );
}

export function PerformanceList({ items, showSubject = false }: { items: (GroupStat & { mastery?: number })[]; showSubject?: boolean }) {
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((item) => (
        <li key={item.key} className="py-3 first:pt-0 last:pb-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-800">{item.label}</p>
              <p className="text-xs text-slate-500">
                {showSubject && `${item.subject} · `}
                {item.marks} of {item.maxMarks} marks · {item.questions} question{item.questions === 1 ? "" : "s"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <LevelBadge level={item.level} />
              <span className="w-12 text-right text-sm font-semibold tabular-nums">{item.mastery ?? item.percentage}%</span>
            </div>
          </div>
          <div className="mt-2">
            <ProgressBar value={item.mastery ?? item.percentage} level={item.level} label={`${item.label}: ${item.mastery ?? item.percentage}%`} />
          </div>
        </li>
      ))}
    </ul>
  );
}
