import type { SessionWithRecords } from "@/lib/sessionHistory";
import {
  getSessionStatus,
  getSessionEndTime,
  attendancePercent,
  CLASS_SIZE,
} from "@/lib/sessionHistory";

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

function formatStatusLabel(status: ReturnType<typeof getSessionStatus>): string {
  if (status === "LIVE") return "Live";
  if (status === "CLOSED") return "Closed";
  return "Ended";
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "session";
}

function todayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Exports a summary CSV for a list of (filtered) sessions.
 */
export function exportSessionsCSV(
  sessions: SessionWithRecords[],
  expectedClassSize: number = CLASS_SIZE
) {
  const headers = [
    "Course",
    "Status",
    "Started At",
    "Ended / Closed At",
    "Floor",
    "Room",
    "QR Code",
    "Present",
    "Late",
    "Absent / Unaccounted",
    "Total Checked In",
    "Expected Class Size",
    "Attendance Rate (%)",
  ];

  const rows = sessions.map((s) => {
    const status = getSessionStatus(s);
    const endDate = getSessionEndTime(s);
    const present = s.records.filter((r) => r.status === "PRESENT").length;
    const late = s.records.filter((r) => r.status === "LATE").length;
    const attended = present + late;
    const expected = Math.max(expectedClassSize, attended);
    const absent = Math.max(0, expected - attended);
    const rate = attendancePercent(s.records, expected);

    return [
      s.courseName,
      formatStatusLabel(status),
      formatDateTime(s.createdAt),
      status === "LIVE"
        ? `Open until ${endDate ? formatDateTime(endDate.toISOString()) : "closed"}`
        : endDate
        ? formatDateTime(endDate.toISOString())
        : "—",
      s.floor || "",
      s.room || "",
      s.qrCodePayload || s.id.slice(-8),
      present,
      late,
      absent,
      attended,
      expected,
      `${rate}%`,
    ];
  });

  const csvLines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((r) => r.map(escapeCsvCell).join(",")),
  ];

  const blob = new Blob(["\uFEFF" + csvLines.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  downloadBlob(blob, `attendsmart-session-history-${todayStamp()}.csv`);
}

/**
 * Exports a detailed CSV for a single session including all student check-ins.
 */
export function exportSingleSessionCSV(
  session: SessionWithRecords,
  expectedClassSize: number = CLASS_SIZE
) {
  const status = getSessionStatus(session);
  const endDate = getSessionEndTime(session);
  const present = session.records.filter((r) => r.status === "PRESENT").length;
  const late = session.records.filter((r) => r.status === "LATE").length;
  const attended = present + late;
  const expected = Math.max(expectedClassSize, attended);
  const rate = attendancePercent(session.records, expected);

  const metaRows: (string | number)[][] = [
    ["Session Report", session.courseName],
    ["Status", formatStatusLabel(status)],
    ["Started At", formatDateTime(session.createdAt)],
    [
      status === "LIVE" ? "Scheduled End" : "Ended / Closed At",
      endDate ? formatDateTime(endDate.toISOString()) : "—",
    ],
    ["Location", `${session.floor || "—"} · ${session.room || "—"}`],
    ["Session Ref", session.qrCodePayload || session.id.slice(-8)],
    ["Present", present],
    ["Late", late],
    ["Total Checked In", `${attended} / ${expected} (${rate}%)`],
    [],
    [
      "Student Name",
      "Student ID",
      "Email",
      "Status",
      "Check-in Time",
      "Verification Methods",
      "Location",
    ],
  ];

  const recordRows =
    session.records.length > 0
      ? session.records.map((r) => [
          r.studentName || `Student ${r.studentId.slice(-8)}`,
          r.studentId,
          r.studentEmail || "—",
          r.status,
          formatDateTime(r.timestamp),
          (r.verificationMethods || []).join(" + ") || "—",
          r.location || `${session.floor} · ${session.room}`,
        ])
      : [["No attendance records recorded for this session.", "", "", "", "", "", ""]];

  const csvLines = [...metaRows, ...recordRows].map((row) =>
    row.map(escapeCsvCell).join(",")
  );

  const blob = new Blob(["\uFEFF" + csvLines.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  downloadBlob(
    blob,
    `attendsmart-${slugify(session.courseName)}-${session.qrCodePayload || session.id.slice(-8)}.csv`
  );
}

/**
 * Exports a formatted PDF summary report for a list of sessions.
 */
export async function exportSessionsPDF(
  sessions: SessionWithRecords[],
  expectedClassSize: number = CLASS_SIZE,
  lecturerName: string = "Lecturer"
) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;

  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const PW = doc.internal.pageSize.getWidth();
  const ML = 14;
  const CW = PW - ML * 2;
  const exportDate = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  // Header Banner
  doc.setFillColor(13, 27, 62);
  doc.rect(0, 0, PW, 30, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text("AttendSmart — Lecturer Session History Report", ML, 13);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text(`Lecturer: ${lecturerName}`, ML, 22);
  doc.text(`Export Date: ${exportDate}`, PW - ML, 22, { align: "right" });

  // Summary box
  const liveCount = sessions.filter((s) => getSessionStatus(s) === "LIVE").length;
  const endedCount = sessions.length - liveCount;
  const totalCheckIns = sessions.reduce(
    (sum, s) =>
      sum + s.records.filter((r) => r.status === "PRESENT" || r.status === "LATE").length,
    0
  );
  const avgRate = sessions.length
    ? Math.round(
        sessions.reduce(
          (sum, s) => sum + attendancePercent(s.records, expectedClassSize),
          0
        ) / sessions.length
      )
    : 0;

  doc.setFillColor(244, 247, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(ML, 36, CW, 16, 2, 2, "FD");

  const stats: [string, string][] = [
    ["Total Sessions", String(sessions.length)],
    ["Live Sessions", String(liveCount)],
    ["Ended / Closed", String(endedCount)],
    ["Total Check-ins", String(totalCheckIns)],
    ["Avg Attendance", `${avgRate}%`],
  ];

  const colW = CW / stats.length;
  stats.forEach(([label, val], idx) => {
    const x = ML + idx * colW + 5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(label, x, 42.5);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(13, 27, 62);
    doc.text(val, x, 48.5);
  });

  // Table
  autoTable(doc, {
    startY: 58,
    margin: { left: ML, right: ML },
    theme: "grid",
    head: [
      [
        "Course",
        "Status",
        "Date & Time",
        "Location",
        "QR Code",
        "Present",
        "Late",
        "Checked In",
        "Rate",
      ],
    ],
    body: sessions.map((s) => {
      const status = getSessionStatus(s);
      const present = s.records.filter((r) => r.status === "PRESENT").length;
      const late = s.records.filter((r) => r.status === "LATE").length;
      const attended = present + late;
      const expected = Math.max(expectedClassSize, attended);
      const rate = attendancePercent(s.records, expected);

      return [
        s.courseName,
        formatStatusLabel(status),
        formatDateTime(s.createdAt),
        `${s.floor} · ${s.room}`,
        s.qrCodePayload || s.id.slice(-8),
        String(present),
        String(late),
        `${attended} / ${expected}`,
        `${rate}%`,
      ];
    }),
    headStyles: {
      fillColor: [13, 27, 62],
      textColor: 255,
      fontStyle: "bold",
      halign: "center",
    },
    styles: {
      fontSize: 8.5,
      cellPadding: 3,
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      valign: "middle",
    },
    columnStyles: {
      0: { cellWidth: 56 },
      1: { halign: "center", fontStyle: "bold" },
      4: { halign: "center" },
      5: { halign: "center" },
      6: { halign: "center" },
      7: { halign: "center" },
      8: { halign: "center", fontStyle: "bold" },
    },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === 1) {
        const text = String(data.cell.raw);
        data.cell.styles.textColor =
          text === "Live" ? [5, 150, 105] : [71, 85, 105];
      }
    },
  });

  doc.save(`AttendSmart_Session_History_${todayStamp()}.pdf`);
}

/**
 * Exports a formatted PDF report for a single session including its student check-in roster.
 */
export async function exportSingleSessionPDF(
  session: SessionWithRecords,
  expectedClassSize: number = CLASS_SIZE,
  lecturerName: string = "Lecturer"
) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const PW = doc.internal.pageSize.getWidth();
  const ML = 14;
  const CW = PW - ML * 2;
  const status = getSessionStatus(session);
  const endDate = getSessionEndTime(session);
  const present = session.records.filter((r) => r.status === "PRESENT").length;
  const late = session.records.filter((r) => r.status === "LATE").length;
  const attended = present + late;
  const expected = Math.max(expectedClassSize, attended);
  const absent = Math.max(0, expected - attended);
  const rate = attendancePercent(session.records, expected);

  // Header Banner
  doc.setFillColor(13, 27, 62);
  doc.rect(0, 0, PW, 34, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text("AttendSmart — Session Attendance Report", ML, 13);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(session.courseName, ML, 21);
  doc.setFontSize(9);
  doc.text(`Lecturer: ${lecturerName}   |   Ref: ${session.qrCodePayload || session.id.slice(-8)}`, ML, 28);
  doc.text(`Status: ${formatStatusLabel(status)}`, PW - ML, 28, { align: "right" });

  // Session Metadata & Summary box
  doc.setFillColor(244, 247, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(ML, 40, CW, 32, 2, 2, "FD");

  const meta: [string, string][] = [
    ["Started At", formatDateTime(session.createdAt)],
    [
      status === "LIVE" ? "Scheduled End" : "Ended / Closed At",
      endDate ? formatDateTime(endDate.toISOString()) : "—",
    ],
    ["Location", `${session.floor} · ${session.room}`],
    ["Present", String(present)],
    ["Late", String(late)],
    ["Absent / Unaccounted", String(absent)],
    ["Total Attended", `${attended} / ${expected}`],
    ["Attendance Rate", `${rate}%`],
  ];

  meta.forEach(([label, value], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = ML + 5 + col * (CW / 2);
    const y = 47 + row * 7;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(`${label}:`, x, y);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(13, 27, 62);
    doc.text(value, x + 38, y);
  });

  // Student check-in table
  doc.setTextColor(13, 27, 62);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(`Student Check-in Records (${session.records.length})`, ML, 82);

  if (session.records.length === 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text("No attendance records were recorded for this session.", ML, 90);
  } else {
    autoTable(doc, {
      startY: 86,
      margin: { left: ML, right: ML },
      theme: "grid",
      head: [["Student", "Student ID", "Check-in Time", "Verification", "Status"]],
      body: session.records.map((r) => [
        r.studentName || `Student ${r.studentId.slice(-8)}`,
        r.studentId.slice(-8),
        formatDateTime(r.timestamp),
        (r.verificationMethods || []).join(" + ") || "—",
        r.status,
      ]),
      headStyles: {
        fillColor: [13, 27, 62],
        textColor: 255,
        fontStyle: "bold",
        halign: "center",
      },
      styles: {
        fontSize: 8.5,
        cellPadding: 3,
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
      },
      columnStyles: {
        1: { halign: "center" },
        3: { halign: "center" },
        4: { halign: "center", fontStyle: "bold" },
      },
      didParseCell: (data) => {
        if (data.section === "body" && data.column.index === 4) {
          const val = String(data.cell.raw);
          if (val === "PRESENT") data.cell.styles.textColor = [5, 150, 105];
          else if (val === "LATE") data.cell.styles.textColor = [217, 119, 6];
          else data.cell.styles.textColor = [220, 38, 38];
        }
      },
    });
  }

  doc.save(
    `AttendSmart_${slugify(session.courseName)}_${session.qrCodePayload || session.id.slice(-8)}.pdf`
  );
}
