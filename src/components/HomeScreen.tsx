import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  Activity,
  ArrowRight,
  Battery,
  Bluetooth,
  BluetoothConnected,
  BookOpen,
  HeartPulse,
  Loader2,
  MapPin,
  PhoneCall,
  Save,
  ShieldAlert,
  Sparkles,
  Users,
  Watch,
} from 'lucide-react';
import { UseSmartwatchBluetoothReturn } from '../hooks/useSmartwatchBluetooth';
import {
  formatHindiDateTime,
  getBpReferenceNote,
  getHeartRateReferenceNote,
  getHindiGreeting,
} from '../lib/healthUtils';
import {
  ACTIVITY_LABELS,
  AppTab,
  BloodPressureLog,
  EmergencyContact,
  HeartRateLog,
  LanguageMode,
  MedicationMealTiming,
  MedicationReminder,
} from '../types/health';
import { EmergencyScreen } from './EmergencyScreen';
import { MedicationReminderCard } from './MedicationReminderCard';

interface HomeScreenProps {
  user: User | null;
  languageMode: LanguageMode;
  heartRates: HeartRateLog[];
  bloodPressures: BloodPressureLog[];
  contacts: EmergencyContact[];
  medicationReminders: MedicationReminder[];
  notificationPermission: NotificationPermission | 'unsupported';
  onRequestNotificationPermission: () => Promise<void>;
  onSaveMedicationReminder: (
    input: {
      medicineName: string;
      dosage?: string;
      reminderTime: string;
      mealTiming: MedicationMealTiming;
      isEnabled: boolean;
    },
    existingId?: string
  ) => Promise<void>;
  onToggleMedicationReminder: (reminderId: string, isEnabled: boolean) => Promise<void>;
  onMarkMedicationTakenToday: (reminderId: string, takenDate: string | null) => Promise<void>;
  onDeleteMedicationReminder: (reminderId: string) => Promise<void>;
  onNavigate: (tab: AppTab, entryFocus?: 'hr' | 'bp') => void;
  onSaveContact: (
    input: {
      name: string;
      relation: string;
      phone: string;
      isPrimary: boolean;
      notes?: string;
    },
    existingId?: string
  ) => Promise<void>;
  onDeleteContact: (id: string) => Promise<void>;
  onSignIn: () => void;
  authLoading: boolean;
  authError?: string | null;
  bluetooth: UseSmartwatchBluetoothReturn;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  user,
  languageMode,
  heartRates,
  bloodPressures,
  contacts,
  medicationReminders,
  notificationPermission,
  onRequestNotificationPermission,
  onSaveMedicationReminder,
  onToggleMedicationReminder,
  onMarkMedicationTakenToday,
  onDeleteMedicationReminder,
  onNavigate,
  onSaveContact,
  onDeleteContact,
  onSignIn,
  authLoading,
  authError,
  bluetooth,
}) => {
  const [bannerError, setBannerError] = useState(false);

  const greeting = getHindiGreeting();
  const userName = user?.displayName ? user.displayName.split(' ')[0] : 'मित्र';
  const latestHr = heartRates[0] ?? null;
  const latestBp = bloodPressures[0] ?? null;
  const primaryContact = contacts.find((c) => c.isPrimary) ?? contacts[0] ?? null;

  const hrRef = latestHr ? getHeartRateReferenceNote(latestHr.bpm, languageMode) : null;
  const bpRef = latestBp
    ? getBpReferenceNote(latestBp.systolic, latestBp.diastolic, languageMode)
    : null;

  return (
    <div className="space-y-8">
      {/* Hero Section: Serene Hindi Home Banner + Primary Health Summary */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 relative overflow-hidden rounded-3xl border border-[#E8E3DC] bg-white flex flex-col justify-between min-h-[260px]">
          {!bannerError ? (
            <img
              src="/src/assets/images/home_wellness_banner_1794846559254.jpg"
              alt="सुबह की ताज़ी धूप और स्वस्थ दिनचर्या का शांत दृश्य"
              referrerPolicy="no-referrer"
              onError={() => setBannerError(true)}
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-[#F3EFEA] via-[#FAF9F7] to-[#E8E3DC]" />
          )}

          <div
            className={`relative z-10 h-full flex flex-col justify-between p-6 sm:p-8 ${
              bannerError
                ? 'text-[#1C1917]'
                : 'bg-gradient-to-t from-black/80 via-black/45 to-black/25 text-white'
            }`}
          >
            <div className="space-y-2 max-w-xl">
              <p className="text-xs sm:text-sm font-medium opacity-90">
                हार्ट रक्षक AI · सरल हिन्दी स्वास्थ्य डायरी
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold leading-tight text-balance">
                {greeting}, {userName}
              </h1>
              <p className="text-sm sm:text-base opacity-90 leading-relaxed max-w-lg">
                अपनी हृदय गति और रक्तचाप की नियमित जानकारी सरल हिन्दी में सहेजें और परिवार के
                आपातकालीन नंबर हमेशा तैयार रखें।
              </p>
            </div>

            <div className="pt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('entry', 'hr')}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#B91C1C] text-white text-sm font-semibold hover:bg-[#991B1B] active:scale-[0.98] transition-all inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <HeartPulse className="w-4 h-4" />
                <span>{languageMode === 'hi' ? 'धड़कन दर्ज करें' : 'धड़कन दर्ज करें (BPM)'}</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('entry', 'bp')}
                className={`min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold active:scale-[0.98] transition-all inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${
                  bannerError
                    ? 'bg-[#1C1917] text-white hover:bg-[#292524]'
                    : 'bg-white text-[#1C1917] hover:bg-[#F3EFEA]'
                }`}
              >
                <Activity className="w-4 h-4" />
                <span>{languageMode === 'hi' ? 'रक्तचाप (BP) दर्ज करें' : 'रक्तचाप (BP) जोड़ें'}</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('report')}
                className={`min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold active:scale-[0.98] transition-all inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${
                  bannerError
                    ? 'bg-[#F3EFEA] text-[#1C1917] hover:bg-[#E8E3DC]'
                    : 'bg-white/90 text-[#1C1917] hover:bg-white'
                }`}
              >
                <BookOpen className="w-4 h-4 text-[#B91C1C]" />
                <span>PDF / फोटो रिपोर्ट AI</span>
              </button>
            </div>
          </div>
        </div>

        {/* Emergency 112 + Cloud Sync Quick Panel */}
        <div className="lg:col-span-5 flex flex-col justify-between gap-4 bg-white border border-[#E8E3DC] rounded-3xl p-6">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#1C1917]">आपातकालीन मदद (भारत)</h2>
              <span className="text-xs text-[#78716C] font-mono-num">112 सेवा</span>
            </div>
            <p className="text-sm text-[#57534E] leading-relaxed">
              किसी भी स्वास्थ्य या चिकित्सा आपातकाल में तुरंत भारत की राष्ट्रीय आपातकालीन सेवा{' '}
              <span className="font-semibold text-[#1C1917]">112</span> या अपने परिवार के मुख्य
              संपर्क को कॉल करें।
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('emergency')}
                className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-[#DC2626] text-white font-bold text-sm hover:bg-[#B91C1C] active:scale-[0.98] transition-all flex items-center justify-between gap-2"
              >
                <span className="inline-flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span className="truncate">112 सहायता खोलें</span>
                </span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('map')}
                className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-[#1C1917] text-white font-bold text-sm hover:bg-[#292524] active:scale-[0.98] transition-all flex items-center justify-between gap-2"
              >
                <span className="inline-flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#60A5FA] shrink-0" />
                  <span className="truncate">लाइव GPS मैप</span>
                </span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>

          <div className="border-t border-[#E8E3DC] pt-4 flex items-center justify-between gap-3">
            {primaryContact ? (
              <div className="min-w-0">
                <p className="text-xs text-[#78716C]">मुख्य पारिवारिक संपर्क</p>
                <p className="text-sm font-semibold text-[#1C1917] truncate">
                  {primaryContact.name} · {primaryContact.relation}
                </p>
              </div>
            ) : (
              <div className="min-w-0">
                <p className="text-xs text-[#78716C]">पारिवारिक सुरक्षा</p>
                <p className="text-sm font-medium text-[#57534E] truncate">
                  अभी कोई पारिवारिक संपर्क नहीं जुड़ा है
                </p>
              </div>
            )}

            {primaryContact ? (
              <a
                href={`tel:${primaryContact.phone.replace(/[^\d+*#]/g, '')}`}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F3EFEA] text-[#1C1917] text-xs font-semibold hover:bg-[#E8E3DC] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <PhoneCall className="w-4 h-4 text-[#B91C1C]" />
                <span>कॉल करें</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('emergency')}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F3EFEA] text-[#1C1917] text-xs font-semibold hover:bg-[#E8E3DC] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Users className="w-4 h-4" />
                <span>संपर्क जोड़ें</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Heart Rakshak AI Assistant Quick Launch Card */}
      <section className="bg-white border border-[#E8E3DC] rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="space-y-1 min-w-0">
            <h2 className="text-base font-bold text-[#1C1917]">
              Heart Rakshak AI स्वास्थ्य सहायक
            </h2>
            <p className="text-xs sm:text-sm text-[#57534E] leading-relaxed">
              दिल की सेहत, ब्लड प्रेशर, धड़कन, आहार या डॉक्टर से पूछने वाले सवालों के सरल हिन्दी में
              तुरंत जवाब पाएं।
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('assistant')}
          className="min-h-[46px] px-5 py-2.5 rounded-2xl bg-[#B91C1C] text-white text-sm font-bold hover:bg-[#991B1B] active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-4 h-4" />
          <span>AI से पूछें</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </section>

      {/* Daily Medication Reminder Section directly on Home Screen */}
      <MedicationReminderCard
        reminders={medicationReminders}
        languageMode={languageMode}
        notificationPermission={notificationPermission}
        onRequestNotificationPermission={onRequestNotificationPermission}
        onSaveReminder={onSaveMedicationReminder}
        onToggleReminder={onToggleMedicationReminder}
        onMarkTakenToday={onMarkMedicationTakenToday}
        onDeleteReminder={onDeleteMedicationReminder}
      />

      {/* Emergency Contacts & 112 Help Center directly on Home Screen */}
      <EmergencyScreen
        contacts={contacts}
        userName={user?.displayName}
        latestHr={latestHr}
        latestBp={latestBp}
        isEmbedded
        onSaveContact={onSaveContact}
        onDeleteContact={onDeleteContact}
      />

      {/* Cloud Sync Prompt when user is in local preview */}
      {!user && (
        <div className="bg-white border border-[#E8E3DC] rounded-2xl p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[#1C1917]">
              अपना स्वास्थ्य डेटा सुरक्षित रूप से सहेजें
            </p>
            <p className="text-xs text-[#57534E]">
              अभी आपका डेटा केवल इस डिवाइस पर सहेजा जा रहा है। सभी डिवाइस पर सिंक रखने के लिए Google
              से लॉगिन करें।
            </p>
            {authError && <p className="text-xs text-[#B91C1C] font-medium pt-1">{authError}</p>}
          </div>
          <button
            type="button"
            disabled={authLoading}
            onClick={onSignIn}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1C1917] text-white text-xs font-semibold hover:bg-[#292524] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {authLoading ? 'प्रतीक्षा करें...' : 'Google से साइन इन करें'}
          </button>
        </div>
      )}

      {/* User's Real Recorded Readings Summary (No fake readings ever shown!) */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-bold text-[#1C1917]">आपका ताज़ा स्वास्थ्य रिकॉर्ड</h2>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="text-sm font-semibold text-[#B91C1C] hover:underline inline-flex items-center gap-1 min-h-[44px]"
          >
            <span>पूरा इतिहास देखें</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Heart Rate Summary Card */}
          <div className="bg-white border border-[#E8E3DC] rounded-3xl p-6 flex flex-col justify-between gap-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#57534E]">अंतिम हृदय गति (धड़कन)</p>
                {latestHr ? (
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-4xl font-bold text-[#1C1917] font-mono-num">
                      {latestHr.bpm}
                    </span>
                    <span className="text-sm font-semibold text-[#57534E]">BPM</span>
                  </div>
                ) : (
                  <p className="mt-2 text-lg font-semibold text-[#78716C]">
                    अभी कोई रिकॉर्ड दर्ज नहीं है
                  </p>
                )}
              </div>
              <div className="w-11 h-11 rounded-2xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
                <HeartPulse className="w-5 h-5" />
              </div>
            </div>

            {latestHr && hrRef ? (
              <div className="border-t border-[#E8E3DC] pt-4 space-y-1">
                <p
                  className={`text-xs font-semibold ${
                    hrRef.tone === 'normal' ? 'text-[#0F766E]' : 'text-[#B45309]'
                  }`}
                >
                  {hrRef.label}
                </p>
                <p className="text-xs text-[#78716C]">
                  {formatHindiDateTime(latestHr.measuredAt)} ·{' '}
                  {ACTIVITY_LABELS[latestHr.activityState]?.[languageMode]}
                </p>
              </div>
            ) : (
              <div className="border-t border-[#E8E3DC] pt-4 flex items-center justify-between gap-3">
                <p className="text-xs text-[#78716C]">
                  अपनी पहली हृदय गति रीडिंग दर्ज करके ट्रैकिंग शुरू करें।
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('entry', 'hr')}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F3EFEA] text-[#1C1917] text-xs font-semibold hover:bg-[#E8E3DC] transition-colors whitespace-nowrap shrink-0"
                >
                  अभी दर्ज करें
                </button>
              </div>
            )}
          </div>

          {/* Blood Pressure Summary Card */}
          <div className="bg-white border border-[#E8E3DC] rounded-3xl p-6 flex flex-col justify-between gap-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#57534E]">अंतिम रक्तचाप (BP)</p>
                {latestBp ? (
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-4xl font-bold text-[#1C1917] font-mono-num">
                      {latestBp.systolic}/{latestBp.diastolic}
                    </span>
                    <span className="text-sm font-semibold text-[#57534E]">mmHg</span>
                  </div>
                ) : (
                  <p className="mt-2 text-lg font-semibold text-[#78716C]">
                    अभी कोई रिकॉर्ड दर्ज नहीं है
                  </p>
                )}
              </div>
              <div className="w-11 h-11 rounded-2xl bg-[#F0FDFA] text-[#0F766E] flex items-center justify-center shrink-0">
                <Activity className="w-5 h-5" />
              </div>
            </div>

            {latestBp && bpRef ? (
              <div className="border-t border-[#E8E3DC] pt-4 space-y-1">
                <p
                  className={`text-xs font-semibold ${
                    bpRef.tone === 'normal' ? 'text-[#0F766E]' : 'text-[#B45309]'
                  }`}
                >
                  {bpRef.label}
                </p>
                <p className="text-xs text-[#78716C]">
                  {formatHindiDateTime(latestBp.measuredAt)}
                  {latestBp.pulse ? ` · पल्स ${latestBp.pulse} BPM` : ''}
                </p>
              </div>
            ) : (
              <div className="border-t border-[#E8E3DC] pt-4 flex items-center justify-between gap-3">
                <p className="text-xs text-[#78716C]">
                  BP मशीन से प्राप्त सिस्टोलिक और डायस्टोलिक माप यहाँ सहेजें।
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('entry', 'bp')}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F3EFEA] text-[#1C1917] text-xs font-semibold hover:bg-[#E8E3DC] transition-colors whitespace-nowrap shrink-0"
                >
                  अभी दर्ज करें
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Educational Hindi Heart Wellness Tips & Smartwatch Future Teaser */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-[#E8E3DC] rounded-3xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-[#B91C1C]" />
            <h2 className="text-base font-bold text-[#1C1917]">
              दिल की सेहत के लिए सरल शैक्षिक जानकारी
            </h2>
          </div>

          <div className="divide-y divide-[#E8E3DC]">
            <div className="py-3 first:pt-0">
              <p className="text-sm font-semibold text-[#1C1917]">1. सही समय पर आराम से माप लें</p>
              <p className="text-xs sm:text-sm text-[#57534E] mt-1 leading-relaxed">
                रक्तचाप या धड़कन मापने से पहले कम से कम 5 मिनट शांत बैठें। पैर ज़मीन पर सीधे रखें और
                चाय/कॉफ़ी पीने के तुरंत बाद माप न लें।
              </p>
            </div>
            <div className="py-3">
              <p className="text-sm font-semibold text-[#1C1917]">2. कम नमक और संतुलित भोजन</p>
              <p className="text-xs sm:text-sm text-[#57534E] mt-1 leading-relaxed">
                दैनिक भोजन में ताज़ी सब्ज़ियाँ, दालें, फल और साबुत अनाज शामिल करें तथा अतिरिक्त नमक व
                तले हुए भोजन को सीमित रखें।
              </p>
            </div>
            <div className="py-3 last:pb-0">
              <p className="text-sm font-semibold text-[#1C1917]">3. रोज़ाना हल्का टहलना</p>
              <p className="text-xs sm:text-sm text-[#57534E] mt-1 leading-relaxed">
                प्रतिदिन 25–30 मिनट की सामान्य सैर और गहरी साँस लेने का अभ्यास हृदय स्वास्थ्य के लिए
                लाभकारी माना जाता है।
              </p>
            </div>
          </div>
        </div>

        {/* Smartwatch Bluetooth Connection Card */}
        <div className="lg:col-span-5 bg-white border border-[#E8E3DC] rounded-3xl p-6 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2563EB]">
                {bluetooth.connectedWatch ? (
                  <BluetoothConnected className="w-4 h-4 text-[#0F766E]" />
                ) : (
                  <Bluetooth className="w-4 h-4" />
                )}
                <span className={bluetooth.connectedWatch ? 'text-[#0F766E]' : 'text-[#2563EB]'}>
                  {bluetooth.connectedWatch ? 'ब्लूटूथ स्मार्टवॉच जुड़ी है' : 'स्मार्टवॉच ब्लूटूथ जुड़ाव'}
                </span>
              </span>
              {bluetooth.connectedWatch?.batteryLevel !== null && bluetooth.connectedWatch ? (
                <span className="inline-flex items-center gap-1 text-xs font-mono-num font-bold text-[#0F766E] bg-[#F0FDFA] px-2 py-0.5 rounded-lg">
                  <Battery className="w-3.5 h-3.5" />
                  <span>{bluetooth.connectedWatch.batteryLevel}%</span>
                </span>
              ) : (
                <Watch className="w-5 h-5 text-[#57534E]" />
              )}
            </div>

            {bluetooth.connectedWatch ? (
              <div className="space-y-2.5">
                <h2 className="text-base font-bold text-[#1C1917] truncate">
                  {bluetooth.connectedWatch.name}
                </h2>
                {bluetooth.liveBpm !== null ? (
                  <div className="flex items-center justify-between gap-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl px-4 py-3">
                    <div>
                      <p className="text-[11px] font-semibold text-[#57534E]">लाइव हृदय गति</p>
                      <p className="text-2xl font-bold font-mono-num text-[#1C1917]">
                        {bluetooth.liveBpm}{' '}
                        <span className="text-xs font-semibold text-[#57534E]">BPM</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={bluetooth.savingReading}
                      onClick={() => void bluetooth.saveLiveHeartRateNow('resting')}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#B91C1C] text-white text-xs font-bold hover:bg-[#991B1B] inline-flex items-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>सेव करें</span>
                    </button>
                  </div>
                ) : (
                  <p className="text-xs sm:text-sm text-[#57534E] leading-relaxed">
                    {bluetooth.connectedWatch.hasHeartRateService
                      ? 'घड़ी जुड़ गई है। कलाई पर पहनने के बाद लाइव BPM सिग्नल यहाँ दिखेगा।'
                      : 'घड़ी ब्लूटूथ से जुड़ गई है। लाइव रीडिंग के लिए घड़ी में "HR Broadcast" चालू करें।'}
                  </p>
                )}
              </div>
            ) : (
              <>
                <h2 className="text-base font-bold text-[#1C1917]">
                  अपनी स्मार्टवॉच को ब्लूटूथ से जोड़ें
                </h2>
                <p className="text-sm text-[#57534E] leading-relaxed">
                  अपनी स्मार्टवॉच (Noise, boAt, Amazfit, Wear OS, Galaxy Watch आदि) को सीधे ब्लूटूथ
                  से कनेक्ट करके वास्तविक धड़कन (BPM) व बैटरी विवरण देखें और सेव करें।
                </p>
              </>
            )}

            {bluetooth.bluetoothError && (
              <p className="text-xs text-[#B91C1C] font-medium">{bluetooth.bluetoothError}</p>
            )}
          </div>

          <div className="space-y-2">
            {bluetooth.connectedWatch ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('smartwatch')}
                  className="min-h-[44px] px-3 py-2.5 rounded-xl bg-[#1C1917] text-white text-xs font-semibold hover:bg-[#292524] transition-colors inline-flex items-center justify-center gap-1.5"
                >
                  <span>वॉच विवरण</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void bluetooth.disconnectWatch()}
                  className="min-h-[44px] px-3 py-2.5 rounded-xl bg-[#FEF2F2] text-[#B91C1C] text-xs font-semibold hover:bg-[#FEE2E2] transition-colors"
                >
                  डिस्कनेक्ट करें
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  disabled={bluetooth.isConnecting || (!bluetooth.isSupported && !bluetooth.isNative)}
                  onClick={() => void bluetooth.connectWithBluetoothPicker()}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {bluetooth.isConnecting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Bluetooth className="w-4 h-4" />
                  )}
                  <span>
                    {bluetooth.isConnecting
                      ? 'घड़ी खोजी जा रही है...'
                      : 'ब्लूटूथ से स्मार्टवॉच कनेक्ट करें'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('smartwatch')}
                  className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#F3EFEA] text-[#1C1917] text-xs font-semibold hover:bg-[#E8E3DC] transition-colors flex items-center justify-between"
                >
                  <span>स्मार्टवॉच सेटिंग्स और जोड़ी गई घड़ियाँ देखें</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
