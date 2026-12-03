"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Header from "@/components/Header";
import RotatingQrDisplay from "@/components/RotatingQrDisplay";
import { sessionsApi, attendanceApi, subjectsApi } from "@/lib/api";
import type {
  ClassOffering,
  ClassSession,
  AttendanceRecord,
  Subject,
  UserProfile,
} from "@/lib/api";
import {
  ACADEMIC_PERIODS,
  ACTIVE_ACADEMIC_PERIOD,
  BATCH_FILTER_OPTIONS,
  computeNextScheduledClass,
  computeSemesterForPeriod,
  formatOfferingBadge,
  getTermStatus,
  parseClassDetails,
} from "@/lib/classCohorts";
import type { Batch2024FilterValue } from "@/lib/classCohorts";
import { saveClosedSession } from "@/lib/sessionHistory";

interface FeedEntry {
  studentId: string;
  studentName: string;
  scannedAt: string;
  locationStatus: string;
  identityStatus: string;
  status: string;
}

interface CohortGroup {
  key: string;
  title: string;
  subtitle: string;
  accentClass: string;
  subjects: Subject[];
}

function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(clamped / 86400);
  const h = Math.floor((clamped % 86400) / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  const hms = `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s
    .toString()
    .padStart(2, "0")}`;
  return days > 0 ? `${days}d ${hms}` : hms;
}

function resolveSubjectTi24Codes(subj: Subject): string[] {
  const codes = new Set<string>();
  if (subj.offerings && subj.offerings.length > 0) {
    subj.offerings.forEach((o) => {
      if (o.batchYear === 2024 && o.batchCode) codes.add(o.batchCode.toUpperCase());
    });
  }
  if (subj.classCodes && subj.classCodes.length > 0) {
    subj.classCodes.forEach((code) => {
      const details = parseClassDetails(code);
      if (details && details.batchYear === 2024) {
        codes.add(details.code);
      }
    });
  }
  return Array.from(codes).sort();
}

function buildOfferingBadges(subj: Subject): { key: string; label: string; batchCode: string; isEven: boolean }[] {
  const period = subj.academicTerm || subj.academicPeriod || ACTIVE_ACADEMIC_PERIOD;
  const fallbackParity: "ODD" | "EVEN" =
    subj.termType || (period.toLowerCase().includes("genap") ? "EVEN" : "ODD");

  if (subj.offerings && subj.offerings.length > 0) {
    return subj.offerings
      .filter((o: ClassOffering) => o.batchYear === 2024)
      .map((o: ClassOffering) => ({
        key: o.id || `${subj.id}-${o.batchCode}`,
        label: formatOfferingBadge(o.batchCode, o.batchYear, o.termType ?? fallbackParity, o.semesterNumber),
        batchCode: o.batchCode,
        isEven: (o.termType ?? fallbackParity) === "EVEN",
      }));
  }

  if (subj.classCodes && subj.classCodes.length > 0) {
    return subj.classCodes
      .map((code) => {
        const details = parseClassDetails(code, period);
        if (!details) return null;
        const sem = computeSemesterForPeriod(code, period) ?? subj.semesterNumber ?? subj.semester ?? null;
        return {
          key: `${subj.id}-${code}`,
          label: formatOfferingBadge(code, details.batchYear, fallbackParity, sem),
          batchCode: details.code,
          isEven: fallbackParity === "EVEN",
        };
      })
      .filter((item): item is { key: string; label: string; batchCode: string; isEven: boolean } => item !== null);
  }

  return [];
}

