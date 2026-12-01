"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { sessionsApi, type LiveQrPayload } from "@/lib/api";

interface RotatingQrDisplayProps {
  sessionId: string;
  courseName?: string;
  size?: number;
  /** Optional wrapper element id for dev static SVG download */
  wrapperId?: string;
}

/**
 * Displays a live session QR code fetched from the lecturer/admin-only
 * `GET /api/sessions/{id}/qr` endpoint.
 *
 * - When `rotationEnabled === true`: automatically refreshes right as each
 *   20-second bucket expires, renders a live countdown & progress bar, and
 *   intentionally omits static SVG download / raw code copy controls.
 * - When `rotationEnabled === false` (dev toggle): shows a Static Dev Mode
 *   indicator and allows downloading the static SVG for local testing.
 */
export default function RotatingQrDisplay({
  sessionId,
  courseName,
  size = 188,
  wrapperId = "live-rotating-qr-wrapper",
}: RotatingQrDisplayProps) {
  const [qr, setQr] = useState<LiveQrPayload | null>(null);
  const [error, setError] = useState<string>("");
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  // Track server-minus-client clock offset so the countdown aligns to server buckets
  const clockOffsetMsRef = useRef<number>(0);
  const fetchingRef = useRef<boolean>(false);

  const fetchLiveQr = useCallback(async () => {
    if (!sessionId || fetchingRef.current) return;
    fetchingRef.current = true;
    try {
      const data = await sessionsApi.getLiveQr(sessionId);
      const clientNow = Date.now();
      const serverIssued = Date.parse(data.issuedAt);
      if (!Number.isNaN(serverIssued)) {
        clockOffsetMsRef.current = serverIssued - clientNow;
      }
      setQr(data);
      setError("");

      if (data.rotationEnabled && data.expiresAt) {
        const expMs = Date.parse(data.expiresAt);
        const serverNow = clientNow + clockOffsetMsRef.current;
        const remaining = Math.max(1, Math.ceil((expMs - serverNow) / 1000));
        setSecondsLeft(remaining);
      } else {
        setSecondsLeft(0);
      }
    } catch (err: any) {
      setError(err?.message || "Unable to load live QR code.");
    } finally {
      fetchingRef.current = false;
    }
  }, [sessionId]);

  // Initial fetch whenever sessionId changes
  useEffect(() => {
    setQr(null);
    setError("");
    fetchLiveQr();
  }, [fetchLiveQr]);

  // Live 1s countdown + automatic bucket rollover refresh
  useEffect(() => {
    if (!qr || !qr.rotationEnabled || !qr.expiresAt) return;

    const expMs = Date.parse(qr.expiresAt);
    if (Number.isNaN(expMs)) return;

    // Schedule exact refresh slightly after server bucket rolls over
    const serverNow = Date.now() + clockOffsetMsRef.current;
    const msUntilRollover = Math.max(500, expMs - serverNow + 250);
    const refreshTimeout = setTimeout(() => {
      fetchLiveQr();
    }, msUntilRollover);

    // Tick the countdown display every 250ms for smooth progress updates
    const tickInterval = setInterval(() => {
      const nowServer = Date.now() + clockOffsetMsRef.current;
      const remaining = Math.max(0, Math.ceil((expMs - nowServer) / 1000));
      setSecondsLeft(remaining);
    }, 250);

    return () => {
      clearTimeout(refreshTimeout);
      clearInterval(tickInterval);
    };
  }, [qr, fetchLiveQr]);

  const downloadStaticSvg = () => {
    const svg = document.querySelector(`#${wrapperId} svg`);
    if (!svg) return;
    const svgData = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([svgData], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const label = (courseName || "session").replace(/\s+/g, "-");
    a.download = `session-qr-${label}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-6 text-center">
        <p className="text-xs font-bold text-red-600 max-w-xs">{error}</p>
        <button
          type="button"
          onClick={fetchLiveQr}
          className="px-4 py-2 rounded-xl text-xs font-bold bg-[#0D1B3E] hover:bg-[#1E2D5A] text-white cursor-pointer"
        >
          Retry Live QR
        </button>
      </div>
    );
  }

  if (!qr) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-8">
        <div
          style={{ width: size + 24, height: size + 24 }}
          className="rounded-xl bg-slate-100 border border-slate-200 animate-pulse flex items-center justify-center"
        >
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
            Loading QR…
          </span>
        </div>
      </div>
    );
  }

  const step = Math.max(1, qr.stepSeconds || 20);
  const progressPct = qr.rotationEnabled
    ? Math.max(0, Math.min(100, (secondsLeft / step) * 100))
    : 100;

  return (
    <div className="flex flex-col items-center justify-center space-y-3.5 w-full">
      {/* Mode badge */}
      {qr.rotationEnabled ? (
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-extrabold tracking-wide">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <span>Dynamic QR · Refreshes in {secondsLeft}s</span>
        </div>
      ) : (
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-extrabold tracking-wide">
          <span>Static QR Mode (Dev Toggle)</span>
        </div>
      )}

      {/* QR SVG */}
      <div
        id={wrapperId}
        className="bg-white p-3.5 rounded-2xl border-2 border-slate-200 shadow-xs"
      >
        <QRCodeSVG
          value={qr.qrCodePayload}
          size={size}
          level="M"
          includeMargin={false}
        />
      </div>

      {/* Countdown progress bar for rotating mode */}
      {qr.rotationEnabled ? (
        <div className="w-full max-w-[240px] space-y-1.5">
          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200/70">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                secondsLeft <= 4 ? "bg-amber-500" : "bg-emerald-500"
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-500 font-medium text-center leading-relaxed">
            Auto-rotates every {qr.stepSeconds}s to prevent photo sharing.
            <br />
            Only enrolled students can scan and verify.
          </p>
        </div>
      ) : (
        <div className="text-center space-y-2">
          <p className="text-xs font-mono text-slate-600 font-bold">
            {qr.qrCodePayload}
          </p>
          <p className="text-[11px] text-slate-400">
            Rotation is disabled via <code>attendsmart.qr.rotation-enabled=false</code>
          </p>
          <button
            type="button"
            onClick={downloadStaticSvg}
            className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs py-2 px-4 rounded-xl transition-all inline-flex items-center gap-2 cursor-pointer border border-slate-200"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
              />
            </svg>
            Download Static QR SVG
          </button>
        </div>
      )}
    </div>
  );
}
