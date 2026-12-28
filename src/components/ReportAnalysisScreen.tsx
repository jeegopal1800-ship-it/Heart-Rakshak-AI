import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  FileText,
  FileUp,
  HeartHandshake,
  HelpCircle,
  Image as ImageIcon,
  Loader2,
  PhoneCall,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  BeepController,
  startEmergencyBeepSequence,
  unlockEmergencyAudio,
} from '../lib/emergencySound';
import { parseApiJsonResponse, resolveApiUrl } from '../lib/apiUrl';
import { formatHindiDateTime, isCriticalReportAnalysis } from '../lib/healthUtils';
import {
  LanguageMode,
  ReportAnalysis,
  ReportFindingStatus,
  ReportOverallCondition,
} from '../types/health';

interface ReportAnalysisScreenProps {
  languageMode: LanguageMode;
  reportAnalyses: ReportAnalysis[];
  onSaveAnalysis: (
    analysis: Omit<ReportAnalysis, 'id' | 'uid' | 'createdAt' | 'updatedAt'>
  ) => Promise<ReportAnalysis>;
  onDeleteAnalysis: (id: string) => Promise<void>;
  onNavigateEmergency: () => void;
}

const CONDITION_META: Record<
  ReportOverallCondition,
  {
    title: string;
    containerClass: string;
    textClass: string;
  }
> = {
  good: {
    title: 'अच्छी स्थिति (Good) — मुख्य मान सामान्य श्रेणी में हैं',
    containerClass: 'bg-[#F0FDFA] border-[#99F6E4]',
    textClass: 'text-[#0F766E]',
  },
  attention: {
    title: 'ध्यान देने योग्य स्थिति — कुछ मानों में सुधार या डॉक्टर की सलाह ज़रूरी है',
    containerClass: 'bg-[#FFFBEB] border-[#FDE68A]',
    textClass: 'text-[#B45309]',
  },
  urgent_review: {
    title: 'EMERGENCY / गंभीर स्थिति — कृपया तुरंत डॉक्टर से मिलें या 112 पर संपर्क करें',
    containerClass: 'bg-[#FEF2F2] border-[#FCA5A5]',
    textClass: 'text-[#B91C1C]',
  },
  unreadable: {
    title: 'रिपोर्ट स्पष्ट नहीं या यह स्वास्थ्य रिपोर्ट नहीं है',
    containerClass: 'bg-[#FAF9F7] border-[#E8E3DC]',
    textClass: 'text-[#57534E]',
  },
};

const FINDING_STATUS_META: Record<
  ReportFindingStatus,
  { label: string; textClass: string }
> = {
  good: { label: 'सामान्य / अच्छा', textClass: 'text-[#0F766E]' },
  borderline: { label: 'सीमा पर / ध्यान दें', textClass: 'text-[#B45309]' },
  bad: { label: 'असामान्य / सावधानी', textClass: 'text-[#B91C1C]' },
};

function readFileAsBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('फ़ाइल पढ़ी नहीं जा सकी।'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('फ़ाइल पढ़ने में त्रुटि हुई।'));
    reader.readAsDataURL(file);
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
  });
}

function inferImageMimeType(file: File): string {
  const raw = file.type.toLowerCase().trim();
  if (raw) {
    return raw === 'image/jpg' ? 'image/jpeg' : raw;
  }
  const name = file.name.toLowerCase();
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.webp')) return 'image/webp';
  if (name.endsWith('.heic')) return 'image/heic';
  if (name.endsWith('.heif')) return 'image/heif';
  return 'image/jpeg';
}

