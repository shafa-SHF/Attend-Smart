"use client";

import { useEffect, useRef, useState } from "react";

interface QrScannerProps {
  /** Controls whether the camera stream is active. Pass false to keep the
   *  scanner idle (no camera, no MediaStream). Flipping from true → false
   *  cleanly terminates all active tracks and stops the html5-qrcode instance. */
  active: boolean;
  onScanSuccess: (decodedText: string) => void;
  onScanError?: (error: string) => void;
}

/**
 * Stops all MediaStream tracks on every <video> element currently attached to
 * the given root element (or the whole document when root is null).
 * This mirrors the explicit termination pattern:
 *   if (stream) { stream.getTracks().forEach(track => track.stop()); }
 */
function stopAllVideoTracks(root: HTMLElement | null) {
  const scope = root ?? document;
  scope.querySelectorAll("video").forEach((video) => {
    const stream = video.srcObject as MediaStream | null;
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    }
  });
}

export default function QrScanner({ active, onScanSuccess, onScanError }: QrScannerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const scannerRef = useRef<any>(null);
  const [started, setStarted] = useState(false);
  const [cameraError, setCameraError] = useState("");

  useEffect(() => {
    // Do not touch the camera unless the parent explicitly activates the scanner.
    if (!active) return;

    let mounted = true;

    const startScanner = async () => {
      if (!containerRef.current) return;
      try {
        const { Html5Qrcode } = await import("html5-qrcode");

        // Give the container a unique stable ID the library can find
        const containerId = "qr-scanner-container";
        containerRef.current.id = containerId;

        const scanner = new Html5Qrcode(containerId, { verbose: false });
        scannerRef.current = scanner;

        await scanner.start(
          { facingMode: "environment" }, // prefer rear camera
          {
            fps: 10,
            qrbox: { width: 220, height: 220 },
            aspectRatio: 1.0,
          },
          (decodedText: string) => {
            if (mounted) onScanSuccess(decodedText);
          },
          (errorMessage: string) => {
            // Per-frame decode errors are expected; only surface camera-level errors
            if (onScanError && errorMessage.includes("Camera")) {
              onScanError(errorMessage);
            }
          }
        );

        if (mounted) setStarted(true);
      } catch (err: any) {
        const msg =
          err?.message?.includes("Permission")
            ? "Camera permission denied. Please allow camera access in your browser settings."
            : err?.message || "Failed to start camera. Is a webcam connected?";
        if (mounted) setCameraError(msg);
      }
    };

    startScanner();

    // ── Strict camera termination ────────────────────────────────────────────
    // This cleanup runs when `active` flips to false OR when the component
    // unmounts. It guarantees the camera indicator light turns off.
    return () => {
      mounted = false;

      // 1. Stop and clear the html5-qrcode scanner instance
      if (scannerRef.current) {
        try {
          const state = scannerRef.current.getState ? scannerRef.current.getState() : 0;
          // State 2 = SCANNING, State 3 = PAUSED
          if (state === 2 || state === 3) {
            scannerRef.current
              .stop()
              .then(() => {
                try { scannerRef.current?.clear(); } catch (e) {}
              })
              .catch(() => {});
          } else {
            try { scannerRef.current.clear(); } catch (e) {}
          }
        } catch (error) {
          try { scannerRef.current?.clear(); } catch (e) {}
        }
        scannerRef.current = null;
      }

      // 2. Explicit stream termination — stop every track on every video element
      //    inside the scanner container (and fall back to the whole document).
      stopAllVideoTracks(containerRef.current);

      // Reset visual state so a re-activation shows the loading spinner again
      setStarted(false);
      setCameraError("");
    };
  }, [active, onScanSuccess, onScanError]);

  if (!active) {
    // Camera is idle — render nothing; the parent page owns the idle placeholder UI.
    return null;
  }

  if (cameraError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-4 text-center">
        <div className="w-12 h-12 rounded-2xl bg-red-100 flex items-center justify-center">
          <svg className="w-6 h-6 text-red-500" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 10.5l4.72-4.72a.75.75 0 011.28.53v11.38a.75.75 0 01-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 002.25-2.25v-9a2.25 2.25 0 00-2.25-2.25h-9A2.25 2.25 0 002.25 7.5v9a2.25 2.25 0 002.25 2.25z" />
          </svg>
        </div>
        <p className="text-xs font-bold text-red-600">{cameraError}</p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full">
      {/* Camera feed renders here — html5-qrcode injects its video element into this div */}
      <div ref={containerRef} className="w-full h-full [&>video]:w-full [&>video]:h-full [&>video]:object-cover [&>img]:hidden [&>button]:hidden" />

      {/* Scanning overlay with corner reticles on top of the live feed */}
      {started && (
        <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
          <div className="relative w-56 h-56">
            {/* Corner markers */}
            <div className="absolute top-0 left-0 w-7 h-7 border-t-4 border-l-4 border-sky-400 rounded-tl-lg" />
            <div className="absolute top-0 right-0 w-7 h-7 border-t-4 border-r-4 border-sky-400 rounded-tr-lg" />
            <div className="absolute bottom-0 left-0 w-7 h-7 border-b-4 border-l-4 border-sky-400 rounded-bl-lg" />
            <div className="absolute bottom-0 right-0 w-7 h-7 border-b-4 border-r-4 border-sky-400 rounded-br-lg" />
            {/* Scan line */}
            <div className="absolute left-2 right-2 h-0.5 bg-sky-400/80 shadow-[0_0_8px_#38bdf8] animate-scan" />
          </div>
        </div>
      )}

      {/* Loading state while camera warms up */}
      {!started && !cameraError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900/80">
          <svg className="animate-spin h-6 w-6 text-sky-400" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
          </svg>
          <p className="text-[10px] font-bold text-sky-300 uppercase tracking-widest">Starting camera…</p>
        </div>
      )}
    </div>
  );
}