export default function LecturerDashboard() {
  // ── Filter bar state (Default: active 2026/2027 Gasal + All Batch 2024 TI24*) ─
  const [termFilter, setTermFilter] = useState<string>(ACTIVE_ACADEMIC_PERIOD);
  const [batchFilter, setBatchFilter] = useState<Batch2024FilterValue>("ALL");

  // ── Assigned Subjects & Rosters ─────────────────────────────────────────────
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [heroActiveSubjects, setHeroActiveSubjects] = useState<Subject[]>([]);
  const [allStudents, setAllStudents] = useState<UserProfile[]>([]);
  const [subjectsLoading, setSubjectsLoading] = useState<boolean>(true);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("");

  // Live 1-second WIB clock tick for the Next Scheduled Session hero card
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Roster management modal
  const [rosterSubject, setRosterSubject] = useState<Subject | null>(null);
  const [rosterDraftIds, setRosterDraftIds] = useState<string[]>([]);
  const [savingRoster, setSavingRoster] = useState<boolean>(false);
  const [toast, setToast] = useState<string>("");

  // ── Session states ──────────────────────────────────────────────────────────
  const [isSessionActive, setIsSessionActive] = useState<boolean>(false);
  const [floor, setFloor] = useState<string>("Floor 2");
  const [room, setRoom] = useState<string>("Class A");
  const [sessionData, setSessionData] = useState<ClassSession | null>(null);

  // ── Attendance states ───────────────────────────────────────────────────────
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [quickLaunchingId, setQuickLaunchingId] = useState<string | null>(null);
  const [error, setError] = useState<string>("");
  const [liveFeed, setLiveFeed] = useState<FeedEntry[]>([]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? "" : curr)), 3400);
  }, []);

  // Tick WIB countdown every second while in Control Room
  useEffect(() => {
    if (isSessionActive) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isSessionActive]);

  // Load lecturer's filtered Batch 2024 TI subjects, active-term hero subjects, and student directory
  const loadDashboardData = useCallback(async () => {
    setSubjectsLoading(true);
    setError("");
    const selectedCohortCode = batchFilter === "ALL" ? undefined : batchFilter;
    const isViewingActiveTerm = termFilter === ACTIVE_ACADEMIC_PERIOD;

    try {
      const [filteredSubjects, activeForHero, students] = await Promise.all([
        subjectsApi.list({
          academicTerm: termFilter === "ALL" ? undefined : termFilter,
          batchYear: 2024,
          batchCode: selectedCohortCode,
          currentTermOnly: isViewingActiveTerm,
        }),
        isViewingActiveTerm
          ? Promise.resolve(null as Subject[] | null)
          : subjectsApi
              .list({
                academicTerm: ACTIVE_ACADEMIC_PERIOD,
                batchYear: 2024,
                batchCode: selectedCohortCode,
                currentTermOnly: true,
              })
              .catch(() => [] as Subject[]),
        subjectsApi.listStudents().catch(() => [] as UserProfile[]),
      ]);

      const resolvedHeroSubjects = activeForHero ?? filteredSubjects.filter(
        (s) => s.isCurrentTerm ?? (s.termStatus ?? getTermStatus(s.academicPeriod)) === "ACTIVE"
      );

      setSubjects(filteredSubjects);
      setHeroActiveSubjects(resolvedHeroSubjects);
      setAllStudents(students);

      if (resolvedHeroSubjects.length > 0) {
        setSelectedSubjectId((prev) => {
          if (prev && resolvedHeroSubjects.some((s) => s.id === prev)) return prev;
          const first = resolvedHeroSubjects[0];
          setFloor(first.defaultFloor || "Floor 2");
          setRoom(first.defaultRoom || "Class A");
          return first.id;
        });
      } else {
        setSelectedSubjectId("");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to load assigned subjects.");
    } finally {
      setSubjectsLoading(false);
    }
  }, [termFilter, batchFilter]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  const selectedSubject = useMemo(
    () => heroActiveSubjects.find((s) => s.id === selectedSubjectId) || null,
    [heroActiveSubjects, selectedSubjectId]
  );

  const studentById = useMemo(() => {
    const map = new Map<string, UserProfile>();
    allStudents.forEach((st) => map.set(st.id, st));
    return map;
  }, [allStudents]);

  // Compute next scheduled session in WIB across the lecturer's active 2024/2025 classes
  const nextScheduled = useMemo(
    () => computeNextScheduledClass(heroActiveSubjects, nowMs),
    [heroActiveSubjects, nowMs]
  );

  const heroTargetSubject: Subject | null = useMemo(() => {
    if (nextScheduled?.subject) return nextScheduled.subject;
    return heroActiveSubjects[0] || null;
  }, [nextScheduled, heroActiveSubjects]);

  const heroTargetBadges = useMemo(
    () => (heroTargetSubject ? buildOfferingBadges(heroTargetSubject) : []),
    [heroTargetSubject]
  );

  // Group displayed class cards cleanly by Batch 2024 TI cohort (TI24T / TI24I)
  const groupedSubjects = useMemo<CohortGroup[]>(() => {
    if (subjects.length === 0) return [];

    const periodLabel = termFilter === "ALL" ? "All Selected Terms" : termFilter;
    const sem2024 =
      termFilter === "ALL" ? null : computeSemesterForPeriod("TI24T", termFilter);

    if (batchFilter !== "ALL") {
      return [
        {
          key: `cohort-${batchFilter}`,
          title: `${batchFilter} · Batch 2024 · Teknik Informatika${sem2024 ? ` · Semester ${sem2024}` : ""}`,
          subtitle: `${periodLabel} · ${subjects.length} ${subjects.length === 1 ? "class" : "classes"}`,
          accentClass: "bg-sky-50 text-sky-800 border-sky-200",
          subjects,
        },
      ];
    }

    const multiSection: Subject[] = [];
    const ti24t: Subject[] = [];
    const ti24i: Subject[] = [];
    const other24: Subject[] = [];

    subjects.forEach((subj) => {
      const codes = resolveSubjectTi24Codes(subj);
      if (codes.length > 1) {
        multiSection.push(subj);
      } else if (codes.includes("TI24T")) {
        ti24t.push(subj);
      } else if (codes.includes("TI24I")) {
        ti24i.push(subj);
      } else if (codes.length === 1) {
        other24.push(subj);
      }
    });

    const groups: CohortGroup[] = [];
    if (multiSection.length > 0) {
      groups.push({
        key: "ti24-multi",
        title: `Batch 2024 · Multi-Section (TI24T & TI24I)${sem2024 ? ` · Semester ${sem2024}` : ""}`,
        subtitle: `${multiSection.length} ${multiSection.length === 1 ? "class" : "classes"}`,
        accentClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
        subjects: multiSection,
      });
    }
    if (ti24t.length > 0) {
      groups.push({
        key: "ti24t",
        title: `TI24T · Batch 2024 (Regular T)${sem2024 ? ` · Semester ${sem2024}` : ""}`,
        subtitle: `Teknik Informatika · ${ti24t.length} ${ti24t.length === 1 ? "class" : "classes"}`,
        accentClass: "bg-sky-50 text-sky-800 border-sky-200",
        subjects: ti24t,
      });
    }
    if (ti24i.length > 0) {
      groups.push({
        key: "ti24i",
        title: `TI24I · Batch 2024 (Int'l I)${sem2024 ? ` · Semester ${sem2024}` : ""}`,
        subtitle: `Teknik Informatika · ${ti24i.length} ${ti24i.length === 1 ? "class" : "classes"}`,
        accentClass: "bg-indigo-50 text-indigo-800 border-indigo-200",
        subjects: ti24i,
      });
    }
    if (other24.length > 0) {
      groups.push({
        key: "ti24-other",
        title: `Batch 2024 · Teknik Informatika${sem2024 ? ` · Semester ${sem2024}` : ""}`,
        subtitle: `${other24.length} ${other24.length === 1 ? "class" : "classes"}`,
        accentClass: "bg-sky-50 text-sky-800 border-sky-200",
        subjects: other24,
      });
    }

    return groups;
  }, [subjects, batchFilter, termFilter]);

  const handleSubjectChange = (subjectId: string) => {
    setSelectedSubjectId(subjectId);
    const chosen = heroActiveSubjects.find((s) => s.id === subjectId);
    if (chosen) {
      if (chosen.defaultFloor) setFloor(chosen.defaultFloor);
      if (chosen.defaultRoom) setRoom(chosen.defaultRoom);
    }
  };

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

  // ── Session Launch Handlers ─────────────────────────────────────────────────
  const launchSessionForSubject = async (
    targetSubject: Subject,
    chosenFloor?: string,
    chosenRoom?: string
  ) => {
    const resolvedFloor = chosenFloor || targetSubject.defaultFloor || "Floor 2";
    const resolvedRoom = chosenRoom || targetSubject.defaultRoom || "Class A";

    setLoading(true);
    setQuickLaunchingId(targetSubject.id);
    setError("");
    try {
      const data = await sessionsApi.create({
        subjectId: targetSubject.id,
        courseName: targetSubject.name,
        room: resolvedRoom,
        floor: resolvedFloor,
      });
      setSelectedSubjectId(targetSubject.id);
      setFloor(resolvedFloor);
      setRoom(resolvedRoom);
      localStorage.setItem("activeSessionId", data.id);
      localStorage.removeItem("live_verification_feed");
      setLiveFeed([]);
      setSessionData(data);
      setIsSessionActive(true);
    } catch (err: any) {
      setError(err?.message || "Failed to generate QR session.");
    } finally {
      setLoading(false);
      setQuickLaunchingId(null);
    }
  };

  const handleStartSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSubject || !room || !floor) {
      setError("Please select an assigned subject, floor, and room before starting.");
      return;
    }
    await launchSessionForSubject(selectedSubject, floor, room);
  };

  const handleCloseSession = async () => {
    const sessionId = localStorage.getItem("activeSessionId");
    if (!sessionId) return;
    setLoading(true);
    try {
      const closed = await sessionsApi.close(sessionId);
      if (sessionData) saveClosedSession(closed || sessionData, records);
      localStorage.removeItem("activeSessionId");
      localStorage.removeItem("live_verification_feed");
      setIsSessionActive(false);
      setRecords([]);
      setLiveFeed([]);
      setSessionData(null);
      showToast("Session closed and saved to history.");
    } catch (err: any) {
      setError(err.message || "Failed to close session.");
    } finally {
      setLoading(false);
    }
  };

  // Roster modal helpers
  const openRosterModal = (subj: Subject) => {
    setRosterSubject(subj);
    setRosterDraftIds([...(subj.enrolledStudentIds || [])]);
  };

  const toggleStudentInDraft = (studentId: string) => {
    setRosterDraftIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  };

  const handleSaveRoster = async () => {
    if (!rosterSubject || savingRoster) return;
    setSavingRoster(true);
    setError("");
    try {
      const updated = await subjectsApi.updateEnrollments(rosterSubject.id, rosterDraftIds);
      setSubjects((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setHeroActiveSubjects((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setRosterSubject(null);
      showToast(`Updated roster for ${updated.code} (${updated.enrolledStudentIds.length} students).`);
    } catch (err: any) {
      setError(err?.message || "Failed to update subject roster.");
    } finally {
      setSavingRoster(false);
    }
  };

  // ── Derived counts for Active Session Panel ─────────────────────────────────
  const activeSubject = useMemo(() => {
    const pool = [...heroActiveSubjects, ...subjects];
    if (sessionData?.subjectId) {
      return pool.find((s) => s.id === sessionData.subjectId) || selectedSubject;
    }
    return selectedSubject;
  }, [sessionData, heroActiveSubjects, subjects, selectedSubject]);

  const enrolledCount = activeSubject?.enrolledStudentIds?.length ?? 0;
  const presentCount = records.filter((r) => r.status === "PRESENT").length;
  const lateCount = records.filter((r) => r.status === "LATE").length;
  const absentCount = Math.max(
    0,
    Math.max(enrolledCount, presentCount + lateCount) - (presentCount + lateCount)
  );

  // ══════════════════════════════════════════════════════════════════════════════
  // VIEW: Control room (no active session)
  // ══════════════════════════════════════════════════════════════════════════════
  const renderControlRoom = () => (
    <div className="flex-1 flex flex-col pb-24 text-[#0D1B3E]">
      <Header />

      {toast && (
        <div
          role="status"
          className="fixed top-18 left-1/2 -translate-x-1/2 z-50 bg-[#0D1B3E] text-white text-xs font-bold px-4 py-2.5 rounded-2xl shadow-xl border border-slate-700 flex items-center gap-2"
        >
          <svg
            className="w-4 h-4 text-emerald-400 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
          </svg>
          <span>{toast}</span>
        </div>
      )}

      <main className="flex-1 px-5 sm:px-8 py-6 sm:py-8 max-w-[740px] w-full mx-auto space-y-6">
        {/* Title & Active Term Summary */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight text-[#0D1B3E]">Lecturer Control Room</h2>
            <p className="text-slate-500 text-xs font-semibold mt-1">
              Manage assigned Batch 2024 (TI24*) classes, generate rotating QR sessions, and track rosters.
            </p>
          </div>
          <span className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-emerald-50 text-emerald-800 border border-emerald-200">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            Active: {ACTIVE_ACADEMIC_PERIOD} (Odd)
          </span>
        </div>

        {/* Clean Filter Bar: Academic Term + Batch / Cohort (Strictly 2024 & 2025) */}
        <section
          aria-label="Class schedule filters"
          className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="lecturer-term-filter"
                className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1.5"
              >
                Academic Term
              </label>
              <select
                id="lecturer-term-filter"
                value={termFilter}
                onChange={(e) => setTermFilter(e.target.value)}
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-[#0D1B3E] focus:outline-none focus:border-[#0D1B3E] cursor-pointer"
              >
                {ACADEMIC_PERIODS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
                <option value="ALL">All Academic Terms (Odd &amp; Even)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="lecturer-batch-filter"
                className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1.5"
              >
                Batch 2024 Cohort (TI24*)
              </label>
              <select
                id="lecturer-batch-filter"
                value={batchFilter}
                onChange={(e) => setBatchFilter(e.target.value as Batch2024FilterValue)}
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-[#0D1B3E] focus:outline-none focus:border-[#0D1B3E] cursor-pointer"
              >
                {BATCH_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {error && (
          <div className="p-4 text-xs font-semibold bg-red-50 text-red-600 rounded-2xl border border-red-100 flex items-center gap-2">
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
            <span>{error}</span>
          </div>
        )}

        {/* Top Hero Card (Matches Student Dashboard): Next Scheduled Session + Direct Generate QR */}
        <section
          id="lecturer-next-session-hero"
          className="bg-[#0D1B3E] rounded-3xl p-6 text-white shadow-lg relative overflow-hidden space-y-4"
        >
          <div className="absolute right-[-10%] top-[-20%] w-40 h-40 rounded-full bg-blue-700/30 blur-2xl pointer-events-none" />
          <div className="absolute left-[-8%] bottom-[-25%] w-32 h-32 rounded-full bg-emerald-500/15 blur-2xl pointer-events-none" />

          <div className="relative z-10 flex flex-col items-center text-center space-y-2">
            <p className="text-[10px] font-bold text-slate-300 uppercase tracking-widest">
              {nextScheduled?.inProgress
                ? `Scheduled Session In Progress (WIB) · ${ACTIVE_ACADEMIC_PERIOD}`
                : heroTargetSubject
                ? `Next Scheduled Session · ${ACTIVE_ACADEMIC_PERIOD} (Odd)`
                : `Active Schedule · ${ACTIVE_ACADEMIC_PERIOD}`}
            </p>

            <h3 className="text-3xl sm:text-5xl font-black tracking-widest font-mono">
              {subjectsLoading
                ? "--:--:--"
                : nextScheduled
                ? formatCountdown(
                    nextScheduled.inProgress
                      ? nextScheduled.secondsUntilEnd
                      : nextScheduled.secondsUntilStart
                  )
                : heroTargetSubject
                ? "READY"
                : "--:--:--"}
            </h3>

            {subjectsLoading ? (
              <p className="text-xs text-slate-300 font-medium">
                Syncing your active Batch 2024 (TI24*) class offerings…
              </p>
            ) : heroTargetSubject ? (
              <>
                <p className="text-sm sm:text-base font-extrabold text-white">
                  {heroTargetSubject.code}: {heroTargetSubject.name}
                </p>
                <p className="text-[11px] text-slate-300 font-medium">
                  {heroTargetSubject.schedule || "Scheduled class"} · {heroTargetSubject.defaultFloor} ·{" "}
                  {heroTargetSubject.defaultRoom} · {heroTargetSubject.enrolledStudentIds.length}{" "}
                  {heroTargetSubject.enrolledStudentIds.length === 1 ? "student" : "students"} enrolled
                </p>

                {heroTargetBadges.length > 0 && (
                  <div className="flex items-center justify-center gap-1.5 flex-wrap pt-1">
                    {heroTargetBadges.map((b) => (
                      <span
                        key={b.key}
                        className="inline-flex items-center px-2.5 py-0.5 rounded-lg text-[10px] font-extrabold bg-white/12 text-sky-100 border border-white/15"
                      >
                        {b.label}
                      </span>
                    ))}
                  </div>
                )}

                <div className="pt-2">
                  <button
                    id="hero-generate-qr-btn"
                    type="button"
                    disabled={loading}
                    onClick={() => launchSessionForSubject(heroTargetSubject)}
                    className="inline-flex items-center gap-2 bg-emerald-500 hover:bg-emerald-400 text-[#0D1B3E] font-extrabold text-xs px-5 py-3 rounded-2xl shadow-md transition-all cursor-pointer disabled:opacity-60"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.4" viewBox="0 0 24 24">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z"
                      />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 14.625h2.25v2.25h-2.25v-2.25zm4.5 0h2.25v2.25H18v-2.25zm-4.5 4.5h2.25v2.25h-2.25v-2.25zm4.5 0h2.25v2.25H18v-2.25z" />
                    </svg>
                    {quickLaunchingId === heroTargetSubject.id
                      ? "Generating QR…"
                      : `Generate QR for ${heroTargetSubject.code}`}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm font-bold text-white">
                  No active {batchFilter === "ALL" ? "Batch 2024 (TI24*)" : batchFilter} classes scheduled
                </p>
                <p className="text-[11px] text-slate-300 font-medium max-w-md">
                  Switch the Cohort filter or ask an Admin to assign a Batch 2024 (TI24*) subject for{" "}
                  {ACTIVE_ACADEMIC_PERIOD}.
                </p>
              </>
            )}
          </div>
        </section>

        {/* Manual Deploy Session Form (Active Odd Term Only) */}
        <form
          onSubmit={handleStartSession}
          className="bg-white border border-slate-200 rounded-3xl p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              Custom Session Deployment ({ACTIVE_ACADEMIC_PERIOD})
            </h3>
            {selectedSubject && (
              <span className="text-[11px] font-bold text-sky-700 bg-sky-50 border border-sky-200 px-2.5 py-0.5 rounded-full">
                {selectedSubject.enrolledStudentIds.length}{" "}
                {selectedSubject.enrolledStudentIds.length === 1 ? "student" : "students"} enrolled
              </span>
            )}
          </div>

          <div>
            <label
              htmlFor="class-subject-select"
              className="block text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-1.5"
            >
              Active Subject
            </label>
            {subjectsLoading ? (
              <div className="h-11 rounded-2xl bg-slate-100 animate-pulse" />
            ) : heroActiveSubjects.length === 0 ? (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800">
                No active-term ({ACTIVE_ACADEMIC_PERIOD}) subjects match the current batch filter. Past and queued Even
                (Genap) terms are read-only.
              </div>
            ) : (
              <select
                id="class-subject-select"
                value={selectedSubjectId}
                onChange={(e) => handleSubjectChange(e.target.value)}
                required
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-4 py-3 text-xs font-bold text-[#0D1B3E] focus:outline-none focus:border-[#0D1B3E] cursor-pointer"
              >
                {heroActiveSubjects.map((subj) => {
                  const cohortTag =
                    subj.classCodes && subj.classCodes.length > 0
                      ? ` [${subj.classCodes.join(", ")}]`
                      : "";
                  return (
                    <option key={subj.id} value={subj.id}>
                      {subj.code} — {subj.name}
                      {cohortTag} ({subj.enrolledStudentIds.length} enrolled)
                    </option>
                  );
                })}
              </select>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="session-floor-select"
                className="block text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-1.5"
              >
                Floor
              </label>
              <select
                id="session-floor-select"
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
                required
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-bold text-[#0D1B3E] focus:outline-none cursor-pointer"
              >
                <option>Floor 2</option>
                <option>Floor 3</option>
                <option>Floor 4</option>
                <option>Floor 5</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="session-room-select"
                className="block text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-1.5"
              >
                Room
              </label>
              <select
                id="session-room-select"
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                required
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-4 py-2.5 text-xs font-bold text-[#0D1B3E] focus:outline-none cursor-pointer"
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
            disabled={loading || heroActiveSubjects.length === 0}
            className="w-full bg-[#0D1B3E] hover:bg-[#1E2D5A] text-white font-bold py-3.5 rounded-2xl text-xs transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loading ? "Launching…" : "Generate QR & Broadcast Session"}
          </button>
        </form>

        {/* Grouped Class Offerings Section */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-xs font-extrabold text-slate-500 uppercase tracking-widest">
                Assigned Classes ({subjects.length})
              </h3>
              <p className="text-[11px] text-slate-400 font-medium mt-0.5">
                {termFilter === ACTIVE_ACADEMIC_PERIOD
                  ? "Showing active Odd (Gasal) term only — Even (Genap) records are hidden by default."
                  : termFilter === "ALL"
                  ? "Showing all assigned terms for Batch 2024 (TI24*)."
                  : `Showing ${termFilter} classes (read-only reference).`}
              </p>
            </div>
          </div>

          {subjectsLoading ? (
            <div className="space-y-3">
              {[1, 2].map((i) => (
                <div key={i} className="h-28 rounded-2xl bg-white border border-slate-200 animate-pulse" />
              ))}
            </div>
          ) : groupedSubjects.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-1.5">
              <p className="text-sm font-extrabold text-[#0D1B3E]">No matching classes found</p>
              <p className="text-xs text-slate-500 font-medium">
                No classes are assigned to you for{" "}
                <strong>{termFilter === "ALL" ? "any term" : termFilter}</strong> in{" "}
                <strong>{batchFilter === "ALL" ? "Batch 2024 (TI24*)" : batchFilter}</strong>.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {groupedSubjects.map((group) => (
                <div key={group.key} className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <span
                      className={`inline-flex items-center px-3 py-1 rounded-xl text-[11px] font-extrabold border ${group.accentClass}`}
                    >
                      {group.title}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-400">{group.subtitle}</span>
                  </div>

                  <div className="grid grid-cols-1 gap-3">
                    {group.subjects.map((subj) => {
                      const isCurrent =
                        subj.isCurrentTerm ??
                        (subj.termStatus ?? getTermStatus(subj.academicPeriod)) === "ACTIVE";
                      const termStatus = subj.termStatus ?? getTermStatus(subj.academicPeriod);
                      const offeringBadges = buildOfferingBadges(subj);
                      const enrolledNames = (subj.enrolledStudentIds || [])
                        .map((id) => studentById.get(id)?.name || `Student #${id.slice(-6)}`)
                        .slice(0, 4);
                      const extraCount = Math.max(
                        0,
                        (subj.enrolledStudentIds?.length || 0) - enrolledNames.length
                      );

                      return (
                        <div
                          key={subj.id}
                          className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-slate-300 transition-colors"
                        >
                          <div className="space-y-2 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-[11px] font-bold text-[#0D1B3E] bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                                {subj.code}
                              </span>
                              <h4 className="text-sm font-extrabold text-[#0D1B3E] truncate">
                                {subj.name}
                              </h4>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                                  isCurrent
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    : termStatus === "QUEUED_AFTER_GASAL"
                                    ? "bg-amber-50 text-amber-800 border-amber-200"
                                    : "bg-slate-100 text-slate-600 border-slate-200"
                                }`}
                              >
                                {subj.academicTerm || subj.academicPeriod || ACTIVE_ACADEMIC_PERIOD}
                              </span>
                            </div>

                            {/* Clear Offering Badges (e.g. TI24T · Batch 2024 · Sem 5 · Odd) */}
                            {offeringBadges.length > 0 && (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {offeringBadges.map((badge) => (
                                  <span
                                    key={badge.key}
                                    className={`inline-flex items-center px-2.5 py-0.5 rounded-lg text-[10px] font-extrabold border ${
                                      badge.batchCode === "TI24I"
                                        ? "bg-indigo-50 text-indigo-800 border-indigo-200"
                                        : "bg-sky-50 text-sky-800 border-sky-200"
                                    }`}
                                  >
                                    {badge.label}
                                  </span>
                                ))}
                              </div>
                            )}

                            <p className="text-xs text-slate-500 font-medium">
                              {subj.schedule || "Scheduled class"} · {subj.defaultFloor} · {subj.defaultRoom}
                            </p>

                            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                              {enrolledNames.length === 0 ? (
                                <span className="text-[11px] text-amber-700 font-semibold">
                                  No students enrolled yet
                                </span>
                              ) : (
                                <>
                                  {enrolledNames.map((name) => (
                                    <span
                                      key={name}
                                      className="text-[11px] font-semibold bg-[#F4F7FC] text-slate-700 border border-slate-200 px-2 py-0.5 rounded-lg"
                                    >
                                      {name}
                                    </span>
                                  ))}
                                  {extraCount > 0 && (
                                    <span className="text-[11px] font-bold text-slate-500">
                                      +{extraCount} more
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          </div>

                          {/* Card Actions */}
                          <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0">
                            {isCurrent ? (
                              <>
                                <button
                                  type="button"
                                  disabled={loading}
                                  onClick={() => launchSessionForSubject(subj)}
                                  className="bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold px-3.5 py-2 rounded-xl transition-colors cursor-pointer shadow-xs disabled:opacity-60"
                                >
                                  {quickLaunchingId === subj.id ? "Starting…" : "Generate QR"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openRosterModal(subj)}
                                  className="bg-[#0D1B3E] hover:bg-[#1E2D5A] text-white text-xs font-bold px-3.5 py-2 rounded-xl transition-colors cursor-pointer shadow-xs"
                                >
                                  Roster ({subj.enrolledStudentIds.length})
                                </button>
                              </>
                            ) : (
                              <span className="shrink-0 inline-flex items-center bg-slate-100 text-slate-500 border border-slate-200 text-[10px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider">
                                {termStatus === "QUEUED_AFTER_GASAL"
                                  ? "Queued · Read-Only"
                                  : "Past Term · Read-Only"}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Roster Assignment Modal */}
      {rosterSubject && (
        <div
          className="fixed inset-0 z-50 bg-[#0D1B3E]/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setRosterSubject(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="lecturer-roster-modal-title"
        >
          <div
            className="bg-white border border-slate-200 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="font-mono text-[11px] font-bold text-slate-500 uppercase">
                  {rosterSubject.code}
                </span>
                <h3 id="lecturer-roster-modal-title" className="text-base font-extrabold text-[#0D1B3E]">
                  Manage Enrolled Students
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">{rosterSubject.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setRosterSubject(null)}
                aria-label="Close roster modal"
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-2xl">
              {allStudents.length === 0 ? (
                <p className="p-4 text-xs text-slate-500 text-center">No student accounts found.</p>
              ) : (
                allStudents.map((st) => {
                  const checked = rosterDraftIds.includes(st.id);
                  return (
                    <label
                      key={st.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-[#0D1B3E] truncate">{st.name}</p>
                          {st.classCode && (
                            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 shrink-0">
                              {st.classCode}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 truncate">{st.email}</p>
                      </div>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleStudentInDraft(st.id)}
                        className="w-4 h-4 accent-[#0D1B3E] rounded cursor-pointer shrink-0"
                      />
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between pt-1 gap-3">
              <span className="text-xs font-bold text-slate-600">
                {rosterDraftIds.length} selected
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setRosterSubject(null)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveRoster}
                  disabled={savingRoster}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold bg-[#0D1B3E] hover:bg-[#1E2D5A] text-white cursor-pointer disabled:opacity-60"
                >
                  {savingRoster ? "Saving…" : "Save Roster"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  // ══════════════════════════════════════════════════════════════════════════════
  // VIEW: Active panel (session is live)
  // ══════════════════════════════════════════════════════════════════════════════
  const renderActivePanel = () => (
    <div className="flex-1 flex flex-col pb-24 text-[#0D1B3E]">
      <Header />
      <main className="flex-1 p-6 sm:p-8 max-w-[800px] w-full mx-auto space-y-6">
        {/* Teal session banner */}
        <div className="bg-[#4FD1C5] text-white rounded-3xl p-5 shadow-lg flex flex-col md:flex-row items-center justify-between border border-teal-300 gap-4">
          <div className="flex gap-4 items-center z-10 w-full md:w-auto">
            <div className="w-12 h-12 bg-teal-700/30 rounded-full flex items-center justify-center shrink-0">
              <svg className="w-6 h-6 animate-pulse" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9.3 3.076A9.002 9.002 0 0121 11.25c0 4.156-2.825 7.654-6.68 8.643a8.953 8.953 0 01-3.61.121c-.482-.093-.943-.284-1.353-.556l-3.32 2.21a.75.75 0 01-1.123-.626V18.75a9.002 9.002 0 01-.634-15.674z"
                />
              </svg>
            </div>
            <div>
              <h3 className="text-base font-extrabold">
                Active Session: {sessionData?.courseCode ? `${sessionData.courseCode} — ` : ""}
                {sessionData?.courseName || selectedSubject?.name}
              </h3>
              <p className="text-[11px] font-bold text-teal-50 opacity-90 mt-0.5">
                Live Attendance Tracking · {floor} · {room}
              </p>
              <p className="text-[11px] font-extrabold text-teal-900 mt-1">
                ENROLLED STUDENTS CHECKED IN: {records.length} / {enrolledCount}
              </p>
            </div>
          </div>

          <div className="flex gap-2 flex-wrap">
            <button
              onClick={handleCloseSession}
              disabled={loading}
              className="bg-red-600 hover:bg-red-700 text-white font-bold py-2 px-4 rounded-xl text-xs transition-all cursor-pointer disabled:opacity-60"
            >
              {loading ? "Closing…" : "Close Session"}
            </button>
          </div>
        </div>

        {/* Live Rotating QR Code */}
        {sessionData && (
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 flex flex-col items-center justify-center space-y-3">
            <p className="text-xs font-extrabold text-[#0D1B3E] uppercase tracking-widest">
              Session QR Code
            </p>
            <RotatingQrDisplay
              sessionId={sessionData.id}
              courseName={sessionData.courseName || selectedSubject?.name}
              size={192}
              wrapperId="dashboard-qr-code-wrapper"
            />
          </div>
        )}

        {/* Stats cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-sm font-semibold text-emerald-800">Present</h4>
              <svg className="w-5 h-5 text-emerald-600" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <p className="text-2xl font-bold text-emerald-900">{presentCount}</p>
            <p className="text-xs text-emerald-700 mt-1">Checked in on time</p>
          </div>

          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-sm font-semibold text-amber-800">Late</h4>
              <svg className="w-5 h-5 text-amber-600" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <p className="text-2xl font-bold text-amber-900">{lateCount}</p>
            <p className="text-xs text-amber-700 mt-1">After 15 min window</p>
          </div>

          <div className="bg-red-50 border border-red-200 rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-sm font-semibold text-red-800">Not Checked In</h4>
              <svg className="w-5 h-5 text-red-600" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
              </svg>
            </div>
            <p className="text-2xl font-bold text-red-900">{absentCount}</p>
            <p className="text-xs text-red-700 mt-1">Of {enrolledCount} enrolled students</p>
          </div>
        </div>

        {/* Live verification feed */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h4 className="text-sm font-extrabold text-[#0D1B3E]">Live Student Feed</h4>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5">Real-time check-in stream</p>
            </div>
            <span className="flex items-center gap-1.5 text-[10px] font-bold text-emerald-600 uppercase tracking-widest">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              LIVE
            </span>
          </div>
          {liveFeed.length === 0 ? (
            <div className="py-10 text-center text-slate-400 text-xs font-medium">
              Waiting for enrolled students to check in…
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
                      <p className="text-[11px] text-slate-500 font-medium">
                        {new Date(entry.scannedAt).toLocaleTimeString("en-US", {
                          hour: "2-digit",
                          minute: "2-digit",
                          second: "2-digit",
                        })}
                        {" · "}
                        {entry.locationStatus}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2.5 py-1 rounded-lg uppercase tracking-wider border ${
                      entry.status === "PRESENT"
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : "bg-amber-50 text-amber-700 border-amber-200"
                    }`}
                  >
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
              <p className="text-[11px] text-slate-500 font-medium mt-0.5">Verified by backend database</p>
            </div>
            <div className="divide-y divide-slate-100">
              {records.map((rec) => (
                <div key={rec.id} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-[#0D1B3E]">
                      {rec.studentName || `Student ${rec.studentId.slice(-8)}`}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {new Date(rec.timestamp).toLocaleTimeString()} · {rec.verificationMethods?.join(" + ")}
                    </p>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2.5 py-1 rounded-lg uppercase tracking-wider border ${
                      rec.status === "PRESENT"
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : rec.status === "LATE"
                        ? "bg-amber-50 text-amber-700 border-amber-200"
                        : "bg-red-50 text-red-700 border-red-200"
                    }`}
                  >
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

  return <>{isSessionActive ? renderActivePanel() : renderControlRoom()}</>;
}