async function prepareImagePayload(file: File): Promise<{ mimeType: string; base64Data: string }> {
  const rawType = inferImageMimeType(file);
  const isCanvasCompatible =
    rawType === 'image/jpeg' ||
    rawType === 'image/jpg' ||
    rawType === 'image/png' ||
    rawType === 'image/webp';

  if (!isCanvasCompatible) {
    if (file.size > 10 * 1024 * 1024) {
      throw new Error('फ़ाइल का आकार 10 MB से कम होना चाहिए। कृपया छोटी फोटो चुनें।');
    }
    const base64Data = await readFileAsBase64(file);
    return { mimeType: rawType || 'image/jpeg', base64Data };
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      try {
        const maxDim = 2048;
        let targetW = img.naturalWidth;
        let targetH = img.naturalHeight;

        if (targetW > maxDim || targetH > maxDim) {
          const scale = Math.min(maxDim / targetW, maxDim / targetH);
          targetW = Math.round(targetW * scale);
          targetH = Math.round(targetH * scale);
        }

        if (
          targetW === img.naturalWidth &&
          targetH === img.naturalHeight &&
          file.size <= 2.5 * 1024 * 1024
        ) {
          URL.revokeObjectURL(url);
          const base64Data = await readFileAsBase64(file);
          resolve({
            mimeType: rawType === 'image/jpg' ? 'image/jpeg' : rawType,
            base64Data,
          });
          return;
        }

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          const base64Data = await readFileAsBase64(file);
          resolve({ mimeType: rawType === 'image/jpg' ? 'image/jpeg' : rawType, base64Data });
          return;
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        URL.revokeObjectURL(url);

        let blob = await canvasToBlob(canvas, 0.88);
        if (blob && blob.size > 9 * 1024 * 1024) {
          blob = await canvasToBlob(canvas, 0.72);
        }
        if (!blob) {
          const fallback = await readFileAsBase64(file);
          resolve({
            mimeType: rawType === 'image/jpg' ? 'image/jpeg' : rawType,
            base64Data: fallback,
          });
          return;
        }
        const base64Data = await readFileAsBase64(blob);
        resolve({ mimeType: 'image/jpeg', base64Data });
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = async () => {
      URL.revokeObjectURL(url);
      try {
        if (file.size > 10 * 1024 * 1024) {
          reject(new Error('फ़ोटो का आकार 10 MB से कम होना चाहिए। कृपया छोटी फोटो चुनें।'));
          return;
        }
        const base64Data = await readFileAsBase64(file);
        resolve({ mimeType: rawType === 'image/jpg' ? 'image/jpeg' : rawType, base64Data });
      } catch (e) {
        reject(e);
      }
    };
    img.src = url;
  });
}

function isSupportedReportFile(file: File): { ok: boolean; kind: 'pdf' | 'image' | null } {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();

  if (type === 'application/pdf' || name.endsWith('.pdf')) {
    return { ok: true, kind: 'pdf' };
  }
  if (
    type.startsWith('image/') ||
    name.endsWith('.jpg') ||
    name.endsWith('.jpeg') ||
    name.endsWith('.png') ||
    name.endsWith('.webp') ||
    name.endsWith('.heic') ||
    name.endsWith('.heif')
  ) {
    return { ok: true, kind: 'image' };
  }
  return { ok: false, kind: null };
}

