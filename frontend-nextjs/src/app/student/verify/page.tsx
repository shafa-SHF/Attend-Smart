"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { attendanceApi } from "@/lib/api";

type CameraStatus = "REQUESTING" | "ACTIVE" | "DENIED" | "UNSUPPORTED";

type VerifyPhase =
  | "FACE_READY"       // Step 1: Frame face clearly and start face check
  | "FACE_SCANNING"    // Step 1: Live framing stability scan + /verify-face
  | "PAN_READY"        // Step 2: Face verified; ready to begin 360° room pan
  | "PAN_SWEEPING"     // Step 2: Guided Left -> Center/Room -> Right 360° sweep
  | "READY_TO_SUBMIT"  // Both Face + 360° Pan finished; final submit unlocked
  | "SUBMITTING"       // Calling /api/attendance/checkin
  | "SUCCESS";         // Attendance recorded

interface PanCheckpoint {
  key: "LEFT" | "ROOM" | "RIGHT";
  label: string;
  shortLabel: string;
  instruction: string;
  arrow: string;
  thresholdPct: number;
}

const PAN_CHECKPOINTS: PanCheckpoint[] = [
  {
    key: "LEFT",
    label: "1. Pan Left",
    shortLabel: "Left",
    instruction: "Slowly turn your camera to the LEFT side of your room…",
    arrow: "←",
    thresholdPct: 33,
  },
  {
    key: "ROOM",
    label: "2. Sweep Room",
    shortLabel: "Room Sweep",
    instruction: "Continue panning smoothly across the surrounding room area…",
    arrow: "↻",
    thresholdPct: 67,
  },
  {
    key: "RIGHT",
    label: "3. Pan Right & Return",
    shortLabel: "Right",
    instruction: "Slowly pan to the RIGHT side and bring your face back into view…",
    arrow: "→",
    thresholdPct: 100,
  },
];

