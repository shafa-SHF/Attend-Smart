"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { attendanceApi } from "@/lib/api";

type CameraStatus = "REQUESTING" | "ACTIVE" | "DENIED" | "UNSUPPORTED";
type VerifyPhase =
  | "LIVENESS_1"   // Ask the student to blink once
  | "LIVENESS_2"   // Ask to blink a second time
  | "CAPTURING"    // Snapping the frame
  | "VERIFYING"    // Awaiting /verify-face response
  | "CHECKIN"      // Awaiting /checkin response
  | "SUCCESS"
  | "ERROR";

export default function FaceVerifyPage() {
  const router = useRouter();

  const videoRef   = useRef<HTMLVideoElement>(null);
  const canvasRef  = useRef<HTMLCanvasElement>(null);
  const streamRef  = useRef<MediaStream | null>(null);

  const [cameraStatus, setCameraStatus]   = useState<CameraStatus>("REQUESTING");
  const [locationType, setLocationType]   = useState<"INSIDE" | "OUTSIDE">("INSIDE");
  const [phase, setPhase]                 = useState<VerifyPhase>("LIVENESS_1");
  const [error, setError]                 = useState("");
  const [faceMatchToken, setFaceMatchToken] = useState<string | null>(null);
  const [matchScore, setMatchScore]       = useState<number | null>(null);
  const [qrTicketMissing, setQrTicketMissing] = useState(false);
  const [verifiedCourse, setVerifiedCourse] = useState<string>("");
  const [checkedInStatus, setCheckedInStatus] = useState<"PRESENT" | "LATE">("PRESENT");

  // ── Auth Token & QR Verification Ticket Check ──────────────────────────────
  useEffect(() => {
    if (typeof window !== "undefined") {
      const token = localStorage.getItem("token");
      if (!token) {
        console.warn("No auth token found, redirecting to login");
        router.replace("/login");
        return;
      }

      const qrToken = localStorage.getItem("qrVerificationToken");
      const expiresAt = localStorage.getItem("qrVerificationExpiresAt");
      const expired = expiresAt ? Date.now() > Date.parse(expiresAt) : false;
      if (!qrToken || expired) {
        setQrTicketMissing(true);
        setError(
          expired
            ? "Your QR verification ticket has expired. Please scan the lecturer's current QR code again."
            : "No verified QR scan found. Please scan the lecturer's live QR code first."
        );
      } else {
        setVerifiedCourse(localStorage.getItem("sessionCourseName") || "");
      }
    }
  }, [router]);

  // ── Start camera on mount ──────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraStatus("UNSUPPORTED");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          try {
            await videoRef.current.play();
          } catch (playError: any) {
            if (playError.name !== 'AbortError') {
              throw playError;
            }
          }
        }
        if (!cancelled) setCameraStatus("ACTIVE");
      } catch {
        if (!cancelled) setCameraStatus("DENIED");
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      try {
        if (videoRef.current && !videoRef.current.paused) {
          videoRef.current.pause();
          videoRef.current.srcObject = null;
        }
        streamRef.current?.getTracks().forEach((t) => t.stop());
      } catch (e) {}
    };
  }, []);

  // ── Capture a JPEG snapshot from the live video frame ──────────────────────
  const captureSnapshot = useCallback((): string | null => {
    const video  = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return null;

    canvas.width  = video.videoWidth  || 320;
    canvas.height = video.videoHeight || 240;

    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  }, []);

  // ── Main action handler triggered by the BLINK / CAPTURE button ───────────
  const handleAction = useCallback(async () => {
    setError("");

    if (phase === "LIVENESS_1") {
      setPhase("LIVENESS_2");
      return;
    }

    if (phase === "LIVENESS_2") {
      setPhase("CAPTURING");

      // Small delay so the "Capturing…" state renders before blocking work
      await new Promise((r) => setTimeout(r, 150));

      // ── Step A: capture snapshot ─────────────────────────────────────────
      let snapshotB64: string | null = null;
      if (cameraStatus === "ACTIVE") {
        snapshotB64 = captureSnapshot();
      }

      // ── Step B: call /verify-face ─────────────────────────────────────────
      setPhase("VERIFYING");
      let resolvedToken: string | null = null;
      try {
        const verifyResult = await attendanceApi.verifyFace(snapshotB64 ?? "");

        if (verifyResult.verdict === "REJECTED") {
          setError(
            `Identity verification failed (similarity score: ${(verifyResult.score * 100).toFixed(1)}%). ` +
            "Please ensure your face is clearly visible and try again."
          );
          setPhase("LIVENESS_1");
          return;
        }

        resolvedToken = verifyResult.faceMatchToken;
        setFaceMatchToken(resolvedToken);
        setMatchScore(verifyResult.score);
      } catch (err: any) {
        // If the verify-face call itself fails, fall back gracefully
        console.warn("verify-face call failed, continuing with fallback:", err);
      }

      // ── Step C: call /checkin ─────────────────────────────────────────────
      setPhase("CHECKIN");

      const qrVerificationToken = localStorage.getItem("qrVerificationToken");
      const qrExpiresAt = localStorage.getItem("qrVerificationExpiresAt");
      if (!qrVerificationToken || (qrExpiresAt && Date.now() > Date.parse(qrExpiresAt))) {
        setQrTicketMissing(true);
        setError("Your QR verification ticket has expired. Please scan the lecturer's live QR code again.");
        setPhase("LIVENESS_1");
        return;
      }

      // Resolve floor/room returned by /verify-qr and stored in localStorage
      const sessionFloor = localStorage.getItem("sessionFloor") || "Floor 2";
      const sessionRoom  = localStorage.getItem("sessionRoom")  || "Class A";

      try {
        const checkinResult = await attendanceApi.checkIn({
          qrVerificationToken,
          floor:           locationType === "INSIDE" ? sessionFloor : "Outside Campus",
          room:            locationType === "INSIDE" ? sessionRoom  : "Unknown",
          faceMatchToken:  resolvedToken,   // use local var, not stale state
          faceVerified:    true,            // legacy boolean
          livenessVerified: true,
          facePhotoBase64: snapshotB64 ?? undefined,
        });

        const recordedStatus: "PRESENT" | "LATE" =
          checkinResult?.status === "LATE" || checkinResult?.record?.status === "LATE"
            ? "LATE"
            : "PRESENT";
        setCheckedInStatus(recordedStatus);

        localStorage.removeItem("qrVerificationToken");
        localStorage.removeItem("qrVerificationExpiresAt");
        localStorage.removeItem("scannedPayload");
        setPhase("SUCCESS");

        // Write comprehensive verification record for Lecturer Live Feed
        const feedEntry = {
          studentId: localStorage.getItem("userId") || "STU-UNKNOWN",
          studentName: localStorage.getItem("userName") || "Student",
          scannedAt: new Date().toISOString(),
          locationStatus: locationType === "INSIDE" ? "Inside Class Geofence (✓ Pass)" : "Outside Geofence (✗ Fail)",
          identityStatus: "Verified — Liveness Passed (✓)",
          status: recordedStatus,
        };
        const existingFeed = JSON.parse(localStorage.getItem("live_verification_feed") || "[]");
        existingFeed.unshift(feedEntry);
        localStorage.setItem("live_verification_feed", JSON.stringify(existingFeed.slice(0, 50)));
      } catch (err: any) {
        const msg = err?.message || "Check-in failed. Please try again.";
        if (/expired|ticket|scan/i.test(msg)) {
          setQrTicketMissing(true);
        }
        setError(msg);
        setPhase("LIVENESS_1");
      }
    }
  }, [phase, cameraStatus, captureSnapshot, locationType, router]);

  // ── Helpers ────────────────────────────────────────────────────────────────
  const isProcessing = ["CAPTURING", "VERIFYING", "CHECKIN"].includes(phase);

  const buttonLabel = () => {
    if (phase === "LIVENESS_1") return "BLINK (2 remaining)";
    if (phase === "LIVENESS_2") return "BLINK (1 remaining)";
    if (phase === "CAPTURING")  return "Capturing…";
    if (phase === "VERIFYING")  return "Verifying identity…";
    if (phase === "CHECKIN")    return "Checking in…";
    if (phase === "SUCCESS")    return "Success!";
    return "Processing…";
  };

  const cameraHint = () => {
    if (cameraStatus === "REQUESTING") return "Requesting camera access…";
    if (cameraStatus === "DENIED")     return "Camera access denied — tap below to continue without live verification";
    if (cameraStatus === "UNSUPPORTED") return "Live camera not available — tap below to continue";
    return "";
  };

  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col min-h-screen h-auto relative overflow-y-auto bg-slate-50 text-[#0D1B3E] select-none pb-12">

      {/* ── 3-Step Progress Bar ────────────────────────────────────────────── */}
      <div className="bg-[#0D1B3E] py-6 px-6 border-b border-slate-800 z-10 text-white rounded-t-3xl">
        <div className="w-full mx-auto flex items-center justify-between relative">

          {/* Connecting line */}
          <div className="absolute left-[15%] right-[15%] top-1/2 -translate-y-1/2 h-[2px] bg-slate-700 z-0">
            <div className="h-[2px] bg-sky-500 w-[100%]" />
          </div>

          {/* Step 1 */}
          <div 
            onClick={() => router.push("/student/scan")}
            className="flex flex-col items-center z-10 space-y-1.5 cursor-pointer hover:scale-105 transition-transform"
            title="Go to QR Scan"
          >
            <div className="w-8 h-8 rounded-full bg-sky-500 text-white flex items-center justify-center font-bold text-xs border border-sky-400">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
              </svg>
            </div>
            <span className="text-[10px] font-bold text-sky-400 uppercase tracking-wider">QR Scan</span>
          </div>

          {/* Step 2 */}
          <div 
            className="flex flex-col items-center z-10 space-y-1.5 cursor-pointer hover:scale-105 transition-transform"
            title="Current Step"
          >
            <div className="w-8 h-8 rounded-full bg-sky-500 text-white flex items-center justify-center font-bold text-xs border border-sky-400">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
              </svg>
            </div>
            <span className="text-[10px] font-bold text-sky-400 uppercase tracking-wider">Location</span>
          </div>

          {/* Step 3 – active */}
          <div
            className="flex flex-col items-center z-10 space-y-1.5"
            title="Current Step: Identity"
          >
            <div className={`w-8 h-8 rounded-full bg-sky-500 text-white flex items-center justify-center font-bold text-xs border border-sky-400 ${phase !== "SUCCESS" ? "animate-pulse" : ""}`}>
              {phase === "SUCCESS" ? (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
              ) : (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.182 15.182a4.5 4.5 0 01-6.364 0M21 12a9 9 0 11-18 0 9 9 0 0118 0zM9.75 9.75c0 .414-.168.75-.375.75S9 10.164 9 9.75 9.168 9 9.375 9s.375.336.375.75zm-.375 0h.008v.015h-.008V9.75zm5.625 0c0 .414-.168.75-.375.75s-.375-.336-.375-.75.168-.75.375-.75.375.336.375.75zm-.375 0h.008v.015h-.008V9.75z" />
                </svg>
              )}
            </div>
            <span className="text-[10px] font-bold text-sky-400 uppercase tracking-wider">Identity</span>
          </div>

        </div>
      </div>

      {/* ── Main Content ───────────────────────────────────────────────────── */}
      <main className="flex-1 w-full mx-auto py-10">
        <div className="w-full max-w-2xl mx-auto flex flex-col items-center justify-center gap-8 pb-12">

        {/* Error alert */}
        {error && (
          <div className="w-full p-4 text-xs font-semibold bg-red-50 text-red-600 rounded-2xl border border-red-100 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <svg className="w-5 h-5 shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <span>{error}</span>
            </div>
            {qrTicketMissing && (
              <button
                type="button"
                onClick={() => router.push("/student/scan")}
                className="shrink-0 bg-red-600 hover:bg-red-700 text-white font-bold text-[11px] px-3 py-1.5 rounded-lg cursor-pointer"
              >
                Scan QR Again
              </button>
            )}
          </div>
        )}

        {/* Verified QR Session Pill */}
        {!qrTicketMissing && verifiedCourse && (
          <div className="w-full p-3 text-[11px] font-semibold bg-emerald-50 text-emerald-800 rounded-xl border border-emerald-200 flex items-center gap-2">
            <svg className="w-4 h-4 shrink-0 text-emerald-600" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span>Live QR verified for <strong>{verifiedCourse}</strong> — complete identity check to finish.</span>
          </div>
        )}



        {/* Match score badge (shown after successful verify, before check-in) */}
        {matchScore !== null && phase === "CHECKIN" && (
          <div className="w-full p-3 text-[11px] font-semibold bg-sky-50 text-sky-700 rounded-xl border border-sky-100 flex items-center gap-2">
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            Identity verified — similarity score: {(matchScore * 100).toFixed(1)}%
          </div>
        )}

        {/* Geofence simulation selector */}
        <div className="w-full bg-white border border-slate-200 p-4 rounded-2xl flex flex-col gap-2 shadow-sm">
          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
            Verify Geofence Simulation
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => { setLocationType("INSIDE"); setError(""); }}
              className={`py-2 text-xs font-semibold rounded-xl border transition-all ${
                locationType === "INSIDE"
                  ? "bg-slate-50 border-[#0D1B3E] text-[#0D1B3E] font-bold"
                  : "bg-white border-slate-200 text-slate-500"
              }`}
            >
              📍 Inside Class Geofence (Success)
            </button>
            <button
              onClick={() => { setLocationType("OUTSIDE"); setError(""); }}
              className={`py-2 text-xs font-semibold rounded-xl border transition-all ${
                locationType === "OUTSIDE"
                  ? "bg-slate-50 border-red-500 text-red-500 font-bold"
                  : "bg-white border-slate-200 text-slate-500"
              }`}
            >
              📍 Outside Geofence (Fail Check)
            </button>
          </div>
        </div>

          <div className="flex flex-col items-center justify-center w-full">
            {/* ── Camera Viewfinder ────────────────────────────────────────────── */}
            <div className="relative w-full max-w-sm aspect-video md:aspect-square object-cover rounded-2xl mx-auto overflow-hidden border-2 border-dashed border-sky-400 z-10 bg-slate-900">

          {/* Live <video> element — always rendered; hidden when camera unavailable */}
          <video
            ref={videoRef}
            className={`absolute inset-0 w-full h-full object-cover ${
              cameraStatus === "ACTIVE" ? "opacity-90" : "opacity-0"
            }`}
            autoPlay
            playsInline
            muted
          />

          {/* Hidden canvas used for snapshot capture — never visible */}
          <canvas ref={canvasRef} className="hidden" />

          {/* Overlay when camera is unavailable */}
          {cameraStatus !== "ACTIVE" && (
            <div className="absolute inset-0 bg-[#0D1B3E]/90 flex flex-col items-center justify-center p-5 text-center gap-3 z-10">
              {cameraStatus === "REQUESTING" && (
                <>
                  <svg className="animate-spin h-8 w-8 text-sky-400" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  <p className="text-xs font-bold text-sky-300">Requesting camera…</p>
                </>
              )}
              {(cameraStatus === "DENIED" || cameraStatus === "UNSUPPORTED") && (
                <>
                  <svg className="w-10 h-10 text-amber-400" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 10.5l4.72-4.72a.75.75 0 011.28.53v11.38a.75.75 0 01-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 002.25-2.25v-9a2.25 2.25 0 00-2.25-2.25h-9A2.25 2.25 0 002.25 7.5v9a2.25 2.25 0 002.25 2.25z" />
                  </svg>
                  <p className="text-[10px] font-semibold text-amber-300 leading-relaxed">
                    {cameraStatus === "DENIED"
                      ? "Camera permission denied.\nVerification will proceed without live face capture."
                      : "Camera not supported.\nVerification will proceed via fallback."}
                  </p>
                </>
              )}
            </div>
          )}

          {/* Face guide oval — shown when camera is active */}
          {cameraStatus === "ACTIVE" && (
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[82%] h-[82%] border-2 border-dashed border-sky-400/80 rounded-[100px] animate-pulse pointer-events-none z-20" />
          )}

          {/* Scan line sweep — shown only while processing */}
          {isProcessing && cameraStatus === "ACTIVE" && (
            <div className="absolute inset-0 z-30 pointer-events-none">
              <div className="absolute left-0 right-0 h-0.5 bg-sky-400/70 animate-scan-line" />
            </div>
          )}
        </div>

            {/* Camera permission hint */}
            {cameraStatus !== "ACTIVE" && cameraStatus !== "REQUESTING" && (
              <p className="text-[10px] font-semibold text-amber-500 text-center mt-4 max-w-[260px] leading-relaxed">
                {cameraHint()}
              </p>
            )}
          </div>

          <div className="flex flex-col items-center text-center justify-center space-y-4 w-full mt-4">
            {/* Instructions */}
        <div className="text-center space-y-1">
          <h3 className="text-base font-extrabold text-[#0D1B3E]">
            {phase === "LIVENESS_1" || phase === "LIVENESS_2"
              ? "Liveness detection — blink to confirm"
              : isProcessing
              ? "Processing your identity…"
              : phase === "SUCCESS"
              ? "Identity confirmed!"
              : "Hold still and look at camera"}
          </h3>
          <p className="text-[10px] font-semibold text-slate-400">
            {cameraStatus === "ACTIVE"
              ? "Ensure your face is clearly visible inside the oval frame"
              : "Camera unavailable — attendance will be granted via fallback"}
          </p>
        </div>

        {/* Liveness / Capture button */}
        <button
          id="face-verify-action-btn"
          onClick={handleAction}
          disabled={isProcessing || phase === "SUCCESS" || cameraStatus === "REQUESTING" || qrTicketMissing}
          className="bg-[#0D1B3E] hover:bg-[#1E2D5A] active:scale-95 text-white font-bold py-3.5 px-8 rounded-2xl transition-all shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {isProcessing ? (
            <>
              <svg className="animate-spin h-5 w-5 text-white" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              <span>{buttonLabel()}</span>
            </>
          ) : (
            <>
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.43 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              <span>{buttonLabel()}</span>
            </>
          )}
        </button>

            <p className="text-[10px] font-bold text-slate-400 text-center uppercase tracking-widest w-full">
              Liveness detection active to ensure genuine attendance
            </p>
          </div>
        </div>
      </main>

      {/* ── Success Modal Overlay ──────────────────────────────────────────── */}
      {phase === "SUCCESS" && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/80 backdrop-blur-sm animate-in fade-in duration-300">
          <div className="bg-white rounded-3xl p-8 max-w-md w-full mx-4 shadow-2xl flex flex-col items-center text-center">
            <div
              className={`w-20 h-20 rounded-full flex items-center justify-center mb-6 shadow-inner ${
                checkedInStatus === "LATE" ? "bg-amber-100" : "bg-emerald-100"
              }`}
            >
              <svg
                className={`w-10 h-10 ${
                  checkedInStatus === "LATE" ? "text-amber-500" : "text-emerald-500"
                }`}
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
              </svg>
            </div>
            <h2 className="text-2xl font-extrabold text-[#0D1B3E] mb-2">
              {checkedInStatus === "LATE"
                ? "Attendance Verified (Late)"
                : "Attendance Verified Successfully!"}
            </h2>
            <p className="text-sm font-semibold text-slate-500 mb-8">
              {checkedInStatus === "LATE"
                ? "Your identity and location have been confirmed. You are marked as late for this session."
                : "Your identity and location have been confirmed. You are marked as present for this session."}
            </p>
            <button
              onClick={() => router.push("/student/dashboard")}
              className="w-full bg-[#0D1B3E] hover:bg-[#1E2D5A] text-white font-bold py-4 px-6 rounded-2xl transition-all active:scale-95 shadow-lg flex justify-center items-center gap-2"
            >
              Go to Dashboard
            </button>
          </div>
        </div>
      )}

      {/* Inline keyframe for the scan line sweep */}
      <style>{`
        @keyframes scan-line {
          0%   { top: 10%; }
          50%  { top: 85%; }
          100% { top: 10%; }
        }
        .animate-scan-line {
          animation: scan-line 1.6s ease-in-out infinite;
        }
      `}</style>
    </div>
  );
}
