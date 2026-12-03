"use client";

import { useEffect, useMemo, useState } from "react";
import Header from "@/components/Header";
import { attendanceApi, sessionsApi, subjectsApi } from "@/lib/api";
import type { AttendanceRecord, ClassSession, Subject } from "@/lib/api";
import { ACTIVE_ACADEMIC_PERIOD } from "@/lib/classCohorts";
import { getSessionStatus } from "@/lib/sessionHistory";

interface SubjectSummary {
  id: string;
  name: string;
  code: string;
  lecturerName?: string;
  percent: number;
  attended: number;
  absent: number;
  total: number;
  color: string;
  textColor: string;
}

interface SessionHistoryRow {
  id: string;
  sessionId: string;
  subjectId: string;
  course: string;
  courseCode?: string;
  sessionNumber: number;
  date: string;
  time: string;
  location?: string;
  timestampMs: number;
  status: "PRESENT" | "LATE" | "ABSENT";
  method: string;
}

function getAttendanceColors(percent: number, total: number): { color: string; textColor: string } {
  if (total === 0) {
    return { color: "bg-slate-300", textColor: "text-slate-400" };
  }
  if (percent >= 75) {
    return { color: "bg-emerald-500", textColor: "text-emerald-600" };
  }
  if (percent >= 60) {
    return { color: "bg-amber-500", textColor: "text-amber-600" };
  }
  return { color: "bg-red-500", textColor: "text-red-600" };
}

function formatSessionDateTime(iso?: string): { date: string; time: string; timestampMs: number } {
  if (!iso) {
    return { date: "Unknown date", time: "--:--", timestampMs: 0 };
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { date: "Unknown date", time: "--:--", timestampMs: 0 };
  }
  const date = d.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const time = d.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return { date, time, timestampMs: d.getTime() };
}

