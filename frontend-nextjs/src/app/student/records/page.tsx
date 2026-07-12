"use client";

import { useEffect, useState } from "react";
import Header from "@/components/Header";
import { attendanceApi } from "@/lib/api";

interface Record {
  id: string;
  sessionId: string;
  timestamp: string;
  status: string;
  verificationMethods: string[];
}

export default function AttendanceRecordsPage() {
  const [filter, setFilter] = useState<"ALL" | "PRESENT" | "ABSENT">("ALL");
  const [dbRecords, setDbRecords] = useState<Record[]>([]);
  const [pdfGenerating, setPdfGenerating] = useState(false);

  useEffect(() => {
    // Fetch student's real check-in history from Quarkus using the shared API client
    const fetchRecords = async () => {
      const studentId = localStorage.getItem("userId");
      if (!studentId) return;

      try {
        const data = await attendanceApi.byStudent(studentId);
        setDbRecords(data);
      } catch (err: any) {
        if (err.message && err.message.includes("401")) {
          console.warn("401 Unauthorized caught during development. Falling back to mock data.");
          return;
        }
        console.error("Failed to fetch real attendance records:", err);
      }
    };

    fetchRecords();
  }, []);

  // Compute how many sessions we checked in via DB to add dynamically to Advanced Algorithm Analysis
  const algoRecordsCount = dbRecords.length;

  const subjects = [
    {
      name: "Advanced Mathematics",
      code: "MATH-302",
      percent: 92,
      attended: 23,
      total: 25,
      color: "bg-emerald-500",
      textColor: "text-emerald-600",
    },
    {
      name: "Quantum Physics",
      code: "PHYS-405",
      percent: 74,
      attended: 18,
      total: 24,
      color: "bg-amber-500",
      textColor: "text-amber-600",
    },
    {
      name: "Advanced Algorithm Analysis",
      code: "CS-402",
      percent: algoRecordsCount > 0 ? Math.round(((0 + algoRecordsCount) / (1 + algoRecordsCount)) * 100) : 0,
      attended: algoRecordsCount,
      total: algoRecordsCount > 0 ? algoRecordsCount : 1,
      color: "bg-emerald-500",
      textColor: "text-emerald-600",
    },
    {
      name: "European History",
      code: "HIST-204",
      percent: 52,
      attended: 13,
      total: 25,
      color: "bg-red-500",
      textColor: "text-red-600",
      low: true,
    },
  ];

  // Simulated list of all check-in sessions
  const mockHistory = [
    { course: "Advanced Mathematics", date: "July 5, 2026", status: "PRESENT", method: "QR + GPS + FACE" },
    { course: "European History", date: "July 4, 2026", status: "ABSENT", method: "N/A" },
    { course: "Quantum Physics", date: "July 3, 2026", status: "PRESENT", method: "QR + GPS" },
    { course: "Advanced Mathematics", date: "July 2, 2026", status: "PRESENT", method: "QR + GPS + FACE" },
    { course: "European History", date: "July 1, 2026", status: "ABSENT", method: "N/A" },
  ];

  // Merge mock history and DB records
  const dynamicHistory = [
    ...dbRecords.map(r => ({
      course: "Advanced Algorithm Analysis",
      date: new Date(r.timestamp).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
      status: r.status,
      method: r.verificationMethods.join(" + "),
    })),
    ...mockHistory,
  ];

  const filteredHistory = dynamicHistory.filter(h => {
    if (filter === "PRESENT") return h.status === "PRESENT";
    if (filter === "ABSENT") return h.status === "ABSENT";
    return true;
  });

  const handleExportPDF = async () => {
    try {
      const html2pdfModule = await import('html2pdf.js' as any);
      const html2pdf = html2pdfModule.default;
      
      if (!html2pdf) {
        window.print();
        return;
      }

      const element = document.querySelector('main') || document.body;
      
      const options = {
        filename: 'Attendance_Records.pdf',
        margin: 0.5,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { 
          scale: 2, 
          useCORS: true,
          // The fix: clean up any unsupported lab() or oklch() styles in the cloned document
          onclone: (clonedDoc: Document) => {
            const allElements = clonedDoc.querySelectorAll('*');
            allElements.forEach((el) => {
              const HTMLElement = el as HTMLElement;
              // Fallback any lab colors or complex styles to standard hex/rgba colors if necessary
              if (HTMLElement.style && HTMLElement.style.color && HTMLElement.style.color.includes('lab')) {
                HTMLElement.style.color = '#ffffff';
              }
            });
          }
        },
        jsPDF: { unit: 'in', format: 'letter', orientation: 'portrait' }
      };

      html2pdf().set(options).from(element).save();
    } catch (error) {
      console.error("PDF generation failed, falling back to browser print:", error);
      window.print();
    }
  };

  return (
    <div className="flex-1 flex flex-col select-none">
      <Header />

      <main id="pdf-content" className="flex-1 p-6 sm:p-8 max-w-[600px] w-full mx-auto space-y-6 bg-[#f8fafc]">
        
        {/* Title & PDF Export */}
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-extrabold text-[#0D1B3E]">Attendance Records</h2>
            <p className="text-slate-500 text-xs font-semibold mt-1">Detailed breakdown of academic presence.</p>
          </div>
          
          <button
            onClick={handleExportPDF}
            className="bg-[#0d1b3e] hover:bg-[#1a2d58] active:scale-95 text-white font-bold text-xs py-2.5 px-4 rounded-xl shadow-md transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
            </svg>
            <span>Export to PDF</span>
          </button>
        </div>

        {/* Low Attendance Warning alert */}
        <div className="bg-red-50 text-red-600 border border-red-100 rounded-3xl p-5 flex items-start gap-4 shadow-sm">
          <div className="w-10 h-10 rounded-full bg-red-100/50 flex items-center justify-center shrink-0 text-red-600">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider">Low Attendance Warning</h4>
            <p className="text-[11px] font-medium leading-relaxed mt-1 opacity-90">
              Your attendance in 2 subjects is below the 60% requirement. Action required to avoid exam eligibility issues.
            </p>
          </div>
        </div>

        {/* Subjects list cards with matching progress bars */}
        <div className="space-y-4">
          <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">Subject Statistics</h3>
          <div className="grid grid-cols-1 gap-4">
            {subjects.map((subj, idx) => (
              <div key={idx} className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-sm space-y-3">
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-[9px] font-bold text-slate-400 font-mono uppercase">{subj.code}</span>
                    <h4 className="text-sm font-extrabold text-[#0D1B3E] mt-0.5">{subj.name}</h4>
                  </div>
                  <span className={`text-base font-black ${subj.textColor}`}>{subj.percent}%</span>
                </div>

                {/* Progress bar */}
                <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-700 ${subj.color}`}
                    style={{ width: `${subj.percent}%` }}
                  />
                </div>

                <div className="flex justify-between items-center text-[10px] text-slate-500 font-medium">
                  <span>{subj.attended}/{subj.total} Sessions Attended</span>
                  {subj.percent < 60 && (
                    <span className="text-red-500 font-bold">⚠️ Warning</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Filter Tabs */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">Recent Sessions</h3>
            
            <div className="flex gap-1.5 bg-[#F4F7FC] p-1 rounded-xl border border-slate-200">
              {(["ALL", "PRESENT", "ABSENT"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`py-1.5 px-3.5 text-[9px] font-bold rounded-lg uppercase tracking-wider transition-all duration-200 ${
                    filter === f
                      ? "bg-[#0D1B3E] text-white"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {f === "ALL" ? "All Sessions" : f.toLowerCase()}
                </button>
              ))}
            </div>
          </div>

          {/* List of checked in history */}
          <div className="space-y-2.5">
            {filteredHistory.map((item, idx) => (
              <div
                key={idx}
                className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between shadow-sm"
              >
                <div className="space-y-1">
                  <h4 className="text-xs font-bold text-[#0D1B3E]">{item.course}</h4>
                  <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-medium">
                    <span>{item.date}</span>
                    <span>•</span>
                    <span>{item.method}</span>
                  </div>
                </div>

                {item.status === "PRESENT" ? (
                  <span className="bg-emerald-50 text-emerald-700 border border-emerald-100 text-[8px] font-bold px-2 py-1 rounded-md uppercase tracking-wider">
                    Present
                  </span>
                ) : (
                  <span className="bg-red-50 text-red-600 border border-red-100 text-[8px] font-bold px-2 py-1 rounded-md uppercase tracking-wider">
                    Absent
                  </span>
                )}
              </div>
            ))}

            {filteredHistory.length === 0 && (
              <div className="text-center py-6 text-slate-400 text-xs font-medium bg-white rounded-2xl border border-dashed border-slate-200">
                No sessions match this filter.
              </div>
            )}
          </div>
        </div>

      </main>
    </div>
  );
}
