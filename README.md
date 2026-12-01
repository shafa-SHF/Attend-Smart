# AttendSmart

**AttendSmart** is a full-stack, multi-factor student attendance platform built with **Quarkus (Java 21 + MongoDB)** and **Next.js (React 19 + TypeScript + Tailwind CSS)**.

Lecturers broadcast live class sessions with **auto-rotating HMAC-signed QR codes**, while enrolled students check in through a **QR scan -> location check -> face verification** pipeline—with role-based dashboards for **Students**, **Lecturers**, and **Admins**.

---

## Key Features

### Security & Rotating QR Attendance
- **Dynamic Rotating QR Codes (20s interval + 1-bucket grace):** Each `ClassSession` generates a per-session secret (`qrSecret`, never serialized to clients) and derives compact HMAC-SHA256 tokens (`ATTEND:<sessionId>:<bucket>:<sig>`) every 20 seconds. Validation uses constant-time comparison and accepts `currentBucket` or `currentBucket - 1`.
- **Locked-Down Student Session Endpoints:** `GET /api/sessions`, `GET /api/sessions/active`, and `GET /api/sessions/{id}` strip `qrCodePayload` and `qrSecret` for `STUDENT` callers. Live QR codes are served exclusively from the lecturer/admin-owned `GET /api/sessions/{id}/qr` endpoint.
- **Immediate Scan Verification & Signed Tickets:** `/student/scan` immediately validates scanned QRs via `POST /api/attendance/verify-qr` and receives a short-lived HMAC-SHA256 `qrVerificationToken` (bound to `studentId` and `sessionId`), so multi-step face verification succeeds cleanly even when the classroom QR rotates mid-flow. `faceMatchToken` is likewise HMAC-SHA256 signed.
- **Single Active Session per Subject:** Starting a new session automatically closes any prior open session for the same subject, preventing duplicate active session banners.
- **Late & Duplicate Detection:** Check-ins more than 15 minutes after session start are recorded as **LATE** (instead of **PRESENT**), and duplicate check-ins for the same student and session are rejected (`409 Conflict`).

### Class Cohorts, Academic Terms & Governance
- **Informatics Engineering (`TI`) Batches 24 & 25 Only:** Supports `TI24T`, `TI24I` (Batch 2024 -> **Semester 5** in `2026/2027 Gasal`) and `TI25T`, `TI25I` (Batch 2025 -> **Semester 3** in `2026/2027 Gasal`). Non-TI cohorts and batch `26` (`2026`) are strictly rejected.
- **Odd (`Gasal`) Ongoing / Even (`Genap`) Queued:** `2026/2027 Gasal` (Odd) is the active term with auto-enrollment for `TI24T` subjects (keeping `TI25T` isolated until its own subjects are assigned). Even (`Genap`) subjects remain staged as queued after Gasal, and prior Odd (`2025/2026 Gasal`) subjects remain archived.
- **Admin-Only Class Changes & Read-Only History:** Students view their class, batch, and semester as read-only; only Admins can reassign a student's class via `PUT /api/users/{id}`, which syncs **only** the current active period (`2026/2027 Gasal`). Past/queued terms cannot be modified (`403 Forbidden`), while historical classes and attendance records remain viewable and exportable as PDF/CSV.

### Role-Based Dashboards
- **Student Portal (`/student/*`):** Live WIB countdown to the next scheduled class or active session window, enrolled class list with academic period selector, QR camera/image scanner, liveness + face verification, read-only profile, and attendance history with PDF export.
- **Lecturer Portal (`/lecturer/*`):** Control room for broadcasting sessions, auto-refreshing rotating QR display with live countdown bar, real-time Present / Late / Not Checked In counts, active roster management, and session history with CSV/PDF exports.
- **Admin Console (`/admin/dashboard`):** System metrics, user management (including TI batch 24/25 class assignment and lecturer provisioning with forced first-login password change), subject & class-grouped roster management (locked read-only on non-active terms), and check-in monitoring with face snapshots.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Backend (`backend-quarkus`)** | Java 21, Quarkus 3.37.1, MongoDB Panache, SmallRye JWT, RESTEasy / Jackson, Maven Wrapper (`mvnw` / `mvnw.cmd`) |
| **Frontend (`frontend-nextjs`)** | Next.js 16 (App Router + Turbopack), React 19, TypeScript, Tailwind CSS 4, `html5-qrcode`, `qrcode.react`, `jsPDF` + `jspdf-autotable` |
| **Database & Infra** | MongoDB 7.0 (local via Docker Compose or MongoDB Atlas), Docker & Docker Compose |

---

## Project Structure