export default function AttendanceRecordsPage() {
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PRESENT" | "ABSENT">("ALL");
  const [subjectFilter, setSubjectFilter] = useState<string>("ALL");
  const [enrolledSubjects, setEnrolledSubjects] = useState<Subject[]>([]);
  const [enrolledSessions, setEnrolledSessions] = useState<ClassSession[]>([]);
  const [dbRecords, setDbRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [pdfGenerating, setPdfGenerating] = useState(false);
  const [toast, setToast] = useState("");

  useEffect(() => {
    const fetchAll = async () => {
      const studentId = localStorage.getItem("userId");
      setLoading(true);
      try {
        const [subjects, sessions, records] = await Promise.all([
          subjectsApi.list(ACTIVE_ACADEMIC_PERIOD).catch(() => [] as Subject[]),
          sessionsApi.listAll().catch(() => [] as ClassSession[]),
          studentId
            ? attendanceApi.byStudent(studentId).catch(() => [] as AttendanceRecord[])
            : Promise.resolve([]),
        ]);
        setEnrolledSubjects(subjects);
        setEnrolledSessions(sessions);
        setDbRecords(records);
      } catch (err) {
        console.error("Failed to load student attendance records:", err);
      } finally {
        setLoading(false);
      }
    };

    fetchAll();
  }, []);

  const recordBySessionId = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    dbRecords.forEach((r) => map.set(r.sessionId, r));
    return map;
  }, [dbRecords]);

  // Single source of truth: active-semester enrolled sessions that count toward attendance
  // (completed/closed sessions + any live session the student has already checked into)
  const { subjects, dynamicHistory } = useMemo(() => {
    const subjectById = new Map<string, Subject>();
    enrolledSubjects.forEach((s) => subjectById.set(s.id, s));

    // Group countable sessions by subjectId
    const countableBySubject = new Map<string, ClassSession[]>();
    enrolledSubjects.forEach((s) => countableBySubject.set(s.id, []));

    const seenSessionIds = new Set<string>();
    enrolledSessions.forEach((session) => {
      if (!session.subjectId || !subjectById.has(session.subjectId)) return;
      if (seenSessionIds.has(session.id)) return;
      seenSessionIds.add(session.id);

      const rec = recordBySessionId.get(session.id);
      const isLive = getSessionStatus(session) === "LIVE";
      // Skip currently open live sessions the student hasn't checked into yet
      if (isLive && !rec) return;

      countableBySubject.get(session.subjectId)?.push(session);
    });

    const historyRows: SessionHistoryRow[] = [];

    const subjectSummaries: SubjectSummary[] = enrolledSubjects.map((subj) => {
      const subjSessions = (countableBySubject.get(subj.id) || []).slice().sort((a, b) => {
        const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
        const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
        return ta - tb; // chronological ascending for Session #1, #2, ...
      });

      let attended = 0;

      subjSessions.forEach((session, idx) => {
        const rec = recordBySessionId.get(session.id);
        const status: "PRESENT" | "LATE" | "ABSENT" = rec
          ? rec.status === "LATE"
            ? "LATE"
            : rec.status === "ABSENT"
            ? "ABSENT"
            : "PRESENT"
          : "ABSENT";

        if (status === "PRESENT" || status === "LATE") {
          attended++;
        }

        const dateIso = rec?.timestamp || session.createdAt;
        const { date, time, timestampMs } = formatSessionDateTime(dateIso);
        const location =
          rec?.location ||
          (session.floor && session.room ? `${session.floor} · ${session.room}` : undefined);

        historyRows.push({
          id: rec?.id || `absent-${session.id}`,
          sessionId: session.id,
          subjectId: subj.id,
          course: subj.name || session.courseName,
          courseCode: subj.code || session.courseCode,
          sessionNumber: idx + 1,
          date,
          time,
          location,
          timestampMs,
          status,
          method: rec
            ? rec.verificationMethods && rec.verificationMethods.length > 0
              ? rec.verificationMethods.join(" + ")
              : status === "ABSENT"
              ? "No check-in"
              : "Verified"
            : "No check-in",
        });
      });

      const total = subjSessions.length;
      const absent = Math.max(0, total - attended);
      const percent = total > 0 ? Math.round((attended / total) * 100) : 0;

      return {
        id: subj.id,
        name: subj.name,
        code: subj.code,
        lecturerName: subj.lecturerName,
        attended,
        absent,
        total,
        percent,
        ...getAttendanceColors(percent, total),
      };
    });

    // Sort Recent Sessions strictly newest-first
    historyRows.sort((a, b) => b.timestampMs - a.timestampMs);

    return { subjects: subjectSummaries, dynamicHistory: historyRows };
  }, [enrolledSubjects, enrolledSessions, recordBySessionId]);

  const lowAttendanceSubjects = useMemo(
    () => subjects.filter((s) => s.total > 0 && s.percent < 60),
    [subjects]
  );

  // Sessions scoped by selected subject first (so status tab counts stay accurate for that subject)
  const subjectScopedHistory = useMemo(() => {
    if (subjectFilter === "ALL") return dynamicHistory;
    return dynamicHistory.filter((h) => h.subjectId === subjectFilter);
  }, [dynamicHistory, subjectFilter]);

  const statusCounts = useMemo(() => {
    const all = subjectScopedHistory.length;
    const present = subjectScopedHistory.filter(
      (h) => h.status === "PRESENT" || h.status === "LATE"
    ).length;
    const absent = subjectScopedHistory.filter((h) => h.status === "ABSENT").length;
    return { all, present, absent };
  }, [subjectScopedHistory]);

  const filteredHistory = useMemo(() => {
    return subjectScopedHistory.filter((h) => {
      if (statusFilter === "PRESENT") return h.status === "PRESENT" || h.status === "LATE";
      if (statusFilter === "ABSENT") return h.status === "ABSENT";
      return true;
    });
  }, [subjectScopedHistory, statusFilter]);

  const activeTermSummary = useMemo(() => {
    const total = subjects.reduce((n, s) => n + s.total, 0);
    const attended = subjects.reduce((n, s) => n + s.attended, 0);
    const percent = total > 0 ? Math.round((attended / total) * 100) : 0;
    return { total, attended, absent: Math.max(0, total - attended), percent };
  }, [subjects]);

  const handleExportPDF = async () => {
    if (pdfGenerating) return;
    setPdfGenerating(true);

    try {
      const { jsPDF } = await import("jspdf");
      const autoTable = (await import("jspdf-autotable")).default;
      await new Promise((r) => setTimeout(r, 250));

      const studentName = localStorage.getItem("userName") || "Student";
      const studentId =
        localStorage.getItem("userUniversityId") || localStorage.getItem("userId") || "STU-UNKNOWN";
      const exportDate = new Date().toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
      });

      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const PW = doc.internal.pageSize.getWidth();
      const ML = 14;
      const CW = PW - ML * 2;

      // ── Header band ──
      doc.setFillColor(13, 27, 62);
      doc.rect(0, 0, PW, 36, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(16);
      doc.text("AttendSmart - Official Student Attendance Report", ML, 14);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(`Student Name: ${studentName}`, ML, 22);
      doc.text(`University ID: ${studentId}`, ML, 28);
      doc.text(`Term: ${ACTIVE_ACADEMIC_PERIOD}`, PW - ML, 22, { align: "right" });
      doc.text(`Export Date: ${exportDate}`, PW - ML, 28, { align: "right" });

      // ── Overall summary ──
      const totalSessions = activeTermSummary.total;
      const totalPresent = activeTermSummary.attended;
      const totalAbsent = activeTermSummary.absent;
      const overallPct = activeTermSummary.percent;
      const belowCount = lowAttendanceSubjects.length;

      doc.setTextColor(13, 27, 62);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.text(`Overall Summary (${ACTIVE_ACADEMIC_PERIOD})`, ML, 46);

      doc.setFillColor(244, 247, 252);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);
      doc.roundedRect(ML, 50, CW, 30, 2, 2, "FD");

      const summary: [string, string][] = [
        ["Enrolled Subjects", String(subjects.length)],
        ["Total Sessions Held", String(totalSessions)],
        ["Total Attended", String(totalPresent)],
        ["Total Absent", String(totalAbsent)],
        ["Overall Attendance", totalSessions > 0 ? `${overallPct}%` : "No Sessions Yet"],
        ["Subjects Below 60% Requirement", String(belowCount)],
      ];
      summary.forEach(([label, value], i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const x = ML + 5 + col * (CW / 2);
        const yy = 58 + row * 8;
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9.5);
        doc.setTextColor(71, 85, 105);
        doc.text(`${label}:`, x, yy);
        doc.setFont("helvetica", "bold");
        if (label.startsWith("Subjects Below") && belowCount > 0) doc.setTextColor(220, 38, 38);
        else doc.setTextColor(13, 27, 62);
        doc.text(value, x + (col === 0 ? 52 : 62), yy);
      });

      // ── Detailed subject table ──
      doc.setTextColor(13, 27, 62);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.text("Enrolled Subject Breakdown", ML, 92);

      autoTable(doc, {
        startY: 96,
        margin: { left: ML, right: ML },
        theme: "grid",
        head: [
          ["Subject Code & Name", "Total Classes", "Attended", "Missed", "Attendance %", "Status"],
        ],
        body: subjects.map((s) => [
          `${s.code} - ${s.name}`,
          String(s.total),
          String(s.attended),
          String(s.absent),
          s.total > 0 ? `${s.percent}%` : "—",
          s.total === 0 ? "No Sessions Yet" : s.percent >= 60 ? "Eligible" : "Low Attendance / At Risk",
        ]),
        headStyles: { fillColor: [13, 27, 62], textColor: 255, halign: "center", fontStyle: "bold" },
        styles: { fontSize: 9, cellPadding: 3, lineColor: [203, 213, 225], lineWidth: 0.2, valign: "middle" },
        columnStyles: {
          0: { cellWidth: 55 },
          1: { halign: "center" },
          2: { halign: "center" },
          3: { halign: "center" },
          4: { halign: "center" },
          5: { halign: "center", fontStyle: "bold" },
        },
        didParseCell: (data) => {
          if (data.section === "body" && data.column.index === 5) {
            const subj = subjects[data.row.index];
            if (subj.total === 0) data.cell.styles.textColor = [100, 116, 139];
            else data.cell.styles.textColor = subj.percent >= 60 ? [22, 163, 74] : [220, 38, 38];
          }
        },
      });

      const safeFileName = studentName.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "Student";
      doc.save(`Attendance_Report_${safeFileName}.pdf`);
      setToast("Attendance Report Downloaded Successfully!");
      setTimeout(() => setToast(""), 4000);
    } catch (error: any) {
      console.error("PDF generation failed:", error);
      setToast(`PDF export failed: ${error?.message ?? "Unknown error"}`);
      setTimeout(() => setToast(""), 4000);
    } finally {
      setPdfGenerating(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col">
      <Header />

      {toast && (
        <div
          role="status"
          id="pdf-toast"
          className="fixed top-6 left-1/2 -translate-x-1/2 z-[100] bg-emerald-600 text-white text-sm font-bold px-5 py-3 rounded-2xl shadow-2xl border border-emerald-400 flex items-center gap-2"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
          </svg>
          {toast}
        </div>
      )}

      <main id="pdf-content" className="flex-1 px-5 sm:px-8 py-6 sm:py-8 max-w-[740px] w-full mx-auto space-y-6 bg-[#f8fafc] pb-24">
        {/* Title, Active Term Pill & PDF Export */}
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-2xl font-extrabold text-[#0D1B3E]">Attendance Records</h2>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-800 border border-emerald-200">
                {ACTIVE_ACADEMIC_PERIOD} (Odd)
              </span>
            </div>
            <p className="text-slate-500 text-xs font-semibold">
              {activeTermSummary.total > 0
                ? `${activeTermSummary.attended}/${activeTermSummary.total} active-term sessions attended (${activeTermSummary.percent}%) across ${subjects.length} enrolled subjects.`
                : `Attendance breakdown across your ${subjects.length} enrolled subjects for ${ACTIVE_ACADEMIC_PERIOD}.`}
            </p>
          </div>

          <button
            type="button"
            id="export-pdf-btn"
            onClick={handleExportPDF}
            disabled={pdfGenerating || subjects.length === 0}
            className="bg-[#0d1b3e] hover:bg-[#1a2d58] active:scale-95 text-white font-bold text-xs py-2.5 px-4 rounded-xl shadow-md transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed disabled:active:scale-100 shrink-0"
          >
            {pdfGenerating ? (
              <>
                <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                <span>Downloading...</span>
              </>
            ) : (
              <>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3"
                  />
                </svg>
                <span>Export to PDF</span>
              </>
            )}
          </button>
        </div>

        {/* Low Attendance Warning alert */}
        {!loading && lowAttendanceSubjects.length > 0 && (
          <div className="bg-red-50 text-red-600 border border-red-100 rounded-3xl p-5 flex items-start gap-4 shadow-sm">
            <div className="w-10 h-10 rounded-full bg-red-100/70 flex items-center justify-center shrink-0 text-red-600">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                />
              </svg>
            </div>
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider">Low Attendance Warning</h4>
              <p className="text-[11px] font-medium leading-relaxed mt-1 opacity-90">
                Your attendance in {lowAttendanceSubjects.length}{" "}
                {lowAttendanceSubjects.length === 1 ? "enrolled subject is" : "enrolled subjects are"} below the 60%
                requirement. Action required to avoid exam eligibility issues.
              </p>
            </div>
          </div>
        )}

        {/* Enrolled Subject Statistics */}
        <div className="space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">
              Enrolled Subject Statistics ({subjects.length})
            </h3>
            {subjectFilter !== "ALL" && (
              <button
                type="button"
                onClick={() => setSubjectFilter("ALL")}
                className="text-[11px] font-bold text-sky-700 hover:text-sky-900 hover:underline cursor-pointer"
              >
                Show all subjects
              </button>
            )}
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-28 rounded-2xl bg-white border border-slate-200 animate-pulse" />
              ))}
            </div>
          ) : subjects.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-8 text-center space-y-1.5">
              <p className="text-sm font-bold text-[#0D1B3E]">No enrolled subjects found</p>
              <p className="text-xs text-slate-500">
                Once an administrator or lecturer assigns you to a class roster, your attendance stats will appear here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5">
              {subjects.map((subj) => {
                const isSelected = subjectFilter === subj.id;
                return (
                  <div
                    key={subj.id}
                    onClick={() => setSubjectFilter((curr) => (curr === subj.id ? "ALL" : subj.id))}
                    className={`bg-white border rounded-2xl p-5 shadow-xs space-y-3 transition-all cursor-pointer ${
                      isSelected
                        ? "border-[#0D1B3E] ring-1 ring-[#0D1B3E]/20"
                        : "border-slate-200/80 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex justify-between items-start gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-extrabold text-[#0D1B3E] bg-slate-100 border border-slate-200 px-2 py-0.5 rounded font-mono uppercase">
                            {subj.code}
                          </span>
                          {subj.lecturerName && (
                            <span className="text-[10px] font-semibold text-slate-500 truncate">
                              {subj.lecturerName}
                            </span>
                          )}
                        </div>
                        <h4 className="text-sm font-extrabold text-[#0D1B3E] mt-1">{subj.name}</h4>
                      </div>
                      <span className={`text-base font-black shrink-0 ${subj.textColor}`}>
                        {subj.total > 0 ? `${subj.percent}%` : "—"}
                      </span>
                    </div>

                    {/* Progress bar */}
                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-700 ${subj.color}`}
                        style={{ width: subj.total > 0 ? `${subj.percent}%` : "0%" }}
                      />
                    </div>

                    <div className="flex justify-between items-center text-[11px] text-slate-500 font-medium gap-2">
                      <span>
                        {subj.total > 0
                          ? `${subj.attended}/${subj.total} Sessions Attended`
                          : "0/0 Sessions Held Yet"}
                      </span>
                      <div className="flex items-center gap-2">
                        {subj.total > 0 && subj.percent < 60 && (
                          <span className="inline-flex items-center gap-1 text-red-600 font-bold">
                            <svg
                              className="w-3.5 h-3.5 shrink-0"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              viewBox="0 0 24 24"
                              aria-hidden="true"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
                              />
                            </svg>
                            <span>Warning</span>
                          </span>
                        )}
                        {subj.total > 0 && (
                          <span
                            className={`text-[10px] font-bold ${
                              isSelected ? "text-[#0D1B3E]" : "text-sky-700"
                            }`}
                          >
                            {isSelected ? "Filtering sessions ✓" : "Filter sessions →"}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Sessions: Status Tabs + Subject Filter Dropdown */}
        <section className="space-y-4 pt-1">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">
                Recent Sessions ({filteredHistory.length})
              </h3>
              <span className="text-[11px] font-semibold text-slate-400">
                Newest first · Read-only history
              </span>
            </div>

            {/* Unified Filter Row: Status Tabs + Subject Dropdown */}
            <div className="bg-white border border-slate-200 rounded-2xl p-2.5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div
                role="tablist"
                aria-label="Filter recent sessions by status"
                className="flex gap-1 bg-[#F4F7FC] p-1 rounded-xl border border-slate-200"
              >
                {(
                  [
                    { key: "ALL", label: "All Sessions", count: statusCounts.all },
                    { key: "PRESENT", label: "Present", count: statusCounts.present },
                    { key: "ABSENT", label: "Absent", count: statusCounts.absent },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === tab.key}
                    id={`records-filter-${tab.key.toLowerCase()}`}
                    onClick={() => setStatusFilter(tab.key)}
                    className={`flex-1 sm:flex-initial py-1.5 px-3 text-[10px] font-bold rounded-lg uppercase tracking-wider transition-all duration-200 cursor-pointer whitespace-nowrap ${
                      statusFilter === tab.key
                        ? "bg-[#0D1B3E] text-white shadow-xs"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                ))}
              </div>

              <div className="sm:min-w-[210px]">
                <select
                  id="records-subject-filter"
                  aria-label="Filter recent sessions by subject"
                  value={subjectFilter}
                  onChange={(e) => setSubjectFilter(e.target.value)}
                  className="w-full bg-[#F4F7FC] border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-[#0D1B3E] focus:outline-none focus:border-[#0D1B3E] cursor-pointer"
                >
                  <option value="ALL">All Subjects ({dynamicHistory.length})</option>
                  {subjects.map((subj) => (
                    <option key={subj.id} value={subj.id}>
                      {subj.code} — {subj.name} ({subj.total})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Scannable Session History List */}
          <div className="space-y-2.5">
            {filteredHistory.map((item) => (
              <div
                key={item.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-4 shadow-xs hover:border-slate-300 transition-colors"
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  {/* Top Row: Subject Code Badge + Subject Name + Session # Label */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {item.courseCode && (
                      <span className="font-mono text-[10px] font-extrabold text-[#0D1B3E] bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md shrink-0">
                        {item.courseCode}
                      </span>
                    )}
                    <h4 className="text-xs font-extrabold text-[#0D1B3E] truncate">{item.course}</h4>
                    <span className="text-[10px] font-bold text-sky-800 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-md shrink-0">
                      Session #{item.sessionNumber}
                    </span>
                  </div>

                  {/* Metadata Row: Date + Time + Location + Verification Method */}
                  <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-500 font-medium">
                    <span className="font-semibold text-slate-700">{item.date}</span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="font-mono text-[11px] font-bold text-slate-700">
                      {item.time} WIB
                    </span>
                    {item.location && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span>{item.location}</span>
                      </>
                    )}
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className={item.status === "ABSENT" ? "text-slate-400 italic" : "text-slate-500"}>
                      {item.method}
                    </span>
                  </div>
                </div>

                {/* Right-Aligned Status Pill */}
                <div className="shrink-0">
                  {item.status === "PRESENT" ? (
                    <span className="inline-flex items-center justify-center min-w-[74px] bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold px-2.5 py-1 rounded-lg uppercase tracking-wider">
                      Present
                    </span>
                  ) : item.status === "LATE" ? (
                    <span className="inline-flex items-center justify-center min-w-[74px] bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-extrabold px-2.5 py-1 rounded-lg uppercase tracking-wider">
                      Late
                    </span>
                  ) : (
                    <span className="inline-flex items-center justify-center min-w-[74px] bg-red-50 text-red-600 border border-red-200 text-[10px] font-extrabold px-2.5 py-1 rounded-lg uppercase tracking-wider">
                      Absent
                    </span>
                  )}
                </div>
              </div>
            ))}

            {!loading && filteredHistory.length === 0 && (
              <div className="text-center py-7 px-4 text-slate-400 text-xs font-medium bg-white rounded-2xl border border-dashed border-slate-200">
                {subjectFilter !== "ALL"
                  ? "No sessions found for this subject and status filter yet."
                  : "No sessions match this filter."}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
