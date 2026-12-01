"use client";

import { useEffect, useMemo, useState } from "react";
import Header from "@/components/Header";
import { attendanceApi, sessionsApi, subjectsApi } from "@/lib/api";
import type { AttendanceRecord, ClassSession, Subject } from "@/lib/api";
import { getSessionStatus } from "@/lib/sessionHistory";

interface SubjectSummary {
  id: string;
  name: string;
  code: string;
  lecturerName?: string;
  percent: number;
  attended: number;
  total: number;
  color: string;
  textColor: string;
}

interface SessionHistoryRow {
  id: string;
  course: string;
  courseCode?: string;
  date: string;
  status: "PRESENT" | "LATE" | "ABSENT";
  method: string;
}

function getAttendanceColors(percent: number): { color: string; textColor: string } {
  if (percent >= 75) {
    return { color: "bg-emerald-500", textColor: "text-emerald-600" };
  }
  if (percent >= 60) {
    return { color: "bg-amber-500", textColor: "text-amber-600" };
  }
  return { color: "bg-red-500", textColor: "text-red-600" };
}

export default function AttendanceRecordsPage() {
  const [filter, setFilter] = useState<"ALL" | "PRESENT" | "ABSENT">("ALL");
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
          subjectsApi.list().catch(() => [] as Subject[]),
          sessionsApi.listAll().catch(() => [] as ClassSession[]),
          studentId ? attendanceApi.byStudent(studentId).catch(() => [] as AttendanceRecord[]) : Promise.resolve([]),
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

  // Build real subject statistics strictly for the student's enrolled subjects
  const subjects: SubjectSummary[] = useMemo(() => {
    return enrolledSubjects.map((subj) => {
      const subjSessions = enrolledSessions.filter((s) => s.subjectId === subj.id);
      // Count completed sessions + any live session already checked into
      const countableSessions = subjSessions.filter(
        (s) => getSessionStatus(s) !== "LIVE" || recordBySessionId.has(s.id)
      );
      const attended = countableSessions.filter((s) => {
        const rec = recordBySessionId.get(s.id);
        return rec && (rec.status === "PRESENT" || rec.status === "LATE");
      }).length;
      const total = countableSessions.length;
      const percent = total > 0 ? Math.round((attended / total) * 100) : 0;

      return {
        id: subj.id,
        name: subj.name,
        code: subj.code,
        lecturerName: subj.lecturerName,
        attended,
        total,
        percent,
        ...getAttendanceColors(percent),
      };
    });
  }, [enrolledSubjects, enrolledSessions, recordBySessionId]);

  const lowAttendanceSubjects = useMemo(
    () => subjects.filter((s) => s.total > 0 && s.percent < 60),
    [subjects]
  );

  // Build real Recent Sessions strictly from enrolled subjects' sessions
  const dynamicHistory: SessionHistoryRow[] = useMemo(() => {
    const rows: SessionHistoryRow[] = [];
    const enrolledIds = new Set(enrolledSubjects.map((s) => s.id));

    enrolledSessions
      .filter((s) => s.subjectId && enrolledIds.has(s.subjectId))
      .forEach((session) => {
        const rec = recordBySessionId.get(session.id);
        const isLive = getSessionStatus(session) === "LIVE";

        // Skip open live sessions the student hasn't checked into yet (not absent yet)
        if (isLive && !rec) return;

        const dateIso = rec?.timestamp || session.createdAt;
        const formattedDate = dateIso
          ? new Date(dateIso).toLocaleDateString("en-US", {
              month: "long",
              day: "numeric",
              year: "numeric",
            })
          : "Unknown date";

        if (rec) {
          rows.push({
            id: rec.id || session.id,
            course: session.courseName,
            courseCode: session.courseCode,
            date: formattedDate,
            status: rec.status === "LATE" ? "LATE" : rec.status === "ABSENT" ? "ABSENT" : "PRESENT",
            method:
              rec.verificationMethods && rec.verificationMethods.length > 0
                ? rec.verificationMethods.join(" + ")
                : rec.status === "ABSENT"
                ? "No check-in"
                : "Verified",
          });
        } else {
          rows.push({
            id: `absent-${session.id}`,
            course: session.courseName,
            courseCode: session.courseCode,
            date: formattedDate,
            status: "ABSENT",
            method: "No check-in",
          });
        }
      });

    return rows;
  }, [enrolledSubjects, enrolledSessions, recordBySessionId]);

  const filteredHistory = dynamicHistory.filter((h) => {
    if (filter === "PRESENT") return h.status === "PRESENT" || h.status === "LATE";
    if (filter === "ABSENT") return h.status === "ABSENT";
    return true;
  });

  const handleExportPDF = async () => {
    if (pdfGenerating) return;
    setPdfGenerating(true);

    try {
      const { jsPDF } = await import("jspdf");
      const autoTable = (await import("jspdf-autotable")).default;
      await new Promise((r) => setTimeout(r, 250));

      const studentName = localStorage.getItem("userName") || "Student";
      const studentId = localStorage.getItem("userId") || "STU-UNKNOWN";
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
      doc.rect(0, 0, PW, 34, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(16);
      doc.text("AttendSmart - Official Student Attendance Report", ML, 14);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(`Student Name: ${studentName}`, ML, 22);
      doc.text(`Student ID: ${studentId}`, ML, 28);
      doc.text(`Export Date: ${exportDate}`, PW - ML, 28, { align: "right" });

      // ── Overall summary ──
      const totalSessions = subjects.reduce((n, s) => n + s.total, 0);
      const totalPresent = subjects.reduce((n, s) => n + s.attended, 0);
      const totalAbsent = totalSessions - totalPresent;
      const overallPct = totalSessions > 0 ? Math.round((totalPresent / totalSessions) * 100) : 0;
      const belowCount = lowAttendanceSubjects.length;

      doc.setTextColor(13, 27, 62);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.text("Overall Summary", ML, 44);

      doc.setFillColor(244, 247, 252);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);
      doc.roundedRect(ML, 48, CW, 30, 2, 2, "FD");

      const summary: [string, string][] = [
        ["Enrolled Subjects", String(subjects.length)],
        ["Total Sessions Held", String(totalSessions)],
        ["Total Attended", String(totalPresent)],
        ["Total Absent", String(totalAbsent)],
        ["Overall Attendance", `${overallPct}%`],
        ["Subjects Below 60% Requirement", String(belowCount)],
      ];
      summary.forEach(([label, value], i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const x = ML + 5 + col * (CW / 2);
        const yy = 56 + row * 8;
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
      doc.text("Enrolled Subject Breakdown", ML, 90);

      autoTable(doc, {
        startY: 94,
        margin: { left: ML, right: ML },
        theme: "grid",
        head: [
          ["Subject Code & Name", "Total Classes", "Attended", "Missed", "Attendance %", "Status"],
        ],
        body: subjects.map((s) => [
          `${s.code} - ${s.name}`,
          String(s.total),
          String(s.attended),
          String(s.total - s.attended),
          `${s.percent}%`,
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

      <main id="pdf-content" className="flex-1 p-6 sm:p-8 max-w-[620px] w-full mx-auto space-y-6 bg-[#f8fafc]">
        {/* Title & PDF Export */}
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-extrabold text-[#0D1B3E]">Attendance Records</h2>
            <p className="text-slate-500 text-xs font-semibold mt-1">
              Attendance breakdown across your enrolled subjects.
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

        {/* Subjects list cards */}
        <div className="space-y-4">
          <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">
            Enrolled Subject Statistics ({subjects.length})
          </h3>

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
            <div className="grid grid-cols-1 gap-4">
              {subjects.map((subj) => (
                <div
                  key={subj.id}
                  className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-sm space-y-3"
                >
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <span className="text-[10px] font-bold text-slate-500 font-mono uppercase">
                        {subj.code}
                        {subj.lecturerName ? ` · ${subj.lecturerName}` : ""}
                      </span>
                      <h4 className="text-sm font-extrabold text-[#0D1B3E] mt-0.5">{subj.name}</h4>
                    </div>
                    <span className={`text-base font-black ${subj.textColor}`}>{subj.percent}%</span>
                  </div>

                  {/* Progress bar */}
                  <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ${subj.color}`}
                      style={{ width: `${subj.percent}%` }}
                    />
                  </div>

                  <div className="flex justify-between items-center text-[11px] text-slate-500 font-medium">
                    <span>
                      {subj.attended}/{subj.total} Sessions Attended
                    </span>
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
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Filter Tabs & Recent Sessions */}
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">Recent Sessions</h3>

            <div
              role="tablist"
              aria-label="Filter recent sessions"
              className="flex gap-1.5 bg-[#F4F7FC] p-1 rounded-xl border border-slate-200"
            >
              {(["ALL", "PRESENT", "ABSENT"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="tab"
                  aria-selected={filter === f}
                  id={`records-filter-${f.toLowerCase()}`}
                  onClick={() => setFilter(f)}
                  className={`py-1.5 px-3.5 text-[10px] font-bold rounded-lg uppercase tracking-wider transition-all duration-200 cursor-pointer ${
                    filter === f
                      ? "bg-[#0D1B3E] text-white shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {f === "ALL" ? "All Sessions" : f}
                </button>
              ))}
            </div>
          </div>

          {/* List of enrolled session history */}
          <div className="space-y-2.5">
            {filteredHistory.map((item) => (
              <div
                key={item.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-3 shadow-sm"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    {item.courseCode && (
                      <span className="font-mono text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                        {item.courseCode}
                      </span>
                    )}
                    <h4 className="text-xs font-bold text-[#0D1B3E] truncate">{item.course}</h4>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-medium">
                    <span>{item.date}</span>
                    <span aria-hidden="true" className="text-slate-300">
                      •
                    </span>
                    <span className={item.status === "ABSENT" ? "text-slate-400 italic" : "text-slate-500"}>
                      {item.method}
                    </span>
                  </div>
                </div>

                {item.status === "PRESENT" ? (
                  <span className="shrink-0 bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2.5 py-1 rounded-md uppercase tracking-wider">
                    Present
                  </span>
                ) : item.status === "LATE" ? (
                  <span className="shrink-0 bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold px-2.5 py-1 rounded-md uppercase tracking-wider">
                    Late
                  </span>
                ) : (
                  <span className="shrink-0 bg-red-50 text-red-600 border border-red-200 text-[10px] font-bold px-2.5 py-1 rounded-md uppercase tracking-wider">
                    Absent
                  </span>
                )}
              </div>
            ))}

            {!loading && filteredHistory.length === 0 && (
              <div className="text-center py-6 text-slate-400 text-xs font-medium bg-white rounded-2xl border border-dashed border-slate-200">
                No sessions match this filter.
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
