import { useCallback, useEffect, useRef, useState } from 'react';
import {
  base64ToDataView,
  BLE_UUIDS,
  dataViewToText,
  formatWatchBluetoothError,
  normalizeBleUuid,
  OPTIONAL_WATCH_SERVICES,
  parseBloodPressureMeasurement,
  parseHeartRateMeasurement,
} from '../lib/smartwatchBluetooth';
import { ActivityState, BpArm, BpPosture } from '../types/health';

export interface BleDeviceInfo {
  deviceId: string;
  name?: string;
}

export interface ConnectedWatchInfo {
  deviceId: string;
  name: string;
  batteryLevel: number | null;
  manufacturer: string | null;
  model: string | null;
  hasHeartRateService: boolean;
  hasBloodPressureService: boolean;
  connectedAt: string;
}

export interface LiveWatchBpReading {
  systolic: number;
  diastolic: number;
  pulse?: number;
  receivedAt: string;
}

export interface UseSmartwatchBluetoothProps {
  onSaveHeartRate: (input: {
    bpm: number;
    activityState: ActivityState;
    measuredAt: string;
    note?: string;
  }) => Promise<void>;
  onSaveBloodPressure: (input: {
    systolic: number;
    diastolic: number;
    pulse?: number;
    arm: BpArm;
    posture: BpPosture;
    measuredAt: string;
    note?: string;
  }) => Promise<void>;
}

interface AndroidNativeBleBridge {
  isSupported(): boolean;
  isEnabled(): boolean;
  requestEnable(requestId: string): void;
  openBluetoothSettings(): void;
  getBondedDevices(): string;
  scanAndPickDevice(requestId: string, heartRateOnly: boolean, optionalServicesJson: string): void;
  connect(requestId: string, deviceId: string): void;
  disconnect(deviceId: string): void;
  readCharacteristic(
    requestId: string,
    deviceId: string,
    serviceUuid: string,
    charUuid: string
  ): void;
  startNotifications(
    requestId: string,
    deviceId: string,
    serviceUuid: string,
    charUuid: string
  ): void;
  stopNotifications(deviceId: string, serviceUuid: string, charUuid: string): void;
}

interface WebBluetoothRemoteGattCharacteristic {
  uuid: string;
  value?: DataView;
  readValue(): Promise<DataView>;
  startNotifications(): Promise<WebBluetoothRemoteGattCharacteristic>;
  stopNotifications(): Promise<WebBluetoothRemoteGattCharacteristic>;
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
}

interface WebBluetoothRemoteGattService {
  uuid: string;
  getCharacteristic(uuid: string): Promise<WebBluetoothRemoteGattCharacteristic>;
}

interface WebBluetoothRemoteGattServer {
  connected: boolean;
  connect(): Promise<WebBluetoothRemoteGattServer>;
  disconnect(): void;
  getPrimaryServices(): Promise<WebBluetoothRemoteGattService[]>;
  getPrimaryService(uuid: string): Promise<WebBluetoothRemoteGattService>;
}

interface WebBluetoothDevice {
  id: string;
  name?: string;
  gatt?: WebBluetoothRemoteGattServer;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

interface NavigatorWithBluetooth {
  bluetooth?: {
    requestDevice(options: {
      filters?: Array<{ services?: string[] }>;
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }): Promise<WebBluetoothDevice>;
    getDevices?: () => Promise<WebBluetoothDevice[]>;
  };
}

const STORAGE_LAST_WATCH_KEY = 'hr_rakshak_last_ble_watch_v1';

function getAndroidBleBridge(): AndroidNativeBleBridge | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { HeartRakshakAndroidBle?: AndroidNativeBleBridge };
  return win.HeartRakshakAndroidBle ?? null;
}

