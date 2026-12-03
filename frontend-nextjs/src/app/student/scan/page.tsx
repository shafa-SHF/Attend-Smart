"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import type { Html5Qrcode as Html5QrcodeInstance } from "html5-qrcode";
import { attendanceApi, sessionsApi } from "@/lib/api";

interface ActiveClass {
  id: string;
  subjectId?: string;
  courseCode?: string;
  courseName: string;
  floor?: string;
  room?: string;
}

interface CameraOption {
  id: string;
  label: string;
}

/** DOM id of the permanent container html5-qrcode renders its <video> into. */
const SCANNER_ELEMENT_ID = "qr-scanner-container";
/** localStorage key remembering the camera the student picked last time. */
const CAMERA_PREF_KEY = "attendsmart.preferredCameraId";
/** Html5QrcodeScannerState values (SCANNING / PAUSED) — both need stop(). */
const SCANNER_STATE_SCANNING = 2;
const SCANNER_STATE_PAUSED = 3;

const INVALID_QR_MESSAGE =
  "Invalid QR Code or you are not enrolled in this class session. Scan an active QR from your enrolled class.";

const INSECURE_CONTEXT_MESSAGE =
  "Camera access needs a secure page. Open the app at http://localhost:3000 (or over HTTPS), or upload a QR image instead.";

// ── Camera helpers ──────────────────────────────────────────────────────────

