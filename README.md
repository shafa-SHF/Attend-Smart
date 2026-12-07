# AttendSmart

**AttendSmart** is a full-stack, multi-factor university attendance platform built with **Java Quarkus (`backend-quarkus`) + MongoDB** and **Next.js + TypeScript (`frontend-nextjs`)**.

Designed around **Universitas Nusa Putra — Informatics Engineering (`Teknik Informatika / TI`)**, AttendSmart enables lecturers to broadcast live classroom sessions with **auto-rotating HMAC-signed QR codes**, while Batch 2024 students check in through a verified **Rotating QR Scan → Location / Geofence Check → Guided Face Check + 360° Surroundings Pan** pipeline.

---

## Architecture & Tech Stack

| Layer | Technologies |
|---|---|
| **Backend (`backend-quarkus`)** | Java 21, Quarkus `3.37.1`, MongoDB Panache, SmallRye JWT (RSA-signed JWTs), RESTEasy / Jackson, Maven Wrapper (`mvnw` / `mvnw.cmd`) |
| **Frontend (`frontend-nextjs`)** | Next.js `16.2.10` (App Router + Turbopack), React `19.2.4`, TypeScript 5, Tailwind CSS 4, `html5-qrcode`, `qrcode.react`, `jsPDF` + `jspdf-autotable` |
| **Database & Infrastructure** | MongoDB `7.0` (local via Docker Compose or MongoDB Atlas), Docker & Docker Compose |

### High-Level Architecture
- **`backend-quarkus` (`http://localhost:8080`):** Stateless REST API secured with SmallRye JWT (`@RolesAllowed` per role) and HTTP auth policies (`/api/auth/*` public; all other `/api/*` routes authenticated). Persists users, subjects, class offerings, live sessions, and attendance records in MongoDB (`attendsmart` database).
- **`frontend-nextjs` (`http://localhost:3000`):** Role-scoped Next.js App Router application with edge middleware (`src/middleware.ts`) enforcing role access (`/student/*`, `/lecturer/*`, `/admin/*`) and mandatory first-login password rotation for provisioned lecturers.

---

## Core Features & Role Workflows

### 1. Authentication, Batch 2024 Validation & Autofill
- **Strict Batch 2024 (`TI24T` / `TI24I`) Scope:** Active registration, dropdowns, and class lists are scoped strictly to **Batch 2024 Informatics Engineering cohorts** (`TI24T` Regular and `TI24I` International, Semester 5 in `2026/2027 Gasal`). Non-2024 batches and non-TI cohorts are rejected on registration and hidden from active views.
- **Batch 2024 University ID (NIM) & Password Validation:** Student registration (`/login` → **Create Account** and `POST /api/auth/register`) validates a Batch 2024 university ID (`2024\d{4,8}` or `TI24...`) on both frontend and backend, locks `batchYear = 2024` and the selected `TI24*` cohort, requires a password of at least 8 characters with confirmation, and stores passwords securely hashed on the server.
- **Multi-Student Batch 2024 Autofill:** The `/login` portal (Sign In and Create Account) includes a **Batch 2024 Autofill ID** helper backed by `GET /api/auth/batch2024-students` to select or cycle across available Batch 2024 student records (auto-filling university ID, name, email, and `TI24*` class) while still allowing manual entry for any Batch 2024 student.
- **Role-Based Auth & Password Rotation:** Supports `STUDENT`, `LECTURER`, and `ADMIN` roles. Seeded or admin-provisioned lecturer accounts require a password change on first login (`mustChangePassword`), and Admins can trigger password resets from the Admin Console (`POST /api/users/{id}/reset-password`).

### 2. Universitas Nusa Putra Informatics Engineering (TI) Curriculum (`2026/2027 Gasal`)
On startup, `DatabaseSeeder` idempotently initializes real **Universitas Nusa Putra (`@nusaputra.ac.id`)** TI lecturers and the active **`2026/2027 Gasal`** Batch 2024 curriculum (archiving legacy demo subjects out of the active view):

