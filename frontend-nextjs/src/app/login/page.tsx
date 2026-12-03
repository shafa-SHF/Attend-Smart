"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { authApi, usersApi } from "@/lib/api";
import type { Batch2024StudentDirectoryItem } from "@/lib/api";
import {
  SUPPORTED_CLASS_OPTIONS,
  normalizeUniversityId,
  validateBatch2024UniversityId,
} from "@/lib/classCohorts";

// ── Cookie helper so middleware can read auth state ──────────────────────────
function setCookie(name: string, value: string, days = 7) {
  const expires = new Date(Date.now() + days * 864e5).toUTCString();
  document.cookie = `${name}=${value}; path=/; expires=${expires}; SameSite=Lax`;
}

function clearCookie(name: string) {
  document.cookie = `${name}=; path=/; max-age=0; SameSite=Lax`;
}

// ── Persist session data shared by login + register ──────────────────────────
function persistSession(data: {
  token: string;
  id: string;
  name: string;
  email: string;
  universityId?: string | null;
  role: string;
  classCode?: string | null;
  mustChangePassword?: boolean;
}) {
  // Clear any prior user's ephemeral live session state on shared browsers
  localStorage.removeItem("activeSessionId");
  localStorage.removeItem("live_verification_feed");
  localStorage.setItem("token", data.token);
  localStorage.setItem("userRole", data.role);
  localStorage.setItem("userName", data.name);
  localStorage.setItem("userId", data.id);
  localStorage.setItem("userEmail", data.email);
  if (data.universityId) {
    localStorage.setItem("userUniversityId", data.universityId);
  } else {
    localStorage.removeItem("userUniversityId");
  }
  if (data.classCode) {
    localStorage.setItem("userClassCode", data.classCode);
  } else {
    localStorage.removeItem("userClassCode");
  }
  setCookie("attendsmart_token", data.token);
  setCookie("attendsmart_role", data.role);
  if (data.mustChangePassword) {
    setCookie("attendsmart_must_change_password", "true");
  } else {
    clearCookie("attendsmart_must_change_password");
  }
}

type Role = "STUDENT" | "LECTURER" | "ADMIN";
type View = "login" | "register" | "forgot" | "change-password";
type BiometricState = "idle" | "scanning" | "verified";

const ROLE_CONFIG: Record<
  Role,
  {
    tabLabel: string;
    displayName: string;
    emailLabel: string;
    emailPlaceholder: string;
    submitLabel: string;
    noticeTitle?: string;
    noticeBody?: string;
  }
> = {
  STUDENT: {
    tabLabel: "Student",
    displayName: "Student",
    emailLabel: "Student Email",
    emailPlaceholder: "student@attendsmart.com",
    submitLabel: "Sign In as Student",
  },
  LECTURER: {
    tabLabel: "Lecturer",
    displayName: "Lecturer",
    emailLabel: "Lecturer Email",
    emailPlaceholder: "niko.suwaryo@nusaputra.ac.id",
    submitLabel: "Sign In as Lecturer",
    noticeTitle: "Lecturer Access Only",
    noticeBody:
      "Lecturer accounts are provisioned exclusively by the system administrator. First-time sign-in requires setting a personal password.",
  },
  ADMIN: {
    tabLabel: "Admin",
    displayName: "Administrator",
    emailLabel: "Administrator Email",
    emailPlaceholder: "admin@attendsmart.com",
    submitLabel: "Sign In as Administrator",
    noticeTitle: "Administrator Access Only",
    noticeBody:
      "Administrator accounts are strictly controlled and provisioned directly by an existing system administrator.",
  },
};

const DEFAULT_DEMO_STUDENT_PASSWORD = "password";

const FALLBACK_BATCH_2024_STUDENTS: Batch2024StudentDirectoryItem[] = [
  { universityId: "20240040001", name: "John Doe", email: "student@attendsmart.com", classCode: "TI24T", batchYear: 2024, demoSeeded: true },
  { universityId: "20240040002", name: "Maya Patel", email: "maya.patel@attendsmart.com", classCode: "TI24T", batchYear: 2024, demoSeeded: true },
  { universityId: "20240040003", name: "Raka Pratama", email: "raka.pratama@attendsmart.edu", classCode: "TI24T", batchYear: 2024, demoSeeded: true },
  { universityId: "20240040004", name: "Liam Nguyen", email: "liam.nguyen@attendsmart.com", classCode: "TI24I", batchYear: 2024, demoSeeded: true },
  { universityId: "20240040005", name: "Alya Putri", email: "alya.putri@attendsmart.edu", classCode: "TI24I", batchYear: 2024, demoSeeded: true },
  { universityId: "20240040006", name: "Daniel Kim", email: "daniel.kim@attendsmart.edu", classCode: "TI24I", batchYear: 2024, demoSeeded: true },
];

