import React, { useState } from 'react';
import { formatShortHindiDate, safeTimestamp } from '../lib/healthUtils';
import { BloodPressureLog, HeartRateLog } from '../types/health';

interface TrendChartsProps {
  heartRates: HeartRateLog[];
  bloodPressures: BloodPressureLog[];
}

export const TrendCharts: React.FC<TrendChartsProps> = ({ heartRates, bloodPressures }) => {
  const [hoveredHrIdx, setHoveredHrIdx] = useState<number | null>(null);
  const [hoveredBpIdx, setHoveredBpIdx] = useState<number | null>(null);

  // Chronological order (oldest -> newest), latest 10 entries
  const hrSeries = [...heartRates]
    .sort((a, b) => safeTimestamp(a.measuredAt) - safeTimestamp(b.measuredAt))
    .slice(-10);

  const bpSeries = [...bloodPressures]
    .sort((a, b) => safeTimestamp(a.measuredAt) - safeTimestamp(b.measuredAt))
    .slice(-10);

  const width = 520;
  const height = 190;
  const padL = 38;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const renderHeartRateSvg = () => {
    if (hrSeries.length < 2) {
      return (
        <div className="h-[190px] flex flex-col items-center justify-center text-center px-4 bg-[#FAF9F7] rounded-2xl border border-dashed border-[#DDD6CE]">
          <p className="text-sm font-medium text-[#1C1917]">
            हृदय गति ग्राफ़ देखने के लिए कम से कम 2 रीडिंग दर्ज करें
          </p>
          <p className="text-xs text-[#57534E] mt-1">
            आपके द्वारा दर्ज किए गए वास्तविक माप यहाँ चार्ट के रूप में दिखेंगे।
          </p>
        </div>
      );
    }

    const minVal = Math.max(30, Math.min(...hrSeries.map((d) => d.bpm)) - 10);
    const maxVal = Math.min(220, Math.max(...hrSeries.map((d) => d.bpm)) + 10);
    const range = Math.max(20, maxVal - minVal);

    const points = hrSeries.map((d, idx) => {
      const x = padL + (idx / (hrSeries.length - 1)) * plotW;
      const y = padT + plotH - ((d.bpm - minVal) / range) * plotH;
      return { x, y, item: d };
    });

    const polylinePoints = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const yTicks = [minVal, Math.round((minVal + maxVal) / 2), maxVal];

    return (
      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto overflow-visible"
          role="img"
          aria-label="हृदय गति रुझान ग्राफ़"
        >
          {yTicks.map((tick) => {
            const y = padT + plotH - ((tick - minVal) / range) * plotH;
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="#E8E3DC"
                  strokeDasharray="3 3"
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-[#78716C] text-[11px] font-mono-num"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          <polyline
            fill="none"
            stroke="#B91C1C"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polylinePoints}
          />

          {points.map((p, idx) => {
            const active = hoveredHrIdx === idx;
            return (
              <g key={p.item.id}>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={active ? 6 : 4}
                  className="fill-[#B91C1C] stroke-white transition-all cursor-pointer"
                  strokeWidth="2"
                  onMouseEnter={() => setHoveredHrIdx(idx)}
                  onMouseLeave={() => setHoveredHrIdx(null)}
                  onClick={() => setHoveredHrIdx(active ? null : idx)}
                />
                {(idx === 0 || idx === points.length - 1 || idx === Math.floor(points.length / 2)) && (
                  <text
                    x={p.x}
                    y={height - 8}
                    textAnchor="middle"
                    className="fill-[#78716C] text-[10px]"
                  >
                    {formatShortHindiDate(p.item.measuredAt)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {hoveredHrIdx !== null && points[hoveredHrIdx] && (
          <div className="mt-2 flex items-center justify-between text-xs text-[#1C1917] bg-[#F3EFEA] px-3 py-1.5 rounded-lg">
            <span>{formatShortHindiDate(points[hoveredHrIdx].item.measuredAt)}</span>
            <span className="font-mono-num font-semibold text-[#B91C1C]">
              {points[hoveredHrIdx].item.bpm} BPM
            </span>
          </div>
        )}
      </div>
    );
  };

  const renderBpSvg = () => {
    if (bpSeries.length < 2) {
      return (
        <div className="h-[190px] flex flex-col items-center justify-center text-center px-4 bg-[#FAF9F7] rounded-2xl border border-dashed border-[#DDD6CE]">
          <p className="text-sm font-medium text-[#1C1917]">
            रक्तचाप (BP) ग्राफ़ देखने के लिए कम से कम 2 रीडिंग दर्ज करें
          </p>
          <p className="text-xs text-[#57534E] mt-1">
            ऊपरी (सिस्टोलिक) और निचला (डायस्टोलिक) मान यहाँ तुलना के लिए दिखेगा।
          </p>
        </div>
      );
    }

    const minVal = Math.max(40, Math.min(...bpSeries.map((d) => d.diastolic)) - 10);
    const maxVal = Math.min(240, Math.max(...bpSeries.map((d) => d.systolic)) + 10);
    const range = Math.max(30, maxVal - minVal);

    const sysPoints = bpSeries.map((d, idx) => {
      const x = padL + (idx / (bpSeries.length - 1)) * plotW;
      const y = padT + plotH - ((d.systolic - minVal) / range) * plotH;
      return { x, y, item: d };
    });

    const diaPoints = bpSeries.map((d, idx) => {
      const x = padL + (idx / (bpSeries.length - 1)) * plotW;
      const y = padT + plotH - ((d.diastolic - minVal) / range) * plotH;
      return { x, y, item: d };
    });

    const yTicks = [minVal, Math.round((minVal + maxVal) / 2), maxVal];

    return (
      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto overflow-visible"
          role="img"
          aria-label="रक्तचाप रुझान ग्राफ़"
        >
          {yTicks.map((tick) => {
            const y = padT + plotH - ((tick - minVal) / range) * plotH;
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="#E8E3DC"
                  strokeDasharray="3 3"
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-[#78716C] text-[11px] font-mono-num"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          <polyline
            fill="none"
            stroke="#1C1917"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={sysPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
          />
          <polyline
            fill="none"
            stroke="#0F766E"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={diaPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
          />

          {sysPoints.map((p, idx) => {
            const active = hoveredBpIdx === idx;
            const dp = diaPoints[idx];
            return (
              <g key={p.item.id}>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={active ? 6 : 4}
                  className="fill-[#1C1917] stroke-white cursor-pointer"
                  strokeWidth="2"
                  onMouseEnter={() => setHoveredBpIdx(idx)}
                  onMouseLeave={() => setHoveredBpIdx(null)}
                  onClick={() => setHoveredBpIdx(active ? null : idx)}
                />
                <circle
                  cx={dp.x}
                  cy={dp.y}
                  r={active ? 6 : 4}
                  className="fill-[#0F766E] stroke-white cursor-pointer"
                  strokeWidth="2"
                  onMouseEnter={() => setHoveredBpIdx(idx)}
                  onMouseLeave={() => setHoveredBpIdx(null)}
                  onClick={() => setHoveredBpIdx(active ? null : idx)}
                />
                {(idx === 0 || idx === sysPoints.length - 1 || idx === Math.floor(sysPoints.length / 2)) && (
                  <text
                    x={p.x}
                    y={height - 8}
                    textAnchor="middle"
                    className="fill-[#78716C] text-[10px]"
                  >
                    {formatShortHindiDate(p.item.measuredAt)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#57534E]">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-[#1C1917] inline-block" />
              <span>ऊपरी (सिस्टोलिक)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-[#0F766E] inline-block" />
              <span>निचला (डायस्टोलिक)</span>
            </span>
          </div>
          {hoveredBpIdx !== null && bpSeries[hoveredBpIdx] && (
            <span className="font-mono-num font-semibold text-[#1C1917]">
              {formatShortHindiDate(bpSeries[hoveredBpIdx].measuredAt)} ·{' '}
              {bpSeries[hoveredBpIdx].systolic}/{bpSeries[hoveredBpIdx].diastolic} mmHg
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="bg-white border border-[#E8E3DC] rounded-3xl p-5">
        <div className="flex items-baseline justify-between mb-4">
          <h3 className="text-base font-bold text-[#1C1917]">हृदय गति (BPM) रुझान</h3>
          <span className="text-xs text-[#78716C] tabular-nums">
            अंतिम {Math.min(10, hrSeries.length)} रिकॉर्ड
          </span>
        </div>
        {renderHeartRateSvg()}
      </div>

      <div className="bg-white border border-[#E8E3DC] rounded-3xl p-5">
        <div className="flex items-baseline justify-between mb-4">
          <h3 className="text-base font-bold text-[#1C1917]">रक्तचाप (mmHg) रुझान</h3>
          <span className="text-xs text-[#78716C] tabular-nums">
            अंतिम {Math.min(10, bpSeries.length)} रिकॉर्ड
          </span>
        </div>
        {renderBpSvg()}
      </div>
    </div>
  );
};
