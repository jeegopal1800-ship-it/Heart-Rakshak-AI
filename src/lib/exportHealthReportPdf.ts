import { jsPDF } from 'jspdf';
import {
  formatHindiDateTime,
  formatHindiTime12h,
  getLocalDateKey,
  safeTimestamp,
} from './healthUtils';
import {
  BandKey,
  ComputedHealthReport,
  getContextualBpNote,
  getContextualHeartRateNote,
} from './healthReportAnalytics';
import {
  ACTIVITY_LABELS,
  ARM_LABELS,
  LanguageMode,
  MEDICATION_MEAL_LABELS,
  POSTURE_LABELS,
} from '../types/health';

const PAGE_W = 1240;
const PAGE_H = 1754;
const FONT_FAMILY = '"Noto Sans Devanagari", "Plus Jakarta Sans", system-ui, sans-serif';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fillStyle: string,
  strokeStyle?: string,
  lineWidth = 1.5
) {
  drawRoundedRect(ctx, x, y, w, h, r);
  ctx.fillStyle = fillStyle;
  ctx.fill();
  if (strokeStyle) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 4
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) {
          lines[lines.length - 1] = `${lines[lines.length - 1].slice(0, -1)}…`;
          return lines;
        }
      }
      current = word;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function drawDonutRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  lineWidth: number,
  segments: { color: string; fraction: number }[],
  dimmed: boolean
) {
  ctx.save();
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'butt';
  ctx.strokeStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  let startAngle = -Math.PI / 2;
  ctx.globalAlpha = dimmed ? 0.35 : 1;
  for (const seg of segments) {
    if (seg.fraction <= 0) continue;
    const sweep = seg.fraction * Math.PI * 2;
    ctx.strokeStyle = seg.color;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, startAngle + sweep);
    ctx.stroke();
    startAngle += sweep;
  }
  ctx.restore();
}

