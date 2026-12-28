import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  GOOGLE_OAUTH_CLIENT_ID,
  googleProvider,
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { resolveApiUrl } from '../lib/apiUrl';
import { ensureMeasuredAtIso, safeTimestamp } from '../lib/healthUtils';
import {
  ActivityState,
  BloodPressureLog,
  BpArm,
  BpPosture,
  EmergencyContact,
  FIELD_LIMITS,
  HeartRateLog,
  LanguageMode,
  MedicationMealTiming,
  MedicationReminder,
  ReportAnalysis,
  SmartwatchPreference,
  SyncPreference,
} from '../types/health';

interface GoogleTokenClientResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleGsiWindow extends Window {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (config: {
          client_id: string;
          scope: string;
          prompt?: string;
          callback: (response: GoogleTokenClientResponse) => void;
          error_callback?: (error: { type?: string; message?: string }) => void;
        }) => {
          requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
        };
      };
    };
  };
}

const LOCAL_KEYS = {
  HEART_RATES: 'hr_rakshak_heart_rates_v1',
  BLOOD_PRESSURES: 'hr_rakshak_blood_pressures_v1',
  CONTACTS: 'hr_rakshak_contacts_v1',
  SMARTWATCH: 'hr_rakshak_smartwatch_v1',
  REPORTS: 'hr_rakshak_reports_v1',
  MEDICATION_REMINDERS: 'hr_rakshak_med_reminders_v1',
  LANGUAGE: 'hr_rakshak_language_v1',
};

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function readLocalArray<T>(key: string): T[] {
  const value = readLocal<unknown>(key, []);
  return Array.isArray(value) ? (value as T[]) : [];
}

function writeLocal<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota issues in restricted environments
  }
}

function removeLocal(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage issues
  }
}

