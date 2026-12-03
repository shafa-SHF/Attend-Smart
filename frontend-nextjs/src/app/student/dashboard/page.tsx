"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import { sessionsApi, subjectsApi, attendanceApi, usersApi } from "@/lib/api";
import type { ClassSession, Subject, AttendanceRecord } from "@/lib/api";
import {
  ACADEMIC_PERIODS,
  ACTIVE_ACADEMIC_PERIOD,
  NEXT_QUEUED_PERIOD,
  computeNextScheduledClass,
  computeSemesterForPeriod,
  getTermStatus,
  parseClassDetails,
} from "@/lib/classCohorts";

export default function StudentDashboard() {
  const router = useRouter();
  const [userName, setUserName] = useState("Student");
  const [classCode, setClassCode] = useState<string | null>(null);
  const [backendSemester, setBackendSemester] = useState<number | null>(null);
  const [backendBatchYear, setBackendBatchYear] = useState<number | null>(null);
  const [activePeriodLabel, setActivePeriodLabel] = useState<string>(ACTIVE_ACADEMIC_PERIOD);
  const [nextQueuedPeriod, setNextQueuedPeriod] = useState<string>(NEXT_QUEUED_PERIOD);
  const [nextQueuedSemester, setNextQueuedSemester] = useState<number | null>(null);
  const [selectedPeriod, setSelectedPeriod] = useState<string>(ACTIVE_ACADEMIC_PERIOD);

  // Active-period subjects (used for real countdown & active enrollment summary)
  const [activePeriodSubjects, setActivePeriodSubjects] = useState<Subject[]>([]);
  // Displayed subjects for the selected academic period tab
  const [displayedSubjects, setDisplayedSubjects] = useState<Subject[]>([]);
  const [activeSessions, setActiveSessions] = useState<ClassSession[]>([]);
  const [allEnrolledSessions, setAllEnrolledSessions] = useState<ClassSession[]>([]);
  const [studentRecords, setStudentRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [periodLoading, setPeriodLoading] = useState(false);

  // Live wall-clock tick for real WIB next-class countdown
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const loadDashboard = useCallback(async (period: string = ACTIVE_ACADEMIC_PERIOD) => {
    const studentId = localStorage.getItem("userId");
    try {
      const [me, activeSubjs, periodSubjs, active, sessions, records] = await Promise.all([
        usersApi.me().catch(() => null),
        subjectsApi.list(ACTIVE_ACADEMIC_PERIOD).catch(() => [] as Subject[]),
        period === ACTIVE_ACADEMIC_PERIOD
          ? Promise.resolve(null as Subject[] | null)
          : subjectsApi.list(period).catch(() => [] as Subject[]),
        sessionsApi.listActive().catch(() => [] as ClassSession[]),
        sessionsApi.listAll().catch(() => [] as ClassSession[]),
        studentId ? attendanceApi.byStudent(studentId).catch(() => [] as AttendanceRecord[]) : Promise.resolve([]),
      ]);

      if (me) {
        setUserName(me.name || "Student");
        setClassCode(me.classCode || null);
        setBackendSemester(me.currentSemester ?? null);
        setBackendBatchYear(me.batchYear ?? null);
        if (me.activeAcademicPeriod) setActivePeriodLabel(me.activeAcademicPeriod);
        if (me.nextQueuedPeriod) setNextQueuedPeriod(me.nextQueuedPeriod);
        setNextQueuedSemester(me.nextQueuedSemester ?? null);
        if (me.classCode) localStorage.setItem("userClassCode", me.classCode);
      } else {
        setUserName(localStorage.getItem("userName") || "Student");
        setClassCode(localStorage.getItem("userClassCode"));
      }

      setActivePeriodSubjects(activeSubjs);
      setDisplayedSubjects(periodSubjs ?? activeSubjs);
      setActiveSessions(active);
      setAllEnrolledSessions(sessions);
      setStudentRecords(records);
    } catch (err) {
      console.error("Error loading student dashboard:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUserName(localStorage.getItem("userName") || "Student");
    setClassCode(localStorage.getItem("userClassCode"));
    loadDashboard(ACTIVE_ACADEMIC_PERIOD);

    const activePoll = setInterval(() => {
      sessionsApi
        .listActive()
        .then(setActiveSessions)
        .catch(() => {});
    }, 5000);

    return () => clearInterval(activePoll);
  }, [loadDashboard]);

  // Real 1-second tick for WIB countdown timer
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const handlePeriodChange = async (nextPeriod: string) => {
    setSelectedPeriod(nextPeriod);
    if (nextPeriod === activePeriodLabel) {
      setDisplayedSubjects(activePeriodSubjects);
      return;
    }
    setPeriodLoading(true);
    try {
      const subjs = await subjectsApi.list(nextPeriod);
      setDisplayedSubjects(subjs);
    } catch (err) {
      console.error("Error switching academic period:", err);
    } finally {
      setPeriodLoading(false);
    }
  };

  const formatCountdown = (totalSeconds: number) => {
    const clamped = Math.max(0, Math.floor(totalSeconds));
    const days = Math.floor(clamped / 86400);
    const h = Math.floor((clamped % 86400) / 3600);
    const m = Math.floor((clamped % 3600) / 60);
    const s = clamped % 60;
    const hms = `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
    return days > 0 ? `${days}d ${hms}` : hms;
  };

  const classDetails = useMemo(
    () => parseClassDetails(classCode, activePeriodLabel),
    [classCode, activePeriodLabel]
  );

  const currentBatchYear = backendBatchYear ?? classDetails?.batchYear ?? null;
  const currentSemester = backendSemester ?? classDetails?.semester ?? null;
  const selectedPeriodSemester = useMemo(
    () => computeSemesterForPeriod(classCode, selectedPeriod),
    [classCode, selectedPeriod]
  );

  const activeSubjectIds = useMemo(
    () => new Set(activeSessions.map((s) => s.subjectId).filter(Boolean)),
    [activeSessions]
  );

  const recordsBySessionId = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    studentRecords.forEach((r) => map.set(r.sessionId, r));
    return map;
  }, [studentRecords]);

  // Compute real next scheduled class in WIB from active-period (2026/2027 Gasal) subjects
  const nextScheduled = useMemo(
    () => computeNextScheduledClass(activePeriodSubjects, nowMs),
    [activePeriodSubjects, nowMs]
  );

  // Derive countdown banner values (prefer active live session window if any)
  const bannerState = useMemo(() => {
    if (activeSessions.length > 0) {
      const live = activeSessions[0];
      const expMs = live.expiresAt
        ? Date.parse(live.expiresAt)
        : live.createdAt
        ? Date.parse(live.createdAt) + 2 * 3600 * 1000
        : nowMs + 3600 * 1000;
      const secsLeft = Math.max(0, Math.floor((expMs - nowMs) / 1000));
      return {
        eyebrow: "Active Session Window",
        clock: formatCountdown(secsLeft),
        title: `${live.courseCode ? `${live.courseCode}: ` : ""}${live.courseName}`,
        subtitle: `${live.floor} · ${live.room}`,
      };
    }

    if (nextScheduled) {
      const semTag = currentSemester ? ` · Semester ${currentSemester}` : "";
      return {
        eyebrow: nextScheduled.inProgress
          ? `Scheduled Class In Progress (WIB)${semTag}`
          : `Next Scheduled Session · ${activePeriodLabel}${semTag}`,
        clock: formatCountdown(
          nextScheduled.inProgress ? nextScheduled.secondsUntilEnd : nextScheduled.secondsUntilStart
        ),
        title: `${nextScheduled.subject.code}: ${nextScheduled.subject.name}`,
        subtitle: `${nextScheduled.subject.schedule}${
          nextScheduled.subject.lecturerName ? ` · ${nextScheduled.subject.lecturerName}` : ""
        }`,
      };
    }

    if (loading) {
      return {
        eyebrow: `Loading Schedule · ${activePeriodLabel}`,
        clock: "--:--:--",
        title: "Loading your enrolled classes…",
        subtitle: "Syncing your class cohort, semester, and upcoming WIB sessions",
      };
    }

    if (classDetails) {
      return {
        eyebrow: `${activePeriodLabel}${currentSemester ? ` · Semester ${currentSemester}` : ""}`,
        clock: "--:--:--",
        title: `No ${classDetails.code} subjects assigned yet`,
        subtitle: `Recognized as ${classDetails.code} (${classDetails.programName} · Batch ${classDetails.batchYear}${
          currentSemester ? ` · Semester ${currentSemester}` : ""
        }). Subjects will appear once assigned to your cohort.`,
      };
    }

    return {
      eyebrow: "Next Enrolled Session",
      clock: "--:--:--",
      title: "No enrolled classes yet",
      subtitle: "Contact an administrator to assign your Batch 2024 (TI24*) class cohort.",
    };
  }, [activeSessions, nextScheduled, nowMs, loading, activePeriodLabel, currentSemester, classDetails]);

  const subjectCards = useMemo(() => {
    const selectedStatus = getTermStatus(selectedPeriod);
    const isActiveTab = selectedStatus === "ACTIVE";
    return displayedSubjects.map((subj) => {
      const subjTermStatus = subj.termStatus ?? getTermStatus(subj.academicPeriod ?? selectedPeriod);
      const isLive = isActiveTab && activeSubjectIds.has(subj.id);
      const subjSessions = allEnrolledSessions.filter((s) => s.subjectId === subj.id);
      const latestSession = subjSessions[0];
      const latestRecord = latestSession ? recordsBySessionId.get(latestSession.id) : undefined;

      let status: "LIVE" | "PRESENT" | "LATE" | "ABSENT" | "ENROLLED" | "QUEUED" | "ARCHIVED" =
        subjTermStatus === "QUEUED_AFTER_GASAL"
          ? "QUEUED"
          : isActiveTab
          ? "ENROLLED"
          : "ARCHIVED";

      if (isLive) {
        status = latestRecord ? (latestRecord.status as "PRESENT" | "LATE") : "LIVE";
      } else if (isActiveTab && latestRecord) {
        status = latestRecord.status === "LATE" ? "LATE" : "PRESENT";
      } else if (isActiveTab && latestSession) {
        status = "ABSENT";
      }

      return {
        ...subj,
        status,
        subjTermStatus,
        displaySemester: subj.semester ?? selectedPeriodSemester,
      };
    });
  }, [displayedSubjects, selectedPeriod, activeSubjectIds, allEnrolledSessions, recordsBySessionId, selectedPeriodSemester]);

  const selectedTermStatus = getTermStatus(selectedPeriod);
  const isViewingActivePeriod = selectedTermStatus === "ACTIVE";
  const isViewingQueuedEven = selectedTermStatus === "QUEUED_AFTER_GASAL";
  const resolvedNextQueuedSemester =
    nextQueuedSemester ?? computeSemesterForPeriod(classCode, nextQueuedPeriod);

  return (
    <div className="flex-1 flex flex-col">
      <Header />

      <main className="flex-1 px-5 sm:px-8 py-6 sm:py-8 max-w-[740px] w-full mx-auto space-y-6 pb-24">
        {/* Welcome Message + Class, Batch & Semester Summary */}
        <div className="space-y-3">
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight text-[#0D1B3E]">Welcome back, {userName}!</h2>
            <p className="text-slate-500 text-xs font-semibold mt-1">
              {activePeriodSubjects.length > 0
                ? `Enrolled in ${activePeriodSubjects.length} active ${
                    activePeriodSubjects.length === 1 ? "class" : "classes"
                  } for ${activePeriodLabel}${currentSemester ? ` (Semester ${currentSemester})` : ""}.`
                : classDetails
                ? `Recognized in ${classDetails.code} · Batch ${currentBatchYear} · Semester ${currentSemester} (${activePeriodLabel}).`
                : "Ready for today's classes?"}
            </p>
          </div>

          {classDetails && (
            <div
              id="student-cohort-summary"
              className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    id="student-class-badge"
                    className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-extrabold font-mono bg-[#0D1B3E] text-white"
                  >
                    {classDetails.code}
                  </span>
                  <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold bg-sky-50 text-sky-800 border border-sky-200">
                    Batch {currentBatchYear}
                  </span>
                  {currentSemester && (
                    <span
                      id="student-semester-badge"
                      className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-extrabold bg-emerald-50 text-emerald-800 border border-emerald-200"
                    >
                      Semester {currentSemester} · Odd (Gasal) Ongoing
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => router.push("/student/profile")}
                  className="text-[11px] font-bold text-sky-700 hover:text-sky-900 hover:underline cursor-pointer"
                >
                  Class Details
                </button>
              </div>
              <p className="text-[11px] font-medium text-slate-500 flex items-center gap-2 flex-wrap">
                <span>
                  <strong className="text-slate-700">{classDetails.programName}</strong> · Active Term:{" "}
                  <strong className="text-emerald-700">{activePeriodLabel} (Odd)</strong>
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  Next After Gasal:{" "}
                  <strong className="text-amber-700">
                    {nextQueuedPeriod} (Even{resolvedNextQueuedSemester ? ` · Sem ${resolvedNextQueuedSemester}` : ""})
                  </strong>
                </span>
              </p>
            </div>
          )}
        </div>

        {/* Read-only notice if student has no classCode assigned yet */}
        {!loading && !classCode && (
          <div className="bg-amber-50 border border-amber-200 rounded-3xl p-5 shadow-sm">
            <h3 className="text-sm font-extrabold text-amber-900">
              Class Cohort Not Assigned Yet
            </h3>
            <p className="text-xs text-amber-800 font-medium mt-1 leading-relaxed">
              Class cohort assignments are managed by the system administrator. Please contact your
              administrator to assign your Batch 2024 (TI24*) class for{" "}
              <strong>{activePeriodLabel}</strong>.
            </p>
          </div>
        )}

        {/* Real WIB Next Scheduled Session / Active Session Countdown Card */}
        <div className="bg-[#0D1B3E] rounded-3xl p-6 text-white shadow-lg relative overflow-hidden">
          <div className="absolute right-[-10%] top-[-20%] w-36 h-36 rounded-full bg-blue-800/30 blur-xl pointer-events-none" />
          <p className="text-[10px] font-bold text-slate-300 uppercase tracking-widest text-center">
            {bannerState.eyebrow}
          </p>
          <h3 className="text-3xl sm:text-5xl font-black text-center mt-3 tracking-widest font-mono">
            {bannerState.clock}
          </h3>
          <p className="text-center text-sm text-white mt-2.5 font-bold">{bannerState.title}</p>
          <p className="text-center text-[11px] text-slate-300 mt-1 font-medium leading-relaxed">
            {bannerState.subtitle}
          </p>
        </div>

        {/* Dynamic Active Session Alerts (Enrolled Subjects Only) */}
        {activeSessions.length > 0 && (
          <div className="space-y-2.5">
            {activeSessions.map((session) => {
              const checkedIn = recordsBySessionId.has(session.id);
              return (
                <div
                  key={session.id}
                  className="bg-emerald-50 border border-emerald-200 rounded-3xl p-5 flex items-center justify-between gap-4 shadow-sm"
                >
                  <div className="space-y-1 min-w-0">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 uppercase tracking-wider">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-ping" />
                      Live Session Active
                    </span>
                    <h4 className="text-sm font-extrabold text-[#0D1B3E] truncate">
                      {session.courseCode ? `${session.courseCode} · ` : ""}
                      {session.courseName}
                    </h4>
                    <p className="text-[11px] text-slate-600 font-medium">
                      {session.floor} · {session.room}
                    </p>
                  </div>

                  {checkedIn ? (
                    <span className="shrink-0 bg-emerald-600 text-white text-[10px] font-bold px-3 py-1.5 rounded-xl uppercase tracking-wider">
                      Checked In
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => router.push("/student/scan")}
                      className="shrink-0 bg-[#0D1B3E] hover:bg-[#1E2D5A] text-white text-xs font-bold px-3.5 py-2 rounded-xl transition-colors cursor-pointer"
                    >
                      Check In
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Large Scan QR Code Button */}
        <button
          type="button"
          onClick={() => router.push("/student/scan")}
          className="w-full bg-white hover:bg-slate-50 border-2 border-dashed border-slate-300 rounded-3xl p-8 flex flex-col items-center justify-center gap-3 transition-all duration-200 group cursor-pointer shadow-sm hover:shadow-md"
        >
          <div className="w-16 h-16 rounded-full bg-[#F4F7FC] text-[#0D1B3E] flex items-center justify-center group-hover:scale-110 transition-transform duration-300 shadow-inner">
            <svg className="w-8 h-8" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v1m6 11h2m-6 0h-2m0 0v2m0-2v-2m4 4h-4m10-4V8a2 2 0 00-2-2h-3m-6 0H6a2 2 0 00-2 2v8a2 2 0 002 2h3" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 9h1v1H9V9zm5 0h1v1h-1V9zm-5 5h1v1H9v-1z" />
            </svg>
          </div>
          <span className="text-sm font-extrabold text-[#0D1B3E]">Scan QR to Check In</span>
          <span className="text-[11px] font-semibold text-slate-400">
            Initiate multi-factor verification for your enrolled classes
          </span>
        </button>

        {/* Enrolled Classes List + Academic Period & Semester Selector */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-extrabold text-slate-500 uppercase tracking-widest">
                {isViewingActivePeriod
                  ? `Active Odd Semester Classes (${displayedSubjects.length})`
                  : isViewingQueuedEven
                  ? `Queued Even Semester Subjects (${displayedSubjects.length})`
                  : `Prior Odd Semester Curriculum (${displayedSubjects.length})`}
              </h3>
              <p className="text-[11px] font-semibold text-slate-400 mt-0.5">
                {selectedPeriod}
                {selectedPeriodSemester ? ` · Semester ${selectedPeriodSemester}` : ""}
                {classDetails ? ` · ${classDetails.code}` : ""}
              </p>
            </div>
            <select
              id="student-period-select"
              aria-label="Academic period"
              value={selectedPeriod}
              onChange={(e) => handlePeriodChange(e.target.value)}
              className="bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-[11px] font-bold text-[#0D1B3E] focus:outline-none focus:border-[#0D1B3E] cursor-pointer shadow-xs"
            >
              {ACADEMIC_PERIODS.map((p) => {
                const sem = computeSemesterForPeriod(classCode, p.value);
                const statusTag =
                  p.termStatus === "ACTIVE"
                    ? "Active Odd"
                    : p.termStatus === "QUEUED_AFTER_GASAL"
                    ? "Even · Queued After Gasal"
                    : "Prior Odd";
                const label = sem
                  ? `${p.value} (${statusTag} · Sem ${sem})`
                  : p.label;
                return (
                  <option key={p.value} value={p.value}>
                    {label}
                  </option>
                );
              })}
            </select>
          </div>

          {isViewingQueuedEven && (
            <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl px-4 py-3 text-xs font-semibold leading-relaxed">
              <strong>Even (Genap) Semester — Queued After Ongoing Odd (Gasal) Term (Read-Only):</strong>{" "}
              <span className="font-medium">
                <strong>{activePeriodLabel}</strong> is currently ongoing. These Even (Genap) subjects are staged for after Gasal and are read-only right now.
              </span>
            </div>
          )}

          {!isViewingActivePeriod && !isViewingQueuedEven && (
            <div className="bg-slate-50 border border-slate-200 text-slate-700 rounded-2xl px-4 py-3 text-xs font-semibold leading-relaxed">
              <strong>Read-Only Prior Term:</strong>{" "}
              <span className="font-medium">
                Past classes and historical attendance records can be viewed and exported as PDF from Attendance Records, but cannot be edited or altered retroactively.
              </span>
            </div>
          )}

          {loading || periodLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-20 rounded-2xl bg-white border border-slate-200 animate-pulse" />
              ))}
            </div>
          ) : subjectCards.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-8 text-center space-y-2">
              <p className="text-sm font-bold text-[#0D1B3E]">
                {classDetails
                  ? `No subjects assigned to ${classDetails.code} for ${selectedPeriod}${
                      selectedPeriodSemester ? ` (Semester ${selectedPeriodSemester})` : ""
                    }`
                  : "No enrolled subjects yet"}
              </p>
              <p className="text-xs text-slate-500 leading-relaxed max-w-md mx-auto">
                {classDetails
                  ? `Your account is recognized as ${classDetails.code} (${classDetails.programName} · Batch ${classDetails.batchYear}${
                      currentSemester ? ` · Semester ${currentSemester}` : ""
                    }). Subjects for your cohort will appear here automatically once configured.`
                  : "Link your Batch 2024 or 2025 class cohort or contact your administrator."}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {subjectCards.map((item) => (
                <div
                  key={item.id}
                  className="bg-white border border-slate-200/80 rounded-2xl p-5 flex items-center justify-between gap-4 shadow-xs hover:border-slate-300 transition-all"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-extrabold text-[#0D1B3E] bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md font-mono">
                        {item.code}
                      </span>
                      {item.academicPeriod && (
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                            item.activePeriod
                              ? "text-sky-700 bg-sky-50 border-sky-200"
                              : "text-slate-600 bg-slate-50 border-slate-200"
                          }`}
                        >
                          {item.academicPeriod}
                        </span>
                      )}
                      {item.displaySemester && (
                        <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                          Sem {item.displaySemester}
                        </span>
                      )}
                    </div>
                    <h4 className="text-sm font-extrabold text-[#0D1B3E]">{item.name}</h4>
                    <p className="text-xs font-semibold text-slate-600">
                      {item.schedule || `${item.defaultFloor} · ${item.defaultRoom}`}
                    </p>
                    <p className="text-[11px] text-slate-500 font-medium leading-snug">
                      {item.lecturerName || "Assigned Lecturer"}
                      {item.lecturerNote ? ` ${item.lecturerNote}` : ""}
                      {" · "}
                      {item.defaultFloor} · {item.defaultRoom}
                    </p>
                  </div>

                  {/* Standardized Right-Aligned Status Pills */}
                  {item.status === "LIVE" && (
                    <span className="shrink-0 inline-flex items-center gap-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                      Live Now
                    </span>
                  )}
                  {item.status === "PRESENT" && (
                    <span className="shrink-0 inline-flex items-center bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider">
                      Present
                    </span>
                  )}
                  {item.status === "LATE" && (
                    <span className="shrink-0 inline-flex items-center bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider">
                      Late
                    </span>
                  )}
                  {item.status === "ABSENT" && (
                    <span className="shrink-0 inline-flex items-center bg-red-50 text-red-600 border border-red-200 text-[10px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider">
                      Absent
                    </span>
                  )}
                  {item.status === "ENROLLED" && (
                    <span className="shrink-0 inline-flex items-center bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider">
                      Active Odd{item.displaySemester ? ` · Sem ${item.displaySemester}` : ""}
                    </span>
                  )}
                  {item.status === "QUEUED" && (
                    <span className="shrink-0 inline-flex items-center bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider">
                      Queued After Gasal
                    </span>
                  )}
                  {item.status === "ARCHIVED" && (
                    <span className="shrink-0 inline-flex items-center bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider">
                      Prior Odd
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
