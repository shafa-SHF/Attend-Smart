const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";

function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("token");
}

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();
  
  // Do not attach tokens for public auth endpoints to avoid backend 401s if the token is stale
  const isPublicRoute = path.startsWith("/api/auth/");

  const headers: HeadersInit = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
    ...(token && !isPublicRoute ? { Authorization: `Bearer ${token}` } : {}),
  };

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });

  if (!res.ok) {
    let message = `Request failed: ${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.message) message = body.message;
    } catch {
      // ignore json parse errors
    }
    throw new Error(message);
  }

  // 204 No Content
  if (res.status === 204) return undefined as T;

  return res.json() as Promise<T>;
}

// ─── Auth ────────────────────────────────────────────────────────────────────

export interface AuthPayload {
  token: string;
  id: string;
  name: string;
  email: string;
  role: string;
  classCode?: string | null;
  batchYear?: number | null;
  currentSemester?: number | null;
  activeAcademicPeriod?: string | null;
  mustChangePassword?: boolean;
}

export const authApi = {
  login: (email: string, password: string, role?: string) =>
    request<AuthPayload>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password, role }),
    }),

  /**
   * Open student self-registration. The backend always assigns role=STUDENT
   * and auto-enrolls the student in active-period subjects for their batch 24/25 classCode.
   */
  register: (name: string, email: string, password: string, classCode: string) =>
    request<AuthPayload>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password, classCode }),
    }),
};

// ─── Users ───────────────────────────────────────────────────────────────────

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: string;
  classCode?: string | null;
  batchYear?: number | null;
  currentSemester?: number | null;
  activeAcademicPeriod?: string | null;
  activeTermType?: string | null;
  nextQueuedPeriod?: string | null;
  nextQueuedSemester?: number | null;
  programName?: string | null;
  mustChangePassword?: boolean;
}

export const usersApi = {
  me: () => request<UserProfile>("/api/users/me"),
  list: () => request<UserProfile[]>("/api/users"),
  getById: (id: string) => request<UserProfile>(`/api/users/${id}`),
  update: (id: string, data: { name?: string; role?: string; classCode?: string }) =>
    request<UserProfile>(`/api/users/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  delete: (id: string) =>
    request<void>(`/api/users/${id}`, { method: "DELETE" }),
  changeMyPassword: (currentPassword: string, newPassword: string) =>
    request<UserProfile>("/api/users/me/password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  provisionLecturer: (data: {
    name: string;
    email: string;
    temporaryPassword: string;
  }) =>
    request<UserProfile>("/api/users/lecturers", {
      method: "POST",
      body: JSON.stringify(data),
    }),
};

// ─── Subjects & Enrollments ───────────────────────────────────────────────────

export interface Subject {
  id: string;
  code: string;
  name: string;
  lecturerId: string;
  lecturerName?: string;
  lecturerNote?: string | null;
  defaultFloor: string;
  defaultRoom: string;
  schedule: string;
  academicPeriod?: string;
  semester?: number | null;
  activePeriod?: boolean;
  termType?: "ODD" | "EVEN" | null;
  termStatus?: "ACTIVE" | "QUEUED_AFTER_GASAL" | "ARCHIVED" | null;
  classCodes?: string[];
  dayOfWeek?: string;
  startTime?: string;
  endTime?: string;
  timezone?: string;
  enrolledStudentIds: string[];
}