| Code | Course Title | Assigned Lecturer | Schedule (WIB) |
|---|---|---|---|
| `TI-PCD` | Pengolahan Citra Digital | Niko Suwaryo, S.Kom., M.Sc | Friday, 16:00 – 18:30 |
| `TI-EP` | Etika Profesi | Dr. Ir. Iwan Setiawan, MT, MSi, MM, MCSA, SMIEEE, IPM., ASEAN Eng., APEC Eng. | Monday, 16:00 – 17:40 |
| `TI-MP` | Metodologi Penelitian | Ivana Lucia Kharisma, M.Kom | Thursday, 13:00 – 15:30 |
| `TI-PPL` | Proyek Perangkat Lunak | Assoc. Prof. Dr. Adhi Kusnadi, ST, M.Si. | Thursday, 16:00 – 18:30 |
| `TI-MPTI` | Manajemen Proyek Teknologi Informasi | Handala Simetris Harahap, ST., M.T.I | Friday, 13:00 – 14:40 |
| `TI-BDAI` | Big Data Architecture and Infrastructure | Asril Basry, M.Kom | Wednesday, 13:00 – 14:40 |
| `TI-TB` | Teknologi Blockchain | Ir. Somantri, S.T, M.Kom | Friday, 08:00 – 09:40 |

Multi-term viewing is supported (`2026/2027 Gasal` active, plus prior/even terms viewable as read-only history).

### 3. Multi-Factor Attendance Check-In Pipeline
1. **Dynamic Rotating QR Scan (`/student/scan`):**
   - Each live `ClassSession` holds a server-only per-session `qrSecret` and rotates HMAC-SHA256 QR payloads (`ATTEND:<sessionId>:<bucket>:<sig>`) every **20 seconds** with a **1-bucket grace window**.
   - Student session endpoints strip `qrCodePayload` and `qrSecret`; live QR payloads are served exclusively from `GET /api/sessions/{id}/qr` for the owning lecturer or admin.
   - Students can scan live via webcam (`html5-qrcode`) or upload a QR image fallback. Scanning automatically identifies the matching class session from the QR payload even when multiple enrolled sessions are live, calls `POST /api/attendance/verify-qr`, and receives a short-lived HMAC-signed `qrVerificationToken`.
2. **Location / Geofence Validation:**
   - Validates classroom floor/room and campus geofence proximity as part of the check-in pipeline before completing identity verification.
3. **Two-Step Face Check + 360° Surroundings Pan (`/student/verify`):**
   - **Step 1 — Face Check:** Confirms an active live camera stream, guides the student to frame their face, calls `POST /api/attendance/verify-face`, and issues a signed `faceMatchToken`.
   - **Step 2 — 360° Surroundings Pan:** Guides the student through a continuous room sweep (**Left → Room Sweep → Right**) tracked via real-time canvas frame-delta motion detection while capturing surroundings snapshots (`SURROUNDINGS_360`).
   - **Final Check-In:** Final submission (`POST /api/attendance/checkin`) unlocks only after both steps complete, recording `PRESENT` (or `LATE` if >15 minutes after session start), blocking duplicates (`409 Conflict`), and syncing back to `/student/dashboard`.

### 4. Role Dashboards
- **Student Portal (`/student/*`):**
  - `/student/dashboard`: Live WIB countdown to the next scheduled class or active session, Batch 2024 enrolled class cards, and real-time `CHECKED IN` / `LIVE` badges.
  - `/student/scan` & `/student/verify`: Responsive full-width QR scanner and guided Face + 360° Surroundings verification workflow.
  - `/student/records`: Enrolled subject statistics alongside a scannable Recent Sessions log featuring chronological session labels (`Session #N`), date + WIB time, room details, status tabs (`ALL SESSIONS`, `PRESENT`, `ABSENT`), a subject filter dropdown, and PDF report export.
  - `/student/profile`: Read-only Batch 2024 cohort/university ID/semester details and personal password update.
