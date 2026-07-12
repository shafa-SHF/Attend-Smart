"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";

import { sessionsApi, attendanceApi } from "@/lib/api";
import type { ClassSession, AttendanceRecord } from "@/lib/api";

interface SessionWithRecords extends ClassSession {
  records: AttendanceRecord[];
  expanded: boolean;
}

const STATUS_BADGE: Record<string, string> = {
  PRESENT: "bg-emerald-50 text-emerald-700 border-emerald-100",
  LATE: "bg-amber-50 text-amber-700 border-amber-100",
  ABSENT: "bg-red-50 text-red-600 border-red-100",
};

export default function LecturerHistoryPage() {
  const router = useRouter();
  const [sessions, setSessions] = useState<SessionWithRecords[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const rawHistory: SessionWithRecords[] = JSON.parse(
        localStorage.getItem("session_history") || "[]"
      );

      const active = await sessionsApi.listActive();
      const activeWithRecords: SessionWithRecords[] = await Promise.all(
        active.map(async (s) => {
          const records = await attendanceApi.bySession(s.id);
          return { ...s, records, expanded: false };
        })
      );

      const activeIds = new Set(activeWithRecords.map((s) => s.id));
      const cached = rawHistory.filter((s) => !activeIds.has(s.id));

      setSessions([...activeWithRecords, ...cached]);
    } catch (err: any) {
      if (err.message && err.message.includes("401")) {
        console.warn("401 suppressed — no active sessions available.");
        setSessions([]);
      } else {
        setError(err.message || "Failed to load session history.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const toggleExpand = async (sessionId: string) => {
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId ? { ...s, expanded: !s.expanded } : s
      )
    );
  };

  const getStatusCount = (records: AttendanceRecord[], status: string) =>
    records.filter((r) => r.status === status).length;

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
      });
    } catch {
      return iso;
    }
  };

  const userName = typeof window !== "undefined" ? localStorage.getItem("userName") || "Lecturer" : "Lecturer";
  const initials = userName.split(" ").map((n: string) => n[0]).join("").slice(0, 2).toUpperCase();

  return (
    <div className="flex-1 flex flex-col min-h-screen bg-white text-[#0D1B3E] select-none pb-24">

      {/* Top Navigation Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-sm">
        <div className="max-w-6xl mx-auto px-6 py-3 flex items-center justify-between">
          {/* Branding */}
          <button
            onClick={() => router.push("/lecturer/dashboard")}
            className="flex items-center gap-2.5 cursor-pointer group"
          >
            <div className="w-8 h-8 rounded-xl bg-[#0D1B3E] flex items-center justify-center">
              <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.26 10.147a60.436 60.436 0 00-.491 6.347A48.627 48.627 0 0112 20.904a48.627 48.627 0 018.232-4.41 60.46 60.46 0 00-.491-6.347m-15.482 0a50.57 50.57 0 00-2.658-.813A59.905 59.905 0 0112 3.493a59.902 59.902 0 0110.399 5.84c-.896.248-1.783.52-2.658.814m-15.482 0A50.697 50.697 0 0112 13.489a50.702 50.702 0 017.74-3.342M6.75 15a.75.75 0 100-1.5.75.75 0 000 1.5zm0 0v-3.675A55.378 55.378 0 0112 8.443m-7.007 11.55A5.981 5.981 0 006.75 15.75v-1.5" />
              </svg>
            </div>
            <span className="text-base font-extrabold text-[#0D1B3E] group-hover:text-sky-600 transition-colors">AttendSmart</span>
          </button>

          {/* Right Nav Links + User Avatar */}
          <div className="flex items-center gap-1">
            {[
              { label: "Dashboard", href: "/lecturer/dashboard" },
              { label: "Session History", href: "/lecturer/history" },
            ].map((item) => (
              <button
                key={item.href}
                onClick={() => router.push(item.href)}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  typeof window !== "undefined" && window.location.pathname === item.href
                    ? "bg-[#0D1B3E] text-white"
                    : "text-slate-500 hover:text-[#0D1B3E] hover:bg-slate-100"
                }`}
              >
                {item.label}
              </button>
            ))}
            <div className="ml-3 flex items-center gap-2 pl-3 border-l border-slate-200">
              <div className="w-8 h-8 rounded-full bg-[#0D1B3E] flex items-center justify-center text-xs font-black text-white">
                {initials}
              </div>
              <div className="hidden sm:block">
                <p className="text-xs font-bold text-[#0D1B3E] leading-none">{userName}</p>
                <p className="text-[10px] text-slate-400 font-semibold mt-0.5">Lecturer</p>
              </div>
              <button
                onClick={() => {
                  localStorage.clear();
                  router.push("/login");
                }}
                title="Logout"
                className="ml-1 w-7 h-7 rounded-lg bg-slate-100 hover:bg-red-50 hover:text-red-500 text-slate-400 flex items-center justify-center transition-all cursor-pointer"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75" />
                </svg>
              </button>
            </div>
          </div>
        </div>

        {/* Page Title Sub-bar */}
        <div className="bg-slate-50 border-t border-slate-100 px-6 py-3">
          <div className="max-w-6xl mx-auto flex items-center justify-between">
            <div>
              <h1 className="text-lg font-extrabold text-[#0D1B3E]">Session History</h1>
              <p className="text-xs text-slate-400 font-semibold mt-0.5">All past and active attendance sessions</p>
            </div>
            <button
              onClick={loadHistory}
              className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center hover:bg-slate-100 transition-all cursor-pointer shadow-sm"
              title="Refresh"
            >
              <svg className="w-4 h-4 text-slate-500" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[650px] w-full mx-auto px-4 py-6 space-y-4">

        {error && (
          <div className="p-4 text-xs font-semibold bg-red-50 text-red-600 rounded-2xl border border-red-100 flex items-center gap-2">
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            {error}
          </div>
        )}

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-24 rounded-2xl bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : sessions.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center space-y-3">
            <div className="w-16 h-16 rounded-2xl bg-[#F4F7FC] flex items-center justify-center">
              <svg className="w-8 h-8 text-slate-400" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <h3 className="text-sm font-bold text-slate-600">No sessions found</h3>
            <p className="text-xs text-slate-400 max-w-[220px]">
              Create an attendance session from the Dashboard and it will appear here.
            </p>
          </div>
        ) : (
          sessions.map((session) => (
            <div
              key={session.id}
              className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm"
            >
              {/* Session Header Row */}
              <button
                onClick={() => toggleExpand(session.id)}
                className="w-full flex items-center justify-between p-5 hover:bg-[#F4F7FC] transition-all cursor-pointer text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    session.isActive
                      ? "bg-emerald-500/10 border border-emerald-300"
                      : "bg-slate-100 border border-slate-200"
                  }`}>
                    <svg className={`w-5 h-5 ${session.isActive ? "text-emerald-500" : "text-slate-400"}`} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 3v11.25A2.25 2.25 0 006 16.5h2.25M3.75 3h-1.5m1.5 0h16.5m0 0h1.5m-1.5 0v11.25A2.25 2.25 0 0118 16.5h-2.25m-7.5 0h7.5m-7.5 0l-1 3m8.5-3l1 3m0 0l.5 1.5m-.5-1.5h-9.5m0 0l-.5 1.5" />
                    </svg>
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-extrabold text-[#0D1B3E] truncate">{session.courseName}</p>
                      {session.isActive && (
                        <span className="flex items-center gap-1 text-[8px] font-bold text-emerald-600 uppercase bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded-full shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                          Live
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-400 mt-0.5 font-mono">
                      {session.createdAt ? formatDate(session.createdAt) : "Unknown date"} · QR: {session.qrCodePayload}
                    </p>
                  </div>
                </div>

                {/* Mini stat pills */}
                <div className="flex items-center gap-1.5 shrink-0 ml-2">
                  <span className="bg-emerald-50 text-emerald-700 border border-emerald-100 text-[9px] font-bold px-2 py-1 rounded-lg">
                    {getStatusCount(session.records, "PRESENT")}P
                  </span>
                  <span className="bg-amber-50 text-amber-700 border border-amber-100 text-[9px] font-bold px-2 py-1 rounded-lg">
                    {getStatusCount(session.records, "LATE")}L
                  </span>
                  <svg
                    className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${session.expanded ? "rotate-180" : ""}`}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                  </svg>
                </div>
              </button>

              {/* Expanded: Attendance Records */}
              {session.expanded && (
                <div className="border-t border-slate-100 bg-[#F9FAFC]">
                  {/* Session meta */}
                  <div className="grid grid-cols-3 gap-3 p-4 border-b border-slate-100">
                    <div className="text-center">
                      <p className="text-xl font-black text-emerald-600">{getStatusCount(session.records, "PRESENT")}</p>
                      <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Present</p>
                    </div>
                    <div className="text-center">
                      <p className="text-xl font-black text-amber-500">{getStatusCount(session.records, "LATE")}</p>
                      <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Late</p>
                    </div>
                    <div className="text-center">
                      <p className="text-xl font-black text-slate-600">{session.records.length}</p>
                      <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Total</p>
                    </div>
                  </div>

                  {session.records.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-6 font-medium">No attendance records for this session.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {session.records.map((r) => (
                        <div key={r.id} className="flex items-center justify-between px-4 py-3">
                          <div>
                            <p className="text-xs font-bold text-[#0D1B3E]">Student ID: <span className="font-mono text-slate-500">{r.studentId.slice(-8)}</span></p>
                            <p className="text-[9px] text-slate-400 mt-0.5">
                              {formatDate(r.timestamp)} · {r.verificationMethods.join(" + ")}
                            </p>
                          </div>
                          <span className={`text-[9px] font-bold px-2.5 py-1 rounded-lg border uppercase tracking-wider ${STATUS_BADGE[r.status] || "bg-slate-50 text-slate-500 border-slate-200"}`}>
                            {r.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Geofence info */}
                  <div className="flex items-center gap-3 p-4 border-t border-slate-100 text-[9px] font-bold text-slate-400 uppercase tracking-widest">
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25s-7.5-4.108-7.5-11.25c0-4.418 3.582-8 8-8s8 3.582 8 8z" />
                    </svg>
                    Location: {session.floor} · {session.room}
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </main>

      
    </div>
  );
}
