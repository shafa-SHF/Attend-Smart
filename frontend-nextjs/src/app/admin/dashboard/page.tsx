"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { usersApi, attendanceApi, sessionsApi, subjectsApi } from "@/lib/api";
import ProfileMenu from "@/components/ProfileMenu";
import ClassRosterSelector, { summarizeEnrolledClasses } from "@/components/ClassRosterSelector";
import {
  ACADEMIC_PERIODS,
  ACTIVE_ACADEMIC_PERIOD,
  ADMIN_ASSIGNABLE_TERMS,
  BATCH_FILTER_OPTIONS,
  SUPPORTED_CLASS_OPTIONS,
  computeSemesterForPeriod,
  formatOfferingBadge,
  getTermStatus,
  parseClassDetails,
} from "@/lib/classCohorts";
import type { Batch2024FilterValue } from "@/lib/classCohorts";
import type { UserProfile, SystemStats, ClassSession, AttendanceRecord, Subject } from "@/lib/api";

const ROLE_COLORS: Record<string, string> = {
  STUDENT: "bg-sky-50 text-sky-700 border-sky-100",
  LECTURER: "bg-violet-50 text-violet-700 border-violet-100",
  ADMIN: "bg-amber-50 text-amber-700 border-amber-100",
};

const SCHEDULE_DAY_OPTIONS = [
  "Mon & Wed",
  "Tue & Thu",
  "Mon / Wed / Fri",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
] as const;

const SCHEDULE_TIME_OPTIONS = [
  "08:00 – 09:30 AM",
  "10:00 – 11:30 AM",
  "01:30 – 03:00 PM",
  "02:00 – 03:30 PM",
  "03:30 – 05:00 PM",
] as const;

const SCHEDULE_CUSTOM_VALUE = "__CUSTOM__";