- **Lecturer Portal (`/lecturer/*`):**
  - `/lecturer/dashboard`: Academic term filter (defaulting to `2026/2027 Gasal`), **Next Scheduled Session** hero banner with direct **Generate QR** launch, and class offering cards scoped strictly to the signed-in lecturer's assigned courses.
  - `/lecturer/live-panel` & `/lecturer/active-session`: Start/close live sessions (auto-closing any prior open session for the same subject), display the auto-refreshing rotating QR code with countdown bar, and monitor real-time Present / Late / Not Checked In counts.
  - `/lecturer/history`: Completed session archive with CSV and PDF attendance exports.
- **Admin Console (`/admin/dashboard`):**
  - System-wide metrics, live session monitoring, and attendance check-in audit log with student face thumbnails masked by default for privacy (with an admin **Show / Hide Faces** audit toggle).
  - User management: create/edit accounts, provision lecturers with first-login password rotation, reset user passwords, and perform Admin-only Batch 2024 (`TI24T` / `TI24I`) class reassignments (syncing only the active term).
  - Subject & class offering management with grouped Batch 2024 roster assignment (`ClassRosterSelector`), enforcing read-only locks (`403 Forbidden`) on non-active academic terms.

---

## 📱 Student Portal Walkthrough

### 1. Multi-Role Authentication & Login
![Student Login](./screenshots/localhost_3000_login.png)
* **Role-Based Access:** Unified login portal supporting **Student**, **Lecturer**, and **Admin** roles.
* **Quick Demo Testing:** Includes Batch 2024 Quick Autofill and mock biometric login options for rapid testing alongside standard email/password authentication.
* **Security Enforcement:** Displays active multi-factor authentication notices (`QR + GPS + Biometrics`) and authentication logging.

---

### 2. Student Dashboard
![Student Dashboard](./screenshots/localhost_3000_student_dashboard.png)
* **Live Session Countdown:** Real-time countdown timer (`DD:HH:MM:SS`) highlighting the next scheduled lecture, room location, and lecturer.
* **One-Tap Check-In:** Prominent **Scan QR to Check In** card to launch the multi-factor attendance workflow.
* **Enrolled Course Overview:** Lists all active semester subjects with schedule details, assigned rooms, and live attendance status badges (`PRESENT`, `ABSENT`, or active term status).

---

### 3. QR Code Scanner
![QR Scanner](./screenshots/localhost_3000_student_scan.png)
* **Dual Input Modes:** Supports live webcam scanning of the lecturer's rotating QR code or uploading a QR screenshot/image directly.
* **Step-by-Step Progress Tracker:** Guides students visually through **QR Scan → Location → Identity**.

---

### 4. Multi-Factor Proctored Verification (Geofence, Face & 360° Pan)
| Step 1: Live Face Framing | Step 2: 360° Room Sweep | Verification Confirmed |
| :---: | :---: | :---: |
| ![Face Check](./screenshots/WhatsApp%20Image%202026-12-07%20at%2010.19.51%20PM.jpeg) | ![360 Pan](./screenshots/WhatsApp%20Image%202026-12-07%20at%2010.20.14%20PM.jpeg) | ![Verified](./screenshots/localhost_3000_student_verify%20%282%29.png) |

* **GPS Geofence Validation:** Automatically verifies whether the student is inside the designated classroom boundary (`Inside Class Geofence (Pass)`).
* **Live Face Check:** Captures and verifies the student's live facial framing inside an on-screen oval guide.
* **360° Surroundings Pan:** Requires a guided `Left → Room Sweep → Right` camera pan to ensure physical presence in the classroom and prevent proxy attendance.
* **Instant Confirmation:** Marks the student as `PRESENT` upon passing all checks.

---

### 5. Attendance Records, Analytics & Profile
| Attendance Analytics & History | Student Profile Modal |
| :---: | :---: |
| ![Attendance Records](./screenshots/localhost_3000_student_records.png) | ![Student Profile](./screenshots/localhost_3000_student_records%20%281%29.png) |

