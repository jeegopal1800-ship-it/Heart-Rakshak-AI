export type LanguageMode = 'hi' | 'hi_en';

export type ActivityState = 'resting' | 'morning' | 'walking' | 'after_exercise' | 'evening';

export type BpArm = 'left' | 'right';
export type BpPosture = 'sitting' | 'lying' | 'standing';

export type SyncPreference = 'bluetooth_ble' | 'health_connect' | 'manual_import' | 'notify_me';

export type AppTab = 'home' | 'entry' | 'report' | 'assistant' | 'history' | 'map' | 'emergency' | 'smartwatch';

export type ReportOverallCondition = 'good' | 'attention' | 'urgent_review' | 'unreadable';
export type ReportFindingStatus = 'good' | 'borderline' | 'bad';

export interface ReportFinding {
  parameterName: string;
  observedValue: string;
  normalRange: string;
  status: ReportFindingStatus;
  explanation: string;
}

export interface ReportAnalysis {
  id: string;
  uid: string;
  fileName: string;
  fileSizeKb: number;
  isHeartOrHealthReport: boolean;
  reportTitle: string;
  overallCondition: ReportOverallCondition;
  conditionHeadline: string;
  summaryHindi: string;
  findings: ReportFinding[];
  goodPoints: string[];
  concernPoints: string[];
  healthyGuidance: string[];
  doctorQuestions: string[];
  analyzedAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email?: string;
  languageMode: LanguageMode;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HeartRateLog {
  id: string;
  uid: string;
  bpm: number;
  activityState: ActivityState;
  measuredAt: string;
  note?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BloodPressureLog {
  id: string;
  uid: string;
  systolic: number;
  diastolic: number;
  pulse?: number;
  arm: BpArm;
  posture: BpPosture;
  measuredAt: string;
  note?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EmergencyContact {
  id: string;
  uid: string;
  name: string;
  relation: string;
  phone: string;
  isPrimary: boolean;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SmartwatchPreference {
  id: string;
  uid: string;
  deviceBrand: string;
  syncPreference: SyncPreference;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type MedicationMealTiming = 'before_meal' | 'after_meal' | 'anytime';

export interface MedicationReminder {
  id: string;
  uid: string;
  medicineName: string;
  dosage?: string;
  reminderTime: string; // HH:MM 24-hour format
  mealTiming: MedicationMealTiming;
  isEnabled: boolean;
  lastTakenDate?: string; // YYYY-MM-DD local date
  createdAt?: unknown;
  updatedAt?: unknown;
}

// Validation limits synchronized with firebase-blueprint.json & firestore.rules
export const FIELD_LIMITS = {
  DISPLAY_NAME_MAX: 100,
  NOTE_MAX: 240,
  CONTACT_NAME_MAX: 80,
  CONTACT_RELATION_MAX: 50,
  CONTACT_PHONE_MIN: 6,
  CONTACT_PHONE_MAX: 20,
  CONTACT_NOTES_MAX: 160,
  DEVICE_BRAND_MAX: 60,
  MEDICINE_NAME_MAX: 80,
  DOSAGE_MAX: 60,
  BPM_MIN: 25,
  BPM_MAX: 240,
  SYSTOLIC_MIN: 50,
  SYSTOLIC_MAX: 260,
  DIASTOLIC_MIN: 30,
  DIASTOLIC_MAX: 160,
  PHONE_REGEX: /^[+0-9\s\-()]{6,20}$/,
  TIME_REGEX: /^([01]\d|2[0-3]):[0-5]\d$/,
  DATE_REGEX: /^\d{4}-\d{2}-\d{2}$/,
} as const;

export type AiChatRole = 'user' | 'assistant';

export interface AiChatConversation {
  id: string;
  uid: string;
  title: string;
  lastMessagePreview: string;
  messageCount: number;
  updatedAtIso: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AiChatMessage {
  id: string;
  uid: string;
  conversationId: string;
  role: AiChatRole;
  text: string;
  createdAtIso: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const AI_CHAT_LIMITS = {
  TITLE_MAX: 80,
  PREVIEW_MAX: 160,
  USER_MESSAGE_MAX: 2000,
  MESSAGE_STORED_MAX: 6000,
  MAX_HISTORY_TURNS: 16,
  MAX_CONVERSATIONS_QUERY: 30,
  MAX_MESSAGES_QUERY: 100,
} as const;

export const MEDICATION_MEAL_LABELS: Record<MedicationMealTiming, { hi: string; hi_en: string }> = {
  before_meal: { hi: 'खाने से पहले', hi_en: 'खाने से पहले (Before meal)' },
  after_meal: { hi: 'खाने के बाद', hi_en: 'खाने के बाद (After meal)' },
  anytime: { hi: 'किसी भी समय', hi_en: 'सामान्य समय (Anytime)' },
};

export const ACTIVITY_LABELS: Record<ActivityState, { hi: string; hi_en: string }> = {
  resting: { hi: 'आराम की अवस्था', hi_en: 'आराम (Resting)' },
  morning: { hi: 'सुबह उठने पर', hi_en: 'सुबह (Morning)' },
  walking: { hi: 'टहलने के बाद', hi_en: 'टहलना (Walking)' },
  after_exercise: { hi: 'व्यायाम के बाद', hi_en: 'व्यायाम (Exercise)' },
  evening: { hi: 'शाम के समय', hi_en: 'शाम (Evening)' },
};

export const ARM_LABELS: Record<BpArm, { hi: string; hi_en: string }> = {
  left: { hi: 'बायां हाथ', hi_en: 'बायां हाथ (Left)' },
  right: { hi: 'दायां हाथ', hi_en: 'दायां हाथ (Right)' },
};

export const POSTURE_LABELS: Record<BpPosture, { hi: string; hi_en: string }> = {
  sitting: { hi: 'बैठे हुए', hi_en: 'बैठे हुए (Sitting)' },
  lying: { hi: 'लेटे हुए', hi_en: 'लेटे हुए (Lying)' },
  standing: { hi: 'खड़े होकर', hi_en: 'खड़े होकर (Standing)' },
};

export const SMARTWATCH_BRANDS = [
  'Noise (नॉइज़)',
  'boAt (बोट)',
  'Fire-Boltt (फायर-बोल्ट)',
  'Samsung Galaxy Watch',
  'Wear OS (Google)',
  'Amazfit',
  'अन्य स्मार्टवॉच',
] as const;

export const SYNC_MODE_LABELS: Record<SyncPreference, { hi: string; desc: string }> = {
  bluetooth_ble: {
    hi: 'ब्लूटूथ (BLE) सीधा जुड़ाव',
    desc: 'स्मार्टवॉच को सीधे Bluetooth Low Energy (Heart Rate 0x180D / BP 0x1810) से जोड़ें।',
  },
  health_connect: {
    hi: 'Android Health Connect जुड़ाव',
    desc: 'Android Health Connect के माध्यम से स्मार्टवॉच डेटा सिंक करने की प्राथमिकता।',
  },
  manual_import: {
    hi: 'मैन्युअल डेटा आयात (CSV / फ़ाइल)',
    desc: 'घड़ी के ऐप से रिपोर्ट फ़ाइल या रीडिंग दर्ज करने की सुविधा।',
  },
  notify_me: {
    hi: 'सुविधा अपडेट सूचना',
    desc: 'नए स्मार्टवॉच ब्रांड और ऑटो-सिंक अपडेट आने पर ऐप में सूचना पाएं।',
  },
};
