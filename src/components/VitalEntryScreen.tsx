import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  HeartPulse,
  Minus,
  PhoneCall,
  Plus,
  ShieldAlert,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  BeepController,
  startEmergencyBeepSequence,
  unlockEmergencyAudio,
} from '../lib/emergencySound';
import {
  getBpReferenceNote,
  getHeartRateReferenceNote,
  isCriticalBloodPressure,
  isCriticalHeartRate,
  toLocalDateTimeInputValue,
} from '../lib/healthUtils';
import {
  ACTIVITY_LABELS,
  ActivityState,
  ARM_LABELS,
  BpArm,
  BpPosture,
  FIELD_LIMITS,
  LanguageMode,
  POSTURE_LABELS,
} from '../types/health';

interface VitalEntryScreenProps {
  initialMode?: 'hr' | 'bp';
  languageMode: LanguageMode;
  onAddHeartRate: (input: {
    bpm: number;
    activityState: ActivityState;
    measuredAt: string;
    note?: string;
  }) => Promise<void>;
  onAddBloodPressure: (input: {
    systolic: number;
    diastolic: number;
    pulse?: number;
    arm: BpArm;
    posture: BpPosture;
    measuredAt: string;
    note?: string;
  }) => Promise<void>;
  onDoneNavigateHistory: () => void;
  onNavigateEmergency: () => void;
}