/** Video inputs only. Device IDs are empty until permission is granted. */
function toCameraOptions(devices: MediaDeviceInfo[]): CameraOption[] {
  return devices
    .filter((d) => d.kind === "videoinput" && d.deviceId)
    .map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}` }));
}

/** Saved preference → rear camera (phones) → first camera (laptop webcam). */
function pickDefaultCamera(cameras: CameraOption[]): string | null {
  if (cameras.length === 0) return null;
  const saved = localStorage.getItem(CAMERA_PREF_KEY);
  if (saved && cameras.some((c) => c.id === saved)) return saved;
  const rear = cameras.find((c) => /back|rear|environment/i.test(c.label));
  return (rear ?? cameras[0]).id;
}

/**
 * html5-qrcode rejects with plain strings (e.g. "Error getting userMedia,
 * error = NotReadableError: Could not start video source"), while
 * getUserMedia rejects with DOMExceptions. Normalise both to searchable text.
 */
function errorText(err: unknown): { name: string; message: string } {
  if (typeof err === "string") return { name: "", message: err };
  if (typeof err === "object" && err !== null) {
    const e = err as { name?: unknown; message?: unknown };
    return { name: String(e.name ?? ""), message: String(e.message ?? "") };
  }
  return { name: "", message: "" };
}

function isPermissionError(err: unknown): boolean {
  const { name, message } = errorText(err);
  return /NotAllowed|Permission|denied/i.test(`${name} ${message}`);
}

function describeCameraError(err: unknown): string {
  const { name, message } = errorText(err);
  const text = `${name} ${message}`;

  if (isPermissionError(err)) {
    return "Camera permission was denied. Click the camera icon in your browser's address bar, choose \"Allow\", then try again — or upload a QR image instead.";
  }
  if (/NotFoundError|DevicesNotFound|Requested device not found/i.test(text)) {
    return "No camera was found on this device. Connect a webcam, or upload a QR image instead.";
  }
  if (/NotReadable|TrackStart|Could not start video source/i.test(text)) {
    return "Your camera is being used by another app (e.g. Zoom, Teams, or another browser tab). Close it and try again, or upload a QR image instead.";
  }
  if (/Overconstrained/i.test(text)) {
    return "The selected camera doesn't support the required settings. Pick a different camera and try again.";
  }
  if (/not supported|insecure/i.test(text)) {
    return INSECURE_CONTEXT_MESSAGE;
  }
  return message
    ? `Could not start the camera: ${message}`
    : "Could not start the camera. Try again, or upload a QR image instead.";
}

/**
 * Explicitly triggers the browser permission prompt, then lists cameras
 * (labels/IDs are only exposed after permission is granted).
 */
async function requestCameraAccess(preferredId: string | null): Promise<CameraOption[]> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    // Non-exact deviceId: falls back to any camera if the saved one is gone.
    video: preferredId ? { deviceId: preferredId } : true,
  });
  // Release immediately — many Windows webcams can only be opened by one
  // stream at a time, and html5-qrcode opens its own stream next.
  stream.getTracks().forEach((track) => track.stop());
  return toCameraOptions(await navigator.mediaDevices.enumerateDevices());
}

export default function QRScanPage() {
  const router = useRouter();

  // ── Active enrolled sessions ──────────────────────────────────────────────
  const [activeSessions, setActiveSessions] = useState<ActiveClass[]>([]);
  const [loadingSession, setLoadingSession] = useState(true);
  const [verifyingQr, setVerifyingQr] = useState(false);

  // ── Camera lifecycle ──────────────────────────────────────────────────────
  // Camera is COMPLETELY OFF by default. It only starts when the user clicks
  // "Start QR Scan". Nothing here touches getUserMedia on page load.
  const [isScanning, setIsScanning] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [requestingPermission, setRequestingPermission] = useState(false);
  const [cameras, setCameras] = useState<CameraOption[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  // Hard references — never lost between renders
  const scannerRef   = useRef<Html5QrcodeInstance | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // All camera start/stop work runs through this promise chain, one task at a
  // time. A new start therefore always waits until the previous scanner has
  // fully released the webcam — this is what makes React strict-mode double
  // mounting and camera switching safe.
  const cameraQueueRef = useRef<Promise<void>>(Promise.resolve());
  // Bumped on every start/stop; an in-flight start whose generation is stale
  // knows it was cancelled and releases the camera instead of using it.
  const startGenerationRef = useRef(0);
  // Prevents html5-qrcode from firing the success handler several times for
  // the same QR code before the camera has stopped.
  const decodeHandledRef = useRef(false);

  // ── Scan result state ─────────────────────────────────────────────────────
  const [scanState, setScanState] = useState<"IDLE" | "SCANNING" | "SUCCESS" | "ERROR">("IDLE");
  const [scanError, setScanError]   = useState("");
  const [scannedCourse, setScannedCourse] = useState("");

  // ── Toast popup ───────────────────────────────────────────────────────────
  const [toast, setToast] = useState("");
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(""), 4000);
  }, []);

  // ── Fetch active enrolled sessions on mount (no camera involvement) ───────
  useEffect(() => {
    sessionsApi
      .listActive()
      .then((sessions) => {
        setActiveSessions(sessions);
      })
      .catch(console.error)
      .finally(() => setLoadingSession(false));
  }, []);

  // ── Pre-fill the camera selector for returning users ──────────────────────
  // enumerateDevices() never prompts and never opens the camera. Labels are
  // only present if permission was granted earlier, so first-time visitors
  // see the selector after pressing "Start QR Scan" instead.
  useEffect(() => {
    let alive = true;
    navigator.mediaDevices?.enumerateDevices?.()
      .then((devices) => {
        if (!alive) return;
        const hasPermission = devices.some((d) => d.kind === "videoinput" && d.label);
        if (!hasPermission) return;
        const found = toCameraOptions(devices);
        setCameras(found);
        setSelectedCameraId((prev) => prev ?? pickDefaultCamera(found));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const enqueueCameraTask = useCallback((task: () => Promise<void>) => {
    cameraQueueRef.current = cameraQueueRef.current.then(task).catch((err) => {
      console.warn("[QR scanner] camera task failed:", err);
    });
  }, []);

  // Stops the running scanner (if any) and guarantees the webcam light turns off.
  // Only ever run through enqueueCameraTask so it never races a start().
  const stopScannerTask = useCallback(async () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;

    if (scanner) {
      try {
        const state = Number(scanner.getState());
        if (state === SCANNER_STATE_SCANNING || state === SCANNER_STATE_PAUSED) {
          await scanner.stop();
        }
      } catch (_) { /* already stopped */ }
      try { scanner.clear(); } catch (_) {}
    }

    // Belt-and-suspenders: stop any video-element tracks still in the container
    containerRef.current?.querySelectorAll("video").forEach((video) => {
      const s = video.srcObject as MediaStream | null;
      if (s) { s.getTracks().forEach((t) => t.stop()); video.srcObject = null; }
    });
  }, []);

  // ── stopCamera — the SINGLE entry point for camera teardown ───────────────
  // Called on: QR success, QR error, manual "Stop" button, navigation back,
  // and file upload.
  const stopCamera = useCallback(() => {
    startGenerationRef.current += 1; // cancel any start still in flight
    enqueueCameraTask(stopScannerTask);
    setCameraReady(false);
    setIsScanning(false);
  }, [enqueueCameraTask, stopScannerTask]);

  // ── QR decoded handler ────────────────────────────────────────────────────
  // Immediately verifies the scanned rotating QR payload with the backend and
  // stores the short-lived HMAC-signed qrVerificationToken for /student/verify.
  const handleQrDecoded = useCallback(
    async (decodedText: string) => {
      const normalized = decodedText.trim();
      if (!normalized) {
        decodeHandledRef.current = false;
        return;
      }

      setVerifyingQr(true);
      try {
        const verified = await attendanceApi.verifyQr(normalized);

        localStorage.setItem("qrVerificationToken", verified.qrVerificationToken);
        localStorage.setItem("qrVerificationExpiresAt", verified.expiresAt);
        localStorage.setItem("activeSessionId", verified.sessionId);
        localStorage.setItem("sessionCourseName", verified.courseName || "Class Session");
        localStorage.removeItem("scannedPayload");
        // Persist floor + room returned by server so /student/verify can forward them to checkIn
        if (verified.floor) localStorage.setItem("sessionFloor", verified.floor);
        if (verified.room)  localStorage.setItem("sessionRoom",  verified.room);
        setScannedCourse(verified.courseName || "Class Session");

        // Auto-close camera immediately on successful verification
        stopCamera();
        setScanState("SUCCESS");

        // Advance to LOCATION and then IDENTITY dynamically via the Verify routing flow
        setTimeout(() => router.push("/student/verify"), 600);
      } catch (err: any) {
        showToast(err?.message || INVALID_QR_MESSAGE);
        setTimeout(() => { decodeHandledRef.current = false; }, 2500);
      } finally {
        setVerifyingQr(false);
      }
    },
    [stopCamera, router, showToast]
  );

  // The scanner callback is registered once per start; read the latest handler via a ref.
  const handleQrDecodedRef = useRef(handleQrDecoded);
  useEffect(() => { handleQrDecodedRef.current = handleQrDecoded; }, [handleQrDecoded]);

  // ── Camera start effect — gated strictly on isScanning ───────────────────
  // Does NOT run on page load because isScanning starts as false. Re-runs when
  // the student picks another camera while scanning (stop → start, in order).
  useEffect(() => {
    if (!isScanning) return; // ← guard: camera stays dead until user acts

    const generation = ++startGenerationRef.current;
    const isCurrent = () => generation === startGenerationRef.current;

    enqueueCameraTask(async () => {
      // Strict mode runs mount → cleanup → mount. The first start is already
      // stale by the time its turn comes, so it is skipped without opening the
      // camera at all.
      if (!isCurrent()) return;

      const { Html5Qrcode } = await import("html5-qrcode");
      if (!isCurrent() || !containerRef.current) return;

      // Safe to clear here: the queue guarantees no previous scanner is still
      // running or cleaning up its <video>/<canvas> children.
      containerRef.current.innerHTML = "";
      const scanner = new Html5Qrcode(SCANNER_ELEMENT_ID, { verbose: false });

      // 1. The camera chosen in the selector (exact deviceId).
      // 2. Any front/"user" camera — what laptop webcams report.
      // 3. Any rear camera.
      // Plain-string facingMode values are *non-exact* constraints, so the
      // browser still uses whatever camera exists instead of failing with
      // OverconstrainedError. ({ ideal: ... } objects are rejected outright by
      // html5-qrcode, which is what previously broke the scanner.)
      const candidates: Array<string | MediaTrackConstraints> = [];
      if (selectedCameraId) candidates.push(selectedCameraId);
      candidates.push({ facingMode: "user" }, { facingMode: "environment" });

      let started = false;
      let lastError: unknown = null;
      for (const candidate of candidates) {
        if (!isCurrent()) break;
        try {
          await scanner.start(
            candidate,
            // No qrbox / aspectRatio: scan the full frame (more forgiving when
            // holding a phone up to a laptop webcam) and accept the webcam's
            // native 16:9 or 4:3 feed. The page draws its own reticle.
            { fps: 10 },
            (decodedText: string) => {
              if (!isCurrent() || decodeHandledRef.current) return;
              decodeHandledRef.current = true;
              handleQrDecodedRef.current(decodedText);
            },
            () => { /* per-frame "no QR in view" — expected, ignore */ }
          );
          started = true;
          break;
        } catch (err) {
          lastError = err;
          if (isPermissionError(err)) break; // other cameras won't help
        }
      }

      if (started) {
        scannerRef.current = scanner;
        if (!isCurrent()) {
          // Cleanup ran while the camera was warming up — release it now.
          await stopScannerTask();
          return;
        }
        setCameraReady(true);
        return;
      }

      if (!isCurrent()) return;
      setScanError(describeCameraError(lastError));
      setScanState("ERROR");
      setIsScanning(false);
    });

    // Cleanup: fires when isScanning flips false, the camera changes, or on unmount.
    return () => {
      startGenerationRef.current += 1;
      enqueueCameraTask(stopScannerTask);
      setCameraReady(false);
    };
  }, [isScanning, selectedCameraId, enqueueCameraTask, stopScannerTask]);

  // ── Handlers ──────────────────────────────────────────────────────────────
  const handleStartScan = async () => {
    setScanError("");
    decodeHandledRef.current = false;

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setScanError(INSECURE_CONTEXT_MESSAGE);
      setScanState("ERROR");
      return;
    }

    setScanState("SCANNING");
    setRequestingPermission(true);
    try {
      const preferredId = selectedCameraId ?? localStorage.getItem(CAMERA_PREF_KEY);
      const found = await requestCameraAccess(preferredId);
      if (found.length === 0) {
        throw new DOMException("No camera found", "NotFoundError");
      }
      setCameras(found);
      setSelectedCameraId((prev) =>
        prev && found.some((c) => c.id === prev) ? prev : pickDefaultCamera(found)
      );
      setIsScanning(true); // ← this is the ONLY place camera activation is triggered
    } catch (err) {
      setScanError(describeCameraError(err));
      setScanState("ERROR");
    } finally {
      setRequestingPermission(false);
    }
  };

  const handleStopScan = () => {
    stopCamera();
    setScanState("IDLE");
  };

  const handleCameraChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const id = e.target.value;
    localStorage.setItem(CAMERA_PREF_KEY, id);
    setSelectedCameraId(id); // if scanning, the start effect restarts on the new camera
  };

  const openFilePicker = () => fileInputRef.current?.click();

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = ""; // reset so the same file can be selected again
    if (!file) return;

    // Camera and file scanning are mutually exclusive in html5-qrcode.
    if (isScanning) stopCamera();

    setScanError("");
    setUploading(true);
    decodeHandledRef.current = false;

    // Use a unique, separate container so file decoding never touches the
    // live-camera container or a previous invocation's leftover DOM.
    const tempDiv = document.createElement("div");
    tempDiv.id = `temp-qr-container-${Date.now()}`;
    tempDiv.style.cssText = "display:none;";
    document.body.appendChild(tempDiv);

    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const reader = new Html5Qrcode(tempDiv.id, { verbose: false });
      const decodedText = await reader.scanFile(file, /* showImage= */ false);
      try { reader.clear(); } catch (_) {}
      decodeHandledRef.current = true;
      await handleQrDecoded(decodedText);
    } catch (_) {
      setScanError("Couldn't find a QR code in that image. Use a clear, uncropped screenshot or photo of the lecturer's QR code and try again.");
      setScanState("ERROR");
    } finally {
      tempDiv.remove();
      setUploading(false);
    }
  };

  const showCameraView = isScanning || requestingPermission;

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="w-full min-h-screen bg-slate-900 text-white select-none overflow-y-auto">
      <div className="w-full max-w-6xl mx-auto flex flex-col items-center justify-start px-4 sm:px-6 lg:px-8 py-4 space-y-4 pb-12">

      {/* Toast popup */}
      {toast && (
        <div
          role="alert"
          id="qr-toast"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] max-w-md w-[90%] bg-red-600 text-white text-xs font-bold px-4 py-3 rounded-2xl shadow-2xl border border-red-400 text-center"
        >
          {toast}
        </div>
      )}

      {/* Compact Sticky Header + 3-Step Progress Bar */}
      <div className="bg-[#0D1B3E] border border-slate-800 z-20 sticky top-2 rounded-2xl px-4 sm:px-6 py-3 w-full shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <button
          onClick={() => {
            stopCamera(); // ensure camera stops before leaving
            router.push("/student/dashboard");
          }}
          className="flex items-center gap-1.5 text-xs font-extrabold text-sky-400 hover:text-sky-300 transition-all cursor-pointer w-fit uppercase tracking-wider shrink-0"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
          </svg>
          Dashboard
        </button>

        {/* Compact 3-Step Progress Bar */}
        <div className="flex-1 max-w-md w-full mx-auto sm:mx-0 sm:ml-auto flex items-center justify-between relative px-2">
          {/* Connecting line */}
          <div className="absolute left-[14%] right-[14%] top-3.5 h-[2px] bg-slate-700 z-0">
            <div className={`h-[2px] bg-sky-500 transition-all duration-500 ${scanState === "SUCCESS" ? "w-full" : "w-[50%]"}`} />
          </div>

          {/* Step 1: QR Scan */}
          <div
            onClick={() => router.push("/student/scan")}
            className="flex flex-col items-center z-10 space-y-1 cursor-pointer"
            title="Current Step"
          >
            <div className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs border transition-all duration-300 ${
              scanState === "SUCCESS"
                ? "bg-sky-500 border-sky-400 text-white"
                : isScanning
                  ? "bg-sky-500 border-sky-400 text-white animate-pulse"
                  : "bg-sky-500/40 border-sky-700 text-sky-300"
            }`}>
              {scanState === "SUCCESS" ? (
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
              ) : (
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                </svg>
              )}
            </div>
            <span className="text-[10px] font-bold text-sky-400 uppercase tracking-wider">QR Scan</span>
          </div>

          {/* Step 2: Location */}
          <div
            className="flex flex-col items-center z-10 space-y-1"
            title="Step 2: Location (completed after QR verification)"
          >
            <div className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs border transition-all duration-300 ${
              scanState === "SUCCESS"
                ? "bg-sky-500 border-sky-400 text-white"
                : "bg-slate-800 border-slate-700 text-slate-500"
            }`}>
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25s-7.5-4.108-7.5-11.25c0-4.418 3.582-8 8-8s8 3.582 8 8z" />
              </svg>
            </div>
            <span className={`text-[10px] font-bold uppercase tracking-wider ${scanState === "SUCCESS" ? "text-sky-400" : "text-slate-500"}`}>Location</span>
          </div>

          {/* Step 3: Face + 360° Pan */}
          <div
            className="flex flex-col items-center z-10 space-y-1"
            title="Step 3: Face & 360° Surroundings Check"
          >
            <div className="w-7 h-7 rounded-full bg-slate-800 border border-slate-700 text-slate-500 flex items-center justify-center font-bold text-xs transition-all">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.182 15.182a4.5 4.5 0 01-6.364 0M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Identity</span>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="w-full flex flex-col gap-4 flex-1">

        {/* Active Session Info Strip (Compact Grid + Explicit QR Auto-Detection Clarification) */}
        {!loadingSession && (
          <div className="w-full space-y-2">
            {activeSessions.length > 0 ? (
              <>
                <div className="flex items-center justify-between gap-2 flex-wrap px-0.5">
                  <span className="text-[10px] font-extrabold text-emerald-400 uppercase tracking-widest">
                    Live Enrolled {activeSessions.length === 1 ? "Session" : `Sessions (${activeSessions.length})`}
                  </span>
                  <span
                    id="qr-autodetect-hint"
                    className="inline-flex items-center gap-1.5 text-[10px] font-bold text-sky-300 bg-sky-500/10 border border-sky-500/25 px-2.5 py-0.5 rounded-full"
                  >
                    <svg className="w-3 h-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
                    </svg>
                    {activeSessions.length > 1
                      ? "Session auto-detects from QR payload — no need to select a card"
                      : "Session auto-matches when you scan the lecturer's QR code"}
                  </span>
                </div>

                <div
                  className={`grid gap-2.5 ${
                    activeSessions.length > 1 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"
                  }`}
                >
                  {activeSessions.map((session) => (
                    <div
                      key={session.id}
                      className="bg-emerald-950/50 border border-emerald-700/50 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-extrabold text-white truncate">
                          {session.courseCode ? `${session.courseCode} · ` : ""}
                          {session.courseName}
                        </p>
                        {(session.floor || session.room) && (
                          <p className="text-[11px] text-emerald-200/80 font-medium mt-0.5 truncate">
                            {session.floor} · {session.room}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 inline-flex items-center gap-1.5 text-[10px] font-extrabold text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        LIVE
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="bg-amber-900/30 border border-amber-700/50 rounded-xl px-4 py-3 flex items-center gap-3">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 shrink-0" />
                <p className="text-xs font-bold text-amber-300">
                  No active sessions found for your enrolled classes. Ask your lecturer to start one first.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Balanced Two-Column Layout for Camera and Actions */}
        <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch pb-4">

          {/* Left Column: Camera Viewfinder */}
          <div className="w-full min-h-[340px] sm:min-h-[380px] md:h-full md:min-h-[380px] rounded-2xl overflow-hidden bg-slate-950 border border-slate-700 shadow-2xl relative">

            {/* ── Scanner container ── PERMANENTLY in the DOM ──────────────
                html5-qrcode injects <video> and <canvas> children into this
                div and removes them asynchronously in stop(). If React ever
                unmounts this div while the library's async cleanup is still
                running, removeChild crashes occur. Keeping it permanently
                mounted eliminates the race. */}
            <div
              ref={containerRef}
              id={SCANNER_ELEMENT_ID}
              className="!absolute inset-0 !w-full !h-full !p-0 !m-0 !border-0 overflow-hidden [&_div]:!w-full [&_div]:!h-full [&_video]:!block [&_video]:!w-full [&_video]:!h-full [&_video]:!object-cover [&_canvas]:hidden [&_img]:hidden [&_button]:hidden"
            />

            {/* ── State overlays (z-10, opaque backgrounds) ─────────────── */}
            {scanState === "SUCCESS" ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-emerald-950/90 z-10">
                <div className="w-20 h-20 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center">
                  <svg className="w-10 h-10 text-emerald-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 01-1.043 3.296 3.745 3.745 0 01-3.296 1.043A3.745 3.745 0 0110.5 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 01-3.296-1.043 3.745 3.745 0 01-1.043-3.296A3.745 3.745 0 013 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 011.043-3.296 3.746 3.746 0 013.296-1.043A3.746 3.746 0 0113.5 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 013.296 1.043 3.746 3.746 0 011.043 3.296A3.745 3.745 0 0121 12z" />
                  </svg>
                </div>
                <div className="text-center">
                  <p className="text-sm font-extrabold text-emerald-300">QR Code Verified!</p>
                  <p className="text-xs text-emerald-500 mt-1">{scannedCourse}</p>
                  <p className="text-[9px] text-slate-400 mt-2 font-semibold uppercase tracking-widest">Proceeding to identity check…</p>
                </div>
              </div>

            ) : scanState === "ERROR" ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-red-950/90 p-6 text-center z-10">
                <div className="w-16 h-16 rounded-full bg-red-500/20 border-2 border-red-400 flex items-center justify-center">
                  <svg className="w-8 h-8 text-red-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-extrabold text-red-300">Scan Failed</p>
                  <p className="text-xs text-red-300/90 mt-2 font-medium max-w-xs">{scanError}</p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    id="retry-scan-btn"
                    onClick={handleStartScan}
                    className="bg-white text-slate-900 font-bold text-xs px-6 py-2.5 rounded-xl cursor-pointer hover:bg-slate-100 transition-all"
                  >
                    Try Again
                  </button>
                  <button
                    id="error-upload-qr-btn"
                    onClick={openFilePicker}
                    disabled={uploading}
                    className="bg-red-500/20 border border-red-400/60 text-red-100 font-bold text-xs px-6 py-2.5 rounded-xl cursor-pointer hover:bg-red-500/30 transition-all disabled:opacity-60 disabled:cursor-wait"
                  >
                    {uploading ? "Reading image…" : "Upload QR Image"}
                  </button>
                </div>
              </div>

            ) : showCameraView ? (
              <>
                {/* Scanning reticle overlay */}
                {cameraReady && (
                  <>
                    <div className="absolute inset-0 pointer-events-none flex items-center justify-center z-10">
                      <div className="relative w-56 h-56 shrink-0">
                        <div className="absolute top-0 left-0 w-7 h-7 border-t-4 border-l-4 border-sky-400 rounded-tl-lg" />
                        <div className="absolute top-0 right-0 w-7 h-7 border-t-4 border-r-4 border-sky-400 rounded-tr-lg" />
                        <div className="absolute bottom-0 left-0 w-7 h-7 border-b-4 border-l-4 border-sky-400 rounded-bl-lg" />
                        <div className="absolute bottom-0 right-0 w-7 h-7 border-b-4 border-r-4 border-sky-400 rounded-br-lg" />
                        <div className="absolute left-2 right-2 h-0.5 bg-sky-400/80 shadow-[0_0_8px_#38bdf8] animate-scan" />
                      </div>
                    </div>
                    <div className="absolute bottom-4 left-0 right-0 flex justify-center px-4 pointer-events-none z-10">
                      <p className="bg-slate-950/70 text-sky-200 text-xs font-semibold px-4 py-2 rounded-full text-center">
                        {verifyingQr
                          ? "Verifying live QR code with server…"
                          : "Please hold the Lecturer's live QR code inside the frame to scan."}
                      </p>
                    </div>
                  </>
                )}

                {/* Permission prompt / camera warming-up spinner */}
                {!cameraReady && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900/80 pointer-events-none z-10 px-6 text-center">
                    <svg className="animate-spin h-6 w-6 text-sky-400" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    <p className="text-[10px] font-bold text-sky-300 uppercase tracking-widest">
                      {requestingPermission ? "Waiting for camera permission…" : "Starting camera…"}
                    </p>
                    {requestingPermission && (
                      <p className="text-[10px] font-semibold text-slate-400">
                        Click &quot;Allow&quot; in your browser&apos;s prompt
                      </p>
                    )}
                  </div>
                )}
              </>

            ) : (
              /* ── Idle State — camera is completely OFF ── */
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 bg-slate-950 z-10">
                <div className="w-20 h-20 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center">
                  <svg className="w-10 h-10 text-slate-500" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM18.75 10.5h.008v.008h-.008V10.5z" />
                  </svg>
                </div>
                <div className="text-center space-y-1 px-6">
                  <p className="text-sm font-extrabold text-white">Camera is off</p>
                  <p className="text-[10px] font-semibold text-slate-400">
                    Press the button below to activate the scanner
                  </p>
                </div>
                <button
                  id="start-scan-btn"
                  onClick={handleStartScan}
                  className="bg-sky-500 hover:bg-sky-400 active:scale-95 text-white font-extrabold text-base px-8 py-4 rounded-2xl cursor-pointer transition-all shadow-lg shadow-sky-900/40 w-full max-w-[250px]"
                >
                  Start QR Scan
                </button>
              </div>
            )}
          </div>

          {/* Right Column: Balanced Equal-Height Actions & Instructions Panel */}
          <div className="flex flex-col justify-between gap-5 w-full h-full bg-white/5 border border-white/10 rounded-2xl p-6 shadow-xl">
            {/* Top Group: Instructions, Check-in Steps, Camera Selector & Stop Action */}
            <div className="space-y-4">
              <div className="text-left space-y-1.5">
                <p className="text-base font-extrabold text-white">
                  {isScanning ? "Point camera at QR code" : "Ready to scan?"}
                </p>
                <p className="text-xs sm:text-[13px] font-medium text-slate-300 leading-relaxed">
                  {isScanning
                    ? "Hold the lecturer's rotating QR code steady inside the frame. The correct class session is auto-detected from the QR payload."
                    : "Press \"Start QR Scan\" or upload a QR image below. Even when multiple classes are live, scanning automatically detects the matching session from the QR code."}
                </p>
              </div>

              {/* Compact 3-Step Check-In Guide */}
              <div className="bg-slate-950/45 border border-white/5 rounded-xl px-4 py-3 space-y-2">
                <div className="flex items-center gap-2.5 text-xs text-slate-300">
                  <span className="w-5 h-5 rounded-full bg-sky-500/20 border border-sky-500/40 text-sky-300 font-extrabold text-[10px] flex items-center justify-center shrink-0">1</span>
                  <span>Scan the live rotating QR code or upload a QR screenshot.</span>
                </div>
                <div className="flex items-center gap-2.5 text-xs text-slate-300">
                  <span className="w-5 h-5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 font-extrabold text-[10px] flex items-center justify-center shrink-0">2</span>
                  <span>Classroom location &amp; geofence are validated automatically.</span>
                </div>
                <div className="flex items-center gap-2.5 text-xs text-slate-300">
                  <span className="w-5 h-5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 font-extrabold text-[10px] flex items-center justify-center shrink-0">3</span>
                  <span>Complete the guided Face + 360° room check to confirm attendance.</span>
                </div>
              </div>

              {/* Camera selector — only when more than one camera is available */}
              {cameras.length > 1 && scanState !== "SUCCESS" && (
                <div className="w-full bg-slate-950/40 border border-white/10 rounded-xl p-3.5 space-y-1.5">
                  <label
                    htmlFor="camera-select"
                    className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider"
                  >
                    Camera
                  </label>
                  <select
                    id="camera-select"
                    value={selectedCameraId ?? ""}
                    onChange={handleCameraChange}
                    className="w-full bg-slate-800 border border-slate-700 text-white text-sm font-semibold rounded-xl px-3.5 py-2.5 cursor-pointer focus:outline-none focus:border-sky-500 transition-colors"
                  >
                    {cameras.map((camera) => (
                      <option key={camera.id} value={camera.id}>
                        {camera.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Stop Camera button — visible only while scanning is active */}
              {isScanning && (
                <button
                  id="stop-scan-btn"
                  onClick={handleStopScan}
                  className="flex items-center gap-2 text-xs font-bold text-slate-300 hover:text-red-400 transition-colors cursor-pointer w-fit bg-slate-950/40 border border-white/10 hover:border-red-500/40 px-3.5 py-2 rounded-xl"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5.25 7.5A2.25 2.25 0 017.5 5.25h9a2.25 2.25 0 012.25 2.25v9a2.25 2.25 0 01-2.25 2.25h-9a2.25 2.25 0 01-2.25-2.25v-9z" />
                  </svg>
                  Stop Scan / Turn Off Camera
                </button>
              )}
            </div>

            {/* Bottom Group: Upload QR Image fallback pinned cleanly to bottom edge */}
            {scanState !== "SUCCESS" && (
              <div className="w-full pt-1">
                <div className="relative flex pb-3 items-center">
                  <div className="flex-grow border-t border-slate-700/80" />
                  <span className="flex-shrink mx-4 text-[11px] font-bold text-slate-500 uppercase tracking-wider">Or</span>
                  <div className="flex-grow border-t border-slate-700/80" />
                </div>

                <button
                  id="upload-qr-btn"
                  type="button"
                  onClick={openFilePicker}
                  disabled={uploading}
                  className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-400 font-bold text-sm py-3.5 px-5 rounded-2xl transition-all shadow-sm flex items-center justify-center gap-3 cursor-pointer w-full disabled:opacity-60 disabled:cursor-wait"
                >
                  {uploading ? (
                    <svg className="animate-spin w-5 h-5" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                  ) : (
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />
                    </svg>
                  )}
                  {uploading ? "Reading QR image…" : "Upload QR Image"}
                </button>
                <p className="text-xs font-medium text-slate-400 text-center mt-2.5">
                  No working webcam? Upload a screenshot or photo of the lecturer&apos;s QR code.
                </p>
              </div>
            )}

            {/* Single hidden file input shared by both upload buttons */}
            <input
              ref={fileInputRef}
              id="qr-file-input"
              type="file"
              accept="image/*"
              onChange={handleFileUpload}
              className="hidden"
            />
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}
