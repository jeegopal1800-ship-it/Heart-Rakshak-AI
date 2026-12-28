import {
  ACTIVITY_LABELS,
  ARM_LABELS,
  BloodPressureLog,
  EmergencyContact,
  HeartRateLog,
  LanguageMode,
  POSTURE_LABELS,
  ReportAnalysis,
} from '../types/health';

export function getHindiGreeting(date: Date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 4 && hour < 12) return 'सुप्रभात';
  if (hour >= 12 && hour < 17) return 'नमस्ते';
  if (hour >= 17 && hour < 21) return 'शुभ संध्या';
  return 'शुभ रात्रि';
}

export function toLocalDateTimeInputValue(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const mins = pad(date.getMinutes());
  return `${year}-${month}-${day}T${hours}:${mins}`;
}

export function safeTimestamp(isoOrLocal: string | undefined | null): number {
  if (typeof isoOrLocal !== 'string' || !isoOrLocal.trim()) return 0;
  const t = new Date(isoOrLocal).getTime();
  return Number.isNaN(t) ? 0 : t;
}

export function ensureMeasuredAtIso(val: string | undefined | null): string {
  const trimmed = typeof val === 'string' ? val.trim().slice(0, 40) : '';
  if (trimmed.length >= 10 && safeTimestamp(trimmed) > 0) {
    return trimmed;
  }
  return new Date().toISOString().slice(0, 40);
}

