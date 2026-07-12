const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8081";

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
}

export const authApi = {
  login: (email: string, password: string, role?: string) =>
    request<AuthPayload>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password, role }),
    }),

  /**
   * Open student self-registration. The backend always assigns role=STUDENT
   * regardless of any role field in the payload.
   */
  register: (name: string, email: string, password: string) =>
    request<AuthPayload>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    }),
};

// ─── Users ───────────────────────────────────────────────────────────────────

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: string;
}

export const usersApi = {
  me: () => request<UserProfile>("/api/users/me"),
  list: () => request<UserProfile[]>("/api/users"),
  getById: (id: string) => request<UserProfile>(`/api/users/${id}`),
  update: (id: string, data: { name?: string; role?: string }) =>
    request<UserProfile>(`/api/users/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  delete: (id: string) =>
    request<void>(`/api/users/${id}`, { method: "DELETE" }),
};

// ─── Sessions ─────────────────────────────────────────────────────────────────

export interface ClassSession {
  id: string;
  courseName: string;
  lecturerId: string;
  qrCodePayload: string;
  floor: string;
  room: string;
  isActive: boolean;
  createdAt: string;
}

export const sessionsApi = {
  create: (data: {
    courseName: string;
    floor: string;
    room: string;
  }) =>
    request<ClassSession>("/api/sessions", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  listActive: () => request<ClassSession[]>("/api/sessions/active"),
  getById: (id: string) => request<ClassSession>(`/api/sessions/${id}`),
  close: (id: string) =>
    request<ClassSession>(`/api/sessions/${id}/close`, { method: "POST" }),
};

// ─── Attendance ───────────────────────────────────────────────────────────────

export interface AttendanceRecord {
  id: string;
  studentId: string;
  sessionId: string;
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

export const attendanceApi = {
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
    qrCodePayload: string;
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

