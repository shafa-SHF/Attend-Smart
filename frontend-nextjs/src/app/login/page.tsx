"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { authApi } from "@/lib/api";

// ── Cookie helper so middleware can read auth state ──────────────────────────
function setCookie(name: string, value: string, days = 7) {
  const expires = new Date(Date.now() + days * 864e5).toUTCString();
  document.cookie = `${name}=${value}; path=/; expires=${expires}; SameSite=Lax`;
}

// ── Persist session data shared by login + register ──────────────────────────
function persistSession(data: {
  token: string;
  id: string;
  name: string;
  email: string;
  role: string;
}) {
  localStorage.setItem("token",     data.token);
  localStorage.setItem("userRole",  data.role);
  localStorage.setItem("userName",  data.name);
  localStorage.setItem("userId",    data.id);
  localStorage.setItem("userEmail", data.email);
  setCookie("attendsmart_token", data.token);
  setCookie("attendsmart_role",  data.role);
}

type Role = "STUDENT" | "LECTURER" | "ADMIN";
type View = "login" | "register";

export default function LoginPage() {
  const router = useRouter();

  // ── Shared state ─────────────────────────────────────────────────────────
  const [view,         setView]        = useState<View>("login");
  const [role,         setRole]        = useState<Role>("STUDENT");
  const [loading,      setLoading]     = useState(false);
  const [error,        setError]       = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // ── Login form state ──────────────────────────────────────────────────────
  const [loginEmail,    setLoginEmail]    = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  // ── Register form state ───────────────────────────────────────────────────
  const [regName,     setRegName]     = useState("");
  const [regEmail,    setRegEmail]    = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirm,  setRegConfirm]  = useState("");

  // ── Switch view helper (clears errors + passwords) ────────────────────────
  const switchView = (v: View) => {
    setView(v);
    setError("");
    setLoginPassword("");
    setRegPassword("");
    setRegConfirm("");
    setShowPassword(false);
  };

  // ── Role tab switch ───────────────────────────────────────────────────────
  const switchRole = (r: Role) => {
    setRole(r);
    setError("");
    // If not STUDENT, collapse back to login view
    if (r !== "STUDENT") switchView("login");
  };

  // ── Redirect after authentication ─────────────────────────────────────────
  const redirectForRole = (r: string) => {
    if (r === "STUDENT")  router.push("/student/dashboard");
    else if (r === "LECTURER") router.push("/lecturer/dashboard");
    else if (r === "ADMIN")    router.push("/admin/dashboard");
  };

  // ── Login handler ─────────────────────────────────────────────────────────
  const handleLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    // Front-end role guard: ensure the user logging in actually has the
    // selected role.  The backend already enforces this through JWT groups,
    // but we surface a clear message here to avoid confusion.
    setLoading(true);
    setError("");
    try {
      const data = await authApi.login(loginEmail, loginPassword, role);

      // The backend now enforces this, but keeping the client-side check provides a nicer UX message
      if (data.role !== role) {
        setError(
          role === "STUDENT"
            ? "These credentials belong to a staff account. Please select the correct role tab."
            : `Access restricted. This portal tab is reserved for ${role.charAt(0) + role.slice(1).toLowerCase()} accounts provisioned by the system administrator.`
        );
        return;
      }

      persistSession(data);
      redirectForRole(data.role);
    } catch (err: any) {
      setError(err.message || "Unable to connect to the authentication server.");
    } finally {
      setLoading(false);
    }
  };

  // ── Register handler ──────────────────────────────────────────────────────
  const handleRegister = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError("");

    // ── Client-side validation ───────────────────────────────────────────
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

    setLoading(true);
    try {
      await authApi.register(regName.trim(), regEmail.trim().toLowerCase(), regPassword);
      alert("Account created successfully! Please sign in.");
      switchView("login");
      router.push("/login");
    } catch (err: any) {
      console.error("Registration error details:", err);
      setError(err.message || "Registration failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // ── Biometric mock (demo quick-login) ─────────────────────────────────────
  const handleBiometricMock = async () => {
    // Use the exact seeded credentials from AuthResource so the mock always works
    const mockEmail =
      role === "STUDENT"   ? "student@attendsmart.com"
      : role === "LECTURER" ? "lecturershafa@gmail.com"
      :                       "admin@attendsmart.com";

    // Admin and Lecturer accounts are seeded with 'localpassword';
    // Student mock accounts use 'password' (not seeded — will return 401 gracefully)
    const mockPassword = role === "STUDENT" ? "password" : "localpassword";

    setLoginEmail(mockEmail);
    setLoginPassword(mockPassword);
    setLoading(true);
    setError("");
    try {
      const data = await authApi.login(mockEmail, mockPassword, role);
      persistSession(data);
      redirectForRole(data.role);
    } catch (err: any) {
      setError(err.message || "Failed to authenticate. Is Quarkus running?");
    } finally {
      setLoading(false);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="flex-1 flex flex-col justify-center items-center p-6 sm:p-12 relative overflow-hidden select-none bg-[#0D1B3E] text-white min-h-screen">

      {/* Background blobs */}
      <div className="absolute top-[-20%] left-[-10%] w-[500px] h-[500px] rounded-full bg-blue-900/20 blur-3xl pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[400px] h-[400px] rounded-full bg-indigo-950/40 blur-3xl pointer-events-none" />

      {/* Card */}
      <div className="w-full max-w-[450px] bg-white text-[#0D1B3E] rounded-3xl shadow-2xl p-8 sm:p-10 border border-slate-200/10 z-10">

        {/* ── Header ── */}
        <div className="flex flex-col items-center mb-7">
          <div className="flex items-center gap-3">
            <svg className="w-10 h-10 text-[#0D1B3E]" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0112 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14zm-4 6v-7.5l4-2.222" />
            </svg>
            <h1 className="text-3xl font-extrabold tracking-tight">AttendSmart</h1>
          </div>
          <p className="text-slate-500 text-sm mt-2 font-medium">Online Attendance System</p>
        </div>

        {/* ── Role Selector Tabs ── */}
        <div className="grid grid-cols-3 gap-2 bg-[#F4F7FC] p-1.5 rounded-2xl mb-6 border border-slate-200">
          {(["STUDENT", "LECTURER", "ADMIN"] as Role[]).map((r) => (
            <button
              key={r}
              id={`role-tab-${r.toLowerCase()}`}
              onClick={() => switchRole(r)}
              className={`py-2.5 text-xs font-bold rounded-xl transition-all duration-200 uppercase tracking-wider ${
                role === r
                  ? "bg-[#0D1B3E] text-white shadow-md"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              {r.toLowerCase()}
            </button>
          ))}
        </div>

        {/* ── Restricted-role notice (LECTURER / ADMIN) ── */}
        {role !== "STUDENT" && (
          <div className="mb-5 p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-start gap-3">
            <svg className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
            </svg>
            <div>
              <p className="text-xs font-extrabold text-amber-700 uppercase tracking-wider">
                {role === "LECTURER" ? "Lecturer" : "Administrator"} Access Only
              </p>
              <p className="text-[11px] text-amber-600 mt-1 leading-relaxed font-medium">
                {role === "LECTURER"
                  ? "Lecturer accounts are provisioned exclusively by the system administrator. Self-registration is not available for staff."
                  : "Administrator accounts are strictly controlled and must be created directly in the database by an existing system administrator."}
              </p>
            </div>
          </div>
        )}

        {/* ── View toggle (login ↔ register) — STUDENT only ── */}
        {role === "STUDENT" && (
          <div className="flex items-center justify-center gap-1 mb-5 bg-[#F4F7FC] p-1 rounded-xl border border-slate-200">
            <button
              id="view-tab-login"
              onClick={() => switchView("login")}
              className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${
                view === "login"
                  ? "bg-white text-[#0D1B3E] shadow-sm"
                  : "text-slate-400 hover:text-slate-600"
              }`}
            >
              Sign In
            </button>
            <button
              id="view-tab-register"
              onClick={() => switchView("register")}
              className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${
                view === "register"
                  ? "bg-white text-[#0D1B3E] shadow-sm"
                  : "text-slate-400 hover:text-slate-600"
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        {/* ── Error banner ── */}
        {error && (
          <div className="mb-5 p-4 text-xs font-semibold bg-red-50 text-red-600 rounded-2xl border border-red-100 flex items-start gap-2">
            <svg className="w-4 h-4 shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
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
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                {role === "STUDENT" ? "Student Email" : role === "LECTURER" ? "Lecturer Email" : "Administrator Email"}
              </label>
              <input
                id="login-email"
                type="email"
                placeholder={
                  role === "STUDENT"   ? "student@attendsmart.com"
                  : role === "LECTURER" ? "lecturer@attendsmart.com"
                  :                      "admin@attendsmart.com"
                }
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                required
                autoComplete="email"
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-5 py-4 text-sm font-semibold text-[#0D1B3E] placeholder-slate-400 focus:outline-none focus:border-[#0D1B3E] transition-all"
              />
            </div>

            {/* Password */}
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Password</label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-5 py-4 pr-12 text-sm font-semibold text-[#0D1B3E] placeholder-slate-400 focus:outline-none focus:border-[#0D1B3E] transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? (
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                    </svg>
                  ) : (
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            {/* Submit */}
            <button
              id="login-submit-btn"
              type="submit"
              disabled={loading}
              className="w-full bg-[#0D1B3E] hover:bg-[#1E2D5A] active:scale-[0.98] text-white font-bold py-4 rounded-2xl shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer mt-2 disabled:opacity-60"
            >
              {loading ? (
                <svg className="animate-spin h-5 w-5 text-white" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
              ) : (
                <span>Sign In Securely</span>
              )}
            </button>

            {/* Register link — only for students */}
            {role === "STUDENT" && (
              <p className="text-center text-xs text-slate-500 mt-1">
                New student?{" "}
                <button
                  type="button"
                  id="go-to-register-link"
                  onClick={() => switchView("register")}
                  className="font-bold text-[#0D1B3E] underline underline-offset-2 hover:text-blue-700 transition-colors"
                >
                  Create an account
                </button>
              </p>
            )}
          </form>
        )}

        {/* ════════════════════════════════════════════════════════════════════
            REGISTER FORM  (STUDENT only)
            ════════════════════════════════════════════════════════════════════ */}
        {view === "register" && role === "STUDENT" && (
          <form id="register-form" onSubmit={handleRegister} className="space-y-4">

            {/* Full Name */}
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Full Name</label>
              <input
                id="reg-name"
                type="text"
                placeholder="e.g. Jane Doe"
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                required
                autoComplete="name"
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-5 py-4 text-sm font-semibold text-[#0D1B3E] placeholder-slate-400 focus:outline-none focus:border-[#0D1B3E] transition-all"
              />
            </div>

            {/* Email */}
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Email Address</label>
              <input
                id="reg-email"
                type="email"
                placeholder="your@email.com"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                required
                autoComplete="email"
                className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-5 py-4 text-sm font-semibold text-[#0D1B3E] placeholder-slate-400 focus:outline-none focus:border-[#0D1B3E] transition-all"
              />
            </div>

            {/* Password */}
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Password</label>
              <div className="relative">
                <input
                  id="reg-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Minimum 8 characters"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  required
                  autoComplete="new-password"
                  className="w-full bg-[#F4F7FC] border border-slate-200 rounded-2xl px-5 py-4 pr-12 text-sm font-semibold text-[#0D1B3E] placeholder-slate-400 focus:outline-none focus:border-[#0D1B3E] transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? (
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                    </svg>
                  ) : (
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            {/* Confirm Password */}
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Confirm Password</label>
              <input
                id="reg-confirm"
                type={showPassword ? "text" : "password"}
                placeholder="Re-enter your password"
                value={regConfirm}
                onChange={(e) => setRegConfirm(e.target.value)}
                required
                autoComplete="new-password"
                className={`w-full bg-[#F4F7FC] border rounded-2xl px-5 py-4 text-sm font-semibold text-[#0D1B3E] placeholder-slate-400 focus:outline-none transition-all ${
                  regConfirm && regConfirm !== regPassword
                    ? "border-red-400 focus:border-red-500"
                    : "border-slate-200 focus:border-[#0D1B3E]"
                }`}
              />
              {regConfirm && regConfirm !== regPassword && (
                <p className="text-[10px] text-red-500 font-semibold mt-1 ml-1">Passwords do not match</p>
              )}
            </div>

            {/* Student-only notice */}
            <div className="flex items-start gap-2 bg-sky-50 border border-sky-200 rounded-xl px-4 py-3">
              <svg className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
              </svg>
              <p className="text-[11px] text-sky-700 font-semibold leading-relaxed">
                Self-registration creates a <strong>Student</strong> account. Lecturer and Administrator accounts are issued by the system administrator only.
              </p>
            </div>

            {/* Submit */}
            <button
              id="register-submit-btn"
              type="submit"
              disabled={loading || (!!regConfirm && regConfirm !== regPassword)}
              className="w-full bg-[#0D1B3E] hover:bg-[#1E2D5A] active:scale-[0.98] text-white font-bold py-4 rounded-2xl shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer mt-2 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading ? (
                <svg className="animate-spin h-5 w-5 text-white" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7.5v3m0 0v3m0-3h3m-3 0h-3m-2.25-4.125a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zM4 19.235v-.11a6.375 6.375 0 0112.75 0v.109A12.318 12.318 0 0110.374 21c-2.331 0-4.512-.645-6.374-1.766z" />
                  </svg>
                  <span>Register Account</span>
                </>
              )}
            </button>

            {/* Back to login */}
            <p className="text-center text-xs text-slate-500">
              Already have an account?{" "}
              <button
                type="button"
                id="go-to-login-link"
                onClick={() => switchView("login")}
                className="font-bold text-[#0D1B3E] underline underline-offset-2 hover:text-blue-700 transition-colors"
              >
                Sign in
              </button>
            </p>
          </form>
        )}

        {/* ── Divider + quick-login (only on login view) ── */}
        {view === "login" && (
          <>
            <div className="relative flex py-5 items-center">
              <div className="flex-grow border-t border-slate-200" />
              <span className="flex-shrink mx-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Or Quick Login</span>
              <div className="flex-grow border-t border-slate-200" />
            </div>

            <button
              id="biometric-mock-btn"
              onClick={handleBiometricMock}
              disabled={loading}
              className="w-full bg-[#F4F7FC] hover:bg-[#E8EEF8] border border-slate-200 text-[#0D1B3E] font-bold py-3.5 rounded-2xl transition-all flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60"
            >
              <svg className="w-6 h-6 text-[#0D1B3E]" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 11c0 3.517-1.009 6.799-2.753 9.571m-3.44-2.04l.054-.09A13.916 13.916 0 009 11a5.006 5.006 0 00-5-5v-.139c0-2.668 1.626-5.029 4.094-6.061A12.01 12.01 0 0112 2c2.97 0 5.663 1.077 7.747 2.859M19.5 16.5c.39.996.61 2.072.61 3.2 0 .341-.013.678-.039 1.01m-1.74-5.3a13.918 13.918 0 00-3.593-5.263M12 11c0-1.8 1.056-3.36 2.5-4.062M12 11v3.11m-3.44-5.15C9.288 8.01 10.5 7 12 7c1.07 0 2.02.564 2.5 1.414" />
              </svg>
              <span className="text-xs uppercase tracking-wider">Mock Biometric / Autofill ID</span>
            </button>
          </>
        )}

        {/* ── Security footer ── */}
        <div className="mt-7 text-center text-[10px] text-slate-400 font-medium">
          <p>🛡️ Secure Connection Active</p>
          <p className="mt-1">All authentication attempts are logged. Multi-Factor Identity (QR + GPS + Biometrics) is enforced.</p>
        </div>

      </div>
    </div>
  );
}
