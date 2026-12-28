import React, { useMemo, useState } from 'react';
import { Activity, HeartPulse, Trash2 } from 'lucide-react';
import { formatHindiDateTime, safeTimestamp } from '../lib/healthUtils';
import { getContextualBpNote, getContextualHeartRateNote } from '../lib/healthReportAnalytics';
import {
  ACTIVITY_LABELS,
  ARM_LABELS,
  BloodPressureLog,
  HeartRateLog,
  LanguageMode,
  MedicationReminder,
  POSTURE_LABELS,
} from '../types/health';
import { HealthReportSheet, ReportFilterMode } from './HealthReportSheet';

interface HistoryReportsScreenProps {
  userName?: string | null;
  languageMode: LanguageMode;
  heartRates: HeartRateLog[];
  bloodPressures: BloodPressureLog[];
  medicationReminders: MedicationReminder[];
  onDeleteHeartRate: (id: string) => Promise<void>;
  onDeleteBloodPressure: (id: string) => Promise<void>;
  onGoToEntry: (mode: 'hr' | 'bp') => void;
}

export const HistoryReportsScreen: React.FC<HistoryReportsScreenProps> = ({
  userName,
  languageMode,
  heartRates,
  bloodPressures,
  medicationReminders,
  onDeleteHeartRate,
  onDeleteBloodPressure,
  onGoToEntry,
}) => {
  const [filter, setFilter] = useState<ReportFilterMode>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const combinedEntries = useMemo(() => {
    const hrItems = heartRates.map((item) => ({
      kind: 'hr' as const,
      id: item.id,
      sortTime: safeTimestamp(item.measuredAt),
      data: item,
    }));
    const bpItems = bloodPressures.map((item) => ({
      kind: 'bp' as const,
      id: item.id,
      sortTime: safeTimestamp(item.measuredAt),
      data: item,
    }));

    return [...hrItems, ...bpItems]
      .filter((entry) => filter === 'all' || entry.kind === filter)
      .sort((a, b) => b.sortTime - a.sortTime);
  }, [bloodPressures, filter, heartRates]);

  const handleDelete = async (kind: 'hr' | 'bp', id: string) => {
    setDeleteError(null);
    try {
      if (kind === 'hr') {
        await onDeleteHeartRate(id);
      } else {
        await onDeleteBloodPressure(id);
      }
      setConfirmDeleteId(null);
    } catch {
      setDeleteError('रिकॉर्ड हटाने में समस्या आई। कृपया पुनः प्रयास करें।');
    }
  };

  return (
    <div className="space-y-8">
      {deleteError && (
        <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-2xl p-4 text-sm text-[#B91C1C]">
          {deleteError}
        </div>
      )}

      <HealthReportSheet
        userName={userName}
        languageMode={languageMode}
        heartRates={heartRates}
        bloodPressures={bloodPressures}
        medicationReminders={medicationReminders}
        filter={filter}
        onChangeFilter={setFilter}
      />

      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-[#1C1917]">दर्ज की गई रीडिंग का पूरा विवरण</h2>

          <div className="inline-flex p-1 bg-[#F3EFEA] border border-[#E8E3DC] rounded-xl self-start no-print">
            {(
              [
                { key: 'all', label: 'सभी' },
                { key: 'hr', label: 'हृदय गति' },
                { key: 'bp', label: 'रक्तचाप (BP)' },
              ] as { key: ReportFilterMode; label: string }[]
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilter(tab.key)}
                className={`min-h-[40px] px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  filter === tab.key
                    ? 'bg-white text-[#1C1917] shadow-sm'
                    : 'text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {combinedEntries.length === 0 ? (
          <div className="bg-white border border-[#E8E3DC] rounded-3xl p-8 text-center space-y-4">
            <p className="text-base font-semibold text-[#1C1917]">
              अभी इस श्रेणी में कोई रिकॉर्ड उपलब्ध नहीं है
            </p>
            <p className="text-sm text-[#57534E] max-w-md mx-auto">
              अपनी हृदय गति या रक्तचाप का नया माप दर्ज करें ताकि यहाँ आपका इतिहास और रिपोर्ट बन
              सके।
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onGoToEntry('hr')}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#B91C1C] text-white text-sm font-semibold hover:bg-[#991B1B] transition-colors"
              >
                धड़कन दर्ज करें
              </button>
              <button
                type="button"
                onClick={() => onGoToEntry('bp')}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#115E59] transition-colors"
              >
                रक्तचाप (BP) दर्ज करें
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-white border border-[#E8E3DC] rounded-3xl divide-y divide-[#E8E3DC] overflow-hidden">
            {combinedEntries.map((entry) => {
              if (entry.kind === 'hr') {
                const hr = entry.data;
                const ref = getContextualHeartRateNote(hr.bpm, hr.activityState, languageMode);
                const isConfirming = confirmDeleteId === hr.id;
                return (
                  <div
                    key={hr.id}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
                        <HeartPulse className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-lg font-bold text-[#1C1917] font-mono-num">
                            {hr.bpm} BPM
                          </span>
                          <span
                            className={`text-xs font-semibold ${
                              ref.tone === 'critical'
                                ? 'text-[#DC2626]'
                                : ref.tone === 'normal'
                                ? 'text-[#0F766E]'
                                : 'text-[#B45309]'
                            }`}
                          >
                            {ref.label}
                          </span>
                        </div>
                        <p className="text-xs text-[#78716C]">
                          {formatHindiDateTime(hr.measuredAt)} ·{' '}
                          {ACTIVITY_LABELS[hr.activityState]?.[languageMode]}
                        </p>
                        {hr.note && <p className="text-xs text-[#57534E]">{hr.note}</p>}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-center no-print">
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDelete('hr', hr.id)}
                            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#DC2626] text-white text-xs font-semibold hover:bg-[#B91C1C]"
                          >
                            हटाएं
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#F3EFEA] text-[#1C1917] text-xs font-semibold"
                          >
                            रद्द करें
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          aria-label="रिकॉर्ड हटाएं"
                          onClick={() => setConfirmDeleteId(hr.id)}
                          className="min-h-[44px] min-w-[44px] rounded-xl text-[#78716C] hover:text-[#DC2626] hover:bg-[#FEF2F2] flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              }

              const bp = entry.data;
              const ref = getContextualBpNote(bp.systolic, bp.diastolic, languageMode);
              const isConfirming = confirmDeleteId === bp.id;
              return (
                <div
                  key={bp.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#F0FDFA] text-[#0F766E] flex items-center justify-center shrink-0">
                      <Activity className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="text-lg font-bold text-[#1C1917] font-mono-num">
                          {bp.systolic}/{bp.diastolic} mmHg
                        </span>
                        <span
                          className={`text-xs font-semibold ${
                            ref.tone === 'critical'
                              ? 'text-[#DC2626]'
                              : ref.tone === 'normal'
                              ? 'text-[#0F766E]'
                              : 'text-[#B45309]'
                          }`}
                        >
                          {ref.label}
                        </span>
                      </div>
                      <p className="text-xs text-[#78716C]">
                        {formatHindiDateTime(bp.measuredAt)} · {ARM_LABELS[bp.arm]?.[languageMode]} ·{' '}
                        {POSTURE_LABELS[bp.posture]?.[languageMode]}
                        {bp.pulse ? ` · पल्स ${bp.pulse} BPM` : ''}
                      </p>
                      {bp.note && <p className="text-xs text-[#57534E]">{bp.note}</p>}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center no-print">
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDelete('bp', bp.id)}
                          className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#DC2626] text-white text-xs font-semibold hover:bg-[#B91C1C]"
                        >
                          हटाएं
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#F3EFEA] text-[#1C1917] text-xs font-semibold"
                        >
                          रद्द करें
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        aria-label="रिकॉर्ड हटाएं"
                        onClick={() => setConfirmDeleteId(bp.id)}
                        className="min-h-[44px] min-w-[44px] rounded-xl text-[#78716C] hover:text-[#DC2626] hover:bg-[#FEF2F2] flex items-center justify-center transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
