"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Header from "@/components/Header";
import RotatingQrDisplay from "@/components/RotatingQrDisplay";
import { sessionsApi, attendanceApi, subjectsApi } from "@/lib/api";
import type { ClassSession, AttendanceRecord, Subject, UserProfile } from "@/lib/api";
import { getTermStatus } from "@/lib/classCohorts";
import { saveClosedSession } from "@/lib/sessionHistory";

interface FeedEntry {
  studentId: string;
  studentName: string;
  scannedAt: string;
  locationStatus: string;
  identityStatus: string;
  status: string;
}

export default function LecturerDashboard() {
  // ── Assigned Subjects & Rosters ─────────────────────────────────────────────
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [allStudents, setAllStudents] = useState<UserProfile[]>([]);
  const [subjectsLoading, setSubjectsLoading] = useState<boolean>(true);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("");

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
  const [error, setError] = useState<string>("");
  const [liveFeed, setLiveFeed] = useState<FeedEntry[]>([]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? "" : curr)), 3200);
  }, []);

  const activeSubjects = useMemo(
    () =>
      subjects.filter(
        (s) => (s.termStatus ?? getTermStatus(s.academicPeriod)) === "ACTIVE"
      ),
    [subjects]
  );

  const selectedSubject = useMemo(
    () => activeSubjects.find((s) => s.id === selectedSubjectId) || null,
    [activeSubjects, selectedSubjectId]
  );

  const studentById = useMemo(() => {
    const map = new Map<string, UserProfile>();
    allStudents.forEach((st) => map.set(st.id, st));
    return map;
  }, [allStudents]);

  // Load lecturer's assigned subjects & student directory
  const loadSubjectsAndStudents = useCallback(async () => {
    setSubjectsLoading(true);
    try {
      const [assignedSubjects, students] = await Promise.all([
        subjectsApi.list(),
        subjectsApi.listStudents().catch(() => [] as UserProfile[]),
      ]);
      setSubjects(assignedSubjects);
      setAllStudents(students);
      const activeOnly = assignedSubjects.filter(
        (s) => (s.termStatus ?? getTermStatus(s.academicPeriod)) === "ACTIVE"
      );
      if (activeOnly.length > 0) {
        setSelectedSubjectId((prev) => {
          if (prev && activeOnly.some((s) => s.id === prev)) return prev;
          const first = activeOnly[0];
          setFloor(first.defaultFloor || "Floor 2");
          setRoom(first.defaultRoom || "Class A");
          return first.id;
        });
      }
    } catch (err: any) {
      setError(err?.message || "Failed to load assigned subjects.");
    } finally {
      setSubjectsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSubjectsAndStudents();
  }, [loadSubjectsAndStudents]);

  const handleSubjectChange = (subjectId: string) => {
    setSelectedSubjectId(subjectId);
    const chosen = subjects.find((s) => s.id === subjectId);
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

  // ── Handlers ────────────────────────────────────────────────────────────────
  const handleStartSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSubject || !room || !floor) {
      setError("Please select an assigned subject, floor, and room before starting.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const data = await sessionsApi.create({
        subjectId: selectedSubject.id,
        courseName: selectedSubject.name,
        room,
        floor,
      });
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
      setRosterSubject(null);
      showToast(`Updated roster for ${updated.code} (${updated.enrolledStudentIds.length} students).`);
    } catch (err: any) {
      setError(err?.message || "Failed to update subject roster.");
    } finally {
      setSavingRoster(false);
    }
  };

  // ── Derived counts ──────────────────────────────────────────────────────────
  const activeSubject = useMemo(() => {
    if (sessionData?.subjectId) {
      return subjects.find((s) => s.id === sessionData.subjectId) || selectedSubject;
    }
    return selectedSubject;
  }, [sessionData, subjects, selectedSubject]);

  const enrolledCount = activeSubject?.enrolledStudentIds?.length ?? 0;
  const presentCount = records.filter((r) => r.status === "PRESENT").length;
  const lateCount = records.filter((r) => r.status === "LATE").length;
  const absentCount = Math.max(0, Math.max(enrolledCount, presentCount + lateCount) - (presentCount + lateCount));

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
          <svg className="w-4 h-4 text-emerald-400 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
          </svg>
          <span>{toast}</span>
        </div>
      )}

      <main className="flex-1 p-6 sm:p-8 max-w-[700px] w-full mx-auto space-y-6">
        <div>
          <h2 className="text-2xl font-extrabold">Lecturer Control Room</h2>
          <p className="text-slate-500 text-xs font-semibold mt-1">
            Broadcast attendance sessions for your assigned subjects and manage class rosters.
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
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-500">
              Deploy New Attendance Session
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
              className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5"
            >
              Class Subject
            </label>
            {subjectsLoading ? (
              <div className="h-11 rounded-2xl bg-slate-100 animate-pulse" />
            ) : activeSubjects.length === 0 ? (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800">
                No active-period (2026/2027 Gasal) subjects are currently assigned to your account. Past and queued terms are read-only.
              </div>
            ) : (
              <select
                id="class-subject-select"
                value={selectedSubjectId}
                onChange={(e) => handleSubjectChange(e.target.value)}
                required
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-4 py-3 text-xs font-bold text-[#0D1B3E] focus:outline-none focus:border-[#0D1B3E] cursor-pointer"
              >
                {activeSubjects.map((subj) => (
                  <option key={subj.id} value={subj.id}>
                    {subj.code} — {subj.name} ({subj.enrolledStudentIds.length} enrolled)
                  </option>
                ))}
              </select>
            )}
            {selectedSubject?.schedule && (
              <p className="text-[11px] text-slate-500 font-medium mt-1.5 ml-1">
                Schedule: {selectedSubject.schedule}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="session-floor-select"
                className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5"
              >
                Floor
              </label>
              <select
                id="session-floor-select"
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
                required
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-4 py-3 text-xs font-bold text-[#0D1B3E] focus:outline-none cursor-pointer"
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
                className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5"
              >
                Room
              </label>
              <select
                id="session-room-select"
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                required
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-4 py-3 text-xs font-bold text-[#0D1B3E] focus:outline-none cursor-pointer"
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
            disabled={loading || activeSubjects.length === 0}
            className="w-full bg-emerald-500 hover:bg-emerald-600 text-white font-bold py-4 rounded-2xl transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loading ? "Launching…" : "Broadcast Class Session"}
          </button>
        </form>

        {/* Assigned Subjects & Enrollment Rosters */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">
              Your Assigned Subjects &amp; Rosters ({subjects.length})
            </h3>
          </div>

          {subjectsLoading ? (
            <div className="space-y-3">
              {[1, 2].map((i) => (
                <div key={i} className="h-24 rounded-2xl bg-white border border-slate-200 animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {subjects.map((subj) => {
                const enrolledNames = (subj.enrolledStudentIds || [])
                  .map((id) => studentById.get(id)?.name || `Student #${id.slice(-6)}`)
                  .slice(0, 5);
                const extraCount = Math.max(0, (subj.enrolledStudentIds?.length || 0) - enrolledNames.length);

                return (
                  <div
                    key={subj.id}
                    className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-[11px] font-bold text-[#0D1B3E] bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                          {subj.code}
                        </span>
                        <h4 className="text-sm font-extrabold text-[#0D1B3E] truncate">{subj.name}</h4>
                      </div>
                      <p className="text-xs text-slate-500 font-medium">
                        {subj.schedule || "Scheduled class"} · {subj.defaultFloor} · {subj.defaultRoom}
                      </p>
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        {enrolledNames.length === 0 ? (
                          <span className="text-[11px] text-amber-700 font-semibold">No students enrolled yet</span>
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
                              <span className="text-[11px] font-bold text-slate-500">+{extraCount} more</span>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {(subj.termStatus ?? getTermStatus(subj.academicPeriod)) === "ACTIVE" ? (
                      <button
                        type="button"
                        onClick={() => openRosterModal(subj)}
                        className="shrink-0 bg-[#0D1B3E] hover:bg-[#1E2D5A] text-white text-xs font-bold px-4 py-2.5 rounded-xl transition-colors cursor-pointer shadow-xs"
                      >
                        Manage Roster ({subj.enrolledStudentIds.length})
                      </button>
                    ) : (
                      <span className="shrink-0 bg-slate-100 text-slate-500 border border-slate-200 text-[11px] font-bold px-3.5 py-2 rounded-xl">
                        {(subj.termStatus ?? getTermStatus(subj.academicPeriod)) === "QUEUED_AFTER_GASAL"
                          ? "Queued · Read-Only"
                          : "Past Term · Read-Only"}
                      </span>
                    )}
                  </div>
                );
              })}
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
                        <p className="text-xs font-bold text-[#0D1B3E] truncate">{st.name}</p>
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
                <path strokeLinecap="round" strokeLinejoin="round" d="M9.3 3.076A9.002 9.002 0 0121 11.25c0 4.156-2.825 7.654-6.68 8.643a8.953 8.953 0 01-3.61.121c-.482-.093-.943-.284-1.353-.556l-3.32 2.21a.75.75 0 01-1.123-.626V18.75a9.002 9.002 0 01-.634-15.674z" />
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
