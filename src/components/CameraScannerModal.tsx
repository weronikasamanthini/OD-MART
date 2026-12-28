import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Camera, X } from 'lucide-react';

interface CameraScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScan: (barcode: string) => void;
}

const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.CODABAR,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.RSS_14,
  Html5QrcodeSupportedFormats.RSS_EXPANDED,
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.DATA_MATRIX,
  Html5QrcodeSupportedFormats.PDF_417,
];

export const CameraScannerModal: React.FC<CameraScannerModalProps> = ({
  isOpen,
  onClose,
  onScan,
}) => {
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [continuousMode, setContinuousMode] = useState<boolean>(false);

  const html5QrCodeRef = useRef<Html5Qrcode | null>(null);
  const stopPromiseRef = useRef<Promise<void>>(Promise.resolve());
  const sessionCounterRef = useRef<number>(0);
  const isOpenRef = useRef<boolean>(isOpen);
  isOpenRef.current = isOpen;

  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const continuousModeRef = useRef(continuousMode);
  continuousModeRef.current = continuousMode;

  const lastDecodedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const hasClosedForScanRef = useRef(false);
  const isRestartingRef = useRef(false);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const scannerContainerId = 'interactive-camera-scanner';

  const captureActiveStream = () => {
    try {
      const container = document.getElementById(scannerContainerId);
      const video = container?.querySelector('video') as HTMLVideoElement | null;
      if (video && video.srcObject) {
        activeStreamRef.current = video.srcObject as MediaStream;
      }
    } catch {
      // ignore
    }
  };

  const forceReleaseVideoTracks = () => {
    try {
      if (activeStreamRef.current) {
        activeStreamRef.current.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            // ignore
          }
        });
        activeStreamRef.current = null;
      }
      const container = document.getElementById(scannerContainerId);
      if (container) {
        const videos = container.querySelectorAll('video');
        videos.forEach((video) => {
          const stream = video.srcObject as MediaStream | null;
          if (stream) {
            stream.getTracks().forEach((track) => {
              try {
                track.stop();
              } catch {
                // ignore
              }
            });
            video.srcObject = null;
          }
        });
      }
    } catch {
      // ignore
    }
  };

  const stopScanner = async (): Promise<void> => {
    const runStop = async () => {
      const instance = html5QrCodeRef.current;
      html5QrCodeRef.current = null;
      if (instance) {
        try {
          if (instance.isScanning) {
            await instance.stop();
          }
        } catch {
          // ignore stop transition errors
        }
        try {
          instance.clear();
        } catch {
          // ignore clear errors
        }
      }
      forceReleaseVideoTracks();
    };

    const nextStop = stopPromiseRef.current.then(runStop, runStop);
    stopPromiseRef.current = nextStop;
    await nextStop;
  };

  const startScanner = async (sessionId: number, retryAttempt = 0): Promise<void> => {
    if (!isOpenRef.current || sessionId !== sessionCounterRef.current) return;

    try {
      await stopScanner();
      if (!isOpenRef.current || sessionId !== sessionCounterRef.current) return;

      // Give mobile camera hardware a brief moment to release after a previous scan
      if (retryAttempt > 0) {
        await new Promise((res) => setTimeout(res, 300));
      } else {
        await new Promise((res) => setTimeout(res, 120));
      }
      if (!isOpenRef.current || sessionId !== sessionCounterRef.current) return;

      const containerEl = document.getElementById(scannerContainerId);
      if (!containerEl) return;

      setErrorMsg('');

      const html5QrCode = new Html5Qrcode(scannerContainerId, {
        formatsToSupport: SUPPORTED_FORMATS,
        verbose: false,
      });
      html5QrCodeRef.current = html5QrCode;

      const qrConfig = {
        fps: 15,
        qrbox: { width: 280, height: 180 },
        aspectRatio: 1.0,
      };

      const onDecodeSuccess = (decodedText: string) => {
        const now = Date.now();
        if (hasClosedForScanRef.current && !continuousModeRef.current) {
          return;
        }
        if (
          lastDecodedRef.current.code === decodedText &&
          now - lastDecodedRef.current.at < 1200
        ) {
          return;
        }
        lastDecodedRef.current = { code: decodedText, at: now };
        onScanRef.current(decodedText);
        if (!continuousModeRef.current) {
          hasClosedForScanRef.current = true;
          captureActiveStream();
          stopScanner().catch(() => {});
          onCloseRef.current();
        }
      };

      const onDecodeFailure = () => {
        // ignore per-frame decode misses
      };

      let started = false;
      try {
        await html5QrCode.start(
          { facingMode: 'environment' },
          qrConfig,
          onDecodeSuccess,
          onDecodeFailure
        );
        started = true;
        captureActiveStream();
      } catch (envErr) {
        if (!isOpenRef.current || sessionId !== sessionCounterRef.current) {
          try {
            if (html5QrCode.isScanning) await html5QrCode.stop();
            html5QrCode.clear();
          } catch {}
          forceReleaseVideoTracks();
          return;
        }

        // Check if permission was explicitly denied
        const errText = envErr instanceof Error ? envErr.message : String(envErr);
        const isPermDenied = /NotAllowedError|Permission denied|PermissionDismissed/i.test(errText);
        if (isPermDenied) {
          throw envErr;
        }

        // Fallback: try enumerated camera device (prefer rear/back camera, else first webcam)
        try {
          const devices = await Html5Qrcode.getCameras();
          if (!isOpenRef.current || sessionId !== sessionCounterRef.current) return;
          if (devices && devices.length > 0) {
            const backCam = devices.find((c) =>
              /back|rear|environment/i.test(c.label || '')
            );
            const chosenId = backCam ? backCam.id : devices[0].id;
            await html5QrCode.start(chosenId, qrConfig, onDecodeSuccess, onDecodeFailure);
            started = true;
            captureActiveStream();
          } else {
            throw envErr;
          }
        } catch (fallbackErr) {
          throw fallbackErr;
        }
      }

      if (started && (!isOpenRef.current || sessionId !== sessionCounterRef.current)) {
        await stopScanner();
      }
    } catch (err: unknown) {
      if (!isOpenRef.current || sessionId !== sessionCounterRef.current) return;

      const msg = err instanceof Error ? err.message : String(err);
      const isPermDenied = /NotAllowedError|Permission denied|PermissionDismissed/i.test(msg);

      // Silently auto-retry on transient mobile camera lock / transition errors
      if (!isPermDenied && retryAttempt < 4) {
        forceReleaseVideoTracks();
        startScanner(sessionId, retryAttempt + 1);
        return;
      }

      if (isPermDenied) {
        setErrorMsg('කරුණාකර කැමරා අවසරය (Camera Permission) ලබා දෙන්න.');
      }
    }
  };

  useEffect(() => {
    const mySession = ++sessionCounterRef.current;

    if (!isOpen) {
      hasClosedForScanRef.current = false;
      setErrorMsg('');
      stopScanner();
      return;
    }

    hasClosedForScanRef.current = false;
    setErrorMsg('');
    startScanner(mySession, 0);

    // Auto-refresh watchdog: if camera stream drops, stalls, or pauses while open, silently restart it
    const watchdog = window.setInterval(() => {
      if (!isOpenRef.current || isRestartingRef.current) return;
      const container = document.getElementById(scannerContainerId);
      const video = container?.querySelector('video') as HTMLVideoElement | null;
      if (!video) return;
      const stream = video.srcObject as MediaStream | null;
      const tracks = stream?.getVideoTracks() || [];
      const hasLiveTrack = tracks.some((t) => t.readyState === 'live' && t.enabled);
      if (tracks.length === 0 || !hasLiveTrack || video.ended) {
        isRestartingRef.current = true;
        const nextSession = ++sessionCounterRef.current;
        startScanner(nextSession, 0).finally(() => {
          isRestartingRef.current = false;
        });
      }
    }, 2500);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && isOpenRef.current && !isRestartingRef.current) {
        const container = document.getElementById(scannerContainerId);
        const video = container?.querySelector('video') as HTMLVideoElement | null;
        const stream = video?.srcObject as MediaStream | null;
        const hasLiveTrack = (stream?.getVideoTracks() || []).some((t) => t.readyState === 'live');
        if (!video || !hasLiveTrack || video.paused || video.ended) {
          isRestartingRef.current = true;
          const nextSession = ++sessionCounterRef.current;
          startScanner(nextSession, 0).finally(() => {
            isRestartingRef.current = false;
          });
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      sessionCounterRef.current++;
      window.clearInterval(watchdog);
      document.removeEventListener('visibilitychange', handleVisibility);
      stopScanner();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      id="camera-scanner-modal"
      className="fixed inset-0 z-[95] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
    >
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-slate-950/60">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-semibold text-slate-100 text-base">කැමරා බාර්කෝඩ් ස්කෑනරය</h3>
              <p className="text-xs text-slate-400">Barcode Camera Scanner (Phone / PC)</p>
            </div>
          </div>
          <button
            id="close-camera-scanner-btn"
            type="button"
            onClick={() => {
              stopScanner().catch(() => {});
              onClose();
            }}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scanner Viewport */}
        <div className="relative p-4 bg-black flex flex-col items-center justify-center min-h-[300px]">
          <div
            id={scannerContainerId}
            className="w-full max-w-sm rounded-xl overflow-hidden shadow-inner border border-slate-800"
          ></div>

          {errorMsg && (
            <div className="mt-3 p-3 bg-rose-950/80 border border-rose-800 rounded-lg text-rose-200 text-xs text-center">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Controls */}
        <div className="p-4 bg-slate-950 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={continuousMode}
              onChange={(e) => setContinuousMode(e.target.checked)}
              className="w-4 h-4 rounded text-emerald-500 bg-slate-800 border-slate-700 focus:ring-emerald-500"
            />
            <span>නොකඩවා ස්කෑන් කරන්න (Continuous Scan)</span>
          </label>
        </div>
      </div>
    </div>
  );
};