* **Automated Low-Attendance Alerts:** Flags subjects falling below the required **80% attendance threshold** to help students avoid exam eligibility issues.
* **Subject-Wise Breakdown:** Visual progress bars and attendance percentages for every enrolled course, plus a **PDF Export** option.
* **Audit-Ready Session Logs:** Filterable session history (`All`, `Present`, `Absent`) showing exact check-in timestamps and verification methods (`QR + GPS + FACE + SURROUNDINGS_360`).
* **Student Profile View:** Quick-access modal displaying student account metadata (Name, Email, Role, and Student ID).

---

## 👨‍🏫 Lecturer Portal Walkthrough

### 1. Provisioned Lecturer Authentication
![Lecturer Login](./screenshots/localhost_3000_login%20%282%29.png)
* **Admin-Provisioned Access:** Lecturer accounts are strictly provisioned by the system administrator to prevent unauthorized session creation.
* **First-Time Password Setup:** Enforces personal password initialization upon initial login alongside standard security logging.

---

### 2. Lecturer Control Room (Dashboard)
![Lecturer Control Room](./screenshots/localhost_3000_lecturer_dashboard.png)
* **Next Scheduled Session Countdown:** Displays a live countdown (`DD:HH:MM:SS`) to the upcoming lecture with one-click **Generate QR** deployment.
* **Custom Session Deployment:** Allows lecturers to launch ad-hoc or rescheduled sessions by selecting the active subject, floor, and classroom.
* **Assigned Classes & Roster Preview:** Lists active term courses filtered by cohort (`TI24T` / `TI24I`) with quick access to enrolled student rosters.

---

### 3. Live Session & Dynamic Rotating QR Code
![Live Session QR](./screenshots/localhost_3000_lecturer_dashboard%20%281%29.png)
* **Anti-Proxy Dynamic QR:** Generates a session QR code that **auto-rotates every 20 seconds** to prevent students from sharing QR photos outside the classroom.
* **Real-Time Attendance Counters:** Tracks **Present**, **Late** (after the 15-minute grace window), and **Not Checked In** counts live as students verify.
* **Live Student Feed:** Streams verified student check-ins in real time until the lecturer closes the session.

---

### 4. Session History, Reporting & Lecturer Profile
| Session History & Exports | Lecturer Profile Modal |
| :---: | :---: |
| ![Session History](./screenshots/localhost_3000_lecturer_history.png) | ![Lecturer Profile](./screenshots/localhost_3000_lecturer_history%20%281%29.png) |

* **Comprehensive Session Audit:** Tracks total sessions held, live vs. closed status, unique session codes (`ATTEND-XXXXXXXX`), and overall attendance percentages.
* **Search & Multi-Filter Controls:** Filter historical sessions by course, QR code, room, or date range (`Today`, `Last 7 Days`, `Last 30 Days`).
* **One-Click Report Exports:** Export attendance records directly to **CSV** or **PDF** for academic reporting.
* **Lecturer Profile View:** Quick-access modal displaying lecturer credentials (Name, Institutional Email, Role, and ID).

---

## 🛡️ Admin Portal Walkthrough

### 1. Strict Administrator Authentication
![Admin Login](./screenshots/localhost_3000_login_admin.png)
* **Role-Enforced Security:** Validates both credentials and explicit `ADMIN` role privileges before granting access, blocking unauthorized student or lecturer logins.
* **Controlled Provisioning:** Administrator accounts can only be provisioned directly by an existing system administrator.

---

### 2. Admin Console Overview
![Admin Dashboard](./screenshots/localhost_3000_admin_dashboard.png)
* **System-Wide Metrics:** Real-time KPI cards displaying **Total Students**, **Total Lecturers**, **Active Sessions**, and overall **Average Attendance**.
* **Centralized Navigation:** Instant tab switching across **Dashboard**, **Subjects**, **Users**, and **Check-ins**.

---

### 3. Subject Offerings, Course Creation & Roster Management
| Course Offerings Overview | Add New Subject | Manage Subject Enrollments |
| :---: | :---: | :---: |
| ![Subjects List](./screenshots/localhost_3000_admin_dashboard%20%281%29.png) | ![Add Subject](./screenshots/localhost_3000_admin_dashboard%20%282%29.png) | ![Manage Roster](./screenshots/localhost_3000_admin_dashboard%20%283%29.png) |

