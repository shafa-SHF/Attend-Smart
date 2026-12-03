import type { Subject } from "@/lib/api";

export const ACTIVE_ACADEMIC_PERIOD = "2026/2027 Gasal";
export const NEXT_QUEUED_PERIOD = "2026/2027 Genap";

/** Strictly Batch 2024 (TI24*) only — Batch 2025 and Batch 2026 are excluded. */
export const SUPPORTED_BATCH_YEARS = [2024] as const;
export type SupportedBatchYear = (typeof SUPPORTED_BATCH_YEARS)[number];

export type Batch2024FilterValue = "ALL" | "TI24T" | "TI24I";

export const BATCH_FILTER_OPTIONS: { value: Batch2024FilterValue; label: string }[] = [
  { value: "ALL", label: "All Batch 2024 Cohorts (TI24T & TI24I)" },
  { value: "TI24T", label: "TI24T · Batch 2024 (Regular T · Sem 5)" },
  { value: "TI24I", label: "TI24I · Batch 2024 (Int'l I · Sem 5)" },
];

export type TermStatus = "ACTIVE" | "QUEUED_AFTER_GASAL" | "ARCHIVED";

export const ACADEMIC_PERIODS: {
  value: string;
  label: string;
  termType: "ODD" | "EVEN";
  termStatus: TermStatus;
}[] = [
  {
    value: "2026/2027 Gasal",
    label: "2026/2027 Gasal (Odd · Active Now)",
    termType: "ODD",
    termStatus: "ACTIVE",
  },
  {
    value: "2026/2027 Genap",
    label: "2026/2027 Genap (Even · Queued After Gasal)",
    termType: "EVEN",
    termStatus: "QUEUED_AFTER_GASAL",
  },
  {
    value: "2025/2026 Genap",
    label: "2025/2026 Genap (Even · Staged / Reference)",
    termType: "EVEN",
    termStatus: "QUEUED_AFTER_GASAL",
  },
  {
    value: "2025/2026 Gasal",
    label: "2025/2026 Gasal (Prior Odd Term)",
    termType: "ODD",
    termStatus: "ARCHIVED",
  },
];

export const ADMIN_ASSIGNABLE_TERMS = ACADEMIC_PERIODS.filter(
  (p) => p.value === ACTIVE_ACADEMIC_PERIOD || p.value === NEXT_QUEUED_PERIOD
);

export function formatOfferingBadge(
  batchCode: string,
  batchYear?: number | null,
  termType?: "ODD" | "EVEN" | null,
  semesterNumber?: number | null
): string {
  const details = parseClassDetails(batchCode);
  const year = batchYear ?? details?.batchYear;
  const parity = termType === "EVEN" ? "Even" : "Odd";
  const sem = semesterNumber ? ` · Sem ${semesterNumber}` : "";
  return `${batchCode}${year ? ` · Batch ${year}` : ""}${sem} · ${parity}`;
}

export function getTermStatus(period?: string | null): TermStatus {
  if (!period || period.trim().toLowerCase() === ACTIVE_ACADEMIC_PERIOD.toLowerCase()) {
    return "ACTIVE";
  }
  if (period.toLowerCase().includes("genap")) {
    return "QUEUED_AFTER_GASAL";
  }
  return "ARCHIVED";
}

export interface ClassCohortOption {
  code: string;
  program: string;
  batch: "24";
  batchYear: 2024;
  currentSemester: 5;
  section: string;
  label: string;
}

/**
 * Supported student class cohorts — strictly Informatics Engineering (TI) Batch 2024
 * (2024 -> Semester 5 in 2026/2027 Gasal). Batch 2025 and Batch 2026 are excluded.
 */
export const SUPPORTED_CLASS_OPTIONS: ClassCohortOption[] = [
  {
    code: "TI24T",
    program: "Teknik Informatika",
    batch: "24",
    batchYear: 2024,
    currentSemester: 5,
    section: "T",
    label: "TI24T — Teknik Informatika · Batch 2024 · Semester 5 (Regular T)",
  },
  {
    code: "TI24I",
    program: "Teknik Informatika",
    batch: "24",
    batchYear: 2024,
    currentSemester: 5,
    section: "I",
    label: "TI24I — Teknik Informatika · Batch 2024 · Semester 5 (Int'l I)",
  },
];

export interface ParsedClassDetails {
  code: string;
  programCode: string;
  programName: string;
  batchShort: "24";
  batchYear: number;
  section: string;
  semester: number | null;
  academicPeriod: string;
}

/**
 * Computes a student's semester number for a TI Batch 2024 (TI24*) class code in an academic period
 * (e.g. "2026/2027 Gasal": Batch 24 -> Semester 5).
 */
export function computeSemesterForPeriod(
  classCode?: string | null,
  academicPeriod: string = ACTIVE_ACADEMIC_PERIOD
): number | null {
  if (!classCode) return null;
  const classMatch = classCode.trim().toUpperCase().match(/^(TI)(24)([A-Z])$/);
  if (!classMatch) return null;
  const entryYear = 2000 + Number(classMatch[2]);

  const periodMatch = academicPeriod.trim().match(/^(\d{4})\/(\d{4})\s+(Gasal|Genap)$/i);
  if (!periodMatch) return null;
  const startYear = Number(periodMatch[1]);
  const isGasal = periodMatch[3].toLowerCase() === "gasal";
  const sem = (startYear - entryYear) * 2 + (isGasal ? 1 : 2);
  return sem > 0 ? sem : null;
}

