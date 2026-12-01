import type { Subject } from "@/lib/api";

export const ACTIVE_ACADEMIC_PERIOD = "2026/2027 Gasal";
export const NEXT_QUEUED_PERIOD = "2026/2027 Genap";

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
    value: "2025/2026 Genap",
    label: "2025/2026 Genap (Even · Queued After Gasal)",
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
  batch: "24" | "25";
  batchYear: 2024 | 2025;
  currentSemester: 5 | 3;
  section: string;
  label: string;
}

/**
 * Supported student class cohorts — strictly Informatics Engineering (TI) batches
 * 24 (2024 -> Semester 5 in 2026/2027 Gasal) and 25 (2025 -> Semester 3 in 2026/2027 Gasal).
 * Non-TI programs (SI, TK, DS) and batch 26 (2026) are intentionally excluded.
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
  {
    code: "TI25T",
    program: "Teknik Informatika",
    batch: "25",
    batchYear: 2025,
    currentSemester: 3,
    section: "T",
    label: "TI25T — Teknik Informatika · Batch 2025 · Semester 3 (Regular T)",
  },
  {
    code: "TI25I",
    program: "Teknik Informatika",
    batch: "25",
    batchYear: 2025,
    currentSemester: 3,
    section: "I",
    label: "TI25I — Teknik Informatika · Batch 2025 · Semester 3 (Int'l I)",
  },
];

export interface ParsedClassDetails {
  code: string;
  programCode: string;
  programName: string;
  batchShort: "24" | "25";
  batchYear: number;
  section: string;
  semester: number | null;
  academicPeriod: string;
}

/**
 * Computes a student's semester number for a TI batch 24/25 class code in an academic period
 * (e.g. "2026/2027 Gasal": Batch 24 -> Semester 5, Batch 25 -> Semester 3).
 */
export function computeSemesterForPeriod(
  classCode?: string | null,
  academicPeriod: string = ACTIVE_ACADEMIC_PERIOD
): number | null {
  if (!classCode) return null;
  const classMatch = classCode.trim().toUpperCase().match(/^(TI)(24|25)([A-Z])$/);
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
  const match = norm.match(/^(TI)(24|25)([A-Z])$/);
  if (!match) return null;
  const [, prog, yr, sec] = match;
  return {
    code: norm,
    programCode: prog,
    programName: "Teknik Informatika",
    batchShort: yr as "24" | "25",
    batchYear: 2000 + Number(yr),
    section: sec,
    semester: computeSemesterForPeriod(norm, academicPeriod),
    academicPeriod,
  };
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
