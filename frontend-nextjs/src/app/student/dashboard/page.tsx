"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import { sessionsApi } from "@/lib/api";

interface ClassSession {
  id: string;
  courseName: string;
  qrCodePayload: string;
  isActive: boolean;
}

export default function StudentDashboard() {
  const router = useRouter();
  const [userName, setUserName] = useState("Student");
  const [activeSession, setActiveSession] = useState<ClassSession | null>(null);
  const [timeLeft, setTimeLeft] = useState(895); // Countdown 14:55 in seconds

  useEffect(() => {
    setUserName(localStorage.getItem("userName") || "Student");

    // Fetch active sessions from Quarkus backend using the shared API client
    const checkActiveSessions = async () => {
      try {
        const sessions = await sessionsApi.listActive();
        if (sessions.length > 0) {
          setActiveSession(sessions[0]);
        } else {
          setActiveSession(null);
        }
      } catch (err) {
        console.error("Error fetching active sessions:", err);
      }
    };

    checkActiveSessions();
    const interval = setInterval(checkActiveSessions, 5000);

    return () => clearInterval(interval);
  }, []);

  // Timer countdown simulation
  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft((prev) => (prev > 0 ? prev - 1 : 895));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const formatTime = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  const todaysClasses = [
    {
      course: "Advanced Mathematics",
      code: "MATH-302",
      time: "08:30 - 10:00 AM",
      status: "PRESENT",
    },
    {
      course: "European History",
      code: "HIST-204",
      time: "11:45 AM - 01:15 PM",
      status: "ABSENT",
    },
    {
      course: "Advanced Algorithm Analysis",
      code: "CS-402",
      time: "10:00 - 11:30 AM",
      status: "UPCOMING",
    },
    {
      course: "Quantum Physics",
      code: "PHYS-405",
      time: "02:00 - 03:30 PM",
      status: "UPCOMING",
    },
  ];

  return (
    <div className="flex-1 flex flex-col">
      <Header />

      <main className="flex-1 p-6 sm:p-8 max-w-[600px] w-full mx-auto space-y-6">
        
        {/* Welcome Message */}
        <div>
          <h2 className="text-2xl font-extrabold text-[#0D1B3E]">Welcome back, {userName}!</h2>
          <p className="text-slate-500 text-xs font-semibold mt-1">Ready for today's classes?</p>
        </div>

        {/* Countdown Timer Card */}
        <div className="bg-[#0D1B3E] rounded-3xl p-6 text-white shadow-lg relative overflow-hidden select-none">
          <div className="absolute right-[-10%] top-[-20%] w-36 h-36 rounded-full bg-blue-800/30 blur-xl pointer-events-none" />
          <p className="text-[10px] font-bold text-slate-300 uppercase tracking-widest text-center">Next Session Starts In</p>
          <h3 className="text-4xl sm:text-5xl font-black text-center mt-3 tracking-widest font-mono animate-pulse-slow">
            {formatTime(timeLeft)}
          </h3>
          <p className="text-center text-xs text-slate-400 mt-2 font-medium">CS-402: Advanced Algorithm Analysis</p>
        </div>

        {/* Dynamic Active Session Alert */}
        {activeSession && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-3xl p-5 flex items-center justify-between shadow-sm animate-bounce-subtle">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[9px] font-bold bg-emerald-100 text-emerald-800 uppercase tracking-wider">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-ping"></span>
                Live Session Active
              </span>
              <h4 className="text-sm font-bold text-[#0D1B3E]">{activeSession.courseName}</h4>
              <p className="text-[10px] text-slate-500 font-medium">Lecturer has started check-in tracking.</p>
            </div>
            <button
              onClick={() => {
                localStorage.setItem("scannedPayload", activeSession.qrCodePayload);
                localStorage.setItem("activeSessionId", activeSession.id);
                router.push("/student/scan");
              }}
              className="bg-[#0D1B3E] hover:bg-[#1E2D5A] active:scale-95 text-white font-bold text-xs py-3 px-5 rounded-2xl transition-all shadow-md cursor-pointer"
            >
              Verify Now
            </button>
          </div>
        )}

        {/* Large Scan QR Code Button */}
        <button
          onClick={() => router.push("/student/scan")}
          className="w-full bg-white hover:bg-slate-50 border-2 border-dashed border-slate-300 rounded-3xl p-8 flex flex-col items-center justify-center gap-3 transition-all duration-200 group cursor-pointer shadow-sm hover:shadow-md"
        >
          <div className="w-16 h-16 rounded-full bg-[#F4F7FC] text-[#0D1B3E] flex items-center justify-center group-hover:scale-110 transition-transform duration-300 shadow-inner">
            <svg className="w-8 h-8" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v1m6 11h2m-6 0h-2m0 0v2m0-2v-2m4 4h-4m10-4V8a2 2 0 00-2-2h-3m-6 0H6a2 2 0 00-2 2v8a2 2 0 002 2h3" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 9h1v1H9V9zm5 0h1v1h-1V9zm-5 5h1v1H9v-1z" />
            </svg>
          </div>
          <span className="text-sm font-extrabold text-[#0D1B3E]">Scan Class QR Code</span>
          <span className="text-[10px] font-semibold text-slate-400">Initiate multi-factor verification check-in</span>
        </button>

        {/* Today's Classes List */}
        <div className="space-y-3">
          <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">Today's Class Schedule</h3>
          <div className="space-y-3">
            {todaysClasses.map((item, idx) => (
              <div
                key={idx}
                className="bg-white border border-slate-200/80 rounded-2xl p-4 flex items-center justify-between shadow-sm hover:border-slate-300 transition-all"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold text-slate-400 font-mono">{item.code}</span>
                    <span className="text-slate-300">•</span>
                    <span className="text-xs font-semibold text-slate-500">{item.time}</span>
                  </div>
                  <h4 className="text-sm font-bold text-[#0D1B3E]">{item.course}</h4>
                </div>

                {/* Status Chips */}
                {item.status === "PRESENT" && (
                  <span className="bg-emerald-50 text-emerald-700 border border-emerald-100 text-[10px] font-bold px-3 py-1.5 rounded-full uppercase tracking-wider">
                    Present
                  </span>
                )}
                {item.status === "ABSENT" && (
                  <span className="bg-red-50 text-red-600 border border-red-100 text-[10px] font-bold px-3 py-1.5 rounded-full uppercase tracking-wider">
                    Absent
                  </span>
                )}
                {item.status === "UPCOMING" && (
                  <span className="bg-indigo-50 text-indigo-600 border border-indigo-100 text-[10px] font-bold px-3 py-1.5 rounded-full uppercase tracking-wider">
                    Upcoming
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
