import {
  formatHindiDateTime,
  formatHindiTime12h,
  formatShortHindiDate,
  getLocalDateKey,
  safeTimestamp,
} from './healthUtils';
import {
  ACTIVITY_LABELS,
  ARM_LABELS,
  BloodPressureLog,
  HeartRateLog,
  LanguageMode,
  MEDICATION_MEAL_LABELS,
  MedicationReminder,
  POSTURE_LABELS,
} from '../types/health';

export type ReportFilterMode = 'all' | 'hr' | 'bp';
export type BandKey = 'critical' | 'high' | 'borderline' | 'normal' | 'low';

export interface BandCounts {
  critical: number;
  high: number;
  borderline: number;
  normal: number;
  low: number;
}

export interface TrendPoint {
  id: string;
  date: string;
  valA: number;
  valB: number;
}

export interface TrendSeries {
  mode: 'bp' | 'hr';
  labelA: string;
  labelB: string;
  unit: string;
  points: TrendPoint[];
}

export interface ComputedHealthReport {
  filter: ReportFilterMode;
  sortedHr: HeartRateLog[];
  sortedBp: BloodPressureLog[];
  activeHr: HeartRateLog[];
  activeBp: BloodPressureLog[];
  hrBands: BandCounts;
  bpBands: BandCounts;
  combinedBands: BandCounts;
  totalIncluded: number;
  totalAll: number;
  healthScore: number | null;
  normalPct: number;
  attentionCount: number;
  latestHr: HeartRateLog | null;
  latestBp: BloodPressureLog | null;
  latestIsCritical: boolean;
  avgHr: number | null;
  minHr: number | null;
  maxHr: number | null;
  avgSys: number | null;
  avgDia: number | null;
  minSys: number | null;
  maxSys: number | null;
  minDia: number | null;
  maxDia: number | null;
  pulsePressure: number | null;
  pulsePressureNote: string | null;
  mapPressure: number | null;
  mapNote: string | null;
  latestTimestamp: string | null;
  latestBpLabel: string | null;
  latestHrLabel: string | null;
  bpDetailLine: string;
  hrDetailLine: string;
  medDetailTitle: string;
  medDetailLine: string;
  activeReminders: MedicationReminder[];
  takenTodayCount: number;
  nextReminderText: string;
  trendSeries: TrendSeries | null;
}

export function classifyHeartRate(bpm: number, activityState?: string): BandKey {
  if (bpm <= 45 || bpm >= 140) return 'critical';
  if (activityState === 'after_exercise') {
    if (bpm >= 125) return 'high';
    if (bpm < 55) return 'low';
    return 'normal';
  }
  if (bpm >= 125) return 'critical';
  if (bpm >= 111) return 'high';
  if (bpm >= 101) return 'borderline';
  if (bpm < 60) return 'low';
  return 'normal';
}

export function classifyBloodPressure(sys: number, dia: number): BandKey {
  if (sys >= 160 || dia >= 100 || sys < 85 || dia < 55) return 'critical';
  if (sys >= 140 || dia >= 90) return 'high';
  if (sys >= 130 || dia >= 85) return 'borderline';
  if (sys < 90 || dia < 60) return 'low';
  return 'normal';
}