export function parseClassDetails(
  classCode?: string | null,
  academicPeriod: string = ACTIVE_ACADEMIC_PERIOD
): ParsedClassDetails | null {
  if (!classCode) return null;
  const norm = classCode.trim().toUpperCase();
  const match = norm.match(/^(TI)(24)([A-Z])$/);
  if (!match) return null;
  const [, prog, yr, sec] = match;
  return {
    code: norm,
    programCode: prog,
    programName: "Teknik Informatika",
    batchShort: yr as "24",
    batchYear: 2000 + Number(yr),
    section: sec,
    semester: computeSemesterForPeriod(norm, academicPeriod),
    academicPeriod,
  };
}

export function normalizeUniversityId(raw?: string | null): string {
  return (raw || "").trim().toUpperCase().replace(/\s+/g, "");
}

/**
 * Validates that a university ID belongs strictly to Batch 2024 (e.g. 20240040001 or TI24T-001).
 * Rejects non-2024 batches (2023, 2025, 2026, TI25*, TI26*) with a clear error message.
 */
export function validateBatch2024UniversityId(raw?: string | null): string | null {
  const norm = normalizeUniversityId(raw);
  if (!norm) {
    return "University ID is required (must be a Batch 2024 ID, e.g., 20240040001).";
  }
  const yearMatch = norm.match(/^(20\d{2})\d{4,8}$/);
  if (yearMatch && yearMatch[1] !== "2024") {
    return `University ID '${raw?.trim()}' belongs to Batch ${yearMatch[1]}. Only Batch 2024 student IDs (starting with 2024, e.g., 20240040001) are accepted.`;
  }
  if (/^TI(?!24)\d{2}[A-Z0-9-]*$/.test(norm)) {
    return `University ID '${raw?.trim()}' is not a Batch 2024 ID. Only Batch 2024 student IDs (starting with 2024 or TI24) are accepted.`;
  }
  if (!/^(2024\d{4,8}|TI24[A-Z]?-?\d{3,6})$/.test(norm)) {
    return `Invalid Batch 2024 University ID '${raw?.trim()}'. Enter a valid Batch 2024 student ID starting with 2024 (e.g., 20240040001).`;
  }
  return null;
}

export function formatClassBadge(
  classCode?: string | null,
  academicPeriod: string = ACTIVE_ACADEMIC_PERIOD
): string | null {
  const details = parseClassDetails(classCode, academicPeriod);
  if (!details) return classCode ? classCode.trim().toUpperCase() : null;
  const semText = details.semester ? ` · Semester ${details.semester}` : "";
  return `${details.code} · ${details.programName} · Batch ${details.batchYear}${semText}`;
}

const DAY_INDEX: Record<string, number> = {
  SUNDAY: 0,
  MONDAY: 1,
  TUESDAY: 2,
  WEDNESDAY: 3,
  THURSDAY: 4,
  FRIDAY: 5,
  SATURDAY: 6,
};

export interface NextScheduledClass {
  subject: Subject;
  secondsUntilStart: number;
  inProgress: boolean;
  secondsUntilEnd: number;
}

/**
 * Computes the next upcoming (or currently in-progress) scheduled class in WIB (UTC+7)
 * from a student's enrolled subjects with structured `dayOfWeek` / `startTime` / `endTime`.
 */
export function computeNextScheduledClass(
  subjects: Subject[],
  nowMs: number = Date.now()
): NextScheduledClass | null {
  if (!subjects || subjects.length === 0) return null;

  const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
  const wibNow = new Date(nowMs + WIB_OFFSET_MS);
  const currentDay = wibNow.getUTCDay();
  const currentSecOfDay =
    wibNow.getUTCHours() * 3600 +
    wibNow.getUTCMinutes() * 60 +
    wibNow.getUTCSeconds();

  const WEEK_SECONDS = 7 * 24 * 3600;
  let best: NextScheduledClass | null = null;

  for (const subj of subjects) {
    if (!subj.dayOfWeek || !subj.startTime || !subj.endTime) continue;
    const targetDay = DAY_INDEX[subj.dayOfWeek.toUpperCase()];
    if (targetDay === undefined) continue;

    const [sh, sm] = subj.startTime.split(":").map(Number);
    const [eh, em] = subj.endTime.split(":").map(Number);
    if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) continue;

    const startSecOfDay = sh * 3600 + sm * 60;
    const endSecOfDay = eh * 3600 + em * 60;

    if (targetDay === currentDay && currentSecOfDay >= startSecOfDay && currentSecOfDay < endSecOfDay) {
      return {
        subject: subj,
        secondsUntilStart: 0,
        inProgress: true,
        secondsUntilEnd: endSecOfDay - currentSecOfDay,
      };
    }

    const dayDiff = (targetDay - currentDay + 7) % 7;
    let deltaSeconds = dayDiff * 86400 + (startSecOfDay - currentSecOfDay);
    if (deltaSeconds <= 0) {
      deltaSeconds += WEEK_SECONDS;
    }

    if (!best || deltaSeconds < best.secondsUntilStart) {
      best = {
        subject: subj,
        secondsUntilStart: deltaSeconds,
        inProgress: false,
        secondsUntilEnd: Math.max(0, endSecOfDay - startSecOfDay),
      };
    }
  }

  return best;
}
