"use client";

import { useEffect, useState } from "react";
import Header from "@/components/Header";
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

export default function LecturerDashboard() {
  // ── Session states ──────────────────────────────────────────────────────────
  const [isSessionActive, setIsSessionActive] = useState<boolean>(false);
  const [classSubject, setClassSubject] = useState<string>("Advanced Algorithm Analysis");
  const [floor, setFloor] = useState<string>("Floor 2");
  const [room, setRoom] = useState<string>("Class A");
  const [sessionData, setSessionData] = useState<ClassSession | null>(null);
  const [showQrModal, setShowQrModal] = useState<boolean>(false);

  // ── Attendance states ───────────────────────────────────────────────────────
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const [liveFeed, setLiveFeed] = useState<FeedEntry[]>([]);

  // Poll DB records every 4 s when session is live
  useEffect(() => {
    if (!isSessionActive) return;
    const fetch_ = async () => {
      try {
        const sessionId = localStorage.getItem("activeSessionId");
        if (!sessionId) return;
        const data = await attendanceApi.bySession(sessionId);
        setRecords(data);
      } catch (err) {
        console.error(err);
      }
    };
    fetch_();
    const interval = setInterval(fetch_, 4000);
    return () => clearInterval(interval);
  }, [isSessionActive]);

  // Poll live verification feed from localStorage every 2 s
  useEffect(() => {
    if (!isSessionActive) return;
    const sync = () => {
      try {
        const raw = localStorage.getItem("live_verification_feed");
        if (raw) setLiveFeed(JSON.parse(raw));
      } catch (_) {}
    };
    sync();
    const interval = setInterval(sync, 2000);
    return () => clearInterval(interval);
  }, [isSessionActive]);

  // ── Handlers ────────────────────────────────────────────────────────────────
  const handleStartSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!classSubject || !room || !floor) {
      alert("Please fill in all class details before starting.");
      return;
    }

    setLoading(true);
    try {
      const data = await sessionsApi.create({ courseName: classSubject, room, floor });
      localStorage.setItem("activeSessionId", data.id);
      localStorage.removeItem("live_verification_feed");
      setLiveFeed([]);
      setSessionData(data);
      setIsSessionActive(true);
    } catch (err: any) {
      setError(err.message || "Failed to communicate with backend.");
    } finally {
      setLoading(false);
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
    a.download = `session-qr-${classSubject.replace(/\s+/g, '-')}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCloseSession = async () => {
    const sessionId = localStorage.getItem("activeSessionId");
    if (!sessionId) return;
    setLoading(true);
    try {
      await sessionsApi.close(sessionId);
      localStorage.removeItem("activeSessionId");
      localStorage.removeItem("live_verification_feed");
      setIsSessionActive(false);
      setRecords([]);
      setLiveFeed([]);
      setSessionData(null);
    } catch (err: any) {
      setError(err.message || "Failed to close session.");
    } finally {
      setLoading(false);
    }
  };

  // ── Derived counts ──────────────────────────────────────────────────────────
  const presentCount = records.filter((r) => r.status === "PRESENT").length;
  const lateCount    = records.filter((r) => r.status === "LATE").length;
  const absentCount  = Math.max(0, 10 - (presentCount + lateCount));

  // ══════════════════════════════════════════════════════════════════════════════
  // VIEW: Control room (no active session)
  // ══════════════════════════════════════════════════════════════════════════════
  const renderControlRoom = () => (
    <div className="flex-1 flex flex-col pb-24 select-none text-[#0D1B3E]">
      <Header />
      <main className="flex-1 p-6 sm:p-8 max-w-[650px] w-full mx-auto space-y-6">
        <div>
          <h2 className="text-2xl font-extrabold">Lecturer Control Room</h2>
          <p className="text-slate-500 text-xs font-semibold mt-1">
            Deploy and track class attendance in real-time.
          </p>
        </div>

        {error && (
          <div className="p-4 text-xs font-semibold bg-red-50 text-red-600 rounded-2xl border border-red-100 flex items-center gap-2">
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleStartSession} className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-4">
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-500 mb-2">
            Deploy New Attendance Session
          </h3>

          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5">
              Class Subject
            </label>
            <input
              type="text"
              value={classSubject}
              onChange={(e) => setClassSubject(e.target.value)}
              required
              className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-4 py-3 text-xs font-bold text-[#0D1B3E] focus:outline-none focus:border-[#0D1B3E]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5">FLOOR</label>
              <select
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
                required
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-4 py-3 text-xs font-bold text-[#0D1B3E] focus:outline-none"
              >
                <option>Floor 2</option>
                <option>Floor 3</option>
                <option>Floor 4</option>
                <option>Floor 5</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5">ROOM</label>
              <select
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                required
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-4 py-3 text-xs font-bold text-[#0D1B3E] focus:outline-none"
              >
                <option>Class A</option>
                <option>Class B</option>
                <option>Class C</option>
                <option>Class D</option>
                <option>Class E</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-emerald-500 hover:bg-emerald-600 text-white font-bold py-4 rounded-2xl transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {loading ? "Launching…" : "Broadcast Class Session"}
          </button>
        </form>
      </main>
    </div>
  );

  // ══════════════════════════════════════════════════════════════════════════════
  // VIEW: Active panel (session is live)
  // ══════════════════════════════════════════════════════════════════════════════
  const renderActivePanel = () => (
    <div className="flex-1 flex flex-col pb-24 select-none text-[#0D1B3E]">
      <Header />
      <main className="flex-1 p-6 sm:p-8 max-w-[800px] w-full mx-auto space-y-6">

        {/* Teal session banner */}
        <div className="bg-[#4FD1C5] text-white rounded-3xl p-5 shadow-lg flex flex-col md:flex-row items-center justify-between border border-teal-300 gap-4">
          <div className="flex gap-4 items-center z-10 w-full md:w-auto">
            <div className="w-12 h-12 bg-teal-700/30 rounded-full flex items-center justify-center shrink-0">
              <svg className="w-6 h-6 animate-pulse" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9.3 3.076A9.002 9.002 0 0121 11.25c0 4.156-2.825 7.654-6.68 8.643a8.953 8.953 0 01-3.61.121c-.482-.093-.943-.284-1.353-.556l-3.32 2.21a.75.75 0 01-1.123-.626V18.75a9.002 9.002 0 01-.634-15.674z" />
              </svg>
            </div>
            <div>
              <h3 className="text-base font-extrabold">Active Session: {classSubject}</h3>
              <p className="text-[10px] font-bold text-teal-50 opacity-90 mt-0.5">
                Live Attendance Tracking · {floor} · {room}
              </p>
              <p className="text-[10px] font-extrabold text-teal-800 mt-1">
                STUDENTS CHECKED IN: {records.length}
              </p>
            </div>
          </div>

          <div className="flex gap-2 flex-wrap">
              <button
                onClick={handleCloseSession}
                disabled={loading}
                className="bg-red-600 hover:bg-red-700 text-white font-bold py-2 px-4 rounded-xl text-xs transition-all disabled:opacity-60"
              >
              {loading ? "Closing…" : "Close Session"}
            </button>
          </div>
        </div>

        {/* Embedded QR Code */}
        {sessionData && (
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 flex flex-col items-center justify-center space-y-4">
            <p className="text-xs font-extrabold text-[#0D1B3E] uppercase tracking-widest">Session QR Code</p>
            <div id="qr-code-wrapper" className="bg-[#F4F7FC] p-4 rounded-xl border border-slate-200">
              <QRCodeSVG value={sessionData.qrCodePayload} size={180} />
            </div>
            <div className="text-center">
              <p className="text-[10px] font-mono text-slate-500 font-bold">{sessionData.qrCodePayload}</p>
              <p className="text-[10px] font-mono text-slate-400 mt-0.5 mb-3">Scan to check in</p>
              <button 
                onClick={downloadQR}
                className="bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-xs py-2 px-4 rounded-xl transition-all inline-flex items-center gap-2 cursor-pointer border border-slate-200"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                Download QR SVG
              </button>
            </div>
          </div>
        )}

        {/* Stats cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { label: "Present", count: presentCount, color: "green",  icon: "M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z",  sub: "Checked in on time" },
            { label: "Late",    count: lateCount,    color: "orange", icon: "M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z",                sub: "Within 15 min window" },
            { label: "Absent",  count: absentCount,  color: "red",    icon: "M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z", sub: "No check-in detected" },
          ].map(({ label, count, color, icon, sub }) => (
            <div key={label} className={`bg-${color}-100 border border-${color}-200 rounded-xl p-4 shadow-sm`}>
              <div className="flex items-center justify-between mb-2">
                <h4 className={`text-sm font-semibold text-${color}-800`}>{label}</h4>
                <svg className={`w-5 h-5 text-${color}-500`} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d={icon} />
                </svg>
              </div>
              <p className={`text-2xl font-bold text-${color}-900`}>{count}</p>
              <p className={`text-xs text-${color}-600 mt-1`}>{sub}</p>
            </div>
          ))}
        </div>

        {/* Live verification feed (from localStorage) */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h4 className="text-sm font-extrabold text-[#0D1B3E]">Live Student Feed</h4>
              <p className="text-[10px] text-slate-400 font-medium mt-0.5">Real-time check-in stream</p>
            </div>
            <span className="flex items-center gap-1.5 text-[10px] font-bold text-emerald-600 uppercase tracking-widest">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              LIVE
            </span>
          </div>
          {liveFeed.length === 0 ? (
            <div className="py-10 text-center text-slate-400 text-xs font-medium">
              Waiting for students to check in…
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {liveFeed.map((entry, idx) => (
                <div key={idx} className="px-5 py-3.5 flex items-center justify-between hover:bg-slate-50 transition-all">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-[#0D1B3E] text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                      {entry.studentName.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-[#0D1B3E]">{entry.studentName}</p>
                      <p className="text-[10px] text-slate-400 font-medium">
                        {new Date(entry.scannedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                        {" · "}{entry.locationStatus}
                      </p>
                    </div>
                  </div>
                  <span className={`text-[9px] font-bold px-2.5 py-1 rounded-lg uppercase tracking-wider border ${
                    entry.status === "PRESENT"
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

        {/* DB-confirmed records */}
        {records.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <h4 className="text-sm font-extrabold text-[#0D1B3E]">Confirmed Records</h4>
              <p className="text-[10px] text-slate-400 font-medium mt-0.5">Verified by backend database</p>
            </div>
            <div className="divide-y divide-slate-100">
              {records.map((rec) => (
                <div key={rec.id} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-mono text-slate-400">{rec.studentId.slice(-10)}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {new Date(rec.timestamp).toLocaleTimeString()} · {rec.verificationMethods?.join(" + ")}
                    </p>
                  </div>
                  <span className={`text-[9px] font-bold px-2.5 py-1 rounded-lg uppercase tracking-wider border ${
                    rec.status === "PRESENT" ? "bg-emerald-50 text-emerald-700 border-emerald-100"
                    : rec.status === "LATE"    ? "bg-orange-50 text-orange-700 border-orange-100"
                    :                           "bg-red-50 text-red-700 border-red-100"
                  }`}>
                    {rec.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );

  // ── Main return ─────────────────────────────────────────────────────────────
  return (
    <>
      {isSessionActive ? renderActivePanel() : renderControlRoom()}
    </>
  );
}