```text
attendsmart-workspace/
├── backend-quarkus/
│   ├── src/main/java/com/attendsmart/
│   │   ├── model/
│   │   │   ├── AttendanceRecord.java
│   │   │   ├── ClassSession.java
│   │   │   ├── Subject.java
│   │   │   └── User.java
│   │   ├── resource/
│   │   │   ├── AttendanceResource.java       # /api/attendance/* (verify-qr, verify-face, checkin, records, stats)
│   │   │   ├── AuthResource.java             # /api/auth/login & /register
│   │   │   ├── ClassSessionResource.java     # /api/sessions/* (create, active, /{id}/qr, close)
│   │   │   ├── SubjectResource.java          # /api/subjects/* (period filter, CRUD, enrollments)
│   │   │   └── UserResource.java             # /api/users/* (me, admin CRUD, lecturer provisioning)
│   │   ├── security/
│   │   │   └── QrSecurityService.java        # Rotating HMAC-SHA256 QR & signed token verification
│   │   ├── service/
│   │   │   └── ClassCohortService.java       # TI batch 24/25 validation, semester math, active-term sync
│   │   └── util/
│   │       └── DatabaseSeeder.java           # Idempotent seeding of TI curriculum, lecturers, & cohorts
│   ├── src/main/resources/
│   │   ├── application.properties            # Env-driven MongoDB, JWT, CORS, QR & term config
│   │   ├── privateKey.pem                    # Dev JWT signing key (rotate for production)
│   │   └── publicKey.pem                     # Dev JWT verification key
│   ├── .env.example                          # Template for local backend-quarkus/.env (gitignored)
│   └── pom.xml
│
├── frontend-nextjs/
│   ├── src/
│   │   ├── app/
│   │   │   ├── login/page.tsx                # Role-tabbed login, TI student registration, password reset
│   │   │   ├── register/page.tsx             # Redirects to /login?view=register
│   │   │   ├── student/                      # dashboard, scan, verify, records, profile
│   │   │   ├── lecturer/                     # dashboard, live-panel, active-session, history
│   │   │   └── admin/dashboard/page.tsx      # Admin console (stats, subjects/rosters, users, check-ins)
│   │   ├── components/
│   │   │   ├── RotatingQrDisplay.tsx         # Live polling QR widget with 20s refresh countdown
│   │   │   ├── ClassRosterSelector.tsx       # TI batch 24/25 grouped roster picker
│   │   │   ├── QrScanner.tsx
│   │   │   ├── Header.tsx, ProfileMenu.tsx, StudentNavbar.tsx, LecturerNavbar.tsx, AdminNavbar.tsx
│   │   ├── lib/
│   │   │   ├── api.ts                        # Typed REST client
│   │   │   ├── classCohorts.ts               # TI 24/25 cohorts, term status, WIB countdown helpers
│   │   │   ├── sessionExport.ts              # CSV & PDF session report exports
│   │   │   └── sessionHistory.ts
│   │   └── middleware.ts                     # Role-based route protection
│   ├── .env.example                          # Template for local frontend-nextjs/.env.local (gitignored)
│   └── package.json
│
├── docker-compose.yml                        # MongoDB (27017) + Backend (8080) + Frontend (3000)
└── .gitignore
```

---

## Local Development Setup

### Prerequisites
- **Java 21**
- **Node.js 20+** and **npm**
- **MongoDB 7.0** (local or MongoDB Atlas) — or **Docker & Docker Compose**

### 1. Configure Environment Files (Never Commit Secrets)

**Backend** — copy `backend-quarkus/.env.example` to `backend-quarkus/.env` (gitignored):
```bash
cp backend-quarkus/.env.example backend-quarkus/.env
```
Set your `QUARKUS_MONGODB_CONNECTION_STRING` (local `mongodb://localhost:27017/attendsmart` or MongoDB Atlas URI) and `ATTENDSMART_TOKEN_HMAC_SECRET`.

Key configuration toggles in `backend-quarkus/src/main/resources/application.properties` (overridable via `.env`):
- `attendsmart.qr.rotation-enabled=true` (set `false` only for static QR local testing)
- `attendsmart.qr.step-seconds=20`
- `attendsmart.qr.grace-buckets=1`
- `attendsmart.qr.verification-token-ttl-seconds=300`
- `attendsmart.academic.active-period=2026/2027 Gasal`

**Frontend** — copy `frontend-nextjs/.env.example` to `frontend-nextjs/.env.local` (gitignored):
```bash
cp frontend-nextjs/.env.example frontend-nextjs/.env.local
```
```env
NEXT_PUBLIC_API_URL=http://localhost:8080
```

### 2. Run Locally

