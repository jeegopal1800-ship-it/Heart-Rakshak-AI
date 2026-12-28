export function numberToUUID(num: number): string {
  return `0000${num.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;
}

export function base64ToDataView(base64: string): DataView {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new DataView(bytes.buffer);
}

export function dataViewToText(value: DataView): string {
  const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return new TextDecoder().decode(bytes);
}

export const BLE_UUIDS = {
  HEART_RATE_SERVICE: numberToUUID(0x180d),
  HEART_RATE_MEASUREMENT: numberToUUID(0x2a37),
  BODY_SENSOR_LOCATION: numberToUUID(0x2a38),
  BLOOD_PRESSURE_SERVICE: numberToUUID(0x1810),
  BLOOD_PRESSURE_MEASUREMENT: numberToUUID(0x2a35),
  BATTERY_SERVICE: numberToUUID(0x180f),
  BATTERY_LEVEL: numberToUUID(0x2a19),
  DEVICE_INFO_SERVICE: numberToUUID(0x180a),
  MANUFACTURER_NAME: numberToUUID(0x2a29),
  MODEL_NUMBER: numberToUUID(0x2a24),
  VENDOR_MI_AMAZFIT_1: numberToUUID(0xfee0),
  VENDOR_MI_AMAZFIT_2: numberToUUID(0xfee1),
  VENDOR_WECHAT_WATCH: numberToUUID(0xfee7),
} as const;

export const OPTIONAL_WATCH_SERVICES: string[] = [
  BLE_UUIDS.HEART_RATE_SERVICE,
  BLE_UUIDS.BLOOD_PRESSURE_SERVICE,
  BLE_UUIDS.BATTERY_SERVICE,
  BLE_UUIDS.DEVICE_INFO_SERVICE,
  BLE_UUIDS.VENDOR_MI_AMAZFIT_1,
  BLE_UUIDS.VENDOR_MI_AMAZFIT_2,
  BLE_UUIDS.VENDOR_WECHAT_WATCH,
];

export interface ParsedHeartRatePacket {
  bpm: number;
  sensorContactSupported: boolean;
  sensorContactDetected: boolean;
}

export interface ParsedBloodPressurePacket {
  systolic: number;
  diastolic: number;
  meanArterialPressure?: number;
  pulse?: number;
}

/**
 * Parses standard Bluetooth SIG Heart Rate Measurement characteristic (0x2A37).
 * Reference: Bluetooth GATT Specification Supplement (GSS).
 */
export function parseHeartRateMeasurement(value: DataView): ParsedHeartRatePacket | null {
  if (value.byteLength < 2) return null;
  const flags = value.getUint8(0);
  const isUint16 = (flags & 0x01) !== 0;
  const sensorContactBits = (flags >> 1) & 0x03;
  const sensorContactSupported = (sensorContactBits & 0x02) !== 0;
  const sensorContactDetected = sensorContactBits === 0x03;

  let bpm: number;
  if (isUint16) {
    if (value.byteLength < 3) return null;
    bpm = value.getUint16(1, true);
  } else {
    bpm = value.getUint8(1);
  }

  if (!Number.isFinite(bpm) || bpm < 25 || bpm > 240) {
    return null;
  }

  return {
    bpm: Math.round(bpm),
    sensorContactSupported,
    sensorContactDetected,
  };
}

/**
 * Decodes IEEE-11073 16-bit SFLOAT used in BLE Blood Pressure Measurement (0x2A35).
 */
function parseSfloat16(raw: number): number | null {
  if (raw === 0x07ff || raw === 0x0800 || raw === 0x07fe || raw === 0x0802 || raw === 0x0801) {
    return null;
  }
  let mantissa = raw & 0x0fff;
  if ((mantissa & 0x0800) !== 0) {
    mantissa -= 0x1000;
  }
  let exponent = (raw >> 12) & 0x0f;
  if ((exponent & 0x08) !== 0) {
    exponent -= 0x10;
  }
  const val = mantissa * Math.pow(10, exponent);
  return Number.isFinite(val) ? val : null;
}

/**
 * Parses standard Bluetooth SIG Blood Pressure Measurement characteristic (0x2A35).
 */
export function parseBloodPressureMeasurement(value: DataView): ParsedBloodPressurePacket | null {
  if (value.byteLength < 7) return null;
  const flags = value.getUint8(0);
  const isKpa = (flags & 0x01) !== 0;
  const hasTimestamp = (flags & 0x02) !== 0;
  const hasPulseRate = (flags & 0x04) !== 0;

  const rawSys = parseSfloat16(value.getUint16(1, true));
  const rawDia = parseSfloat16(value.getUint16(3, true));
  const rawMap = parseSfloat16(value.getUint16(5, true));

  if (rawSys === null || rawDia === null) return null;

  const scale = isKpa ? 7.50062 : 1;
  const systolic = Math.round(rawSys * scale);
  const diastolic = Math.round(rawDia * scale);
  const meanArterialPressure = rawMap !== null ? Math.round(rawMap * scale) : undefined;

  if (
    systolic < 50 ||
    systolic > 260 ||
    diastolic < 30 ||
    diastolic > 160 ||
    systolic <= diastolic
  ) {
    return null;
  }

  let offset = 7;
  if (hasTimestamp) {
    offset += 7;
  }

  let pulse: number | undefined;
  if (hasPulseRate && value.byteLength >= offset + 2) {
    const rawPulse = parseSfloat16(value.getUint16(offset, true));
    if (rawPulse !== null) {
      const roundedPulse = Math.round(rawPulse);
      if (roundedPulse >= 25 && roundedPulse <= 240) {
        pulse = roundedPulse;
      }
    }
  }

  return {
    systolic,
    diastolic,
    meanArterialPressure,
    pulse,
  };
}

export function normalizeBleUuid(uuid: string): string {
  const lower = uuid.trim().toLowerCase();
  if (lower.length === 4) {
    return `0000${lower}-0000-1000-8000-00805f9b34fb`;
  }
  return lower;
}

export function formatWatchBluetoothError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const lower = msg.toLowerCase();

  if (
    lower.includes('user cancelled') ||
    lower.includes('cancelled') ||
    lower.includes('canceled') ||
    lower.includes('no device selected')
  ) {
    return 'आपने स्मार्टवॉच चयन रद्द कर दिया। दोबारा जोड़ने के लिए फिर से बटन दबाएं।';
  }
  if (lower.includes('permissions policy') || lower.includes('disallowed')) {
    return 'इस प्रीव्यू विंडो में ब्राउज़र सुरक्षा नीति के कारण ब्लूटूथ प्रतिबंधित है। कृपया इस पेज को सीधे Chrome टैब या Heart Rakshak Android ऐप में खोलकर स्मार्टवॉच जोड़ें।';
  }
  if (
    lower.includes('not available') ||
    lower.includes('not supported') ||
    lower.includes('no bluetooth radio') ||
    lower.includes('bluetooth adapter not available')
  ) {
    return 'इस ब्राउज़र में Web Bluetooth उपलब्ध नहीं है। कृपया Android Chrome, Edge, या Heart Rakshak Android ऐप का उपयोग करें।';
  }
  if (lower.includes('permission') || lower.includes('denied')) {
    return 'ब्लूटूथ/लोकेशन अनुमति नहीं मिली। कृपया फोन की सेटिंग्स से Bluetooth और Nearby Devices अनुमति दें।';
  }
  if (lower.includes('bluetooth is not enabled') || lower.includes('disabled')) {
    return 'फोन का Bluetooth बंद है। कृपया Bluetooth चालू करें और पुनः प्रयास करें।';
  }
  if (lower.includes('timeout') || lower.includes('gatt')) {
    return 'स्मार्टवॉच से कनेक्शन समय समाप्त हो गया। सुनिश्चित करें कि घड़ी पास है, चार्ज है और किसी अन्य ऐप से व्यस्त नहीं है।';
  }

  return 'स्मार्टवॉच से ब्लूटूथ द्वारा जुड़ने में समस्या आई। कृपया घड़ी का ब्लूटूथ ऑन करके पुनः प्रयास करें।';
}
