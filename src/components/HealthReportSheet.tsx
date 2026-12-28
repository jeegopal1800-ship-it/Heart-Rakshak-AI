import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  HeartPulse,
  Loader2,
  Pill,
  Printer,
  ShieldAlert,
  Stethoscope,
} from 'lucide-react';
import { exportHealthReportPdf } from '../lib/exportHealthReportPdf';
import {
  BandKey,
  computeHealthReport,
  ReportFilterMode,
} from '../lib/healthReportAnalytics';
import { formatHindiDateTime } from '../lib/healthUtils';
import {
  BloodPressureLog,
  HeartRateLog,
  LanguageMode,
  MedicationReminder,
} from '../types/health';

export type { ReportFilterMode };

interface HealthReportSheetProps {
  userName?: string | null;
  languageMode: LanguageMode;
  heartRates: HeartRateLog[];
  bloodPressures: BloodPressureLog[];
  medicationReminders: MedicationReminder[];
  filter: ReportFilterMode;
  onChangeFilter: (next: ReportFilterMode) => void;
}

export const HealthReportSheet: React.FC<HealthReportSheetProps> = ({
  userName,
  languageMode,
  heartRates,
  bloodPressures,
  medicationReminders,
  filter,
  onChangeFilter,
}) => {
  const [hoveredPointIdx, setHoveredPointIdx] = useState<number | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const report = useMemo(
    () =>
      computeHealthReport({
        heartRates,
        bloodPressures,
        medicationReminders,
        filter,
        languageMode,
      }),
    [bloodPressures, filter, heartRates, languageMode, medicationReminders]
  );

  const handleDownloadPdf = async () => {
    setPdfError(null);
    setDownloadingPdf(true);
    try {
      await exportHealthReportPdf({
        report,
        userName,
        languageMode,
      });
    } catch {
      setPdfError('PDF रिपोर्ट डाउनलोड करने में समस्या आई। कृपया पुनः प्रयास करें।');
    } finally {
      setDownloadingPdf(false);
    }
  };

  // Multi-segment donut geometry
  const radius = 74;
  const circumference = 2 * Math.PI * radius;
  const donutSegments = useMemo(() => {
    const total = report.totalIncluded;
    if (total === 0) {
      return [
        { key: 'normal', color: '#22C55E', fraction: 0.32 },
        { key: 'borderline', color: '#F59E0B', fraction: 0.24 },
        { key: 'critical', color: '#EF4444', fraction: 0.22 },
        { key: 'low', color: '#2563EB', fraction: 0.22 },
      ];
    }

    const raw = [
      { key: 'normal', color: '#22C55E', count: report.combinedBands.normal },
      { key: 'borderline', color: '#F59E0B', count: report.combinedBands.borderline },
      {
        key: 'critical',
        color: '#EF4444',
        count: report.combinedBands.critical + report.combinedBands.high,
      },
      { key: 'low', color: '#2563EB', count: report.combinedBands.low },
    ].filter((s) => s.count > 0);

    return raw.map((s) => ({
      key: s.key,
      color: s.color,
      fraction: s.count / total,
    }));
  }, [report.combinedBands, report.totalIncluded]);

  let cumulativeOffset = 0;

  const barCategories: {
    key: BandKey;
    label: string;
    bpCount: number;
    hrCount: number;
  }[] = [
    {
      key: 'critical',
      label: 'गंभीर',
      bpCount: report.bpBands.critical,
      hrCount: report.hrBands.critical,
    },
    {
      key: 'high',
      label: 'उच्च',
      bpCount: report.bpBands.high,
      hrCount: report.hrBands.high,
    },
    {
      key: 'borderline',
      label: 'ध्यान दें',
      bpCount: report.bpBands.borderline,
      hrCount: report.hrBands.borderline,
    },
    {
      key: 'normal',
      label: 'सामान्य',
      bpCount: report.bpBands.normal,
      hrCount: report.hrBands.normal,
    },
    {
      key: 'low',
      label: 'कम',
      bpCount: report.bpBands.low,
      hrCount: report.hrBands.low,
    },
  ];

  const maxBarValue = Math.max(
    1,
    ...barCategories.flatMap((c) => [c.bpCount, c.hrCount])
  );

  const hasCritical = report.latestIsCritical || report.combinedBands.critical > 0;
  const hasHighOrBorderline =
    report.combinedBands.high > 0 ||
    report.combinedBands.borderline > 0 ||
    report.combinedBands.low > 0;

  return (
    <section
      aria-label="स्वास्थ्य रिपोर्ट डैशबोर्ड"
      className="bg-white border border-[#E2E8F0] rounded-3xl overflow-hidden shadow-sm"
    >
      {/* Top Report Header Bar */}
      <div className="px-5 sm:px-7 py-4 sm:py-5 border-b border-[#E2E8F0] bg-white flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h1 className="text-xl sm:text-2xl font-bold text-[#0F172A] tracking-tight">
            {filter === 'bp'
              ? 'रक्तचाप (BP) स्वास्थ्य रिपोर्ट'
              : filter === 'hr'
              ? 'हृदय गति (BPM) स्वास्थ्य रिपोर्ट'
              : 'हृदय और रक्तचाप स्वास्थ्य रिपोर्ट'}
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B]">
            उपयोगकर्ता:{' '}
            <span className="font-semibold text-[#1E293B]">
              {userName?.trim() || 'व्यक्तिगत स्वास्थ्य डायरी'}
            </span>{' '}
            · रिपोर्ट तिथि:{' '}
            <span className="font-mono-num">{formatHindiDateTime(new Date().toISOString())}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 no-print">
          <div className="inline-flex p-1 bg-[#F1F5F9] border border-[#E2E8F0] rounded-xl">
            {(
              [
                { key: 'all', label: 'सभी' },
                { key: 'bp', label: 'BP रिपोर्ट' },
                { key: 'hr', label: 'BPM रिपोर्ट' },
              ] as { key: ReportFilterMode; label: string }[]
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => onChangeFilter(tab.key)}
                className={`min-h-[38px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  filter === tab.key
                    ? 'bg-white text-[#0F172A] shadow-sm'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={report.totalIncluded === 0 || downloadingPdf}
            onClick={() => void handleDownloadPdf()}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#B91C1C] text-white text-xs font-semibold hover:bg-[#991B1B] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          >
            {downloadingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>{downloadingPdf ? 'PDF तैयार हो रहा है...' : 'PDF डाउनलोड करें'}</span>
          </button>

          <button
            type="button"
            disabled={report.totalIncluded === 0}
            onClick={() => window.print()}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0F172A] text-white text-xs font-semibold hover:bg-[#1E293B] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          >
            <Printer className="w-4 h-4" />
            <span>प्रिंट करें</span>
          </button>
        </div>
      </div>

      {pdfError && (
        <div className="mx-5 mt-4 bg-[#FEF2F2] border border-[#FECACA] rounded-2xl p-3 text-xs font-semibold text-[#B91C1C]">
          {pdfError}
        </div>
      )}

      {/* Reference-Inspired Two-Column Bento Report Sheet */}
      <div className="bg-[#F1F5F9] p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* LEFT COLUMN: Health Score Ring + Paired Bar Chart + Two Summary Mini Cards */}
        <div className="lg:col-span-6 bg-white rounded-2xl border border-[#E2E8F0] p-5 sm:p-6 flex flex-col justify-between gap-6">
          {/* 1. Large 4-Segment Circular Health Ring */}
          <div className="flex flex-col items-center text-center pt-1">
            <div className="relative w-[204px] h-[204px] flex items-center justify-center">
              <svg
                viewBox="0 0 184 184"
                className="w-full h-full -rotate-90"
                role="img"
                aria-label="हृदय स्वास्थ्य स्कोर रिंग"
              >
                <circle
                  cx="92"
                  cy="92"
                  r={radius}
                  fill="none"
                  stroke="#E2E8F0"
                  strokeWidth="18"
                />
                {donutSegments.map((seg) => {
                  const segLength = seg.fraction * circumference;
                  const dashOffset = -cumulativeOffset;
                  cumulativeOffset += segLength;
                  return (
                    <circle
                      key={seg.key}
                      cx="92"
                      cy="92"
                      r={radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="18"
                      strokeDasharray={`${segLength} ${circumference}`}
                      strokeDashoffset={dashOffset}
                      strokeLinecap="butt"
                      opacity={report.totalIncluded === 0 ? 0.35 : 1}
                    />
                  );
                })}
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center px-6">
                <span className="text-xs font-semibold text-[#475569]">हृदय स्वास्थ्य</span>
                <span
                  className={`text-4xl font-bold font-mono-num tracking-tight mt-0.5 ${
                    report.latestIsCritical ? 'text-[#DC2626]' : 'text-[#0F172A]'
                  }`}
                >
                  {report.healthScore !== null ? `${report.healthScore}%` : '—'}
                </span>
                <div className="mt-1.5 w-8 h-8 rounded-full bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
                  <HeartPulse className="w-4 h-4" />
                </div>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] font-semibold text-[#475569]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#22C55E]" />
                <span>सामान्य ({report.combinedBands.normal})</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" />
                <span>ध्यान दें ({report.combinedBands.borderline})</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#EF4444]" />
                <span>
                  उच्च/गंभीर ({report.combinedBands.high + report.combinedBands.critical})
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#2563EB]" />
                <span>कम ({report.combinedBands.low})</span>
              </span>
            </div>
          </div>

          {/* 2. Paired Vertical Bar Chart (BP vs BPM across Health Bands) */}
          <div className="space-y-3 border-t border-[#F1F5F9] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-[#0F172A]">समग्र स्थिति विभाजन</h2>
                <span className="text-xs font-bold font-mono-num text-[#DC2626]">
                  · {report.totalIncluded} माप
                </span>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-semibold text-[#475569]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#2563EB]" />
                  <span>BP</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" />
                  <span>BPM</span>
                </span>
              </div>
            </div>

            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-4">
              <div className="grid grid-cols-5 gap-2.5 items-end h-[126px] border-b border-[#E2E8F0] pb-2">
                {barCategories.map((cat) => {
                  const bpH =
                    cat.bpCount === 0
                      ? 6
                      : Math.max(18, Math.round((cat.bpCount / maxBarValue) * 96));
                  const hrH =
                    cat.hrCount === 0
                      ? 6
                      : Math.max(18, Math.round((cat.hrCount / maxBarValue) * 96));
                  return (
                    <div
                      key={cat.key}
                      className="flex flex-col items-center justify-end h-full gap-1"
                    >
                      <div className="flex items-end justify-center gap-1.5 w-full h-full">
                        <div className="flex flex-col items-center justify-end h-full">
                          {cat.bpCount > 0 && (
                            <span className="text-[10px] font-mono-num font-bold text-[#1E293B] mb-0.5">
                              {cat.bpCount}
                            </span>
                          )}
                          <div
                            style={{ height: `${bpH}px` }}
                            className={`w-3.5 sm:w-4 rounded-t-md transition-all ${
                              cat.bpCount > 0 ? 'bg-[#2563EB]' : 'bg-[#CBD5E1]/60'
                            }`}
                            title={`${cat.label} BP: ${cat.bpCount}`}
                          />
                        </div>
                        <div className="flex flex-col items-center justify-end h-full">
                          {cat.hrCount > 0 && (
                            <span className="text-[10px] font-mono-num font-bold text-[#1E293B] mb-0.5">
                              {cat.hrCount}
                            </span>
                          )}
                          <div
                            style={{ height: `${hrH}px` }}
                            className={`w-3.5 sm:w-4 rounded-t-md transition-all ${
                              cat.hrCount > 0
                                ? cat.key === 'critical'
                                  ? 'bg-[#EF4444]'
                                  : 'bg-[#F59E0B]'
                                : 'bg-[#CBD5E1]/60'
                            }`}
                            title={`${cat.label} BPM: ${cat.hrCount}`}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="grid grid-cols-5 gap-2.5 pt-2 text-center">
                {barCategories.map((cat) => (
                  <span
                    key={cat.key}
                    className="text-[11px] font-semibold text-[#475569] truncate"
                  >
                    {cat.label}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* 3. Bottom Two Mini Summary Tiles */}
          <div className="space-y-2.5 border-t border-[#F1F5F9] pt-4">
            <h2 className="text-sm font-bold text-[#0F172A]">प्रमुख स्वास्थ्य स्थिति सारांश</h2>
            <div className="grid grid-cols-2 gap-3.5">
              <div className="bg-[#F1F5F9] rounded-2xl p-4 flex flex-col items-center justify-center text-center gap-2">
                <svg viewBox="0 0 80 80" className="w-16 h-16 -rotate-90" aria-hidden="true">
                  <circle cx="40" cy="40" r="28" fill="none" stroke="#E2E8F0" strokeWidth="12" />
                  {(() => {
                    let miniOffset = 0;
                    const miniCirc = 2 * Math.PI * 28;
                    return donutSegments.map((seg) => {
                      const len = seg.fraction * miniCirc;
                      const off = -miniOffset;
                      miniOffset += len;
                      return (
                        <circle
                          key={seg.key}
                          cx="40"
                          cy="40"
                          r="28"
                          fill="none"
                          stroke={seg.color}
                          strokeWidth="12"
                          strokeDasharray={`${len} ${miniCirc}`}
                          strokeDashoffset={off}
                          opacity={report.totalIncluded === 0 ? 0.4 : 1}
                        />
                      );
                    });
                  })()}
                </svg>
                <p className="text-xs font-bold text-[#0F172A]">
                  {report.totalIncluded > 0
                    ? `${report.normalPct}% सामान्य रीडिंग`
                    : 'कोई रीडिंग नहीं'}
                </p>
              </div>

              <div className="bg-[#F1F5F9] rounded-2xl p-4 flex flex-col items-center justify-center text-center gap-2">
                {report.totalIncluded === 0 ? (
                  <>
                    <div className="w-12 h-12 rounded-2xl bg-white border border-[#E2E8F0] text-[#475569] flex items-center justify-center">
                      <Activity className="w-6 h-6" />
                    </div>
                    <p className="text-xs font-bold text-[#0F172A]">पहला माप दर्ज करें</p>
                  </>
                ) : hasCritical ? (
                  <>
                    <div className="w-12 h-12 rounded-2xl bg-[#FEE2E2] text-[#DC2626] flex items-center justify-center">
                      <ShieldAlert className="w-6 h-6" />
                    </div>
                    <p className="text-xs font-bold text-[#B91C1C]">
                      {Math.max(1, report.combinedBands.critical)} गंभीर · तुरंत डॉक्टर से मिलें
                    </p>
                  </>
                ) : hasHighOrBorderline ? (
                  <>
                    <div className="w-12 h-12 rounded-2xl bg-[#FEF3C7] text-[#D97706] flex items-center justify-center">
                      <AlertTriangle className="w-6 h-6" />
                    </div>
                    <p className="text-xs font-bold text-[#92400E]">
                      {report.attentionCount} रीडिंग पर ध्यान दें
                    </p>
                  </>
                ) : (
                  <>
                    <div className="w-12 h-12 rounded-2xl bg-[#CCFBF1] text-[#0F766E] flex items-center justify-center">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <p className="text-xs font-bold text-[#0F766E]">
                      सभी रीडिंग सामान्य श्रेणी में
                    </p>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN */}
        <div className="lg:col-span-6 flex flex-col gap-5">
          {/* Card 1: Key Totals & Averages */}
          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#475569]">कुल स्वास्थ्य जाँच (Total)</p>
                <p className="text-3xl font-bold text-[#0F172A] font-mono-num mt-0.5">
                  {report.totalIncluded}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs font-semibold text-[#475569]">ध्यान देने योग्य</p>
                <p
                  className={`text-3xl font-bold font-mono-num mt-0.5 ${
                    report.attentionCount > 0 ? 'text-[#DC2626]' : 'text-[#0F766E]'
                  }`}
                >
                  {report.attentionCount}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1 text-xs">
              <div>
                <span className="text-[#64748B]">औसत रक्तचाप (BP): </span>
                <span className="font-bold font-mono-num text-[#0F172A]">
                  {report.avgSys !== null && report.avgDia !== null
                    ? `${report.avgSys}/${report.avgDia} mmHg`
                    : '—'}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[#64748B]">औसत धड़कन: </span>
                <span className="font-bold font-mono-num text-[#0F172A]">
                  {report.avgHr !== null ? `${report.avgHr} BPM` : '—'}
                </span>
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-[#475569]">नियंत्रित / सामान्य दर</span>
                <span className="font-mono-num text-[#0F172A]">{report.normalPct}%</span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
                <div
                  style={{ width: `${report.normalPct}%` }}
                  className="h-full rounded-full bg-[#2563EB] transition-all"
                />
              </div>
            </div>
          </div>

          {/* Card 2: Last Check & Next Medicine/Check */}
          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#475569]">अंतिम जाँच (Last Check):</span>
              <span className="font-bold font-mono-num text-[#0F172A]">
                {report.latestTimestamp
                  ? formatHindiDateTime(report.latestTimestamp)
                  : 'अभी कोई जाँच नहीं'}
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-3">
              <p
                className={`text-2xl font-bold font-mono-num ${
                  report.latestIsCritical ? 'text-[#DC2626]' : 'text-[#0F172A]'
                }`}
              >
                {report.healthScore !== null ? `${report.healthScore}%` : '—'}
              </p>
              <span
                className={`text-xs font-semibold text-right ${
                  report.latestIsCritical ? 'text-[#DC2626]' : 'text-[#0F766E]'
                }`}
              >
                {report.latestBp && report.latestHr
                  ? `ताज़ा: ${report.latestBp.systolic}/${report.latestBp.diastolic} mmHg · ${report.latestHr.bpm} BPM`
                  : report.latestBp
                  ? `ताज़ा BP: ${report.latestBp.systolic}/${report.latestBp.diastolic} mmHg`
                  : report.latestHr
                  ? `ताज़ा धड़कन: ${report.latestHr.bpm} BPM`
                  : 'नियमित जाँच शुरू करें'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#475569]">
                {report.activeReminders.length > 0 ? 'अगली दवा रिमाइंडर:' : 'अगली जाँच सलाह:'}
              </span>
              <span className="font-bold text-[#0F172A] truncate max-w-[60%]">
                {report.nextReminderText}
              </span>
            </div>

            <div className="flex items-center gap-1.5 pt-0.5">
              <div className="h-2.5 flex-1 rounded-full bg-[#E2E8F0] overflow-hidden">
                <div
                  style={{
                    width: `${
                      report.healthScore !== null ? Math.max(12, report.healthScore) : 0
                    }%`,
                  }}
                  className={`h-full rounded-full transition-all ${
                    report.latestIsCritical ? 'bg-[#EF4444]' : 'bg-[#F59E0B]'
                  }`}
                />
              </div>
              <span className="w-2.5 h-2.5 rounded-sm bg-[#CBD5E1]" />
              <span className="w-2.5 h-2.5 rounded-sm bg-[#E2E8F0]" />
            </div>
          </div>

          {/* Card 3: Dual-Line Trend Chart */}
          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#0F172A]">
                {filter === 'bp'
                  ? 'रक्तचाप (BP) रुझान (Trends)'
                  : filter === 'hr'
                  ? 'हृदय गति (BPM) रुझान (Trends)'
                  : 'रक्तचाप और धड़कन रुझान (Trends)'}
              </h2>
              {report.trendSeries && (
                <div className="flex items-center gap-3 text-[11px] font-semibold text-[#475569]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-0.5 bg-[#EF4444]" />
                    <span>{report.trendSeries.labelA}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-0.5 bg-[#2563EB]" />
                    <span>{report.trendSeries.labelB}</span>
                  </span>
                </div>
              )}
            </div>

            {report.trendSeries ? (
              (() => {
                const { points, mode } = report.trendSeries;
                const w = 440;
                const h = 155;
                const padL = 34;
                const padR = 14;
                const padT = 14;
                const padB = 26;
                const plotW = w - padL - padR;
                const plotH = h - padT - padB;
                const allVals = points.flatMap((p) => [p.valA, p.valB]);
                const minV = Math.max(30, Math.min(...allVals) - 12);
                const maxV = Math.min(240, Math.max(...allVals) + 12);
                const range = Math.max(25, maxV - minV);

                const mapped = points.map((p, idx) => ({
                  ...p,
                  x: padL + (idx / (points.length - 1)) * plotW,
                  yA: padT + plotH - ((p.valA - minV) / range) * plotH,
                  yB: padT + plotH - ((p.valB - minV) / range) * plotH,
                }));

                const pathA = mapped
                  .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yA.toFixed(1)}`)
                  .join(' ');
                const areaA = `${pathA} L ${mapped[mapped.length - 1].x.toFixed(1)} ${(
                  padT + plotH
                ).toFixed(1)} L ${mapped[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
                const pathB = mapped
                  .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yB.toFixed(1)}`)
                  .join(' ');

                const ticks = [minV, Math.round((minV + maxV) / 2), maxV];

                return (
                  <div>
                    <svg
                      viewBox={`0 0 ${w} ${h}`}
                      className="w-full h-auto overflow-visible"
                      role="img"
                      aria-label="BP और BPM रुझान चार्ट"
                    >
                      {ticks.map((t) => {
                        const y = padT + plotH - ((t - minV) / range) * plotH;
                        return (
                          <g key={t}>
                            <line
                              x1={padL}
                              y1={y}
                              x2={w - padR}
                              y2={y}
                              stroke="#E2E8F0"
                              strokeDasharray="3 3"
                            />
                            <text
                              x={padL - 6}
                              y={y + 4}
                              textAnchor="end"
                              className="fill-[#64748B] text-[10px] font-mono-num"
                            >
                              {t}
                            </text>
                          </g>
                        );
                      })}

                      <path d={areaA} fill="#2563EB" opacity="0.09" />
                      <path
                        d={pathA}
                        fill="none"
                        stroke="#EF4444"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d={pathB}
                        fill="none"
                        stroke="#2563EB"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray={mode === 'hr' ? '5 4' : undefined}
                      />

                      {mapped.map((p, idx) => {
                        const active = hoveredPointIdx === idx;
                        return (
                          <g key={p.id}>
                            <circle
                              cx={p.x}
                              cy={p.yA}
                              r={active ? 5 : 3.5}
                              className="fill-[#EF4444] stroke-white cursor-pointer"
                              strokeWidth="1.5"
                              onMouseEnter={() => setHoveredPointIdx(idx)}
                              onMouseLeave={() => setHoveredPointIdx(null)}
                              onClick={() => setHoveredPointIdx(active ? null : idx)}
                            />
                            <circle
                              cx={p.x}
                              cy={p.yB}
                              r={active ? 5 : 3.5}
                              className="fill-[#2563EB] stroke-white cursor-pointer"
                              strokeWidth="1.5"
                              onMouseEnter={() => setHoveredPointIdx(idx)}
                              onMouseLeave={() => setHoveredPointIdx(null)}
                              onClick={() => setHoveredPointIdx(active ? null : idx)}
                            />
                            {(idx === 0 ||
                              idx === mapped.length - 1 ||
                              idx === Math.floor(mapped.length / 2)) && (
                              <text
                                x={p.x}
                                y={h - 6}
                                textAnchor="middle"
                                className="fill-[#64748B] text-[10px]"
                              >
                                {p.date}
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </svg>

                    {hoveredPointIdx !== null && mapped[hoveredPointIdx] && (
                      <div className="mt-2 px-3 py-1.5 rounded-xl bg-[#F1F5F9] flex items-center justify-between text-xs">
                        <span className="text-[#475569]">{mapped[hoveredPointIdx].date}</span>
                        <span className="font-mono-num font-bold text-[#0F172A]">
                          {mode === 'bp'
                            ? `${mapped[hoveredPointIdx].valA}/${mapped[hoveredPointIdx].valB} mmHg`
                            : `${mapped[hoveredPointIdx].valA} BPM`}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()
            ) : (
              <div className="h-[130px] rounded-2xl bg-[#F8FAFC] border border-dashed border-[#CBD5E1] flex flex-col items-center justify-center text-center px-4">
                <p className="text-xs font-semibold text-[#1E293B]">
                  {filter === 'bp'
                    ? 'BP ट्रेंड ग्राफ़ के लिए कम से कम 2 रक्तचाप रीडिंग दर्ज करें'
                    : filter === 'hr'
                    ? 'BPM ट्रेंड ग्राफ़ के लिए कम से कम 2 हृदय गति रीडिंग दर्ज करें'
                    : 'ट्रेंड ग्राफ़ के लिए कम से कम 2 BP या BPM रीडिंग दर्ज करें'}
                </p>
                <p className="text-[11px] text-[#64748B] mt-1">
                  नियमित रीडिंग जोड़ने पर यहाँ समय के साथ उतार-चढ़ाव का ग्राफ़ दिखेगा।
                </p>
              </div>
            )}
          </div>

          {/* Card 4: All Necessary User Health Information & Actionable Takeaways */}
          <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3.5">
            <h2 className="text-sm font-bold text-[#0F172A]">
              स्वास्थ्य की मुख्य जानकारी और आवश्यक बातें
            </h2>

            <div className="space-y-3 text-xs sm:text-sm">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0 mt-0.5">
                  <Activity className="w-4 h-4" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="font-bold text-[#0F172A]">
                    रक्तचाप (BP):{' '}
                    {report.latestBp
                      ? `${report.latestBp.systolic}/${report.latestBp.diastolic} mmHg`
                      : 'अभी दर्ज नहीं'}
                  </p>
                  <p className="text-xs text-[#475569] leading-relaxed">{report.bpDetailLine}</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center shrink-0 mt-0.5">
                  <HeartPulse className="w-4 h-4" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="font-bold text-[#0F172A]">
                    हृदय गति (BPM):{' '}
                    {report.latestHr ? `${report.latestHr.bpm} BPM` : 'अभी दर्ज नहीं'}
                  </p>
                  <p className="text-xs text-[#475569] leading-relaxed">{report.hrDetailLine}</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-xl bg-[#F0FDFA] text-[#0F766E] flex items-center justify-center shrink-0 mt-0.5">
                  {report.activeReminders.length > 0 ? (
                    <Pill className="w-4 h-4" />
                  ) : (
                    <Stethoscope className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="font-bold text-[#0F172A]">{report.medDetailTitle}</p>
                  <p className="text-xs text-[#475569] leading-relaxed">{report.medDetailLine}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
