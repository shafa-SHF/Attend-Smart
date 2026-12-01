"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import Header from "@/components/Header";
import RotatingQrDisplay from "@/components/RotatingQrDisplay";
import { sessionsApi, attendanceApi, subjectsApi } from "@/lib/api";
import type { AttendanceRecord, Subject } from "@/lib/api";
import {
  loadSessionHistory,
  saveClosedSession,
  getSessionStatus,
  getSessionEndTime,
  attendancePercent,
  CLASS_SIZE,
} from "@/lib/sessionHistory";
import type { SessionWithRecords, SessionStatus } from "@/lib/sessionHistory";
import {
  exportSessionsCSV,
  exportSessionsPDF,
  exportSingleSessionCSV,
  exportSingleSessionPDF,
} from "@/lib/sessionExport";

const RECORD_STATUS_BADGE: Record<string, string> = {
  PRESENT: "bg-emerald-50 text-emerald-800 border-emerald-200",
  LATE: "bg-amber-50 text-amber-800 border-amber-200",
  ABSENT: "bg-red-50 text-red-700 border-red-200",
};

type StatusFilter = "ALL" | "LIVE" | "ENDED";
type DateFilter = "ALL" | "TODAY" | "7D" | "30D";

export default function LecturerHistoryPage() {
  const [sessions, setSessions] = useState<SessionWithRecords[]>([]);
  const [subjectsById, setSubjectsById] = useState<Record<string, Subject>>({});
  const [expectedClassSize, setExpectedClassSize] = useState<number>(CLASS_SIZE);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Filters & search
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [courseFilter, setCourseFilter] = useState<string>("ALL");
  const [dateFilter, setDateFilter] = useState<DateFilter>("ALL");

  // Interactive UI states
  const [qrModalSession, setQrModalSession] = useState<SessionWithRecords | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState<string | null>(null);
  const [toast, setToast] = useState<string>("");
  const [lecturerName, setLecturerName] = useState<string>("Lecturer");

  const showToast = useCallback((message: string) => {
    setToast(message);
    setTimeout(() => {
      setToast((current) => (current === message ? "" : current));
    }, 3200);
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setLecturerName(localStorage.getItem("userName") || "Lecturer");
    }
  }, []);

  // Re-evaluate live vs ended status every 30 seconds automatically
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Close QR modal on Escape
  useEffect(() => {
    if (!qrModalSession) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQrModalSession(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [qrModalSession]);

  const loadHistory = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");

    try {
      const cachedHistory = loadSessionHistory();
      const currentUserId = typeof window !== "undefined" ? localStorage.getItem("userId") : null;

      // Load lecturer's assigned subjects to get exact per-subject enrolled roster sizes
      subjectsApi
        .list()
        .then((subjectList) => {
          const map: Record<string, Subject> = {};
          subjectList.forEach((subj) => {
            map[subj.id] = subj;
          });
          setSubjectsById(map);
        })
        .catch(() => {});

      // Fetch real expected class size fallback from system stats if available
      attendanceApi
        .stats()
        .then((stats) => {
          if (stats?.totalStudents && stats.totalStudents > 0 && stats.totalStudents < 10000) {
            setExpectedClassSize(stats.totalStudents);
          }
        })
        .catch(() => {
          // Keep CLASS_SIZE fallback
        });

      // Fetch all sessions from backend (already role-scoped to this lecturer)
      let remoteSessions;
      try {
        remoteSessions = await sessionsApi.listAll();
      } catch {
        remoteSessions = await sessionsApi.listActive();
      }

      const remoteWithRecords: SessionWithRecords[] = await Promise.all(
        remoteSessions.map(async (s) => {
          const records = await attendanceApi.bySession(s.id).catch(() => []);
          return { ...s, records, expanded: false };
        })
      );

      const remoteIds = new Set(remoteWithRecords.map((s) => s.id));
      const cachedOnly = cachedHistory
        .filter((s) => !remoteIds.has(s.id) && (!currentUserId || s.lecturerId === currentUserId))
        .map((s) => ({ ...s, expanded: false }));

      const merged = [...remoteWithRecords, ...cachedOnly].sort((a, b) => {
        const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return tb - ta;
      });

      setSessions((prev) => {
        const expandedIds = new Set(prev.filter((p) => p.expanded).map((p) => p.id));
        return merged.map((s) => ({ ...s, expanded: expandedIds.has(s.id) }));
      });
      setNowMs(Date.now());
    } catch (err: any) {
      if (err?.message && err.message.includes("401")) {
        console.warn("401 suppressed — unable to load sessions.");
        setSessions([]);
      } else {
        setError(err?.message || "Failed to load session history.");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadHistory(false);
  }, [loadHistory]);

  const toggleExpand = (sessionId: string) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, expanded: !s.expanded } : s))
    );
  };

  const handleCopyQR = async (session: SessionWithRecords) => {
    const code = session.qrCodePayload || session.id;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(session.id);
      showToast(`Copied session reference: ${code}`);
      setTimeout(() => {
        setCopiedId((curr) => (curr === session.id ? null : curr));
      }, 2000);
    } catch {
      showToast("Unable to access clipboard in this browser.");
    }
  };

  const handleCloseLiveSession = async (session: SessionWithRecords) => {
    if (closingId) return;
    setClosingId(session.id);
    try {
      const updated = await sessionsApi.close(session.id);
      saveClosedSession(updated, session.records);
      if (localStorage.getItem("activeSessionId") === session.id) {
        localStorage.removeItem("activeSessionId");
        localStorage.removeItem("live_verification_feed");
      }
      setSessions((prev) =>
        prev.map((s) =>
          s.id === session.id
            ? {
                ...s,
                isActive: false,
                closedAt: updated.closedAt || new Date().toISOString(),
              }
            : s
        )
      );
      showToast(`Session "${session.courseName}" marked as Closed.`);
    } catch (err: any) {
      setError(err?.message || "Failed to close session.");
    } finally {
      setClosingId(null);
    }
  };

  const handleExportAllCSV = () => {
    if (filteredSessions.length === 0) return;
    exportSessionsCSV(filteredSessions, expectedClassSize);
    showToast(`Exported ${filteredSessions.length} session(s) to CSV.`);
  };

  const handleExportAllPDF = async () => {
    if (filteredSessions.length === 0 || exportingPdf) return;
    setExportingPdf("ALL");
    try {
      await exportSessionsPDF(filteredSessions, expectedClassSize, lecturerName);
      showToast("Session history PDF downloaded.");
    } catch (err: any) {
      setError(err?.message || "Failed to export PDF.");
    } finally {
      setExportingPdf(null);
    }
  };

  const handleExportSessionCSV = (session: SessionWithRecords) => {
    exportSingleSessionCSV(session, expectedClassSize);
    showToast(`CSV exported for ${session.courseName}.`);
  };

  const handleExportSessionPDF = async (session: SessionWithRecords) => {
    if (exportingPdf) return;
    setExportingPdf(session.id);
    try {
      await exportSingleSessionPDF(session, expectedClassSize, lecturerName);
      showToast(`PDF report exported for ${session.courseName}.`);
    } catch (err: any) {
      setError(err?.message || "Failed to export session PDF.");
    } finally {
      setExportingPdf(null);
    }
  };

  const formatDate = (iso?: string | null) => {
    if (!iso) return "Unknown date";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  };

  const formatTimeOnly = (iso?: string | null) => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  };

  const formatRelativeOffset = (sessionStart?: string | null, checkinIso?: string | null) => {
    if (!sessionStart || !checkinIso) return null;
    const diffMin = Math.round(
      (new Date(checkinIso).getTime() - new Date(sessionStart).getTime()) / 60_000
    );
    if (Number.isNaN(diffMin) || diffMin < 0) return null;
    if (diffMin === 0) return "at start";
    return `+${diffMin}m after start`;
  };

  const getStatusCount = (records: AttendanceRecord[], status: string) =>
    records.filter((r) => r.status === status).length;

  // Derived unique courses for dropdown filter
  const uniqueCourses = useMemo(() => {
    const set = new Set<string>();
    sessions.forEach((s) => {
      if (s.courseName) set.add(s.courseName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [sessions]);

  // Derived counts for status filter pills
  const statusCounts = useMemo(() => {
    let live = 0;
    let ended = 0;
    sessions.forEach((s) => {
      if (getSessionStatus(s, nowMs) === "LIVE") live++;
      else ended++;
    });
    return { all: sessions.length, live, ended };
  }, [sessions, nowMs]);

  // Apply search + status + course + date filters
  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayStart = new Date(nowMs);
    todayStart.setHours(0, 0, 0, 0);

    return sessions.filter((session) => {
      const status = getSessionStatus(session, nowMs);

      if (statusFilter === "LIVE" && status !== "LIVE") return false;
      if (statusFilter === "ENDED" && status === "LIVE") return false;
      if (courseFilter !== "ALL" && session.courseName !== courseFilter) return false;

      if (dateFilter !== "ALL" && session.createdAt) {
        const createdMs = new Date(session.createdAt).getTime();
        if (!Number.isNaN(createdMs)) {
          if (dateFilter === "TODAY" && createdMs < todayStart.getTime()) return false;
          if (dateFilter === "7D" && nowMs - createdMs > 7 * 86_400_000) return false;
          if (dateFilter === "30D" && nowMs - createdMs > 30 * 86_400_000) return false;
        }
      }

      if (q) {
        const formattedDate = formatDate(session.createdAt).toLowerCase();
        const haystack = [
          session.courseName,
          session.qrCodePayload,
          session.floor,
          session.room,
          formattedDate,
          status.toLowerCase(),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [sessions, searchQuery, statusFilter, courseFilter, dateFilter, nowMs]);

  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    statusFilter !== "ALL" ||
    courseFilter !== "ALL" ||
    dateFilter !== "ALL";

  const resetFilters = () => {
    setSearchQuery("");
    setStatusFilter("ALL");
    setCourseFilter("ALL");
    setDateFilter("ALL");
  };

  // Summary KPIs for currently filtered view
  const summaryStats = useMemo(() => {
    const total = filteredSessions.length;
    const live = filteredSessions.filter((s) => getSessionStatus(s, nowMs) === "LIVE").length;
    const ended = total - live;
    const avgAttendance = total
      ? Math.round(
          filteredSessions.reduce(
            (acc, s) => acc + attendancePercent(s.records, expectedClassSize),
            0
          ) / total
        )
      : 0;
    return { total, live, ended, avgAttendance };
  }, [filteredSessions, expectedClassSize, nowMs]);

  const renderStatusBadge = (session: SessionWithRecords, status: SessionStatus) => {
    const endDate = getSessionEndTime(session);
    if (status === "LIVE") {
      return (
        <span
          title={
            endDate
              ? `Session is currently active until ${formatDate(endDate.toISOString())}`
              : "Session is currently active and accepting check-ins"
          }
          className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 uppercase tracking-wide bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full shrink-0"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          Live
        </span>
      );
    }

    const label = status === "CLOSED" ? "Closed" : "Ended";
    const tooltip =
      status === "CLOSED"
        ? `Session was closed${endDate ? ` on ${formatDate(endDate.toISOString())}` : ""}`
        : `Session window ended${endDate ? ` on ${formatDate(endDate.toISOString())}` : ""}`;

    return (
      <span
        title={tooltip}
        className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 uppercase tracking-wide bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-full shrink-0"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
        {label}
      </span>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-screen bg-[#F4F7FC] text-[#0D1B3E] pb-24">
      <Header />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed top-18 left-1/2 -translate-x-1/2 z-50 bg-[#0D1B3E] text-white text-xs font-bold px-4 py-2.5 rounded-2xl shadow-xl border border-slate-700 flex items-center gap-2"
        >
          <svg className="w-4 h-4 text-emerald-400 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
          </svg>
          <span>{toast}</span>
        </div>
      )}

      {/* Page Sub-header with Global Export & Refresh */}
      <div className="bg-white border-b border-slate-200/90">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold text-[#0D1B3E] tracking-tight">
              Session History
            </h1>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Track active and completed attendance sessions, inspect check-ins, and export reports.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={handleExportAllCSV}
              disabled={filteredSessions.length === 0 || loading}
              title="Export filtered sessions as CSV"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-white text-[#0D1B3E] border border-slate-200 hover:bg-slate-50 hover:border-slate-300 transition-all cursor-pointer shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <svg className="w-3.5 h-3.5 text-slate-600" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
              </svg>
              Export CSV
            </button>

            <button
              onClick={handleExportAllPDF}
              disabled={filteredSessions.length === 0 || loading || exportingPdf === "ALL"}
              title="Export filtered sessions as PDF report"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#0D1B3E] text-white hover:bg-[#1E2D5A] transition-all cursor-pointer shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {exportingPdf === "ALL" ? (
                <svg className="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
              ) : (
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                </svg>
              )}
              {exportingPdf === "ALL" ? "Generating…" : "Export PDF"}
            </button>

            <button
              onClick={() => loadHistory(true)}
              disabled={refreshing}
              className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center hover:bg-slate-50 hover:border-slate-300 transition-all cursor-pointer shadow-xs disabled:opacity-60"
              title="Refresh sessions"
              aria-label="Refresh sessions"
            >
              <svg
                className={`w-4 h-4 text-slate-600 ${refreshing ? "animate-spin" : ""}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      <main className="max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Error Banner */}
        {error && (
          <div className="p-4 text-xs font-semibold bg-red-50 text-red-700 rounded-2xl border border-red-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <span>{error}</span>
            </div>
            <button
              onClick={() => setError("")}
              className="text-red-500 hover:text-red-700 font-bold text-xs cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Summary KPI Strip */}
        {!loading && sessions.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200/90 rounded-2xl px-4 py-3.5 shadow-xs">
              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Sessions Shown</p>
              <div className="flex items-baseline gap-1.5 mt-1">
                <span className="text-2xl font-black text-[#0D1B3E]">{summaryStats.total}</span>
                {hasActiveFilters && (
                  <span className="text-xs font-semibold text-slate-400">of {sessions.length}</span>
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-2xl px-4 py-3.5 shadow-xs">
              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Live Now</p>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-2xl font-black text-emerald-700">{summaryStats.live}</span>
                {summaryStats.live > 0 && (
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-2xl px-4 py-3.5 shadow-xs">
              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Ended / Closed</p>
              <p className="text-2xl font-black text-slate-700 mt-1">{summaryStats.ended}</p>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-2xl px-4 py-3.5 shadow-xs">
              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Avg. Attendance</p>
              <div className="flex items-baseline gap-1.5 mt-1">
                <span className="text-2xl font-black text-[#0D1B3E]">{summaryStats.avgAttendance}%</span>
                <span className="text-[11px] font-medium text-slate-500">({expectedClassSize} enrolled)</span>
              </div>
            </div>
          </div>
        )}

        {/* Search & Filter Controls */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs space-y-3">
          <div className="flex flex-col sm:flex-row gap-3">
            {/* Search Input */}
            <div className="relative flex-1">
              <svg
                className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
              </svg>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by course, QR code, room, or date…"
                aria-label="Search sessions"
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-xl pl-10 pr-9 py-2.5 text-xs font-semibold text-[#0D1B3E] placeholder:text-slate-400 focus:outline-none focus:border-[#0D1B3E] focus:bg-white transition-colors"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              )}
            </div>

            {/* Course Filter */}
            <select
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              aria-label="Filter by course"
              className="bg-[#F4F7FC] border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-[#0D1B3E] focus:outline-none focus:border-[#0D1B3E] focus:bg-white cursor-pointer sm:max-w-[210px]"
            >
              <option value="ALL">All Courses</option>
              {uniqueCourses.map((course) => (
                <option key={course} value={course}>
                  {course}
                </option>
              ))}
            </select>

            {/* Date Filter */}
            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value as DateFilter)}
              aria-label="Filter by date range"
              className="bg-[#F4F7FC] border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-[#0D1B3E] focus:outline-none focus:border-[#0D1B3E] focus:bg-white cursor-pointer"
            >
              <option value="ALL">All Dates</option>
              <option value="TODAY">Today</option>
              <option value="7D">Last 7 Days</option>
              <option value="30D">Last 30 Days</option>
            </select>
          </div>

          {/* Status Filter Pills + Reset */}
          <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-slate-100">
            <div className="flex items-center gap-1.5 flex-wrap" role="tablist" aria-label="Filter by session status">
              {(
                [
                  { id: "ALL", label: "All Sessions", count: statusCounts.all },
                  { id: "LIVE", label: "Live", count: statusCounts.live },
                  { id: "ENDED", label: "Ended / Closed", count: statusCounts.ended },
                ] as { id: StatusFilter; label: string; count: number }[]
              ).map((tab) => {
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStatusFilter(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      active
                        ? "bg-[#0D1B3E] text-white shadow-xs"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-[#0D1B3E]"
                    }`}
                  >
                    {tab.id === "LIVE" && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          active ? "bg-emerald-400" : "bg-emerald-500"
                        }`}
                      />
                    )}
                    <span>{tab.label}</span>
                    <span
                      className={`text-[11px] px-1.5 py-0.2 rounded-md ${
                        active
                          ? "bg-white/15 text-white"
                          : "bg-white text-slate-600 border border-slate-200/80"
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {hasActiveFilters && (
              <button
                onClick={resetFilters}
                className="text-xs font-bold text-sky-700 hover:text-sky-900 underline underline-offset-2 cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>

        {/* Session Cards List */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-24 rounded-2xl bg-white border border-slate-200 animate-pulse" />
            ))}
          </div>
        ) : sessions.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl flex flex-col items-center justify-center py-16 px-6 text-center space-y-3 shadow-xs">
            <div className="w-14 h-14 rounded-2xl bg-[#F4F7FC] border border-slate-200 flex items-center justify-center">
              <svg className="w-7 h-7 text-slate-400" fill="none" stroke="currentColor" strokeWidth="1.75" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <h3 className="text-sm font-extrabold text-[#0D1B3E]">No sessions recorded yet</h3>
            <p className="text-xs text-slate-500 max-w-xs">
              Broadcast an attendance session from the Lecturer Dashboard and it will appear here automatically.
            </p>
          </div>
        ) : filteredSessions.length === 0 ? (
          <div className="bg-white border border-dashed border-slate-300 rounded-2xl flex flex-col items-center justify-center py-14 px-6 text-center space-y-3">
            <p className="text-sm font-extrabold text-[#0D1B3E]">No sessions match your filters</p>
            <p className="text-xs text-slate-500 max-w-xs">
              Try adjusting your search query, course, date range, or status filter.
            </p>
            <button
              onClick={resetFilters}
              className="px-4 py-2 rounded-xl bg-[#0D1B3E] text-white text-xs font-bold hover:bg-[#1E2D5A] transition-colors cursor-pointer"
            >
              Clear all filters
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredSessions.map((session) => {
              const status = getSessionStatus(session, nowMs);
              const isLive = status === "LIVE";
              const endDate = getSessionEndTime(session);
              const presentCount = getStatusCount(session.records, "PRESENT");
              const lateCount = getStatusCount(session.records, "LATE");
              const attendedCount = presentCount + lateCount;
              const subjectRosterSize =
                session.subjectId && subjectsById[session.subjectId]
                  ? subjectsById[session.subjectId].enrolledStudentIds.length
                  : expectedClassSize;
              const expected = Math.max(subjectRosterSize, attendedCount, 1);
              const absentCount = Math.max(0, expected - attendedCount);
              const rate = attendancePercent(session.records, expected);

              return (
                <div
                  key={session.id}
                  className={`bg-white border rounded-2xl overflow-hidden shadow-xs transition-all ${
                    isLive
                      ? "border-emerald-200/90 hover:border-emerald-300"
                      : "border-slate-200/90 hover:border-slate-300"
                  }`}
                >
                  {/* Session Card Header Row */}
                  <button
                    type="button"
                    onClick={() => toggleExpand(session.id)}
                    aria-expanded={session.expanded}
                    className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 sm:p-5 hover:bg-[#F8FAFD] transition-colors cursor-pointer text-left"
                  >
                    <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                          isLive
                            ? "bg-emerald-50 border-emerald-200 text-emerald-600"
                            : "bg-slate-100 border-slate-200 text-slate-500"
                        }`}
                      >
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 3v11.25A2.25 2.25 0 006 16.5h2.25M3.75 3h-1.5m1.5 0h16.5m0 0h1.5m-1.5 0v11.25A2.25 2.25 0 0118 16.5h-2.25m-7.5 0h7.5m-7.5 0l-1 3m8.5-3l1 3m0 0l.5 1.5m-.5-1.5h-9.5m0 0l-.5 1.5" />
                        </svg>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <h2 className="text-sm sm:text-[15px] font-extrabold text-[#0D1B3E] truncate">
                            {session.courseName}
                          </h2>
                          {renderStatusBadge(session, status)}
                        </div>

                        <div className="flex items-center gap-x-2 gap-y-1 flex-wrap mt-1.5 text-xs text-slate-600 font-medium">
                          <span className="whitespace-nowrap">{formatDate(session.createdAt)}</span>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className="whitespace-nowrap">
                            {session.floor} · {session.room}
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded-md border border-slate-200/80 whitespace-nowrap">
                            {session.qrCodePayload}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Right: Clear Attendance Counters + Chevron */}
                    <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pl-13 sm:pl-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          title={`${presentCount} student${presentCount === 1 ? "" : "s"} checked in on time (Present)`}
                          className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold px-2.5 py-1 rounded-lg whitespace-nowrap"
                        >
                          <span>{presentCount}</span>
                          <span className="font-semibold text-emerald-700">Present</span>
                        </span>

                        <span
                          title={`${lateCount} student${lateCount === 1 ? "" : "s"} checked in after the 15-minute grace window (Late)`}
                          className="inline-flex items-center gap-1 bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold px-2.5 py-1 rounded-lg whitespace-nowrap"
                        >
                          <span>{lateCount}</span>
                          <span className="font-semibold text-amber-700">Late</span>
                        </span>

                        <span
                          title={`${attendedCount} of ${expected} expected students attended (${rate}% attendance rate)`}
                          className="inline-flex items-center gap-1.5 bg-slate-100 text-[#0D1B3E] border border-slate-200 text-[11px] font-bold px-2.5 py-1 rounded-lg whitespace-nowrap"
                        >
                          <span>
                            {attendedCount}/{expected}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span
                            className={
                              rate >= 75
                                ? "text-emerald-700"
                                : rate >= 50
                                ? "text-amber-700"
                                : "text-slate-600"
                            }
                          >
                            {rate}%
                          </span>
                        </span>
                      </div>

                      <div className="w-7 h-7 rounded-lg bg-slate-100/80 flex items-center justify-center text-slate-500 shrink-0">
                        <svg
                          className={`w-4 h-4 transition-transform duration-200 ${
                            session.expanded ? "rotate-180" : ""
                          }`}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          viewBox="0 0 24 24"
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                        </svg>
                      </div>
                    </div>
                  </button>

                  {/* Expanded Details & Quick Actions */}
                  {session.expanded && (
                    <div className="border-t border-slate-200/80 bg-[#F9FAFC] p-4 sm:p-5 space-y-4">
                      {/* Quick Actions Bar */}
                      <div className="flex items-center justify-between gap-2 flex-wrap pb-3 border-b border-slate-200/80">
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleCopyQR(session)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-white text-[#0D1B3E] border border-slate-200 hover:bg-slate-50 hover:border-slate-300 transition-colors cursor-pointer shadow-2xs"
                          >
                            {copiedId === session.id ? (
                              <>
                                <svg className="w-3.5 h-3.5 text-emerald-600" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                                </svg>
                                <span className="text-emerald-700">Copied!</span>
                              </>
                            ) : (
                              <>
                                <svg className="w-3.5 h-3.5 text-slate-600" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184" />
                                </svg>
                                Copy QR Code
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => setQrModalSession(session)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-white text-[#0D1B3E] border border-slate-200 hover:bg-slate-50 hover:border-slate-300 transition-colors cursor-pointer shadow-2xs"
                          >
                            <svg className="w-3.5 h-3.5 text-slate-600" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z" />
                              <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 6.75h.75v.75h-.75v-.75zM6.75 16.5h.75v.75h-.75v-.75zM16.5 6.75h.75v.75h-.75v-.75zM13.5 13.5h.75v.75h-.75v-.75zM13.5 19.5h.75v.75h-.75v-.75zM19.5 13.5h.75v.75h-.75v-.75zM19.5 19.5h.75v.75h-.75v-.75zM16.5 16.5h.75v.75h-.75v-.75z" />
                            </svg>
                            View QR
                          </button>

                          <button
                            type="button"
                            onClick={() => handleExportSessionCSV(session)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-white text-[#0D1B3E] border border-slate-200 hover:bg-slate-50 hover:border-slate-300 transition-colors cursor-pointer shadow-2xs"
                          >
                            <svg className="w-3.5 h-3.5 text-slate-600" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
                            </svg>
                            Session CSV
                          </button>

                          <button
                            type="button"
                            onClick={() => handleExportSessionPDF(session)}
                            disabled={exportingPdf === session.id}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-[#0D1B3E] text-white hover:bg-[#1E2D5A] transition-colors cursor-pointer shadow-2xs disabled:opacity-60"
                          >
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                            </svg>
                            {exportingPdf === session.id ? "Exporting…" : "Session PDF"}
                          </button>
                        </div>

                        {isLive && (
                          <button
                            type="button"
                            onClick={() => handleCloseLiveSession(session)}
                            disabled={closingId === session.id}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 transition-colors cursor-pointer disabled:opacity-60"
                          >
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5.25 7.5A2.25 2.25 0 017.5 5.25h9a2.25 2.25 0 012.25 2.25v9a2.25 2.25 0 01-2.25 2.25h-9a2.25 2.25 0 01-2.25-2.25v-9z" />
                            </svg>
                            {closingId === session.id ? "Closing…" : "Close Session"}
                          </button>
                        )}
                      </div>

                      {/* Attendance Metrics Grid */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="bg-white border border-slate-200/80 rounded-xl p-3">
                          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Present</p>
                          <p className="text-xl font-black text-emerald-700 mt-0.5">{presentCount}</p>
                          <p className="text-[11px] text-slate-500 font-medium">On-time check-ins</p>
                        </div>

                        <div className="bg-white border border-slate-200/80 rounded-xl p-3">
                          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Late</p>
                          <p className="text-xl font-black text-amber-700 mt-0.5">{lateCount}</p>
                          <p className="text-[11px] text-slate-500 font-medium">&gt;15 min after start</p>
                        </div>

                        <div className="bg-white border border-slate-200/80 rounded-xl p-3">
                          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Unaccounted</p>
                          <p className="text-xl font-black text-slate-700 mt-0.5">{absentCount}</p>
                          <p className="text-[11px] text-slate-500 font-medium">Of {expected} expected</p>
                        </div>

                        <div className="bg-white border border-slate-200/80 rounded-xl p-3">
                          <div className="flex items-center justify-between">
                            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Rate</p>
                            <span className="text-xs font-extrabold text-[#0D1B3E]">{rate}%</span>
                          </div>
                          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden mt-2">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
                                rate >= 75
                                  ? "bg-emerald-500"
                                  : rate >= 50
                                  ? "bg-amber-500"
                                  : "bg-slate-400"
                              }`}
                              style={{ width: `${rate}%` }}
                            />
                          </div>
                          <p className="text-[11px] text-slate-500 font-medium mt-1.5">
                            {attendedCount} / {expected} attended
                          </p>
                        </div>
                      </div>

                      {/* Session Metadata Strip */}
                      <div className="bg-white border border-slate-200/80 rounded-xl px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                        <div>
                          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                            Started
                          </span>
                          <span className="font-semibold text-[#0D1B3E]">
                            {formatDate(session.createdAt)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                            {isLive
                              ? "Auto-Ends At"
                              : status === "CLOSED"
                              ? "Closed At"
                              : "Ended At"}
                          </span>
                          <span className="font-semibold text-[#0D1B3E]">
                            {endDate ? formatDate(endDate.toISOString()) : "—"}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                            Location &amp; QR
                          </span>
                          <span className="font-semibold text-[#0D1B3E] inline-flex items-center gap-1.5 flex-wrap">
                            <span className="whitespace-nowrap">
                              {session.floor} · {session.room}
                            </span>
                            <span className="font-mono text-[11px] text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200/80 whitespace-nowrap">
                              {session.qrCodePayload}
                            </span>
                          </span>
                        </div>
                      </div>

                      {/* Student Check-in Records List */}
                      <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
                        <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
                          <h3 className="text-xs font-extrabold text-[#0D1B3E] uppercase tracking-wider">
                            Attendance Records ({session.records.length})
                          </h3>
                          {session.records.length > 0 && (
                            <span className="text-[11px] font-semibold text-slate-500">
                              Verified check-ins
                            </span>
                          )}
                        </div>

                        {session.records.length === 0 ? (
                          <div className="px-4 py-7 text-center">
                            <p className="text-xs font-semibold text-slate-500">
                              {isLive
                                ? "No students have checked in yet. Share the QR code to start collecting attendance."
                                : "No attendance check-ins were recorded for this session."}
                            </p>
                          </div>
                        ) : (
                          <div className="divide-y divide-slate-100">
                            {session.records.map((r) => {
                              const displayName =
                                r.studentName || `Student ${r.studentId.slice(-8)}`;
                              const offsetLabel = formatRelativeOffset(
                                session.createdAt,
                                r.timestamp
                              );

                              return (
                                <div
                                  key={r.id}
                                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 hover:bg-slate-50/80 transition-colors"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div className="w-8 h-8 rounded-full bg-[#0D1B3E] text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                                      {displayName.charAt(0).toUpperCase()}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <p className="text-xs font-bold text-[#0D1B3E] truncate">
                                          {displayName}
                                        </p>
                                        <span className="font-mono text-[11px] text-slate-500">
                                          #{r.studentId.slice(-8)}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-2 flex-wrap mt-0.5 text-[11px] text-slate-500 font-medium">
                                        <span title={formatDate(r.timestamp)}>
                                          Checked in {formatTimeOnly(r.timestamp)}
                                          {offsetLabel ? ` (${offsetLabel})` : ""}
                                        </span>
                                        {r.verificationMethods?.length > 0 && (
                                          <div className="flex items-center gap-1">
                                            {r.verificationMethods.map((method) => (
                                              <span
                                                key={method}
                                                className="text-[10px] font-bold uppercase px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 border border-slate-200/80"
                                              >
                                                {method}
                                              </span>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  <span
                                    className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border uppercase tracking-wider self-start sm:self-center shrink-0 ${
                                      RECORD_STATUS_BADGE[r.status] ||
                                      "bg-slate-100 text-slate-700 border-slate-200"
                                    }`}
                                  >
                                    {r.status}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* QR Code Viewer Modal */}
      {qrModalSession && (
        <div
          className="fixed inset-0 z-50 bg-[#0D1B3E]/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setQrModalSession(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="qr-modal-title"
        >
          <div
            className="bg-white border border-slate-200 rounded-3xl max-w-sm w-full p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 id="qr-modal-title" className="text-base font-extrabold text-[#0D1B3E]">
                    {qrModalSession.courseName}
                  </h3>
                  {renderStatusBadge(
                    qrModalSession,
                    getSessionStatus(qrModalSession, nowMs)
                  )}
                </div>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  {qrModalSession.floor} · {qrModalSession.room} · {formatDate(qrModalSession.createdAt)}
                </p>
              </div>

              <button
                onClick={() => setQrModalSession(null)}
                aria-label="Close QR modal"
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer shrink-0"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="flex flex-col items-center justify-center py-2">
              {getSessionStatus(qrModalSession, nowMs) === "LIVE" ? (
                <RotatingQrDisplay
                  sessionId={qrModalSession.id}
                  courseName={qrModalSession.courseName}
                  size={200}
                  wrapperId="history-qr-modal-svg"
                />
              ) : (
                <div className="w-full rounded-2xl bg-slate-50 border border-slate-200 p-6 text-center space-y-2">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    Session Ended
                  </p>
                  <p className="text-xs font-medium text-slate-600 leading-relaxed">
                    This session is no longer live. Rotating QR codes automatically expire once a session ends and cannot be reused.
                  </p>
                  <p className="font-mono text-[11px] font-bold text-slate-500 pt-1">
                    Session Ref: {qrModalSession.qrCodePayload || qrModalSession.id.slice(-8)}
                  </p>
                </div>
              )}
            </div>

            {getSessionStatus(qrModalSession, nowMs) !== "LIVE" && (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => handleCopyQR(qrModalSession)}
                  className="py-2.5 px-4 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-[#0D1B3E] transition-colors cursor-pointer"
                >
                  {copiedId === qrModalSession.id ? "Copied!" : "Copy Session Ref"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
