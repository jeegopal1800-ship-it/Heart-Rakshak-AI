import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlarmClock,
  Check,
  FileText,
  FileUp,
  HeartPulse,
  Home,
  MapPin,
  PhoneCall,
  ShieldAlert,
  Sparkles,
  Watch,
  X,
} from 'lucide-react';
import { AiAssistantScreen } from './components/AiAssistantScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { EmergencyScreen } from './components/EmergencyScreen';
import { HistoryReportsScreen } from './components/HistoryReportsScreen';
import { HomeScreen } from './components/HomeScreen';
import { LiveMapScreen } from './components/LiveMapScreen';
import { ReportAnalysisScreen } from './components/ReportAnalysisScreen';
import { SmartwatchSettingsScreen } from './components/SmartwatchSettingsScreen';
import { VitalEntryScreen } from './components/VitalEntryScreen';
import { useHealthData } from './hooks/useHealthData';
import { useLiveLocation } from './hooks/useLiveLocation';
import { useSmartwatchBluetooth } from './hooks/useSmartwatchBluetooth';
import { playMedicationReminderChime } from './lib/emergencySound';
import {
  formatHindiTime12h,
  getLocalDateKey,
  getLocalTimeHHMM,
} from './lib/healthUtils';
import { AppTab, MEDICATION_MEAL_LABELS, MedicationReminder } from './types/health';

const DESKTOP_NAV_ITEMS: { id: AppTab; label: string }[] = [
  { id: 'home', label: 'होम' },
  { id: 'assistant', label: 'AI सहायक' },
  { id: 'entry', label: 'माप दर्ज करें' },
  { id: 'report', label: 'रिपोर्ट AI' },
  { id: 'history', label: 'इतिहास' },
  { id: 'map', label: 'लाइव मैप' },
  { id: 'smartwatch', label: 'सेटिंग्स' },
];

const MOBILE_NAV_ITEMS: { id: AppTab; label: string }[] = [
  { id: 'home', label: 'होम' },
  { id: 'entry', label: 'दर्ज करें' },
  { id: 'report', label: 'रिपोर्ट' },
  { id: 'history', label: 'इतिहास' },
  { id: 'map', label: 'मैप' },
  { id: 'emergency', label: '112' },
];

