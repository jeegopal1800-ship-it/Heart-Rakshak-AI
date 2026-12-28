import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Activity,
  AlertCircle,
  Battery,
  Bluetooth,
  BluetoothConnected,
  BluetoothSearching,
  CheckCircle2,
  HeartPulse,
  Languages,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  Save,
  Settings2,
  ShieldCheck,
  Watch,
} from 'lucide-react';
import { UseSmartwatchBluetoothReturn } from '../hooks/useSmartwatchBluetooth';
import { formatHindiDateTime } from '../lib/healthUtils';
import {
  ACTIVITY_LABELS,
  ActivityState,
  LanguageMode,
  SMARTWATCH_BRANDS,
  SmartwatchPreference,
  SYNC_MODE_LABELS,
  SyncPreference,
} from '../types/health';

interface SmartwatchSettingsScreenProps {
  user: User | null;
  authLoading: boolean;
  authError: string | null;
  languageMode: LanguageMode;
  smartwatchPref: SmartwatchPreference | null;
  bluetooth: UseSmartwatchBluetoothReturn;
  onChangeLanguage: (mode: LanguageMode) => Promise<void>;
  onSaveSmartwatchPref: (brand: string, syncPref: SyncPreference) => Promise<void>;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const SmartwatchSettingsScreen: React.FC<SmartwatchSettingsScreenProps> = ({
  user,
  authLoading,
  authError,
  languageMode,
  smartwatchPref,
  bluetooth,
  onChangeLanguage,
  onSaveSmartwatchPref,
  onSignIn,
  onSignOut,
}) => {
  const [imgError, setImgError] = useState(false);
  const [selectedBrand, setSelectedBrand] = useState<string>(
    smartwatchPref?.deviceBrand || SMARTWATCH_BRANDS[0]
  );
  const [selectedSync, setSelectedSync] = useState<SyncPreference>(
    smartwatchPref?.syncPreference || 'bluetooth_ble'
  );
  const [savingWatch, setSavingWatch] = useState(false);
  const [watchSavedMsg, setWatchSavedMsg] = useState(false);
  const [watchErrorMsg, setWatchErrorMsg] = useState<string | null>(null);
  const [langErrorMsg, setLangErrorMsg] = useState<string | null>(null);
  const [heartRateOnlyFilter, setHeartRateOnlyFilter] = useState(false);
  const [watchActivityState, setWatchActivityState] = useState<ActivityState>('resting');

  useEffect(() => {
    if (smartwatchPref) {
      setSelectedBrand(smartwatchPref.deviceBrand);
      setSelectedSync(smartwatchPref.syncPreference);
    }
  }, [smartwatchPref]);

  const handleSaveWatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWatch(true);
    setWatchSavedMsg(false);
    setWatchErrorMsg(null);
    try {
      await onSaveSmartwatchPref(selectedBrand, selectedSync);
      setWatchSavedMsg(true);
      setTimeout(() => setWatchSavedMsg(false), 3500);
    } catch {
      setWatchErrorMsg('प्राथमिकता सहेजने में समस्या आई। कृपया पुनः प्रयास करें।');
    } finally {
      setSavingWatch(false);
    }
  };

  const handleLanguageSwitch = async (mode: LanguageMode) => {
    setLangErrorMsg(null);
    try {
      await onChangeLanguage(mode);
    } catch {
      setLangErrorMsg('भाषा सेटिंग अपडेट करने में समस्या आई।');
    }
  };

  const {
    isNative,
    isSupported,
    isConnecting,
    isScanningBonded,
    connectedWatch,
    bondedDevices,
    lastSavedWatchInfo,
    liveBpm,
    liveBpmAt,
    sensorContactDetected,
    liveBp,
    bluetoothError,
    statusMessage,
    autoSaveHeartRate,
    savingReading,
    setAutoSaveHeartRate,
    connectWithBluetoothPicker,
    connectToKnownDevice,
    reconnectLastWatch,
    refreshBondedDevices,
    openNativeBluetoothSettings,
    disconnectWatch,
    saveLiveHeartRateNow,
    saveLiveBloodPressureNow,
  } = bluetooth;