export const VitalEntryScreen: React.FC<VitalEntryScreenProps> = ({
  initialMode = 'hr',
  languageMode,
  onAddHeartRate,
  onAddBloodPressure,
  onDoneNavigateHistory,
  onNavigateEmergency,
}) => {
  const [entryType, setEntryType] = useState<'hr' | 'bp'>(initialMode);
  const beepControllerRef = useRef<BeepController | null>(null);

  useEffect(() => {
    setEntryType(initialMode);
  }, [initialMode]);

  useEffect(() => {
    return () => {
      if (beepControllerRef.current) {
        beepControllerRef.current.stop();
      }
    };
  }, []);

  // Heart rate form state
  const [bpmText, setBpmText] = useState<string>('72');
  const [activityState, setActivityState] = useState<ActivityState>('resting');
  const [hrMeasuredAt, setHrMeasuredAt] = useState<string>(() => toLocalDateTimeInputValue());
  const [hrNote, setHrNote] = useState<string>('');

  // Blood pressure form state
  const [systolicText, setSystolicText] = useState<string>('120');
  const [diastolicText, setDiastolicText] = useState<string>('80');
  const [pulse, setPulse] = useState<string>('');
  const [arm, setArm] = useState<BpArm>('left');
  const [posture, setPosture] = useState<BpPosture>('sitting');
  const [bpMeasuredAt, setBpMeasuredAt] = useState<string>(() => toLocalDateTimeInputValue());
  const [bpNote, setBpNote] = useState<string>('');

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Critical emergency state for HR/BP entry
  const [criticalReason, setCriticalReason] = useState<string | null>(null);
  const [isBeeping, setIsBeeping] = useState(false);

  const stopEmergencyBeep = () => {
    if (beepControllerRef.current) {
      beepControllerRef.current.stop();
      beepControllerRef.current = null;
    }
    setIsBeeping(false);
  };

  const triggerEmergencyBeep = () => {
    stopEmergencyBeep();
    setIsBeeping(true);
    beepControllerRef.current = startEmergencyBeepSequence(5500, () => {
      setIsBeeping(false);
      beepControllerRef.current = null;
    });
  };

  const numericBpm = Number(bpmText);
  const validPreviewBpm =
    !Number.isNaN(numericBpm) && numericBpm >= FIELD_LIMITS.BPM_MIN && numericBpm <= FIELD_LIMITS.BPM_MAX
      ? Math.round(numericBpm)
      : 72;

  const numericSys = Number(systolicText);
  const numericDia = Number(diastolicText);
  const validPreviewSys =
    !Number.isNaN(numericSys) &&
    numericSys >= FIELD_LIMITS.SYSTOLIC_MIN &&
    numericSys <= FIELD_LIMITS.SYSTOLIC_MAX
      ? Math.round(numericSys)
      : 120;
  const validPreviewDia =
    !Number.isNaN(numericDia) &&
    numericDia >= FIELD_LIMITS.DIASTOLIC_MIN &&
    numericDia <= FIELD_LIMITS.DIASTOLIC_MAX
      ? Math.round(numericDia)
      : 80;

  const hrRef = getHeartRateReferenceNote(validPreviewBpm, languageMode);
  const bpRef = getBpReferenceNote(validPreviewSys, validPreviewDia, languageMode);

  const adjustBpm = (delta: number) => {
    const base = Number.isNaN(numericBpm) || bpmText.trim() === '' ? 72 : Math.round(numericBpm);
    const next = Math.min(FIELD_LIMITS.BPM_MAX, Math.max(FIELD_LIMITS.BPM_MIN, base + delta));
    setBpmText(String(next));
  };

  const adjustSystolic = (delta: number) => {
    const base =
      Number.isNaN(numericSys) || systolicText.trim() === '' ? 120 : Math.round(numericSys);
    const next = Math.min(
      FIELD_LIMITS.SYSTOLIC_MAX,
      Math.max(FIELD_LIMITS.SYSTOLIC_MIN, base + delta)
    );
    setSystolicText(String(next));
  };

  const adjustDiastolic = (delta: number) => {
    const base =
      Number.isNaN(numericDia) || diastolicText.trim() === '' ? 80 : Math.round(numericDia);
    const next = Math.min(
      FIELD_LIMITS.DIASTOLIC_MAX,
      Math.max(FIELD_LIMITS.DIASTOLIC_MIN, base + delta)
    );
    setDiastolicText(String(next));
  };

  const handleSaveHr = async (e: React.FormEvent) => {
    e.preventDefault();
    unlockEmergencyAudio();
    stopEmergencyBeep();
    setErrorMsg(null);
    setSuccessMsg(null);
    setCriticalReason(null);

    if (
      bpmText.trim() === '' ||
      Number.isNaN(numericBpm) ||
      numericBpm < FIELD_LIMITS.BPM_MIN ||
      numericBpm > FIELD_LIMITS.BPM_MAX
    ) {
      setErrorMsg(
        `कृपया ${FIELD_LIMITS.BPM_MIN} से ${FIELD_LIMITS.BPM_MAX} BPM के बीच सही मान दर्ज करें।`
      );
      return;
    }

    const cleanBpm = Math.round(numericBpm);
    const criticalCheck = isCriticalHeartRate(cleanBpm);

    if (criticalCheck.isCritical) {
      setCriticalReason(criticalCheck.reason);
      triggerEmergencyBeep();
    }

    setSaving(true);
    try {
      await onAddHeartRate({
        bpm: cleanBpm,
        activityState,
        measuredAt: hrMeasuredAt,
        note: hrNote,
      });
      setHrNote('');
      setHrMeasuredAt(toLocalDateTimeInputValue());
      setSuccessMsg('आपकी हृदय गति सफलतापूर्वक सहेज ली गई है।');
    } catch {
      setErrorMsg('हृदय गति सहेजने में त्रुटि हुई। कृपया पुनः प्रयास करें।');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBp = async (e: React.FormEvent) => {
    e.preventDefault();
    unlockEmergencyAudio();
    stopEmergencyBeep();
    setErrorMsg(null);
    setSuccessMsg(null);
    setCriticalReason(null);

    if (
      systolicText.trim() === '' ||
      Number.isNaN(numericSys) ||
      numericSys < FIELD_LIMITS.SYSTOLIC_MIN ||
      numericSys > FIELD_LIMITS.SYSTOLIC_MAX
    ) {
      setErrorMsg(
        `ऊपरी रक्तचाप (सिस्टोलिक) ${FIELD_LIMITS.SYSTOLIC_MIN} से ${FIELD_LIMITS.SYSTOLIC_MAX} mmHg के बीच होना चाहिए।`
      );
      return;
    }
    if (
      diastolicText.trim() === '' ||
      Number.isNaN(numericDia) ||
      numericDia < FIELD_LIMITS.DIASTOLIC_MIN ||
      numericDia > FIELD_LIMITS.DIASTOLIC_MAX
    ) {
      setErrorMsg(
        `निचला रक्तचाप (डायस्टोलिक) ${FIELD_LIMITS.DIASTOLIC_MIN} से ${FIELD_LIMITS.DIASTOLIC_MAX} mmHg के बीच होना चाहिए।`
      );
      return;
    }
    if (Math.round(numericSys) <= Math.round(numericDia)) {
      setErrorMsg('ऊपरी मान (सिस्टोलिक) हमेशा निचले मान (डायस्टोलिक) से अधिक होना चाहिए।');
      return;
    }

    const parsedPulse = pulse.trim() ? Number(pulse.trim()) : undefined;
    if (
      parsedPulse !== undefined &&
      (Number.isNaN(parsedPulse) ||
        parsedPulse < FIELD_LIMITS.BPM_MIN ||
        parsedPulse > FIELD_LIMITS.BPM_MAX)
    ) {
      setErrorMsg(`पल्स ${FIELD_LIMITS.BPM_MIN} से ${FIELD_LIMITS.BPM_MAX} BPM के बीच होना चाहिए।`);
      return;
    }

    const cleanSys = Math.round(numericSys);
    const cleanDia = Math.round(numericDia);
    const cleanPulse = parsedPulse !== undefined ? Math.round(parsedPulse) : undefined;
    const criticalCheck = isCriticalBloodPressure(cleanSys, cleanDia, cleanPulse);

    if (criticalCheck.isCritical) {
      setCriticalReason(criticalCheck.reason);
      triggerEmergencyBeep();
    }

    setSaving(true);
    try {
      await onAddBloodPressure({
        systolic: cleanSys,
        diastolic: cleanDia,
        pulse: cleanPulse,
        arm,
        posture,
        measuredAt: bpMeasuredAt,
        note: bpNote,
      });
      setBpNote('');
      setPulse('');
      setBpMeasuredAt(toLocalDateTimeInputValue());
      setSuccessMsg('आपका रक्तचाप (BP) रिकॉर्ड सफलतापूर्वक सहेज लिया गया है।');
    } catch {
      setErrorMsg('रक्तचाप सहेजने में त्रुटि हुई। कृपया पुनः प्रयास करें।');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1C1917]">नया स्वास्थ्य माप दर्ज करें</h1>
          <p className="text-sm text-[#57534E] mt-1">
            अपने घर के पल्स ऑक्सीमीटर या BP मशीन से प्राप्त वास्तविक रीडिंग यहाँ दर्ज करें।
          </p>
        </div>

        <div className="grid grid-cols-2 p-1 bg-[#F3EFEA] rounded-xl border border-[#E8E3DC] shrink-0">
          <button
            type="button"
            onClick={() => {
              setEntryType('hr');
              setErrorMsg(null);
              setSuccessMsg(null);
            }}
            className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap ${
              entryType === 'hr'
                ? 'bg-white text-[#B91C1C] shadow-sm'
                : 'text-[#57534E] hover:text-[#1C1917]'
            }`}
          >
            <HeartPulse className="w-4 h-4" />
            <span>हृदय गति (BPM)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEntryType('bp');
              setErrorMsg(null);
              setSuccessMsg(null);
            }}
            className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap ${
              entryType === 'bp'
                ? 'bg-white text-[#0F766E] shadow-sm'
                : 'text-[#57534E] hover:text-[#1C1917]'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span>रक्तचाप (BP)</span>
          </button>
        </div>
      </div>

      {/* Prominent Written EMERGENCY Alert Banner when critical HR/BP is recorded */}
      {criticalReason && (
        <div
          role="alert"
          aria-live="assertive"
          className="bg-[#DC2626] text-white border border-[#991B1B] rounded-3xl p-6 space-y-4 shadow-md"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-6 h-6 shrink-0" />
                <span className="font-display text-lg sm:text-xl font-bold tracking-wide">
                  EMERGENCY · गंभीर स्वास्थ्य चेतावनी
                </span>
              </div>
              <p className="text-sm sm:text-base text-white/95 leading-relaxed">
                {criticalReason}
              </p>
            </div>

            <button
              type="button"
              aria-label="चेतावनी संदेश बंद करें"
              onClick={() => {
                stopEmergencyBeep();
                setCriticalReason(null);
              }}
              className="min-h-[40px] min-w-[40px] rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <a
              href="tel:112"
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white text-[#B91C1C] text-sm font-bold hover:bg-[#FEF2F2] transition-colors inline-flex items-center gap-2 whitespace-nowrap"
            >
              <PhoneCall className="w-4 h-4" />
              <span>112 आपातकालीन कॉल करें</span>
            </a>

            <button
              type="button"
              onClick={() => {
                stopEmergencyBeep();
                onNavigateEmergency();
              }}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#991B1B] text-white text-sm font-semibold hover:bg-[#7F1D1D] transition-colors inline-flex items-center gap-2 whitespace-nowrap"
            >
              <ShieldAlert className="w-4 h-4" />
              <span>परिवार के संपर्क देखें</span>
            </button>

            {isBeeping ? (
              <button
                type="button"
                onClick={stopEmergencyBeep}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/15 text-white text-sm font-semibold hover:bg-white/25 transition-colors inline-flex items-center gap-2 whitespace-nowrap"
              >
                <VolumeX className="w-4 h-4" />
                <span>बीप आवाज़ बंद करें</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={triggerEmergencyBeep}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/15 text-white text-sm font-semibold hover:bg-white/25 transition-colors inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Volume2 className="w-4 h-4" />
                <span>अलर्ट बीप दोबारा सुनें</span>
              </button>
            )}
          </div>
        </div>
      )}

      {successMsg && (
        <div className="bg-[#F0FDFA] border border-[#99F6E4] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[#0F766E]">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <p className="text-sm font-semibold">{successMsg}</p>
          </div>
          <button
            type="button"
            onClick={onDoneNavigateHistory}
            className="min-h-[40px] px-4 py-1.5 rounded-xl bg-white border border-[#CCFBF1] text-xs font-semibold text-[#0F766E] hover:bg-[#CCFBF1]/40 transition-colors whitespace-nowrap shrink-0"
          >
            पूरी स्वास्थ्य रिपोर्ट देखें
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-2xl p-4 text-sm font-medium text-[#B91C1C]">
          {errorMsg}
        </div>
      )}

      {entryType === 'hr' ? (
        <form
          onSubmit={handleSaveHr}
          className="bg-white border border-[#E8E3DC] rounded-3xl p-6 sm:p-8 space-y-6"
        >
          <div className="space-y-3">
            <label htmlFor="bpm-input" className="block text-sm font-semibold text-[#1C1917]">
              हृदय गति (धड़कन प्रति मिनट — BPM)
            </label>

            <div className="flex items-center justify-between gap-4 bg-[#FAF9F7] border border-[#E8E3DC] rounded-2xl p-4">
              <button
                type="button"
                aria-label="धड़कन 1 घटाएं"
                onClick={() => adjustBpm(-1)}
                className="min-h-[48px] min-w-[48px] rounded-xl bg-white border border-[#E8E3DC] text-[#1C1917] flex items-center justify-center hover:bg-[#F3EFEA] active:scale-95 transition-all"
              >
                <Minus className="w-5 h-5" />
              </button>

              <div className="flex items-baseline justify-center gap-2">
                <input
                  id="bpm-input"
                  type="number"
                  inputMode="numeric"
                  min={FIELD_LIMITS.BPM_MIN}
                  max={FIELD_LIMITS.BPM_MAX}
                  value={bpmText}
                  onChange={(e) => setBpmText(e.target.value)}
                  className="w-28 text-center text-4xl font-bold text-[#1C1917] font-mono-num bg-transparent focus:outline-none"
                  required
                />
                <span className="text-sm font-semibold text-[#57534E]">BPM</span>
              </div>

              <button
                type="button"
                aria-label="धड़कन 1 बढ़ाएं"
                onClick={() => adjustBpm(1)}
                className="min-h-[48px] min-w-[48px] rounded-xl bg-white border border-[#E8E3DC] text-[#1C1917] flex items-center justify-center hover:bg-[#F3EFEA] active:scale-95 transition-all"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>

            <input
              type="range"
              aria-label="हृदय गति स्लाइडर"
              min={40}
              max={180}
              value={Math.min(180, Math.max(40, validPreviewBpm))}
              onChange={(e) => setBpmText(e.target.value)}
              className="w-full accent-[#B91C1C] cursor-pointer"
            />

            <p
              className={`text-xs font-medium ${
                hrRef.tone === 'normal' ? 'text-[#0F766E]' : 'text-[#B45309]'
              }`}
            >
              शैक्षिक संदर्भ: {hrRef.label} (गंभीर सीमा ≤45 या ≥125 BPM पर EMERGENCY बीप अलर्ट)
            </p>
          </div>

          <div className="space-y-2.5">
            <span className="block text-sm font-semibold text-[#1C1917]">
              माप लेते समय आपकी स्थिति
            </span>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(ACTIVITY_LABELS) as ActivityState[]).map((key) => {
                const selected = activityState === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActivityState(key)}
                    className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium border transition-colors whitespace-nowrap ${
                      selected
                        ? 'bg-[#B91C1C] text-white border-[#B91C1C]'
                        : 'bg-[#FAF9F7] text-[#1C1917] border-[#E8E3DC] hover:bg-[#F3EFEA]'
                    }`}
                  >
                    {ACTIVITY_LABELS[key][languageMode]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="hr-time" className="block text-sm font-semibold text-[#1C1917]">
                तिथि और समय
              </label>
              <input
                id="hr-time"
                type="datetime-local"
                value={hrMeasuredAt}
                onChange={(e) => setHrMeasuredAt(e.target.value)}
                required
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF9F7] border border-[#E8E3DC] text-sm text-[#1C1917] font-mono-num focus:outline-none focus:border-[#B91C1C]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="hr-note" className="block text-sm font-semibold text-[#1C1917]">
                टिप्पणी (वैकल्पिक)
              </label>
              <input
                id="hr-note"
                type="text"
                maxLength={FIELD_LIMITS.NOTE_MAX}
                value={hrNote}
                onChange={(e) => setHrNote(e.target.value)}
                placeholder="उदा. भोजन के बाद, या हल्की थकान"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF9F7] border border-[#E8E3DC] text-sm text-[#1C1917] placeholder:text-[#78716C] focus:outline-none focus:border-[#B91C1C]"
              />
            </div>
          </div>

          <div className="border-t border-[#E8E3DC] pt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-xs text-[#78716C] leading-relaxed">
              नोट: यह केवल रिकॉर्ड रखने के लिए है, किसी बीमारी की जाँच नहीं करता।
            </p>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[48px] px-6 py-3 rounded-xl bg-[#B91C1C] text-white text-sm font-bold hover:bg-[#991B1B] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {saving ? 'सहेजा जा रहा है...' : 'हृदय गति सहेजें'}
            </button>
          </div>
        </form>
      ) : (
        <form
          onSubmit={handleSaveBp}
          className="bg-white border border-[#E8E3DC] rounded-3xl p-6 sm:p-8 space-y-6"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label htmlFor="sys-input" className="block text-sm font-semibold text-[#1C1917]">
                ऊपरी रक्तचाप — सिस्टोलिक (mmHg)
              </label>
              <div className="flex items-center justify-between gap-3 bg-[#FAF9F7] border border-[#E8E3DC] rounded-2xl p-3">
                <button
                  type="button"
                  aria-label="सिस्टोलिक घटाएं"
                  onClick={() => adjustSystolic(-2)}
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-white border border-[#E8E3DC] flex items-center justify-center hover:bg-[#F3EFEA]"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <input
                  id="sys-input"
                  type="number"
                  inputMode="numeric"
                  min={FIELD_LIMITS.SYSTOLIC_MIN}
                  max={FIELD_LIMITS.SYSTOLIC_MAX}
                  value={systolicText}
                  onChange={(e) => setSystolicText(e.target.value)}
                  required
                  className="w-24 text-center text-3xl font-bold text-[#1C1917] font-mono-num bg-transparent focus:outline-none"
                />
                <button
                  type="button"
                  aria-label="सिस्टोलिक बढ़ाएं"
                  onClick={() => adjustSystolic(2)}
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-white border border-[#E8E3DC] flex items-center justify-center hover:bg-[#F3EFEA]"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="dia-input" className="block text-sm font-semibold text-[#1C1917]">
                निचला रक्तचाप — डायस्टोलिक (mmHg)
              </label>
              <div className="flex items-center justify-between gap-3 bg-[#FAF9F7] border border-[#E8E3DC] rounded-2xl p-3">
                <button
                  type="button"
                  aria-label="डायस्टोलिक घटाएं"
                  onClick={() => adjustDiastolic(-2)}
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-white border border-[#E8E3DC] flex items-center justify-center hover:bg-[#F3EFEA]"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <input
                  id="dia-input"
                  type="number"
                  inputMode="numeric"
                  min={FIELD_LIMITS.DIASTOLIC_MIN}
                  max={FIELD_LIMITS.DIASTOLIC_MAX}
                  value={diastolicText}
                  onChange={(e) => setDiastolicText(e.target.value)}
                  required
                  className="w-24 text-center text-3xl font-bold text-[#1C1917] font-mono-num bg-transparent focus:outline-none"
                />
                <button
                  type="button"
                  aria-label="डायस्टोलिक बढ़ाएं"
                  onClick={() => adjustDiastolic(2)}
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-white border border-[#E8E3DC] flex items-center justify-center hover:bg-[#F3EFEA]"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          <p
            className={`text-xs font-medium ${
              bpRef.tone === 'normal' ? 'text-[#0F766E]' : 'text-[#B45309]'
            }`}
          >
            शैक्षिक संदर्भ ({validPreviewSys}/{validPreviewDia} mmHg): {bpRef.label} (गंभीर सीमा
            ≥160/100 या &lt;85/55 mmHg पर EMERGENCY बीप अलर्ट)
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-2">
              <span className="block text-sm font-semibold text-[#1C1917]">हाथ चुनें</span>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(ARM_LABELS) as BpArm[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setArm(key)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                      arm === key
                        ? 'bg-[#1C1917] text-white border-[#1C1917]'
                        : 'bg-[#FAF9F7] text-[#1C1917] border-[#E8E3DC] hover:bg-[#F3EFEA]'
                    }`}
                  >
                    {ARM_LABELS[key][languageMode]}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-sm font-semibold text-[#1C1917]">बैठने की स्थिति</span>
              <div className="grid grid-cols-3 gap-2">
                {(Object.keys(POSTURE_LABELS) as BpPosture[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPosture(key)}
                    className={`min-h-[44px] px-2 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                      posture === key
                        ? 'bg-[#1C1917] text-white border-[#1C1917]'
                        : 'bg-[#FAF9F7] text-[#1C1917] border-[#E8E3DC] hover:bg-[#F3EFEA]'
                    }`}
                  >
                    {POSTURE_LABELS[key][languageMode]}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="bp-pulse" className="block text-sm font-semibold text-[#1C1917]">
                पल्स / नाड़ी (वैकल्पिक)
              </label>
              <input
                id="bp-pulse"
                type="number"
                inputMode="numeric"
                min={FIELD_LIMITS.BPM_MIN}
                max={FIELD_LIMITS.BPM_MAX}
                value={pulse}
                onChange={(e) => setPulse(e.target.value)}
                placeholder="उदा. 74 BPM"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF9F7] border border-[#E8E3DC] text-sm font-mono-num text-[#1C1917] placeholder:text-[#78716C] focus:outline-none focus:border-[#0F766E]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="bp-time" className="block text-sm font-semibold text-[#1C1917]">
                तिथि और समय
              </label>
              <input
                id="bp-time"
                type="datetime-local"
                value={bpMeasuredAt}
                onChange={(e) => setBpMeasuredAt(e.target.value)}
                required
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF9F7] border border-[#E8E3DC] text-sm text-[#1C1917] font-mono-num focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="bp-note" className="block text-sm font-semibold text-[#1C1917]">
                टिप्पणी (वैकल्पिक)
              </label>
              <input
                id="bp-note"
                type="text"
                maxLength={FIELD_LIMITS.NOTE_MAX}
                value={bpNote}
                onChange={(e) => setBpNote(e.target.value)}
                placeholder="उदा. दवा लेने के बाद या सुबह की जाँच"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF9F7] border border-[#E8E3DC] text-sm text-[#1C1917] placeholder:text-[#78716C] focus:outline-none focus:border-[#0F766E]"
              />
            </div>
          </div>

          <div className="border-t border-[#E8E3DC] pt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-xs text-[#78716C] leading-relaxed">
              नोट: यह रिकॉर्डिंग केवल व्यक्तिगत स्वास्थ्य इतिहास के लिए है, चिकित्सकीय सलाह का विकल्प
              नहीं है।
            </p>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[48px] px-6 py-3 rounded-xl bg-[#0F766E] text-white text-sm font-bold hover:bg-[#115E59] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {saving ? 'सहेजा जा रहा है...' : 'रक्तचाप (BP) सहेजें'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