export function formatHindiDateTime(isoOrLocal: string): string {
  const d = new Date(isoOrLocal);
  if (Number.isNaN(d.getTime())) return isoOrLocal;
  return new Intl.DateTimeFormat('hi-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatShortHindiDate(isoOrLocal: string): string {
  const d = new Date(isoOrLocal);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('hi-IN', {
    day: 'numeric',
    month: 'short',
  }).format(d);
}

export function getLocalDateKey(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function getLocalTimeHHMM(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatHindiTime12h(hhmm: string, mode: LanguageMode = 'hi'): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  if (!match) return hhmm;
  const hour24 = Number(match[1]);
  const minute = match[2];
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;

  let periodHi = 'रात';
  if (hour24 >= 4 && hour24 < 12) periodHi = 'सुबह';
  else if (hour24 >= 12 && hour24 < 17) periodHi = 'दोपहर';
  else if (hour24 >= 17 && hour24 < 21) periodHi = 'शाम';

  if (mode === 'hi_en') {
    const ampm = hour24 < 12 ? 'AM' : 'PM';
    return `${periodHi} ${hour12}:${minute} ${ampm}`;
  }
  return `${periodHi} ${hour12}:${minute} बजे`;
}

/**
 * Educational reference note for resting heart rate (strictly non-diagnostic).
 */
export function getHeartRateReferenceNote(bpm: number, mode: LanguageMode): {
  label: string;
  tone: 'normal' | 'attention';
} {
  if (bpm < 60) {
    return {
      label: mode === 'hi' ? 'सामान्य 60–100 श्रेणी से कम (केवल संदर्भ)' : '60–100 BPM श्रेणी से कम (Reference)',
      tone: 'attention',
    };
  }
  if (bpm <= 100) {
    return {
      label: mode === 'hi' ? 'सामान्य विश्राम संदर्भ (60–100 BPM)' : 'सामान्य संदर्भ (60–100 BPM)',
      tone: 'normal',
    };
  }
  return {
    label: mode === 'hi' ? 'सामान्य विश्राम श्रेणी से अधिक (केवल संदर्भ)' : '100 BPM से अधिक (Reference)',
    tone: 'attention',
  };
}

/**
 * Educational reference note for blood pressure (strictly non-diagnostic).
 */
export function getBpReferenceNote(
  systolic: number,
  diastolic: number,
  mode: LanguageMode
): {
  label: string;
  tone: 'normal' | 'attention';
} {
  if (systolic < 90 || diastolic < 60) {
    return {
      label: mode === 'hi' ? 'सामान्य संदर्भ से कम (डॉक्टर से पूछें)' : 'कम संदर्भ (<90/60 mmHg)',
      tone: 'attention',
    };
  }
  if (systolic <= 129 && diastolic <= 84) {
    return {
      label: mode === 'hi' ? 'सामान्य संदर्भ सीमा (~120/80 mmHg)' : 'सामान्य संदर्भ (~120/80 mmHg)',
      tone: 'normal',
    };
  }
  return {
    label: mode === 'hi' ? 'सामान्य संदर्भ से अधिक (डॉक्टर से सलाह लें)' : 'अधिक संदर्भ (>130/85 mmHg)',
    tone: 'attention',
  };
}

export function isCriticalHeartRate(bpm: number): {
  isCritical: boolean;
  reason: string;
} {
  if (bpm <= 45) {
    return {
      isCritical: true,
      reason: `बहुत कम हृदय गति (${bpm} BPM) दर्ज हुई है। कृपया तुरंत आराम करें और डॉक्टर या 112 से संपर्क करें।`,
    };
  }
  if (bpm >= 125) {
    return {
      isCritical: true,
      reason: `अत्यधिक तेज़ हृदय गति (${bpm} BPM) दर्ज हुई है। यदि आराम की स्थिति में हैं या सीने में भारीपन/चक्कर है, तो तुरंत डॉक्टर या 112 से संपर्क करें।`,
    };
  }
  return { isCritical: false, reason: '' };
}

export function isCriticalBloodPressure(
  systolic: number,
  diastolic: number,
  pulse?: number
): {
  isCritical: boolean;
  reason: string;
} {
  if (systolic >= 160 || diastolic >= 100) {
    return {
      isCritical: true,
      reason: `अत्यधिक उच्च रक्तचाप (${systolic}/${diastolic} mmHg) दर्ज हुआ है। कृपया तुरंत शांत बैठें और डॉक्टर या 112 आपातकालीन सेवा से संपर्क करें।`,
    };
  }
  if (systolic < 85 || diastolic < 55) {
    return {
      isCritical: true,
      reason: `अत्यधिक कम रक्तचाप (${systolic}/${diastolic} mmHg) दर्ज हुआ है। चक्कर या कमज़ोरी होने पर लेट जाएं और तुरंत डॉक्टर या 112 से संपर्क करें।`,
    };
  }
  if (typeof pulse === 'number' && (pulse <= 45 || pulse >= 125)) {
    return {
      isCritical: true,
      reason: `असामान्य पल्स (${pulse} BPM) के साथ रक्तचाप (${systolic}/${diastolic} mmHg) दर्ज हुआ है। कृपया तुरंत डॉक्टर या 112 से संपर्क करें।`,
    };
  }
  return { isCritical: false, reason: '' };
}

export function isCriticalReportAnalysis(
  report: Pick<
    ReportAnalysis,
    'overallCondition' | 'isHeartOrHealthReport' | 'conditionHeadline' | 'summaryHindi' | 'findings' | 'concernPoints'
  > | null | undefined
): boolean {
  if (!report) return false;
  if (report.overallCondition === 'urgent_review') return true;
  if (!report.isHeartOrHealthReport || report.overallCondition === 'unreadable' || report.overallCondition === 'good') {
    return false;
  }

  const badFindings = (report.findings || []).filter((f) => f.status === 'bad');
  if (badFindings.length >= 3) return true;

  const combinedBadText = [
    report.conditionHeadline,
    report.summaryHindi,
    ...(report.concernPoints || []),
    ...badFindings.map((f) => `${f.parameterName} ${f.observedValue} ${f.explanation}`),
  ].join(' ');

  return /critical|severe|urgent|emergency|high[- ]risk|danger|ischemia|infarction|st[- ]?elevation|stemi|nstemi|troponin|arrhythmia|ventricular|hypertensive crisis|heart failure|अत्यधिक उच्च|गंभीर|खतरनाक|आपातकालीन|आपात स्थिति|तत्काल डॉक्टर|तुरंत डॉक्टर/i.test(
    combinedBadText
  );
}

export function exportHealthReportCsv(
  heartRates: HeartRateLog[],
  bloodPressures: BloodPressureLog[],
  mode: LanguageMode
): void {
  const rows: string[][] = [
    [
      'प्रकार (Type)',
      'तिथि और समय (Date Time)',
      'मान (Reading)',
      'विवरण (Context)',
      'टिप्पणी (Note)',
    ],
  ];

  const combined = [
    ...heartRates.map((hr) => ({
      sortTime: safeTimestamp(hr.measuredAt),
      row: [
        'हृदय गति (BPM)',
        formatHindiDateTime(hr.measuredAt),
        `${hr.bpm} BPM`,
        ACTIVITY_LABELS[hr.activityState]?.[mode] ?? hr.activityState,
        hr.note || '',
      ],
    })),
    ...bloodPressures.map((bp) => ({
      sortTime: safeTimestamp(bp.measuredAt),
      row: [
        'रक्तचाप (BP)',
        formatHindiDateTime(bp.measuredAt),
        `${bp.systolic}/${bp.diastolic} mmHg${bp.pulse ? ` (पल्स ${bp.pulse})` : ''}`,
        `${ARM_LABELS[bp.arm]?.[mode] ?? bp.arm} · ${POSTURE_LABELS[bp.posture]?.[mode] ?? bp.posture}`,
        bp.note || '',
      ],
    })),
  ].sort((a, b) => b.sortTime - a.sortTime);

  for (const item of combined) {
    rows.push(item.row);
  }

  const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const csvContent = '\uFEFF' + rows.map((r) => r.map(escapeCsv).join(',')).join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `heart-rakshak-report-${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function buildEmergencySosMessage(params: {
  userName?: string | null;
  latestHr?: HeartRateLog | null;
  latestBp?: BloodPressureLog | null;
}): string {
  const sender = params.userName?.trim() || 'मैं';
  const vitalsParts: string[] = [];
  if (params.latestHr) {
    vitalsParts.push(`हृदय गति: ${params.latestHr.bpm} BPM`);
  }
  if (params.latestBp) {
    vitalsParts.push(`रक्तचाप: ${params.latestBp.systolic}/${params.latestBp.diastolic} mmHg`);
  }
  const vitalsNote = vitalsParts.length > 0 ? ` ताज़ा रिकॉर्ड (${vitalsParts.join(', ')})।` : '';
  return `आपातकालीन मदद संदेश (${sender}): मुझे तुरंत चिकित्सा सहायता या बात करने की आवश्यकता है। कृपया तुरंत संपर्क करें।${vitalsNote} (भारत राष्ट्रीय आपातकालीन नंबर: 112)`;
}

export function buildLocationShareMessage(params: {
  userName?: string | null;
  lat: number;
  lng: number;
  accuracy?: number;
}): string {
  const sender = params.userName?.trim() || 'मैं';
  const latStr = params.lat.toFixed(6);
  const lngStr = params.lng.toFixed(6);
  const accNote =
    typeof params.accuracy === 'number' && Number.isFinite(params.accuracy)
      ? ` (सटीकता ~${Math.round(params.accuracy)}m)`
      : '';
  return `मेरी लाइव लोकेशन (${sender})${accNote}: https://www.openstreetmap.org/?mlat=${latStr}&mlon=${lngStr}#map=18/${latStr}/${lngStr} · निर्देशांक: ${latStr}, ${lngStr}`;
}

export function normalizeSmsPhone(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, '').trim();
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) {
    return cleaned;
  }
  const digits = cleaned.replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) {
    return `+91${digits}`;
  }
  if (/^0[6-9]\d{9}$/.test(digits)) {
    return `+91${digits.slice(1)}`;
  }
  if (/^91[6-9]\d{9}$/.test(digits)) {
    return `+${digits}`;
  }
  return cleaned;
}

