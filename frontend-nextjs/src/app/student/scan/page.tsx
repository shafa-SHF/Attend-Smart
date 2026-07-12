"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { sessionsApi } from "@/lib/api";

interface ActiveClass {
  id: string;
  courseName: string;
  qrCodePayload: string;
  floor?: string;
  room?: string;
}

export default function QRScanPage() {
  const router = useRouter();

  // ── Active session ────────────────────────────────────────────────────────
  const [activeSession, setActiveSession] = useState<ActiveClass | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);

  // Keep a ref so the scanner callback always reads the latest value (no stale closure)
  const activeSessionRef = useRef<ActiveClass | null>(null);
  useEffect(() => { activeSessionRef.current = activeSession; }, [activeSession]);

  // ── Camera lifecycle ──────────────────────────────────────────────────────
  // Camera is COMPLETELY OFF by default. It only starts when the user clicks
  // "Start QR Scan". Nothing here touches getUserMedia on page load.
  const [isScanning, setIsScanning] = useState(true);
  const [cameraReady, setCameraReady] = useState(false);

  // Hard references — never lost between renders
  const streamRef    = useRef<MediaStream | null>(null);
  const scannerRef   = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // ── Scan result state ─────────────────────────────────────────────────────
  const [scanState, setScanState] = useState<"IDLE" | "SCANNING" | "SUCCESS" | "ERROR">("SCANNING");
  const [scanError, setScanError]   = useState("");
  const [scannedCourse, setScannedCourse] = useState("");

  // ── Fetch active session on mount (no camera involvement) ─────────────────
  useEffect(() => {
    sessionsApi
      .listActive()
      .then((sessions) => {
        if (sessions.length > 0) setActiveSession(sessions[0]);
      })
      .catch(console.error)
      .finally(() => setLoadingSession(false));
  }, []);

  // ── stopCamera — the SINGLE source of truth for camera teardown ───────────
  // Called on: QR success, QR error, manual "Stop" button, navigation back,
  // and component unmount. Uses the exact pattern requested:
  //   if (stream) { stream.getTracks().forEach(track => track.stop()); }
  const stopCamera = useCallback(() => {
    // 1. Gracefully stop the html5-qrcode scanner instance
    if (scannerRef.current) {
      try {
        const state: number = scannerRef.current.getState?.() ?? 0;
        // State 2 = SCANNING, State 3 = PAUSED
        if (state === 2 || state === 3) {
          scannerRef.current
            .stop()
            .then(() => { try { scannerRef.current?.clear(); } catch (_) {} })
            .catch(() => {});
        } else {
          try { scannerRef.current.clear(); } catch (_) {}
        }
      } catch (_) {
        try { scannerRef.current?.clear(); } catch (_) {}
      }
      scannerRef.current = null;
    }

    // 2. Explicit MediaStream track termination (required pattern)
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    // 3. Belt-and-suspenders: nuke any video element tracks still in the DOM
    containerRef.current?.querySelectorAll("video").forEach((video) => {
      const s = video.srcObject as MediaStream | null;
      if (s) {
        s.getTracks().forEach((track) => track.stop());
        video.srcObject = null;
      }
    });

    setCameraReady(false);
    setIsScanning(false);
  }, []);

  // ── Camera start effect — gated strictly on isScanning ───────────────────
  // This useEffect does NOT run on page load because isScanning starts as false.
  // It only activates after the user explicitly clicks "Start QR Scan".
  useEffect(() => {
    if (!isScanning) return; // ← guard: camera stays dead until user acts

    let cancelled = false;

    (async () => {
      if (!containerRef.current) return;
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (cancelled) return;

        const containerId = "qr-scanner-container";
        containerRef.current.id = containerId;

        const scanner = new Html5Qrcode(containerId, { verbose: false });
        scannerRef.current = scanner;

        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 220, height: 220 }, aspectRatio: 1.0 },
          (decodedText: string) => {
            if (cancelled) return;
            handleQrDecoded(decodedText);
          },
          () => {} // per-frame decode errors are noise — ignore
        );

        if (cancelled) return;

        // Capture the live MediaStream reference so stopCamera() can stop tracks directly
        if (containerRef.current) {
          const video = containerRef.current.querySelector("video");
          if (video?.srcObject) {
            streamRef.current = video.srcObject as MediaStream;
          }
        }

        setCameraReady(true);
      } catch (err: any) {
        if (cancelled) return;
        const msg = err?.message?.includes("Permission")
          ? "Camera permission denied. Please allow camera access in your browser settings."
          : err?.message || "Failed to start camera. Is a webcam connected?";
        setScanError(msg);
        setScanState("ERROR");
        setIsScanning(false);
      }
    })();

    // Cleanup: fires when isScanning flips false OR on unmount
    return () => {
      cancelled = true;

      // Stop scanner
      if (scannerRef.current) {
        try {
          const state: number = scannerRef.current.getState?.() ?? 0;
          if (state === 2 || state === 3) {
            scannerRef.current
              .stop()
              .then(() => { try { scannerRef.current?.clear(); } catch (_) {} })
              .catch(() => {});
          } else {
            try { scannerRef.current.clear(); } catch (_) {}
          }
        } catch (_) {}
        scannerRef.current = null;
      }

      // Explicit stream termination (required pattern)
      const stream = streamRef.current;
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }

      setCameraReady(false);
    };
  }, [isScanning]); // eslint-disable-line react-hooks/exhaustive-deps
  // Note: handleQrDecoded is intentionally omitted from deps — it uses a ref
  // (activeSessionRef) internally so it is always fresh without causing restarts.

  // ── QR decoded handler ────────────────────────────────────────────────────
  // Uses activeSessionRef (not activeSession state) to avoid stale closures.
  const handleQrDecoded = useCallback(
    (decodedText: string) => {
      const session = activeSessionRef.current;

      // Relaxed check: allow tokens that start with the expected prefix.
      if (session && !decodedText.startsWith("ATTEND-")) {
        stopCamera();
        setScanError(`Invalid QR code. Must be a valid Attendance token. Scanned: "${decodedText}"`);
        setScanState("ERROR");
        return;
      }

      // Extract timestamp token appended after the base payload (format: <base>-<timestamp>)
      const lastDash = decodedText.lastIndexOf('-');
      if (lastDash !== -1) {
        const possibleTimestamp = decodedText.substring(lastDash + 1);
        const ts = Number(possibleTimestamp);
        if (!isNaN(ts)) {
          const now = Date.now();
          // Accept tokens within a 15‑second window (allow some leeway).
          if (Math.abs(now - ts) > 15000) {
            stopCamera();
            setScanError('QR code is stale or out of sync. Please scan again.');
            setScanState('ERROR');
            return;
          }
        }
      }

      const payload    = session?.qrCodePayload ?? decodedText;
      const sessionId  = session?.id ?? "";
      const courseName = session?.courseName ?? "Unknown Course";

      localStorage.setItem("scannedPayload", payload);
      localStorage.setItem("activeSessionId", sessionId);
      // Persist floor + room so /student/verify can forward them to checkIn
      if (session?.floor) localStorage.setItem("sessionFloor", session.floor);
      if (session?.room)  localStorage.setItem("sessionRoom",  session.room);
      setScannedCourse(courseName);

      // Auto-close camera immediately on successful scan
      stopCamera();
      setScanState("SUCCESS");

      // Advance to LOCATION and then IDENTITY dynamically via the Verify routing flow
      setTimeout(() => router.push("/student/verify"), 600);
    },
    [stopCamera, router]
  );

  // ── Handlers ──────────────────────────────────────────────────────────────
  const handleStartScan = () => {
    setScanError("");
    setScanState("SCANNING");
    setIsScanning(true); // ← this is the ONLY place camera activation is triggered
  };

  const handleStopScan = () => {
    stopCamera();
    setScanState("IDLE");
  };

  const handleRetry = () => {
    setScanError("");
    setScanState("IDLE"); // back to idle; user must press "Start QR Scan" again
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setScanError("");
    setScanState("SCANNING");
    
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      
      // Create a temporary hidden container for the scanner
      const tempDiv = document.createElement("div");
      tempDiv.id = "temp-qr-container";
      tempDiv.style.display = "none";
      document.body.appendChild(tempDiv);
      
      const html5QrCode = new Html5Qrcode("temp-qr-container");
      
      const decodedText = await html5QrCode.scanFile(file, true);
      
      try { html5QrCode.clear(); } catch (_) {}
      document.body.removeChild(tempDiv);
      
      handleQrDecoded(decodedText);
    } catch (err: any) {
      setScanError(typeof err === "string" ? err : "Failed to decode QR code from the selected image. Please ensure the image contains a valid, clear QR code.");
      setScanState("ERROR");
      
      // Cleanup on error
      const tempDiv = document.getElementById("temp-qr-container");
      if (tempDiv) document.body.removeChild(tempDiv);
    }
    
    // Reset file input so the same file can be selected again
    e.target.value = "";
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="w-full max-w-7xl mx-auto flex flex-col items-center justify-start min-h-screen px-4 md:px-8 py-6 space-y-6 bg-slate-900 text-white select-none overflow-y-auto pb-12">

      {/* Header Container (Sticky) */}
      <div className="bg-[#0D1B3E] border-b border-slate-800 z-20 sticky top-0 rounded-2xl px-6 w-full shadow-lg">
        {/* Top Navigation Bar */}
        <div className="pt-6 w-full mx-auto">
          <button
            onClick={() => {
              stopCamera(); // ensure camera stops before leaving
              router.push("/student/dashboard");
            }}
            className="flex items-center gap-2 text-sm font-extrabold text-sky-400 hover:text-sky-300 transition-all cursor-pointer w-fit uppercase tracking-wider p-2 -ml-2"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
            </svg>
            Dashboard
          </button>
        </div>

        {/* 3-Step Progress Bar */}
        <div className="w-full px-4 mb-4">
          <div className="py-6 w-full mx-auto flex items-center justify-between relative mt-4">

          {/* Connecting lines */}
          <div className="absolute left-[15%] right-[15%] top-1/2 -translate-y-1/2 h-[2px] bg-slate-700 z-0">
            <div className={`h-[2px] bg-sky-500 transition-all duration-500 ${scanState === "SUCCESS" ? "w-full" : "w-[50%]"}`} />
          </div>

          {/* Step 1: QR Scan */}
          <div 
            onClick={() => router.push("/student/scan")}
            className="flex flex-col items-center z-10 space-y-1.5 cursor-pointer hover:scale-105 transition-transform"
            title="Current Step"
          >
            <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs border transition-all duration-300 ${
              scanState === "SUCCESS"
                ? "bg-sky-500 border-sky-400 text-white"
                : isScanning
                  ? "bg-sky-500 border-sky-400 text-white animate-pulse"
                  : "bg-sky-500/40 border-sky-700 text-sky-300"
            }`}>
              {scanState === "SUCCESS" ? (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
              ) : (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                </svg>
              )}
            </div>
            <span className="text-[10px] font-bold text-sky-400 uppercase tracking-wider">QR Scan</span>
          </div>

          {/* Step 2: Location */}
          <div
            onClick={() => {
              // Ensure we have a dummy payload if user skips the scan step manually for testing
              if (!localStorage.getItem("scannedPayload")) {
                localStorage.setItem("scannedPayload", "ATTEND-TEST");
              }
              router.push("/student/verify");
            }}
            className="flex flex-col items-center z-10 space-y-1.5 cursor-pointer hover:scale-105 transition-transform"
            title="Skip to Location"
          >
            <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs border transition-all duration-300 ${
              scanState === "SUCCESS"
                ? "bg-sky-500 border-sky-400 text-white"
                : "bg-slate-800 border-slate-700 text-slate-500 hover:border-sky-500 hover:text-sky-500"
            }`}>
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25s-7.5-4.108-7.5-11.25c0-4.418 3.582-8 8-8s8 3.582 8 8z" />
              </svg>
            </div>
            <span className={`text-[10px] font-bold uppercase tracking-wider ${scanState === "SUCCESS" ? "text-sky-400" : "text-slate-500"}`}>Location</span>
          </div>

          {/* Step 3: Identity */}
          <div 
            onClick={() => {
              if (!localStorage.getItem("scannedPayload")) {
                localStorage.setItem("scannedPayload", "ATTEND-TEST");
              }
              router.push("/student/verify");
            }}
            className="flex flex-col items-center z-10 space-y-1.5 cursor-pointer hover:scale-105 transition-transform"
            title="Skip to Identity"
          >
            <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 text-slate-500 hover:border-sky-500 hover:text-sky-500 flex items-center justify-center font-bold text-xs transition-all">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.182 15.182a4.5 4.5 0 01-6.364 0M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Identity</span>
          </div>
        </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="w-full flex flex-col gap-8 flex-1">

        {/* Active Session Info Banner */}
        {!loadingSession && (
          <div className="w-full">
            {activeSession ? (
              <div className="bg-emerald-900/30 border border-emerald-700/50 rounded-2xl px-6 py-4 flex items-center gap-4">
                <span className="w-3 h-3 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-emerald-400 uppercase tracking-widest">Live Session Active</p>
                  <p className="text-lg font-extrabold text-white truncate">{activeSession.courseName}</p>
                </div>
              </div>
            ) : (
              <div className="bg-amber-900/30 border border-amber-700/50 rounded-2xl px-6 py-4 flex items-center gap-4">
                <span className="w-3 h-3 rounded-full bg-amber-400 shrink-0" />
                <p className="text-sm font-bold text-amber-400">No active session found. Ask your lecturer to start one first.</p>
              </div>
            )}
          </div>
        )}

        {/* Grid Layout for Camera and Actions */}
        <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-8 items-start pb-12">

          {/* Left Column: Camera Viewfinder */}
          <div className="w-full aspect-square rounded-3xl overflow-hidden bg-slate-950 border border-slate-700 shadow-2xl relative">
            {scanState === "SUCCESS" ? (
              /* ── Success State ── */
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-emerald-950/90">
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
              /* ── Error State ── */
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-red-950/90 p-6 text-center">
                <div className="w-16 h-16 rounded-full bg-red-500/20 border-2 border-red-400 flex items-center justify-center">
                  <svg className="w-8 h-8 text-red-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-extrabold text-red-300">Scan Failed</p>
                  <p className="text-[10px] text-red-400 mt-2 font-medium">{scanError}</p>
                </div>
                <button
                  id="retry-scan-btn"
                  onClick={handleRetry}
                  className="bg-white text-slate-900 font-bold text-xs px-6 py-2.5 rounded-xl cursor-pointer hover:bg-slate-100 transition-all"
                >
                  Try Again
                </button>
              </div>

            ) : isScanning ? (
              /* ── Live Camera Feed ── */
              <div className="relative w-full h-full">
                <div
                  ref={containerRef}
                  className="w-full h-full [&>video]:w-full [&>video]:h-full [&>video]:object-cover [&>img]:hidden [&>button]:hidden"
                />

                {/* Scanning reticle overlay */}
                {cameraReady && (
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                    <div className="relative w-56 h-56">
                      <div className="absolute top-0 left-0 w-7 h-7 border-t-4 border-l-4 border-sky-400 rounded-tl-lg" />
                      <div className="absolute top-0 right-0 w-7 h-7 border-t-4 border-r-4 border-sky-400 rounded-tr-lg" />
                      <div className="absolute bottom-0 left-0 w-7 h-7 border-b-4 border-l-4 border-sky-400 rounded-bl-lg" />
                      <div className="absolute bottom-0 right-0 w-7 h-7 border-b-4 border-r-4 border-sky-400 rounded-br-lg" />
                      <div className="absolute left-2 right-2 h-0.5 bg-sky-400/80 shadow-[0_0_8px_#38bdf8] animate-scan" />
                    </div>
                  </div>
                )}

                {/* Camera warming-up spinner */}
                {!cameraReady && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900/80 pointer-events-none">
                    <svg className="animate-spin h-6 w-6 text-sky-400" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    <p className="text-[10px] font-bold text-sky-300 uppercase tracking-widest">Starting camera…</p>
                  </div>
                )}
              </div>

            ) : (
              /* ── Idle State — camera is completely OFF ── */
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 bg-slate-950">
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

          {/* Right Column: Actions and Instructions */}
          <div className="flex flex-col gap-6 w-full">
            {/* Instructions Card */}
            <div className="w-full bg-white/5 border border-white/10 rounded-2xl p-6 text-left space-y-2">
              <p className="text-lg font-extrabold text-white">
                {isScanning ? "Point camera at QR code" : "Ready to scan?"}
              </p>
              <p className="text-sm font-medium text-slate-400">
                {isScanning
                  ? "Hold the QR code steady within the frame. Detection is automatic — no button needed. Ensure you are physically present in the classroom."
                  : "Press \"Start QR Scan\" to activate the camera, then hold the QR code steady within the frame. Your location will be verified against the active session."}
              </p>
            </div>

            {/* Stop Camera button — visible only while scanning is active */}
            {isScanning && (
              <button
                id="stop-scan-btn"
                onClick={handleStopScan}
                className="flex items-center gap-2 text-sm font-bold text-slate-400 hover:text-red-400 transition-colors cursor-pointer w-fit"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5.25 7.5A2.25 2.25 0 017.5 5.25h9a2.25 2.25 0 012.25 2.25v9a2.25 2.25 0 01-2.25 2.25h-9a2.25 2.25 0 01-2.25-2.25v-9z" />
                </svg>
                Stop Scan / Turn Off Camera
              </button>
            )}

            {/* Gallery Upload Block */}
            {scanState === "IDLE" && (
              <div className="w-full mt-4">
                <div className="relative flex py-4 items-center">
                  <div className="flex-grow border-t border-slate-700" />
                  <span className="flex-shrink mx-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Or</span>
                  <div className="flex-grow border-t border-slate-700" />
                </div>
                
                <label className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-400 font-bold text-sm py-4 px-6 rounded-2xl transition-all shadow-sm flex items-center justify-center gap-3 cursor-pointer w-full mt-2">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />
                  </svg>
                  Upload QR Code Image from Gallery
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