export default function AdminDashboard() {
  const router = useRouter();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [activeSessions, setActiveSessions] = useState<ClassSession[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  // Subject roster assignment modal state
  const [rosterSubject, setRosterSubject] = useState<Subject | null>(null);
  const [rosterDraftIds, setRosterDraftIds] = useState<string[]>([]);
  const [savingRoster, setSavingRoster] = useState(false);

  // Subject edit / assign lecturer modal state
  const [editSubject, setEditSubject] = useState<Subject | null>(null);
  const [editSubjName, setEditSubjName] = useState("");
  const [editSubjLecturerId, setEditSubjLecturerId] = useState("");
  const [editSubjFloor, setEditSubjFloor] = useState("Floor 2");
  const [editSubjRoom, setEditSubjRoom] = useState("Class A");
  const [editSubjSchedule, setEditSubjSchedule] = useState("");
  const [editSubjBatchCodes, setEditSubjBatchCodes] = useState<string[]>([]);
  const [editSubjSemester, setEditSubjSemester] = useState<string>("AUTO");
  const [savingSubject, setSavingSubject] = useState(false);
  const [editSubjError, setEditSubjError] = useState("");

  // Create subject modal state
  const [showCreateSubjectModal, setShowCreateSubjectModal] = useState(false);
  const [newSubjCode, setNewSubjCode] = useState("");
  const [newSubjName, setNewSubjName] = useState("");
  const [newSubjLecturerId, setNewSubjLecturerId] = useState("");
  const [newSubjTerm, setNewSubjTerm] = useState<string>(ACTIVE_ACADEMIC_PERIOD);
  const [newSubjBatchCodes, setNewSubjBatchCodes] = useState<string[]>(["TI24T"]);
  const [newSubjSemester, setNewSubjSemester] = useState<string>("AUTO");
  const [newSubjFloor, setNewSubjFloor] = useState("Floor 2");
  const [newSubjRoom, setNewSubjRoom] = useState("Class A");
  const [newSubjScheduleDays, setNewSubjScheduleDays] = useState("");
  const [newSubjScheduleTime, setNewSubjScheduleTime] = useState("");
  const [newSubjCustomDays, setNewSubjCustomDays] = useState("");
  const [newSubjCustomTime, setNewSubjCustomTime] = useState("");
  const [newSubjStudentIds, setNewSubjStudentIds] = useState<string[]>([]);
  const [creatingSubject, setCreatingSubject] = useState(false);
  const [createSubjError, setCreateSubjError] = useState("");

  // Admin lecturer provisioning modal state
  const [showProvisionModal, setShowProvisionModal] = useState(false);
  const [provName, setProvName] = useState("");
  const [provEmail, setProvEmail] = useState("");
  const [provTempPassword, setProvTempPassword] = useState("");
  const [provisioning, setProvisioning] = useState(false);
  const [provError, setProvError] = useState("");

  // Edit modal state
  const [editUser, setEditUser] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState("");
  const [editRole, setEditRole] = useState("");
  const [editClassCode, setEditClassCode] = useState("");
  const [editTempPassword, setEditTempPassword] = useState("");
  const [saving, setSaving] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<UserProfile | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Filter
  const [filter, setFilter] = useState<"ALL" | "STUDENT" | "LECTURER" | "ADMIN">("ALL");
  const [search, setSearch] = useState("");
  const [subjectPeriodFilter, setSubjectPeriodFilter] = useState<string>(ACTIVE_ACADEMIC_PERIOD);
  const [subjectBatchFilter, setSubjectBatchFilter] = useState<Batch2024FilterValue>("ALL");
  const [showCheckinFaces, setShowCheckinFaces] = useState(false);

  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => setIsMounted(true), []);

  // Active tab for in-page navigation
  const [activeTab, setActiveTab] = useState<"dashboard" | "subjects" | "users" | "checkins">("dashboard");

  const adminName = typeof window !== "undefined" ? localStorage.getItem("userName") || "Admin" : "Admin";

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? "" : curr)), 3200);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [usersData, subjectsData, statsData, sessionsData, recordsData] = await Promise.all([
        usersApi.list(),
        subjectsApi.list().catch(() => [] as Subject[]),
        attendanceApi.stats(),
        sessionsApi.listActive(),
        attendanceApi.listAll(),
      ]);
      setUsers(usersData);
      setSubjects(subjectsData);
      setStats(statsData);
      setActiveSessions(sessionsData);
      setAttendanceRecords(recordsData.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()));
    } catch (err: any) {
      if (err.message && err.message.includes("401")) {
        console.warn("401 suppressed — using mock fallback data for development.");
        setUsers([
          { id: "1", name: "Test Student", email: "student@test.com", role: "STUDENT" },
          { id: "2", name: "Test Lecturer", email: "lecturer@test.com", role: "LECTURER" },
        ]);
        setStats({ totalStudents: 1, activeSessions: 0, avgAttendance: 0 });
        setActiveSessions([]);
      } else {
        setError(err.message || "Failed to load admin data.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openEdit = (user: UserProfile) => {
    setEditUser(user);
    setEditName(user.name);
    setEditRole(user.role);
    setEditClassCode(user.classCode || "");
    setEditTempPassword("");
  };

  const handleSaveEdit = async () => {
    if (!editUser) return;
    if (editTempPassword && editTempPassword.length < 8) {
      alert("Temporary password must be at least 8 characters.");
      return;
    }
    setSaving(true);
    try {
      const payload: { name?: string; role?: string; classCode?: string } = {
        name: editName,
        role: editRole,
      };
      if (editRole === "STUDENT" && editClassCode) {
        payload.classCode = editClassCode;
      }
      let updated = await usersApi.update(editUser.id, payload);
      if (editTempPassword) {
        updated = await usersApi.resetPassword(editUser.id, editTempPassword);
      }
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      if (editRole === "STUDENT" && editClassCode) {
        subjectsApi.list().then(setSubjects).catch(() => {});
      }
      setEditUser(null);
      setEditTempPassword("");
      showToast(
        `Updated ${updated.name}${updated.classCode ? ` (${updated.classCode})` : ""}${
          editTempPassword ? " & issued new temporary password" : ""
        }.`
      );
    } catch (err: any) {
      alert(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await usersApi.delete(deleteTarget.id);
      setUsers((prev) => prev.filter((u) => u.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (err: any) {
      alert(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    const roleMatch = filter === "ALL" || u.role === filter;
    const searchMatch =
      search === "" ||
      u.name.toLowerCase().includes(search.toLowerCase()) ||
      u.email.toLowerCase().includes(search.toLowerCase());
    return roleMatch && searchMatch;
  });

  const studentUsers = users.filter((u) => u.role === "STUDENT");
  const lecturerUsers = users
    .filter((u) => u.role === "LECTURER")
    .sort((a, b) => {
      const aReal = a.email.toLowerCase().endsWith("@nusaputra.ac.id") ? 0 : 1;
      const bReal = b.email.toLowerCase().endsWith("@nusaputra.ac.id") ? 0 : 1;
      if (aReal !== bReal) return aReal - bReal;
      return a.name.localeCompare(b.name);
    });
  const studentCount = studentUsers.length;
  const lecturerCount = lecturerUsers.length;

  const toggleBatchCode = (
    code: string,
    setter: React.Dispatch<React.SetStateAction<string[]>>
  ) => {
    setter((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const openEditSubjectModal = (subj: Subject) => {
    setEditSubject(subj);
    setEditSubjName(subj.name);
    setEditSubjLecturerId(subj.lecturerId || lecturerUsers[0]?.id || "");
    setEditSubjFloor(subj.defaultFloor || "Floor 2");
    setEditSubjRoom(subj.defaultRoom || "Class A");
    setEditSubjSchedule(subj.schedule || "");
    const existingCodes =
      subj.classCodes && subj.classCodes.length > 0
        ? subj.classCodes.filter((c) => !!parseClassDetails(c))
        : (subj.offerings || []).filter((o) => o.batchYear === 2024).map((o) => o.batchCode);
    setEditSubjBatchCodes(Array.from(new Set(existingCodes)));
    setEditSubjSemester(subj.semesterNumber ? String(subj.semesterNumber) : "AUTO");
    setEditSubjError("");
  };

  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editSubject || savingSubject) return;
    if (!editSubjLecturerId) {
      setEditSubjError("Please select a lecturer.");
      return;
    }
    setSavingSubject(true);
    setEditSubjError("");
    try {
      const updated = await subjectsApi.update(editSubject.id, {
        name: editSubjName.trim() || editSubject.name,
        lecturerId: editSubjLecturerId,
        defaultFloor: editSubjFloor,
        defaultRoom: editSubjRoom,
        schedule: editSubjSchedule.trim(),
        batchCodes: editSubjBatchCodes,
        semesterNumber:
          editSubjSemester !== "AUTO" && Number(editSubjSemester) > 0
            ? Number(editSubjSemester)
            : undefined,
      });
      setSubjects((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setEditSubject(null);
      const cohortSummary =
        updated.classCodes && updated.classCodes.length > 0
          ? ` (${updated.classCodes.join(", ")})`
          : "";
      showToast(
        `Assigned ${updated.code}${cohortSummary} to ${updated.lecturerName || "selected lecturer"}.`
      );
    } catch (err: any) {
      setEditSubjError(err?.message || "Failed to update subject.");
    } finally {
      setSavingSubject(false);
    }
  };

  const resolvedNewSubjDays =
    newSubjScheduleDays === SCHEDULE_CUSTOM_VALUE
      ? newSubjCustomDays.trim()
      : newSubjScheduleDays.trim();
  const resolvedNewSubjTime =
    newSubjScheduleTime === SCHEDULE_CUSTOM_VALUE
      ? newSubjCustomTime.trim()
      : newSubjScheduleTime.trim();
  const combinedNewSubjSchedule = [resolvedNewSubjDays, resolvedNewSubjTime]
    .filter(Boolean)
    .join(" · ");

  const openCreateSubjectModal = () => {
    setNewSubjCode("");
    setNewSubjName("");
    setNewSubjLecturerId(lecturerUsers[0]?.id || "");
    setNewSubjTerm(ACTIVE_ACADEMIC_PERIOD);
    setNewSubjBatchCodes(["TI24T"]);
    setNewSubjSemester("AUTO");
    setNewSubjFloor("Floor 2");
    setNewSubjRoom("Class A");
    setNewSubjScheduleDays("");
    setNewSubjScheduleTime("");
    setNewSubjCustomDays("");
    setNewSubjCustomTime("");
    setNewSubjStudentIds([]);
    setCreateSubjError("");
    setShowCreateSubjectModal(true);
  };

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingSubject) return;
    if (!newSubjCode.trim() || !newSubjName.trim() || !newSubjLecturerId) {
      setCreateSubjError("Subject code, name, and assigned lecturer are required.");
      return;
    }
    setCreatingSubject(true);
    setCreateSubjError("");
    try {
      const created = await subjectsApi.create({
        code: newSubjCode.trim().toUpperCase(),
        name: newSubjName.trim(),
        lecturerId: newSubjLecturerId,
        academicTerm: newSubjTerm,
        batchCodes: newSubjBatchCodes,
        semesterNumber:
          newSubjSemester !== "AUTO" && Number(newSubjSemester) > 0
            ? Number(newSubjSemester)
            : undefined,
        defaultFloor: newSubjFloor,
        defaultRoom: newSubjRoom,
        schedule: combinedNewSubjSchedule,
        enrolledStudentIds: newSubjStudentIds,
      });
      setSubjects((prev) =>
        [...prev, created].sort((a, b) => a.code.localeCompare(b.code))
      );
      setShowCreateSubjectModal(false);
      const cohortSummary =
        created.classCodes && created.classCodes.length > 0
          ? ` for ${created.classCodes.join(", ")}`
          : "";
      showToast(
        `Created ${created.code}${cohortSummary} (${created.academicTerm || newSubjTerm}) assigned to ${
          created.lecturerName || "lecturer"
        }.`
      );
    } catch (err: any) {
      setCreateSubjError(err?.message || "Failed to create subject.");
    } finally {
      setCreatingSubject(false);
    }
  };

  const openRosterModal = (subj: Subject) => {
    setRosterSubject(subj);
    setRosterDraftIds([...(subj.enrolledStudentIds || [])]);
  };

  const handleProvisionLecturer = async (e: React.FormEvent) => {
    e.preventDefault();
    setProvError("");
    if (provName.trim().length < 2) {
      setProvError("Lecturer full name must be at least 2 characters.");
      return;
    }
    if (provTempPassword.length < 8) {
      setProvError("Initial temporary password must be at least 8 characters.");
      return;
    }
    setProvisioning(true);
    try {
      const created = await usersApi.provisionLecturer({
        name: provName.trim(),
        email: provEmail.trim().toLowerCase(),
        temporaryPassword: provTempPassword,
      });
      setUsers((prev) => [created, ...prev]);
      setProvName("");
      setProvEmail("");
      setProvTempPassword("");
      setShowProvisionModal(false);
      showToast(`Provisioned lecturer ${created.name} (password reset required on first sign-in).`);
    } catch (err: any) {
      setProvError(err?.message || "Failed to provision lecturer account.");
    } finally {
      setProvisioning(false);
    }
  };

  const handleSaveRoster = async () => {
    if (!rosterSubject || savingRoster) return;
    setSavingRoster(true);
    try {
      const updated = await subjectsApi.updateEnrollments(rosterSubject.id, rosterDraftIds);
      setSubjects((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setRosterSubject(null);
      showToast(`Saved roster for ${updated.code} (${updated.enrolledStudentIds.length} students).`);
    } catch (err: any) {
      setError(err?.message || "Failed to update subject roster.");
    } finally {
      setSavingRoster(false);
    }
  };

  if (!isMounted) return null;

  return (
    <div className="flex-1 flex flex-col min-h-screen bg-[#070E1F] text-white select-none pb-24">

      {/* Top Navigation Header (Aligned to shared h-16 / max-w-5xl grid) */}
      <header className="w-full bg-[#0D1B3E] border-b border-slate-800 sticky top-0 z-40 shadow-lg h-16">
        <div className="max-w-5xl w-full h-full mx-auto px-5 sm:px-8 flex items-center justify-between gap-3">
          {/* Branding */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-7 h-7 rounded-lg bg-amber-500/20 border border-amber-500/30 flex items-center justify-center shrink-0">
              <svg className="w-4 h-4 text-amber-400" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
              </svg>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-base font-extrabold tracking-tight text-white">AttendSmart</span>
              <span className="text-[10px] font-extrabold text-amber-300 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-full uppercase tracking-wider">
                Admin
              </span>
            </div>
          </div>

          {/* Right Nav Links + Profile Menu */}
          <div className="flex items-center gap-1.5">
            <nav className="flex items-center gap-1" aria-label="Admin navigation">
              {[
                { label: "Dashboard", tab: "dashboard" as const },
                { label: "Subjects", tab: "subjects" as const },
                { label: "Users", tab: "users" as const },
                { label: "Check-ins", tab: "checkins" as const },
              ].map((item) => (
                <button
                  key={item.label}
                  onClick={() => setActiveTab(item.tab)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    activeTab === item.tab
                      ? "bg-white text-[#0D1B3E] shadow-sm"
                      : "text-slate-400 hover:text-white hover:bg-slate-800"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
            <div className="w-px h-6 bg-slate-700 mx-1.5 shrink-0" />
            <ProfileMenu dark />
          </div>
        </div>
      </header>

      <main className="max-w-[740px] w-full mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-6">
        {/* Unified Page Title Bar (Matches Student & Lecturer hierarchy) */}
        <div className="flex items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white">Admin Console</h1>
            <p className="text-xs font-semibold text-slate-400 mt-1">
              Welcome, {adminName} · Manage Batch 2024 offerings, user accounts, and live sessions.
            </p>
          </div>
          <button
            onClick={loadData}
            className="h-9 px-3 rounded-xl bg-slate-800 border border-slate-700 flex items-center gap-1.5 hover:bg-slate-700 text-xs font-bold text-slate-200 transition-all cursor-pointer shrink-0"
            title="Refresh data"
          >
            <svg className="w-4 h-4 text-slate-300" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
            </svg>
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>

        {toast && (
          <div
            role="status"
            className="fixed top-6 left-1/2 -translate-x-1/2 z-50 bg-emerald-600 text-white text-xs font-bold px-4 py-2.5 rounded-2xl shadow-xl border border-emerald-400 flex items-center gap-2"
          >
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
            </svg>
            <span>{toast}</span>
          </div>
        )}

        {error && (
          <div className="p-4 text-xs font-semibold bg-red-900/30 text-red-400 rounded-2xl border border-red-800 flex items-center gap-2">
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            {error}
          </div>
        )}

        {/* System Stats Cards — Dashboard tab only */}
        {activeTab === 'dashboard' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Total Students", value: loading ? "—" : studentCount, color: "text-sky-400", icon: "👨‍🎓" },
            { label: "Lecturers", value: loading ? "—" : lecturerCount, color: "text-violet-400", icon: "👩‍🏫" },
            { label: "Active Sessions", value: loading ? "—" : activeSessions.length, color: "text-emerald-400", icon: "📡" },
            { label: "Avg Attendance", value: loading ? "—" : `${stats?.avgAttendance ?? 0}%`, color: "text-amber-400", icon: "📊" },
          ].map((card) => (
            <div key={card.label} className="bg-[#0D1B3E] border border-slate-800 rounded-2xl p-4 space-y-1.5">
              <p className="text-lg">{card.icon}</p>
              <p className={`text-2xl font-black tracking-tight ${card.color}`}>{card.value}</p>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{card.label}</p>
            </div>
          ))}
        </div>
        )}

        {/* Active Sessions — Dashboard tab only */}
        {activeTab === 'dashboard' && activeSessions.length > 0 && (
          <div className="bg-[#0D1B3E] border border-slate-800 rounded-2xl p-5 space-y-3">
            <h2 className="text-xs font-extrabold text-slate-400 uppercase tracking-widest">Live Sessions ({activeSessions.length})</h2>
            <div className="space-y-2.5">
              {activeSessions.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-4 bg-emerald-900/20 border border-emerald-800/50 rounded-2xl p-4"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm font-extrabold text-white truncate">
                      {s.courseCode ? `${s.courseCode} · ` : ""}{s.courseName}
                    </p>
                    <p className="text-[11px] text-slate-400 font-medium">
                      {s.floor} · {s.room} · <span className="font-mono">Ref: {s.qrCodePayload || s.id.slice(-8)}</span>
                    </p>
                  </div>
                  <span className="shrink-0 inline-flex items-center gap-1.5 text-[10px] font-extrabold text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 rounded-full uppercase tracking-wider">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    LIVE
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Subjects & Rosters Management Tab */}
        {activeTab === "subjects" && (
          <div id="subjects" className="bg-[#0D1B3E] border border-slate-800 rounded-2xl overflow-hidden shadow-lg">
            <div className="p-5 border-b border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="text-sm font-extrabold text-white">Subjects, Batch 2024 Offerings &amp; Rosters</h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Assign lecturers to Batch 2024 TI cohorts (TI24T / TI24I). Active 2026/2027 Gasal offerings are editable; past &amp; queued terms are read-only.
                  </p>
                </div>
                <button
                  type="button"
                  id="add-subject-btn"
                  onClick={openCreateSubjectModal}
                  disabled={lecturerUsers.length === 0}
                  className="px-3.5 py-2 rounded-xl bg-white text-[#0D1B3E] hover:bg-slate-100 text-xs font-bold cursor-pointer transition-all disabled:opacity-50 shrink-0"
                >
                  + Add Subject / Offering
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <select
                  id="admin-subject-period-filter"
                  aria-label="Filter subjects by academic period"
                  value={subjectPeriodFilter}
                  onChange={(e) => setSubjectPeriodFilter(e.target.value)}
                  className="bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none cursor-pointer"
                >
                  {ACADEMIC_PERIODS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                  <option value="ALL">All Academic Terms ({subjects.length})</option>
                </select>
                <select
                  id="admin-subject-batch-filter"
                  aria-label="Filter subjects by Batch 2024 cohort"
                  value={subjectBatchFilter}
                  onChange={(e) => setSubjectBatchFilter(e.target.value as Batch2024FilterValue)}
                  className="bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none cursor-pointer"
                >
                  {BATCH_FILTER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {loading ? (
              <div className="p-10 text-center text-slate-500 text-sm">Loading subjects…</div>
            ) : subjects.length === 0 ? (
              <div className="p-10 text-center text-slate-500 text-xs">No subjects configured yet.</div>
            ) : (
              <div className="divide-y divide-slate-800">
                {subjects
                  .filter((subj) => {
                    const termMatches =
                      subjectPeriodFilter === "ALL" ||
                      (subj.academicTerm || subj.academicPeriod || ACTIVE_ACADEMIC_PERIOD) ===
                        subjectPeriodFilter;
                    if (!termMatches) return false;
                    // Focus default view strictly on Batch 2024 TI (TI24*) offerings; hide legacy non-TI demo subjects
                    const hasTi24Offering =
                      (subj.offerings && subj.offerings.some((o) => o.batchYear === 2024)) ||
                      (subj.classCodes && subj.classCodes.some((c) => !!parseClassDetails(c)));
                    if (!hasTi24Offering) return false;
                    if (subjectBatchFilter === "ALL") return true;
                    const targetCode = subjectBatchFilter;
                    if (
                      subj.offerings &&
                      subj.offerings.some((o) => o.batchCode.toUpperCase() === targetCode)
                    ) {
                      return true;
                    }
                    if (
                      subj.classCodes &&
                      subj.classCodes.some((c) => c.toUpperCase() === targetCode)
                    ) {
                      return true;
                    }
                    return false;
                  })
                  .map((subj) => {
                    const classSummaries = summarizeEnrolledClasses(
                      subj.enrolledStudentIds || [],
                      studentUsers
                    );
                    const termStatus = subj.termStatus ?? getTermStatus(subj.academicPeriod);
                    const isModifiable = termStatus === "ACTIVE";
                    const resolvedTerm = subj.academicTerm || subj.academicPeriod || ACTIVE_ACADEMIC_PERIOD;
                    const parity: "ODD" | "EVEN" =
                      subj.termType || (resolvedTerm.toLowerCase().includes("genap") ? "EVEN" : "ODD");
                    const offeringPills =
                      subj.offerings && subj.offerings.length > 0
                        ? subj.offerings
                            .filter((o) => o.batchYear === 2024)
                            .map((o) => ({
                              key: o.id || `${subj.id}-${o.batchCode}`,
                              label: formatOfferingBadge(
                                o.batchCode,
                                o.batchYear,
                                o.termType ?? parity,
                                o.semesterNumber
                              ),
                              batchYear: o.batchYear,
                            }))
                        : (subj.classCodes || [])
                            .map((code) => {
                              const details = parseClassDetails(code, resolvedTerm);
                              if (!details) return null;
                              const sem =
                                computeSemesterForPeriod(code, resolvedTerm) ??
                                subj.semesterNumber ??
                                subj.semester ??
                                null;
                              return {
                                key: `${subj.id}-${code}`,
                                label: formatOfferingBadge(code, details.batchYear, parity, sem),
                                batchYear: details.batchYear,
                              };
                            })
                            .filter(
                              (item): item is { key: string; label: string; batchYear: number } =>
                                item !== null
                            );

                    return (
                      <div
                        key={subj.id}
                        className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-800/30 transition-all"
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-[11px] font-bold text-amber-300 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-md">
                              {subj.code}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                                isModifiable
                                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                                  : termStatus === "QUEUED_AFTER_GASAL"
                                  ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                                  : "bg-slate-700/60 text-slate-300 border-slate-600"
                              }`}
                            >
                              {resolvedTerm}
                            </span>
                            <p className="text-sm font-extrabold text-white truncate">{subj.name}</p>
                          </div>

                          {offeringPills.length > 0 && (
                            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                              {offeringPills.map((pill) => (
                                <span
                                  key={pill.key}
                                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-extrabold border ${
                                    pill.batchYear === 2024
                                      ? "bg-sky-500/15 text-sky-300 border-sky-500/30"
                                      : "bg-indigo-500/15 text-indigo-300 border-indigo-500/30"
                                  }`}
                                >
                                  {pill.label}
                                </span>
                              ))}
                            </div>
                          )}

                          <p className="text-xs text-slate-400 font-medium">
                            Lecturer: <span className="text-slate-200 font-semibold">{subj.lecturerName || "Assigned Lecturer"}</span>
                            {" · "}
                            {subj.defaultFloor} · {subj.defaultRoom}
                            {subj.schedule ? ` · ${subj.schedule}` : ""}
                          </p>
                          <div className="flex items-center gap-1.5 flex-wrap pt-1">
                            {classSummaries.length === 0 ? (
                              <span className="text-[11px] text-slate-400 font-semibold">
                                {isModifiable ? "No students enrolled yet" : "Read-only curriculum (not active)"}
                              </span>
                            ) : (
                              classSummaries.map((cs) => (
                                <span
                                  key={cs.classCode}
                                  title={`${cs.enrolled} of ${cs.total} students in ${cs.label} enrolled`}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold bg-slate-800 text-sky-200 border border-slate-700 px-2.5 py-0.5 rounded-lg"
                                >
                                  <span className="font-mono">{cs.label}</span>
                                  <span className="text-slate-400 font-semibold">
                                    ({cs.enrolled}/{cs.total})
                                  </span>
                                </span>
                              ))
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          {isModifiable ? (
                            <>
                              <button
                                type="button"
                                id={`assign-lecturer-${subj.code.toLowerCase()}`}
                                onClick={() => openEditSubjectModal(subj)}
                                className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 text-xs font-bold cursor-pointer transition-all"
                              >
                                Assign Lecturer &amp; Batches
                              </button>
                              <button
                                type="button"
                                onClick={() => openRosterModal(subj)}
                                className="px-4 py-2.5 rounded-xl bg-white text-[#0D1B3E] hover:bg-slate-100 text-xs font-bold cursor-pointer transition-all"
                              >
                                Manage Roster ({subj.enrolledStudentIds.length})
                              </button>
                            </>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800/80 border border-slate-700 text-slate-400 text-[11px] font-bold">
                              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
                              </svg>
                              {termStatus === "QUEUED_AFTER_GASAL" ? "Queued · Read-Only" : "Past Term · Read-Only"}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}

        {/* User Management Table — Users tab only */}
        {activeTab === 'users' && (
        <div id="users" className="bg-[#0D1B3E] border border-slate-800 rounded-2xl overflow-hidden">
          {/* Table Header */}
          <div className="p-5 border-b border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-extrabold text-white">User Management</h2>
              <button
                type="button"
                id="provision-lecturer-btn"
                onClick={() => {
                  setProvError("");
                  setShowProvisionModal(true);
                }}
                className="px-3.5 py-2 rounded-xl bg-white text-[#0D1B3E] hover:bg-slate-100 text-xs font-bold cursor-pointer transition-all"
              >
                + Provision Lecturer
              </button>
            </div>

            {/* Search + Filter */}
            <div className="flex gap-2 flex-wrap">
              <input
                type="text"
                placeholder="Search by name or email…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-4 py-2.5 text-xs font-semibold text-white placeholder-slate-500 focus:outline-none focus:border-slate-500 min-w-[180px]"
              />
              <div className="flex gap-1.5">
                {(["ALL", "STUDENT", "LECTURER", "ADMIN"] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setFilter(f)}
                    className={`px-3 py-2 rounded-xl text-[10px] font-bold uppercase tracking-wider cursor-pointer transition-all ${
                      filter === f
                        ? "bg-white text-[#0D1B3E]"
                        : "bg-slate-800 text-slate-400 hover:text-white border border-slate-700"
                    }`}
                  >
                    {f === "ALL" ? "All" : f.toLowerCase()}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* User Rows */}
          {loading ? (
            <div className="p-10 text-center text-slate-500 text-sm">Loading users…</div>
          ) : filteredUsers.length === 0 ? (
            <div className="p-10 text-center text-slate-500 text-xs">No users found.</div>
          ) : (
            <div className="divide-y divide-slate-800">
              {filteredUsers.map((user) => (
                <div key={user.id} className="flex items-center justify-between px-5 py-3.5 hover:bg-slate-800/40 transition-all">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-slate-700 flex items-center justify-center shrink-0 text-sm font-black text-white">
                      {user.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate">{user.name}</p>
                      <p className="text-[11px] text-slate-400 truncate">{user.email}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 ml-2">
                    {user.classCode && (
                      <span className="font-mono text-[10px] font-extrabold px-2.5 py-1 rounded-full border bg-sky-500/15 text-sky-300 border-sky-500/30 uppercase">
                        {user.classCode}
                        {user.currentSemester ? ` · Sem ${user.currentSemester}` : ""}
                      </span>
                    )}
                    {user.mustChangePassword && (
                      <span
                        title="Account must change its initial temporary password on next sign-in"
                        className="text-[10px] font-extrabold px-2.5 py-1 rounded-full border bg-amber-500/15 text-amber-300 border-amber-500/30 uppercase tracking-wider"
                      >
                        Reset Req
                      </span>
                    )}
                    <span className={`text-[10px] font-extrabold px-2.5 py-1 rounded-full border uppercase tracking-wider ${ROLE_COLORS[user.role] || "bg-slate-700 text-slate-300 border-slate-600"}`}>
                      {user.role.toLowerCase()}
                    </span>
                    <button
                      onClick={() => openEdit(user)}
                      className="w-7 h-7 rounded-lg bg-slate-700 hover:bg-slate-600 flex items-center justify-center cursor-pointer transition-all"
                      title="Edit user"
                    >
                      <svg className="w-3.5 h-3.5 text-slate-300" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10" />
                      </svg>
                    </button>
                    <button
                      onClick={() => setDeleteTarget(user)}
                      className="w-7 h-7 rounded-lg bg-red-900/30 hover:bg-red-800/50 border border-red-800/50 flex items-center justify-center cursor-pointer transition-all"
                      title="Delete user"
                    >
                      <svg className="w-3.5 h-3.5 text-red-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                      </svg>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        )}

        {/* Check-ins Feed Tab */}
        {activeTab === 'checkins' && (
          <div className="bg-[#0D1B3E] border border-slate-800 rounded-2xl overflow-hidden shadow-lg">
            <div className="p-5 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold text-white">Live Attendance Check-ins</h2>
                <p className="text-xs text-slate-400 mt-1">
                  Real-time location and biometric verifications. Face thumbnails are hidden by default for privacy.
                </p>
              </div>
              <button
                id="toggle-checkin-faces-btn"
                type="button"
                onClick={() => setShowCheckinFaces((prev) => !prev)}
                aria-pressed={showCheckinFaces}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer w-fit ${
                  showCheckinFaces
                    ? "bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25"
                    : "bg-slate-800/80 border-slate-700 text-slate-200 hover:bg-slate-700/80 hover:border-slate-600"
                }`}
              >
                {showCheckinFaces ? (
                  <>
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88" />
                    </svg>
                    Hide Faces
                  </>
                ) : (
                  <>
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                    Show Faces
                  </>
                )}
              </button>
            </div>
            
            {attendanceRecords.length === 0 ? (
              <div className="p-10 text-center text-slate-500 text-xs font-semibold">No check-in records found.</div>
            ) : (
              <div className="divide-y divide-slate-800">
                {attendanceRecords.map((rec) => (
                  <div key={rec.id || Math.random().toString()} className="p-5 flex flex-col md:flex-row gap-5 items-start md:items-center hover:bg-slate-800/40 transition-all">
                    
                    {/* Face Photo Thumbnail (Privacy-masked by default; revealed only when auditing) */}
                    <div
                      className="shrink-0 w-16 h-16 rounded-xl border border-slate-700 bg-slate-900 overflow-hidden flex items-center justify-center relative"
                      title={
                        rec.facePhotoBase64 && !showCheckinFaces
                          ? "Face thumbnail hidden for privacy — click 'Show Faces' to reveal while auditing"
                          : undefined
                      }
                    >
                      {rec.facePhotoBase64 && showCheckinFaces ? (
                        <img 
                          src={`data:image/jpeg;base64,${rec.facePhotoBase64}`} 
                          alt="Face Verified" 
                          className="w-full h-full object-cover"
                        />
                      ) : rec.facePhotoBase64 ? (
                        <div className="w-full h-full bg-slate-900/95 flex flex-col items-center justify-center gap-1 text-slate-400">
                          <svg className="w-6 h-6 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                          </svg>
                          <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">Private</span>
                        </div>
                      ) : (
                        <svg className="w-6 h-6 text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                        </svg>
                      )}
                    </div>

                    {/* Details */}
                    <div className="flex-1 space-y-1.5 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-white truncate">
                          {rec.studentName || `Student ${rec.studentId.substring(0, 8)}…`}
                        </p>
                        {rec.status === "PRESENT" ? (
                          <span className="shrink-0 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider">Present</span>
                        ) : rec.status === "LATE" ? (
                          <span className="shrink-0 bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider">Late</span>
                        ) : (
                          <span className="shrink-0 bg-red-500/20 text-red-300 border border-red-500/30 text-[10px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider">{rec.status}</span>
                        )}
                      </div>
                      
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-slate-400">
                        <span className="flex items-center gap-1">
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                          {new Date(rec.timestamp).toLocaleString()}
                        </span>
                        {rec.location && (
                          <span className="flex items-center gap-1 text-sky-400">
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
                            {rec.location}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        {rec.verificationMethods.map(m => (
                          <span key={m} className="bg-slate-800 border border-slate-700 text-slate-300 text-[10px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider">{m}</span>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

      </main>

      {/* Provision Lecturer Modal */}
      {showProvisionModal && (
        <div
          id="provision-lecturer-modal"
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onClick={() => setShowProvisionModal(false)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleProvisionLecturer}
            className="bg-[#0D1B3E] border border-slate-700 rounded-3xl p-6 w-full max-w-md space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <span className="text-[10px] font-bold text-amber-400 uppercase tracking-widest">
                Admin Provisioning
              </span>
              <h3 className="text-base font-extrabold text-white mt-0.5">Create Lecturer Account</h3>
              <p className="text-xs text-slate-400 mt-1">
                Set an initial temporary password. The lecturer will be forced to replace it upon first sign-in.
              </p>
            </div>

            {provError && (
              <div className="p-3 text-xs font-semibold bg-red-900/40 text-red-300 rounded-xl border border-red-800">
                {provError}
              </div>
            )}

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                Full Name
              </label>
              <input
                type="text"
                placeholder="e.g. Dr. Nadia Al-Mansoor"
                value={provName}
                onChange={(e) => setProvName(e.target.value)}
                required
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm font-semibold text-white placeholder-slate-500 focus:outline-none focus:border-slate-500"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                Institutional Email
              </label>
              <input
                type="email"
                placeholder="name.lecturer@attendsmart.edu"
                value={provEmail}
                onChange={(e) => setProvEmail(e.target.value)}
                required
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm font-semibold text-white placeholder-slate-500 focus:outline-none focus:border-slate-500"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                Initial Temporary Password
              </label>
              <input
                type="password"
                placeholder="Minimum 8 characters"
                value={provTempPassword}
                onChange={(e) => setProvTempPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm font-semibold text-white placeholder-slate-500 focus:outline-none focus:border-slate-500"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowProvisionModal(false)}
                className="flex-1 bg-slate-700 text-white font-bold py-3 rounded-xl cursor-pointer hover:bg-slate-600 transition-all text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={provisioning}
                className="flex-1 bg-white text-[#0D1B3E] font-bold py-3 rounded-xl cursor-pointer hover:bg-slate-100 transition-all text-xs disabled:opacity-60"
              >
                {provisioning ? "Provisioning…" : "Create Lecturer"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Subject / Assign Lecturer & Multi-Batch Cohorts Modal */}
      {editSubject && (
        <div
          id="edit-subject-modal"
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onClick={() => setEditSubject(null)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveSubject}
            className="bg-[#0D1B3E] border border-slate-700 rounded-3xl p-6 w-full max-w-md space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <span className="font-mono text-[11px] font-bold text-amber-400 uppercase">
                {editSubject.code} · {editSubject.academicTerm || editSubject.academicPeriod || ACTIVE_ACADEMIC_PERIOD}
              </span>
              <h3 className="text-base font-extrabold text-white mt-0.5">
                Assign Lecturer &amp; Batch 2024 Classes
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Assign this subject to Batch 2024 TI cohorts (TI24T / TI24I). Changes update offerings and active enrollments immediately.
              </p>
            </div>

            {editSubjError && (
              <div className="p-3 text-xs font-semibold bg-red-900/40 text-red-300 rounded-xl border border-red-800">
                {editSubjError}
              </div>
            )}

            <div>
              <label
                htmlFor="edit-subject-lecturer"
                className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5"
              >
                Assigned Lecturer
              </label>
              <select
                id="edit-subject-lecturer"
                value={editSubjLecturerId}
                onChange={(e) => setEditSubjLecturerId(e.target.value)}
                required
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm font-semibold text-white focus:outline-none focus:border-slate-500 cursor-pointer"
              >
                {lecturerUsers.map((lec) => (
                  <option key={lec.id} value={lec.id}>
                    {lec.name} ({lec.email})
                  </option>
                ))}
              </select>
            </div>

            {/* Batch 2024 (Active) and Semester */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Active Batch
                </span>
                <div className="w-full bg-slate-800/70 border border-slate-700 rounded-xl px-3 py-2.5 text-xs font-bold text-sky-300">
                  Batch 2024 (TI24*)
                </div>
              </div>
              <div>
                <label
                  htmlFor="edit-subject-semester"
                  className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5"
                >
                  Semester
                </label>
                <select
                  id="edit-subject-semester"
                  value={editSubjSemester}
                  onChange={(e) => setEditSubjSemester(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-xs font-semibold text-white focus:outline-none cursor-pointer"
                >
                  <option value="AUTO">Auto (Batch 2024 → Sem 5)</option>
                  <option value="5">Semester 5 (Batch 2024 · Odd)</option>
                  <option value="6">Semester 6 (Batch 2024 · Even)</option>
                </select>
              </div>
            </div>

            {/* Batch 2024 TI Cohort Assignment Checkboxes (TI24T / TI24I) */}
            <div className="bg-slate-900/70 border border-slate-700 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold text-slate-300 uppercase tracking-wider">
                  Assigned TI24 Classes ({editSubjBatchCodes.length} selected)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setEditSubjBatchCodes(SUPPORTED_CLASS_OPTIONS.map((o) => o.code))
                    }
                    className="text-[10px] font-bold text-sky-300 hover:text-sky-200 cursor-pointer"
                  >
                    Select All TI24
                  </button>
                  <span className="text-slate-600">·</span>
                  <button
                    type="button"
                    onClick={() => setEditSubjBatchCodes([])}
                    className="text-[10px] font-bold text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {SUPPORTED_CLASS_OPTIONS.map((opt) => {
                  const checked = editSubjBatchCodes.includes(opt.code);
                  const computedSem = computeSemesterForPeriod(
                    opt.code,
                    editSubject.academicTerm || editSubject.academicPeriod || ACTIVE_ACADEMIC_PERIOD
                  );
                  return (
                    <label
                      key={opt.code}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border cursor-pointer transition-all ${
                        checked
                          ? "bg-sky-500/20 border-sky-400 text-white"
                          : "bg-slate-800/70 border-slate-700 text-slate-300 hover:border-slate-500"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-extrabold">{opt.code}</p>
                        <p className="text-[10px] text-slate-300">
                          Batch {opt.batchYear} · Sem {computedSem ?? opt.currentSemester}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleBatchCode(opt.code, setEditSubjBatchCodes)}
                        className="w-4 h-4 accent-emerald-400 rounded cursor-pointer shrink-0"
                      />
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                Subject Name
              </label>
              <input
                type="text"
                value={editSubjName}
                onChange={(e) => setEditSubjName(e.target.value)}
                required
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm font-semibold text-white focus:outline-none focus:border-slate-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Default Floor
                </label>
                <select
                  value={editSubjFloor}
                  onChange={(e) => setEditSubjFloor(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-white focus:outline-none cursor-pointer"
                >
                  <option>Floor 2</option>
                  <option>Floor 3</option>
                  <option>Floor 4</option>
                  <option>Floor 5</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Default Room
                </label>
                <select
                  value={editSubjRoom}
                  onChange={(e) => setEditSubjRoom(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-white focus:outline-none cursor-pointer"
                >
                  <option>Class A</option>
                  <option>Class B</option>
                  <option>Class C</option>
                  <option>Class D</option>
                  <option>Class E</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                Schedule
              </label>
              <input
                type="text"
                placeholder="e.g. Senin (Monday), 16:00 - 17:40 WIB"
                value={editSubjSchedule}
                onChange={(e) => setEditSubjSchedule(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-2.5 text-xs font-semibold text-white placeholder-slate-500 focus:outline-none focus:border-slate-500"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditSubject(null)}
                className="flex-1 bg-slate-700 text-white font-bold py-3 rounded-xl cursor-pointer hover:bg-slate-600 transition-all text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                id="save-subject-btn"
                disabled={savingSubject}
                className="flex-1 bg-white text-[#0D1B3E] font-bold py-3 rounded-xl cursor-pointer hover:bg-slate-100 transition-all text-xs disabled:opacity-60"
              >
                {savingSubject ? "Saving…" : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Subject Modal */}
      {showCreateSubjectModal && (
        <div
          id="create-subject-modal"
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onClick={() => setShowCreateSubjectModal(false)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateSubject}
            className="bg-[#0D1B3E] border border-slate-700 rounded-3xl p-6 w-full max-w-md space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <span className="text-[10px] font-bold text-sky-400 uppercase tracking-widest">
                Course Catalog
              </span>
              <h3 className="text-base font-extrabold text-white mt-0.5">Add New Subject</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Assign a lecturer and optionally pre-enroll students.
              </p>
            </div>

            {createSubjError && (
              <div className="p-3 text-xs font-semibold bg-red-900/40 text-red-300 rounded-xl border border-red-800">
                {createSubjError}
              </div>
            )}

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Code
                </label>
                <input
                  id="new-subject-code"
                  type="text"
                  placeholder="CS-420"
                  value={newSubjCode}
                  onChange={(e) => setNewSubjCode(e.target.value)}
                  required
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold text-white uppercase placeholder-slate-500 focus:outline-none focus:border-slate-500"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Subject Name
                </label>
                <input
                  id="new-subject-name"
                  type="text"
                  placeholder="Machine Learning"
                  value={newSubjName}
                  onChange={(e) => setNewSubjName(e.target.value)}
                  required
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-white placeholder-slate-500 focus:outline-none focus:border-slate-500"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="new-subject-lecturer"
                className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5"
              >
                Assigned Lecturer
              </label>
              <select
                id="new-subject-lecturer"
                value={newSubjLecturerId}
                onChange={(e) => setNewSubjLecturerId(e.target.value)}
                required
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm font-semibold text-white focus:outline-none focus:border-slate-500 cursor-pointer"
              >
                {lecturerUsers.map((lec) => (
                  <option key={lec.id} value={lec.id}>
                    {lec.name} ({lec.email})
                  </option>
                ))}
              </select>
            </div>

            {/* Academic Term and Semester (Strictly Batch 2024 TI24*) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="new-subject-term"
                  className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5"
                >
                  Academic Term
                </label>
                <select
                  id="new-subject-term"
                  value={newSubjTerm}
                  onChange={(e) => setNewSubjTerm(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-xs font-semibold text-white focus:outline-none cursor-pointer"
                >
                  {ADMIN_ASSIGNABLE_TERMS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.value} ({t.termType === "ODD" ? "Odd" : "Even"})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="new-subject-semester"
                  className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5"
                >
                  Semester (Batch 2024)
                </label>
                <select
                  id="new-subject-semester"
                  value={newSubjSemester}
                  onChange={(e) => setNewSubjSemester(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-xs font-semibold text-white focus:outline-none cursor-pointer"
                >
                  <option value="AUTO">Auto (Odd → Sem 5, Even → Sem 6)</option>
                  <option value="5">Semester 5 (Odd)</option>
                  <option value="6">Semester 6 (Even)</option>
                </select>
              </div>
            </div>

            {/* Batch 2024 TI Cohort Selector (TI24T / TI24I) */}
            <div className="bg-slate-900/70 border border-slate-700 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold text-slate-300 uppercase tracking-wider">
                  Assign to Batch 2024 TI Classes ({newSubjBatchCodes.length} selected)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setNewSubjBatchCodes(SUPPORTED_CLASS_OPTIONS.map((o) => o.code))
                    }
                    className="text-[10px] font-bold text-sky-300 hover:text-sky-200 cursor-pointer"
                  >
                    All TI24
                  </button>
                  <span className="text-slate-600">·</span>
                  <button
                    type="button"
                    onClick={() => setNewSubjBatchCodes([])}
                    className="text-[10px] font-bold text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {SUPPORTED_CLASS_OPTIONS.map((opt) => {
                  const checked = newSubjBatchCodes.includes(opt.code);
                  const computedSem = computeSemesterForPeriod(opt.code, newSubjTerm);
                  return (
                    <label
                      key={opt.code}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border cursor-pointer transition-all ${
                        checked
                          ? "bg-sky-500/20 border-sky-400 text-white"
                          : "bg-slate-800/70 border-slate-700 text-slate-300 hover:border-slate-500"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-extrabold">{opt.code}</p>
                        <p className="text-[10px] text-slate-300">
                          Batch {opt.batchYear} · Sem {computedSem ?? opt.currentSemester}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleBatchCode(opt.code, setNewSubjBatchCodes)}
                        className="w-4 h-4 accent-emerald-400 rounded cursor-pointer shrink-0"
                      />
                    </label>
                  );
                })}
              </div>
              <p className="text-[10px] text-slate-400">
                Active 2026/2027 Gasal selections auto-enroll matching TI24* students; 2026/2027 Genap offerings are staged for after Gasal.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Floor
                </label>
                <select
                  value={newSubjFloor}
                  onChange={(e) => setNewSubjFloor(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-white focus:outline-none cursor-pointer"
                >
                  <option>Floor 2</option>
                  <option>Floor 3</option>
                  <option>Floor 4</option>
                  <option>Floor 5</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Room
                </label>
                <select
                  value={newSubjRoom}
                  onChange={(e) => setNewSubjRoom(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-white focus:outline-none cursor-pointer"
                >
                  <option>Class A</option>
                  <option>Class B</option>
                  <option>Class C</option>
                  <option>Class D</option>
                  <option>Class E</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                Schedule (Optional)
              </label>
              <div className="grid grid-cols-2 gap-3">
                <select
                  id="new-subject-schedule-days"
                  aria-label="Schedule days"
                  value={newSubjScheduleDays}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewSubjScheduleDays(val);
                    if (val !== SCHEDULE_CUSTOM_VALUE) setNewSubjCustomDays("");
                  }}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-white focus:outline-none focus:border-slate-500 cursor-pointer"
                >
                  <option value="">Days (Optional)</option>
                  {SCHEDULE_DAY_OPTIONS.map((day) => (
                    <option key={day} value={day}>
                      {day}
                    </option>
                  ))}
                  <option value={SCHEDULE_CUSTOM_VALUE}>Custom…</option>
                </select>
                <select
                  id="new-subject-schedule-time"
                  aria-label="Schedule time slot"
                  value={newSubjScheduleTime}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewSubjScheduleTime(val);
                    if (val !== SCHEDULE_CUSTOM_VALUE) setNewSubjCustomTime("");
                  }}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-white focus:outline-none focus:border-slate-500 cursor-pointer"
                >
                  <option value="">Time Slot (Optional)</option>
                  {SCHEDULE_TIME_OPTIONS.map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                  <option value={SCHEDULE_CUSTOM_VALUE}>Custom…</option>
                </select>
              </div>
              {(newSubjScheduleDays === SCHEDULE_CUSTOM_VALUE ||
                newSubjScheduleTime === SCHEDULE_CUSTOM_VALUE) && (
                <div
                  className={`grid gap-3 mt-2.5 ${
                    newSubjScheduleDays === SCHEDULE_CUSTOM_VALUE &&
                    newSubjScheduleTime === SCHEDULE_CUSTOM_VALUE
                      ? "grid-cols-2"
                      : "grid-cols-1"
                  }`}
                >
                  {newSubjScheduleDays === SCHEDULE_CUSTOM_VALUE && (
                    <input
                      id="new-subject-custom-days"
                      type="text"
                      placeholder="Custom days (e.g. Sat or Mon & Fri)"
                      value={newSubjCustomDays}
                      onChange={(e) => setNewSubjCustomDays(e.target.value)}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-xs font-semibold text-white placeholder-slate-500 focus:outline-none focus:border-slate-500"
                    />
                  )}
                  {newSubjScheduleTime === SCHEDULE_CUSTOM_VALUE && (
                    <input
                      id="new-subject-custom-time"
                      type="text"
                      placeholder="Custom time slot (e.g. 09:00 – 10:30 AM)"
                      value={newSubjCustomTime}
                      onChange={(e) => setNewSubjCustomTime(e.target.value)}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2 text-xs font-semibold text-white placeholder-slate-500 focus:outline-none focus:border-slate-500"
                    />
                  )}
                </div>
              )}
              {combinedNewSubjSchedule && (
                <p id="new-subject-schedule-preview" className="text-[11px] text-slate-400 mt-1.5">
                  Schedule: <span className="font-semibold text-amber-300">{combinedNewSubjSchedule}</span>
                </p>
              )}
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                Initial Student Roster (By Class Group)
              </label>
              <ClassRosterSelector
                theme="dark"
                students={studentUsers}
                selectedStudentIds={newSubjStudentIds}
                onChange={setNewSubjStudentIds}
                maxHeightClass="max-h-56"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateSubjectModal(false)}
                className="flex-1 bg-slate-700 text-white font-bold py-3 rounded-xl cursor-pointer hover:bg-slate-600 transition-all text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                id="create-subject-submit-btn"
                disabled={creatingSubject}
                className="flex-1 bg-white text-[#0D1B3E] font-bold py-3 rounded-xl cursor-pointer hover:bg-slate-100 transition-all text-xs disabled:opacity-60"
              >
                {creatingSubject ? "Creating…" : "Create Subject"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Subject Roster Assignment Modal */}
      {rosterSubject && (
        <div
          id="manage-roster-modal"
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onClick={() => setRosterSubject(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="bg-[#0D1B3E] border border-slate-700 rounded-3xl p-6 w-full max-w-lg space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <span className="font-mono text-[11px] font-bold text-amber-400 uppercase">{rosterSubject.code}</span>
              <h3 className="text-base font-extrabold text-white mt-0.5">Manage Subject Enrollments</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {rosterSubject.name} · {rosterSubject.lecturerName || "Assigned Lecturer"}
              </p>
            </div>

            <ClassRosterSelector
              theme="dark"
              students={studentUsers}
              selectedStudentIds={rosterDraftIds}
              onChange={setRosterDraftIds}
              maxHeightClass="max-h-72"
            />

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRosterSubject(null)}
                className="px-4 py-2.5 bg-slate-700 text-white text-xs font-bold rounded-xl cursor-pointer hover:bg-slate-600 transition-all"
              >
                Cancel
              </button>
              <button
                type="button"
                id="save-roster-btn"
                onClick={handleSaveRoster}
                disabled={savingRoster}
                className="px-4 py-2.5 bg-white text-[#0D1B3E] text-xs font-bold rounded-xl cursor-pointer hover:bg-slate-100 transition-all disabled:opacity-60"
              >
                {savingRoster ? "Saving…" : "Save Roster"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editUser && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setEditUser(null)}>
          <div className="bg-[#0D1B3E] border border-slate-700 rounded-3xl p-6 w-full max-w-sm space-y-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-extrabold text-white">Edit User</h3>
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Full Name</label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm font-semibold text-white focus:outline-none focus:border-slate-500"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Role</label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm font-semibold text-white focus:outline-none"
              >
                <option value="STUDENT">Student</option>
                <option value="LECTURER">Lecturer</option>
                <option value="ADMIN">Admin</option>
              </select>
            </div>
            {editRole === "STUDENT" && (
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  TI Class Cohort (Batch 2024 Only)
                </label>
                <select
                  value={editClassCode}
                  onChange={(e) => setEditClassCode(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-xs font-semibold text-white focus:outline-none cursor-pointer"
                >
                  <option value="">Select class cohort…</option>
                  {SUPPORTED_CLASS_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-slate-400 mt-1">
                  Admin-only: updates active 2026/2027 Gasal enrollment only. Past classes and attendance records remain read-only.
                </p>
              </div>
            )}
            <div>
              <label
                htmlFor="edit-user-temp-password"
                className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5"
              >
                Reset Temporary Password (Optional)
              </label>
              <input
                id="edit-user-temp-password"
                type="password"
                placeholder="Leave blank to keep current password (min 8 chars)"
                value={editTempPassword}
                onChange={(e) => setEditTempPassword(e.target.value)}
                autoComplete="new-password"
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-2.5 text-xs font-semibold text-white placeholder-slate-500 focus:outline-none focus:border-slate-500"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                If filled, sets a new temporary password and requires a password change on next login.
              </p>
            </div>
            <div className="flex gap-3 pt-2">
              <button onClick={() => setEditUser(null)} className="flex-1 bg-slate-700 text-white font-bold py-3 rounded-xl cursor-pointer hover:bg-slate-600 transition-all">Cancel</button>
              <button onClick={handleSaveEdit} disabled={saving} className="flex-1 bg-white text-[#0D1B3E] font-bold py-3 rounded-xl cursor-pointer hover:bg-slate-100 transition-all">
                {saving ? "Saving…" : "Save Changes"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setDeleteTarget(null)}>
          <div className="bg-[#0D1B3E] border border-red-800/60 rounded-3xl p-6 w-full max-w-sm space-y-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="w-12 h-12 rounded-2xl bg-red-900/30 border border-red-800/50 flex items-center justify-center mx-auto">
              <svg className="w-6 h-6 text-red-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
              </svg>
            </div>
            <div className="text-center">
              <h3 className="text-sm font-extrabold text-white">Delete User?</h3>
              <p className="text-xs text-slate-400 mt-1">This will permanently delete <strong className="text-white">{deleteTarget.name}</strong> and cannot be undone.</p>
            </div>
            <div className="flex gap-3">
              <button onClick={() => setDeleteTarget(null)} className="flex-1 bg-slate-700 text-white font-bold py-3 rounded-xl cursor-pointer hover:bg-slate-600 transition-all">Cancel</button>
              <button onClick={handleDelete} disabled={deleting} className="flex-1 bg-red-600 hover:bg-red-700 text-white font-bold py-3 rounded-xl cursor-pointer transition-all">
                {deleting ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