export function getUniqueContactPhones(contacts: EmergencyContact[]): string[] {
  const seen = new Set<string>();
  const phones: string[] = [];
  for (const c of contacts) {
    const clean = normalizeSmsPhone(c.phone);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      phones.push(clean);
    }
  }
  return phones;
}

export function buildMultiSmsUri(contacts: EmergencyContact[], message: string): string | null {
  const phones = getUniqueContactPhones(contacts);
  if (phones.length === 0) return null;
  if (phones.length === 1) {
    return buildSingleSmsUri(phones[0], message);
  }
  const joined = phones.join(',');
  const encodedBody = encodeURIComponent(message);
  const isApple =
    typeof navigator !== 'undefined' && /iPad|iPhone|iPod/i.test(navigator.userAgent || '');
  if (isApple) {
    return `sms:/open?addresses=${joined}&body=${encodedBody}`;
  }
  return `sms:${joined}?body=${encodedBody}`;
}

export function buildSingleSmsUri(phone: string, message: string): string {
  const clean = normalizeSmsPhone(phone);
  return `sms:${clean}?body=${encodeURIComponent(message)}`;
}

export function buildWhatsAppUri(phone: string, message: string): string {
  const normalized = normalizeSmsPhone(phone);
  const digits = normalized.replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function buildBroadcastWhatsAppUri(contacts: EmergencyContact[], message: string): string | null {
  const phones = getUniqueContactPhones(contacts);
  if (phones.length === 0) return null;
  if (phones.length === 1) {
    return buildWhatsAppUri(phones[0], message);
  }
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function triggerSmsUri(uri: string): void {
  const anchor = document.createElement('a');
  anchor.href = uri;
  anchor.target = '_top';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export function triggerExternalUri(uri: string): void {
  const anchor = document.createElement('a');
  anchor.href = uri;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