* **Term & Cohort Filtering:** Manage Batch 2024 Informatics Engineering offerings (`TI24T` Regular and `TI24I` International) across active and queued semesters.
* **Course Catalog Provisioning:** Create new subjects with course codes, assigned lecturers, classroom floor/room mappings, and automatic cohort enrollment.
* **Granular Roster Control:** Assign or update student enrollments per class cohort (`TI24T` / `TI24I`) or individual student level.

---

### 4. User Management & Lecturer Provisioning
| User Directory & Role Filters | Provision Lecturer Account |
| :---: | :---: |
| ![User Management](./screenshots/localhost_3000_admin_dashboard%20%284%29.png) | ![Create Lecturer](./screenshots/localhost_3000_admin_dashboard%20%285%29.png) |

* **Unified User Directory:** Search and filter all registered accounts by role (`All`, `Students`, `Lecturers`, `Admins`) with batch tags and password reset indicators.
* **Admin-Provisioned Lecturer Onboarding:** Dedicated provisioning modal to create verified lecturer accounts with an initial temporary password that requires updating on first sign-in.

---

### 5. Live Multi-Factor Audit Log & Admin Profile
| Live Check-in Verification Feed | System Admin Profile Modal |
| :---: | :---: |
| ![Live Check-ins](./screenshots/localhost_3000_admin_dashboard%20%286%29.png) | ![Admin Profile](./screenshots/localhost_3000_admin_dashboard%20%288%29.png) |

* **Real-Time Verification Audit:** Streams every student check-in with timestamps, room locations, attendance status (`PRESENT` / `LATE`), and completed verification badges (`QR`, `GPS`, `FACE`, `SURROUNDINGS_360`).
* **Privacy-First Face Masking:** Student face thumbnails are masked by default for privacy with a neutral `PRIVATE` placeholder, paired with an admin **Show / Hide Faces** audit toggle in the header so snapshots are revealed only when actively auditing.
* **Admin Profile View:** Quick-access modal displaying administrator identity details (Name, Email, Role, and Admin ID).

---

## Project Structure

```text
attendsmart-workspace/
├── backend-quarkus/
│   ├── src/main/java/com/attendsmart/
│   │   ├── model/
│   │   │   ├── AttendanceRecord.java         # Check-in record (PRESENT/LATE, face + 360° surroundings metadata)
│   │   │   ├── ClassOffering.java            # Term & cohort-scoped course offering model
│   │   │   ├── ClassSession.java             # Live session with server-only rotating qrSecret
│   │   │   ├── Subject.java                  # Course metadata, schedule, room, & enrolled student roster
│   │   │   └── User.java                     # User account, role, universityId, Batch 2024 classCode
│   │   ├── resource/
│   │   │   ├── AttendanceResource.java       # /api/attendance/* (verify-qr, verify-face, checkin, records, stats)
│   │   │   ├── AuthResource.java             # /api/auth/login, /register, /batch2024-students
│   │   │   ├── ClassSessionResource.java     # /api/sessions/* (create, active, /{id}/qr, /{id}/close)
│   │   │   ├── SubjectResource.java          # /api/subjects/* (period/offering filters, CRUD, enrollments)
│   │   │   └── UserResource.java             # /api/users/* (me, password, admin CRUD, lecturers, reset-password)
│   │   ├── security/
│   │   │   └── QrSecurityService.java        # Rotating HMAC-SHA256 QR & signed verification tokens
│   │   ├── service/
│   │   │   └── ClassCohortService.java       # Batch 2024 (TI24*) & university ID validation, active-term sync
│   │   └── util/
│   │       └── DatabaseSeeder.java           # Idempotent seeding of TI curriculum, lecturers, & Batch 2024 students
│   ├── src/main/resources/
│   │   ├── application.properties            # Env-driven MongoDB, JWT, CORS, QR rotation, & active term config
│   │   ├── privateKey.pem                    # Local dev JWT signing key (replace for production)
│   │   └── publicKey.pem                     # Local dev JWT verification key (replace for production)
│   ├── .env.example                          # Template for local backend-quarkus/.env (gitignored)
│   └── pom.xml
│
├── frontend-nextjs/
│   ├── src/
│   │   ├── app/
│   │   │   ├── login/page.tsx                # Role-tabbed Sign In, Batch 2024 Create Account, Autofill ID, password reset
│   │   │   ├── register/page.tsx             # Redirects to /login?view=register
│   │   │   ├── student/                      # dashboard, scan, verify (Face + 360° Pan), records, profile
│   │   │   ├── lecturer/                     # dashboard, live-panel, active-session, history
│   │   │   └── admin/dashboard/page.tsx      # Admin console (metrics, live sessions, subjects, users, check-ins)
│   │   ├── components/
│   │   │   ├── RotatingQrDisplay.tsx         # Live polling rotating QR widget with countdown bar
│   │   │   ├── ClassRosterSelector.tsx       # Batch 2024 TI24* grouped student roster picker
│   │   │   ├── QrScanner.tsx                 # Camera QR reader helper
│   │   │   ├── Header.tsx, ProfileMenu.tsx, StudentNavbar.tsx, LecturerNavbar.tsx, AdminNavbar.tsx
│   │   ├── lib/
│   │   │   ├── api.ts                        # Typed REST API client
│   │   │   ├── classCohorts.ts               # Batch 2024 TI cohort definitions, term labels, WIB schedule helpers
│   │   │   ├── sessionExport.ts              # CSV & PDF attendance report exporters
│   │   │   └── sessionHistory.ts             # Session history grouping & formatting utilities
│   │   └── middleware.ts                     # Role route protection & forced password change guard
│   ├── .env.example                          # Template for local frontend-nextjs/.env.local (gitignored)
│   └── package.json
│
├── docker-compose.yml                        # MongoDB (27017) + Quarkus Backend (8080) + Next.js Frontend (3000)
└── README.md
```

