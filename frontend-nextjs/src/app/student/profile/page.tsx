"use client";

import { useEffect, useState } from "react";
import Header from "@/components/Header";
import { usersApi } from "@/lib/api";
import {
  ACTIVE_ACADEMIC_PERIOD,
  NEXT_QUEUED_PERIOD,
  computeSemesterForPeriod,
  parseClassDetails,
} from "@/lib/classCohorts";

export default function StudentProfilePage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [universityId, setUniversityId] = useState("");
  const [role, setRole] = useState("");
  const [id, setId] = useState("");
  const [classCode, setClassCode] = useState<string>("");
  const [batchYear, setBatchYear] = useState<number | null>(null);
  const [currentSemester, setCurrentSemester] = useState<number | null>(null);
  const [activePeriod, setActivePeriod] = useState<string>(ACTIVE_ACADEMIC_PERIOD);
  const [nextQueuedPeriod, setNextQueuedPeriod] = useState<string>(NEXT_QUEUED_PERIOD);
  const [nextQueuedSemester, setNextQueuedSemester] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const profile = await usersApi.me();
        setName(profile.name);
        setEmail(profile.email);
        setUniversityId(profile.universityId || "");
        setRole(profile.role);
        setId(profile.id);
        setClassCode(profile.classCode || "");
        setBatchYear(profile.batchYear ?? null);
        setCurrentSemester(profile.currentSemester ?? null);
        if (profile.activeAcademicPeriod) {
          setActivePeriod(profile.activeAcademicPeriod);
        }
        if (profile.nextQueuedPeriod) {
          setNextQueuedPeriod(profile.nextQueuedPeriod);
        }
        setNextQueuedSemester(profile.nextQueuedSemester ?? null);
        if (profile.classCode) {
          localStorage.setItem("userClassCode", profile.classCode);
        }
      } catch {
        setName(localStorage.getItem("userName") || "Student");
        setEmail(localStorage.getItem("userEmail") || "");
        setRole(localStorage.getItem("userRole") || "STUDENT");
        setId(localStorage.getItem("userId") || "");
        setClassCode(localStorage.getItem("userClassCode") || "");
        setError("Could not load live profile — showing cached data.");
      } finally {
        setLoading(false);
      }
    };
    fetchProfile();
  }, []);

  const parsed = parseClassDetails(classCode, activePeriod);
  const resolvedBatchYear = batchYear ?? parsed?.batchYear ?? null;
  const resolvedSemester = currentSemester ?? parsed?.semester ?? null;
  const resolvedNextSemester =
    nextQueuedSemester ?? computeSemesterForPeriod(classCode, nextQueuedPeriod);

  const initials = name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="flex-1 flex flex-col select-none">
      <Header />

      <main className="flex-1 p-6 sm:p-8 max-w-[550px] w-full mx-auto space-y-6">
        <div>
          <h2 className="text-2xl font-extrabold text-[#0D1B3E]">My Profile</h2>
          <p className="text-slate-500 text-xs font-semibold mt-1">
            Your read-only account details, batch year, and current semester assignment.
          </p>
        </div>

        {error && (
          <div className="p-3 text-xs font-semibold bg-amber-50 text-amber-700 rounded-xl border border-amber-100 flex items-center gap-2">
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            {error}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-20">
            <svg className="animate-spin h-8 w-8 text-[#0D1B3E]" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
            </svg>
          </div>
        ) : (
          <>
            {/* Avatar Card */}
            <div className="bg-[#0D1B3E] rounded-3xl p-6 text-white flex items-center gap-5 shadow-lg relative overflow-hidden">
              <div className="absolute right-[-5%] top-[-20%] w-32 h-32 rounded-full bg-blue-800/20 blur-2xl pointer-events-none" />
              <div className="w-16 h-16 rounded-full bg-white/10 border-2 border-white/20 flex items-center justify-center text-xl font-black shrink-0">
                {initials}
              </div>
              <div className="min-w-0">
                <p className="text-lg font-extrabold truncate">{name}</p>
                <p className="text-xs text-slate-300 truncate">{email}</p>
                <div className="flex items-center gap-2 mt-2 flex-wrap">
                  <span className="inline-block px-3 py-1 rounded-full text-[9px] font-bold uppercase tracking-widest bg-white/10 border border-white/10">
                    {role}
                  </span>
                  {classCode && (
                    <span className="inline-block px-3 py-1 rounded-full text-[9px] font-extrabold uppercase tracking-widest bg-sky-400/20 text-sky-200 border border-sky-400/30">
                      {classCode}
                    </span>
                  )}
                  {resolvedBatchYear && (
                    <span className="inline-block px-3 py-1 rounded-full text-[9px] font-extrabold uppercase tracking-widest bg-indigo-400/20 text-indigo-200 border border-indigo-400/30">
                      Batch {resolvedBatchYear}
                    </span>
                  )}
                  {resolvedSemester && (
                    <span className="inline-block px-3 py-1 rounded-full text-[9px] font-extrabold uppercase tracking-widest bg-emerald-400/20 text-emerald-200 border border-emerald-400/30">
                      Semester {resolvedSemester}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Read-only Info Cards */}
            <div className="space-y-3">
              {[
                { label: "Full Name", value: name },
                { label: "University ID (Batch 2024)", value: universityId || "—" },
                { label: "Email", value: email },
                {
                  label: "Assigned Class",
                  value: parsed
                    ? `${parsed.code} · ${parsed.programName} (Section ${parsed.section})`
                    : classCode || "Not assigned",
                },
                {
                  label: "Batch Year",
                  value: resolvedBatchYear ? `Batch ${resolvedBatchYear}` : "—",
                },
                {
                  label: "Current Semester (Ongoing)",
                  value: resolvedSemester
                    ? `Semester ${resolvedSemester} · ${activePeriod} (Odd)`
                    : `${activePeriod} (Odd)`,
                },
                {
                  label: "Queued After Gasal",
                  value: resolvedNextSemester
                    ? `Semester ${resolvedNextSemester} · ${nextQueuedPeriod} (Even)`
                    : `${nextQueuedPeriod} (Even)`,
                },
                { label: "Role", value: role },
                { label: "Account ID", value: id },
              ].map((item) => (
                <div
                  key={item.label}
                  className="bg-white border border-slate-200 rounded-2xl px-5 py-4 flex items-center justify-between shadow-sm gap-3"
                >
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest shrink-0">
                    {item.label}
                  </span>
                  <span className="text-xs font-bold text-[#0D1B3E] text-right truncate">
                    {item.value || "—"}
                  </span>
                </div>
              ))}
            </div>

            {/* Admin-Managed Cohort Notice (Read-only) */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex items-start gap-3">
              <svg
                className="w-4 h-4 text-slate-500 shrink-0 mt-0.5"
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
              <p className="text-[11px] text-slate-600 font-medium leading-relaxed">
                Your class cohort and semester assignment are <strong>read-only</strong>. If your
                class needs to be changed for the current active term (<strong>{activePeriod}</strong>),
                please contact a system administrator. Historical classes and attendance records
                cannot be altered retroactively.
              </p>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