**Terminal 1 — MongoDB** (skip if using MongoDB Atlas):
```bash
docker-compose up -d mongodb
```

**Terminal 2 — Backend (Quarkus on port `8080`):**
```bash
cd backend-quarkus
./mvnw quarkus:dev        # macOS / Linux
.\mvnw.cmd quarkus:dev    # Windows PowerShell
```
API runs at `http://localhost:8080`.

**Terminal 3 — Frontend (Next.js on port `3000`):**
```bash
cd frontend-nextjs
npm install
npm run dev
```
Web app runs at `http://localhost:3000`.

### Option B — Docker Compose (All-in-One)
```bash
docker-compose up --build
```
Starts MongoDB (`27017`), Quarkus Backend (`8080`), and Next.js Frontend (`3000`).

---

## Seeded Accounts (Development)

On startup, `DatabaseSeeder` idempotently seeds development accounts (default password `password` for admin/students; initial temporary password `TempPass#2026` for lecturers, configurable via environment variables):

| Role | Example Email | Notes |
|---|---|---|
| **Admin** | `admin@attendsmart.com` | Full user, class cohort, subject & roster management |
| **Lecturer** | `shafa.lecturer@attendsmart.edu`, `tariq.lecturer@attendsmart.edu`, and seeded Universitas Nusa Putra TI lecturers (`*@nusaputra.ac.id`) | First sign-in prompts for password change (`mustChangePassword`) |
| **Student (TI Batch 24 — Sem 5)** | `student@attendsmart.com`, `maya.patel@attendsmart.com`, `raka.pratama@attendsmart.edu` (`TI24T`) | Auto-enrolled in active `2026/2027 Gasal` `TI24T` subjects |
| **Student (TI Batch 25 — Sem 3)** | `siti.nurhaliza@nusaputra.ac.id`, `dimas.pratama@nusaputra.ac.id` (`TI25T`) | Kept separate from `TI24T`'s Semester 5 subjects |

---

## API Overview

| Method | Endpoint | Roles | Description |
|---|---|---|---|
| `POST` | `/api/auth/login` | Public | Authenticate and receive JWT + cohort/semester metadata |
| `POST` | `/api/auth/register` | Public | Self-register a `STUDENT` with a TI batch 24/25 `classCode` |
| `GET` | `/api/users/me` | All | Get authenticated profile (batch, semester, active & queued terms) |
| `POST` | `/api/users/me/password` | All | Rotate own password |
| `GET` / `PUT` / `DELETE` | `/api/users`, `/api/users/{id}` | Admin | Manage users; Admin-only `classCode` reassignment syncs active term only |
| `POST` | `/api/users/lecturers` | Admin | Provision a lecturer with temporary password |
| `GET` | `/api/subjects?period=...` | All | Role-filtered subjects (`2026/2027 Gasal`, `2025/2026 Genap`, `2025/2026 Gasal`, `ALL`) |
| `POST` / `PUT` | `/api/subjects`, `/api/subjects/{id}` | Admin | Create/edit subjects (current active period only; past/queued return `403`) |
| `PUT` | `/api/subjects/{id}/enrollments` | Admin, Assigned Lecturer | Update subject roster (current active period only) |
| `POST` | `/api/sessions` | Lecturer, Admin | Broadcast a live session (active period only; auto-closes prior open session for same subject) |
| `GET` | `/api/sessions/active`, `/api/sessions` | All | Role-filtered sessions (`qrCodePayload` & `qrSecret` stripped for `STUDENT`) |
| `GET` | `/api/sessions/{id}/qr` | Lecturer (owner), Admin | Fetch current rotating HMAC QR payload and countdown metadata |
| `POST` | `/api/sessions/{id}/close` | Lecturer (owner), Admin | Close an active session |
| `POST` | `/api/attendance/verify-qr` | Student, Admin | Immediately validate rotating QR and issue signed `qrVerificationToken` |
| `POST` | `/api/attendance/verify-face` | Student, Admin | Verify webcam snapshot and issue signed `faceMatchToken` |
| `POST` | `/api/attendance/checkin` | Student, Admin | Record attendance (`PRESENT` / `LATE`) with `qrVerificationToken` + `faceMatchToken` |
| `GET` | `/api/attendance/student/{id}`, `/session/{id}`, `/all`, `/stats` | Authenticated / Admin | Read-only attendance history and stats |

---

## Security Notes Before Deploying
- Never commit `.env`, `.env.local`, `fix_mongo.ps1`, or real database passwords.
- Set a strong `ATTENDSMART_TOKEN_HMAC_SECRET` and replace the development RSA keypair (`privateKey.pem` / `publicKey.pem`) before production deployment.