const REGISTER_AUTOFILL_PRESETS = [
  { universityId: "20240040101", name: "Nabila Azzahra", email: "nabila.azzahra@nusaputra.ac.id", classCode: "TI24T" },
  { universityId: "20240040102", name: "Bagas Mahendra", email: "bagas.mahendra@nusaputra.ac.id", classCode: "TI24T" },
  { universityId: "20240040103", name: "Clara Wijaya", email: "clara.wijaya@nusaputra.ac.id", classCode: "TI24I" },
  { universityId: "20240040104", name: "Fajar Ramadhan", email: "fajar.ramadhan@nusaputra.ac.id", classCode: "TI24T" },
  { universityId: "20240040105", name: "Keisha Putri", email: "keisha.putri@nusaputra.ac.id", classCode: "TI24I" },
  { universityId: "20240040106", name: "Rizky Firmansyah", email: "rizky.firmansyah@nusaputra.ac.id", classCode: "TI24T" },
];

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialView: View = searchParams.get("view") === "register" ? "register" : "login";

  const redirectParam = searchParams.get("redirect") || "";
  const initialRole: Role = redirectParam.startsWith("/lecturer")
    ? "LECTURER"
    : redirectParam.startsWith("/admin")
    ? "ADMIN"
    : "STUDENT";

  // ── Shared state ─────────────────────────────────────────────────────────
  const [view, setView] = useState<View>(initialView);
  const [role, setRole] = useState<Role>(initialRole);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successNotice, setSuccessNotice] = useState("");
  const [biometricState, setBiometricState] = useState<BiometricState>("idle");

  useEffect(() => {
    if (searchParams.get("view") === "register") {
      setRole("STUDENT");
      setView("register");
      return;
    }
    const targetRedirect = searchParams.get("redirect") || "";
    if (targetRedirect.startsWith("/lecturer")) {
      setRole("LECTURER");
    } else if (targetRedirect.startsWith("/admin")) {
      setRole("ADMIN");
    }
    if (searchParams.get("forcePasswordChange") === "1") {
      setError(
        "Please sign in with your temporary password and set a personal password before accessing the dashboard."
      );
    }
  }, [searchParams]);

  // ── Password visibility toggles ──────────────────────────────────────────
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirm, setShowRegConfirm] = useState(false);

  // ── Login form state ──────────────────────────────────────────────────────
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  // ── Register form state ───────────────────────────────────────────────────
  const [regUniversityId, setRegUniversityId] = useState("");
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regClassCode, setRegClassCode] = useState("TI24T");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirm, setRegConfirm] = useState("");

  // ── Batch 2024 Student Directory for Mock Biometric / Autofill ID ─────────
  const [batch2024Students, setBatch2024Students] = useState<Batch2024StudentDirectoryItem[]>(
    FALLBACK_BATCH_2024_STUDENTS
  );
  const [selectedStudentIdx, setSelectedStudentIdx] = useState<number>(0);
  const [regAutofillIdx, setRegAutofillIdx] = useState<number>(0);

  useEffect(() => {
    authApi
      .batch2024Students()
      .then((list) => {
        if (Array.isArray(list) && list.length > 0) {
          setBatch2024Students(list);
          setSelectedStudentIdx(0);
        }
      })
      .catch(() => {
        // keep built-in Batch 2024 fallback list
      });
  }, []);

  // ── Forgot password state ─────────────────────────────────────────────────
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotSubmitted, setForgotSubmitted] = useState(false);

  // ── Forced first-login password change state (kept in memory only) ────────
  const [pendingRole, setPendingRole] = useState<string>("LECTURER");
  const [pendingCurrentPassword, setPendingCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false);

  const roleMeta = ROLE_CONFIG[role];

  // ── Switch view helper (clears errors + sensitive fields) ─────────────────
  const switchView = (v: View, opts?: { preserveNotice?: boolean; prefillEmail?: string }) => {
    setView(v);
    setError("");
    if (!opts?.preserveNotice) setSuccessNotice("");
    setBiometricState("idle");
    setLoginPassword("");
    setRegPassword("");
    setRegConfirm("");
    setShowLoginPassword(false);
    setShowRegPassword(false);
    setShowRegConfirm(false);
    setForgotSubmitted(false);
    if (v === "forgot") {
      setForgotEmail(opts?.prefillEmail ?? loginEmail);
    }
    if (v === "login" && opts?.prefillEmail !== undefined) {
      setLoginEmail(opts.prefillEmail);
    }
  };

  // ── Role tab switch (clears credentials so values never leak across tabs) ─
  const switchRole = (r: Role) => {
    if (r === role) return;
    setRole(r);
    setView("login");
    setError("");
    setSuccessNotice("");
    setBiometricState("idle");
    setLoginEmail("");
    setLoginPassword("");
    setRegUniversityId("");
    setRegName("");
    setRegEmail("");
    setRegPassword("");
    setRegConfirm("");
    setForgotEmail("");
    setForgotSubmitted(false);
    setShowLoginPassword(false);
    setShowRegPassword(false);
    setShowRegConfirm(false);
  };

  // ── Redirect after authentication (honors safe same-role ?redirect= param) ─
  const redirectForRole = (r: string) => {
    const requested = searchParams.get("redirect") || "";
    const isSafeInternal = requested.startsWith("/") && !requested.startsWith("//");
    if (r === "STUDENT") {
      router.push(isSafeInternal && requested.startsWith("/student") ? requested : "/student/dashboard");
    } else if (r === "LECTURER") {
      router.push(isSafeInternal && requested.startsWith("/lecturer") ? requested : "/lecturer/dashboard");
    } else if (r === "ADMIN") {
      router.push(isSafeInternal && requested.startsWith("/admin") ? requested : "/admin/dashboard");
    }
  };

  // ── Login handler ─────────────────────────────────────────────────────────
  const handleLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    setLoading(true);
    setError("");
    setSuccessNotice("");
    try {
      const data = await authApi.login(loginEmail.trim(), loginPassword, role);

      if (data.role !== role) {
        setError(
          role === "STUDENT"
            ? "These credentials belong to a staff account. Please select the correct role tab."
            : `Access restricted. This portal tab is reserved for ${roleMeta.displayName} accounts provisioned by the system administrator.`
        );
        return;
      }

      persistSession(data);

      if (data.mustChangePassword) {
        setPendingRole(data.role);
        setPendingCurrentPassword(loginPassword);
        setLoginPassword("");
        setNewPassword("");
        setConfirmNewPassword("");
        setShowNewPassword(false);
        setShowConfirmNewPassword(false);
        setView("change-password");
        return;
      }

      redirectForRole(data.role);
    } catch (err: any) {
      setError(err?.message || "Unable to connect to the authentication server.");
    } finally {
      setLoading(false);
    }
  };

  // ── Register handler (STUDENT only — strictly Batch 2024) ─────────────────
  const regUniversityIdError = regUniversityId.trim()
    ? validateBatch2024UniversityId(regUniversityId)
    : null;

  const handleRegister = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError("");
    setSuccessNotice("");

    const univIdErr = validateBatch2024UniversityId(regUniversityId);
    if (univIdErr) {
      setError(univIdErr);
      return;
    }

    if (regName.trim().length < 2) {
      setError("Please enter your full name (at least 2 characters).");
      return;
    }
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRe.test(regEmail.trim())) {
      setError("Please enter a valid email address.");
      return;
    }
    if (regPassword.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (regPassword !== regConfirm) {
      setError("Passwords do not match. Please check and try again.");
      return;
    }

    if (!regClassCode || !/^TI24[A-Z]$/.test(regClassCode)) {
      setError("Only Batch 2024 TI class cohorts (TI24T / TI24I) are eligible.");
      return;
    }

    setLoading(true);
    try {
      const normalizedEmail = regEmail.trim().toLowerCase();
      const normalizedUnivId = normalizeUniversityId(regUniversityId);
      const data = await authApi.register(
        regName.trim(),
        normalizedEmail,
        regPassword,
        regClassCode,
        normalizedUnivId
      );
      persistSession(data);
      setSuccessNotice(
        `Batch 2024 account created (${normalizedUnivId} · ${regClassCode})! Enrolling your active subjects…`
      );
      redirectForRole(data.role || "STUDENT");
    } catch (err: any) {
      console.error("Registration error details:", err);
      setError(err?.message || "Registration failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // ── Autofill a fresh Batch 2024 student record inside Create Account ──────
  const handleRegisterAutofillId = () => {
    if (role !== "STUDENT" || loading) return;
    setError("");
    const existingIds = new Set(
      batch2024Students.map((s) => normalizeUniversityId(s.universityId))
    );
    const existingEmails = new Set(
      batch2024Students.map((s) => s.email.trim().toLowerCase())
    );

    const available = REGISTER_AUTOFILL_PRESETS.filter(
      (p) =>
        !existingIds.has(normalizeUniversityId(p.universityId)) &&
        !existingEmails.has(p.email.toLowerCase())
    );
    const pool = available.length > 0 ? available : REGISTER_AUTOFILL_PRESETS;
    const preset = pool[regAutofillIdx % pool.length];
    setRegAutofillIdx((prev) => (prev + 1) % pool.length);

    setRegUniversityId(preset.universityId);
    setRegName(preset.name);
    setRegEmail(preset.email);
    setRegClassCode(preset.classCode);
    setSuccessNotice(
      `Autofilled Batch 2024 ID ${preset.universityId} (${preset.name} · ${preset.classCode}). Set a password (min 8 chars) or edit any field.`
    );
  };

  const activeAutofillStudent =
    batch2024Students[selectedStudentIdx] || FALLBACK_BATCH_2024_STUDENTS[0];

  const handleCycleAutofillStudent = () => {
    if (batch2024Students.length <= 1) return;
    const nextIdx = (selectedStudentIdx + 1) % batch2024Students.length;
    setSelectedStudentIdx(nextIdx);
    const nextStudent = batch2024Students[nextIdx];
    setLoginEmail(nextStudent.email);
    setLoginPassword(nextStudent.demoSeeded ? DEFAULT_DEMO_STUDENT_PASSWORD : "");
    setError("");
    setSuccessNotice(
      `Selected ${nextStudent.name} (${nextStudent.universityId} · ${nextStudent.classCode}).`
    );
  };

  // ── Biometric mock / autofill ID across all Batch 2024 students ───────────
  const handleBiometricMock = async () => {
    if (role !== "STUDENT" || loading || !activeAutofillStudent) return;

    setError("");
    setSuccessNotice("");
    setLoading(true);
    setBiometricState("scanning");

    setLoginEmail(activeAutofillStudent.email);
    if (activeAutofillStudent.demoSeeded) {
      setLoginPassword(DEFAULT_DEMO_STUDENT_PASSWORD);
    } else {
      setLoginPassword("");
    }

    try {
      await new Promise((resolve) => setTimeout(resolve, 400));

      // For custom-registered Batch 2024 students, autofill email & prompt for their personal password
      if (!activeAutofillStudent.demoSeeded) {
        setBiometricState("verified");
        setSuccessNotice(
          `Autofilled Batch 2024 ID ${activeAutofillStudent.universityId} (${activeAutofillStudent.name} · ${activeAutofillStudent.classCode}). Enter your password to sign in.`
        );
        return;
      }

      setBiometricState("verified");
      setSuccessNotice(
        `Biometric ID verified (${activeAutofillStudent.universityId} · ${activeAutofillStudent.classCode}). Signing in as ${activeAutofillStudent.name}…`
      );

      const data = await authApi.login(
        activeAutofillStudent.email,
        DEFAULT_DEMO_STUDENT_PASSWORD,
        "STUDENT"
      );

      persistSession(data);

      if (data.mustChangePassword) {
        setPendingRole(data.role);
        setPendingCurrentPassword(DEFAULT_DEMO_STUDENT_PASSWORD);
        setLoginPassword("");
        setNewPassword("");
        setConfirmNewPassword("");
        setShowNewPassword(false);
        setShowConfirmNewPassword(false);
        setView("change-password");
        return;
      }

      redirectForRole(data.role);
    } catch (err: any) {
      setBiometricState("idle");
      setSuccessNotice("");
      setError(
        err?.message ||
          "Student ID was autofilled, but authentication failed. Verify the password or ensure the backend is running."
      );
    } finally {
      setLoading(false);
    }
  };

  // ── Forced password change handler ────────────────────────────────────────
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccessNotice("");

    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters long.");
      return;
    }
    if (newPassword === pendingCurrentPassword) {
      setError("Please choose a new password different from your temporary password.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError("New passwords do not match. Please check and try again.");
      return;
    }

    setLoading(true);
    try {
      await usersApi.changeMyPassword(pendingCurrentPassword, newPassword);
      clearCookie("attendsmart_must_change_password");
      setPendingCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setSuccessNotice("Password updated successfully! Redirecting to your dashboard…");
      redirectForRole(pendingRole);
    } catch (err: any) {
      setError(err?.message || "Unable to update password. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // ── Forgot password handler ───────────────────────────────────────────────
  const handleForgotSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const trimmed = forgotEmail.trim();
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRe.test(trimmed)) {
      setError("Please enter a valid email address to continue.");
      return;
    }
    setForgotSubmitted(true);
  };

  const renderEyeIcon = (visible: boolean) =>
    visible ? (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"
        />
      </svg>
    ) : (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
        />
      </svg>
    );

  // ─────────────────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="flex-1 flex flex-col justify-center items-center py-10 px-4 sm:py-14 sm:px-6 relative bg-[#0D1B3E] text-white min-h-screen">
      {/* Background blobs (isolated so page scrolls cleanly without clipping) */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
        <div className="absolute top-[-20%] left-[-10%] w-[500px] h-[500px] rounded-full bg-blue-900/20 blur-3xl" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[400px] h-[400px] rounded-full bg-indigo-950/40 blur-3xl" />
      </div>

      {/* Card */}
      <div className="w-full max-w-[450px] bg-white text-[#0D1B3E] rounded-3xl shadow-2xl px-7 pt-8 pb-10 sm:px-10 sm:pt-10 sm:pb-12 border border-slate-200/10 z-10">
        {/* ── Header ── */}
        <div className="flex flex-col items-center mb-7">
          <div className="flex items-center gap-3">
            <svg
              className="w-10 h-10 text-[#0D1B3E]"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14zm-4 6v-7.5l4-2.222"
              />
            </svg>
            <h1 className="text-3xl font-extrabold tracking-tight">AttendSmart</h1>
          </div>
          <p className="text-slate-500 text-sm mt-2 font-medium">Online Attendance System</p>
        </div>

        {/* ── Role Selector Tabs ── */}
        <div
          className="grid grid-cols-3 gap-2 bg-[#F4F7FC] p-1.5 rounded-2xl mb-6 border border-slate-200"
          role="tablist"
          aria-label="Select portal role"
        >
          {(["STUDENT", "LECTURER", "ADMIN"] as Role[]).map((r) => (
            <button
              key={r}
              type="button"
              role="tab"
              aria-selected={role === r}
              id={`role-tab-${r.toLowerCase()}`}
              onClick={() => switchRole(r)}
              className={`py-2.5 text-xs font-bold rounded-xl transition-all duration-200 uppercase tracking-wider cursor-pointer ${
                role === r
                  ? "bg-[#0D1B3E] text-white shadow-md"
                  : "text-slate-600 hover:text-[#0D1B3E] hover:bg-white/60"
              }`}
            >
              {ROLE_CONFIG[r].tabLabel}
            </button>
          ))}
        </div>

        {/* ── Restricted-role notice (LECTURER / ADMIN) ── */}
        {role !== "STUDENT" && roleMeta.noticeTitle && (
          <div className="mb-5 p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-start gap-3">
            <svg
              className="w-5 h-5 text-amber-600 shrink-0 mt-0.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z"
              />
            </svg>
            <div>
              <p className="text-xs font-extrabold text-amber-800 uppercase tracking-wider">
                {roleMeta.noticeTitle}
              </p>
              <p className="text-[11px] text-amber-700 mt-1 leading-relaxed font-medium">
                {roleMeta.noticeBody}
              </p>
            </div>
          </div>
        )}

        {/* ── View toggle (Sign In ↔ Create Account) — STUDENT only, hidden during Forgot / Change Password ── */}
        {role === "STUDENT" && view !== "forgot" && view !== "change-password" && (
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="flex items-center justify-center gap-1 mb-5 bg-[#F4F7FC] p-1 rounded-xl border border-slate-200"
          >
            <button
              type="button"
              role="tab"
              aria-selected={view === "login"}
              id="view-tab-login"
              onClick={() => switchView("login")}
              className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                view === "login"
                  ? "bg-white text-[#0D1B3E] shadow-sm"
                  : "text-slate-500 hover:text-[#0D1B3E]"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "register"}
              id="view-tab-register"
              onClick={() => switchView("register")}
              className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                view === "register"
                  ? "bg-white text-[#0D1B3E] shadow-sm"
                  : "text-slate-500 hover:text-[#0D1B3E]"
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        {/* ── Success / Status banner ── */}
        {successNotice && (
          <div
            role="status"
            className="mb-5 p-3.5 text-xs font-semibold bg-emerald-50 text-emerald-800 rounded-2xl border border-emerald-200 flex items-start gap-2.5"
          >
            <svg
              className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
            </svg>
            <span>{successNotice}</span>
          </div>
        )}

        {/* ── Error banner ── */}
        {error && (
          <div
            role="alert"
            className="mb-5 p-3.5 text-xs font-semibold bg-red-50 text-red-700 rounded-2xl border border-red-200 flex items-start gap-2.5"
          >
            <svg
              className="w-4 h-4 shrink-0 mt-0.5 text-red-600"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
            <span>{error}</span>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════
            LOGIN FORM
            ════════════════════════════════════════════════════════════════════ */}
        {view === "login" && (
          <form id="login-form" onSubmit={handleLogin} className="space-y-4">
            {/* Email */}
            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-2"
              >
                {roleMeta.emailLabel}
              </label>
              <input
                id="login-email"
                type="email"
                placeholder={roleMeta.emailPlaceholder}
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                required
                autoComplete="email"
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-4 py-3.5 text-sm font-semibold text-[#0D1B3E] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0D1B3E] focus:ring-2 focus:ring-[#0D1B3E]/15 transition-all"
              />
            </div>

            {/* Password */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label
                  htmlFor="login-password"
                  className="block text-xs font-bold text-slate-600 uppercase tracking-wider"
                >
                  Password
                </label>
                <button
                  type="button"
                  id="forgot-password-btn"
                  onClick={() => switchView("forgot")}
                  className="text-xs font-bold text-[#0D1B3E] hover:text-blue-700 hover:underline underline-offset-2 transition-colors cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  type={showLoginPassword ? "text" : "password"}
                  placeholder="Enter your password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-4 py-3.5 pr-12 text-sm font-semibold text-[#0D1B3E] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0D1B3E] focus:ring-2 focus:ring-[#0D1B3E]/15 transition-all"
                />
                <button
                  type="button"
                  id="toggle-login-password"
                  onClick={() => setShowLoginPassword((prev) => !prev)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-500 hover:text-[#0D1B3E] hover:bg-slate-200/60 focus:outline-none focus:ring-2 focus:ring-[#0D1B3E]/20 transition-colors cursor-pointer"
                  aria-label={showLoginPassword ? "Hide password" : "Show password"}
                  aria-pressed={showLoginPassword}
                >
                  {renderEyeIcon(showLoginPassword)}
                </button>
              </div>
            </div>

            {/* Submit */}
            <button
              id="login-submit-btn"
              type="submit"
              disabled={loading}
              className="w-full bg-[#0D1B3E] hover:bg-[#1E2D5A] active:scale-[0.98] text-white font-bold py-3.5 rounded-2xl shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer mt-2 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading && biometricState === "idle" ? (
                <svg className="animate-spin h-5 w-5 text-white" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  />
                </svg>
              ) : (
                <span>{roleMeta.submitLabel}</span>
              )}
            </button>
          </form>
        )}

        {/* ════════════════════════════════════════════════════════════════════
            FORCED PASSWORD CHANGE FORM (initial temporary password rotation)
            ════════════════════════════════════════════════════════════════════ */}
        {view === "change-password" && (
          <form id="change-password-form" onSubmit={handleChangePassword} className="space-y-4">
            <div className="bg-sky-50 border border-sky-200 rounded-2xl p-4">
              <h2 className="text-sm font-extrabold text-sky-900">
                Set Your New Password
              </h2>
              <p className="text-xs text-sky-800 mt-1 leading-relaxed">
                You signed in with an initial temporary password. Choose a personal password (at
                least 8 characters) to activate your account and enter the portal.
              </p>
            </div>

            {/* New Password */}
            <div>
              <label
                htmlFor="new-password"
                className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-2"
              >
                New Password
              </label>
              <div className="relative">
                <input
                  id="new-password"
                  type={showNewPassword ? "text" : "password"}
                  placeholder="Minimum 8 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  autoComplete="new-password"
                  className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-4 py-3.5 pr-12 text-sm font-semibold text-[#0D1B3E] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0D1B3E] focus:ring-2 focus:ring-[#0D1B3E]/15 transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-500 hover:text-[#0D1B3E] hover:bg-slate-200/60 cursor-pointer"
                  aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                >
                  {renderEyeIcon(showNewPassword)}
                </button>
              </div>
            </div>

            {/* Confirm New Password */}
            <div>
              <label
                htmlFor="confirm-new-password"
                className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-2"
              >
                Confirm New Password
              </label>
              <div className="relative">
                <input
                  id="confirm-new-password"
                  type={showConfirmNewPassword ? "text" : "password"}
                  placeholder="Re-enter your new password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  required
                  autoComplete="new-password"
                  className={`w-full bg-[#F4F7FC] border rounded-2xl px-4 py-3.5 pr-12 text-sm font-semibold text-[#0D1B3E] placeholder:text-slate-400 focus:outline-none focus:bg-white transition-all ${
                    confirmNewPassword && confirmNewPassword !== newPassword
                      ? "border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-200"
                      : "border-slate-200 focus:border-[#0D1B3E] focus:ring-2 focus:ring-[#0D1B3E]/15"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmNewPassword((prev) => !prev)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-500 hover:text-[#0D1B3E] hover:bg-slate-200/60 cursor-pointer"
                  aria-label={showConfirmNewPassword ? "Hide confirm new password" : "Show confirm new password"}
                >
                  {renderEyeIcon(showConfirmNewPassword)}
                </button>
              </div>
              {confirmNewPassword && confirmNewPassword !== newPassword && (
                <p className="text-[11px] text-red-600 font-semibold mt-1.5 ml-1">
                  Passwords do not match
                </p>
              )}
            </div>

            <button
              id="change-password-submit-btn"
              type="submit"
              disabled={loading || (!!confirmNewPassword && confirmNewPassword !== newPassword)}
              className="w-full bg-[#0D1B3E] hover:bg-[#1E2D5A] active:scale-[0.98] text-white font-bold py-3.5 rounded-2xl shadow-lg transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading ? "Updating Password…" : "Update Password & Continue"}
            </button>

            <button
              type="button"
              onClick={() => {
                localStorage.clear();
                clearCookie("attendsmart_token");
                clearCookie("attendsmart_role");
                clearCookie("attendsmart_must_change_password");
                setPendingCurrentPassword("");
                setNewPassword("");
                setConfirmNewPassword("");
                switchView("login");
              }}
              className="w-full py-2.5 text-xs font-bold text-slate-500 hover:text-[#0D1B3E] transition-colors cursor-pointer"
            >
              Sign out &amp; return to Sign In
            </button>
          </form>
        )}

        {/* ════════════════════════════════════════════════════════════════════
            FORGOT PASSWORD PANEL
            ════════════════════════════════════════════════════════════════════ */}
        {view === "forgot" && (
          <div id="forgot-password-panel" className="space-y-4">
            <div className="bg-[#F4F7FC] border border-slate-200 rounded-2xl p-4">
              <h2 className="text-sm font-extrabold text-[#0D1B3E]">
                Reset {roleMeta.displayName} Password
              </h2>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {role === "STUDENT"
                  ? "Enter the student email linked to your AttendSmart account and we will send password recovery instructions."
                  : `Staff and ${roleMeta.displayName.toLowerCase()} passwords are managed centrally. Enter your institutional email below to request a reset from the system administrator.`}
              </p>
            </div>

            {forgotSubmitted ? (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-2">
                <p className="text-xs font-extrabold text-emerald-800">Recovery Request Recorded</p>
                <p className="text-xs text-emerald-700 leading-relaxed">
                  {role === "STUDENT" ? (
                    <>
                      If an account matches <span className="font-bold">{forgotEmail.trim()}</span>,
                      reset instructions will be sent shortly. For urgent access issues, contact your
                      campus IT helpdesk.
                    </>
                  ) : (
                    <>
                      A password reset assistance request for{" "}
                      <span className="font-bold">{forgotEmail.trim()}</span> has been noted. Please
                      contact your system administrator to issue updated credentials.
                    </>
                  )}
                </p>
              </div>
            ) : (
              <form onSubmit={handleForgotSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="forgot-email"
                    className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-2"
                  >
                    {roleMeta.emailLabel}
                  </label>
                  <input
                    id="forgot-email"
                    type="email"
                    placeholder={roleMeta.emailPlaceholder}
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    required
                    autoComplete="email"
                    className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-4 py-3.5 text-sm font-semibold text-[#0D1B3E] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0D1B3E] focus:ring-2 focus:ring-[#0D1B3E]/15 transition-all"
                  />
                </div>

                <button
                  type="submit"
                  id="forgot-submit-btn"
                  className="w-full bg-[#0D1B3E] hover:bg-[#1E2D5A] active:scale-[0.98] text-white font-bold py-3.5 rounded-2xl shadow-lg transition-all cursor-pointer"
                >
                  {role === "STUDENT" ? "Send Reset Instructions" : "Request Admin Reset"}
                </button>
              </form>
            )}

            <button
              type="button"
              id="back-to-login-btn"
              onClick={() => switchView("login")}
              className="w-full py-2.5 text-xs font-bold text-slate-600 hover:text-[#0D1B3E] transition-colors cursor-pointer flex items-center justify-center gap-1.5"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
              </svg>
              Back to Sign In
            </button>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════
            REGISTER FORM (STUDENT only — strictly Batch 2024)
            ════════════════════════════════════════════════════════════════════ */}
        {view === "register" && role === "STUDENT" && (
          <form id="register-form" onSubmit={handleRegister} className="space-y-4">
            {/* Mock Biometric / Autofill Batch 2024 ID Helper */}
            <div className="bg-[#F4F7FC] border border-slate-200 rounded-2xl p-3.5 flex items-center justify-between gap-2.5">
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold text-[#0D1B3E] uppercase tracking-wider">
                  Batch 2024 ID Autofill
                </p>
                <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                  Cycle through valid Batch 2024 student IDs or enter yours manually below.
                </p>
              </div>
              <button
                id="reg-autofill-id-btn"
                type="button"
                onClick={handleRegisterAutofillId}
                disabled={loading}
                className="shrink-0 bg-white hover:bg-slate-100 border border-slate-300 text-[#0D1B3E] text-[11px] font-extrabold px-3 py-2 rounded-xl shadow-xs cursor-pointer transition-colors"
              >
                Autofill ID ↻
              </button>
            </div>

            {/* University ID (Batch 2024 Strictly Enforced) */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label
                  htmlFor="reg-university-id"
                  className="block text-xs font-bold text-slate-600 uppercase tracking-wider"
                >
                  University ID (Batch 2024)
                </label>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200">
                  Batch 2024 Locked
                </span>
              </div>
              <input
                id="reg-university-id"
                type="text"
                placeholder="e.g. 20240040015"
                value={regUniversityId}
                onChange={(e) => setRegUniversityId(e.target.value)}
                required
                className={`w-full bg-[#F4F7FC] border rounded-2xl px-4 py-3.5 text-sm font-mono font-bold text-[#0D1B3E] placeholder:text-slate-400 focus:outline-none focus:bg-white transition-all ${
                  regUniversityIdError
                    ? "border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-200"
                    : regUniversityId.trim()
                    ? "border-emerald-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200"
                    : "border-slate-200 focus:border-[#0D1B3E] focus:ring-2 focus:ring-[#0D1B3E]/15"
                }`}
              />
              {regUniversityIdError ? (
                <p id="reg-university-id-error" className="text-[11px] text-red-600 font-semibold mt-1.5 ml-1">
                  {regUniversityIdError}
                </p>
              ) : regUniversityId.trim() ? (
                <p className="text-[11px] text-emerald-700 font-semibold mt-1.5 ml-1">
                  ✓ Valid Batch 2024 University ID — Batch locked to 2024 (TI24*)
                </p>
              ) : (
                <p className="text-[11px] text-slate-500 font-medium mt-1.5 ml-1">
                  Must start with <strong>2024</strong> (e.g. <span className="font-mono">20240040015</span>). Non-2024 batch IDs are rejected.
                </p>
              )}
            </div>

            {/* Full Name */}
            <div>
              <label
                htmlFor="reg-name"
                className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-2"
              >
                Full Name
              </label>
              <input
                id="reg-name"
                type="text"
                placeholder="e.g. Nabila Azzahra"
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                required
                autoComplete="name"
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-4 py-3.5 text-sm font-semibold text-[#0D1B3E] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0D1B3E] focus:ring-2 focus:ring-[#0D1B3E]/15 transition-all"
              />
            </div>

            {/* Email */}
            <div>
              <label
                htmlFor="reg-email"
                className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-2"
              >
                Student Email
              </label>
              <input
                id="reg-email"
                type="email"
                placeholder="name@nusaputra.ac.id"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                required
                autoComplete="email"
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-4 py-3.5 text-sm font-semibold text-[#0D1B3E] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0D1B3E] focus:ring-2 focus:ring-[#0D1B3E]/15 transition-all"
              />
            </div>

            {/* Class Cohort (Batch 2024 TI24* strictly locked) */}
            <div>
              <label
                htmlFor="reg-class-code"
                className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-2"
              >
                TI Class Cohort (Batch 2024 Only)
              </label>
              <select
                id="reg-class-code"
                value={regClassCode}
                onChange={(e) => setRegClassCode(e.target.value)}
                required
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-4 py-3.5 text-sm font-semibold text-[#0D1B3E] focus:outline-none focus:bg-white focus:border-[#0D1B3E] focus:ring-2 focus:ring-[#0D1B3E]/15 transition-all cursor-pointer"
              >
                {SUPPORTED_CLASS_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 font-medium mt-1.5 ml-1">
                Locked to <strong>Batch 2024 (TI24*)</strong> · Ongoing term: <strong>2026/2027 Gasal (Semester 5)</strong>.
              </p>
            </div>

            {/* Password */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label
                  htmlFor="reg-password"
                  className="block text-xs font-bold text-slate-600 uppercase tracking-wider"
                >
                  Password
                </label>
                <span
                  className={`text-[10px] font-bold ${
                    regPassword.length >= 8 ? "text-emerald-600" : "text-slate-400"
                  }`}
                >
                  {regPassword.length >= 8 ? "✓ 8+ characters" : "Minimum 8 characters"}
                </span>
              </div>
              <div className="relative">
                <input
                  id="reg-password"
                  type={showRegPassword ? "text" : "password"}
                  placeholder="Minimum 8 characters"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  className={`w-full bg-[#F4F7FC] border rounded-2xl px-4 py-3.5 pr-12 text-sm font-semibold text-[#0D1B3E] placeholder:text-slate-400 focus:outline-none focus:bg-white transition-all ${
                    regPassword.length > 0 && regPassword.length < 8
                      ? "border-amber-400 focus:border-amber-500 focus:ring-2 focus:ring-amber-200"
                      : "border-slate-200 focus:border-[#0D1B3E] focus:ring-2 focus:ring-[#0D1B3E]/15"
                  }`}
                />
                <button
                  type="button"
                  id="toggle-reg-password"
                  onClick={() => setShowRegPassword((prev) => !prev)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-500 hover:text-[#0D1B3E] hover:bg-slate-200/60 focus:outline-none focus:ring-2 focus:ring-[#0D1B3E]/20 transition-colors cursor-pointer"
                  aria-label={showRegPassword ? "Hide password" : "Show password"}
                  aria-pressed={showRegPassword}
                >
                  {renderEyeIcon(showRegPassword)}
                </button>
              </div>
              {regPassword.length > 0 && regPassword.length < 8 && (
                <p className="text-[11px] text-amber-700 font-semibold mt-1.5 ml-1">
                  Password must be at least 8 characters ({8 - regPassword.length} more needed).
                </p>
              )}
            </div>

            {/* Confirm Password */}
            <div>
              <label
                htmlFor="reg-confirm"
                className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-2"
              >
                Confirm Password
              </label>
              <div className="relative">
                <input
                  id="reg-confirm"
                  type={showRegConfirm ? "text" : "password"}
                  placeholder="Re-enter your password"
                  value={regConfirm}
                  onChange={(e) => setRegConfirm(e.target.value)}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  className={`w-full bg-[#F4F7FC] border rounded-2xl px-4 py-3.5 pr-12 text-sm font-semibold text-[#0D1B3E] placeholder:text-slate-400 focus:outline-none focus:bg-white transition-all ${
                    regConfirm && regConfirm !== regPassword
                      ? "border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-200"
                      : regConfirm && regConfirm === regPassword && regPassword.length >= 8
                      ? "border-emerald-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200"
                      : "border-slate-200 focus:border-[#0D1B3E] focus:ring-2 focus:ring-[#0D1B3E]/15"
                  }`}
                />
                <button
                  type="button"
                  id="toggle-reg-confirm"
                  onClick={() => setShowRegConfirm((prev) => !prev)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-500 hover:text-[#0D1B3E] hover:bg-slate-200/60 focus:outline-none focus:ring-2 focus:ring-[#0D1B3E]/20 transition-colors cursor-pointer"
                  aria-label={showRegConfirm ? "Hide confirm password" : "Show confirm password"}
                  aria-pressed={showRegConfirm}
                >
                  {renderEyeIcon(showRegConfirm)}
                </button>
              </div>
              {regConfirm && regConfirm !== regPassword && (
                <p className="text-[11px] text-red-600 font-semibold mt-1.5 ml-1">
                  Passwords do not match
                </p>
              )}
              {regConfirm && regConfirm === regPassword && regPassword.length >= 8 && (
                <p className="text-[11px] text-emerald-700 font-semibold mt-1.5 ml-1">
                  ✓ Passwords match
                </p>
              )}
            </div>

            {/* Student-only notice */}
            <div className="flex items-start gap-2.5 bg-sky-50 border border-sky-200 rounded-xl px-4 py-3">
              <svg
                className="w-4 h-4 text-sky-600 shrink-0 mt-0.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z"
                />
              </svg>
              <p className="text-[11px] text-sky-800 font-semibold leading-relaxed">
                Self-registration creates a <strong>Batch 2024 Student</strong> account and stores your password securely hashed. Lecturer and Administrator accounts are provisioned by the admin only.
              </p>
            </div>

            {/* Submit */}
            <button
              id="register-submit-btn"
              type="submit"
              disabled={
                loading ||
                !!regUniversityIdError ||
                (regPassword.length > 0 && regPassword.length < 8) ||
                (!!regConfirm && regConfirm !== regPassword)
              }
              className="w-full bg-[#0D1B3E] hover:bg-[#1E2D5A] active:scale-[0.98] text-white font-bold py-3.5 rounded-2xl shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer mt-2 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading ? (
                <svg className="animate-spin h-5 w-5 text-white" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  />
                </svg>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M19 7.5v3m0 0v3m0-3h3m-3 0h-3m-2.25-4.125a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zM4 19.235v-.11a6.375 6.375 0 0112.75 0v.109A12.318 12.318 0 0110.374 21c-2.331 0-4.512-.645-6.374-1.766z"
                    />
                  </svg>
                  <span>Register Batch 2024 Account</span>
                </>
              )}
            </button>
          </form>
        )}

        {/* ── Divider + Multi-Student Batch 2024 Biometric / Autofill ID (STUDENT login view) ── */}
        {view === "login" && role === "STUDENT" && (
          <div className="mt-1 space-y-3">
            <div className="relative flex py-4 items-center">
              <div className="flex-grow border-t border-slate-200" />
              <span className="flex-shrink mx-4 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                Batch 2024 Quick Autofill
              </span>
              <div className="flex-grow border-t border-slate-200" />
            </div>

            {/* Select or cycle through any available Batch 2024 student */}
            <div className="flex items-center gap-2">
              <select
                id="biometric-student-select"
                aria-label="Select Batch 2024 student to autofill"
                value={selectedStudentIdx}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  setSelectedStudentIdx(idx);
                  const chosen = batch2024Students[idx];
                  if (chosen) {
                    setLoginEmail(chosen.email);
                    setLoginPassword(chosen.demoSeeded ? DEFAULT_DEMO_STUDENT_PASSWORD : "");
                  }
                }}
                className="flex-1 min-w-0 bg-[#F4F7FC] border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-[#0D1B3E] focus:outline-none focus:border-[#0D1B3E] cursor-pointer"
              >
                {batch2024Students.map((st, idx) => (
                  <option key={st.universityId} value={idx}>
                    {st.universityId} · {st.name} ({st.classCode})
                  </option>
                ))}
              </select>
              <button
                id="cycle-student-autofill-btn"
                type="button"
                onClick={handleCycleAutofillStudent}
                disabled={loading || batch2024Students.length <= 1}
                title="Cycle to next Batch 2024 student"
                className="shrink-0 px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0D1B3E] text-xs font-bold border border-slate-200 cursor-pointer disabled:opacity-50"
              >
                Next ↻
              </button>
            </div>

            <button
              id="biometric-mock-btn"
              type="button"
              onClick={handleBiometricMock}
              disabled={loading}
              className={`w-full border font-bold py-3.5 px-4 rounded-2xl transition-all flex items-center justify-center gap-3 cursor-pointer disabled:cursor-not-allowed ${
                biometricState === "verified"
                  ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                  : biometricState === "scanning"
                  ? "bg-sky-50 border-sky-300 text-sky-900"
                  : "bg-[#F4F7FC] hover:bg-[#E8EEF8] border-slate-200 text-[#0D1B3E] disabled:opacity-60"
              }`}
            >
              {biometricState === "verified" ? (
                <svg className="w-5 h-5 text-emerald-600 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
              ) : (
                <svg
                  className={`w-5 h-5 shrink-0 ${
                    biometricState === "scanning"
                      ? "text-sky-600 animate-pulse"
                      : "text-[#0D1B3E]"
                  }`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 11c0 3.517-1.009 6.799-2.753 9.571m-3.44-2.04l.054-.09A13.916 13.916 0 009 11a5.006 5.006 0 00-5-5v-.139c0-2.668 1.626-5.029 4.094-6.061A12.01 12.01 0 0112 2c2.97 0 5.663 1.077 7.747 2.859M19.5 16.5c.39.996.61 2.072.61 3.2 0 .341-.013.678-.039 1.01m-1.74-5.3a13.918 13.918 0 00-3.593-5.263M12 11c0-1.8 1.056-3.36 2.5-4.062M12 11v3.11m-3.44-5.15C9.288 8.01 10.5 7 12 7c1.07 0 2.02.564 2.5 1.414"
                  />
                </svg>
              )}
              <span className="text-xs uppercase tracking-wider">
                {biometricState === "scanning"
                  ? "Scanning Biometric ID…"
                  : biometricState === "verified"
                  ? activeAutofillStudent.demoSeeded
                    ? "Biometric Verified — Signing In…"
                    : "ID Autofilled — Enter Password"
                  : `Mock Biometric / Autofill ID (${activeAutofillStudent.classCode})`}
              </span>
            </button>

            <p className="text-center text-[11px] text-slate-500 font-medium">
              Selected:{" "}
              <span className="font-mono text-slate-700 font-bold">
                {activeAutofillStudent.universityId}
              </span>{" "}
              ·{" "}
              <span className="font-mono text-slate-700 font-semibold">
                {activeAutofillStudent.email}
              </span>
              {activeAutofillStudent.demoSeeded
                ? " (demo pw: password)"
                : " (uses personal password)"}
            </p>
          </div>
        )}

        {/* ── Security footer ── */}
        <div className="mt-7 pt-5 border-t border-slate-100 text-center text-[11px] text-slate-500 font-medium">
          <p className="font-semibold text-slate-600">Secure Connection Active</p>
          <p className="mt-1 leading-relaxed text-slate-400">
            All authentication attempts are logged. Multi-Factor Identity (QR + GPS + Biometrics) is
            enforced.
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center min-h-screen bg-[#0D1B3E] text-white text-sm font-semibold">
          Loading AttendSmart…
        </div>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}