export const ReportAnalysisScreen: React.FC<ReportAnalysisScreenProps> = ({
  languageMode,
  reportAnalyses,
  onSaveAnalysis,
  onDeleteAnalysis,
  onNavigateEmergency,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraFileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const beepControllerRef = useRef<BeepController | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedKind, setSelectedKind] = useState<'pdf' | 'image' | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeReportId, setActiveReportId] = useState<string | null>(
    reportAnalyses[0]?.id ?? null
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Critical emergency beep state
  const [isBeeping, setIsBeeping] = useState(false);
  const [criticalAlertDismissed, setCriticalAlertDismissed] = useState(false);

  // Live in-app camera modal state
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedSnapshotUrl, setCapturedSnapshotUrl] = useState<string | null>(null);
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);

  const activeReport =
    reportAnalyses.find((r) => r.id === activeReportId) ?? reportAnalyses[0] ?? null;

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

  useEffect(() => {
    if (cameraModalOpen && !capturedSnapshotUrl && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => undefined);
    }
  }, [cameraModalOpen, capturedSnapshotUrl, cameraLoading]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (capturedSnapshotUrl) URL.revokeObjectURL(capturedSnapshotUrl);
    };
  }, [capturedSnapshotUrl]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (beepControllerRef.current) {
        beepControllerRef.current.stop();
      }
    };
  }, []);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  const closeCameraModal = () => {
    stopCameraStream();
    if (capturedSnapshotUrl) {
      URL.revokeObjectURL(capturedSnapshotUrl);
      setCapturedSnapshotUrl(null);
    }
    setCapturedBlob(null);
    setCameraError(null);
    setCameraModalOpen(false);
  };

  const startLiveCamera = async () => {
    setErrorMsg(null);
    setCameraError(null);
    setCapturedBlob(null);
    if (capturedSnapshotUrl) {
      URL.revokeObjectURL(capturedSnapshotUrl);
      setCapturedSnapshotUrl(null);
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cameraFileInputRef.current?.click();
      return;
    }

    setCameraModalOpen(true);
    setCameraLoading(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
    } catch {
      setCameraError(
        'कैमरा अनुमति नहीं मिली या इस डिवाइस पर लाइव कैमरा उपलब्ध नहीं है। आप नीचे "मोबाइल कैमरा / फोटो चुनें" का उपयोग कर सकते हैं।'
      );
    } finally {
      setCameraLoading(false);
    }
  };

  const captureFromVideo = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const snapUrl = URL.createObjectURL(blob);
        setCapturedSnapshotUrl(snapUrl);
        setCapturedBlob(blob);
        stopCameraStream();
      },
      'image/jpeg',
      0.92
    );
  };

  const confirmCapturedPhoto = () => {
    if (!capturedBlob) return;
    const timestamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const photoFile = new File([capturedBlob], `heart-report-${timestamp}.jpg`, {
      type: 'image/jpeg',
    });
    handleSelectFile(photoFile);
    closeCameraModal();
  };

  const handleSelectFile = (file: File | null) => {
    setErrorMsg(null);
    if (!file) return;

    const check = isSupportedReportFile(file);
    if (!check.ok || !check.kind) {
      setErrorMsg('कृपया केवल PDF (.pdf) या रिपोर्ट की फोटो (JPG, PNG, WebP) ही चुनें।');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg('फ़ाइल का आकार 15 MB से अधिक नहीं होना चाहिए।');
      return;
    }
    if (file.size === 0) {
      setErrorMsg('चयनित फ़ाइल खाली है। कृपया सही रिपोर्ट चुनें।');
      return;
    }

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }

    if (check.kind === 'image') {
      setPreviewUrl(URL.createObjectURL(file));
    }

    setSelectedFile(file);
    setSelectedKind(check.kind);
  };

  const clearSelectedFile = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    setSelectedFile(null);
    setSelectedKind(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraFileInputRef.current) cameraFileInputRef.current.value = '';
  };

  const handleAnalyze = async () => {
    if (!selectedFile || !selectedKind) {
      setErrorMsg('कृपया पहले अपनी हृदय या स्वास्थ्य रिपोर्ट की PDF या फोटो चुनें।');
      return;
    }

    // Unlock audio context immediately on user click gesture
    unlockEmergencyAudio();
    stopEmergencyBeep();
    setCriticalAlertDismissed(false);
    setAnalyzing(true);
    setErrorMsg(null);

    try {
      let mimeType = 'application/pdf';
      let base64Data = '';

      if (selectedKind === 'pdf') {
        if (selectedFile.size > 10 * 1024 * 1024) {
          throw new Error('PDF फ़ाइल का आकार 10 MB से कम होना चाहिए।');
        }
        base64Data = await readFileAsBase64(selectedFile);
      } else {
        const prepared = await prepareImagePayload(selectedFile);
        mimeType = prepared.mimeType;
        base64Data = prepared.base64Data;
      }

      if (Math.ceil((base64Data.length * 3) / 4) > 10 * 1024 * 1024) {
        throw new Error('फ़ाइल का आकार 10 MB से कम होना चाहिए। कृपया छोटी फ़ाइल या फोटो चुनें।');
      }

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 65000);
      let response: Response;
      try {
        response = await fetch(resolveApiUrl('/api/analyze-report'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: selectedFile.name,
            mimeType,
            base64Data,
            languageMode,
          }),
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timeoutId);
      }

      const payload = await parseApiJsonResponse<{
        analysis?: Omit<ReportAnalysis, 'id' | 'uid' | 'createdAt' | 'updatedAt'>;
        error?: string;
      }>(response, 'रिपोर्ट का विश्लेषण करने में समस्या आई।');

      const aiResult = payload.analysis;
      if (!aiResult) {
        throw new Error('AI से रिपोर्ट विश्लेषण प्राप्त नहीं हुआ।');
      }

      const saved = await onSaveAnalysis({
        fileName: selectedFile.name.slice(0, 160),
        fileSizeKb: Math.max(1, Math.round(selectedFile.size / 1024)),
        isHeartOrHealthReport: Boolean(aiResult.isHeartOrHealthReport),
        reportTitle: aiResult.reportTitle,
        overallCondition: aiResult.overallCondition,
        conditionHeadline: aiResult.conditionHeadline,
        summaryHindi: aiResult.summaryHindi,
        findings: aiResult.findings || [],
        goodPoints: aiResult.goodPoints || [],
        concernPoints: aiResult.concernPoints || [],
        healthyGuidance: aiResult.healthyGuidance || [],
        doctorQuestions: aiResult.doctorQuestions || [],
        analyzedAt: new Date().toISOString(),
      });

      setActiveReportId(saved.id);
      clearSelectedFile();

      // Trigger emergency beep sound (~5.5s) + written EMERGENCY alert if critical condition
      if (isCriticalReportAnalysis(saved)) {
        triggerEmergencyBeep();
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg('रिपोर्ट विश्लेषण में बहुत समय लग गया। कृपया इंटरनेट जांचकर पुनः प्रयास करें।');
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'रिपोर्ट विश्लेषण के दौरान समस्या आई। कृपया पुनः प्रयास करें।'
        );
      }
    } finally {
      setAnalyzing(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await onDeleteAnalysis(id);
      setConfirmDeleteId(null);
      if (activeReportId === id) {
        stopEmergencyBeep();
        setActiveReportId(null);
      }
    } catch {
      setErrorMsg('रिपोर्ट हटाने में त्रुटि हुई।');
    }
  };

  const isCriticalReport = isCriticalReportAnalysis(activeReport);

  return (
    <div className="space-y-8">
      {/* Page Title & Upload Section */}
      <section className="bg-white border border-[#E8E3DC] rounded-3xl p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-[#B91C1C]">
            <Sparkles className="w-4 h-4" />
            <span>AI रिपोर्ट विश्लेषक · सरल हिन्दी</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#1C1917]">
            PDF या फोटो हार्ट रिपोर्ट अपलोड और AI जाँच
          </h1>
          <p className="text-sm text-[#57534E] max-w-2xl leading-relaxed">
            अपनी ECG, Echo, लिपिड प्रोफाइल (Cholesterol) या स्वास्थ्य जांच की{' '}
            <span className="font-semibold text-[#1C1917]">PDF फ़ाइल</span> अपलोड करें या सीधे{' '}
            <span className="font-semibold text-[#1C1917]">कैमरे से रिपोर्ट की फोटो</span> खींचें।
            AI रिपोर्ट को पढ़कर सरल हिन्दी में बताएगा कि स्थिति अच्छी है या गंभीर ध्यान देने की
            ज़रूरत है।
          </p>
        </div>

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const dropped = e.dataTransfer.files?.[0] ?? null;
            handleSelectFile(dropped);
          }}
          className={`border-2 border-dashed rounded-2xl p-6 sm:p-8 text-center transition-colors ${
            isDragging
              ? 'border-[#B91C1C] bg-[#FEF2F2]/60'
              : 'border-[#DDD6CE] bg-[#FAF9F7]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,image/*"
            onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
            className="sr-only"
            id="pdf-image-report-upload"
          />

          <input
            ref={cameraFileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
            className="sr-only"
            id="native-camera-capture"
          />

          <div className="max-w-lg mx-auto space-y-4">
            {previewUrl ? (
              <div className="space-y-3">
                <div className="relative inline-block">
                  <img
                    src={previewUrl}
                    alt="अपलोड की गई रिपोर्ट का पूर्वावलोकन"
                    className="max-h-56 w-auto mx-auto rounded-2xl border border-[#E8E3DC] object-contain bg-white"
                  />
                  <button
                    type="button"
                    aria-label="चयनित फ़ाइल हटाएं"
                    onClick={clearSelectedFile}
                    className="absolute -top-2 -right-2 w-8 h-8 rounded-full bg-[#1C1917] text-white flex items-center justify-center shadow-sm hover:bg-[#DC2626] transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-0.5">
                  <p className="text-sm font-bold text-[#1C1917] break-all">
                    चयनित फोटो: {selectedFile?.name}
                  </p>
                  <p className="text-xs text-[#78716C] tabular-nums">
                    आकार: {Math.max(1, Math.round((selectedFile?.size || 0) / 1024))} KB · रिपोर्ट छवि
                  </p>
                </div>
              </div>
            ) : selectedFile ? (
              <div className="space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-white border border-[#E8E3DC] text-[#B91C1C] flex items-center justify-center mx-auto">
                  <FileText className="w-6 h-6" />
                </div>
                <div className="space-y-0.5">
                  <p className="text-sm font-bold text-[#1C1917] break-all">
                    चयनित फ़ाइल: {selectedFile.name}
                  </p>
                  <p className="text-xs text-[#78716C] tabular-nums">
                    आकार: {Math.max(1, Math.round(selectedFile.size / 1024))} KB · PDF दस्तावेज़
                  </p>
                </div>
              </div>
            ) : (
              <>
                <div className="w-12 h-12 rounded-2xl bg-white border border-[#E8E3DC] text-[#B91C1C] flex items-center justify-center mx-auto">
                  <FileUp className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#1C1917]">
                    PDF चुनें, गैलरी से फोटो अपलोड करें, या सीधे कैमरे से फोटो लें
                  </p>
                  <p className="text-xs text-[#78716C]">
                    समर्थित प्रारूप: PDF (.pdf), JPG, PNG, WebP (अधिकतम 10 MB)
                  </p>
                </div>
              </>
            )}

            <div className="flex flex-wrap items-center justify-center gap-3">
              <label
                htmlFor="pdf-image-report-upload"
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-[#E8E3DC] text-sm font-semibold text-[#1C1917] hover:bg-[#F3EFEA] transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap"
              >
                <ImageIcon className="w-4 h-4 text-[#57534E]" />
                <span>{selectedFile ? 'दूसरी फ़ाइल / फोटो चुनें' : 'PDF या फोटो चुनें'}</span>
              </label>

              <button
                type="button"
                onClick={startLiveCamera}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-[#E8E3DC] text-sm font-semibold text-[#1C1917] hover:bg-[#F3EFEA] transition-colors inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Camera className="w-4 h-4 text-[#B91C1C]" />
                <span>फोटो खींचें (कैमरा)</span>
              </button>

              {selectedFile && (
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={handleAnalyze}
                  className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#B91C1C] text-white text-sm font-bold hover:bg-[#991B1B] active:scale-[0.98] transition-all inline-flex items-center gap-2 disabled:opacity-60 whitespace-nowrap"
                >
                  {analyzing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>AI विश्लेषण जारी है...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>AI से रिपोर्ट की जाँच करें</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-2xl p-4 flex items-start gap-2.5 text-sm text-[#B91C1C]">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {/* Live Camera Capture Modal */}
      {cameraModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="रिपोर्ट की फोटो खींचें"
        >
          <div className="bg-white border border-[#E8E3DC] rounded-3xl max-w-lg w-full overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-[#E8E3DC] flex items-center justify-between">
              <h2 className="text-base font-bold text-[#1C1917]">रिपोर्ट की स्पष्ट फोटो लें</h2>
              <button
                type="button"
                onClick={closeCameraModal}
                aria-label="कैमरा बंद करें"
                className="min-h-[40px] min-w-[40px] rounded-xl text-[#57534E] hover:bg-[#F3EFEA] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {cameraError ? (
                <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-2xl p-4 space-y-3 text-sm text-[#B91C1C]">
                  <p>{cameraError}</p>
                  <label
                    htmlFor="native-camera-capture"
                    onClick={() => setCameraModalOpen(false)}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#1C1917] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>मोबाइल कैमरा / फ़ाइल से फोटो चुनें</span>
                  </label>
                </div>
              ) : capturedSnapshotUrl ? (
                <div className="space-y-4">
                  <img
                    src={capturedSnapshotUrl}
                    alt="खींची गई रिपोर्ट की फोटो"
                    className="w-full max-h-[360px] object-contain rounded-2xl bg-[#1C1917]"
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={startLiveCamera}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F3EFEA] text-[#1C1917] text-sm font-semibold inline-flex items-center justify-center gap-2"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>दोबारा लें</span>
                    </button>
                    <button
                      type="button"
                      onClick={confirmCapturedPhoto}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#B91C1C] text-white text-sm font-bold inline-flex items-center justify-center gap-2 hover:bg-[#991B1B]"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>इस फोटो का उपयोग करें</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="relative rounded-2xl overflow-hidden bg-[#1C1917] min-h-[260px] flex items-center justify-center">
                    {cameraLoading && (
                      <div className="absolute inset-0 flex items-center justify-center text-white text-sm gap-2">
                        <Loader2 className="w-5 h-5 animate-spin" />
                        <span>कैमरा शुरू हो रहा है...</span>
                      </div>
                    )}
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full max-h-[360px] object-cover"
                    />
                  </div>
                  <p className="text-xs text-[#57534E] text-center">
                    सुनिश्चित करें कि रिपोर्ट के अक्षर और नंबर अच्छी रोशनी में साफ दिख रहे हैं।
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label
                      htmlFor="native-camera-capture"
                      onClick={() => {
                        stopCameraStream();
                        setCameraModalOpen(false);
                      }}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F3EFEA] text-[#1C1917] text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <span>फ़ोन कैमरा ऐप खोलें</span>
                    </label>
                    <button
                      type="button"
                      disabled={cameraLoading}
                      onClick={captureFromVideo}
                      className="min-h-[48px] px-6 py-2.5 rounded-xl bg-[#B91C1C] text-white text-sm font-bold hover:bg-[#991B1B] inline-flex items-center gap-2 disabled:opacity-60"
                    >
                      <Camera className="w-4 h-4" />
                      <span>फोटो खींचें</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Prominent Written EMERGENCY Alert Banner when critical condition is detected */}
      {isCriticalReport && !criticalAlertDismissed && (
        <div
          role="alert"
          aria-live="assertive"
          className="bg-[#DC2626] text-white border border-[#991B1B] rounded-3xl p-6 sm:p-7 space-y-4 shadow-md"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-6 h-6 shrink-0" />
                <span className="font-display text-lg sm:text-xl font-bold tracking-wide">
                  EMERGENCY · आपातकालीन स्वास्थ्य चेतावनी
                </span>
              </div>
              <p className="text-sm sm:text-base text-white/95 leading-relaxed max-w-3xl">
                आपकी रिपोर्ट में गंभीर या उच्च जोखिम वाले संकेत पाए गए हैं। कृपया बिना देरी किए तुरंत
                नजदीकी डॉक्टर से मिलें या आपातकालीन सेवा <strong>112</strong> पर कॉल करें।
              </p>
            </div>

            <button
              type="button"
              aria-label="चेतावनी संदेश बंद करें"
              onClick={() => {
                stopEmergencyBeep();
                setCriticalAlertDismissed(true);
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
                <span>अलर्ट बीप सुनें</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Active AI Report Result + History Selector */}
      {activeReport ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Main Report Analysis Panel */}
          <div className="lg:col-span-8 space-y-6">
            {/* Condition Banner */}
            <div
              className={`border rounded-3xl p-6 space-y-3 ${
                CONDITION_META[activeReport.overallCondition]?.containerClass ??
                CONDITION_META.attention.containerClass
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-[#57534E]">
                  {activeReport.fileName} · {activeReport.fileSizeKb} KB ·{' '}
                  {formatHindiDateTime(activeReport.analyzedAt)}
                </p>
              </div>

              <h2 className="text-xl font-bold text-[#1C1917]">{activeReport.reportTitle}</h2>

              <p
                className={`text-sm font-bold flex items-center gap-2 ${
                  CONDITION_META[activeReport.overallCondition]?.textClass ??
                  CONDITION_META.attention.textClass
                }`}
              >
                {activeReport.overallCondition === 'good' ? (
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                ) : (
                  <ShieldAlert className="w-5 h-5 shrink-0" />
                )}
                <span>{CONDITION_META[activeReport.overallCondition]?.title}</span>
              </p>

              <p className="text-sm font-semibold text-[#1C1917]">
                {activeReport.conditionHeadline}
              </p>
              <p className="text-sm text-[#44403C] leading-relaxed">{activeReport.summaryHindi}</p>

              {isCriticalReport && (
                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      stopEmergencyBeep();
                      onNavigateEmergency();
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#DC2626] text-white text-xs font-bold hover:bg-[#B91C1C] transition-colors inline-flex items-center gap-2"
                  >
                    <ShieldAlert className="w-4 h-4" />
                    <span>112 आपातकालीन सहायता और परिवार संपर्क देखें</span>
                  </button>

                  {criticalAlertDismissed && (
                    <button
                      type="button"
                      onClick={() => setCriticalAlertDismissed(false)}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-white border border-[#FECACA] text-[#B91C1C] text-xs font-semibold hover:bg-[#FEF2F2]"
                    >
                      EMERGENCY चेतावनी फिर दिखाएं
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Good vs Concerning Points */}
            {(activeReport.goodPoints.length > 0 || activeReport.concernPoints.length > 0) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-white border border-[#E8E3DC] rounded-3xl p-5 space-y-3">
                  <h3 className="text-base font-bold text-[#0F766E] flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>अच्छी / सामान्य बातें (Good)</span>
                  </h3>
                  {activeReport.goodPoints.length > 0 ? (
                    <ul className="space-y-2 text-sm text-[#44403C]">
                      {activeReport.goodPoints.map((pt, i) => (
                        <li key={i} className="leading-relaxed">
                          • {pt}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-[#78716C]">कोई विशेष सामान्य बिंदु दर्ज नहीं हुआ।</p>
                  )}
                </div>

                <div className="bg-white border border-[#E8E3DC] rounded-3xl p-5 space-y-3">
                  <h3 className="text-base font-bold text-[#B91C1C] flex items-center gap-2">
                    <AlertCircle className="w-4 h-4" />
                    <span>ध्यान देने योग्य बातें (Attention)</span>
                  </h3>
                  {activeReport.concernPoints.length > 0 ? (
                    <ul className="space-y-2 text-sm text-[#44403C]">
                      {activeReport.concernPoints.map((pt, i) => (
                        <li key={i} className="leading-relaxed">
                          • {pt}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-[#78716C]">
                      रिपोर्ट में कोई गंभीर असामान्य बिंदु नहीं दिखा।
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Extracted Parameters Table */}
            {activeReport.findings.length > 0 && (
              <div className="bg-white border border-[#E8E3DC] rounded-3xl p-6 space-y-4">
                <h3 className="text-base font-bold text-[#1C1917]">
                  रिपोर्ट के मुख्य जांच मान (Parameters)
                </h3>
                <div className="divide-y divide-[#E8E3DC]">
                  {activeReport.findings.map((f, idx) => {
                    const statusMeta = FINDING_STATUS_META[f.status] ?? FINDING_STATUS_META.borderline;
                    return (
                      <div key={idx} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-sm font-bold text-[#1C1917]">
                            {f.parameterName}
                          </span>
                          <div className="flex items-baseline gap-3">
                            <span className="text-sm font-bold font-mono-num text-[#1C1917]">
                              {f.observedValue}
                            </span>
                            <span className={`text-xs font-bold ${statusMeta.textClass}`}>
                              {statusMeta.label}
                            </span>
                          </div>
                        </div>
                        <p className="text-xs text-[#78716C] tabular-nums">
                          सामान्य संदर्भ: {f.normalRange}
                        </p>
                        <p className="text-xs sm:text-sm text-[#57534E] leading-relaxed">
                          {f.explanation}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Healthy Guidance */}
            {activeReport.healthyGuidance.length > 0 && (
              <div className="bg-white border border-[#E8E3DC] rounded-3xl p-6 space-y-3">
                <h3 className="text-base font-bold text-[#1C1917] flex items-center gap-2">
                  <HeartHandshake className="w-5 h-5 text-[#0F766E]" />
                  <span>स्वस्थ रहने के लिए सुझाव (Healthy Guidance)</span>
                </h3>
                <ul className="space-y-2.5 text-sm text-[#44403C]">
                  {activeReport.healthyGuidance.map((tip, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {idx + 1}. {tip}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Questions for Doctor */}
            {activeReport.doctorQuestions.length > 0 && (
              <div className="bg-white border border-[#E8E3DC] rounded-3xl p-6 space-y-3">
                <h3 className="text-base font-bold text-[#1C1917] flex items-center gap-2">
                  <HelpCircle className="w-5 h-5 text-[#57534E]" />
                  <span>डॉक्टर से मिलने पर ये प्रश्न पूछ सकते हैं</span>
                </h3>
                <ul className="space-y-2 text-sm text-[#57534E]">
                  {activeReport.doctorQuestions.map((q, idx) => (
                    <li key={idx} className="leading-relaxed">
                      • {q}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="text-xs text-[#78716C] leading-relaxed px-1">
              अस्वीकरण: यह AI विश्लेषण केवल रिपोर्ट को सरल भाषा में समझने और शैक्षिक स्वास्थ्य
              मार्गदर्शन के लिए है। कृपया किसी भी दवा या उपचार का निर्णय लेने से पहले अपने डॉक्टर से
              अवश्य परामर्श लें।
            </p>
          </div>

          {/* Saved Report Analyses List */}
          <aside className="lg:col-span-4 bg-white border border-[#E8E3DC] rounded-3xl p-5 space-y-4">
            <div className="flex items-baseline justify-between">
              <h3 className="text-base font-bold text-[#1C1917]">पिछली जाँची गई रिपोर्ट</h3>
              <span className="text-xs text-[#78716C] tabular-nums">
                {reportAnalyses.length} रिपोर्ट
              </span>
            </div>

            <div className="divide-y divide-[#E8E3DC]">
              {reportAnalyses.map((item) => {
                const selected = item.id === activeReport.id;
                const isConfirming = confirmDeleteId === item.id;
                return (
                  <div key={item.id} className="py-3 first:pt-0 last:pb-0 space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        stopEmergencyBeep();
                        setCriticalAlertDismissed(false);
                        setActiveReportId(item.id);
                      }}
                      className={`w-full text-left p-3 rounded-2xl transition-colors ${
                        selected
                          ? 'bg-[#F3EFEA] border border-[#DDD6CE]'
                          : 'hover:bg-[#FAF9F7]'
                      }`}
                    >
                      <p className="text-sm font-bold text-[#1C1917] truncate">
                        {item.reportTitle}
                      </p>
                      <p className="text-xs text-[#78716C] truncate mt-0.5">
                        {item.fileName} · {formatHindiDateTime(item.analyzedAt)}
                      </p>
                      {isCriticalReportAnalysis(item) && (
                        <p className="text-[11px] font-bold text-[#B91C1C] mt-1">
                          EMERGENCY · गंभीर समीक्षा आवश्यक
                        </p>
                      )}
                    </button>

                    <div className="flex items-center justify-end gap-2 px-1">
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#DC2626] text-white text-xs font-semibold"
                          >
                            हटाएं
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#F3EFEA] text-[#1C1917] text-xs font-semibold"
                          >
                            रद्द
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          className="text-xs text-[#78716C] hover:text-[#DC2626] inline-flex items-center gap-1 py-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>हटाएं</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        </div>
      ) : (
        <div className="bg-white border border-[#E8E3DC] rounded-3xl p-8 text-center space-y-2">
          <p className="text-base font-semibold text-[#1C1917]">
            अभी कोई PDF या फोटो रिपोर्ट अपलोड नहीं की गई है
          </p>
          <p className="text-sm text-[#57534E] max-w-lg mx-auto">
            ऊपर दिए गए बॉक्स में अपनी हृदय या रक्त जांच की PDF चुनें या कैमरे से फोटो खींचें ताकि AI
            आपके मानों का विश्लेषण करके अच्छे/सावधानी वाले बिंदु और स्वस्थ रहने के उपाय बता सके।
          </p>
        </div>
      )}
    </div>
  );
};