---

## Running Locally & Setup

### Prerequisites
- **Java 21** (JDK 21)
- **Node.js 20+** and **npm**
- **MongoDB 7.0** (local container via Docker Compose or a MongoDB Atlas cluster)

### 1. Configure Environment Variables

Never commit real secrets, connection strings, or passwords to version control. Both `.env` and `.env.local` are gitignored.

**Backend (`backend-quarkus/.env`):**
Copy the template and fill in your own local values:
```bash
cp backend-quarkus/.env.example backend-quarkus/.env
```

Required / configurable environment variables (see `backend-quarkus/src/main/resources/application.properties`):

| Variable | Purpose | Example Placeholder |
|---|---|---|
| `QUARKUS_MONGODB_CONNECTION_STRING` | Local MongoDB or MongoDB Atlas URI | `mongodb://localhost:27017/attendsmart` |
| `ATTENDSMART_TOKEN_HMAC_SECRET` | Secret used to sign rotating QR & verification tokens | `<generate-strong-random-secret>` |
| `ATTENDSMART_ACTIVE_PERIOD` | Active academic term for enrollment & live sessions | `2026/2027 Gasal` |
| `ATTENDSMART_QR_ROTATION_ENABLED` | Enable/disable rotating QR codes (`true` recommended) | `true` |
| `ATTENDSMART_QR_STEP_SECONDS` | QR rotation interval in seconds | `20` |
| `ATTENDSMART_QR_GRACE_BUCKETS` | Previous bucket grace count for clock/network skew | `1` |
| `ATTENDSMART_QR_VERIFY_TTL_SECONDS` | Validity window for signed `qrVerificationToken` | `300` |
| `ATTENDSMART_SEED_PASSWORD` | Local dev seed password for admin/student accounts | `<set-local-dev-password>` |
| `ATTENDSMART_LECTURER_TEMP_PASSWORD` | Local dev temporary password for seeded lecturers | `<set-local-lecturer-temp-password>` |

**Frontend (`frontend-nextjs/.env.local`):**
Copy the template:
```bash
cp frontend-nextjs/.env.example frontend-nextjs/.env.local
```
Set the backend API base URL:
```env
NEXT_PUBLIC_API_URL=http://localhost:8080
```