function HeartRakshakApp() {
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [entryFocus, setEntryFocus] = useState<'hr' | 'bp'>('hr');
  const [emblemError, setEmblemError] = useState(false);

  const liveLocation = useLiveLocation();

  const {
    user,
    authLoading,
    authError,
    languageMode,
    heartRates,
    bloodPressures,
    contacts,
    smartwatchPref,
    reportAnalyses,
    medicationReminders,
    signInWithGoogle,
    signOutUser,
    setLanguageMode,
    addHeartRate,
    deleteHeartRate,
    addBloodPressure,
    deleteBloodPressure,
    saveEmergencyContact,
    deleteEmergencyContact,
    saveSmartwatchPreference,
    addReportAnalysis,
    deleteReportAnalysis,
    saveMedicationReminder,
    toggleMedicationReminder,
    markMedicationTakenToday,
    deleteMedicationReminder,
  } = useHealthData();

  const smartwatchBluetooth = useSmartwatchBluetooth({
    onSaveHeartRate: addHeartRate,
    onSaveBloodPressure: addBloodPressure,
  });

  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => {
    if (typeof window === 'undefined') return 'unsupported';
    const androidBridge = (
      window as unknown as {
        HeartRakshakAndroid?: { getNotificationPermissionState?: () => string };
      }
    ).HeartRakshakAndroid;
    if (androidBridge?.getNotificationPermissionState) {
      const state = androidBridge.getNotificationPermissionState();
      if (state === 'granted' || state === 'denied' || state === 'default') {
        return state;
      }
    }
    if (!('Notification' in window)) {
      return 'unsupported';
    }
    return Notification.permission;
  });

  const [dueMedicationAlerts, setDueMedicationAlerts] = useState<MedicationReminder[]>([]);
  const firedAlertsRef = useRef<Set<string>>((() => {
    try {
      const raw = localStorage.getItem('hr_rakshak_med_fired_v1');
      if (!raw) return new Set<string>();
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return new Set<string>();
      const todayKey = getLocalDateKey();
      return new Set(
        parsed.filter((entry): entry is string => typeof entry === 'string' && entry.includes(`_${todayKey}_`))
      );
    } catch {
      return new Set<string>();
    }
  })());

  const requestNotificationPermission = useCallback(async () => {
    if (typeof window === 'undefined') {
      setNotificationPermission('unsupported');
      return;
    }

    const win = window as unknown as {
      HeartRakshakAndroid?: {
        requestNotificationPermission?: (requestId: string) => void;
      };
      __hrNotifyPermResolve?: (requestId: string, state: string) => void;
    };

    if (win.HeartRakshakAndroid?.requestNotificationPermission) {
      try {
        const reqId = `notif_${Date.now()}`;
        const state = await new Promise<string>((resolve) => {
          const timer = window.setTimeout(() => resolve('default'), 15000);
          win.__hrNotifyPermResolve = (id: string, resState: string) => {
            if (id !== reqId) return;
            window.clearTimeout(timer);
            delete win.__hrNotifyPermResolve;
            resolve(resState);
          };
          win.HeartRakshakAndroid?.requestNotificationPermission?.(reqId);
        });
        if (state === 'granted' || state === 'denied' || state === 'default') {
          setNotificationPermission(state);
        }
      } catch {
        // Ignore native notification prompt failure
      }
      return;
    }

    if (!('Notification' in window)) {
      setNotificationPermission('unsupported');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setNotificationPermission(result);
    } catch {
      // Ignore permission request failure in restricted webviews
    }
  }, []);

  useEffect(() => {
    const checkDueReminders = () => {
      const todayKey = getLocalDateKey();
      const nowHHMM = getLocalTimeHHMM();
      const newlyDue: MedicationReminder[] = [];

      for (const rem of medicationReminders) {
        if (!rem.isEnabled) continue;
        if (rem.lastTakenDate === todayKey) continue;
        if (rem.reminderTime !== nowHHMM) continue;

        const fireKey = `${rem.id}_${todayKey}_${nowHHMM}`;
        if (firedAlertsRef.current.has(fireKey)) continue;

        firedAlertsRef.current.add(fireKey);
        newlyDue.push(rem);
      }

      if (newlyDue.length > 0) {
        try {
          const todayEntries = Array.from(firedAlertsRef.current).filter((entry) =>
            entry.includes(`_${todayKey}_`)
          );
          firedAlertsRef.current = new Set(todayEntries);
          localStorage.setItem('hr_rakshak_med_fired_v1', JSON.stringify(todayEntries));
        } catch {
          // Ignore storage error
        }

        playMedicationReminderChime();

        setDueMedicationAlerts((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          return [...newlyDue.filter((n) => !existingIds.has(n.id)), ...prev];
        });

        const androidBridge =
          typeof window !== 'undefined'
            ? (
                window as unknown as {
                  HeartRakshakAndroid?: {
                    showMedicationNotification?: (id: string, title: string, body: string) => void;
                  };
                }
              ).HeartRakshakAndroid
            : undefined;

        for (const rem of newlyDue) {
          const mealNote =
            MEDICATION_MEAL_LABELS[rem.mealTiming]?.[languageMode] ??
            MEDICATION_MEAL_LABELS.anytime[languageMode];
          const title = `दवा लेने का समय: ${rem.medicineName}`;
          const body = `${rem.dosage ? `${rem.dosage} · ` : ''}${mealNote} (${formatHindiTime12h(
            rem.reminderTime,
            languageMode
          )})`;

          if (androidBridge?.showMedicationNotification) {
            try {
              androidBridge.showMedicationNotification(rem.id, title, body);
            } catch {
              // Ignore Android notification errors
            }
          } else if (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted'
          ) {
            try {
              new Notification(title, {
                body,
                tag: `heart-rakshak-med-${rem.id}`,
              });
            } catch {
              // Ignore browser Notification constructor errors on mobile WebViews
            }
          }
        }
      }
    };

    checkDueReminders();
    const timer = window.setInterval(checkDueReminders, 10000);
    return () => window.clearInterval(timer);
  }, [languageMode, medicationReminders]);

  useEffect(() => {
    const todayKey = getLocalDateKey();
    const validIds = new Set(
      medicationReminders
        .filter((r) => r.isEnabled && r.lastTakenDate !== todayKey)
        .map((r) => r.id)
    );
    setDueMedicationAlerts((prev) => prev.filter((item) => validIds.has(item.id)));
  }, [medicationReminders]);

  const handleNavigate = (tab: AppTab, focus?: 'hr' | 'bp') => {
    if (focus) {
      setEntryFocus(focus);
    }
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-[#FAF9F7] text-[#1C1917] flex flex-col">
      {/* Desktop 3-Zone Top Bar */}
      <header className="hidden md:block sticky top-0 z-30 bg-[#FAF9F7]/95 backdrop-blur-md border-b border-[#E8E3DC] no-print">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => handleNavigate('home')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left"
          >
            {!emblemError ? (
              <img
                src="/src/assets/images/heart_rakshak_emblem_1794846559291.jpg"
                alt="Heart Rakshak AI प्रतीक"
                referrerPolicy="no-referrer"
                onError={() => setEmblemError(true)}
                className="w-8 h-8 rounded-full object-cover border border-[#E8E3DC]"
              />
            ) : (
              <span className="w-8 h-8 rounded-full bg-[#B91C1C] text-white flex items-center justify-center">
                <HeartPulse className="w-4 h-4" />
              </span>
            )}
            <span className="font-display text-lg font-bold tracking-tight text-[#1C1917]">
              Heart Rakshak AI
            </span>
          </button>

          {/* Zone 2: 5 Clean Single-Line Text Navigation Links */}
          <nav className="flex items-center gap-6" aria-label="मुख्य नेविगेशन">
            {DESKTOP_NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    isActive
                      ? 'text-[#B91C1C] border-[#B91C1C] font-semibold'
                      : 'text-[#57534E] border-transparent hover:text-[#1C1917]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Emergency Action */}
          <button
            type="button"
            onClick={() => handleNavigate('emergency')}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#DC2626] text-white text-xs font-bold hover:bg-[#B91C1C] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <PhoneCall className="w-3.5 h-3.5" />
            <span>112 सहायता और संपर्क</span>
          </button>
        </div>
      </header>

      {/* Mobile Compact Top App Bar (52px) */}
      <header className="md:hidden sticky top-0 z-30 h-[52px] bg-[#FAF9F7]/95 backdrop-blur-md border-b border-[#E8E3DC] px-4 flex items-center justify-between gap-4 no-print">
        <button
          type="button"
          onClick={() => handleNavigate('home')}
          className="flex items-center gap-2 min-w-0"
        >
          {!emblemError ? (
            <img
              src="/src/assets/images/heart_rakshak_emblem_1794846559291.jpg"
              alt="Heart Rakshak AI प्रतीक"
              referrerPolicy="no-referrer"
              onError={() => setEmblemError(true)}
              className="w-7 h-7 rounded-full object-cover border border-[#E8E3DC] shrink-0"
            />
          ) : (
            <span className="w-7 h-7 rounded-full bg-[#B91C1C] text-white flex items-center justify-center shrink-0">
              <HeartPulse className="w-4 h-4" />
            </span>
          )}
          <span className="font-display text-base font-bold text-[#1C1917] truncate">
            Heart Rakshak AI
          </span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => handleNavigate('assistant')}
            className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'assistant'
                ? 'bg-[#B91C1C] text-white'
                : 'bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavigate('smartwatch')}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#F3EFEA] text-[#1C1917] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <span className="relative inline-flex">
              <Watch className="w-3.5 h-3.5" />
              {smartwatchBluetooth.connectedWatch && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#0F766E]" />
              )}
            </span>
            <span>{smartwatchBluetooth.connectedWatch ? 'वॉच' : 'सेटिंग्स'}</span>
          </button>
        </div>
      </header>

      {/* Main Content Canvas */}
      <main
        className={`flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 ${
          activeTab === 'assistant'
            ? 'py-2.5 sm:py-4 pb-[72px] md:pb-4'
            : 'py-6 sm:py-8 pb-24 md:pb-12'
        }`}
      >
        {dueMedicationAlerts.length > 0 && (
          <div
            role="alert"
            aria-live="assertive"
            className="mb-6 rounded-3xl border-2 border-[#B91C1C] bg-[#FEF2F2] p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center gap-2.5 text-[#B91C1C]">
              <AlarmClock className="w-5 h-5 shrink-0" />
              <p className="text-sm sm:text-base font-bold">
                दवा लेने का समय हो गया है
              </p>
            </div>
            <div className="space-y-2.5">
              {dueMedicationAlerts.map((alertItem) => (
                <div
                  key={alertItem.id}
                  className="bg-white border border-[#E8E3DC] rounded-2xl p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm sm:text-base font-bold text-[#1C1917] truncate">
                      {alertItem.medicineName}
                    </p>
                    <p className="text-xs text-[#57534E]">
                      {formatHindiTime12h(alertItem.reminderTime, languageMode)}
                      {alertItem.dosage ? ` · ${alertItem.dosage}` : ''}
                      {' · '}
                      {MEDICATION_MEAL_LABELS[alertItem.mealTiming]?.[languageMode]}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        void markMedicationTakenToday(alertItem.id, getLocalDateKey())
                          .then(() => {
                            setDueMedicationAlerts((prev) =>
                              prev.filter((item) => item.id !== alertItem.id)
                            );
                          })
                          .catch(() => undefined);
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D9488] inline-flex items-center gap-1.5"
                    >
                      <Check className="w-4 h-4" />
                      <span>दवा ले ली</span>
                    </button>
                    <button
                      type="button"
                      aria-label="अलर्ट बंद करें"
                      onClick={() =>
                        setDueMedicationAlerts((prev) =>
                          prev.filter((item) => item.id !== alertItem.id)
                        )
                      }
                      className="min-h-[44px] min-w-[44px] rounded-xl border border-[#E8E3DC] bg-[#FAF9F7] text-[#57534E] hover:bg-[#E8E3DC] flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'home' && (
          <HomeScreen
            user={user}
            languageMode={languageMode}
            heartRates={heartRates}
            bloodPressures={bloodPressures}
            contacts={contacts}
            medicationReminders={medicationReminders}
            notificationPermission={notificationPermission}
            onRequestNotificationPermission={requestNotificationPermission}
            onSaveMedicationReminder={saveMedicationReminder}
            onToggleMedicationReminder={toggleMedicationReminder}
            onMarkMedicationTakenToday={markMedicationTakenToday}
            onDeleteMedicationReminder={deleteMedicationReminder}
            onNavigate={handleNavigate}
            onSaveContact={saveEmergencyContact}
            onDeleteContact={deleteEmergencyContact}
            onSignIn={signInWithGoogle}
            authLoading={authLoading}
            authError={authError}
            bluetooth={smartwatchBluetooth}
          />
        )}

        {activeTab === 'entry' && (
          <VitalEntryScreen
            initialMode={entryFocus}
            languageMode={languageMode}
            onAddHeartRate={addHeartRate}
            onAddBloodPressure={addBloodPressure}
            onDoneNavigateHistory={() => handleNavigate('history')}
            onNavigateEmergency={() => handleNavigate('emergency')}
          />
        )}

        {activeTab === 'report' && (
          <ReportAnalysisScreen
            languageMode={languageMode}
            reportAnalyses={reportAnalyses}
            onSaveAnalysis={addReportAnalysis}
            onDeleteAnalysis={deleteReportAnalysis}
            onNavigateEmergency={() => handleNavigate('emergency')}
          />
        )}

        {activeTab === 'assistant' && (
          <AiAssistantScreen
            user={user}
            languageMode={languageMode}
            latestHr={heartRates[0] ?? null}
            latestBp={bloodPressures[0] ?? null}
            activeMedCount={medicationReminders.filter((m) => m.isEnabled).length}
            onNavigateEmergency={() => handleNavigate('emergency')}
          />
        )}

        {activeTab === 'history' && (
          <HistoryReportsScreen
            userName={user?.displayName}
            languageMode={languageMode}
            heartRates={heartRates}
            bloodPressures={bloodPressures}
            medicationReminders={medicationReminders}
            onDeleteHeartRate={deleteHeartRate}
            onDeleteBloodPressure={deleteBloodPressure}
            onGoToEntry={(mode) => handleNavigate('entry', mode)}
          />
        )}

        {activeTab === 'emergency' && (
          <EmergencyScreen
            contacts={contacts}
            userName={user?.displayName}
            latestHr={heartRates[0] ?? null}
            latestBp={bloodPressures[0] ?? null}
            onSaveContact={saveEmergencyContact}
            onDeleteContact={deleteEmergencyContact}
          />
        )}

        {activeTab === 'smartwatch' && (
          <SmartwatchSettingsScreen
            user={user}
            authLoading={authLoading}
            authError={authError}
            languageMode={languageMode}
            smartwatchPref={smartwatchPref}
            bluetooth={smartwatchBluetooth}
            onChangeLanguage={setLanguageMode}
            onSaveSmartwatchPref={saveSmartwatchPreference}
            onSignIn={signInWithGoogle}
            onSignOut={signOutUser}
          />
        )}
      </main>

      {activeTab === 'map' && (
        <LiveMapScreen
          liveLocation={liveLocation}
          contacts={contacts}
          userName={user?.displayName}
          onOpenEmergencyContacts={() => handleNavigate('emergency')}
          onClose={() => handleNavigate('home')}
        />
      )}

      {/* Educational Disclaimer Footer */}
      {activeTab !== 'assistant' && activeTab !== 'map' && (
        <footer className="border-t border-[#E8E3DC] bg-white/70 px-4 sm:px-6 py-6 pb-24 md:pb-8">
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#57534E]">
            <p className="leading-relaxed max-w-3xl">
              <span className="font-semibold text-[#1C1917]">महत्वपूर्ण शैक्षिक सूचना:</span> Heart
              Rakshak AI केवल एक शैक्षिक स्वास्थ्य ट्रैकिंग और रिपोर्ट समझाने वाला प्रोटोटाइप है। यह
              डॉक्टर के चिकित्सीय निदान (Medical Diagnosis) का विकल्प नहीं है। आपातकालीन स्थिति में
              तुरंत भारत के हेल्पलाइन नंबर <span className="font-semibold text-[#1C1917]">112</span> पर
              कॉल करें या डॉक्टर से परामर्श लें।
            </p>
            <span className="text-[#78716C] whitespace-nowrap shrink-0">Heart Rakshak AI · भारत</span>
          </div>
        </footer>
      )}

      {/* Mobile Fixed Bottom Thumb Navigation Bar (64px) */}
      <nav
        aria-label="मोबाइल नेविगेशन"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-[#E8E3DC] grid grid-cols-6 items-center no-print"
      >
        {MOBILE_NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          const Icon =
            item.id === 'home'
              ? Home
              : item.id === 'entry'
              ? HeartPulse
              : item.id === 'report'
              ? FileUp
              : item.id === 'history'
              ? FileText
              : item.id === 'map'
              ? MapPin
              : ShieldAlert;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              className={`h-full min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors ${
                isActive ? 'text-[#B91C1C]' : 'text-[#57534E]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <HeartRakshakApp />
    </ErrorBoundary>
  );
}