function renderDashboardPage(
  report: ComputedHealthReport,
  userName: string | null | undefined
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('PDF कैनवास प्रारंभ नहीं हो सका।');
  }

  // Outer light slate page canvas
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  // Outer white report container
  const pad = 44;
  const sheetW = PAGE_W - pad * 2;
  const sheetH = PAGE_H - pad * 2;
  fillRoundedRect(ctx, pad, pad, sheetW, sheetH, 28, '#FFFFFF', '#CBD5E1', 2);

  // Header band
  const headerH = 128;
  fillRoundedRect(ctx, pad, pad, sheetW, headerH, 28, '#FFFFFF');
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(pad, pad + headerH, sheetW, 2);

  const reportTitle =
    report.filter === 'bp'
      ? 'रक्तचाप (BP) स्वास्थ्य रिपोर्ट'
      : report.filter === 'hr'
      ? 'हृदय गति (BPM) स्वास्थ्य रिपोर्ट'
      : 'हृदय और रक्तचाप स्वास्थ्य रिपोर्ट';

  ctx.fillStyle = '#0F172A';
  ctx.font = `700 34px ${FONT_FAMILY}`;
  ctx.fillText(reportTitle, pad + 36, pad + 56);

  ctx.fillStyle = '#475569';
  ctx.font = `500 20px ${FONT_FAMILY}`;
  const subTitle = `उपयोगकर्ता: ${userName?.trim() || 'व्यक्तिगत स्वास्थ्य डायरी'}  ·  रिपोर्ट दिनांक: ${formatHindiDateTime(
    new Date().toISOString()
  )}`;
  ctx.fillText(subTitle, pad + 36, pad + 96);

  // Right badge in header
  fillRoundedRect(ctx, pad + sheetW - 255, pad + 34, 218, 54, 14, '#EFF6FF', '#BFDBFE', 1.5);
  ctx.fillStyle = '#1D4ED8';
  ctx.font = `700 18px ${FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.fillText('Heart Rakshak AI', pad + sheetW - 146, pad + 67);
  ctx.textAlign = 'left';

  // Inner Bento Slate Backing
  const bodyX = pad + 26;
  const bodyY = pad + headerH + 26;
  const bodyW = sheetW - 52;
  const bodyH = sheetH - headerH - 134;
  fillRoundedRect(ctx, bodyX, bodyY, bodyW, bodyH, 22, '#F1F5F9');

  const colGap = 24;
  const colW = (bodyW - 48 - colGap) / 2;
  const leftX = bodyX + 24;
  const rightX = leftX + colW + colGap;
  const innerY = bodyY + 24;
  const innerH = bodyH - 48;

  // ================= LEFT COLUMN =================
  fillRoundedRect(ctx, leftX, innerY, colW, innerH, 20, '#FFFFFF', '#E2E8F0', 1.5);

  const donutSegments = (() => {
    const total = report.totalIncluded;
    if (total === 0) {
      return [
        { color: '#22C55E', fraction: 0.32 },
        { color: '#F59E0B', fraction: 0.24 },
        { color: '#EF4444', fraction: 0.22 },
        { color: '#2563EB', fraction: 0.22 },
      ];
    }
    return [
      { color: '#22C55E', fraction: report.combinedBands.normal / total },
      { color: '#F59E0B', fraction: report.combinedBands.borderline / total },
      {
        color: '#EF4444',
        fraction: (report.combinedBands.critical + report.combinedBands.high) / total,
      },
      { color: '#2563EB', fraction: report.combinedBands.low / total },
    ].filter((s) => s.fraction > 0);
  })();

  const ringCx = leftX + colW / 2;
  const ringCy = innerY + 195;
  drawDonutRing(ctx, ringCx, ringCy, 132, 28, donutSegments, report.totalIncluded === 0);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#475569';
  ctx.font = `600 22px ${FONT_FAMILY}`;
  ctx.fillText('हृदय स्वास्थ्य', ringCx, ringCy - 30);

  ctx.fillStyle = report.latestIsCritical ? '#DC2626' : '#0F172A';
  ctx.font = `700 60px ${FONT_FAMILY}`;
  ctx.fillText(report.healthScore !== null ? `${report.healthScore}%` : '—', ringCx, ringCy + 35);

  // Small blue emblem under %
  ctx.fillStyle = '#EFF6FF';
  ctx.beginPath();
  ctx.arc(ringCx, ringCy + 76, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#2563EB';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(ringCx, ringCy + 76, 11, -Math.PI * 0.25, Math.PI * 1.25);
  ctx.stroke();

  // Ring Legend
  ctx.font = `600 16px ${FONT_FAMILY}`;
  const legendItems = [
    { color: '#22C55E', text: `सामान्य (${report.combinedBands.normal})` },
    { color: '#F59E0B', text: `ध्यान दें (${report.combinedBands.borderline})` },
    {
      color: '#EF4444',
      text: `उच्च/गंभीर (${report.combinedBands.high + report.combinedBands.critical})`,
    },
    { color: '#2563EB', text: `कम (${report.combinedBands.low})` },
  ];
  let lx = leftX + 34;
  const ly = innerY + 372;
  ctx.textAlign = 'left';
  legendItems.forEach((item, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const ix = lx + col * 245;
    const iy = ly + row * 28;
    fillRoundedRect(ctx, ix, iy - 13, 14, 14, 3, item.color);
    ctx.fillStyle = '#475569';
    ctx.fillText(item.text, ix + 22, iy);
  });

  // Divider
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(leftX + 24, innerY + 428, colW - 48, 2);

  // Paired Bar Chart
  const barTitleY = innerY + 468;
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 22px ${FONT_FAMILY}`;
  ctx.fillText(`समग्र स्थिति विभाजन · ${report.totalIncluded} माप`, leftX + 28, barTitleY);

  // Bar legend
  fillRoundedRect(ctx, leftX + colW - 155, barTitleY - 14, 14, 14, 3, '#2563EB');
  ctx.fillStyle = '#475569';
  ctx.font = `600 16px ${FONT_FAMILY}`;
  ctx.fillText('BP', leftX + colW - 135, barTitleY - 1);

  fillRoundedRect(ctx, leftX + colW - 92, barTitleY - 14, 14, 14, 3, '#F59E0B');
  ctx.fillText('BPM', leftX + colW - 72, barTitleY - 1);

  const barBoxX = leftX + 28;
  const barBoxY = barTitleY + 20;
  const barBoxW = colW - 56;
  const barBoxH = 265;
  fillRoundedRect(ctx, barBoxX, barBoxY, barBoxW, barBoxH, 16, '#F8FAFC', '#E2E8F0', 1.5);

  const barCats: { key: BandKey; label: string; bp: number; hr: number }[] = [
    { key: 'critical', label: 'गंभीर', bp: report.bpBands.critical, hr: report.hrBands.critical },
    { key: 'high', label: 'उच्च', bp: report.bpBands.high, hr: report.hrBands.high },
    {
      key: 'borderline',
      label: 'ध्यान दें',
      bp: report.bpBands.borderline,
      hr: report.hrBands.borderline,
    },
    { key: 'normal', label: 'सामान्य', bp: report.bpBands.normal, hr: report.hrBands.normal },
    { key: 'low', label: 'कम', bp: report.bpBands.low, hr: report.hrBands.low },
  ];

  const maxBar = Math.max(1, ...barCats.flatMap((c) => [c.bp, c.hr]));
  const baseLineY = barBoxY + 214;
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(barBoxX + 18, baseLineY);
  ctx.lineTo(barBoxX + barBoxW - 18, baseLineY);
  ctx.stroke();

  const catSlotW = (barBoxW - 36) / barCats.length;
  barCats.forEach((cat, idx) => {
    const slotCenter = barBoxX + 18 + catSlotW * idx + catSlotW / 2;
    const bpH = cat.bp === 0 ? 10 : Math.max(26, (cat.bp / maxBar) * 155);
    const hrH = cat.hr === 0 ? 10 : Math.max(26, (cat.hr / maxBar) * 155);

    fillRoundedRect(
      ctx,
      slotCenter - 22,
      baseLineY - bpH,
      18,
      bpH,
      5,
      cat.bp > 0 ? '#2563EB' : '#CBD5E1'
    );
    fillRoundedRect(
      ctx,
      slotCenter + 4,
      baseLineY - hrH,
      18,
      hrH,
      5,
      cat.hr > 0 ? (cat.key === 'critical' ? '#EF4444' : '#F59E0B') : '#CBD5E1'
    );

    ctx.textAlign = 'center';
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 15px ${FONT_FAMILY}`;
    if (cat.bp > 0) ctx.fillText(String(cat.bp), slotCenter - 13, baseLineY - bpH - 7);
    if (cat.hr > 0) ctx.fillText(String(cat.hr), slotCenter + 13, baseLineY - hrH - 7);

    ctx.fillStyle = '#475569';
    ctx.font = `600 16px ${FONT_FAMILY}`;
    ctx.fillText(cat.label, slotCenter, baseLineY + 28);
  });
  ctx.textAlign = 'left';

  // Bottom Two Mini Cards inside Left Column
  const miniTitleY = barBoxY + barBoxH + 46;
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 22px ${FONT_FAMILY}`;
  ctx.fillText('प्रमुख स्वास्थ्य स्थिति सारांश', leftX + 28, miniTitleY);

  const miniY = miniTitleY + 22;
  const miniW = (colW - 56 - 18) / 2;
  const miniH = innerY + innerH - miniY - 26;

  // Mini Card Left: Distribution Ring
  fillRoundedRect(ctx, leftX + 28, miniY, miniW, miniH, 18, '#F1F5F9');
  drawDonutRing(
    ctx,
    leftX + 28 + miniW / 2,
    miniY + miniH / 2 - 18,
    46,
    18,
    donutSegments,
    report.totalIncluded === 0
  );
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 18px ${FONT_FAMILY}`;
  ctx.fillText(
    report.totalIncluded > 0 ? `${report.normalPct}% सामान्य रीडिंग` : 'कोई रीडिंग नहीं',
    leftX + 28 + miniW / 2,
    miniY + miniH - 28
  );

  // Mini Card Right: Alert Status Tile
  const miniRightX = leftX + 28 + miniW + 18;
  fillRoundedRect(ctx, miniRightX, miniY, miniW, miniH, 18, '#F1F5F9');
  const iconCx = miniRightX + miniW / 2;
  const iconCy = miniY + miniH / 2 - 22;
  const statusBg =
    report.totalIncluded === 0
      ? '#FFFFFF'
      : report.latestIsCritical || report.combinedBands.critical > 0
      ? '#FEE2E2'
      : report.attentionCount > 0
      ? '#FEF3C7'
      : '#CCFBF1';
  const statusFg =
    report.totalIncluded === 0
      ? '#475569'
      : report.latestIsCritical || report.combinedBands.critical > 0
      ? '#DC2626'
      : report.attentionCount > 0
      ? '#D97706'
      : '#0F766E';

  fillRoundedRect(ctx, iconCx - 34, iconCy - 34, 68, 68, 18, statusBg);
  ctx.fillStyle = statusFg;
  ctx.font = `700 34px ${FONT_FAMILY}`;
  ctx.fillText(
    report.totalIncluded === 0
      ? '•'
      : report.latestIsCritical || report.combinedBands.critical > 0
      ? '!'
      : report.attentionCount > 0
      ? '▲'
      : '✓',
    iconCx,
    iconCy + 12
  );

  ctx.fillStyle = statusFg;
  ctx.font = `700 17px ${FONT_FAMILY}`;
  const miniHeadline =
    report.totalIncluded === 0
      ? 'पहला माप दर्ज करें'
      : report.latestIsCritical || report.combinedBands.critical > 0
      ? `${Math.max(1, report.combinedBands.critical)} गंभीर · डॉक्टर से मिलें`
      : report.attentionCount > 0
      ? `${report.attentionCount} रीडिंग पर ध्यान दें`
      : 'सभी रीडिंग सामान्य हैं';
  ctx.fillText(miniHeadline, iconCx, miniY + miniH - 28);
  ctx.textAlign = 'left';

  // ================= RIGHT COLUMN =================
  let curY = innerY;

  // Card R1: Totals & Averages
  const r1H = 228;
  fillRoundedRect(ctx, rightX, curY, colW, r1H, 20, '#FFFFFF', '#E2E8F0', 1.5);
  ctx.fillStyle = '#475569';
  ctx.font = `600 18px ${FONT_FAMILY}`;
  ctx.fillText('कुल स्वास्थ्य जाँच (Total)', rightX + 26, curY + 38);
  ctx.textAlign = 'right';
  ctx.fillText('ध्यान देने योग्य', rightX + colW - 26, curY + 38);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 44px ${FONT_FAMILY}`;
  ctx.fillText(String(report.totalIncluded), rightX + 26, curY + 86);

  ctx.textAlign = 'right';
  ctx.fillStyle = report.attentionCount > 0 ? '#DC2626' : '#0F766E';
  ctx.fillText(String(report.attentionCount), rightX + colW - 26, curY + 86);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#475569';
  ctx.font = `600 17px ${FONT_FAMILY}`;
  ctx.fillText(
    `औसत BP: ${
      report.avgSys !== null && report.avgDia !== null
        ? `${report.avgSys}/${report.avgDia} mmHg`
        : '—'
    }`,
    rightX + 26,
    curY + 128
  );
  ctx.textAlign = 'right';
  ctx.fillText(
    `औसत धड़कन: ${report.avgHr !== null ? `${report.avgHr} BPM` : '—'}`,
    rightX + colW - 26,
    curY + 128
  );

  ctx.textAlign = 'left';
  ctx.fillStyle = '#475569';
  ctx.font = `600 17px ${FONT_FAMILY}`;
  ctx.fillText('नियंत्रित / सामान्य दर', rightX + 26, curY + 168);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0F172A';
  ctx.fillText(`${report.normalPct}%`, rightX + colW - 26, curY + 168);
  ctx.textAlign = 'left';

  fillRoundedRect(ctx, rightX + 26, curY + 184, colW - 52, 16, 8, '#E2E8F0');
  if (report.normalPct > 0) {
    fillRoundedRect(
      ctx,
      rightX + 26,
      curY + 184,
      Math.max(18, ((colW - 52) * report.normalPct) / 100),
      16,
      8,
      '#2563EB'
    );
  }

  curY += r1H + 20;

  // Card R2: Last Check & Next Medicine/Check
  const r2H = 192;
  fillRoundedRect(ctx, rightX, curY, colW, r2H, 20, '#FFFFFF', '#E2E8F0', 1.5);
  ctx.fillStyle = '#475569';
  ctx.font = `600 17px ${FONT_FAMILY}`;
  ctx.fillText('अंतिम जाँच (Last Check):', rightX + 26, curY + 38);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 17px ${FONT_FAMILY}`;
  ctx.fillText(
    report.latestTimestamp ? formatHindiDateTime(report.latestTimestamp) : 'अभी कोई जाँच नहीं',
    rightX + colW - 26,
    curY + 38
  );

  ctx.textAlign = 'left';
  ctx.fillStyle = report.latestIsCritical ? '#DC2626' : '#0F172A';
  ctx.font = `700 36px ${FONT_FAMILY}`;
  ctx.fillText(
    report.healthScore !== null ? `${report.healthScore}%` : '—',
    rightX + 26,
    curY + 86
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = report.latestIsCritical ? '#DC2626' : '#0F766E';
  ctx.font = `700 16px ${FONT_FAMILY}`;
  const latestRightSummary =
    report.latestBp && report.latestHr
      ? `ताज़ा: ${report.latestBp.systolic}/${report.latestBp.diastolic} mmHg · ${report.latestHr.bpm} BPM`
      : report.latestBp
      ? `ताज़ा BP: ${report.latestBp.systolic}/${report.latestBp.diastolic} mmHg`
      : report.latestHr
      ? `ताज़ा धड़कन: ${report.latestHr.bpm} BPM`
      : 'नियमित जाँच शुरू करें';
  ctx.fillText(latestRightSummary, rightX + colW - 26, curY + 82);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#475569';
  ctx.font = `600 17px ${FONT_FAMILY}`;
  ctx.fillText(
    report.activeReminders.length > 0 ? 'अगली दवा:' : 'अगली जाँच सलाह:',
    rightX + 26,
    curY + 126
  );
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 17px ${FONT_FAMILY}`;
  ctx.fillText(report.nextReminderText.slice(0, 34), rightX + colW - 26, curY + 126);
  ctx.textAlign = 'left';

  const trackW = colW - 92;
  fillRoundedRect(ctx, rightX + 26, curY + 148, trackW, 16, 8, '#E2E8F0');
  if (report.healthScore !== null && report.healthScore > 0) {
    fillRoundedRect(
      ctx,
      rightX + 26,
      curY + 148,
      Math.max(24, (trackW * report.healthScore) / 100),
      16,
      8,
      report.latestIsCritical ? '#EF4444' : '#F59E0B'
    );
  }
  fillRoundedRect(ctx, rightX + 26 + trackW + 10, curY + 148, 16, 16, 4, '#CBD5E1');
  fillRoundedRect(ctx, rightX + 26 + trackW + 32, curY + 148, 16, 16, 4, '#E2E8F0');

  curY += r2H + 20;

  // Card R3: Dual-Line Trend Chart
  const r3H = 290;
  fillRoundedRect(ctx, rightX, curY, colW, r3H, 20, '#FFFFFF', '#E2E8F0', 1.5);
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 21px ${FONT_FAMILY}`;
  ctx.fillText('रक्तचाप और धड़कन रुझान (Trends)', rightX + 26, curY + 38);

  if (report.trendSeries) {
    const { points, labelA, labelB, mode } = report.trendSeries;
    ctx.font = `600 14px ${FONT_FAMILY}`;
    ctx.fillStyle = '#EF4444';
    ctx.fillRect(rightX + 26, curY + 56, 16, 4);
    ctx.fillStyle = '#475569';
    ctx.fillText(labelA, rightX + 48, curY + 62);

    ctx.fillStyle = '#2563EB';
    ctx.fillRect(rightX + 220, curY + 56, 16, 4);
    ctx.fillStyle = '#475569';
    ctx.fillText(labelB, rightX + 242, curY + 62);

    const chartX = rightX + 64;
    const chartY = curY + 84;
    const chartW = colW - 92;
    const chartH = 162;

    const allVals = points.flatMap((p) => [p.valA, p.valB]);
    const minV = Math.max(30, Math.min(...allVals) - 12);
    const maxV = Math.min(240, Math.max(...allVals) + 12);
    const range = Math.max(25, maxV - minV);

    const ticks = [minV, Math.round((minV + maxV) / 2), maxV];
    ctx.font = `600 14px ${FONT_FAMILY}`;
    for (const tick of ticks) {
      const y = chartY + chartH - ((tick - minV) / range) * chartH;
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(chartX, y);
      ctx.lineTo(chartX + chartW, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#64748B';
      ctx.textAlign = 'right';
      ctx.fillText(String(tick), chartX - 10, y + 5);
    }
    ctx.textAlign = 'left';

    const mapped = points.map((p, idx) => ({
      ...p,
      px: chartX + (idx / (points.length - 1)) * chartW,
      pyA: chartY + chartH - ((p.valA - minV) / range) * chartH,
      pyB: chartY + chartH - ((p.valB - minV) / range) * chartH,
    }));

    // Shaded area under curve A
    ctx.fillStyle = 'rgba(37, 99, 235, 0.08)';
    ctx.beginPath();
    ctx.moveTo(mapped[0].px, mapped[0].pyA);
    for (let i = 1; i < mapped.length; i++) {
      ctx.lineTo(mapped[i].px, mapped[i].pyA);
    }
    ctx.lineTo(mapped[mapped.length - 1].px, chartY + chartH);
    ctx.lineTo(mapped[0].px, chartY + chartH);
    ctx.closePath();
    ctx.fill();

    // Curve B (blue)
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 3.5;
    if (mode === 'hr') ctx.setLineDash([7, 6]);
    ctx.beginPath();
    mapped.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.px, p.pyB) : ctx.lineTo(p.px, p.pyB)));
    ctx.stroke();
    ctx.setLineDash([]);

    // Curve A (red)
    ctx.strokeStyle = '#EF4444';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    mapped.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.px, p.pyA) : ctx.lineTo(p.px, p.pyA)));
    ctx.stroke();

    mapped.forEach((p, idx) => {
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.arc(p.px, p.pyA, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#2563EB';
      ctx.beginPath();
      ctx.arc(p.px, p.pyB, 5, 0, Math.PI * 2);
      ctx.fill();

      if (idx === 0 || idx === mapped.length - 1 || idx === Math.floor(mapped.length / 2)) {
        ctx.fillStyle = '#64748B';
        ctx.textAlign = 'center';
        ctx.font = `500 14px ${FONT_FAMILY}`;
        ctx.fillText(p.date, p.px, chartY + chartH + 26);
      }
    });
    ctx.textAlign = 'left';
  } else {
    fillRoundedRect(ctx, rightX + 26, curY + 62, colW - 52, 198, 14, '#F8FAFC', '#CBD5E1', 1.5);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#1E293B';
    ctx.font = `600 18px ${FONT_FAMILY}`;
    ctx.fillText('ट्रेंड ग्राफ़ के लिए कम से कम 2 रीडिंग आवश्यक हैं', rightX + colW / 2, curY + 155);
    ctx.textAlign = 'left';
  }

  curY += r3H + 20;

  // Card R4: Necessary User Health Info & Takeaways
  const r4H = innerY + innerH - curY;
  fillRoundedRect(ctx, rightX, curY, colW, r4H, 20, '#FFFFFF', '#E2E8F0', 1.5);
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 21px ${FONT_FAMILY}`;
  ctx.fillText('स्वास्थ्य की मुख्य जानकारी और आवश्यक बातें', rightX + 26, curY + 38);

  const infoItems = [
    {
      bg: '#EFF6FF',
      fg: '#2563EB',
      symbol: 'BP',
      title: `रक्तचाप (BP): ${
        report.latestBp
          ? `${report.latestBp.systolic}/${report.latestBp.diastolic} mmHg`
          : 'अभी दर्ज नहीं'
      }`,
      body: report.bpDetailLine,
    },
    {
      bg: '#FEF2F2',
      fg: '#DC2626',
      symbol: '♥',
      title: `हृदय गति (BPM): ${report.latestHr ? `${report.latestHr.bpm} BPM` : 'अभी दर्ज नहीं'}`,
      body: report.hrDetailLine,
    },
    {
      bg: '#F0FDFA',
      fg: '#0F766E',
      symbol: '+',
      title: report.medDetailTitle,
      body: report.medDetailLine,
    },
  ];

  let itemY = curY + 62;
  for (const item of infoItems) {
    fillRoundedRect(ctx, rightX + 26, itemY, 42, 42, 12, item.bg);
    ctx.textAlign = 'center';
    ctx.fillStyle = item.fg;
    ctx.font = `700 16px ${FONT_FAMILY}`;
    ctx.fillText(item.symbol, rightX + 47, itemY + 27);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#0F172A';
    ctx.font = `700 17px ${FONT_FAMILY}`;
    ctx.fillText(item.title, rightX + 82, itemY + 18);

    ctx.fillStyle = '#475569';
    ctx.font = `500 15px ${FONT_FAMILY}`;
    const lines = wrapTextLines(ctx, item.body, colW - 112, 5);
    lines.forEach((line, lIdx) => {
      ctx.fillText(line, rightX + 82, itemY + 42 + lIdx * 21);
    });

    itemY += 46 + lines.length * 21 + 12;
  }

  // Bottom Disclaimer Footer
  const footerY = pad + sheetH - 58;
  ctx.fillStyle = '#64748B';
  ctx.font = `500 15px ${FONT_FAMILY}`;
  ctx.fillText(
    'महत्वपूर्ण सूचना: Heart Rakshak AI एक शैक्षिक स्वास्थ्य ट्रैकिंग रिपोर्ट है। यह डॉक्टर के चिकित्सीय निदान का विकल्प नहीं है। आपातकाल में 112 पर कॉल करें।',
    pad + 36,
    footerY + 24
  );

  return canvas;
}

function renderReadingsLogPage(
  report: ComputedHealthReport,
  userName: string | null | undefined,
  languageMode: LanguageMode
): HTMLCanvasElement | null {
  const combined = [
    ...report.activeHr.map((item) => ({
      kind: 'hr' as const,
      time: safeTimestamp(item.measuredAt),
      item,
    })),
    ...report.activeBp.map((item) => ({
      kind: 'bp' as const,
      time: safeTimestamp(item.measuredAt),
      item,
    })),
  ].sort((a, b) => b.time - a.time);

  if (combined.length === 0 && report.activeReminders.length === 0) {
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  const pad = 44;
  const sheetW = PAGE_W - pad * 2;
  const sheetH = PAGE_H - pad * 2;
  fillRoundedRect(ctx, pad, pad, sheetW, sheetH, 28, '#FFFFFF', '#CBD5E1', 2);

  ctx.fillStyle = '#0F172A';
  ctx.font = `700 30px ${FONT_FAMILY}`;
  ctx.fillText('विस्तृत स्वास्थ्य माप और दवा विवरण (पृष्ठ 2)', pad + 36, pad + 62);

  ctx.fillStyle = '#475569';
  ctx.font = `500 18px ${FONT_FAMILY}`;
  ctx.fillText(
    `उपयोगकर्ता: ${userName?.trim() || 'व्यक्तिगत स्वास्थ्य डायरी'} · कुल रीडिंग: ${combined.length}`,
    pad + 36,
    pad + 98
  );

  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(pad + 36, pad + 118, sheetW - 72, 2);

  let y = pad + 150;

  if (report.activeReminders.length > 0) {
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 22px ${FONT_FAMILY}`;
    ctx.fillText('दैनिक दवा रिमाइंडर सूची', pad + 36, y);
    y += 18;

    const todayKey = getLocalDateKey();
    for (const rem of report.activeReminders.slice(0, 5)) {
      fillRoundedRect(ctx, pad + 36, y, sheetW - 72, 54, 12, '#F8FAFC', '#E2E8F0', 1.2);
      ctx.fillStyle = '#0F172A';
      ctx.font = `700 18px ${FONT_FAMILY}`;
      ctx.fillText(
        `${rem.reminderTime} (${formatHindiTime12h(rem.reminderTime, languageMode)}) — ${rem.medicineName}`,
        pad + 54,
        y + 33
      );

      ctx.textAlign = 'right';
      ctx.fillStyle = rem.lastTakenDate === todayKey ? '#0F766E' : '#475569';
      ctx.font = `600 16px ${FONT_FAMILY}`;
      ctx.fillText(
        `${rem.dosage ? `${rem.dosage} · ` : ''}${
          MEDICATION_MEAL_LABELS[rem.mealTiming]?.[languageMode] ??
          MEDICATION_MEAL_LABELS.anytime[languageMode]
        } · ${rem.lastTakenDate === todayKey ? 'आज ली गई ✓' : 'लंबित'}`,
        pad + sheetW - 54,
        y + 33
      );
      ctx.textAlign = 'left';
      y += 64;
    }
    y += 16;
  }

  if (combined.length > 0) {
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 22px ${FONT_FAMILY}`;
    ctx.fillText('ताज़ा BP और BPM माप लॉग (नवीनतम पहले)', pad + 36, y);
    y += 20;

    // Table Header
    fillRoundedRect(ctx, pad + 36, y, sheetW - 72, 46, 10, '#0F172A');
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 16px ${FONT_FAMILY}`;
    ctx.fillText('दिनांक व समय', pad + 54, y + 29);
    ctx.fillText('प्रकार', pad + 305, y + 29);
    ctx.fillText('मान (Reading)', pad + 440, y + 29);
    ctx.fillText('स्थिति व संदर्भ', pad + 640, y + 29);
    y += 54;

    const maxRows = Math.floor((pad + sheetH - 95 - y) / 62);
    for (const entry of combined.slice(0, maxRows)) {
      fillRoundedRect(ctx, pad + 36, y, sheetW - 72, 54, 10, '#F8FAFC', '#E2E8F0', 1);

      if (entry.kind === 'bp') {
        const bp = entry.item;
        const note = getContextualBpNote(bp.systolic, bp.diastolic, languageMode);
        ctx.fillStyle = '#1E293B';
        ctx.font = `500 15px ${FONT_FAMILY}`;
        ctx.fillText(formatHindiDateTime(bp.measuredAt), pad + 54, y + 33);

        ctx.fillStyle = '#2563EB';
        ctx.font = `700 15px ${FONT_FAMILY}`;
        ctx.fillText('रक्तचाप (BP)', pad + 305, y + 33);

        ctx.fillStyle = '#0F172A';
        ctx.font = `700 17px ${FONT_FAMILY}`;
        ctx.fillText(`${bp.systolic}/${bp.diastolic} mmHg`, pad + 440, y + 33);

        ctx.fillStyle =
          note.tone === 'critical' ? '#DC2626' : note.tone === 'normal' ? '#0F766E' : '#B45309';
        ctx.font = `600 14px ${FONT_FAMILY}`;
        const detail = `${note.label} · ${ARM_LABELS[bp.arm]?.[languageMode] ?? ARM_LABELS[bp.arm]?.hi} · ${
          POSTURE_LABELS[bp.posture]?.[languageMode] ?? POSTURE_LABELS[bp.posture]?.hi
        }`;
        ctx.fillText(detail.slice(0, 50), pad + 640, y + 33);
      } else {
        const hr = entry.item;
        const note = getContextualHeartRateNote(hr.bpm, hr.activityState, languageMode);
        ctx.fillStyle = '#1E293B';
        ctx.font = `500 15px ${FONT_FAMILY}`;
        ctx.fillText(formatHindiDateTime(hr.measuredAt), pad + 54, y + 33);

        ctx.fillStyle = '#DC2626';
        ctx.font = `700 15px ${FONT_FAMILY}`;
        ctx.fillText('हृदय गति', pad + 305, y + 33);

        ctx.fillStyle = '#0F172A';
        ctx.font = `700 17px ${FONT_FAMILY}`;
        ctx.fillText(`${hr.bpm} BPM`, pad + 440, y + 33);

        ctx.fillStyle =
          note.tone === 'critical' ? '#DC2626' : note.tone === 'normal' ? '#0F766E' : '#B45309';
        ctx.font = `600 14px ${FONT_FAMILY}`;
        const detail = `${note.label} · ${
          ACTIVITY_LABELS[hr.activityState]?.[languageMode] ?? ACTIVITY_LABELS[hr.activityState]?.hi
        }`;
        ctx.fillText(detail.slice(0, 50), pad + 640, y + 33);
      }

      y += 62;
    }
  }

  ctx.fillStyle = '#64748B';
  ctx.font = `500 15px ${FONT_FAMILY}`;
  ctx.fillText(
    'Heart Rakshak AI · व्यक्तिगत स्वास्थ्य रिकॉर्ड सारांश (केवल शैक्षिक व चिकित्सक परामर्श सहायता हेतु)',
    pad + 36,
    pad + sheetH - 36
  );

  return canvas;
}

export async function exportHealthReportPdf(params: {
  report: ComputedHealthReport;
  userName?: string | null;
  languageMode: LanguageMode;
}): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready.catch(() => undefined);
  }

  const page1Canvas = renderDashboardPage(params.report, params.userName);
  const page2Canvas = renderReadingsLogPage(params.report, params.userName, params.languageMode);

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
    compress: true,
  });

  const pdfW = pdf.internal.pageSize.getWidth();
  const pdfH = pdf.internal.pageSize.getHeight();

  pdf.addImage(page1Canvas.toDataURL('image/png', 1.0), 'PNG', 0, 0, pdfW, pdfH, undefined, 'FAST');

  if (page2Canvas) {
    pdf.addPage('a4', 'portrait');
    pdf.addImage(
      page2Canvas.toDataURL('image/png', 1.0),
      'PNG',
      0,
      0,
      pdfW,
      pdfH,
      undefined,
      'FAST'
    );
  }

  const suffix = params.report.filter === 'bp' ? 'bp-' : params.report.filter === 'hr' ? 'bpm-' : '';
  const fileName = `heart-rakshak-${suffix}report-${getLocalDateKey()}.pdf`;
  const androidBridge = (
    window as unknown as {
      HeartRakshakAndroid?: {
        saveBase64File?: (fileName: string, mimeType: string, base64Data: string) => void;
      };
    }
  ).HeartRakshakAndroid;

  if (androidBridge?.saveBase64File) {
    const dataUri = pdf.output('datauristring');
    const commaIdx = dataUri.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : dataUri;
    androidBridge.saveBase64File(fileName, 'application/pdf', base64);
    return;
  }

  const pdfBlob = pdf.output('blob');
  const url = URL.createObjectURL(pdfBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
