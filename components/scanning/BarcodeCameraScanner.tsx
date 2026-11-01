"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MutableRefObject,
} from "react";
import { BTN_GHOST, BTN_PRIMARY } from "@/lib/ui/app-shell-styles";
import { createScanDeduper } from "@/lib/scanning/scan-session";

type Props = {
  open: boolean;
  onDetected: (value: string) => void;
  onClose: () => void;
};

type CameraState =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "live" }
  | { kind: "denied"; message: string }
  | { kind: "unsupported"; message: string }
  | { kind: "error"; message: string };

const SCAN_INTERVAL_MS = 320;
const MAX_DETECT_WIDTH = 720;

/**
 * Client-only camera barcode decoder. Images never leave the device.
 * Uses `barcode-detector` (ZXing-C++ WASM) — not exclusive reliance on
 * native BarcodeDetector, which lacks uniform browser support.
 */
export function BarcodeCameraScanner({ open, onDetected, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const detectorRef = useRef<{
    detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue: string }>>;
  } | null>(null);
  const dedupeRef = useRef(createScanDeduper(1500));
  const detectingRef = useRef(false);
  const onDetectedRef = useRef(onDetected);
  const [state, setState] = useState<CameraState>({ kind: "idle" });
  const [manual, setManual] = useState("");

  onDetectedRef.current = onDetected;

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    dedupeRef.current = createScanDeduper(1500);
    detectingRef.current = false;

    async function start() {
      setState({ kind: "starting" });
      if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setState({
          kind: "unsupported",
          message: "This browser cannot access a camera. Enter the barcode manually.",
        });
        return;
      }

      if (!window.isSecureContext) {
        setState({
          kind: "unsupported",
          message:
            "Camera scanning needs a secure (HTTPS) page. Enter the barcode manually.",
        });
        return;
      }

      try {
        const { BarcodeDetector, prepareZXingModule } = await import(
          "barcode-detector/ponyfill"
        );
        // Prefetch + compile WASM before the first detect (major cold-start cost).
        await prepareZXingModule({ fireImmediately: true });
        if (cancelled) return;
        detectorRef.current = new BarcodeDetector({
          formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39"],
        });
      } catch {
        if (!cancelled) {
          setState({
            kind: "unsupported",
            message:
              "Barcode decoding failed to load (WASM). Check network access or enter the code manually.",
          });
        }
        return;
      }

      try {
        // Prefer rear camera; fall back to any camera if environment is unavailable
        // (common on some Android browsers / desktops).
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              facingMode: { ideal: "environment" },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: true,
          });
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.setAttribute("playsinline", "true");
          video.setAttribute("webkit-playsinline", "true");
          video.muted = true;
          video.srcObject = stream;
          await video.play();
        }
        setState({ kind: "live" });

        const tick = async () => {
          if (cancelled) return;
          const videoEl = videoRef.current;
          const detector = detectorRef.current;
          if (
            videoEl &&
            detector &&
            !detectingRef.current &&
            videoEl.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
            videoEl.videoWidth > 0
          ) {
            detectingRef.current = true;
            try {
              const source = frameForDetect(videoEl, canvasRef);
              const codes = await detector.detect(source);
              const raw = codes[0]?.rawValue?.trim();
              if (raw && dedupeRef.current(raw)) {
                onDetectedRef.current(raw);
              }
            } catch {
              // Frame decode / WASM transient failures — keep scanning.
            } finally {
              detectingRef.current = false;
            }
          }
          if (!cancelled) {
            timerRef.current = window.setTimeout(() => {
              void tick();
            }, SCAN_INTERVAL_MS);
          }
        };
        void tick();
      } catch (err) {
        const name = err instanceof DOMException ? err.name : "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          setState({
            kind: "denied",
            message:
              "Camera permission was denied. Allow camera access in the browser site settings, then try again — or enter the barcode manually.",
          });
        } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          setState({
            kind: "error",
            message: "No camera was found on this device.",
          });
        } else if (name === "NotReadableError" || name === "TrackStartError") {
          setState({
            kind: "error",
            message:
              "The camera is in use by another app. Close it and try again, or enter the barcode manually.",
          });
        } else {
          setState({
            kind: "error",
            message: "Could not start the camera. Try again or enter the barcode manually.",
          });
        }
      }
    }

    void start();

    return () => {
      cancelled = true;
      if (timerRef.current != null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      detectorRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      setState({ kind: "idle" });
    };
    // Intentionally only re-run when `open` changes. Parent inline onDetected
    // callbacks must not tear down the camera mid-scan (breaks Android badly).
  }, [open]);

  if (!open) return null;

  function submitManual(e: FormEvent) {
    e.preventDefault();
    const v = manual.trim();
    if (!v) return;
    if (!dedupeRef.current(v)) return;
    onDetectedRef.current(v);
    setManual("");
  }

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/80 p-4 text-white"
      role="dialog"
      aria-modal="true"
      aria-label="Scan barcode"
    >
      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Scan barcode</h2>
          <button type="button" className={BTN_GHOST} onClick={onClose}>
            Close
          </button>
        </div>

        <div className="relative aspect-[3/4] overflow-hidden rounded-sm bg-black sm:aspect-video">
          <video
            ref={videoRef}
            className="h-full w-full object-cover"
            playsInline
            muted
            autoPlay
          />
          {state.kind !== "live" ? (
            <div className="absolute inset-0 flex items-center justify-center bg-black/70 p-4 text-center text-sm">
              {state.kind === "starting"
                ? "Starting camera and barcode engine…"
                : state.kind === "idle"
                  ? null
                  : "message" in state
                    ? state.message
                    : null}
            </div>
          ) : null}
        </div>

        <p className="text-xs text-white/70">
          Point the rear camera at a product barcode. First open may take a few
          seconds while the decoder loads. Decoding stays on this device —
          nothing is uploaded.
        </p>

        <form onSubmit={submitManual} className="flex gap-2">
          <input
            className="min-w-0 flex-1 rounded-sm border border-white/20 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-white/40"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            placeholder="Or type barcode manually"
            inputMode="text"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
          />
          <button type="submit" className={BTN_PRIMARY}>
            Use
          </button>
        </form>
      </div>
    </div>
  );
}

/** Downscale video frames before WASM decode — critical on mobile CPUs. */
function frameForDetect(
  video: HTMLVideoElement,
  canvasRef: MutableRefObject<HTMLCanvasElement | null>,
): CanvasImageSource {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (vw <= MAX_DETECT_WIDTH) return video;

  if (!canvasRef.current) {
    canvasRef.current = document.createElement("canvas");
  }
  const canvas = canvasRef.current;
  const scale = MAX_DETECT_WIDTH / vw;
  const tw = Math.round(vw * scale);
  const th = Math.round(vh * scale);
  if (canvas.width !== tw || canvas.height !== th) {
    canvas.width = tw;
    canvas.height = th;
  }
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return video;
  ctx.drawImage(video, 0, 0, tw, th);
  return canvas;
}
