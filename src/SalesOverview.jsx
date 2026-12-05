import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { buildSalesOverview } from './salesOverview.js';

const formatPeso = (amount) => new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  maximumFractionDigits: 0
}).format(amount);

const formatShortDate = (date) => new Intl.DateTimeFormat('en-PH', {
  month: 'short',
  day: 'numeric'
}).format(date);

const formatAxisPeso = (amount) => amount >= 1000
  ? `₱${(amount / 1000).toLocaleString('en-PH', { maximumFractionDigits: 1 })}k`
  : formatPeso(amount);

export default function SalesOverview({ orders = [], title = 'Sales overview' }) {
  const summary = useMemo(() => buildSalesOverview(orders), [orders]);
  const chartContainerRef = useRef(null);
  const [chartWidth, setChartWidth] = useState(760);
  const [activePointKey, setActivePointKey] = useState(null);
  const gradientId = `sales-area-${useId().replace(/:/g, '')}`;
  const largestDay = Math.max(...summary.days.map((day) => day.value));
  const tickStep = Math.max(250, Math.ceil(largestDay / 4 / 250) * 250);
  const maxDailyValue = tickStep * 4;

  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return undefined;

    const updateWidth = (width) => setChartWidth(Math.max(320, Math.round(width)));
    if (typeof ResizeObserver === 'undefined') {
      const handleResize = () => updateWidth(container.getBoundingClientRect().width);
      handleResize();
      window.addEventListener('resize', handleResize);
      return () => window.removeEventListener('resize', handleResize);
    }

    const observer = new ResizeObserver(([entry]) => {
      updateWidth(entry.contentRect.width);
    });
    observer.observe(container);
    updateWidth(container.getBoundingClientRect().width);
    return () => observer.disconnect();
  }, []);

  const chart = useMemo(() => {
    const left = 68;
    const right = 18;
    const top = 18;
    const bottom = 218;
    const width = chartWidth;
    const height = 264;
    const plotWidth = width - left - right;
    const plotHeight = bottom - top;
    const points = summary.days.map((day, index) => ({
      ...day,
      x: left + (index / Math.max(1, summary.days.length - 1)) * plotWidth,
      y: bottom - (day.value / maxDailyValue) * plotHeight
    }));
    let linePath = `M ${points[0].x} ${points[0].y}`;
    for (let index = 1; index < points.length; index += 1) {
      const previous = points[index - 1];
      const point = points[index];
      const middleX = (previous.x + point.x) / 2;
      linePath += ` C ${middleX} ${previous.y}, ${middleX} ${point.y}, ${point.x} ${point.y}`;
    }
    const areaPath = `${linePath} L ${points[points.length - 1].x} ${bottom} L ${points[0].x} ${bottom} Z`;
    const ticks = [0, 1, 2, 3, 4].map((step) => ({
      value: tickStep * step,
      key: step,
      position: step / 4,
      y: bottom - plotHeight * (step / 4)
    }));
    const dateLabels = [0, 7, 15, 23, summary.days.length - 1]
      .map((index) => ({ index, date: summary.days[index].date }));
    return { points, linePath, areaPath, ticks, dateLabels, left, right, top, bottom, width, height };
  }, [summary.days, chartWidth, maxDailyValue, tickStep]);
  const activePoint = chart.points.find((point) => point.key === activePointKey);
  const range = `${formatShortDate(summary.startDate)} – ${new Intl.DateTimeFormat('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  }).format(summary.endDate)}`;

  return (
    <section aria-label={title} className="rounded-lg border border-gray-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
          <p className="mt-1 text-xs text-gray-500">{range} · generated presentation records; no payments were collected</p>
        </div>
        <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-semibold text-blue-700">30-day overview</span>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {[
          ['Order value', formatPeso(summary.totalValue)],
          ['Orders', summary.totalOrders.toLocaleString('en-PH')],
          ['Units ordered', summary.totalUnits.toLocaleString('en-PH')]
        ].map(([label, value]) => (
          <div key={label} className="rounded-md bg-gray-50 px-4 py-3">
            <p className="text-[11px] font-medium text-gray-500">{label}</p>
            <p className="mt-1 text-lg font-bold text-gray-900">{value}</p>
          </div>
        ))}
      </div>

      <div className="mt-5">
        <p className="mb-2 min-h-4 text-[11px] font-medium text-gray-500">
          {activePoint
            ? `${formatShortDate(activePoint.date)} · ${formatPeso(activePoint.value)} · ${activePoint.orders} orders · ${activePoint.units} units`
            : 'Daily order value (PHP) · hover or focus a point for details'}
        </p>
        <div ref={chartContainerRef} className="w-full">
        <svg
          viewBox={`0 0 ${chart.width} ${chart.height}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`Line chart of daily order value from ${range}`}
          className="block h-[264px] w-full"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#2563eb" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#2563eb" stopOpacity="0.015" />
            </linearGradient>
          </defs>
          {chart.ticks.map((tick) => (
            <g key={tick.key}>
              <line
                x1={chart.left}
                y1={tick.y}
                x2={chart.width - chart.right}
                y2={tick.y}
                stroke={tick.key === 0 ? '#cbd5e1' : '#eef2f7'}
                strokeWidth="1"
              />
              <text x={chart.left - 10} y={tick.y + 4} textAnchor="end" fill="#64748b" fontSize="10">
                {formatAxisPeso(tick.value)}
              </text>
            </g>
          ))}
          <path d={chart.areaPath} fill={`url(#${gradientId})`} />
          <path d={chart.linePath} fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          {chart.points.map((point) => (
            <g key={point.key}>
              {activePointKey === point.key && (
                <line x1={point.x} y1={chart.top} x2={point.x} y2={chart.bottom} stroke="#94a3b8" strokeDasharray="3 4" />
              )}
              <circle
                cx={point.x}
                cy={point.y}
                r="9"
                fill="transparent"
                tabIndex="0"
                aria-label={`${formatShortDate(point.date)}: ${formatPeso(point.value)}, ${point.orders} orders, ${point.units} units`}
                onPointerEnter={() => setActivePointKey(point.key)}
                onPointerLeave={() => setActivePointKey(null)}
                onFocus={() => setActivePointKey(point.key)}
                onBlur={() => setActivePointKey(null)}
              >
                <title>{`${formatShortDate(point.date)}: ${formatPeso(point.value)}, ${point.orders} orders, ${point.units} units`}</title>
              </circle>
              <circle
                cx={point.x}
                cy={point.y}
                r={activePointKey === point.key ? 4 : 2.5}
                fill={activePointKey === point.key ? '#1d4ed8' : '#ffffff'}
                stroke="#2563eb"
                strokeWidth="1.5"
                pointerEvents="none"
              />
            </g>
          ))}
          {chart.dateLabels.map(({ index, date }) => (
            <text
              key={index}
              x={chart.points[index].x}
              y="252"
              textAnchor={index === 0 ? 'start' : index === chart.points.length - 1 ? 'end' : 'middle'}
              fill="#64748b"
              fontSize="10"
            >
              {formatShortDate(date)}
            </text>
          ))}
        </svg>
        </div>
      </div>
    </section>
  );
}
