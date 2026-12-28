import React, { useMemo, useState } from 'react';
import {
  AlarmClock,
  Bell,
  BellOff,
  Check,
  Edit3,
  Pill,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { unlockEmergencyAudio } from '../lib/emergencySound';
import { formatHindiTime12h, getLocalDateKey } from '../lib/healthUtils';
import {
  FIELD_LIMITS,
  LanguageMode,
  MEDICATION_MEAL_LABELS,
  MedicationMealTiming,
  MedicationReminder,
} from '../types/health';

interface MedicationReminderCardProps {
  reminders: MedicationReminder[];
  languageMode: LanguageMode;
  notificationPermission: NotificationPermission | 'unsupported';
  onRequestNotificationPermission: () => Promise<void>;
  onSaveReminder: (
    input: {
      medicineName: string;
      dosage?: string;
      reminderTime: string;
      mealTiming: MedicationMealTiming;
      isEnabled: boolean;
    },
    existingId?: string
  ) => Promise<void>;
  onToggleReminder: (reminderId: string, isEnabled: boolean) => Promise<void>;
  onMarkTakenToday: (reminderId: string, takenDate: string | null) => Promise<void>;
  onDeleteReminder: (reminderId: string) => Promise<void>;
}

const TIME_PRESETS: { label: string; time: string }[] = [
  { label: 'सुबह · 08:00', time: '08:00' },
  { label: 'दोपहर · 13:00', time: '13:00' },
  { label: 'शाम · 18:00', time: '18:00' },
  { label: 'रात · 21:00', time: '21:00' },
];

export const MedicationReminderCard: React.FC<MedicationReminderCardProps> = ({
  reminders,
  languageMode,
  notificationPermission,
  onRequestNotificationPermission,
  onSaveReminder,
  onToggleReminder,
  onMarkTakenToday,
  onDeleteReminder,
}) => {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [medicineName, setMedicineName] = useState('');
  const [dosage, setDosage] = useState('');
  const [reminderTime, setReminderTime] = useState('08:00');
  const [mealTiming, setMealTiming] = useState<MedicationMealTiming>('after_meal');
  const [isEnabled, setIsEnabled] = useState(true);
  const [formError, setFormError] = useState('');
  const [actionError, setActionError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const todayKey = getLocalDateKey();

  const stats = useMemo(() => {
    const active = reminders.filter((r) => r.isEnabled);
    const takenToday = active.filter((r) => r.lastTakenDate === todayKey).length;
    return { activeCount: active.length, takenToday };
  }, [reminders, todayKey]);

  const resetForm = () => {
    setEditingId(null);
    setMedicineName('');
    setDosage('');
    setReminderTime('08:00');
    setMealTiming('after_meal');
    setIsEnabled(true);
    setFormError('');
    setFormOpen(false);
  };

  const openAddForm = () => {
    unlockEmergencyAudio();
    setEditingId(null);
    setMedicineName('');
    setDosage('');
    setReminderTime('08:00');
    setMealTiming('after_meal');
    setIsEnabled(true);
    setFormError('');
    setFormOpen(true);
  };

  const openEditForm = (item: MedicationReminder) => {
    unlockEmergencyAudio();
    setEditingId(item.id);
    setMedicineName(item.medicineName);
    setDosage(item.dosage || '');
    setReminderTime(item.reminderTime);
    setMealTiming(item.mealTiming || 'anytime');
    setIsEnabled(item.isEnabled);
    setFormError('');
    setConfirmDeleteId(null);
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    unlockEmergencyAudio();

    const cleanName = medicineName.trim();
    if (!cleanName) {
      setFormError('कृपया दवा का नाम लिखें।');
      return;
    }
    if (!FIELD_LIMITS.TIME_REGEX.test(reminderTime)) {
      setFormError('कृपया सही अलर्ट समय चुनें।');
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      await onSaveReminder(
        {
          medicineName: cleanName,
          dosage: dosage.trim() || undefined,
          reminderTime,
          mealTiming,
          isEnabled,
        },
        editingId ?? undefined
      );
      resetForm();
    } catch {
      setFormError('दवा रिमाइंडर सहेजने में समस्या आई। कृपया पुनः प्रयास करें।');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (item: MedicationReminder) => {
    unlockEmergencyAudio();
    setActionError('');
    setBusyId(item.id);
    try {
      await onToggleReminder(item.id, !item.isEnabled);
    } catch {
      setActionError('दवा अलर्ट की स्थिति बदलने में समस्या आई। कृपया पुनः प्रयास करें।');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkTaken = async (item: MedicationReminder) => {
    unlockEmergencyAudio();
    setActionError('');
    const isTakenToday = item.lastTakenDate === todayKey;
    setBusyId(item.id);
    try {
      await onMarkTakenToday(item.id, isTakenToday ? null : todayKey);
    } catch {
      setActionError('दवा लेने की स्थिति सहेजने में समस्या आई। कृपया पुनः प्रयास करें।');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (reminderId: string) => {
    setActionError('');
    setBusyId(reminderId);
    try {
      await onDeleteReminder(reminderId);
      setConfirmDeleteId(null);
    } catch {
      setActionError('दवा रिमाइंडर हटाने में समस्या आई। कृपया पुनः प्रयास करें।');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      aria-labelledby="medication-reminder-heading"
      className="bg-white border border-[#E8E3DC] rounded-3xl p-5 sm:p-6 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <AlarmClock className="w-5 h-5" />
          </div>
          <div className="space-y-0.5">
            <h2
              id="medication-reminder-heading"
              className="text-base sm:text-lg font-bold text-[#1C1917]"
            >
              {languageMode === 'hi' ? 'दैनिक दवा रिमाइंडर' : 'दैनिक दवा रिमाइंडर (Medicine Alert)'}
            </h2>
            <p className="text-xs sm:text-sm text-[#57534E]">
              {reminders.length === 0
                ? 'रोज़ समय पर दवा लेने के लिए सरल अलर्ट जोड़ें।'
                : stats.activeCount > 0
                ? `आज ${stats.activeCount} सक्रिय दवाओं में से ${stats.takenToday} ली जा चुकी हैं`
                : `${reminders.length} दवा रिमाइंडर सहेजे गए (अभी रोके गए)`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {notificationPermission === 'default' && (
            <button
              type="button"
              onClick={() => {
                unlockEmergencyAudio();
                void onRequestNotificationPermission();
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F3EFEA] text-[#1C1917] text-xs font-semibold hover:bg-[#E8E3DC] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Bell className="w-4 h-4 text-[#B91C1C]" />
              <span>सूचना अलर्ट चालू करें</span>
            </button>
          )}

          {notificationPermission === 'granted' && (
            <span className="min-h-[44px] px-3 py-2 rounded-xl bg-[#F0FDFA] text-[#0F766E] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap">
              <Bell className="w-3.5 h-3.5" />
              <span>अलर्ट सूचना चालू</span>
            </span>
          )}

          {notificationPermission === 'denied' && (
            <span className="text-xs text-[#78716C] inline-flex items-center gap-1.5 px-1">
              <BellOff className="w-3.5 h-3.5 shrink-0" />
              <span>ब्राउज़र सूचना बंद है (ऐप में अलर्ट दिखेगा)</span>
            </span>
          )}

          {!formOpen && (
            <button
              type="button"
              onClick={openAddForm}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1C1917] text-white text-xs sm:text-sm font-semibold hover:bg-[#292524] active:scale-[0.98] transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>दवा जोड़ें</span>
            </button>
          )}
        </div>
      </div>

      {/* Action error banner */}
      {actionError && (
        <div className="rounded-2xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-semibold text-[#B91C1C]">
          {actionError}
        </div>
      )}

      {/* Add / Edit Inline Form */}
      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-[#E8E3DC] bg-[#FAF9F7] p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#1C1917]">
              {editingId ? 'दवा रिमाइंडर संपादित करें' : 'नई दैनिक दवा जोड़ें'}
            </h3>
            <button
              type="button"
              onClick={resetForm}
              aria-label="फॉर्म बंद करें"
              className="min-h-[44px] min-w-[44px] rounded-xl text-[#57534E] hover:bg-[#E8E3DC] flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="med-name-input"
                className="block text-xs font-semibold text-[#1C1917]"
              >
                दवा का नाम *
              </label>
              <input
                id="med-name-input"
                type="text"
                required
                maxLength={FIELD_LIMITS.MEDICINE_NAME_MAX}
                value={medicineName}
                onChange={(e) => setMedicineName(e.target.value)}
                placeholder="जैसे: Ecosprin 75 / BP की गोली"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[#E8E3DC] bg-white text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:border-[#1C1917]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="med-dosage-input"
                className="block text-xs font-semibold text-[#1C1917]"
              >
                खुराक / मात्रा (वैकल्पिक)
              </label>
              <input
                id="med-dosage-input"
                type="text"
                maxLength={FIELD_LIMITS.DOSAGE_MAX}
                value={dosage}
                onChange={(e) => setDosage(e.target.value)}
                placeholder="जैसे: 1 गोली / आधी गोली"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[#E8E3DC] bg-white text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:border-[#1C1917]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <div className="space-y-2">
              <label
                htmlFor="med-time-input"
                className="block text-xs font-semibold text-[#1C1917]"
              >
                दैनिक अलर्ट समय *
              </label>
              <input
                id="med-time-input"
                type="time"
                required
                value={reminderTime}
                onChange={(e) => setReminderTime(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[#E8E3DC] bg-white text-sm font-mono-num font-semibold text-[#1C1917] focus:outline-none focus:border-[#1C1917]"
              />
              <div className="grid grid-cols-2 gap-2 pt-1">
                {TIME_PRESETS.map((preset) => {
                  const selected = reminderTime === preset.time;
                  return (
                    <button
                      key={preset.time}
                      type="button"
                      onClick={() => setReminderTime(preset.time)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                        selected
                          ? 'bg-[#1C1917] text-white border-[#1C1917]'
                          : 'bg-white text-[#57534E] border-[#E8E3DC] hover:bg-[#F3EFEA]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold text-[#1C1917]">भोजन के साथ समय</span>
              <div className="grid grid-cols-1 gap-2">
                {(['before_meal', 'after_meal', 'anytime'] as MedicationMealTiming[]).map(
                  (option) => {
                    const selected = mealTiming === option;
                    return (
                      <button
                        key={option}
                        type="button"
                        onClick={() => setMealTiming(option)}
                        className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold text-left border transition-colors ${
                          selected
                            ? 'bg-[#B91C1C] text-white border-[#B91C1C]'
                            : 'bg-white text-[#1C1917] border-[#E8E3DC] hover:bg-[#F3EFEA]'
                        }`}
                      >
                        {MEDICATION_MEAL_LABELS[option][languageMode]}
                      </button>
                    );
                  }
                )}
              </div>
            </div>
          </div>

          {formError && <p className="text-xs font-semibold text-[#B91C1C]">{formError}</p>}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={resetForm}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#E8E3DC] bg-white text-xs sm:text-sm font-semibold text-[#57534E] hover:bg-[#F3EFEA] transition-colors"
            >
              रद्द करें
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#B91C1C] text-white text-xs sm:text-sm font-semibold hover:bg-[#991B1B] transition-colors disabled:opacity-60"
            >
              {saving ? 'सहेजा जा रहा है...' : editingId ? 'बदलाव सहेजें' : 'अलर्ट सेट करें'}
            </button>
          </div>
        </form>
      )}

      {/* Reminder List or Clean Empty State */}
      {reminders.length === 0 ? (
        !formOpen && (
          <div className="rounded-2xl border border-dashed border-[#E8E3DC] bg-[#FAF9F7] p-6 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-white border border-[#E8E3DC] text-[#57534E] flex items-center justify-center mx-auto">
              <Pill className="w-5 h-5" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <p className="text-sm font-semibold text-[#1C1917]">
                अभी कोई दैनिक दवा रिमाइंडर सेट नहीं है
              </p>
              <p className="text-xs text-[#57534E] leading-relaxed">
                अपनी सुबह, दोपहर या रात की नियमित दवाओं का समय यहाँ जोड़ें ताकि आपको रोज़ समय पर याद
                दिलाया जा सके।
              </p>
            </div>
            <button
              type="button"
              onClick={openAddForm}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#B91C1C] text-white text-xs sm:text-sm font-semibold hover:bg-[#991B1B] transition-colors inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>पहली दवा का समय सेट करें</span>
            </button>
          </div>
        )
      ) : (
        <div className="divide-y divide-[#E8E3DC] border border-[#E8E3DC] rounded-2xl overflow-hidden">
          {reminders.map((item) => {
            const isTakenToday = item.lastTakenDate === todayKey;
            const isConfirmingDelete = confirmDeleteId === item.id;
            const isBusy = busyId === item.id;

            return (
              <div
                key={item.id}
                className={`p-4 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors ${
                  item.isEnabled ? 'bg-white' : 'bg-[#FAF9F7]'
                }`}
              >
                {/* Time + Medicine Info */}
                <div className="flex items-start sm:items-center gap-4 min-w-0">
                  <div
                    className={`px-3 py-2 rounded-2xl border text-center shrink-0 min-w-[84px] ${
                      item.isEnabled
                        ? 'bg-[#FAF9F7] border-[#E8E3DC] text-[#1C1917]'
                        : 'bg-[#F3EFEA] border-[#E8E3DC] text-[#78716C]'
                    }`}
                  >
                    <p className="text-lg font-bold font-mono-num leading-none">
                      {item.reminderTime}
                    </p>
                    <p className="text-[11px] text-[#57534E] mt-1 whitespace-nowrap">
                      {formatHindiTime12h(item.reminderTime, languageMode)}
                    </p>
                  </div>

                  <div className="min-w-0 space-y-0.5">
                    <p
                      className={`text-sm sm:text-base font-bold truncate ${
                        item.isEnabled ? 'text-[#1C1917]' : 'text-[#78716C] line-through'
                      }`}
                    >
                      {item.medicineName}
                    </p>
                    <p className="text-xs text-[#57534E] truncate">
                      {item.dosage ? `${item.dosage} · ` : ''}
                      {MEDICATION_MEAL_LABELS[item.mealTiming]?.[languageMode] ??
                        MEDICATION_MEAL_LABELS.anytime[languageMode]}
                      {!item.isEnabled ? ' · अलर्ट बंद' : ''}
                    </p>
                  </div>
                </div>

                {/* Controls */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleMarkTaken(item)}
                    className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 ${
                      isTakenToday
                        ? 'bg-[#0F766E] text-white hover:bg-[#0D9488]'
                        : 'bg-[#F3EFEA] text-[#1C1917] hover:bg-[#E8E3DC]'
                    }`}
                  >
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{isTakenToday ? 'आज ली गई ✓' : 'दवा ली गई'}</span>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.isEnabled}
                    aria-label={`${item.medicineName} अलर्ट ${item.isEnabled ? 'बंद करें' : 'चालू करें'}`}
                    disabled={isBusy}
                    onClick={() => void handleToggle(item)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-60 ${
                      item.isEnabled
                        ? 'border-[#0F766E]/30 bg-[#F0FDFA] text-[#0F766E] hover:bg-[#CCFBF1]'
                        : 'border-[#E8E3DC] bg-white text-[#78716C] hover:bg-[#F3EFEA]'
                    }`}
                  >
                    {item.isEnabled ? 'चालू' : 'बंद'}
                  </button>

                  <button
                    type="button"
                    aria-label={`${item.medicineName} संपादित करें`}
                    onClick={() => openEditForm(item)}
                    className="min-h-[44px] min-w-[44px] rounded-xl border border-[#E8E3DC] bg-white text-[#57534E] hover:bg-[#F3EFEA] flex items-center justify-center transition-colors"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>

                  {isConfirmingDelete ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(item.id)}
                        className="min-h-[44px] px-3 py-2 rounded-xl bg-[#B91C1C] text-white text-xs font-semibold hover:bg-[#991B1B] transition-colors"
                      >
                        हटाएं
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[44px] px-2.5 py-2 rounded-xl border border-[#E8E3DC] bg-white text-xs font-semibold text-[#57534E] hover:bg-[#F3EFEA]"
                      >
                        नहीं
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label={`${item.medicineName} हटाएं`}
                      onClick={() => setConfirmDeleteId(item.id)}
                      className="min-h-[44px] min-w-[44px] rounded-xl border border-[#E8E3DC] bg-white text-[#57534E] hover:text-[#B91C1C] hover:border-[#B91C1C]/40 flex items-center justify-center transition-colors"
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
  );
};