export function getContextualHeartRateNote(
  bpm: number,
  activityState: string | undefined,
  mode: LanguageMode
): { band: BandKey; label: string; tone: 'normal' | 'attention' | 'critical' } {
  const band = classifyHeartRate(bpm, activityState);
  if (band === 'critical') {
    return {
      band,
      tone: 'critical',
      label:
        bpm <= 45
          ? mode === 'hi'
            ? 'अत्यधिक कम धड़कन (तुरंत डॉक्टर से मिलें)'
            : 'अत्यधिक कम (<45 BPM · Urgent)'
          : mode === 'hi'
          ? 'अत्यधिक तेज़ धड़कन (तुरंत डॉक्टर से मिलें)'
          : 'अत्यधिक तेज़ (Urgent Review)',
    };
  }
  if (band === 'high') {
    return {
      band,
      tone: 'attention',
      label:
        activityState === 'after_exercise'
          ? mode === 'hi'
            ? 'व्यायाम के बाद काफी तेज़ (आराम कर पुनः जाँचें)'
            : 'Post-Exercise High (पुनः जाँचें)'
          : mode === 'hi'
          ? 'उच्च हृदय गति (>110 BPM · डॉक्टर से पूछें)'
          : 'उच्च हृदय गति (>110 BPM)',
    };
  }
  if (band === 'borderline') {
    return {
      band,
      tone: 'attention',
      label:
        mode === 'hi'
          ? 'सीमा से कुछ अधिक (101–110 BPM · ध्यान दें)'
          : 'Borderline (101–110 BPM)',
    };
  }
  if (band === 'low') {
    return {
      band,
      tone: 'attention',
      label:
        mode === 'hi'
          ? 'सामान्य 60–100 श्रेणी से कम (लक्षण हों तो जाँच कराएं)'
          : 'कम श्रेणी (<60 BPM · ध्यान दें)',
    };
  }
  if (activityState === 'after_exercise' && bpm > 100) {
    return {
      band,
      tone: 'normal',
      label:
        mode === 'hi'
          ? 'व्यायाम के बाद स्वाभाविक वृद्धि (Post-Exercise)'
          : 'व्यायाम के बाद सामान्य वृद्धि (Post-Exercise)',
    };
  }
  return {
    band,
    tone: 'normal',
    label: mode === 'hi' ? 'सामान्य विश्राम संदर्भ (60–100 BPM)' : 'सामान्य संदर्भ (60–100 BPM)',
  };
}

export function getContextualBpNote(
  systolic: number,
  diastolic: number,
  mode: LanguageMode
): { band: BandKey; label: string; tone: 'normal' | 'attention' | 'critical' } {
  const band = classifyBloodPressure(systolic, diastolic);
  if (band === 'critical') {
    return {
      band,
      tone: 'critical',
      label:
        systolic < 85 || diastolic < 55
          ? mode === 'hi'
            ? 'अत्यधिक कम रक्तचाप (तुरंत डॉक्टर से मिलें)'
            : 'गंभीर निम्न रक्तचाप (<85/55 · Urgent)'
          : mode === 'hi'
          ? 'अत्यधिक उच्च रक्तचाप (≥160/100 · तुरंत डॉक्टर से मिलें)'
          : 'गंभीर उच्च रक्तचाप (≥160/100 · Urgent)',
    };
  }
  if (band === 'high') {
    return {
      band,
      tone: 'attention',
      label:
        mode === 'hi'
          ? 'उच्च रक्तचाप श्रेणी (≥140/90 · डॉक्टर से सलाह लें)'
          : 'उच्च रक्तचाप (≥140/90 mmHg)',
    };
  }
  if (band === 'borderline') {
    return {
      band,
      tone: 'attention',
      label:
        mode === 'hi'
          ? 'सामान्य से थोड़ा अधिक (130–139/85–89 · ध्यान दें)'
          : 'Borderline (130–139/85–89 mmHg)',
    };
  }
  if (band === 'low') {
    return {
      band,
      tone: 'attention',
      label:
        mode === 'hi'
          ? 'सामान्य संदर्भ से कम (<90/60 · डॉक्टर से पूछें)'
          : 'कम रक्तचाप (<90/60 mmHg)',
    };
  }
  return {
    band,
    tone: 'normal',
    label: mode === 'hi' ? 'सामान्य संदर्भ सीमा (~120/80 mmHg)' : 'सामान्य संदर्भ (~120/80 mmHg)',
  };
}

function scoreForBand(band: BandKey): number {
  switch (band) {
    case 'normal':
      return 100;
    case 'borderline':
    case 'low':
      return 68;
    case 'high':
      return 45;
    case 'critical':
      return 20;
  }
}

