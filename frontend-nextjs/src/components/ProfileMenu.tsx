"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Shared top-right profile control used by every role's navbar:
 * initials avatar + real name + role + chevron, with a dropdown containing
 * "My Profile" (details modal) and "Sign Out".
 */
export default function ProfileMenu({ dark = false }: { dark?: boolean }) {
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);

  const [name, setName] = useState("");
  const [role, setRole] = useState("STUDENT");
  const [email, setEmail] = useState("");
  const [userId, setUserId] = useState("");
  const [open, setOpen] = useState(false);
  const [showProfile, setShowProfile] = useState(false);

  useEffect(() => {
    setName(localStorage.getItem("userName") || "");
    setRole(localStorage.getItem("userRole") || "STUDENT");
    setEmail(localStorage.getItem("userEmail") || "");
    setUserId(localStorage.getItem("userId") || "");
  }, []);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const handleLogout = () => {
    localStorage.clear();
    document.cookie = "attendsmart_token=; path=/; max-age=0";
    document.cookie = "attendsmart_role=; path=/; max-age=0";
    document.cookie = "attendsmart_must_change_password=; path=/; max-age=0";
    router.push("/login");
  };

  const initials = name.split(" ").filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const roleLabel = role.charAt(0) + role.slice(1).toLowerCase();

  return (
    <>
      <div className="relative" ref={ref}>
        <button
          id="profile-menu-button"
          onClick={() => setOpen((p) => !p)}
          className={`flex items-center gap-2.5 focus:outline-none pl-1 pr-2.5 py-1 rounded-xl transition-all cursor-pointer ${
            dark ? "hover:bg-slate-800" : "hover:bg-slate-100"
          }`}
          aria-haspopup="true"
          aria-expanded={open}
        >
          <div
            className={`w-9 h-9 rounded-full flex items-center justify-center font-extrabold text-xs shadow-inner uppercase shrink-0 ${
              dark ? "bg-amber-500/20 border border-amber-500/40 text-amber-400" : "bg-[#0D1B3E] text-white"
            }`}
          >
            {initials}
          </div>
          <div className="hidden sm:flex flex-col items-start leading-tight">
            <span className={`text-xs font-bold truncate max-w-[120px] ${dark ? "text-white" : "text-[#0D1B3E]"}`}>{name}</span>
            <span className={`text-[10px] font-bold uppercase tracking-wider mt-0.5 ${dark ? "text-amber-400" : "text-slate-400"}`}>
              {role.toLowerCase()}
            </span>
          </div>
          <svg
            className={`w-3 h-3 text-slate-400 transition-transform duration-200 shrink-0 ${open ? "rotate-180" : ""}`}
            fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>

        {open && (
          <div className="absolute right-0 mt-2 w-48 bg-white rounded-2xl border border-slate-200 shadow-xl py-1.5 z-50 origin-top-right">
            <div className="px-4 py-2.5 border-b border-slate-100">
              <p className="text-[11px] font-extrabold text-[#0D1B3E] truncate">{name}</p>
              <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">{role.toLowerCase()}</p>
            </div>
            <button
              id="dropdown-profile-button"
              onClick={() => { setOpen(false); setShowProfile(true); }}
              className="w-full text-left px-4 py-2.5 text-[11px] font-bold text-[#0D1B3E] hover:bg-slate-50 transition-all flex items-center gap-2 cursor-pointer"
            >
              <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
              My Profile
            </button>
            <div className="mx-3 my-1 border-t border-slate-100" />
            <button
              id="sign-out-button"
              onClick={handleLogout}
              className="w-full text-left px-4 py-2.5 text-[11px] font-bold text-red-600 hover:bg-red-50 transition-all flex items-center gap-2 rounded-b-2xl cursor-pointer"
            >
              <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75" />
              </svg>
              Sign Out
            </button>
          </div>
        )}
      </div>

      {showProfile && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm px-4"
          onClick={() => setShowProfile(false)}
        >
          <div
            role="dialog"
            aria-label="My Profile"
            className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-6 text-[#0D1B3E]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-col items-center text-center mb-5">
              <div className="w-16 h-16 rounded-full bg-[#0D1B3E] text-white flex items-center justify-center font-extrabold text-xl uppercase">
                {initials}
              </div>
              <h3 className="mt-3 text-lg font-extrabold">{name || "Unknown User"}</h3>
              <span className="mt-1 text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-500 px-2.5 py-1 rounded-full">
                {role.toLowerCase()}
              </span>
            </div>
            <dl className="space-y-3 text-xs">
              {[
                ["Name", name || "-"],
                ["Email", email || "-"],
                ["Role", roleLabel],
                ["ID", userId || "-"],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                  <dt className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">{label}</dt>
                  <dd className="font-semibold text-right break-all">{value}</dd>
                </div>
              ))}
            </dl>
            <button
              onClick={() => setShowProfile(false)}
              className="mt-6 w-full bg-[#0D1B3E] hover:bg-[#1a2d58] text-white font-bold text-xs py-3 rounded-xl cursor-pointer transition-all"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}