  return (
    <div className="space-y-8">
      {/* Primary Bluetooth Smartwatch Holder Connection Panel */}
      <section className="bg-white border border-[#E8E3DC] rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-5 relative min-h-[240px] bg-[#F3EFEA]">
          {!imgError ? (
            <img
              src="/src/assets/images/smartwatch_preview_1794846559737.jpg"
              alt="स्मार्टवॉच ब्लूटूथ स्वास्थ्य डेटा जुड़ाव"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center text-[#57534E]">
              <Watch className="w-12 h-12 text-[#B91C1C] mb-3" />
              <p className="text-sm font-semibold text-[#1C1917]">स्मार्टवॉच ब्लूटूथ जुड़ाव</p>
            </div>
          )}

          {/* Live Connection Status Overlay Pill on Watch Preview */}
          <div className="absolute bottom-4 left-4 right-4 bg-white/95 backdrop-blur-md border border-[#E8E3DC] rounded-2xl p-3.5 shadow-sm flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  connectedWatch
                    ? 'bg-[#CCFBF1] text-[#0F766E]'
                    : 'bg-[#EFF6FF] text-[#2563EB]'
                }`}
              >
                {connectedWatch ? (
                  <BluetoothConnected className="w-5 h-5" />
                ) : (
                  <Bluetooth className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#1C1917] truncate">
                  {connectedWatch ? connectedWatch.name : 'कोई स्मार्टवॉच जुड़ी नहीं है'}
                </p>
                <p className="text-[11px] text-[#57534E] truncate">
                  {connectedWatch
                    ? liveBpm !== null
                      ? `लाइव धड़कन: ${liveBpm} BPM`
                      : 'ब्लूटूथ (BLE) द्वारा सक्रिय'
                    : 'नीचे ब्लूटूथ बटन से अपनी घड़ी जोड़ें'}
                </p>
              </div>
            </div>

            {connectedWatch?.batteryLevel !== null && connectedWatch && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F0FDFA] text-[#0F766E] text-xs font-mono-num font-bold shrink-0">
                <Battery className="w-3.5 h-3.5" />
                <span>{connectedWatch.batteryLevel}%</span>
              </span>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2563EB]">
                <Bluetooth className="w-4 h-4" />
                <span>ब्लूटूथ (BLE) स्मार्टवॉच जुड़ाव सक्रिय</span>
              </span>
              {connectedWatch && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#CCFBF1] text-[#0F766E] text-xs font-bold">
                  <span className="w-2 h-2 rounded-full bg-[#0F766E] animate-pulse" />
                  <span>कनेक्टेड</span>
                </span>
              )}
            </div>

            <h1 className="text-2xl font-bold text-[#1C1917]">
              अपनी स्मार्टवॉच को ब्लूटूथ से जोड़ें
            </h1>
            <p className="text-sm text-[#57534E] leading-relaxed">
              अपनी स्मार्टवॉच या हार्ट-रेट बैंड को फोन के ब्लूटूथ से कनेक्ट करें ताकि घड़ी से मिलने वाली
              वास्तविक धड़कन (BPM) और बैटरी/रक्तचाप जानकारी सीधे ऐप में दिख सके और आपके रिकॉर्ड में
              सहेजी जा सके।
            </p>

            {/* Primary Bluetooth Action Controls */}
            {!connectedWatch ? (
              <div className="space-y-3 pt-1">
                {!isSupported && !isNative && (
                  <div className="rounded-2xl bg-[#FEF3C7] border border-[#FDE68A] p-3.5 text-xs text-[#92400E] leading-relaxed">
                    यह ब्राउज़र Web Bluetooth का समर्थन नहीं करता। कृपया अपने Android फोन पर{' '}
                    <strong>Google Chrome</strong> या <strong>Heart Rakshak AI Android ऐप</strong>{' '}
                    का उपयोग करके स्मार्टवॉच जोड़ें।
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={isConnecting || (!isSupported && !isNative)}
                    onClick={() =>
                      void connectWithBluetoothPicker({
                        heartRateServiceOnly: heartRateOnlyFilter,
                      })
                    }
                    className="min-h-[48px] px-5 py-3 rounded-2xl bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8] active:scale-[0.98] transition-all inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    {isConnecting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <BluetoothSearching className="w-4 h-4" />
                    )}
                    <span>
                      {isConnecting ? 'स्मार्टवॉच खोजी जा रही है...' : 'ब्लूटूथ से स्मार्टवॉच कनेक्ट करें'}
                    </span>
                  </button>

                  {lastSavedWatchInfo && (
                    <button
                      type="button"
                      disabled={isConnecting || (!isSupported && !isNative)}
                      onClick={() => void reconnectLastWatch()}
                      className="min-h-[48px] px-4 py-3 rounded-2xl bg-[#FAF9F7] border border-[#E8E3DC] text-[#1C1917] text-xs sm:text-sm font-semibold hover:bg-[#F3EFEA] transition-colors inline-flex items-center gap-2 disabled:opacity-50"
                    >
                      <RefreshCw className="w-4 h-4 text-[#0F766E]" />
                      <span>&ldquo;{lastSavedWatchInfo.name}&rdquo; फिर जोड़ें</span>
                    </button>
                  )}

                  {isNative && (
                    <button
                      type="button"
                      onClick={() => void openNativeBluetoothSettings()}
                      className="min-h-[48px] px-4 py-3 rounded-2xl bg-[#F3EFEA] text-[#1C1917] text-xs font-semibold hover:bg-[#E8E3DC] transition-colors inline-flex items-center gap-1.5"
                    >
                      <Settings2 className="w-4 h-4" />
                      <span>फोन Bluetooth सेटिंग्स</span>
                    </button>
                  )}
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-[#57534E] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={heartRateOnlyFilter}
                    onChange={(e) => setHeartRateOnlyFilter(e.target.checked)}
                    className="w-4 h-4 rounded border-[#CBD5E1] accent-[#2563EB]"
                  />
                  <span>केवल मानक Heart Rate (0x180D) प्रसारित करने वाली घड़ियाँ ही दिखाएं</span>
                </label>

                {/* Android Bonded (Already Paired) Watches Quick Connect */}
                {isNative && (
                  <div className="rounded-2xl bg-[#FAF9F7] border border-[#E8E3DC] p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-[#1C1917]">
                        फोन में पहले से पेयर (Paired) स्मार्टवॉच
                      </p>
                      <button
                        type="button"
                        disabled={isScanningBonded}
                        onClick={() => void refreshBondedDevices()}
                        className="text-xs font-semibold text-[#2563EB] hover:underline inline-flex items-center gap-1"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isScanningBonded ? 'animate-spin' : ''}`}
                        />
                        <span>रिफ्रेश करें</span>
                      </button>
                    </div>