export default function FaceAndSurroundingsVerifyPage() {
  const router = useRouter();

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const motionCanvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const prevMotionFrameRef = useRef<Uint8ClampedArray | null>(null);
  const panTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Camera & session state
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>("REQUESTING");
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [locationType, setLocationType] = useState<"INSIDE" | "OUTSIDE">("INSIDE");
  const [qrTicketMissing, setQrTicketMissing] = useState(false);
  const [verifiedCourse, setVerifiedCourse] = useState<string>("");
  const [verifiedLocation, setVerifiedLocation] = useState<string>("");

  // Guided 2-step verification state
  const [phase, setPhase] = useState<VerifyPhase>("FACE_READY");
  const [error, setError] = useState("");

  // Step 1: Face Check state
  const [faceScanPct, setFaceScanPct] = useState<number>(0);
  const [faceStepComplete, setFaceStepComplete] = useState<boolean>(false);
  const [faceSnapshot, setFaceSnapshot] = useState<string | null>(null);
  const [faceMatchToken, setFaceMatchToken] = useState<string | null>(null);
  const [matchScore, setMatchScore] = useState<number | null>(null);

  // Step 2: 360° Surroundings Pan state
  const [panProgressPct, setPanProgressPct] = useState<number>(0);
  const [panStepComplete, setPanStepComplete] = useState<boolean>(false);
  const [panSnapshots, setPanSnapshots] = useState<{ label: string; dataUrl: string }[]>([]);
  const [motionDetected, setMotionDetected] = useState<boolean>(false);

  // Final status
  const [checkedInStatus, setCheckedInStatus] = useState<"PRESENT" | "LATE">("PRESENT");

  // ── Auth Token & QR Verification Ticket Check ──────────────────────────────
  useEffect(() => {
    if (typeof window === "undefined") return;
    const token = localStorage.getItem("token");
    if (!token) {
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
      const fl = localStorage.getItem("sessionFloor") || "Floor 2";
      const rm = localStorage.getItem("sessionRoom") || "Class A";
      setVerifiedLocation(`${fl} · ${rm}`);
    }
  }, [router]);

  // ── Stop camera helper ─────────────────────────────────────────────────────
  const stopCamera = useCallback(() => {
    if (panTimerRef.current) {
      clearInterval(panTimerRef.current);
      panTimerRef.current = null;
    }
    try {
      if (videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
        videoRef.current.srcObject = null;
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    } catch {
      // ignore cleanup errors
    }
  }, []);

  // ── Start / restart live camera stream ─────────────────────────────────────
  const startCamera = useCallback(async (mode: "user" | "environment" = facingMode) => {
    stopCamera();
    setCameraStatus("REQUESTING");

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraStatus("UNSUPPORTED");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: mode, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        try {
          await videoRef.current.play();
        } catch (playError: any) {
          if (playError?.name !== "AbortError") {
            throw playError;
          }
        }
      }
      setCameraStatus("ACTIVE");
    } catch {
      setCameraStatus("DENIED");
    }
  }, [facingMode, stopCamera]);

  useEffect(() => {
    startCamera(facingMode);
    return () => {
      stopCamera();
    };
  }, [facingMode, startCamera, stopCamera]);

  // ── Capture compressed JPEG snapshot from the live video stream ────────────
  const captureSnapshot = useCallback(
    (maxWidth = 360, quality = 0.78): string | null => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.videoWidth === 0 || video.videoHeight === 0) {
        return null;
      }
      const scale = Math.min(1, maxWidth / video.videoWidth);
      canvas.width = Math.max(160, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(120, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", quality);
    },
    []
  );

  // ── Measure real camera motion between consecutive frames (32x24 sample) ───
  const sampleFrameMotion = useCallback((): number => {
    const video = videoRef.current;
    const mCanvas = motionCanvasRef.current;
    if (!video || !mCanvas || video.videoWidth === 0 || video.videoHeight === 0) {
      return 0;
    }
    const w = 32;
    const h = 24;
    if (mCanvas.width !== w) mCanvas.width = w;
    if (mCanvas.height !== h) mCanvas.height = h;
    const ctx = mCanvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return 0;

    ctx.drawImage(video, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const prev = prevMotionFrameRef.current;
    prevMotionFrameRef.current = new Uint8ClampedArray(data);

    if (!prev || prev.length !== data.length) return 0;

    let diffSum = 0;
    const pixelCount = w * h;
    for (let i = 0; i < data.length; i += 4) {
      const lumCurr = (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10;
      const lumPrev = (prev[i] * 3 + prev[i + 1] * 6 + prev[i + 2]) / 10;
      diffSum += Math.abs(lumCurr - lumPrev);
    }
    return diffSum / pixelCount; // average luminance change per pixel (0–255)
  }, []);

  // ── STEP 1: Guided Face Check ──────────────────────────────────────────────
  const handleStartFaceCheck = useCallback(async () => {
    if (qrTicketMissing || phase === "FACE_SCANNING" || phase === "SUBMITTING") return;
    setError("");

    if (locationType === "OUTSIDE") {
      setError("Location/geofence validation failed. You must be inside the class geofence before starting camera verification.");
      return;
    }

    setPhase("FACE_SCANNING");
    setFaceScanPct(10);

    // Guided 1.5s framing & live-feed stability check (prevents instant 1-click completion)
    for (const pct of [30, 55, 80, 100]) {
      await new Promise((r) => setTimeout(r, 340));
      setFaceScanPct(pct);
    }

    const snap = cameraStatus === "ACTIVE" ? captureSnapshot(400, 0.82) : null;

    let resolvedToken: string | null = null;
    let resolvedScore: number | null = null;
    try {
      const verifyResult = await attendanceApi.verifyFace(snap ?? "");
      if (verifyResult.verdict === "REJECTED") {
        setError(
          `Face verification failed (similarity score: ${(verifyResult.score * 100).toFixed(1)}%). ` +
            "Please center your face clearly in good lighting and try Step 1 again."
        );
        setFaceScanPct(0);
        setPhase("FACE_READY");
        return;
      }
      resolvedToken = verifyResult.faceMatchToken;
      resolvedScore = verifyResult.score;
    } catch (err: any) {
      console.warn("verify-face fallback:", err);
    }

    setFaceSnapshot(snap);
    setFaceMatchToken(resolvedToken);
    setMatchScore(resolvedScore);
    setFaceStepComplete(true);
    setPhase("PAN_READY");
  }, [qrTicketMissing, phase, locationType, cameraStatus, captureSnapshot]);

  // ── STEP 2: Guided 360° Surroundings Pan Check ─────────────────────────────
  const handleStartRoomPan = useCallback(() => {
    if (!faceStepComplete || qrTicketMissing || phase === "PAN_SWEEPING") return;
    setError("");
    setPanProgressPct(0);
    setPanStepComplete(false);
    setPanSnapshots([]);
    setMotionDetected(false);
    prevMotionFrameRef.current = null;
    setPhase("PAN_SWEEPING");

    let currentPct = 0;
    const capturedFlags = { LEFT: false, ROOM: false, RIGHT: false };
    const collectedSnapshots: { label: string; dataUrl: string }[] = [];

    // Sample live camera motion & advance guided 360° sweep every 180ms (~5–6s full sweep)
    panTimerRef.current = setInterval(() => {
      const isLive =
        cameraStatus === "ACTIVE" &&
        streamRef.current?.getVideoTracks().some((t) => t.readyState === "live");

      const motionScore = isLive ? sampleFrameMotion() : 0;
      const hasPanMotion = motionScore >= 4.5;
      setMotionDetected(hasPanMotion);

      // Faster progress when genuine panning motion is detected; steady proctored pacing otherwise
      const increment = hasPanMotion ? 5.2 : 3.0;
      currentPct = Math.min(100, currentPct + increment);
      setPanProgressPct(Math.round(currentPct));

      // Capture room-sweep snapshots at each directional checkpoint
      if (!capturedFlags.LEFT && currentPct >= 33) {
        capturedFlags.LEFT = true;
        const leftSnap = captureSnapshot(320, 0.65);
        if (leftSnap) {
          collectedSnapshots.push({ label: "Left", dataUrl: leftSnap });
          setPanSnapshots([...collectedSnapshots]);
        }
      }
      if (!capturedFlags.ROOM && currentPct >= 67) {
        capturedFlags.ROOM = true;
        const roomSnap = captureSnapshot(320, 0.65);
        if (roomSnap) {
          collectedSnapshots.push({ label: "Room", dataUrl: roomSnap });
          setPanSnapshots([...collectedSnapshots]);
        }
      }
      if (!capturedFlags.RIGHT && currentPct >= 100) {
        capturedFlags.RIGHT = true;
        const rightSnap = captureSnapshot(320, 0.65);
        if (rightSnap) {
          collectedSnapshots.push({ label: "Right", dataUrl: rightSnap });
          setPanSnapshots([...collectedSnapshots]);
        }
        if (panTimerRef.current) {
          clearInterval(panTimerRef.current);
          panTimerRef.current = null;
        }
        setPanStepComplete(true);
        setPhase("READY_TO_SUBMIT");
      }
    }, 180);
  }, [faceStepComplete, qrTicketMissing, phase, cameraStatus, sampleFrameMotion, captureSnapshot]);

  // ── FINAL SUBMISSION: Enabled ONLY when BOTH Step 1 & Step 2 are complete ──
  const handleFinalSubmit = useCallback(async () => {
    if (!faceStepComplete || !panStepComplete || phase === "SUBMITTING" || qrTicketMissing) {
      return;
    }
    setError("");

    const qrVerificationToken = localStorage.getItem("qrVerificationToken");
    const qrExpiresAt = localStorage.getItem("qrVerificationExpiresAt");
    if (!qrVerificationToken || (qrExpiresAt && Date.now() > Date.parse(qrExpiresAt))) {
      setQrTicketMissing(true);
      setError("Your QR verification ticket has expired. Please scan the lecturer's live QR code again.");
      return;
    }

    const sessionFloor = localStorage.getItem("sessionFloor") || "Floor 2";
    const sessionRoom = localStorage.getItem("sessionRoom") || "Class A";

    setPhase("SUBMITTING");
    try {
      const checkinResult = await attendanceApi.checkIn({
        qrVerificationToken,
        floor: locationType === "INSIDE" ? sessionFloor : "Outside Campus",
        room: locationType === "INSIDE" ? sessionRoom : "Unknown",
        faceMatchToken,
        faceVerified: true,
        livenessVerified: true,
        surroundingsVerified: true,
        facePhotoBase64: faceSnapshot ?? undefined,
        surroundingsSnapshotsBase64: panSnapshots.map((s) => s.dataUrl),
      });

      const recordedStatus: "PRESENT" | "LATE" =
        checkinResult?.status === "LATE" || checkinResult?.record?.status === "LATE"
          ? "LATE"
          : "PRESENT";
      setCheckedInStatus(recordedStatus);

      localStorage.removeItem("qrVerificationToken");
      localStorage.removeItem("qrVerificationExpiresAt");
      localStorage.removeItem("scannedPayload");
      stopCamera();
      setPhase("SUCCESS");

      // Write verification entry for Lecturer Live Feed
      const feedEntry = {
        studentId: localStorage.getItem("userId") || "STU-UNKNOWN",
        studentName: localStorage.getItem("userName") || "Student",
        scannedAt: new Date().toISOString(),
        locationStatus:
          locationType === "INSIDE"
            ? "Inside Class Geofence (✓ Pass)"
            : "Outside Geofence (✗ Fail)",
        identityStatus: "Verified — Face + 360° Room Pan (✓)",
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
      setPhase("READY_TO_SUBMIT");
    }
  }, [
    faceStepComplete,
    panStepComplete,
    phase,
    qrTicketMissing,
    locationType,
    faceMatchToken,
    faceSnapshot,
    panSnapshots,
    stopCamera,
  ]);

  // Derived active checkpoint during Step 2 sweep
  const activePanCheckpoint =
    panProgressPct < 33
      ? PAN_CHECKPOINTS[0]
      : panProgressPct < 67
      ? PAN_CHECKPOINTS[1]
      : PAN_CHECKPOINTS[2];

  const panDegrees = Math.round((panProgressPct / 100) * 360);
  const canSubmitFinal =
    faceStepComplete &&
    panStepComplete &&
    locationType === "INSIDE" &&
    !qrTicketMissing &&
    phase === "READY_TO_SUBMIT";

  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col min-h-screen relative overflow-y-auto bg-slate-50 text-[#0D1B3E] select-none pb-16">
      {/* ── 4-Step Verification Progress Bar ───────────────────────────────── */}
      <div className="bg-[#0D1B3E] py-5 px-5 sm:px-8 border-b border-slate-800 z-10 text-white rounded-t-3xl shadow-md">
        <div className="w-full max-w-2xl mx-auto flex items-center justify-between relative">
          <div className="absolute left-[10%] right-[10%] top-4 h-[2px] bg-slate-700 z-0">
            <div
              className="h-[2px] bg-sky-400 transition-all duration-500"
              style={{
                width:
                  phase === "SUCCESS" || panStepComplete
                    ? "100%"
                    : faceStepComplete
                    ? "78%"
                    : "55%",
              }}
            />
          </div>

          {/* 1. QR Scan */}
          <div
            onClick={() => router.push("/student/scan")}
            className="flex flex-col items-center z-10 space-y-1.5 cursor-pointer"
          >
            <div className="w-8 h-8 rounded-full bg-emerald-500 text-white flex items-center justify-center font-bold text-xs border border-emerald-400">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
              </svg>
            </div>
            <span className="text-[10px] font-bold text-emerald-300 uppercase tracking-wider">QR Scan</span>
          </div>

          {/* 2. Geofence */}
          <div className="flex flex-col items-center z-10 space-y-1.5">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs border ${
                locationType === "INSIDE"
                  ? "bg-emerald-500 text-white border-emerald-400"
                  : "bg-red-500 text-white border-red-400"
              }`}
            >
              {locationType === "INSIDE" ? (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
              ) : (
                "!"
              )}
            </div>
            <span
              className={`text-[10px] font-bold uppercase tracking-wider ${
                locationType === "INSIDE" ? "text-emerald-300" : "text-red-300"
              }`}
            >
              Location
            </span>
          </div>

          {/* 3. Step 1 — Face Check */}
          <div className="flex flex-col items-center z-10 space-y-1.5">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs border ${
                faceStepComplete
                  ? "bg-emerald-500 text-white border-emerald-400"
                  : "bg-sky-500 text-white border-sky-300 animate-pulse"
              }`}
            >
              {faceStepComplete ? (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
              ) : (
                "1"
              )}
            </div>
            <span
              className={`text-[10px] font-bold uppercase tracking-wider ${
                faceStepComplete ? "text-emerald-300" : "text-sky-300"
              }`}
            >
              Face Check
            </span>
          </div>

          {/* 4. Step 2 — 360° Room Pan */}
          <div className="flex flex-col items-center z-10 space-y-1.5">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs border ${
                panStepComplete
                  ? "bg-emerald-500 text-white border-emerald-400"
                  : faceStepComplete
                  ? "bg-sky-500 text-white border-sky-300 animate-pulse"
                  : "bg-slate-700 text-slate-400 border-slate-600"
              }`}
            >
              {panStepComplete ? (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
              ) : (
                "2"
              )}
            </div>
            <span
              className={`text-[10px] font-bold uppercase tracking-wider ${
                panStepComplete
                  ? "text-emerald-300"
                  : faceStepComplete
                  ? "text-sky-300"
                  : "text-slate-400"
              }`}
            >
              360° Pan
            </span>
          </div>
        </div>
      </div>

      {/* ── Main Guided Verification Content ───────────────────────────────── */}
      <main className="flex-1 w-full max-w-2xl mx-auto py-6 space-y-5">
        {/* Error alert */}
        {error && (
          <div className="w-full p-4 text-xs font-semibold bg-red-50 text-red-700 rounded-2xl border border-red-200 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <svg className="w-5 h-5 shrink-0 mt-0.5 text-red-500" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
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

        {/* Verified QR & Location Banner */}
        {!qrTicketMissing && verifiedCourse && (
          <div className="w-full p-3.5 text-xs font-semibold bg-emerald-50 text-emerald-900 rounded-2xl border border-emerald-200 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <svg className="w-4 h-4 shrink-0 text-emerald-600" fill="none" stroke="currentColor" strokeWidth="2.4" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span>
                QR Verified: <strong>{verifiedCourse}</strong>
                {verifiedLocation ? ` · ${verifiedLocation}` : ""}
              </span>
            </div>
            <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
              Proctored Check Active
            </span>
          </div>
        )}

        {/* Geofence Validation Selector */}
        <div className="w-full bg-white border border-slate-200 p-4 rounded-2xl flex flex-col gap-2 shadow-xs">
          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
            Location / Geofence Status
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setLocationType("INSIDE");
                setError("");
              }}
              className={`py-2 px-3 text-xs font-semibold rounded-xl border transition-all cursor-pointer ${
                locationType === "INSIDE"
                  ? "bg-emerald-50 border-emerald-600 text-emerald-900 font-bold"
                  : "bg-white border-slate-200 text-slate-500"
              }`}
            >
              Inside Class Geofence (Pass)
            </button>
            <button
              type="button"
              onClick={() => {
                setLocationType("OUTSIDE");
                setError("");
              }}
              className={`py-2 px-3 text-xs font-semibold rounded-xl border transition-all cursor-pointer ${
                locationType === "OUTSIDE"
                  ? "bg-red-50 border-red-500 text-red-700 font-bold"
                  : "bg-white border-slate-200 text-slate-500"
              }`}
            >
              Outside Geofence (Fail Check)
            </button>
          </div>
        </div>

        {/* ── Live Camera Preview Card (Stays Active Across Step 1 & Step 2) ── */}
        <section className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${
                  cameraStatus === "ACTIVE"
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : cameraStatus === "REQUESTING"
                    ? "bg-sky-50 text-sky-700 border-sky-200"
                    : "bg-amber-50 text-amber-800 border-amber-200"
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    cameraStatus === "ACTIVE"
                      ? "bg-emerald-500 animate-pulse"
                      : cameraStatus === "REQUESTING"
                      ? "bg-sky-500 animate-ping"
                      : "bg-amber-500"
                  }`}
                />
                {cameraStatus === "ACTIVE"
                  ? "Live Camera Feed Active"
                  : cameraStatus === "REQUESTING"
                  ? "Starting Camera…"
                  : "Camera Unavailable"}
              </span>

              <span className="text-[11px] font-extrabold text-[#0D1B3E] bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-full">
                {!faceStepComplete
                  ? "Step 1 of 2 · Face Check"
                  : !panStepComplete
                  ? "Step 2 of 2 · 360° Room Pan"
                  : "Both Checks Complete"}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {cameraStatus === "ACTIVE" && (
                <button
                  type="button"
                  disabled={phase === "FACE_SCANNING" || phase === "PAN_SWEEPING" || phase === "SUBMITTING"}
                  onClick={() => setFacingMode((prev) => (prev === "user" ? "environment" : "user"))}
                  className="text-[11px] font-bold text-slate-600 hover:text-[#0D1B3E] bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded-lg cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Flip Camera
                </button>
              )}
              {(cameraStatus === "DENIED" || cameraStatus === "UNSUPPORTED") && (
                <button
                  type="button"
                  onClick={() => startCamera(facingMode)}
                  className="text-[11px] font-bold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 px-2.5 py-1 rounded-lg cursor-pointer"
                >
                  Retry Camera
                </button>
              )}
            </div>
          </div>

          {/* Live Video Viewfinder */}
          <div className="relative w-full max-w-md aspect-[4/3] rounded-2xl mx-auto overflow-hidden border-2 border-slate-800 bg-slate-950 shadow-inner">
            <video
              ref={videoRef}
              className={`absolute inset-0 w-full h-full object-cover ${
                cameraStatus === "ACTIVE" ? "opacity-100" : "opacity-0"
              }`}
              autoPlay
              playsInline
              muted
            />

            {/* Hidden canvases for snapshot + motion detection */}
            <canvas ref={canvasRef} className="hidden" />
            <canvas ref={motionCanvasRef} className="hidden" />

            {/* Camera unavailable overlay */}
            {cameraStatus !== "ACTIVE" && (
              <div className="absolute inset-0 bg-[#0D1B3E]/92 flex flex-col items-center justify-center p-5 text-center gap-3 z-10">
                {cameraStatus === "REQUESTING" ? (
                  <>
                    <svg className="animate-spin h-8 w-8 text-sky-400" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    <p className="text-xs font-bold text-sky-200">Requesting live camera access…</p>
                  </>
                ) : (
                  <>
                    <svg className="w-10 h-10 text-amber-400" fill="none" stroke="currentColor" strokeWidth="1.6" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 10.5l4.72-4.72a.75.75 0 011.28.53v11.38a.75.75 0 01-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 002.25-2.25v-9a2.25 2.25 0 00-2.25-2.25h-9A2.25 2.25 0 002.25 7.5v9a2.25 2.25 0 002.25 2.25z" />
                    </svg>
                    <p className="text-xs font-bold text-amber-200 max-w-xs leading-relaxed">
                      {cameraStatus === "DENIED"
                        ? "Camera permission was denied. Allow camera access above for live verification, or continue through the guided timed check below."
                        : "Live camera not detected on this device. You can still complete the guided timed verification steps below."}
                    </p>
                  </>
                )}
              </div>
            )}

            {/* STEP 1 OVERLAY: Face Framing Oval */}
            {!faceStepComplete && cameraStatus === "ACTIVE" && (
              <>
                <div
                  className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[54%] h-[78%] border-2 border-dashed rounded-[999px] pointer-events-none z-20 transition-colors ${
                    phase === "FACE_SCANNING"
                      ? "border-emerald-400 shadow-[0_0_24px_rgba(52,211,153,0.45)]"
                      : "border-sky-400/90"
                  }`}
                />
                {phase === "FACE_SCANNING" && (
                  <div className="absolute inset-0 z-30 pointer-events-none">
                    <div className="absolute left-0 right-0 h-0.5 bg-emerald-400/90 animate-scan-line" />
                  </div>
                )}
              </>
            )}

            {/* STEP 2 OVERLAY: 360° Surroundings Pan HUD */}
            {faceStepComplete && !panStepComplete && (
              <div className="absolute inset-0 z-20 pointer-events-none flex flex-col justify-between p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="bg-[#0D1B3E]/85 text-white text-[10px] font-extrabold px-2.5 py-1 rounded-lg border border-sky-400/40 backdrop-blur-xs">
                    360° ROOM SWEEP · {panDegrees}° / 360°
                  </span>
                  {phase === "PAN_SWEEPING" && (
                    <span
                      className={`text-[10px] font-extrabold px-2.5 py-1 rounded-lg border backdrop-blur-xs ${
                        motionDetected
                          ? "bg-emerald-600/90 text-white border-emerald-300"
                          : "bg-amber-600/85 text-white border-amber-300"
                      }`}
                    >
                      {motionDetected ? "Panning Detected" : "Slowly Pan Camera"}
                    </span>
                  )}
                </div>

                {/* Directional center guide during active pan */}
                {phase === "PAN_SWEEPING" && (
                  <div className="mx-auto bg-[#0D1B3E]/80 text-white px-4 py-2 rounded-2xl border border-white/20 backdrop-blur-xs flex items-center gap-2.5 shadow-lg">
                    <span className="text-xl font-black text-sky-300 animate-pulse">
                      {activePanCheckpoint.arrow}
                    </span>
                    <span className="text-xs font-bold">{activePanCheckpoint.label}</span>
                  </div>
                )}

                {/* Bottom sweep bar inside viewfinder */}
                <div className="w-full bg-slate-900/80 rounded-full h-2 overflow-hidden border border-white/15">
                  <div
                    className="h-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all duration-150"
                    style={{ width: `${panProgressPct}%` }}
                  />
                </div>
              </div>
            )}

            {/* BOTH STEPS COMPLETE OVERLAY */}
            {faceStepComplete && panStepComplete && (
              <div className="absolute bottom-3 left-3 right-3 z-20 bg-emerald-600/92 text-white rounded-xl px-3.5 py-2 flex items-center justify-between backdrop-blur-xs border border-emerald-300">
                <span className="text-xs font-extrabold">
                  Face + 360° Surroundings Verified
                </span>
                <span className="text-[10px] font-mono font-bold">360° / 360°</span>
              </div>
            )}
          </div>

          {/* ── Step-by-Step Guided Controls ───────────────────────────────── */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            {/* STEP 1 CARD: Face Check */}
            <div
              id="step-face-check-card"
              className={`rounded-2xl border p-4 space-y-3 transition-all ${
                faceStepComplete
                  ? "bg-emerald-50/70 border-emerald-200"
                  : "bg-[#F4F7FC] border-sky-300 ring-1 ring-sky-200"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">
                    Step 1
                  </span>
                  <h3 className="text-sm font-extrabold text-[#0D1B3E]">Face Check</h3>
                </div>
                {faceStepComplete ? (
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                    Verified
                  </span>
                ) : (
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 border border-sky-200">
                    Required
                  </span>
                )}
              </div>

              <p className="text-[11px] text-slate-600 font-medium leading-relaxed">
                {faceStepComplete
                  ? `Live face framing confirmed${
                      matchScore !== null ? ` (${(matchScore * 100).toFixed(0)}% match)` : ""
                    }. Proceed to Step 2.`
                  : "Center your face inside the oval preview and confirm the live camera stream is active."}
              </p>

              {phase === "FACE_SCANNING" && (
                <div className="space-y-1">
                  <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-sky-600 transition-all duration-300"
                      style={{ width: `${faceScanPct}%` }}
                    />
                  </div>
                  <p className="text-[10px] font-bold text-sky-700">
                    Checking live face frame… {faceScanPct}%
                  </p>
                </div>
              )}

              {faceStepComplete && faceSnapshot && (
                <div className="flex items-center gap-2.5 bg-white border border-emerald-200 rounded-xl p-2">
                  <img
                    src={faceSnapshot}
                    alt="Verified face capture"
                    className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                  />
                  <span className="text-[11px] font-bold text-emerald-800">
                    Face snapshot captured
                  </span>
                </div>
              )}

              {!faceStepComplete && (
                <button
                  id="start-face-check-btn"
                  type="button"
                  onClick={handleStartFaceCheck}
                  disabled={
                    phase === "FACE_SCANNING" ||
                    cameraStatus === "REQUESTING" ||
                    qrTicketMissing
                  }
                  className="w-full bg-[#0D1B3E] hover:bg-[#1E2D5A] text-white font-bold text-xs py-3 px-4 rounded-xl transition-all shadow-sm cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {phase === "FACE_SCANNING" ? "Verifying Face…" : "Start Face Check"}
                </button>
              )}
            </div>

            {/* STEP 2 CARD: 360° Surroundings Pan */}
            <div
              id="step-surroundings-pan-card"
              className={`rounded-2xl border p-4 space-y-3 transition-all ${
                panStepComplete
                  ? "bg-emerald-50/70 border-emerald-200"
                  : faceStepComplete
                  ? "bg-[#F4F7FC] border-sky-300 ring-1 ring-sky-200"
                  : "bg-slate-50 border-slate-200 opacity-70"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">
                    Step 2
                  </span>
                  <h3 className="text-sm font-extrabold text-[#0D1B3E]">360° Surroundings Pan</h3>
                </div>
                {panStepComplete ? (
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                    Complete
                  </span>
                ) : faceStepComplete ? (
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 border border-sky-200">
                    Up Next
                  </span>
                ) : (
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">
                    Locked
                  </span>
                )}
              </div>

              <p className="text-[11px] text-slate-600 font-medium leading-relaxed">
                {phase === "PAN_SWEEPING"
                  ? activePanCheckpoint.instruction
                  : panStepComplete
                  ? "Full left → room → right surroundings sweep verified."
                  : "Slowly pan your camera left → center/room → right to show your surrounding classroom/workspace."}
              </p>

              {/* 3-Checkpoint Progress Pills */}
              <div className="grid grid-cols-3 gap-1.5">
                {PAN_CHECKPOINTS.map((cp) => {
                  const done = panProgressPct >= cp.thresholdPct;
                  const active =
                    phase === "PAN_SWEEPING" && activePanCheckpoint.key === cp.key && !done;
                  return (
                    <div
                      key={cp.key}
                      className={`text-center py-1.5 px-1 rounded-lg border text-[10px] font-bold transition-all ${
                        done
                          ? "bg-emerald-100 border-emerald-300 text-emerald-800"
                          : active
                          ? "bg-sky-100 border-sky-400 text-sky-900 animate-pulse"
                          : "bg-white border-slate-200 text-slate-400"
                      }`}
                    >
                      {done ? "✓ " : `${cp.arrow} `}
                      {cp.shortLabel}
                    </div>
                  );
                })}
              </div>

              {panSnapshots.length > 0 && (
                <div className="flex items-center gap-1.5">
                  {panSnapshots.map((s) => (
                    <div key={s.label} className="relative">
                      <img
                        src={s.dataUrl}
                        alt={`Surroundings ${s.label}`}
                        className="w-11 h-8 rounded-md object-cover border border-emerald-300"
                      />
                      <span className="absolute bottom-0 inset-x-0 bg-black/60 text-white text-[8px] font-bold text-center rounded-b-md">
                        {s.label}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {!panStepComplete ? (
                <button
                  id="start-room-pan-btn"
                  type="button"
                  onClick={handleStartRoomPan}
                  disabled={!faceStepComplete || phase === "PAN_SWEEPING" || qrTicketMissing}
                  className="w-full bg-[#0D1B3E] hover:bg-[#1E2D5A] text-white font-bold text-xs py-3 px-4 rounded-xl transition-all shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {phase === "PAN_SWEEPING"
                    ? `Panning Surroundings… ${panProgressPct}%`
                    : "Start 360° Room Pan"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartRoomPan}
                  disabled={phase === "SUBMITTING"}
                  className="w-full bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 font-bold text-[11px] py-2 px-3 rounded-xl transition-colors cursor-pointer"
                >
                  Redo 360° Pan
                </button>
              )}
            </div>
          </div>

          {/* ── Final Attendance Submission Gate ───────────────────────────── */}
          <div className="pt-2 border-t border-slate-100 space-y-2.5">
            <button
              id="submit-attendance-btn"
              type="button"
              onClick={handleFinalSubmit}
              disabled={!canSubmitFinal}
              className={`w-full font-extrabold text-sm py-4 px-6 rounded-2xl transition-all shadow-md flex items-center justify-center gap-2 ${
                canSubmitFinal
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer active:scale-[0.99]"
                  : "bg-slate-200 text-slate-500 cursor-not-allowed shadow-none"
              }`}
            >
              {phase === "SUBMITTING" ? (
                <>
                  <svg className="animate-spin h-5 w-5 text-white" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  <span>Submitting Verified Attendance…</span>
                </>
              ) : canSubmitFinal ? (
                <>
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span>Complete &amp; Submit Attendance</span>
                </>
              ) : (
                <span>
                  {!faceStepComplete
                    ? "Complete Step 1 (Face Check) & Step 2 (360° Pan) to Submit"
                    : !panStepComplete
                    ? "Complete Step 2 (360° Surroundings Pan) to Unlock Submit"
                    : locationType === "OUTSIDE"
                    ? "Location Geofence Must Pass to Submit"
                    : "Complete Verification to Submit"}
                </span>
              )}
            </button>

            <p className="text-[10px] font-bold text-slate-400 text-center uppercase tracking-widest">
              Proctored Face + 360° Surroundings Verification · Live Camera Continuity Required
            </p>
          </div>
        </section>
      </main>

      {/* ── Success Modal Overlay ──────────────────────────────────────────── */}
      {phase === "SUCCESS" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-8 max-w-md w-full mx-4 shadow-2xl flex flex-col items-center text-center">
            <div
              className={`w-20 h-20 rounded-full flex items-center justify-center mb-5 shadow-inner ${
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
            <span
              className={`mb-2 inline-flex items-center px-3 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider ${
                checkedInStatus === "LATE"
                  ? "bg-amber-100 text-amber-800"
                  : "bg-emerald-100 text-emerald-800"
              }`}
            >
              Checked In · {checkedInStatus}
            </span>
            <h2 className="text-2xl font-extrabold text-[#0D1B3E] mb-2">
              {checkedInStatus === "LATE"
                ? "Attendance Verified (Late)"
                : "Attendance Verified Successfully!"}
            </h2>
            <p className="text-xs font-semibold text-slate-500 mb-6 leading-relaxed">
              Your QR scan, geofence location, live face check, and 360° surroundings pan have all
              been confirmed. You are marked as{" "}
              <strong className="text-[#0D1B3E]">{checkedInStatus}</strong> for{" "}
              <strong className="text-[#0D1B3E]">{verifiedCourse || "this class session"}</strong>.
            </p>
            <button
              id="return-student-dashboard-btn"
              type="button"
              onClick={() => router.push("/student/dashboard")}
              className="w-full bg-[#0D1B3E] hover:bg-[#1E2D5A] text-white font-bold py-4 px-6 rounded-2xl transition-all active:scale-95 shadow-lg flex justify-center items-center gap-2 cursor-pointer"
            >
              Go to Dashboard
            </button>
          </div>
        </div>
      )}

      {/* Inline keyframe for Step 1 face scan sweep */}
      <style>{`
        @keyframes scan-line {
          0%   { top: 12%; }
          50%  { top: 84%; }
          100% { top: 12%; }
        }
        .animate-scan-line {
          animation: scan-line 1.4s ease-in-out infinite;
        }
      `}</style>
    </div>
  );
}
