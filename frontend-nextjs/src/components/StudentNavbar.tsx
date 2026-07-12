"use client";

import { usePathname, useRouter } from "next/navigation";

export default function StudentNavbar() {
  const router = useRouter();
  const pathname = usePathname();

  const navItems = [
    {
      name: "Home",
      route: "/student/dashboard",
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
      ),
    },
    {
      name: "Scan",
      route: "/student/scan",
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v1m6 11h2m-6 0h-2m0 0v2m0-2v-2m4 4h-4m10-4V8a2 2 0 00-2-2h-3m-6 0H6a2 2 0 00-2 2v8a2 2 0 002 2h3" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 9h1v1H9V9zm5 0h1v1h-1V9zm-5 5h1v1H9v-1z" />
        </svg>
      ),
    },
    {
      name: "Records",
      route: "/student/records",
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
        </svg>
      ),
    },
    {
      name: "Profile",
      route: "/student/profile",
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
        </svg>
      ),
    },
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 py-2.5 px-4 flex justify-around items-center z-45 shadow-[0_-4px_12px_rgba(0,0,0,0.03)] select-none">
      {navItems.map((item) => {
        const isActive = pathname.startsWith(item.route) || (item.route === "/student/dashboard" && pathname === "/student/dashboard");
        return (
          <button
            key={item.name}
            onClick={() => router.push(item.route)}
            className={`flex flex-col items-center justify-center transition-all duration-200 ${
              isActive ? "text-white" : "text-slate-400 hover:text-slate-600"
            }`}
            style={{ width: "70px" }}
          >
            <div
              className={`p-2 rounded-2xl transition-all duration-300 flex items-center justify-center ${
                isActive ? "bg-[#0D1B3E] scale-105 shadow-md px-6 py-2" : ""
              }`}
            >
              {item.icon}
              {isActive && (
                <span className="text-[10px] font-bold tracking-wider uppercase ml-1.5 hidden sm:inline">
                  {item.name}
                </span>
              )}
            </div>
            {!isActive && <span className="text-[10px] font-bold tracking-wider uppercase mt-1">{item.name}</span>}
          </button>
        );
      })}
    </nav>
  );
}