                    {bondedDevices.length === 0 ? (
                      <p className="text-xs text-[#78716C]">
                        कोई पहले से पेयर ब्लूटूथ घड़ी नहीं मिली, या Bluetooth/Nearby Devices अनुमति की
                        प्रतीक्षा है। ऊपर दिए नीले बटन से स्कैन करें।
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {bondedDevices.map((dev) => (
                          <button
                            key={dev.deviceId}
                            type="button"
                            disabled={isConnecting}
                            onClick={() => void connectToKnownDevice(dev)}
                            className="min-h-[44px] px-3 py-2 rounded-xl bg-white border border-[#E8E3DC] hover:border-[#2563EB] text-left flex items-center justify-between gap-2 transition-colors disabled:opacity-50"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#1C1917] truncate">
                                {dev.name?.trim() || 'ब्लूटूथ डिवाइस'}
                              </p>
                              <p className="text-[10px] font-mono-num text-[#78716C] truncate">
                                {dev.deviceId}
                              </p>
                            </div>
                            <span className="text-[11px] font-bold text-[#2563EB] shrink-0">
                              जोड़ें
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              /* Connected Watch Live Readings & Controls */
              <div className="rounded-2xl bg-[#F8FAFC] border border-[#CBD5E1] p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <BluetoothConnected className="w-5 h-5 text-[#0F766E]" />
                      <h2 className="text-base font-bold text-[#1C1917]">{connectedWatch.name}</h2>
                    </div>
                    <p className="text-xs text-[#57534E]">
                      {[connectedWatch.manufacturer, connectedWatch.model]
                        .filter(Boolean)
                        .join(' · ') || 'ब्लूटूथ BLE कनेक्टेड'}
                      {connectedWatch.batteryLevel !== null
                        ? ` · बैटरी ${connectedWatch.batteryLevel}%`
                        : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void disconnectWatch()}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs font-bold hover:bg-[#FEE2E2] transition-colors"
                  >
                    डिस्कनेक्ट करें
                  </button>
                </div>

                {/* Live Watch Heart Rate Box */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#475569]">
                        घड़ी से लाइव हृदय गति
                      </span>
                      <HeartPulse className="w-4 h-4 text-[#B91C1C]" />
                    </div>
                    {liveBpm !== null ? (
                      <>
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-3xl font-bold font-mono-num text-[#1C1917]">
                            {liveBpm}
                          </span>
                          <span className="text-xs font-semibold text-[#57534E]">BPM</span>
                        </div>
                        <p className="text-[11px] text-[#64748B]">
                          {liveBpmAt ? formatHindiDateTime(liveBpmAt) : ''}
                          {sensorContactDetected === false
                            ? ' · घड़ी कलाई पर ठीक से पहनें'
                            : sensorContactDetected === true
                            ? ' · सेंसर संपर्क सही है'
                            : ''}
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-[#64748B] leading-relaxed">
                        {connectedWatch.hasHeartRateService
                          ? 'घड़ी से लाइव BPM सिग्नल आने की प्रतीक्षा है (सुनिश्चित करें घड़ी कलाई पर पहनी है)...'
                          : 'इस घड़ी ने मानक BLE हार्ट रेट (0x180D) ब्रॉडकास्ट नहीं भेजा है। अपनी घड़ी में "HR Broadcast" चालू करें।'}
                      </p>
                    )}
                  </div>

                  {/* Live Watch Blood Pressure Box (or HR Save Controls) */}
                  <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#475569]">
                        रक्तचाप (BP GATT) / सेव स्थिति
                      </span>
                      <Activity className="w-4 h-4 text-[#0F766E]" />
                    </div>
                    {liveBp ? (
                      <>
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-2xl font-bold font-mono-num text-[#1C1917]">
                            {liveBp.systolic}/{liveBp.diastolic}
                          </span>
                          <span className="text-xs font-semibold text-[#57534E]">mmHg</span>
                        </div>
                        <button
                          type="button"
                          disabled={savingReading}
                          onClick={() => void saveLiveBloodPressureNow()}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#115E59] inline-flex items-center gap-1.5"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>रियल BP सेव करें</span>
                        </button>
                      </>
                    ) : (
                      <p className="text-xs text-[#64748B] leading-relaxed">
                        {connectedWatch.hasBloodPressureService
                          ? 'ब्लड प्रेशर माप शुरू करने पर रीडिंग यहाँ दिखेगी।'
                          : 'यह घड़ी मानक BLE BP (0x1810) सेवा प्रसारित नहीं करती। आप धड़कन यहाँ से सीधे सेव कर सकते हैं।'}
                      </p>
                    )}
                  </div>
                </div>

                {/* Save Live Heart Rate Reading to User History */}
                {liveBpm !== null && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-t border-[#E2E8F0]">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <select
                        aria-label="माप के समय स्थिति"
                        value={watchActivityState}
                        onChange={(e) => setWatchActivityState(e.target.value as ActivityState)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white border border-[#CBD5E1] text-xs font-semibold text-[#1C1917]"
                      >
                        {(Object.keys(ACTIVITY_LABELS) as ActivityState[]).map((st) => (
                          <option key={st} value={st}>
                            {ACTIVITY_LABELS[st][languageMode]}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={savingReading}
                        onClick={() => void saveLiveHeartRateNow(watchActivityState)}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-[#B91C1C] text-white text-xs font-bold hover:bg-[#991B1B] inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{liveBpm} BPM इतिहास में सेव करें</span>
                      </button>
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs font-medium text-[#334155] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoSaveHeartRate}
                        onChange={(e) => setAutoSaveHeartRate(e.target.checked)}
                        className="w-4 h-4 rounded accent-[#0F766E]"
                      />
                      <span>ऑटो-सेव (हर 1 मिनट में)</span>
                    </label>
                  </div>
                )}
              </div>
            )}

            {statusMessage && (
              <div className="rounded-2xl bg-[#F0FDFA] border border-[#99F6E4] px-4 py-3 text-xs font-medium text-[#0F766E] flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{statusMessage}</span>
              </div>
            )}

            {bluetoothError && (
              <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-xs font-medium text-[#B91C1C] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{bluetoothError}</span>
              </div>
            )}

            <div className="text-xs text-[#57534E] bg-[#FAF9F7] border border-[#E8E3DC] rounded-2xl p-3.5 space-y-1">
              <p className="font-bold text-[#1C1917]">स्मार्टवॉच जोड़ने के आसान चरण:</p>
              <p>
                1. अपनी स्मार्टवॉच (Noise, boAt, Fire-Boltt, Amazfit, Wear OS, Galaxy Watch,
                Polar/Garmin) चालू रखें और यदि घड़ी में &ldquo;Heart Rate Broadcast / HR Push&rdquo;
                विकल्प हो तो उसे ऑन करें।
              </p>
              <p>
                2. ऊपर दिए <strong>&ldquo;ब्लूटूथ से स्मार्टवॉच कनेक्ट करें&rdquo;</strong> बटन पर
                टैप करें और सूची से अपनी घड़ी चुनें। यदि घड़ी पहले से किसी अन्य ऐप से जुड़ी है तो
                पहले उसे अस्थायी रूप से डिस्कनेक्ट करें।
              </p>
            </div>
          </div>

          {/* Smartwatch Brand & Sync Preference Form */}
          <form onSubmit={handleSaveWatch} className="space-y-4 border-t border-[#E8E3DC] pt-5">
            <div className="space-y-2">
              <label htmlFor="watch-brand" className="block text-sm font-semibold text-[#1C1917]">
                आपकी स्मार्टवॉच चुनें (प्राथमिकता सहेजें)
              </label>
              <select
                id="watch-brand"
                value={selectedBrand}
                onChange={(e) => setSelectedBrand(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF9F7] border border-[#E8E3DC] text-sm text-[#1C1917] focus:outline-none focus:border-[#1C1917]"
              >
                {SMARTWATCH_BRANDS.map((brand) => (
                  <option key={brand} value={brand}>
                    {brand}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <span className="block text-sm font-semibold text-[#1C1917]">
                जुड़ाव का पसंदीदा तरीका
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(Object.keys(SYNC_MODE_LABELS) as SyncPreference[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setSelectedSync(mode)}
                    className={`min-h-[44px] px-3 py-2.5 rounded-xl text-left border transition-colors ${
                      selectedSync === mode
                        ? 'bg-[#1C1917] text-white border-[#1C1917]'
                        : 'bg-[#FAF9F7] text-[#1C1917] border-[#E8E3DC] hover:bg-[#F3EFEA]'
                    }`}
                  >
                    <span className="block text-xs font-semibold">{SYNC_MODE_LABELS[mode].hi}</span>
                  </button>
                ))}
              </div>
              <p className="text-xs text-[#78716C]">{SYNC_MODE_LABELS[selectedSync].desc}</p>
            </div>

            {watchErrorMsg && <p className="text-xs text-[#B91C1C] font-medium">{watchErrorMsg}</p>}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="submit"
                disabled={savingWatch}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#B91C1C] text-white text-sm font-semibold hover:bg-[#991B1B] transition-colors disabled:opacity-60"
              >
                {savingWatch ? 'सहेजा जा रहा है...' : 'स्मार्टवॉच प्राथमिकता सहेजें'}
              </button>

              {watchSavedMsg && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E]">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>आपकी प्राथमिकता सहेज ली गई है</span>
                </span>
              )}
            </div>
          </form>
        </div>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E8E3DC] rounded-3xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Languages className="w-5 h-5 text-[#B91C1C]" />
            <h2 className="text-base font-bold text-[#1C1917]">भाषा सेटिंग (Language)</h2>
          </div>
          <p className="text-sm text-[#57534E]">
            ऐप की भाषा शैली चुनें। डिफ़ॉल्ट रूप से सरल हिन्दी सक्रिय है।
          </p>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => handleLanguageSwitch('hi')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-semibold border transition-colors ${
                languageMode === 'hi'
                  ? 'bg-[#1C1917] text-white border-[#1C1917]'
                  : 'bg-[#FAF9F7] text-[#1C1917] border-[#E8E3DC] hover:bg-[#F3EFEA]'
              }`}
            >
              सरल हिन्दी (मुख्य)
            </button>
            <button
              type="button"
              onClick={() => handleLanguageSwitch('hi_en')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-semibold border transition-colors ${
                languageMode === 'hi_en'
                  ? 'bg-[#1C1917] text-white border-[#1C1917]'
                  : 'bg-[#FAF9F7] text-[#1C1917] border-[#E8E3DC] hover:bg-[#F3EFEA]'
              }`}
            >
              हिन्दी + English शब्द
            </button>
          </div>
          {langErrorMsg && <p className="text-xs text-[#B91C1C] font-medium">{langErrorMsg}</p>}
        </div>

        <div className="bg-white border border-[#E8E3DC] rounded-3xl p-6 space-y-4 flex flex-col justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-[#0F766E]" />
              <h2 className="text-base font-bold text-[#1C1917]">क्लाउड बैकअप और खाता</h2>
            </div>

            {user ? (
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#1C1917]">
                  {user.displayName || 'उपयोगकर्ता'}
                </p>
                <p className="text-xs text-[#57534E]">{user.email}</p>
                <p className="text-xs text-[#0F766E] font-medium pt-1">
                  आपका डेटा सुरक्षित रूप से Firebase से जुड़ा है।
                </p>
              </div>
            ) : (
              <p className="text-sm text-[#57534E]">
                अपने स्वास्थ्य रिकॉर्ड और परिवार के नंबर सुरक्षित क्लाउड में सहेजने के लिए Google से
                साइन इन करें।
              </p>
            )}

            {authError && <p className="text-xs text-[#B91C1C] font-medium">{authError}</p>}
          </div>

          <div>
            {user ? (
              <button
                type="button"
                disabled={authLoading}
                onClick={onSignOut}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#F3EFEA] text-[#1C1917] text-sm font-semibold hover:bg-[#E8E3DC] transition-colors inline-flex items-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                <span>साइन आउट करें</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={authLoading}
                onClick={onSignIn}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1C1917] text-white text-sm font-semibold hover:bg-[#292524] transition-colors inline-flex items-center gap-2"
              >
                <LogIn className="w-4 h-4" />
                <span>{authLoading ? 'प्रतीक्षा करें...' : 'Google से साइन इन करें'}</span>
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