export function useHealthData() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const oauthClientIdRef = useRef<string>(GOOGLE_OAUTH_CLIENT_ID);

  useEffect(() => {
    let cancelled = false;
    fetch(resolveApiUrl('/api/auth/oauth-config'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { clientId?: string } | null) => {
        if (!cancelled && data?.clientId) {
          oauthClientIdRef.current = data.clientId;
        }
      })
      .catch(() => {
        // Fallback to config file client ID if backend lookup is unavailable
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const [languageMode, setLanguageModeState] = useState<LanguageMode>(() =>
    readLocal<LanguageMode>(LOCAL_KEYS.LANGUAGE, 'hi')
  );
  const [heartRates, setHeartRates] = useState<HeartRateLog[]>(() =>
    readLocalArray<HeartRateLog>(LOCAL_KEYS.HEART_RATES).sort(
      (a, b) => safeTimestamp(b.measuredAt) - safeTimestamp(a.measuredAt)
    )
  );
  const [bloodPressures, setBloodPressures] = useState<BloodPressureLog[]>(() =>
    readLocalArray<BloodPressureLog>(LOCAL_KEYS.BLOOD_PRESSURES).sort(
      (a, b) => safeTimestamp(b.measuredAt) - safeTimestamp(a.measuredAt)
    )
  );
  const [contacts, setContacts] = useState<EmergencyContact[]>(() =>
    readLocalArray<EmergencyContact>(LOCAL_KEYS.CONTACTS)
  );
  const [smartwatchPref, setSmartwatchPref] = useState<SmartwatchPreference | null>(() =>
    readLocal<SmartwatchPreference | null>(LOCAL_KEYS.SMARTWATCH, null)
  );
  const [reportAnalyses, setReportAnalyses] = useState<ReportAnalysis[]>(() =>
    readLocalArray<ReportAnalysis>(LOCAL_KEYS.REPORTS).sort(
      (a, b) => safeTimestamp(b.analyzedAt) - safeTimestamp(a.analyzedAt)
    )
  );
  const [medicationReminders, setMedicationReminders] = useState<MedicationReminder[]>(() =>
    readLocalArray<MedicationReminder>(LOCAL_KEYS.MEDICATION_REMINDERS).sort((a, b) =>
      (a.reminderTime || '').localeCompare(b.reminderTime || '')
    )
  );
  const [syncReady, setSyncReady] = useState(true);
  const profileEnsureInFlightRef = useRef<Map<string, Promise<void>>>(new Map());

  const ensureUserProfile = useCallback(async (currentUser: User, lang: LanguageMode) => {
    const existingPromise = profileEnsureInFlightRef.current.get(currentUser.uid);
    if (existingPromise) {
      return existingPromise;
    }

    const promise = (async () => {
      const userPath = `users/${currentUser.uid}`;
      const userRef = doc(db, 'users', currentUser.uid);
      try {
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          const displayName =
            (currentUser.displayName || 'Heart Rakshak उपयोगकर्ता')
              .trim()
              .slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX) || 'Heart Rakshak उपयोगकर्ता';
          const payload: Record<string, unknown> = {
            uid: currentUser.uid,
            displayName,
            languageMode: lang,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (currentUser.email && currentUser.email.length >= 3) {
            payload.email = currentUser.email.slice(0, 160);
          }
          await setDoc(userRef, payload);
        } else {
          const data = snap.data();
          if (data?.languageMode === 'hi' || data?.languageMode === 'hi_en') {
            setLanguageModeState(data.languageMode);
            writeLocal(LOCAL_KEYS.LANGUAGE, data.languageMode);
          }
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, userPath);
      } finally {
        profileEnsureInFlightRef.current.delete(currentUser.uid);
      }
    })();

    profileEnsureInFlightRef.current.set(currentUser.uid, promise);
    return promise;
  }, []);

  const migrateLocalDataToFirestore = useCallback(async (currentUser: User) => {
    const uid = currentUser.uid;
    const localHr = readLocalArray<HeartRateLog>(LOCAL_KEYS.HEART_RATES);
    const localBp = readLocalArray<BloodPressureLog>(LOCAL_KEYS.BLOOD_PRESSURES);
    const localContacts = readLocalArray<EmergencyContact>(LOCAL_KEYS.CONTACTS);
    const localWatch = readLocal<SmartwatchPreference | null>(LOCAL_KEYS.SMARTWATCH, null);
    const localReports = readLocalArray<ReportAnalysis>(LOCAL_KEYS.REPORTS);
    const localReminders = readLocalArray<MedicationReminder>(LOCAL_KEYS.MEDICATION_REMINDERS);

    if (
      localHr.length === 0 &&
      localBp.length === 0 &&
      localContacts.length === 0 &&
      localReports.length === 0 &&
      localReminders.length === 0 &&
      !localWatch
    ) {
      return;
    }

    try {
      for (const hr of localHr) {
        const payload: Record<string, unknown> = {
          uid,
          bpm: Math.min(FIELD_LIMITS.BPM_MAX, Math.max(FIELD_LIMITS.BPM_MIN, Math.round(hr.bpm))),
          activityState: hr.activityState,
          measuredAt: ensureMeasuredAtIso(hr.measuredAt),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (hr.note && hr.note.trim()) {
          payload.note = hr.note.trim().slice(0, FIELD_LIMITS.NOTE_MAX);
        }
        await addDoc(collection(db, `users/${uid}/heartRateLogs`), payload);
      }
      if (localHr.length > 0) removeLocal(LOCAL_KEYS.HEART_RATES);

      for (const bp of localBp) {
        const sys = Math.min(
          FIELD_LIMITS.SYSTOLIC_MAX,
          Math.max(FIELD_LIMITS.SYSTOLIC_MIN, Math.round(bp.systolic))
        );
        const dia = Math.min(
          FIELD_LIMITS.DIASTOLIC_MAX,
          Math.max(FIELD_LIMITS.DIASTOLIC_MIN, Math.round(bp.diastolic))
        );
        if (sys <= dia) continue;
        const payload: Record<string, unknown> = {
          uid,
          systolic: sys,
          diastolic: dia,
          arm: bp.arm,
          posture: bp.posture,
          measuredAt: ensureMeasuredAtIso(bp.measuredAt),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (typeof bp.pulse === 'number' && !Number.isNaN(bp.pulse)) {
          payload.pulse = Math.min(
            FIELD_LIMITS.BPM_MAX,
            Math.max(FIELD_LIMITS.BPM_MIN, Math.round(bp.pulse))
          );
        }
        if (bp.note && bp.note.trim()) {
          payload.note = bp.note.trim().slice(0, FIELD_LIMITS.NOTE_MAX);
        }
        await addDoc(collection(db, `users/${uid}/bloodPressureLogs`), payload);
      }
      if (localBp.length > 0) removeLocal(LOCAL_KEYS.BLOOD_PRESSURES);

      for (const c of localContacts) {
        const cleanName = (c.name || '').trim().slice(0, FIELD_LIMITS.CONTACT_NAME_MAX);
        const cleanRelation = (c.relation || '').trim().slice(0, FIELD_LIMITS.CONTACT_RELATION_MAX);
        const cleanPhone = (c.phone || '').trim().slice(0, FIELD_LIMITS.CONTACT_PHONE_MAX);
        if (!cleanName || !cleanRelation || !FIELD_LIMITS.PHONE_REGEX.test(cleanPhone)) continue;
        const payload: Record<string, unknown> = {
          uid,
          name: cleanName,
          relation: cleanRelation,
          phone: cleanPhone,
          isPrimary: Boolean(c.isPrimary),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (c.notes && c.notes.trim()) {
          payload.notes = c.notes.trim().slice(0, FIELD_LIMITS.CONTACT_NOTES_MAX);
        }
        await addDoc(collection(db, `users/${uid}/emergencyContacts`), payload);
      }
      if (localContacts.length > 0) removeLocal(LOCAL_KEYS.CONTACTS);

      if (localWatch) {
        const ref = doc(db, 'users', uid, 'smartwatchPreferences', 'default');
        const existing = await getDoc(ref);
        if (!existing.exists()) {
          const allowedSync = new Set<SyncPreference>([
            'bluetooth_ble',
            'notify_me',
            'health_connect',
            'manual_import',
          ]);
          await setDoc(ref, {
            uid,
            deviceBrand:
              (localWatch.deviceBrand || '').trim().slice(0, FIELD_LIMITS.DEVICE_BRAND_MAX) ||
              'स्मार्टवॉच',
            syncPreference: allowedSync.has(localWatch.syncPreference)
              ? localWatch.syncPreference
              : 'bluetooth_ble',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        removeLocal(LOCAL_KEYS.SMARTWATCH);
      }

      const allowedReportConds = new Set(['good', 'attention', 'urgent_review', 'unreadable']);
      for (const r of localReports) {
        const headline =
          (r.conditionHeadline || '').trim().slice(0, 300) ||
          'रिपोर्ट का प्रारंभिक विश्लेषण तैयार है।';
        const sanitizeStrings = (arr: unknown, max: number, maxLen: number) =>
          Array.isArray(arr)
            ? arr
                .map((s) => String(s ?? '').trim().slice(0, maxLen))
                .filter((s) => s.length > 0)
                .slice(0, max)
            : [];
        await addDoc(collection(db, `users/${uid}/reportAnalyses`), {
          uid,
          fileName: (r.fileName || '').trim().slice(0, 160) || 'health-report.pdf',
          fileSizeKb: Math.max(1, Math.min(15000, Math.round(r.fileSizeKb || 1))),
          isHeartOrHealthReport: Boolean(r.isHeartOrHealthReport),
          reportTitle: (r.reportTitle || '').trim().slice(0, 160) || 'स्वास्थ्य रिपोर्ट विश्लेषण',
          overallCondition: allowedReportConds.has(r.overallCondition)
            ? r.overallCondition
            : 'attention',
          conditionHeadline: headline,
          summaryHindi: (r.summaryHindi || '').trim().slice(0, 2000) || headline,
          findings: Array.isArray(r.findings)
            ? r.findings.slice(0, 20).map((f) => ({
                parameterName: String(f?.parameterName || 'जांच मान').slice(0, 120),
                observedValue: String(f?.observedValue || '—').slice(0, 80),
                normalRange: String(f?.normalRange || '—').slice(0, 80),
                status:
                  f?.status === 'good' || f?.status === 'bad' || f?.status === 'borderline'
                    ? f.status
                    : 'borderline',
                explanation: String(f?.explanation || '').slice(0, 240),
              }))
            : [],
          goodPoints: sanitizeStrings(r.goodPoints, 10, 240),
          concernPoints: sanitizeStrings(r.concernPoints, 10, 240),
          healthyGuidance: sanitizeStrings(r.healthyGuidance, 10, 260),
          doctorQuestions: sanitizeStrings(r.doctorQuestions, 10, 240),
          analyzedAt: ensureMeasuredAtIso(r.analyzedAt),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      if (localReports.length > 0) removeLocal(LOCAL_KEYS.REPORTS);

      for (const rem of localReminders) {
        const cleanName = (rem.medicineName || '').trim().slice(0, FIELD_LIMITS.MEDICINE_NAME_MAX);
        if (!cleanName || !FIELD_LIMITS.TIME_REGEX.test(rem.reminderTime)) continue;
        const payload: Record<string, unknown> = {
          uid,
          medicineName: cleanName,
          reminderTime: rem.reminderTime,
          mealTiming:
            rem.mealTiming === 'before_meal' || rem.mealTiming === 'after_meal'
              ? rem.mealTiming
              : 'anytime',
          isEnabled: Boolean(rem.isEnabled),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (rem.dosage && rem.dosage.trim()) {
          payload.dosage = rem.dosage.trim().slice(0, FIELD_LIMITS.DOSAGE_MAX);
        }
        if (rem.lastTakenDate && FIELD_LIMITS.DATE_REGEX.test(rem.lastTakenDate)) {
          payload.lastTakenDate = rem.lastTakenDate;
        }
        await addDoc(collection(db, `users/${uid}/medicationReminders`), payload);
      }
      if (localReminders.length > 0) removeLocal(LOCAL_KEYS.MEDICATION_REMINDERS);
    } catch (error) {
      console.error('Local data migration error:', error);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);

      if (firebaseUser) {
        setAuthReady(false);
        setSyncReady(false);
        try {
          await ensureUserProfile(firebaseUser, readLocal<LanguageMode>(LOCAL_KEYS.LANGUAGE, 'hi'));
          await migrateLocalDataToFirestore(firebaseUser);
        } catch (err) {
          console.error('Profile setup / sync error:', err);
        } finally {
          if (active) {
            setAuthReady(true);
            setSyncReady(true);
          }
        }
      } else {
        setHeartRates(
          readLocalArray<HeartRateLog>(LOCAL_KEYS.HEART_RATES).sort(
            (a, b) => safeTimestamp(b.measuredAt) - safeTimestamp(a.measuredAt)
          )
        );
        setBloodPressures(
          readLocalArray<BloodPressureLog>(LOCAL_KEYS.BLOOD_PRESSURES).sort(
            (a, b) => safeTimestamp(b.measuredAt) - safeTimestamp(a.measuredAt)
          )
        );
        setContacts(readLocalArray<EmergencyContact>(LOCAL_KEYS.CONTACTS));
        setSmartwatchPref(readLocal<SmartwatchPreference | null>(LOCAL_KEYS.SMARTWATCH, null));
        setReportAnalyses(
          readLocalArray<ReportAnalysis>(LOCAL_KEYS.REPORTS).sort(
            (a, b) => safeTimestamp(b.analyzedAt) - safeTimestamp(a.analyzedAt)
          )
        );
        setMedicationReminders(
          readLocalArray<MedicationReminder>(LOCAL_KEYS.MEDICATION_REMINDERS).sort((a, b) =>
            (a.reminderTime || '').localeCompare(b.reminderTime || '')
          )
        );
        setAuthReady(true);
        setSyncReady(true);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [ensureUserProfile, migrateLocalDataToFirestore]);

  useEffect(() => {
    if (!authReady || !user) return;

    const uid = user.uid;

    const logListenerError = (error: unknown, path: string) => {
      console.error(
        'Firestore listener error:',
        JSON.stringify({
          error: error instanceof Error ? error.message : String(error),
          operationType: OperationType.LIST,
          path,
          userId: uid,
        })
      );
    };

    const hrPath = `users/${uid}/heartRateLogs`;
    const hrQuery = query(collection(db, hrPath), where('uid', '==', uid), limit(200));
    const unsubHr = onSnapshot(
      hrQuery,
      (snapshot) => {
        const list: HeartRateLog[] = snapshot.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<HeartRateLog, 'id'>),
          }))
          .sort((a, b) => safeTimestamp(b.measuredAt) - safeTimestamp(a.measuredAt));
        setHeartRates(list);
      },
      (error) => logListenerError(error, hrPath)
    );

    const bpPath = `users/${uid}/bloodPressureLogs`;
    const bpQuery = query(collection(db, bpPath), where('uid', '==', uid), limit(200));
    const unsubBp = onSnapshot(
      bpQuery,
      (snapshot) => {
        const list: BloodPressureLog[] = snapshot.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<BloodPressureLog, 'id'>),
          }))
          .sort((a, b) => safeTimestamp(b.measuredAt) - safeTimestamp(a.measuredAt));
        setBloodPressures(list);
      },
      (error) => logListenerError(error, bpPath)
    );

    const contactsPath = `users/${uid}/emergencyContacts`;
    const contactsQuery = query(collection(db, contactsPath), where('uid', '==', uid), limit(50));
    const unsubContacts = onSnapshot(
      contactsQuery,
      (snapshot) => {
        const list: EmergencyContact[] = snapshot.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<EmergencyContact, 'id'>),
          }))
          .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
        setContacts(list);
      },
      (error) => logListenerError(error, contactsPath)
    );

    const watchPath = `users/${uid}/smartwatchPreferences`;
    const watchQuery = query(collection(db, watchPath), where('uid', '==', uid), limit(5));
    const unsubWatch = onSnapshot(
      watchQuery,
      (snapshot) => {
        const first = snapshot.docs[0];
        if (first) {
          setSmartwatchPref({
            id: first.id,
            ...(first.data() as Omit<SmartwatchPreference, 'id'>),
          });
        } else {
          setSmartwatchPref(null);
        }
      },
      (error) => logListenerError(error, watchPath)
    );

    const reportsPath = `users/${uid}/reportAnalyses`;
    const reportsQuery = query(collection(db, reportsPath), where('uid', '==', uid), limit(50));
    const unsubReports = onSnapshot(
      reportsQuery,
      (snapshot) => {
        const list: ReportAnalysis[] = snapshot.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ReportAnalysis, 'id'>),
          }))
          .sort((a, b) => safeTimestamp(b.analyzedAt) - safeTimestamp(a.analyzedAt));
        setReportAnalyses(list);
      },
      (error) => logListenerError(error, reportsPath)
    );

    const remindersPath = `users/${uid}/medicationReminders`;
    const remindersQuery = query(collection(db, remindersPath), where('uid', '==', uid), limit(50));
    const unsubReminders = onSnapshot(
      remindersQuery,
      (snapshot) => {
        const list: MedicationReminder[] = snapshot.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<MedicationReminder, 'id'>),
          }))
          .sort((a, b) => (a.reminderTime || '').localeCompare(b.reminderTime || ''));
        setMedicationReminders(list);
      },
      (error) => logListenerError(error, remindersPath)
    );

    return () => {
      unsubHr();
      unsubBp();
      unsubContacts();
      unsubWatch();
      unsubReports();
      unsubReminders();
    };
  }, [authReady, user]);

  const signInWithGoogle = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);

    const activeClientId = oauthClientIdRef.current || GOOGLE_OAUTH_CLIENT_ID;
    const gsiOauth2 = (window as GoogleGsiWindow).google?.accounts?.oauth2;

    // Prefer Google Identity Services token client when an alternate project OAuth Client ID is active
    if (activeClientId && activeClientId !== GOOGLE_OAUTH_CLIENT_ID && gsiOauth2) {
      try {
        await new Promise<void>((resolve, reject) => {
          const tokenClient = gsiOauth2.initTokenClient({
            client_id: activeClientId,
            scope: 'openid email profile',
            prompt: 'select_account',
            callback: async (resp) => {
              if (resp.error || !resp.access_token) {
                reject(new Error(resp.error_description || resp.error || 'OAuth token not returned'));
                return;
              }
              try {
                const credential = GoogleAuthProvider.credential(null, resp.access_token);
                await signInWithCredential(auth, credential);
                resolve();
              } catch (credErr) {
                reject(credErr);
              }
            },
            error_callback: (err) => {
              reject(new Error(err.message || err.type || 'popup_closed'));
            },
          });
          tokenClient.requestAccessToken({ prompt: 'select_account' });
        });
        setAuthLoading(false);
        return;
      } catch (gsiErr) {
        const gsiMsg = gsiErr instanceof Error ? gsiErr.message : String(gsiErr);
        if (gsiMsg.includes('popup_closed') || gsiMsg.includes('access_denied')) {
          setAuthError('लॉगिन विंडो बंद कर दी गई थी। कृपया पुनः प्रयास करें।');
          setAuthLoading(false);
          return;
        }
        console.warn('GSI token client fallback to Firebase popup:', gsiMsg);
      }
    }

    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Google साइन-इन विफल रहा।';
      if (message.includes('popup-closed-by-user') || message.includes('cancelled-popup-request')) {
        setAuthError('लॉगिन विंडो बंद कर दी गई थी। कृपया पुनः प्रयास करें।');
      } else if (message.includes('popup-blocked')) {
        setAuthError('ब्राउज़र ने लॉगिन पॉप-अप रोक दिया है। कृपया पॉप-अप की अनुमति दें और पुनः प्रयास करें।');
      } else if (message.includes('unauthorized-domain')) {
        setAuthError('यह डोमेन लॉगिन के लिए अधिकृत नहीं है। कृपया Firebase Authentication > Authorized domains में डोमेन जोड़ें।');
      } else {
        setAuthError('Google साइन-इन पूरा नहीं हो सका। आप बिना लॉगिन के भी ऑफ़लाइन डेटा सहेज सकते हैं।');
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signOut(auth);
    } catch {
      setAuthError('साइन आउट करने में समस्या आई। कृपया पुनः प्रयास करें।');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const setLanguageMode = useCallback(
    async (mode: LanguageMode) => {
      setLanguageModeState(mode);
      writeLocal(LOCAL_KEYS.LANGUAGE, mode);
      if (user) {
        await ensureUserProfile(user, mode);
        const userPath = `users/${user.uid}`;
        try {
          await updateDoc(doc(db, 'users', user.uid), {
            languageMode: mode,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, userPath);
        }
      }
    },
    [ensureUserProfile, user]
  );

  const addHeartRate = useCallback(
    async (input: {
      bpm: number;
      activityState: ActivityState;
      measuredAt: string;
      note?: string;
    }) => {
      const cleanBpm = Math.min(FIELD_LIMITS.BPM_MAX, Math.max(FIELD_LIMITS.BPM_MIN, Math.round(input.bpm)));
      const cleanNote = input.note?.trim().slice(0, FIELD_LIMITS.NOTE_MAX);
      const cleanMeasuredAt = ensureMeasuredAtIso(input.measuredAt);

      if (user) {
        await ensureUserProfile(user, languageMode);
        const path = `users/${user.uid}/heartRateLogs`;
        const payload: Record<string, unknown> = {
          uid: user.uid,
          bpm: cleanBpm,
          activityState: input.activityState,
          measuredAt: cleanMeasuredAt,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (cleanNote) payload.note = cleanNote;
        try {
          await addDoc(collection(db, path), payload);
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, path);
        }
      } else {
        const newLog: HeartRateLog = {
          id: `local_hr_${Date.now()}`,
          uid: 'local',
          bpm: cleanBpm,
          activityState: input.activityState,
          measuredAt: cleanMeasuredAt,
          ...(cleanNote ? { note: cleanNote } : {}),
        };
        setHeartRates((prev) => {
          const next = [newLog, ...prev].sort(
            (a, b) => safeTimestamp(b.measuredAt) - safeTimestamp(a.measuredAt)
          );
          writeLocal(LOCAL_KEYS.HEART_RATES, next);
          return next;
        });
      }
    },
    [ensureUserProfile, languageMode, user]
  );

  const deleteHeartRate = useCallback(
    async (logId: string) => {
      if (user) {
        const path = `users/${user.uid}/heartRateLogs/${logId}`;
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'heartRateLogs', logId));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, path);
        }
      } else {
        setHeartRates((prev) => {
          const next = prev.filter((item) => item.id !== logId);
          writeLocal(LOCAL_KEYS.HEART_RATES, next);
          return next;
        });
      }
    },
    [user]
  );

  const addBloodPressure = useCallback(
    async (input: {
      systolic: number;
      diastolic: number;
      pulse?: number;
      arm: BpArm;
      posture: BpPosture;
      measuredAt: string;
      note?: string;
    }) => {
      const cleanSys = Math.min(
        FIELD_LIMITS.SYSTOLIC_MAX,
        Math.max(FIELD_LIMITS.SYSTOLIC_MIN, Math.round(input.systolic))
      );
      const cleanDia = Math.min(
        FIELD_LIMITS.DIASTOLIC_MAX,
        Math.max(FIELD_LIMITS.DIASTOLIC_MIN, Math.round(input.diastolic))
      );
      if (cleanSys <= cleanDia) {
        throw new Error('ऊपरी रक्तचाप (सिस्टोलिक) हमेशा निचले रक्तचाप (डायस्टोलिक) से अधिक होना चाहिए।');
      }
      const cleanPulse =
        typeof input.pulse === 'number' && !Number.isNaN(input.pulse)
          ? Math.min(FIELD_LIMITS.BPM_MAX, Math.max(FIELD_LIMITS.BPM_MIN, Math.round(input.pulse)))
          : undefined;
      const cleanNote = input.note?.trim().slice(0, FIELD_LIMITS.NOTE_MAX);
      const cleanMeasuredAt = ensureMeasuredAtIso(input.measuredAt);

      if (user) {
        await ensureUserProfile(user, languageMode);
        const path = `users/${user.uid}/bloodPressureLogs`;
        const payload: Record<string, unknown> = {
          uid: user.uid,
          systolic: cleanSys,
          diastolic: cleanDia,
          arm: input.arm,
          posture: input.posture,
          measuredAt: cleanMeasuredAt,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (cleanPulse !== undefined) payload.pulse = cleanPulse;
        if (cleanNote) payload.note = cleanNote;
        try {
          await addDoc(collection(db, path), payload);
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, path);
        }
      } else {
        const newLog: BloodPressureLog = {
          id: `local_bp_${Date.now()}`,
          uid: 'local',
          systolic: cleanSys,
          diastolic: cleanDia,
          ...(cleanPulse !== undefined ? { pulse: cleanPulse } : {}),
          arm: input.arm,
          posture: input.posture,
          measuredAt: cleanMeasuredAt,
          ...(cleanNote ? { note: cleanNote } : {}),
        };
        setBloodPressures((prev) => {
          const next = [newLog, ...prev].sort(
            (a, b) => safeTimestamp(b.measuredAt) - safeTimestamp(a.measuredAt)
          );
          writeLocal(LOCAL_KEYS.BLOOD_PRESSURES, next);
          return next;
        });
      }
    },
    [ensureUserProfile, languageMode, user]
  );

  const deleteBloodPressure = useCallback(
    async (logId: string) => {
      if (user) {
        const path = `users/${user.uid}/bloodPressureLogs/${logId}`;
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'bloodPressureLogs', logId));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, path);
        }
      } else {
        setBloodPressures((prev) => {
          const next = prev.filter((item) => item.id !== logId);
          writeLocal(LOCAL_KEYS.BLOOD_PRESSURES, next);
          return next;
        });
      }
    },
    [user]
  );

  const saveEmergencyContact = useCallback(
    async (
      input: {
        name: string;
        relation: string;
        phone: string;
        isPrimary: boolean;
        notes?: string;
      },
      existingId?: string
    ) => {
      const cleanName = input.name.trim().slice(0, FIELD_LIMITS.CONTACT_NAME_MAX);
      const cleanRelation = input.relation.trim().slice(0, FIELD_LIMITS.CONTACT_RELATION_MAX);
      const cleanPhone = input.phone.trim().slice(0, FIELD_LIMITS.CONTACT_PHONE_MAX);
      const cleanNotes = input.notes?.trim().slice(0, FIELD_LIMITS.CONTACT_NOTES_MAX);

      if (!cleanName || !cleanRelation) {
        throw new Error('कृपया नाम और संबंध दोनों भरें।');
      }
      if (!FIELD_LIMITS.PHONE_REGEX.test(cleanPhone)) {
        throw new Error('कृपया मान्य मोबाइल नंबर दर्ज करें।');
      }

      if (user) {
        await ensureUserProfile(user, languageMode);
        const colPath = `users/${user.uid}/emergencyContacts`;

        if (input.isPrimary) {
          const existingPrimary = contacts.filter((c) => c.isPrimary && c.id !== existingId);
          for (const prevPrimary of existingPrimary) {
            try {
              await updateDoc(doc(db, colPath, prevPrimary.id), {
                isPrimary: false,
                updatedAt: serverTimestamp(),
              });
            } catch (error) {
              handleFirestoreError(error, OperationType.UPDATE, `${colPath}/${prevPrimary.id}`);
            }
          }
        }

        if (existingId) {
          const docPath = `${colPath}/${existingId}`;
          const payload: Record<string, unknown> = {
            name: cleanName,
            relation: cleanRelation,
            phone: cleanPhone,
            isPrimary: input.isPrimary,
            notes: cleanNotes ? cleanNotes : deleteField(),
            updatedAt: serverTimestamp(),
          };
          try {
            await updateDoc(doc(db, colPath, existingId), payload);
          } catch (error) {
            handleFirestoreError(error, OperationType.UPDATE, docPath);
          }
        } else {
          const payload: Record<string, unknown> = {
            uid: user.uid,
            name: cleanName,
            relation: cleanRelation,
            phone: cleanPhone,
            isPrimary: input.isPrimary,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (cleanNotes) payload.notes = cleanNotes;
          try {
            await addDoc(collection(db, colPath), payload);
          } catch (error) {
            handleFirestoreError(error, OperationType.CREATE, colPath);
          }
        }
      } else {
        setContacts((prev) => {
          let updated = prev.map((c) => (input.isPrimary ? { ...c, isPrimary: false } : c));
          if (existingId) {
            updated = updated.map((c) =>
              c.id === existingId
                ? {
                    ...c,
                    name: cleanName,
                    relation: cleanRelation,
                    phone: cleanPhone,
                    isPrimary: input.isPrimary,
                    ...(cleanNotes ? { notes: cleanNotes } : { notes: undefined }),
                  }
                : c
            );
          } else {
            const newContact: EmergencyContact = {
              id: `local_contact_${Date.now()}`,
              uid: 'local',
              name: cleanName,
              relation: cleanRelation,
              phone: cleanPhone,
              isPrimary: input.isPrimary,
              ...(cleanNotes ? { notes: cleanNotes } : {}),
            };
            updated = [newContact, ...updated];
          }
          updated.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
          writeLocal(LOCAL_KEYS.CONTACTS, updated);
          return updated;
        });
      }
    },
    [contacts, ensureUserProfile, languageMode, user]
  );

  const deleteEmergencyContact = useCallback(
    async (contactId: string) => {
      if (user) {
        const path = `users/${user.uid}/emergencyContacts/${contactId}`;
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'emergencyContacts', contactId));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, path);
        }
      } else {
        setContacts((prev) => {
          const next = prev.filter((c) => c.id !== contactId);
          writeLocal(LOCAL_KEYS.CONTACTS, next);
          return next;
        });
      }
    },
    [user]
  );

  const saveSmartwatchPreference = useCallback(
    async (deviceBrand: string, syncPreference: SyncPreference) => {
      const cleanBrand =
        deviceBrand.trim().slice(0, FIELD_LIMITS.DEVICE_BRAND_MAX) || 'स्मार्टवॉच';
      if (user) {
        await ensureUserProfile(user, languageMode);
        const path = `users/${user.uid}/smartwatchPreferences/default`;
        const ref = doc(db, 'users', user.uid, 'smartwatchPreferences', 'default');
        try {
          const existing = await getDoc(ref);
          if (existing.exists()) {
            await updateDoc(ref, {
              deviceBrand: cleanBrand,
              syncPreference,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(ref, {
              uid: user.uid,
              deviceBrand: cleanBrand,
              syncPreference,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, path);
        }
      } else {
        const pref: SmartwatchPreference = {
          id: 'default',
          uid: 'local',
          deviceBrand: cleanBrand,
          syncPreference,
        };
        setSmartwatchPref(pref);
        writeLocal(LOCAL_KEYS.SMARTWATCH, pref);
      }
    },
    [ensureUserProfile, languageMode, user]
  );

  const addReportAnalysis = useCallback(
    async (
      input: Omit<ReportAnalysis, 'id' | 'uid' | 'createdAt' | 'updatedAt'>
    ): Promise<ReportAnalysis> => {
      const cleanTitle =
        (input.reportTitle || '').trim().slice(0, 160) || 'स्वास्थ्य रिपोर्ट विश्लेषण';
      const cleanHeadline =
        (input.conditionHeadline || '').trim().slice(0, 300) ||
        'रिपोर्ट का प्रारंभिक विश्लेषण तैयार है।';
      const cleanSummary = (input.summaryHindi || '').trim().slice(0, 2000) || cleanHeadline;
      const sanitizeList = (arr: unknown, max: number, maxLen: number): string[] =>
        Array.isArray(arr)
          ? arr
              .map((s) => String(s ?? '').trim().slice(0, maxLen))
              .filter((s) => s.length > 0)
              .slice(0, max)
          : [];

      const cleanPayload = {
        fileName: (input.fileName || '').trim().slice(0, 160) || 'health-report.pdf',
        fileSizeKb: Math.max(1, Math.min(15000, Math.round(input.fileSizeKb || 1))),
        isHeartOrHealthReport: Boolean(input.isHeartOrHealthReport),
        reportTitle: cleanTitle,
        overallCondition:
          input.overallCondition === 'good' ||
          input.overallCondition === 'attention' ||
          input.overallCondition === 'urgent_review' ||
          input.overallCondition === 'unreadable'
            ? input.overallCondition
            : ('attention' as const),
        conditionHeadline: cleanHeadline,
        summaryHindi: cleanSummary,
        findings: Array.isArray(input.findings)
          ? input.findings.slice(0, 20).map((f) => ({
              parameterName: String(f?.parameterName || 'जांच मान').slice(0, 120),
              observedValue: String(f?.observedValue || '—').slice(0, 80),
              normalRange: String(f?.normalRange || '—').slice(0, 80),
              status:
                f?.status === 'good' || f?.status === 'bad' || f?.status === 'borderline'
                  ? f.status
                  : ('borderline' as const),
              explanation: String(f?.explanation || '').slice(0, 240),
            }))
          : [],
        goodPoints: sanitizeList(input.goodPoints, 10, 240),
        concernPoints: sanitizeList(input.concernPoints, 10, 240),
        healthyGuidance: sanitizeList(input.healthyGuidance, 10, 260),
        doctorQuestions: sanitizeList(input.doctorQuestions, 10, 240),
        analyzedAt: ensureMeasuredAtIso(input.analyzedAt),
      };

      if (user) {
        await ensureUserProfile(user, languageMode);
        const path = `users/${user.uid}/reportAnalyses`;
        try {
          const docRef = await addDoc(collection(db, path), {
            uid: user.uid,
            ...cleanPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          return {
            id: docRef.id,
            uid: user.uid,
            ...cleanPayload,
          };
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, path);
        }
      } else {
        const newItem: ReportAnalysis = {
          id: `local_report_${Date.now()}`,
          uid: 'local',
          ...cleanPayload,
        };
        setReportAnalyses((prev) => {
          const next = [newItem, ...prev].sort(
            (a, b) => safeTimestamp(b.analyzedAt) - safeTimestamp(a.analyzedAt)
          );
          writeLocal(LOCAL_KEYS.REPORTS, next);
          return next;
        });
        return newItem;
      }
    },
    [ensureUserProfile, languageMode, user]
  );

  const deleteReportAnalysis = useCallback(
    async (analysisId: string) => {
      if (user) {
        const path = `users/${user.uid}/reportAnalyses/${analysisId}`;
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'reportAnalyses', analysisId));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, path);
        }
      } else {
        setReportAnalyses((prev) => {
          const next = prev.filter((r) => r.id !== analysisId);
          writeLocal(LOCAL_KEYS.REPORTS, next);
          return next;
        });
      }
    },
    [user]
  );

  const saveMedicationReminder = useCallback(
    async (
      input: {
        medicineName: string;
        dosage?: string;
        reminderTime: string;
        mealTiming: MedicationMealTiming;
        isEnabled: boolean;
      },
      existingId?: string
    ) => {
      const cleanName = input.medicineName.trim().slice(0, FIELD_LIMITS.MEDICINE_NAME_MAX);
      if (!cleanName) {
        throw new Error('कृपया दवा का नाम दर्ज करें।');
      }
      if (!FIELD_LIMITS.TIME_REGEX.test(input.reminderTime)) {
        throw new Error('कृपया मान्य अलर्ट समय (HH:MM) चुनें।');
      }
      const cleanDosage = input.dosage?.trim().slice(0, FIELD_LIMITS.DOSAGE_MAX);
      const cleanTime = input.reminderTime;

      if (user) {
        await ensureUserProfile(user, languageMode);
        const colPath = `users/${user.uid}/medicationReminders`;
        if (existingId) {
          const docPath = `${colPath}/${existingId}`;
          const payload: Record<string, unknown> = {
            medicineName: cleanName,
            reminderTime: cleanTime,
            mealTiming: input.mealTiming,
            isEnabled: Boolean(input.isEnabled),
            dosage: cleanDosage ? cleanDosage : deleteField(),
            updatedAt: serverTimestamp(),
          };
          try {
            await updateDoc(doc(db, colPath, existingId), payload);
          } catch (error) {
            handleFirestoreError(error, OperationType.UPDATE, docPath);
          }
        } else {
          const payload: Record<string, unknown> = {
            uid: user.uid,
            medicineName: cleanName,
            reminderTime: cleanTime,
            mealTiming: input.mealTiming,
            isEnabled: Boolean(input.isEnabled),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (cleanDosage) payload.dosage = cleanDosage;
          try {
            await addDoc(collection(db, colPath), payload);
          } catch (error) {
            handleFirestoreError(error, OperationType.CREATE, colPath);
          }
        }
      } else {
        setMedicationReminders((prev) => {
          let updated: MedicationReminder[];
          if (existingId) {
            updated = prev.map((item) =>
              item.id === existingId
                ? {
                    ...item,
                    medicineName: cleanName,
                    reminderTime: cleanTime,
                    mealTiming: input.mealTiming,
                    isEnabled: Boolean(input.isEnabled),
                    ...(cleanDosage ? { dosage: cleanDosage } : { dosage: undefined }),
                  }
                : item
            );
          } else {
            const newItem: MedicationReminder = {
              id: `local_med_${Date.now()}`,
              uid: 'local',
              medicineName: cleanName,
              reminderTime: cleanTime,
              mealTiming: input.mealTiming,
              isEnabled: Boolean(input.isEnabled),
              ...(cleanDosage ? { dosage: cleanDosage } : {}),
            };
            updated = [newItem, ...prev];
          }
          updated.sort((a, b) => a.reminderTime.localeCompare(b.reminderTime));
          writeLocal(LOCAL_KEYS.MEDICATION_REMINDERS, updated);
          return updated;
        });
      }
    },
    [ensureUserProfile, languageMode, user]
  );

  const toggleMedicationReminder = useCallback(
    async (reminderId: string, isEnabled: boolean) => {
      if (user) {
        const docPath = `users/${user.uid}/medicationReminders/${reminderId}`;
        try {
          await updateDoc(doc(db, 'users', user.uid, 'medicationReminders', reminderId), {
            isEnabled: Boolean(isEnabled),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, docPath);
        }
      } else {
        setMedicationReminders((prev) => {
          const next = prev.map((item) =>
            item.id === reminderId ? { ...item, isEnabled: Boolean(isEnabled) } : item
          );
          writeLocal(LOCAL_KEYS.MEDICATION_REMINDERS, next);
          return next;
        });
      }
    },
    [user]
  );

  const markMedicationTakenToday = useCallback(
    async (reminderId: string, takenDate: string | null) => {
      const cleanDate =
        takenDate && FIELD_LIMITS.DATE_REGEX.test(takenDate) ? takenDate : null;

      if (user) {
        const docPath = `users/${user.uid}/medicationReminders/${reminderId}`;
        try {
          await updateDoc(doc(db, 'users', user.uid, 'medicationReminders', reminderId), {
            lastTakenDate: cleanDate ? cleanDate : deleteField(),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, docPath);
        }
      } else {
        setMedicationReminders((prev) => {
          const next = prev.map((item) =>
            item.id === reminderId
              ? {
                  ...item,
                  ...(cleanDate ? { lastTakenDate: cleanDate } : { lastTakenDate: undefined }),
                }
              : item
          );
          writeLocal(LOCAL_KEYS.MEDICATION_REMINDERS, next);
          return next;
        });
      }
    },
    [user]
  );

  const deleteMedicationReminder = useCallback(
    async (reminderId: string) => {
      if (user) {
        const path = `users/${user.uid}/medicationReminders/${reminderId}`;
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'medicationReminders', reminderId));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, path);
        }
      } else {
        setMedicationReminders((prev) => {
          const next = prev.filter((item) => item.id !== reminderId);
          writeLocal(LOCAL_KEYS.MEDICATION_REMINDERS, next);
          return next;
        });
      }
    },
    [user]
  );

  return {
    user,
    authReady,
    authLoading,
    authError,
    syncReady,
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
  };
}
