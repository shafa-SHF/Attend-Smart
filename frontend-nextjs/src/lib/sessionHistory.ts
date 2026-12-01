import type { ClassSession, AttendanceRecord } from "@/lib/api";

export interface SessionWithRecords extends ClassSession {
  records: AttendanceRecord[];
  expanded: boolean;
}

export type SessionStatus = "LIVE" | "CLOSED" | "ENDED";

const KEY = "session_history";

/** Assumed fallback class size when enrolled student count is unavailable. */
export const CLASS_SIZE = 10;

/** Default active duration for a class session when expiresAt is not set (2 hours). */
export const DEFAULT_SESSION_DURATION_MS = 2 * 60 * 60 * 1000;

export function getSessionEndTime(session: ClassSession): Date | null {
  if (session.closedAt) {
    const d = new Date(session.closedAt);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (session.expiresAt) {
    const d = new Date(session.expiresAt);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (session.createdAt) {
    const start = new Date(session.createdAt).getTime();
    if (!Number.isNaN(start)) {
      return new Date(start + DEFAULT_SESSION_DURATION_MS);
    }
  }
  return null;
}

/**
 * Determines whether a session is genuinely LIVE, explicitly CLOSED, or ENDED (past its time window).
 */
export function getSessionStatus(session: ClassSession, nowMs: number = Date.now()): SessionStatus {
  if (!session.isActive) {
    return "CLOSED";
  }
  if (session.closedAt) {
    const closedMs = new Date(session.closedAt).getTime();
    if (!Number.isNaN(closedMs) && nowMs >= closedMs) {
      return "CLOSED";
    }
  }
  const endDate = getSessionEndTime(session);
  if (endDate && nowMs >= endDate.getTime()) {
    return "ENDED";
  }
  return "LIVE";
}

export function isSessionLive(session: ClassSession, nowMs: number = Date.now()): boolean {
  return getSessionStatus(session, nowMs) === "LIVE";
}

export function loadSessionHistory(): SessionWithRecords[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}

/** Stores (or replaces) a closed session so it keeps showing in History. */
export function saveClosedSession(session: ClassSession, records: AttendanceRecord[]) {
  const rest = loadSessionHistory().filter((s) => s.id !== session.id);
  const closed: SessionWithRecords = {
    ...session,
    isActive: false,
    closedAt: session.closedAt || new Date().toISOString(),
    records,
    expanded: false,
  };
  localStorage.setItem(KEY, JSON.stringify([closed, ...rest].slice(0, 100)));
}

export function attendancePercent(records: AttendanceRecord[], expectedCount: number = CLASS_SIZE): number {
  const attended = records.filter((r) => r.status === "PRESENT" || r.status === "LATE").length;
  const denom = Math.max(1, expectedCount, attended);
  return Math.min(100, Math.round((attended / denom) * 100));
}
