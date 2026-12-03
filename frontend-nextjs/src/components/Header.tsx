"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import ProfileMenu from "@/components/ProfileMenu";

/* ─── nav item definitions per role ─────────────────────────────────────── */
const NAV_MAP: Record<
  string,
  { label: string; route: string; d: string }[]
> = {
  STUDENT: [
    {
      label: "Home",
      route: "/student/dashboard",
      d: "M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6",
    },
    {
      label: "Scan",
      route: "/student/scan",
      d: "M12 4v1m6 11h2m-6 0h-2m0 0v2m0-2v-2m4 4h-4m10-4V8a2 2 0 00-2-2h-3m-6 0H6a2 2 0 00-2 2v8a2 2 0 002 2h3",
    },
    {
      label: "Records",
      route: "/student/records",
      d: "M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z",
    },
  ],
  LECTURER: [
    {
      label: "Dashboard",
      route: "/lecturer/dashboard",
      d: "M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z",
    },
    {
      label: "History",
      route: "/lecturer/history",
      d: "M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z",
    },
  ],
  ADMIN: [
    {
      label: "Dashboard",
      route: "/admin/dashboard",
      d: "M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z",
    },
    {
      label: "Users",
      route: "/admin/dashboard#users",
      d: "M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z",
    },
  ],
};

export default function Header() {
  const router = useRouter();
  const pathname = usePathname();
  const [role, setRole] = useState("STUDENT");

  useEffect(() => {
    setRole(localStorage.getItem("userRole") || "STUDENT");
  }, []);

  const handleLogoClick = () => {
    const home =
      role === "LECTURER"
        ? "/lecturer/dashboard"
        : role === "ADMIN"
        ? "/admin/dashboard"
        : "/student/dashboard";
    router.push(home);
  };

  const navItems = NAV_MAP[role] ?? [];

  return (
    <header className="w-full bg-white border-b border-slate-200 z-40 select-none shadow-sm sticky top-0 h-16">
      <div className="max-w-5xl w-full h-full mx-auto px-5 sm:px-8 flex items-center justify-between gap-3">
        {/* ── Left: Logo ─────────────────────────────────────── */}
        <button
          onClick={handleLogoClick}
          className="flex items-center gap-2.5 cursor-pointer focus:outline-none group shrink-0"
          aria-label="Go to dashboard"
        >
          <svg
            className="w-7 h-7 text-[#0D1B3E] group-hover:scale-105 transition-transform shrink-0"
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
          <span className="text-base font-extrabold tracking-tight text-[#0D1B3E]">
            AttendSmart
          </span>
        </button>

        {/* ── Right: Nav links + Profile bubble ───────────────── */}
        <div className="flex items-center gap-1.5">
          {navItems.length > 0 && (
            <>
              <nav className="flex items-center gap-1" aria-label="Main navigation">
                {navItems.map((item) => {
                  const isActive =
                    pathname === item.route ||
                    pathname.startsWith(item.route + "/");
                  return (
                    <button
                      key={item.label}
                      id={`nav-${item.label.toLowerCase()}`}
                      onClick={() => router.push(item.route)}
                      title={item.label}
                      className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all duration-150 cursor-pointer whitespace-nowrap ${
                        isActive
                          ? "bg-[#0D1B3E] text-white shadow-sm"
                          : "text-slate-500 hover:text-[#0D1B3E] hover:bg-slate-100"
                      }`}
                    >
                      <svg
                        className="w-4 h-4 shrink-0"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        viewBox="0 0 24 24"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d={item.d} />
                      </svg>
                      <span className="hidden xs:inline sm:inline">{item.label}</span>
                    </button>
                  );
                })}
              </nav>

              <div className="w-px h-6 bg-slate-200 mx-1.5 shrink-0" />
            </>
          )}

          <ProfileMenu />
        </div>
      </div>
    </header>
  );
}