### 2. Start Services Locally

**Option A — Native Dev Servers (Recommended for Development)**

1. **Start MongoDB** *(skip if using MongoDB Atlas)*:
   ```bash
   docker-compose up -d mongodb
   ```
2. **Start the Quarkus Backend (`http://localhost:8080`):**
   ```bash
   cd backend-quarkus
   ./mvnw quarkus:dev        # macOS / Linux
   .\mvnw.cmd quarkus:dev    # Windows PowerShell
   ```
3. **Start the Next.js Frontend (`http://localhost:3000`):**
   ```bash
   cd frontend-nextjs
   npm install
   npm run dev
   ```

**Option B — All-in-One Docker Compose**
```bash
docker-compose up --build
```
Starts MongoDB (`27017`), Quarkus Backend (`8080`), and Next.js Frontend (`3000`).

---

## Key API Endpoints

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/api/auth/login` | Public | Authenticate user and return JWT + Batch 2024 cohort metadata |
| `POST` | `/api/auth/register` | Public | Register a Batch 2024 `STUDENT` (validates university ID, `TI24*` cohort, & password) |
| `GET` | `/api/auth/batch2024-students` | Public | List Batch 2024 student directory entries for `/login` Autofill ID |
| `GET` | `/api/users/me` | Authenticated | Fetch current user profile (university ID, batch, semester, active term) |
| `POST` | `/api/users/me/password` | Authenticated | Rotate own password (clears `mustChangePassword`) |
| `GET` / `PUT` / `DELETE` | `/api/users`, `/api/users/{id}` | Admin | Manage users and Admin-only Batch 2024 cohort assignments |
| `POST` | `/api/users/lecturers` | Admin | Provision a lecturer account with mandatory first-login password change |
| `POST` | `/api/users/{id}/reset-password` | Admin | Reset a user's password and flag for password rotation |
| `GET` | `/api/subjects?period=...` | Authenticated | Role-scoped subjects & class offerings by academic term |
| `POST` / `PUT` | `/api/subjects`, `/api/subjects/{id}` | Admin | Create/edit subjects (active term only; archived/queued return `403`) |
| `PUT` | `/api/subjects/{id}/enrollments` | Admin, Assigned Lecturer | Update subject roster (active term only) |
| `POST` | `/api/sessions` | Lecturer, Admin | Broadcast a live session (auto-closes any prior open session for same subject) |
| `GET` | `/api/sessions`, `/api/sessions/active` | Authenticated | Role-filtered sessions (`qrCodePayload` & `qrSecret` stripped for `STUDENT`) |
| `GET` | `/api/sessions/{id}/qr` | Lecturer (owner), Admin | Retrieve current rotating HMAC QR payload and countdown metadata |
| `POST` | `/api/sessions/{id}/close` | Lecturer (owner), Admin | Close an active session |
| `POST` | `/api/attendance/verify-qr` | Student, Admin | Validate rotating QR payload and issue signed `qrVerificationToken` |
| `POST` | `/api/attendance/verify-face` | Student, Admin | Verify Step 1 face snapshot and issue signed `faceMatchToken` |
| `POST` | `/api/attendance/checkin` | Student, Admin | Submit attendance (`PRESENT` / `LATE`) with QR token, face token, location, & 360° surroundings verification |
| `GET` | `/api/attendance/student/{id}`, `/session/{id}`, `/all`, `/stats` | Authenticated / Admin | Attendance history, session rosters, and aggregate stats |

---

## Security Notes Before Production Deployment
- Keep `.env`, `.env.local`, and any local helper scripts containing credentials out of version control.
- Replace `ATTENDSMART_TOKEN_HMAC_SECRET`, seed password environment variables, and the development RSA keypair (`backend-quarkus/src/main/resources/privateKey.pem` and `publicKey.pem`) before deploying outside local development.
- Restrict `quarkus.http.cors.origins` to your deployed frontend origin and serve both backend and frontend over HTTPS (required for browser camera and geolocation APIs on non-localhost origins).
