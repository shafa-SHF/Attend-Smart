"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { sessionsApi, attendanceApi } from "@/lib/api";
import type { ClassSession, AttendanceRecord } from "@/lib/api";

interface FeedEntry {
  studentId: string;
  studentName: string;
  scannedAt: string;
  locationStatus: string;
  identityStatus: string;
  status: string;
}

export default function LivePanel() {
  const router = useRouter();

  const [session, setSession] = useState<ClassSession | null>(null);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [liveFeed, setLiveFeed] = useState<FeedEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [showQR, setShowQR] = useState(false);

  const presentCount = records.filter((r) => r.status === "PRESENT").length;
  const lateCount = records.filter((r) => r.status === "LATE").length;
  const absentCount = Math.max(0, 10 - (presentCount + lateCount));

  // ── Load active session on mount ────────────────────────────────────────────
  const loadSession = useCallback(async () => {
    try {
      const sessions = await sessionsApi.listActive();
      if (sessions.length > 0) {
        setSession(sessions[0]);
        localStorage.setItem("activeSessionId", sessions[0].id);
      } else {
        setSession(null);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  // ── Poll DB records every 4 s ────────────────────────────────────────────────
  useEffect(() => {
    if (!session) return;
    const fetch_ = async () => {
      try {
        const data = await attendanceApi.bySession(session.id);
        setRecords(data);
      } catch (_) { }
    };
    fetch_();
    const interval = setInterval(fetch_, 4000);
    return () => clearInterval(interval);
  }, [session]);

  // ── Poll live feed from localStorage every 2 s ───────────────────────────────
  useEffect(() => {
    if (!session) return;
    const sync = () => {
      try {
        const raw = localStorage.getItem("live_verification_feed");
        if (raw) setLiveFeed(JSON.parse(raw));
      } catch (_) { }
    };
    sync();
    const interval = setInterval(sync, 2000);
    return () => clearInterval(interval);
  }, [session]);

  // ── Close session ────────────────────────────────────────────────────────────
  const handleClose = async () => {
    if (!session) return;
    try {
      await sessionsApi.close(session.id);
      localStorage.removeItem("activeSessionId");
      localStorage.removeItem("live_verification_feed");
      router.push("/lecturer/dashboard");
    } catch (err: any) {
      alert(err.message || "Failed to close session.");
    }
  };

  const downloadQR = () => {
    const svg = document.querySelector("#qr-code-wrapper svg");
    if (!svg) return;
    const svgData = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([svgData], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `session-qr-${session?.courseName.replace(/\s+/g, '-') || 'live'}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const formatTime = (iso: string) =>
    new Date(iso).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

  // ── Loading state ────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[#F4F7FC]">
        <svg className="animate-spin h-8 w-8 text-[#0D1B3E]" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
        </svg>
      </div>
    );
  }

  // ── No active session ────────────────────────────────────────────────────────
  if (!session) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-[#F4F7FC] gap-5 text-center px-6">
        <div className="w-16 h-16 rounded-2xl bg-white border border-slate-200 flex items-center justify-center shadow-sm">
          <svg className="w-8 h-8 text-slate-400" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9.348 14.651a3.75 3.75 0 010-5.303m5.304-.001a3.75 3.75 0 010 5.304m-7.425 2.122a6.75 6.75 0 010-9.546m9.546 0a6.75 6.75 0 010 9.546M5.106 18.894c-3.808-3.808-3.808-9.98 0-13.789m13.788 0c3.808 3.808 3.808 9.981 0 13.789M12 12h.008v.008H12V12zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />
          </svg>
        </div>
        <div>
          <h2 className="text-lg font-extrabold text-[#0D1B3E]">No Active Session</h2>
          <p className="text-xs text-slate-500 mt-1 font-medium max-w-[240px]">
            Start a session from the dashboard to see the live panel here.
          </p>
        </div>
        <button
          onClick={() => router.push("/lecturer/dashboard")}
          className="bg-[#0D1B3E] hover:bg-[#1E2D5A] text-white font-bold text-xs py-3 px-6 rounded-2xl transition-all cursor-pointer"
        >
          Go to Dashboard
        </button>
      </div>
    );
  }

  // ── Live panel ───────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[#F4F7FC] select-none pb-8">

      {/* Header */}
      <header className="bg-[#0D1B3E] text-white px-5 py-4 flex items-center justify-between sticky top-0 z-20 shadow-md">
        <button onClick={() => router.push("/lecturer/dashboard")} className="flex items-center gap-2 text-sky-400 font-bold text-xs cursor-pointer">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
          </svg>
          Dashboard
        </button>
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span className="text-xs font-bold text-emerald-400 uppercase tracking-widest">Live</span>
        </div>
      </header>

      <main className="max-w-[520px] mx-auto px-4 pt-5 space-y-4">

        {/* Session banner */}
        <div className="bg-[#4FD1C5] rounded-2xl p-4 text-white shadow-md">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-full bg-teal-700/30 flex items-center justify-center">
              <svg className="w-5 h-5 animate-pulse" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9.3 3.076A9.002 9.002 0 0121 11.25c0 4.156-2.825 7.654-6.68 8.643a8.953 8.953 0 01-3.61.121c-.482-.093-.943-.284-1.353-.556l-3.32 2.21a.75.75 0 01-1.123-.626V18.75a9.002 9.002 0 01-.634-15.674z" />
              </svg>
            </div>
            <div>
              <p className="text-xs font-bold text-teal-100 uppercase tracking-widest">Active Session</p>
              <h2 className="text-sm font-extrabold">{session.courseName}</h2>
              <p className="text-[10px] text-teal-100 mt-0.5">{session.floor} · {session.room}</p>
            </div>
          </div>
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold text-teal-800">STUDENTS: {records.length}</p>
            <div className="flex gap-2">
              <button
                onClick={handleClose}
                className="bg-red-600 hover:bg-red-700 text-white font-bold py-1.5 px-3 rounded-xl text-[10px] transition-all"
              >
                Close Session
              </button>
            </div>
          </div>
        </div>

        {/* Embedded QR Code */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 flex flex-col items-center justify-center space-y-4">
          <p className="text-xs font-extrabold text-[#0D1B3E] uppercase tracking-widest">Session QR Code</p>
          <div id="qr-code-wrapper" className="bg-[#F4F7FC] p-3 rounded-xl border border-slate-200">
            <QRCodeSVG value={session.qrCodePayload} size={160} />
          </div>
          <div className="text-center">
            <p className="text-[10px] font-mono text-slate-400 mb-3">Scan to check in</p>
            <button
              onClick={downloadQR}
              className="bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-xs py-2 px-4 rounded-xl transition-all inline-flex items-center gap-2 cursor-pointer border border-slate-200"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
              Download QR SVG
            </button>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Present", count: presentCount, bg: "bg-green-100", text: "text-green-800", num: "text-green-900", icon: "M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z", sub: "On time" },
            { label: "Late", count: lateCount, bg: "bg-orange-100", text: "text-orange-800", num: "text-orange-900", icon: "M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z", sub: "< 15 min" },
            { label: "Absent", count: absentCount, bg: "bg-red-100", text: "text-red-800", num: "text-red-900", icon: "M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z", sub: "No check-in" },
          ].map(({ label, count, bg, text, num, icon, sub }) => (
            <div key={label} className={`${bg} rounded-xl p-3 text-center shadow-sm`}>
              <svg className={`w-5 h-5 ${text} mx-auto mb-1`} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d={icon} />
              </svg>
              <p className={`text-xl font-black ${num}`}>{count}</p>
              <p className={`text-[9px] font-bold ${text} uppercase tracking-wide`}>{label}</p>
              <p className={`text-[9px] ${text} opacity-70`}>{sub}</p>
            </div>
          ))}
        </div>

        {/* Live feed */}
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <p className="text-xs font-extrabold text-[#0D1B3E]">Live Check-in Feed</p>
            <span className="flex items-center gap-1 text-[9px] font-bold text-emerald-600 uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Live
            </span>
          </div>
          {liveFeed.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-8 font-medium">Waiting for students…</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {liveFeed.map((entry, idx) => (
                <div key={idx} className="flex items-center justify-between px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-full bg-[#0D1B3E] text-white text-[10px] font-black flex items-center justify-center shrink-0">
                      {entry.studentName.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-[#0D1B3E]">{entry.studentName}</p>
                      <p className="text-[9px] text-slate-400">{formatTime(entry.scannedAt)}</p>
                    </div>
                  </div>
                  <span className={`text-[9px] font-bold px-2 py-0.5 rounded-md uppercase border ${entry.status === "PRESENT"
                    ? "bg-emerald-50 text-emerald-700 border-emerald-100"
                    : "bg-orange-50 text-orange-700 border-orange-100"
                    }`}>
                    {entry.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

    </div>
  );
}
