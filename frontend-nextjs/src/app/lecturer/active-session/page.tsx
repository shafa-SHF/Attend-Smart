import Header from "@/components/Header";
import Image from "next/image";

// Inline SVG icons
const SignalIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1 0a2 2 0 110-4 2 2 0 010 4zm-1 8a9 9 0 100-18 9 9 0 000 18z" />
  </svg>
);

const CloseIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
    <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
  </svg>
);

const CheckCircleIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4" />
  </svg>
);

const ClockIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-orange-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3" />
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth={2} fill="none" />
  </svg>
);

const WarningIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M5.07 19h13.86a1 1 0 00.86-1.5l-6.93-12a1 1 0 00-1.72 0l-6.93 12a1 1 0 00.86 1.5z" />
  </svg>
);

export default function ActiveSession() {
  // Mocked data – replace with real data as needed
  const sessionInfo = {
    code: "CS101",
    title: "Intro to Computing",
    room: "Room 402B",
    startTime: "09:00 AM",
    studentCount: 42,
    capacity: 50,
    present: 38,
    late: 4,
    absent: 8,
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Header */}
      <header className="flex items-center justify-between px-4 py-3 bg-white shadow-md">
        <div className="flex items-center space-x-2">
          {/* Logo – place the generated image at public/attendsmart_logo.png */}
          <img src="/attendsmart_logo.png" alt="AttendSmart" className="h-8 w-auto" />
          <span className="text-xl font-bold text-gray-800">AttendSmart</span>
        </div>
        {/* Avatar placeholder */}
        <div className="h-9 w-9 rounded-full bg-slate-300 flex items-center justify-center text-sm font-medium text-white">
          U
        </div>
      </header>

      {/* Top Tracking Card */}
      <section className="m-4">
        <div className="bg-teal-500 text-white rounded-2xl shadow-lg p-5 relative overflow-hidden">
          <div className="flex items-center space-x-4">
            <SignalIcon />
            <div>
              <h2 className="text-lg font-semibold">
                Active Session: {sessionInfo.code} - {sessionInfo.title}
              </h2>
              <p className="text-sm opacity-90">
                Live Attendance Tracking | {sessionInfo.room} | Started {sessionInfo.startTime}
              </p>
            </div>
          </div>
          {/* Bottom row */}
          <div className="flex justify-between items-center mt-4">
            <div className="text-sm font-medium">
              STUDENT COUNT: {sessionInfo.studentCount} / {sessionInfo.capacity}
            </div>
            <button
              className="flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white font-bold py-2 px-4 rounded-xl"
              // onClick handler would close the session
            >
              <CloseIcon />
              Close Session
            </button>
          </div>
        </div>
      </section>

      {/* Statistics Cards Grid */}
      <section className="flex-1 mx-4 grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Present */}
        <div className="border-2 border-green-400 rounded-xl p-4 flex flex-col items-center bg-white shadow-sm">
          <span className="text-green-600 font-medium">Present</span>
          <div className="flex items-center space-x-2 mt-2">
            <h3 className="text-3xl font-bold">{sessionInfo.present}</h3>
            <CheckCircleIcon />
          </div>
          <p className="text-xs text-gray-500 mt-1">↑ 12% from last session</p>
        </div>
        {/* Late */}
        <div className="border-2 border-orange-400 rounded-xl p-4 flex flex-col items-center bg-white shadow-sm">
          <span className="text-orange-600 font-medium">Late</span>
          <div className="flex items-center space-x-2 mt-2">
            <h3 className="text-3xl font-bold">{sessionInfo.late}</h3>
            <ClockIcon />
          </div>
          <p className="text-xs text-gray-500 mt-1">Within 15min window</p>
        </div>
        {/* Absent */}
        <div className="border-2 border-red-400 rounded-xl p-4 flex flex-col items-center bg-white shadow-sm">
          <span className="text-red-600 font-medium">Absent</span>
          <div className="flex items-center space-x-2 mt-2">
            <h3 className="text-3xl font-bold">{sessionInfo.absent}</h3>
            <WarningIcon />
          </div>
          <p className="text-xs text-gray-500 mt-1">No check‑in detected</p>
        </div>
      </section>
    </div>
  );
}
