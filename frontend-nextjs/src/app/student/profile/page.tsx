"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import { usersApi } from "@/lib/api";

export default function StudentProfilePage() {
  const router = useRouter();

  const [name,  setName]  = useState("");
  const [email, setEmail] = useState("");
  const [role,  setRole]  = useState("");
  const [id,    setId]    = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const profile = await usersApi.me();
        setName(profile.name);
        setEmail(profile.email);
        setRole(profile.role);
        setId(profile.id);
      } catch (err: any) {
        // Fallback to localStorage if API call fails
        setName(localStorage.getItem("userName") || "Student");
        setEmail(localStorage.getItem("userEmail") || "");
        setRole(localStorage.getItem("userRole") || "STUDENT");
        setId(localStorage.getItem("userId") || "");
        setError("Could not load live profile — showing cached data.");
      } finally {
        setLoading(false);
      }
    };
    fetchProfile();
  }, []);

  const handleLogout = () => {
    localStorage.clear();
    document.cookie = "attendsmart_token=; path=/; max-age=0";
    document.cookie = "attendsmart_role=; path=/; max-age=0";
    router.push("/login");
  };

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

        {/* Page title */}
        <div>
          <h2 className="text-2xl font-extrabold text-[#0D1B3E]">My Profile</h2>
          <p className="text-slate-500 text-xs font-semibold mt-1">
            Your account details and attendance overview.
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
                <span className="inline-block mt-2 px-3 py-1 rounded-full text-[9px] font-bold uppercase tracking-widest bg-white/10 border border-white/10">
                  {role}
                </span>
              </div>
            </div>

            {/* Info Cards */}
            <div className="space-y-3">
              {[
                { label: "Full Name",   value: name  },
                { label: "Email",       value: email },
                { label: "Role",        value: role  },
                { label: "Account ID",  value: id    },
              ].map((item) => (
                <div
                  key={item.label}
                  className="bg-white border border-slate-200 rounded-2xl px-5 py-4 flex items-center justify-between shadow-sm"
                >
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                    {item.label}
                  </span>
                  <span className="text-xs font-bold text-[#0D1B3E] max-w-[55%] text-right truncate">
                    {item.value || "—"}
                  </span>
                </div>
              ))}
            </div>

            {/* Quick links */}
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => router.push("/student/records")}
                className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col items-center gap-2 shadow-sm hover:border-[#0D1B3E] transition-all cursor-pointer group"
              >
                <div className="w-10 h-10 rounded-full bg-[#F4F7FC] flex items-center justify-center group-hover:bg-[#0D1B3E] transition-all">
                  <svg className="w-5 h-5 text-[#0D1B3E] group-hover:text-white transition-all" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                  </svg>
                </div>
                <span className="text-xs font-bold text-[#0D1B3E]">My Records</span>
              </button>

              <button
                onClick={() => router.push("/student/scan")}
                className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col items-center gap-2 shadow-sm hover:border-[#0D1B3E] transition-all cursor-pointer group"
              >
                <div className="w-10 h-10 rounded-full bg-[#F4F7FC] flex items-center justify-center group-hover:bg-[#0D1B3E] transition-all">
                  <svg className="w-5 h-5 text-[#0D1B3E] group-hover:text-white transition-all" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v1m6 11h2m-6 0h-2m0 0v2m0-2v-2m4 4h-4m10-4V8a2 2 0 00-2-2h-3m-6 0H6a2 2 0 00-2 2v8a2 2 0 002 2h3" />
                  </svg>
                </div>
                <span className="text-xs font-bold text-[#0D1B3E]">Scan QR</span>
              </button>
            </div>

            {/* Sign Out */}
            <button
              onClick={handleLogout}
              className="w-full border border-red-100 bg-red-50 hover:bg-red-100 text-red-600 font-bold py-3.5 rounded-2xl transition-all flex items-center justify-center gap-2 cursor-pointer text-sm"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75" />
              </svg>
              Sign Out
            </button>
          </>
        )}
      </main>
    </div>
  );
}