export function computeHealthReport(params: {
  heartRates: HeartRateLog[];
  bloodPressures: BloodPressureLog[];
  medicationReminders: MedicationReminder[];
  filter: ReportFilterMode;
  languageMode: LanguageMode;
}): ComputedHealthReport {
  const { heartRates, bloodPressures, medicationReminders, filter, languageMode } = params;

  const sortedHr = [...heartRates].sort(
    (a, b) => safeTimestamp(b.measuredAt) - safeTimestamp(a.measuredAt)
  );
  const sortedBp = [...bloodPressures].sort(
    (a, b) => safeTimestamp(b.measuredAt) - safeTimestamp(a.measuredAt)
  );

  const activeHr = filter === 'bp' ? [] : sortedHr;
  const activeBp = filter === 'hr' ? [] : sortedBp;

  const hrBands: BandCounts = { critical: 0, high: 0, borderline: 0, normal: 0, low: 0 };
  const bpBands: BandCounts = { critical: 0, high: 0, borderline: 0, normal: 0, low: 0 };

  let scoreSum = 0;
  let totalIncluded = 0;

  for (const h of activeHr) {
    const band = classifyHeartRate(h.bpm, h.activityState);
    hrBands[band] += 1;
    scoreSum += scoreForBand(band);
    totalIncluded += 1;
  }

  for (const b of activeBp) {
    const band = classifyBloodPressure(b.systolic, b.diastolic);
    bpBands[band] += 1;
    scoreSum += scoreForBand(band);
    totalIncluded += 1;
  }

  const combinedBands: BandCounts = {
    critical: hrBands.critical + bpBands.critical,
    high: hrBands.high + bpBands.high,
    borderline: hrBands.borderline + bpBands.borderline,
    normal: hrBands.normal + bpBands.normal,
    low: hrBands.low + bpBands.low,
  };

  const latestHr = activeHr[0] ?? null;
  const latestBp = activeBp[0] ?? null;

  const latestHrBand = latestHr ? classifyHeartRate(latestHr.bpm, latestHr.activityState) : null;
  const latestBpBand = latestBp ? classifyBloodPressure(latestBp.systolic, latestBp.diastolic) : null;
  const latestIsCritical = latestHrBand === 'critical' || latestBpBand === 'critical';

  let healthScore = totalIncluded > 0 ? Math.round(scoreSum / totalIncluded) : null;
  if (healthScore !== null && latestIsCritical) {
    // Never show an overly optimistic green percentage if the most recent reading is critical
    healthScore = Math.min(healthScore, 45);
  }

  const normalPct =
    totalIncluded > 0 ? Math.round((combinedBands.normal / totalIncluded) * 100) : 0;
  const attentionCount =
    combinedBands.critical + combinedBands.high + combinedBands.borderline + combinedBands.low;

  const avgHr =
    activeHr.length > 0
      ? Math.round(activeHr.reduce((acc, i) => acc + i.bpm, 0) / activeHr.length)
      : null;
  const minHr = activeHr.length > 0 ? Math.min(...activeHr.map((h) => h.bpm)) : null;
  const maxHr = activeHr.length > 0 ? Math.max(...activeHr.map((h) => h.bpm)) : null;

  const avgSys =
    activeBp.length > 0
      ? Math.round(activeBp.reduce((acc, i) => acc + i.systolic, 0) / activeBp.length)
      : null;
  const avgDia =
    activeBp.length > 0
      ? Math.round(activeBp.reduce((acc, i) => acc + i.diastolic, 0) / activeBp.length)
      : null;
  const minSys = activeBp.length > 0 ? Math.min(...activeBp.map((b) => b.systolic)) : null;
  const maxSys = activeBp.length > 0 ? Math.max(...activeBp.map((b) => b.systolic)) : null;
  const minDia = activeBp.length > 0 ? Math.min(...activeBp.map((b) => b.diastolic)) : null;
  const maxDia = activeBp.length > 0 ? Math.max(...activeBp.map((b) => b.diastolic)) : null;

  const pulsePressure = latestBp ? latestBp.systolic - latestBp.diastolic : null;
  const pulsePressureNote =
    pulsePressure === null
      ? null
      : pulsePressure >= 60
      ? 'कुछ अधिक (≥60 mmHg)'
      : pulsePressure <= 25
      ? 'कम (≤25 mmHg)'
      : 'सामान्य (30–50 mmHg)';

  const mapPressure = latestBp
    ? Math.round((latestBp.systolic + 2 * latestBp.diastolic) / 3)
    : null;
  const mapNote =
    mapPressure === null
      ? null
      : mapPressure > 100
      ? 'कुछ अधिक (>100 mmHg)'
      : mapPressure < 70
      ? 'कम (<70 mmHg)'
      : 'सामान्य (70–100 mmHg)';

  const latestTimestamp = (() => {
    const candidates: number[] = [];
    if (latestHr) candidates.push(safeTimestamp(latestHr.measuredAt));
    if (latestBp) candidates.push(safeTimestamp(latestBp.measuredAt));
    const valid = candidates.filter((t) => t > 0);
    if (valid.length === 0) return null;
    return new Date(Math.max(...valid)).toISOString();
  })();

  const latestBpNote = latestBp
    ? getContextualBpNote(latestBp.systolic, latestBp.diastolic, languageMode)
    : null;
  const latestHrNote = latestHr
    ? getContextualHeartRateNote(latestHr.bpm, latestHr.activityState, languageMode)
    : null;

  const bpDetailLine =
    latestBp && latestBpNote
      ? `${latestBpNote.label} · औसत: ${avgSys}/${avgDia} mmHg · सीमा: ${minSys}–${maxSys}/${minDia}–${maxDia} mmHg · नाड़ी दाब: ${pulsePressure} mmHg (${pulsePressureNote}) · MAP: ${mapPressure} mmHg (${mapNote}) · (${ARM_LABELS[latestBp.arm]?.[languageMode]}, ${POSTURE_LABELS[latestBp.posture]?.[languageMode]}${latestBp.pulse ? `, पल्स ${latestBp.pulse} BPM` : ''})`
      : filter === 'hr'
      ? 'अभी केवल हृदय गति (BPM) रिपोर्ट चुनी गई है।'
      : 'अभी कोई BP रिकॉर्ड दर्ज नहीं है। सामान्य विश्राम संदर्भ ~120/80 mmHg होता है।';

  const hrDetailLine =
    latestHr && latestHrNote
      ? `${latestHrNote.label} · औसत: ${avgHr} BPM · सीमा: ${minHr}–${maxHr} BPM · स्थिति: ${
          ACTIVITY_LABELS[latestHr.activityState]?.[languageMode]
        } (${formatHindiDateTime(latestHr.measuredAt)})`
      : filter === 'bp'
      ? 'अभी केवल रक्तचाप (BP) रिपोर्ट चुनी गई है।'
      : 'अभी कोई BPM रिकॉर्ड दर्ज नहीं है। सामान्य विश्राम हृदय गति संदर्भ 60–100 BPM होता है।';

  const todayKey = getLocalDateKey();
  const activeReminders = [...medicationReminders]
    .filter((r) => r.isEnabled)
    .sort((a, b) => a.reminderTime.localeCompare(b.reminderTime));
  const takenTodayCount = activeReminders.filter((r) => r.lastTakenDate === todayKey).length;
  const nextReminder =
    activeReminders.find((r) => r.lastTakenDate !== todayKey) ?? activeReminders[0] ?? null;

  const nextReminderText = nextReminder
    ? `${nextReminder.medicineName} (${formatHindiTime12h(nextReminder.reminderTime, languageMode)})`
    : 'सुबह व शाम शांत अवस्था में';

  const medDetailTitle =
    activeReminders.length > 0
      ? `दैनिक दवा और देखभाल (${takenTodayCount}/${activeReminders.length} आज ली गई)`
      : 'दैनिक देखभाल और डॉक्टर परामर्श';

  const medSummary =
    activeReminders.length > 0
      ? `सक्रिय दवाएं: ${activeReminders
          .slice(0, 3)
          .map(
            (r) =>
              `${r.medicineName} (${formatHindiTime12h(r.reminderTime, languageMode)}, ${
                MEDICATION_MEAL_LABELS[r.mealTiming]?.hi
              })`
          )
          .join('; ')}। `
      : '';

  const medDetailLine = `${medSummary}माप से पहले 5 मिनट शांत बैठें, कम नमक लें। यदि BP ≥160/100 mmHg या आराम की धड़कन ≥125 BPM हो तो तुरंत डॉक्टर या 112 से संपर्क करें।`;

  // Strictly respect filter for trend series!
  let trendSeries: TrendSeries | null = null;
  if (filter === 'bp') {
    if (activeBp.length >= 2) {
      const series = [...activeBp].reverse().slice(-10);
      trendSeries = {
        mode: 'bp',
        labelA: 'सिस्टोलिक (ऊपरी)',
        labelB: 'डायस्टोलिक (निचला)',
        unit: 'mmHg',
        points: series.map((item) => ({
          id: item.id,
          date: formatShortHindiDate(item.measuredAt),
          valA: item.systolic,
          valB: item.diastolic,
        })),
      };
    }
  } else if (filter === 'hr') {
    if (activeHr.length >= 2) {
      const series = [...activeHr].reverse().slice(-10);
      trendSeries = {
        mode: 'hr',
        labelA: 'हृदय गति (BPM)',
        labelB: 'विश्राम संदर्भ (80)',
        unit: 'BPM',
        points: series.map((item) => ({
          id: item.id,
          date: formatShortHindiDate(item.measuredAt),
          valA: item.bpm,
          valB: 80,
        })),
      };
    }
  } else {
    if (activeBp.length >= 2) {
      const series = [...activeBp].reverse().slice(-10);
      trendSeries = {
        mode: 'bp',
        labelA: 'सिस्टोलिक (ऊपरी)',
        labelB: 'डायस्टोलिक (निचला)',
        unit: 'mmHg',
        points: series.map((item) => ({
          id: item.id,
          date: formatShortHindiDate(item.measuredAt),
          valA: item.systolic,
          valB: item.diastolic,
        })),
      };
    } else if (activeHr.length >= 2) {
      const series = [...activeHr].reverse().slice(-10);
      trendSeries = {
        mode: 'hr',
        labelA: 'हृदय गति (BPM)',
        labelB: 'विश्राम संदर्भ (80)',
        unit: 'BPM',
        points: series.map((item) => ({
          id: item.id,
          date: formatShortHindiDate(item.measuredAt),
          valA: item.bpm,
          valB: 80,
        })),
      };
    }
  }

  return {
    filter,
    sortedHr,
    sortedBp,
    activeHr,
    activeBp,
    hrBands,
    bpBands,
    combinedBands,
    totalIncluded,
    totalAll: sortedHr.length + sortedBp.length,
    healthScore,
    normalPct,
    attentionCount,
    latestHr,
    latestBp,
    latestIsCritical,
    avgHr,
    minHr,
    maxHr,
    avgSys,
    avgDia,
    minSys,
    maxSys,
    minDia,
    maxDia,
    pulsePressure,
    pulsePressureNote,
    mapPressure,
    mapNote,
    latestTimestamp,
    latestBpLabel: latestBpNote?.label ?? null,
    latestHrLabel: latestHrNote?.label ?? null,
    bpDetailLine,
    hrDetailLine,
    medDetailTitle,
    medDetailLine,
    activeReminders,
    takenTodayCount,
    nextReminderText,
    trendSeries,
  };
}