export const subjectsApi = {
  list: (period?: string) =>
    request<Subject[]>(
      period ? `/api/subjects?period=${encodeURIComponent(period)}` : "/api/subjects"
    ),
  getById: (id: string) => request<Subject>(`/api/subjects/${id}`),
  listStudents: () => request<UserProfile[]>("/api/subjects/students"),
  create: (data: {
    code: string;
    name: string;
    lecturerId: string;
    defaultFloor?: string;
    defaultRoom?: string;
    schedule?: string;
    enrolledStudentIds?: string[];
  }) =>
    request<Subject>("/api/subjects", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  update: (
    subjectId: string,
    data: {
      name?: string;
      lecturerId?: string;
      defaultFloor?: string;
      defaultRoom?: string;
      schedule?: string;
    }
  ) =>
    request<Subject>(`/api/subjects/${subjectId}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  updateEnrollments: (subjectId: string, enrolledStudentIds: string[]) =>
    request<Subject>(`/api/subjects/${subjectId}/enrollments`, {
      method: "PUT",
      body: JSON.stringify({ enrolledStudentIds }),
    }),
};

// ─── Sessions ─────────────────────────────────────────────────────────────────

export interface ClassSession {
  id: string;
  subjectId?: string;
  courseCode?: string;
  courseName: string;
  lecturerId: string;
  /** Redacted (null/undefined) for STUDENT callers; use sessionsApi.getLiveQr() on lecturer views. */
  qrCodePayload?: string | null;
  floor: string;
  room: string;
  isActive: boolean;
  createdAt: string;
  expiresAt?: string | null;
  closedAt?: string | null;
}

export interface LiveQrPayload {
  sessionId: string;
  qrCodePayload: string;
  rotationEnabled: boolean;
  stepSeconds: number;
  graceBuckets: number;
  bucket: number;
  issuedAt: string;
  expiresAt?: string | null;
  secondsRemaining: number;
}

export const sessionsApi = {
  create: (data: {
    subjectId?: string;
    courseName: string;
    floor: string;
    room: string;
  }) =>
    request<ClassSession>("/api/sessions", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  listAll: () => request<ClassSession[]>("/api/sessions"),
  listActive: () => request<ClassSession[]>("/api/sessions/active"),
  getById: (id: string) => request<ClassSession>(`/api/sessions/${id}`),
  getLiveQr: (id: string) => request<LiveQrPayload>(`/api/sessions/${id}/qr`),
  close: (id: string) =>
    request<ClassSession>(`/api/sessions/${id}/close`, { method: "POST" }),
};

// ─── Attendance ───────────────────────────────────────────────────────────────

export interface AttendanceRecord {
  id: string;
  studentId: string;
  studentName?: string;
  studentEmail?: string;
  sessionId: string;
  subjectId?: string;
  courseCode?: string;
  courseName?: string;
  timestamp: string;
  status: "PRESENT" | "LATE" | "ABSENT";
  verificationMethods: string[];
  location?: string;
  facePhotoBase64?: string;
}

export interface SystemStats {
  totalStudents: number;
  activeSessions: number;
  avgAttendance: number;
}

export interface FaceVerifyResult {
  verdict: "APPROVED" | "REJECTED";
  score: number;
  faceMatchToken: string | null;
  reason: string;
}

export interface QrVerifyResult {
  qrVerificationToken: string;
  expiresAt: string;
  sessionId: string;
  subjectId?: string;
  courseCode?: string;
  courseName: string;
  floor: string;
  room: string;
}

export const attendanceApi = {
  /**
   * Immediately validate a scanned rotating (or dev-static) QR payload on the server.
   * Returns a short-lived HMAC-signed `qrVerificationToken` bound to studentId + sessionId.
   */
  verifyQr: (qrCodePayload: string) =>
    request<QrVerifyResult>("/api/attendance/verify-qr", {
      method: "POST",
      body: JSON.stringify({ qrCodePayload }),
    }),

  /**
   * Submit a Base64-encoded live snapshot for biometric matching.
   * Returns `faceMatchToken` on APPROVED that must be forwarded to checkIn.
   */
  verifyFace: (imageBase64: string) =>
    request<FaceVerifyResult>("/api/attendance/verify-face", {
      method: "POST",
      body: JSON.stringify({ imageBase64 }),
    }),

  checkIn: (data: {
    qrVerificationToken?: string | null;
    qrCodePayload?: string;
    floor: string;
    room: string;
    faceMatchToken?: string | null;
    faceVerified: boolean;
    livenessVerified: boolean;
    facePhotoBase64?: string;
  }) =>
    request<{ status: string; distanceMeters: number; record: AttendanceRecord }>(
      "/api/attendance/checkin",
      { method: "POST", body: JSON.stringify(data) }
    ),
  byStudent: (studentId: string) =>
    request<AttendanceRecord[]>(`/api/attendance/student/${studentId}`),
  bySession: (sessionId: string) =>
    request<AttendanceRecord[]>(`/api/attendance/session/${sessionId}`),
  listAll: () =>
    request<AttendanceRecord[]>("/api/attendance/all"),
  stats: () => request<SystemStats>("/api/attendance/stats"),
};