export function useSmartwatchBluetooth({
  onSaveHeartRate,
  onSaveBloodPressure,
}: UseSmartwatchBluetoothProps) {
  const androidBridge = getAndroidBleBridge();
  const isNative = Boolean(androidBridge);

  const [isSupported, setIsSupported] = useState<boolean>(() => {
    if (androidBridge) {
      try {
        return androidBridge.isSupported();
      } catch {
        return false;
      }
    }
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  });
  const [isConnecting, setIsConnecting] = useState(false);
  const [isScanningBonded, setIsScanningBonded] = useState(false);
  const [connectedWatch, setConnectedWatch] = useState<ConnectedWatchInfo | null>(null);
  const [bondedDevices, setBondedDevices] = useState<BleDeviceInfo[]>([]);
  const [liveBpm, setLiveBpm] = useState<number | null>(null);
  const [liveBpmAt, setLiveBpmAt] = useState<string | null>(null);
  const [sensorContactDetected, setSensorContactDetected] = useState<boolean | null>(null);
  const [liveBp, setLiveBp] = useState<LiveWatchBpReading | null>(null);
  const [bluetoothError, setBluetoothError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [autoSaveHeartRate, setAutoSaveHeartRate] = useState<boolean>(false);
  const [savingReading, setSavingReading] = useState<boolean>(false);
  const [lastSavedWatchInfo, setLastSavedWatchInfo] = useState<{
    deviceId: string;
    name: string;
  } | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_LAST_WATCH_KEY);
      return raw ? (JSON.parse(raw) as { deviceId: string; name: string }) : null;
    } catch {
      return null;
    }
  });

  const activeDeviceIdRef = useRef<string | null>(null);
  const activeWatchNameRef = useRef<string>('स्मार्टवॉच');
  const autoSaveRef = useRef(autoSaveHeartRate);
  const lastAutoSavedAtRef = useRef<number>(0);
  const onSaveHeartRateRef = useRef(onSaveHeartRate);
  const onSaveBloodPressureRef = useRef(onSaveBloodPressure);

  // Android native promise callbacks
  const pendingPromisesRef = useRef<
    Map<string, { resolve: (val: string) => void; reject: (err: Error) => void }>
  >(new Map());
  const reqCounterRef = useRef(0);

  // Web Bluetooth references
  const webDeviceMapRef = useRef<Map<string, WebBluetoothDevice>>(new Map());
  const webDisconnectListenerMapRef = useRef<Map<string, () => void>>(new Map());
  const webNotifyCharsRef = useRef<
    Array<{
      char: WebBluetoothRemoteGattCharacteristic;
      listener: (event: Event) => void;
    }>
  >([]);

  useEffect(() => {
    autoSaveRef.current = autoSaveHeartRate;
  }, [autoSaveHeartRate]);

  useEffect(() => {
    onSaveHeartRateRef.current = onSaveHeartRate;
  }, [onSaveHeartRate]);

  useEffect(() => {
    onSaveBloodPressureRef.current = onSaveBloodPressure;
  }, [onSaveBloodPressure]);

  const handleParsedHeartRate = useCallback((value: DataView, watchName: string) => {
    const parsed = parseHeartRateMeasurement(value);
    if (!parsed) return;
    const nowIso = new Date().toISOString();
    setLiveBpm(parsed.bpm);
    setLiveBpmAt(nowIso);
    if (parsed.sensorContactSupported) {
      setSensorContactDetected(parsed.sensorContactDetected);
    }

    if (autoSaveRef.current) {
      const nowMs = Date.now();
      if (nowMs - lastAutoSavedAtRef.current >= 60_000) {
        lastAutoSavedAtRef.current = nowMs;
        void onSaveHeartRateRef
          .current({
            bpm: parsed.bpm,
            activityState: 'resting',
            measuredAt: nowIso,
            note: `स्मार्टवॉच ब्लूटूथ (${watchName}) से स्वतः सहेजा गया`,
          })
          .catch(() => undefined);
      }
    }
  }, []);

  const handleParsedBloodPressure = useCallback((value: DataView) => {
    const parsed = parseBloodPressureMeasurement(value);
    if (!parsed) return;
    setLiveBp({
      systolic: parsed.systolic,
      diastolic: parsed.diastolic,
      pulse: parsed.pulse,
      receivedAt: new Date().toISOString(),
    });
  }, []);

  // Register global window callbacks for Android Kotlin @JavascriptInterface
  useEffect(() => {
    if (!isNative || typeof window === 'undefined') return;
    const win = window as unknown as {
      __hrBleResolve?: (requestId: string, result: string, errorMessage?: string | null) => void;
      __hrBleOnNotification?: (
        deviceId: string,
        serviceUuid: string,
        charUuid: string,
        base64Value: string
      ) => void;
      __hrBleOnDisconnected?: (deviceId: string) => void;
    };

    win.__hrBleResolve = (requestId: string, result: string, errorMessage?: string | null) => {
      const pending = pendingPromisesRef.current.get(requestId);
      if (!pending) return;
      pendingPromisesRef.current.delete(requestId);
      if (errorMessage) {
        pending.reject(new Error(errorMessage));
      } else {
        pending.resolve(result);
      }
    };

    win.__hrBleOnNotification = (
      deviceId: string,
      _serviceUuid: string,
      charUuid: string,
      base64Value: string
    ) => {
      if (activeDeviceIdRef.current !== deviceId) return;
      try {
        const view = base64ToDataView(base64Value);
        const normalizedChar = normalizeBleUuid(charUuid);
        if (normalizedChar === BLE_UUIDS.HEART_RATE_MEASUREMENT) {
          handleParsedHeartRate(view, activeWatchNameRef.current);
        } else if (normalizedChar === BLE_UUIDS.BLOOD_PRESSURE_MEASUREMENT) {
          handleParsedBloodPressure(view);
        }
      } catch {
        // Ignore malformed BLE notification frame
      }
    };

    win.__hrBleOnDisconnected = (deviceId: string) => {
      if (activeDeviceIdRef.current === deviceId) {
        const watchName = activeWatchNameRef.current;
        activeDeviceIdRef.current = null;
        setConnectedWatch(null);
        setLiveBpm(null);
        setSensorContactDetected(null);
        setStatusMessage(`"${watchName}" का ब्लूटूथ संपर्क टूट गया।`);
      }
    };

    return () => {
      delete win.__hrBleResolve;
      delete win.__hrBleOnNotification;
      delete win.__hrBleOnDisconnected;
    };
  }, [handleParsedBloodPressure, handleParsedHeartRate, isNative]);

  const callNativeAsync = useCallback(
    (invoke: (requestId: string) => void, timeoutMs = 30000): Promise<string> => {
      return new Promise((resolve, reject) => {
        reqCounterRef.current += 1;
        const requestId = `ble_req_${reqCounterRef.current}`;
        const timer = window.setTimeout(() => {
          if (pendingPromisesRef.current.has(requestId)) {
            pendingPromisesRef.current.delete(requestId);
            reject(new Error('Connection timeout'));
          }
        }, timeoutMs);

        pendingPromisesRef.current.set(requestId, {
          resolve: (val: string) => {
            window.clearTimeout(timer);
            resolve(val);
          },
          reject: (err: Error) => {
            window.clearTimeout(timer);
            reject(err);
          },
        });

        try {
          invoke(requestId);
        } catch (err) {
          window.clearTimeout(timer);
          pendingPromisesRef.current.delete(requestId);
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    },
    []
  );

  useEffect(() => {
    if (!isNative && typeof navigator !== 'undefined' && !('bluetooth' in navigator)) {
      setIsSupported(false);
    }
  }, [isNative]);

  const ensureBleEnabled = useCallback(
    async (promptEnableIfDisabled = true): Promise<boolean> => {
      const bridge = getAndroidBleBridge();
      if (bridge) {
        if (!bridge.isSupported()) {
          throw new Error('Bluetooth adapter not available');
        }
        if (bridge.isEnabled()) {
          return true;
        }
        if (!promptEnableIfDisabled) {
          return false;
        }
        const enabledResult = await callNativeAsync(
          (reqId) => bridge.requestEnable(reqId),
          25000
        );
        if (enabledResult !== 'true') {
          throw new Error('Bluetooth is not enabled');
        }
        return true;
      }

      const nav = navigator as unknown as NavigatorWithBluetooth;
      if (!nav.bluetooth) {
        throw new Error('Web Bluetooth not supported');
      }
      return true;
    },
    [callNativeAsync]
  );

  const refreshBondedDevices = useCallback(
    async (interactive = true) => {
      const bridge = getAndroidBleBridge();
      if (!bridge) return;
      setIsScanningBonded(true);
      if (interactive) {
        setBluetoothError(null);
      }
      try {
        const ready = await ensureBleEnabled(interactive);
        if (!ready) {
          setBondedDevices([]);
          return;
        }
        const json = bridge.getBondedDevices();
        const parsed = JSON.parse(json || '[]') as BleDeviceInfo[];
        setBondedDevices(parsed.filter((d) => Boolean(d.deviceId)));
      } catch (error) {
        if (interactive) {
          setBluetoothError(formatWatchBluetoothError(error));
        }
      } finally {
        setIsScanningBonded(false);
      }
    },
    [ensureBleEnabled]
  );

  useEffect(() => {
    if (isNative) {
      void refreshBondedDevices(false);
    }
  }, [isNative, refreshBondedDevices]);

  const stopAllWatchNotifications = useCallback(async (deviceId: string) => {
    const bridge = getAndroidBleBridge();
    if (bridge) {
      try {
        bridge.stopNotifications(
          deviceId,
          BLE_UUIDS.HEART_RATE_SERVICE,
          BLE_UUIDS.HEART_RATE_MEASUREMENT
        );
        bridge.stopNotifications(
          deviceId,
          BLE_UUIDS.BLOOD_PRESSURE_SERVICE,
          BLE_UUIDS.BLOOD_PRESSURE_MEASUREMENT
        );
      } catch {
        // Ignore cleanup failure
      }
      return;
    }

    for (const item of webNotifyCharsRef.current) {
      item.char.removeEventListener('characteristicvaluechanged', item.listener);
      await item.char.stopNotifications().catch(() => undefined);
    }
    webNotifyCharsRef.current = [];
  }, []);

  const disconnectWatch = useCallback(async () => {
    const devId = activeDeviceIdRef.current;
    activeDeviceIdRef.current = null;
    if (devId) {
      await stopAllWatchNotifications(devId);
      const bridge = getAndroidBleBridge();
      if (bridge) {
        try {
          bridge.disconnect(devId);
        } catch {
          // Ignore disconnect failure
        }
      } else {
        const webDev = webDeviceMapRef.current.get(devId);
        webDev?.gatt?.disconnect();
      }
    }
    setConnectedWatch(null);
    setLiveBpm(null);
    setLiveBpmAt(null);
    setSensorContactDetected(null);
    setLiveBp(null);
    setStatusMessage('स्मार्टवॉच ब्लूटूथ से डिस्कनेक्ट कर दी गई है।');
  }, [stopAllWatchNotifications]);

  const establishGattConnection = useCallback(
    async (device: BleDeviceInfo, webDevice?: WebBluetoothDevice) => {
      const watchName = device.name?.trim() || 'ब्लूटूथ स्मार्टवॉच';
      activeWatchNameRef.current = watchName;

      if (activeDeviceIdRef.current && activeDeviceIdRef.current !== device.deviceId) {
        await stopAllWatchNotifications(activeDeviceIdRef.current);
        const bridge = getAndroidBleBridge();
        if (bridge) {
          bridge.disconnect(activeDeviceIdRef.current);
        } else {
          webDeviceMapRef.current.get(activeDeviceIdRef.current)?.gatt?.disconnect();
        }
      }

      setStatusMessage(`"${watchName}" से ब्लूटूथ कनेक्शन जोड़ा जा रहा है...`);

      const bridge = getAndroidBleBridge();
      let serviceSet = new Set<string>();
      let batteryLevel: number | null = null;
      let manufacturer: string | null = null;
      let model: string | null = null;

      if (bridge) {
        const servicesJson = await callNativeAsync(
          (reqId) => bridge.connect(reqId, device.deviceId),
          20000
        );
        activeDeviceIdRef.current = device.deviceId;
        let serviceUuids: string[] = [];
        try {
          const parsedServices = JSON.parse(servicesJson || '[]');
          if (Array.isArray(parsedServices)) {
            serviceUuids = parsedServices.filter((u): u is string => typeof u === 'string');
          }
        } catch {
          serviceUuids = [];
        }
        serviceSet = new Set(serviceUuids.map((u) => normalizeBleUuid(u)));

        if (serviceSet.has(BLE_UUIDS.BATTERY_SERVICE)) {
          try {
            const b64 = await callNativeAsync(
              (reqId) =>
                bridge.readCharacteristic(
                  reqId,
                  device.deviceId,
                  BLE_UUIDS.BATTERY_SERVICE,
                  BLE_UUIDS.BATTERY_LEVEL
                ),
              6000
            );
            const batView = base64ToDataView(b64);
            if (batView.byteLength >= 1) {
              batteryLevel = Math.min(100, Math.max(0, batView.getUint8(0)));
            }
          } catch {
            // Optional battery read failed
          }
        }

        if (serviceSet.has(BLE_UUIDS.DEVICE_INFO_SERVICE)) {
          try {
            const mfgB64 = await callNativeAsync(
              (reqId) =>
                bridge.readCharacteristic(
                  reqId,
                  device.deviceId,
                  BLE_UUIDS.DEVICE_INFO_SERVICE,
                  BLE_UUIDS.MANUFACTURER_NAME
                ),
              6000
            );
            manufacturer = dataViewToText(base64ToDataView(mfgB64)).replace(/\0/g, '').trim() || null;
          } catch {
            // Optional manufacturer read failed
          }
          try {
            const modelB64 = await callNativeAsync(
              (reqId) =>
                bridge.readCharacteristic(
                  reqId,
                  device.deviceId,
                  BLE_UUIDS.DEVICE_INFO_SERVICE,
                  BLE_UUIDS.MODEL_NUMBER
                ),
              6000
            );
            model = dataViewToText(base64ToDataView(modelB64)).replace(/\0/g, '').trim() || null;
          } catch {
            // Optional model read failed
          }
        }

        if (serviceSet.has(BLE_UUIDS.HEART_RATE_SERVICE)) {
          await callNativeAsync(
            (reqId) =>
              bridge.startNotifications(
                reqId,
                device.deviceId,
                BLE_UUIDS.HEART_RATE_SERVICE,
                BLE_UUIDS.HEART_RATE_MEASUREMENT
              ),
            8000
          ).catch(() => undefined);
        }

        if (serviceSet.has(BLE_UUIDS.BLOOD_PRESSURE_SERVICE)) {
          await callNativeAsync(
            (reqId) =>
              bridge.startNotifications(
                reqId,
                device.deviceId,
                BLE_UUIDS.BLOOD_PRESSURE_SERVICE,
                BLE_UUIDS.BLOOD_PRESSURE_MEASUREMENT
              ),
            8000
          ).catch(() => undefined);
        }
      } else {
        const target = webDevice ?? webDeviceMapRef.current.get(device.deviceId);
        if (!target?.gatt) {
          throw new Error('GATT server unavailable');
        }
        const prevDisconnectListener = webDisconnectListenerMapRef.current.get(device.deviceId);
        if (prevDisconnectListener) {
          target.removeEventListener('gattserverdisconnected', prevDisconnectListener);
        }
        const disconnectListener = () => {
          if (activeDeviceIdRef.current === device.deviceId) {
            activeDeviceIdRef.current = null;
            setConnectedWatch(null);
            setLiveBpm(null);
            setSensorContactDetected(null);
            setStatusMessage(`"${watchName}" का ब्लूटूथ संपर्क टूट गया।`);
          }
        };
        webDisconnectListenerMapRef.current.set(device.deviceId, disconnectListener);
        target.addEventListener('gattserverdisconnected', disconnectListener);
        const server = await target.gatt.connect();
        activeDeviceIdRef.current = device.deviceId;
        webDeviceMapRef.current.set(device.deviceId, target);

        const primaryServices = await server.getPrimaryServices().catch(() => []);
        serviceSet = new Set(primaryServices.map((s) => normalizeBleUuid(s.uuid)));

        if (serviceSet.has(BLE_UUIDS.BATTERY_SERVICE)) {
          try {
            const svc = await server.getPrimaryService(BLE_UUIDS.BATTERY_SERVICE);
            const char = await svc.getCharacteristic(BLE_UUIDS.BATTERY_LEVEL);
            const batView = await char.readValue();
            if (batView.byteLength >= 1) {
              batteryLevel = Math.min(100, Math.max(0, batView.getUint8(0)));
            }
          } catch {
            // Optional
          }
        }

        if (serviceSet.has(BLE_UUIDS.DEVICE_INFO_SERVICE)) {
          try {
            const svc = await server.getPrimaryService(BLE_UUIDS.DEVICE_INFO_SERVICE);
            const mfgChar = await svc.getCharacteristic(BLE_UUIDS.MANUFACTURER_NAME);
            manufacturer = dataViewToText(await mfgChar.readValue()).replace(/\0/g, '').trim() || null;
          } catch {
            // Optional
          }
          try {
            const svc = await server.getPrimaryService(BLE_UUIDS.DEVICE_INFO_SERVICE);
            const modelChar = await svc.getCharacteristic(BLE_UUIDS.MODEL_NUMBER);
            model = dataViewToText(await modelChar.readValue()).replace(/\0/g, '').trim() || null;
          } catch {
            // Optional
          }
        }

        if (serviceSet.has(BLE_UUIDS.HEART_RATE_SERVICE)) {
          try {
            const svc = await server.getPrimaryService(BLE_UUIDS.HEART_RATE_SERVICE);
            const char = await svc.getCharacteristic(BLE_UUIDS.HEART_RATE_MEASUREMENT);
            const listener = (event: Event) => {
              const targetChar = event.target as unknown as WebBluetoothRemoteGattCharacteristic;
              if (targetChar.value) {
                handleParsedHeartRate(targetChar.value, watchName);
              }
            };
            char.addEventListener('characteristicvaluechanged', listener);
            await char.startNotifications();
            webNotifyCharsRef.current.push({ char, listener });
          } catch {
            // Optional
          }
        }

        if (serviceSet.has(BLE_UUIDS.BLOOD_PRESSURE_SERVICE)) {
          try {
            const svc = await server.getPrimaryService(BLE_UUIDS.BLOOD_PRESSURE_SERVICE);
            const char = await svc.getCharacteristic(BLE_UUIDS.BLOOD_PRESSURE_MEASUREMENT);
            const listener = (event: Event) => {
              const targetChar = event.target as unknown as WebBluetoothRemoteGattCharacteristic;
              if (targetChar.value) {
                handleParsedBloodPressure(targetChar.value);
              }
            };
            char.addEventListener('characteristicvaluechanged', listener);
            await char.startNotifications();
            webNotifyCharsRef.current.push({ char, listener });
          } catch {
            // Optional
          }
        }
      }

      const hasHeartRateService = serviceSet.has(BLE_UUIDS.HEART_RATE_SERVICE);
      const hasBloodPressureService = serviceSet.has(BLE_UUIDS.BLOOD_PRESSURE_SERVICE);

      const watchInfo: ConnectedWatchInfo = {
        deviceId: device.deviceId,
        name: watchName,
        batteryLevel,
        manufacturer,
        model,
        hasHeartRateService,
        hasBloodPressureService,
        connectedAt: new Date().toISOString(),
      };
      setConnectedWatch(watchInfo);

      const savedMeta = { deviceId: device.deviceId, name: watchName };
      setLastSavedWatchInfo(savedMeta);
      try {
        localStorage.setItem(STORAGE_LAST_WATCH_KEY, JSON.stringify(savedMeta));
      } catch {
        // Ignore storage error
      }

      if (hasHeartRateService || hasBloodPressureService) {
        setStatusMessage(
          `"${watchName}" सफलतापूर्वक ब्लूटूथ से जुड़ गई है। घड़ी से लाइव रीडिंग की प्रतीक्षा है...`
        );
      } else {
        setStatusMessage(
          `"${watchName}" ब्लूटूथ से जुड़ गई है, लेकिन इस घड़ी ने मानक BLE हार्ट रेट (0x180D) सेवा प्रसारित नहीं की है। घड़ी में 'HR Broadcast' चालू करें।`
        );
      }
    },
    [
      callNativeAsync,
      handleParsedBloodPressure,
      handleParsedHeartRate,
      stopAllWatchNotifications,
    ]
  );

  const connectWithBluetoothPicker = useCallback(
    async (options?: { heartRateServiceOnly?: boolean }) => {
      setIsConnecting(true);
      setBluetoothError(null);
      setStatusMessage(null);
      try {
        await ensureBleEnabled(true);
        const bridge = getAndroidBleBridge();

        if (bridge) {
          const pickedJson = await callNativeAsync(
            (reqId) =>
              bridge.scanAndPickDevice(
                reqId,
                Boolean(options?.heartRateServiceOnly),
                JSON.stringify(OPTIONAL_WATCH_SERVICES)
              ),
            60000
          );
          if (!pickedJson || !pickedJson.trim()) {
            throw new Error('No device selected');
          }
          let device: BleDeviceInfo;
          try {
            device = JSON.parse(pickedJson) as BleDeviceInfo;
          } catch {
            throw new Error('Invalid device selection');
          }
          if (!device?.deviceId) {
            throw new Error('No device selected');
          }
          await establishGattConnection(device);
        } else {
          const nav = navigator as unknown as NavigatorWithBluetooth;
          if (!nav.bluetooth) {
            throw new Error('Web Bluetooth not supported');
          }
          const webDevice = await nav.bluetooth.requestDevice(
            options?.heartRateServiceOnly
              ? {
                  filters: [{ services: [BLE_UUIDS.HEART_RATE_SERVICE] }],
                  optionalServices: OPTIONAL_WATCH_SERVICES,
                }
              : {
                  acceptAllDevices: true,
                  optionalServices: OPTIONAL_WATCH_SERVICES,
                }
          );
          webDeviceMapRef.current.set(webDevice.id, webDevice);
          await establishGattConnection(
            { deviceId: webDevice.id, name: webDevice.name },
            webDevice
          );
        }
      } catch (error) {
        setBluetoothError(formatWatchBluetoothError(error));
        setStatusMessage(null);
      } finally {
        setIsConnecting(false);
      }
    },
    [callNativeAsync, ensureBleEnabled, establishGattConnection]
  );

  const connectToKnownDevice = useCallback(
    async (device: BleDeviceInfo) => {
      setIsConnecting(true);
      setBluetoothError(null);
      setStatusMessage(null);
      try {
        await ensureBleEnabled(true);
        await establishGattConnection(device);
      } catch (error) {
        setBluetoothError(formatWatchBluetoothError(error));
        setStatusMessage(null);
      } finally {
        setIsConnecting(false);
      }
    },
    [ensureBleEnabled, establishGattConnection]
  );

  const reconnectLastWatch = useCallback(async () => {
    if (!lastSavedWatchInfo) return;
    setIsConnecting(true);
    setBluetoothError(null);
    setStatusMessage(null);
    try {
      await ensureBleEnabled(true);
      const bridge = getAndroidBleBridge();
      if (bridge) {
        await establishGattConnection(lastSavedWatchInfo);
      } else {
        const nav = navigator as unknown as NavigatorWithBluetooth;
        const known = nav.bluetooth?.getDevices ? await nav.bluetooth.getDevices() : [];
        const matched = known.find((d) => d.id === lastSavedWatchInfo.deviceId);
        if (!matched) {
          throw new Error('No device selected');
        }
        await establishGattConnection(
          { deviceId: matched.id, name: matched.name || lastSavedWatchInfo.name },
          matched
        );
      }
    } catch (error) {
      setBluetoothError(formatWatchBluetoothError(error));
      setStatusMessage(null);
    } finally {
      setIsConnecting(false);
    }
  }, [ensureBleEnabled, establishGattConnection, lastSavedWatchInfo]);

  const openNativeBluetoothSettings = useCallback(async () => {
    const bridge = getAndroidBleBridge();
    if (!bridge) return;
    try {
      bridge.openBluetoothSettings();
    } catch {
      // Ignore if unavailable
    }
  }, []);

  const saveLiveHeartRateNow = useCallback(
    async (activityState: ActivityState = 'resting') => {
      if (liveBpm === null) return false;
      setSavingReading(true);
      setBluetoothError(null);
      try {
        await onSaveHeartRateRef.current({
          bpm: liveBpm,
          activityState,
          measuredAt: liveBpmAt ?? new Date().toISOString(),
          note: `स्मार्टवॉच ब्लूटूथ (${connectedWatch?.name || 'Smartwatch'}) से दर्ज`,
        });
        setStatusMessage(`${liveBpm} BPM सफलतापूर्वक आपके स्वास्थ्य इतिहास में सहेजा गया।`);
        return true;
      } catch {
        setBluetoothError('लाइव धड़कन सहेजने में समस्या आई। कृपया पुनः प्रयास करें।');
        return false;
      } finally {
        setSavingReading(false);
      }
    },
    [connectedWatch?.name, liveBpm, liveBpmAt]
  );

  const saveLiveBloodPressureNow = useCallback(async () => {
    if (!liveBp) return false;
    setSavingReading(true);
    setBluetoothError(null);
    try {
      await onSaveBloodPressureRef.current({
        systolic: liveBp.systolic,
        diastolic: liveBp.diastolic,
        pulse: liveBp.pulse,
        arm: 'left',
        posture: 'sitting',
        measuredAt: liveBp.receivedAt,
        note: `स्मार्टवॉच ब्लूटूथ (${connectedWatch?.name || 'Smartwatch'}) से दर्ज`,
      });
      setStatusMessage(
        `${liveBp.systolic}/${liveBp.diastolic} mmHg सफलतापूर्वक आपके इतिहास में सहेजा गया।`
      );
      return true;
    } catch {
      setBluetoothError('लाइव रक्तचाप सहेजने में समस्या आई। कृपया पुनः प्रयास करें।');
      return false;
    } finally {
      setSavingReading(false);
    }
  }, [connectedWatch?.name, liveBp]);

  useEffect(() => {
    return () => {
      const devId = activeDeviceIdRef.current;
      if (devId) {
        const bridge = getAndroidBleBridge();
        if (bridge) {
          try {
            bridge.disconnect(devId);
          } catch {
            // Ignore unmount cleanup error
          }
        } else {
          webDeviceMapRef.current.get(devId)?.gatt?.disconnect();
        }
      }
    };
  }, []);

  return {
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
  };
}

export type UseSmartwatchBluetoothReturn = ReturnType<typeof useSmartwatchBluetooth>;
