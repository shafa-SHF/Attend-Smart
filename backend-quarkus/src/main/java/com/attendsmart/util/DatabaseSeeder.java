package com.attendsmart.util;

import com.attendsmart.model.AttendanceRecord;
import com.attendsmart.model.ClassSession;
import com.attendsmart.model.Subject;
import com.attendsmart.model.User;
import com.attendsmart.resource.AuthResource;
import com.attendsmart.security.QrSecurityService;
import com.attendsmart.service.ClassCohortService;
import io.quarkus.runtime.StartupEvent;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

@ApplicationScoped
public class DatabaseSeeder {

    @Inject
    QrSecurityService qrSecurityService;

    @Inject
    ClassCohortService classCohortService;

    @ConfigProperty(name = "attendsmart.seed.default-password")
    String defaultSeedPassword;

    @ConfigProperty(name = "attendsmart.seed.lecturer-temp-password")
    String lecturerTempPassword;

    void onStart(@Observes StartupEvent ev) {
        // 1. Seed Core System Users
        User admin = ensureUser("System Admin", "admin@attendsmart.com", defaultSeedPassword, "ADMIN", false, null);
        User shafa = ensureUser("Lecturer Shafa", "shafa.lecturer@attendsmart.edu", lecturerTempPassword, "LECTURER", true, null);
        User tariq = ensureUser("Lecturer Tariq", "tariq.lecturer@attendsmart.edu", lecturerTempPassword, "LECTURER", true, null);

        // 1b. Seed Real Universitas Nusa Putra — Teknik Informatika Lecturers
        User lecNiko      = ensureUser("NIKO SUWARYO, S.Kom., M.Sc", "niko.suwaryo@nusaputra.ac.id", lecturerTempPassword, "LECTURER", true, null);
        User lecIwan      = ensureUser("Dr. Ir. IWAN SETIAWAN, MT, MSi, MM, MCSA, SMIEEE, IPM., ASEAN Eng., APEC Eng.", "iwan.setiawan@nusaputra.ac.id", lecturerTempPassword, "LECTURER", true, null);
        User lecIvana     = ensureUser("IVANA LUCIA KHARISMA, M.Kom", "ivana.kharisma@nusaputra.ac.id", lecturerTempPassword, "LECTURER", true, null);
        User lecAdhi      = ensureUser("ASSOC. PROF. Dr. ADHI KUSNADI, ST, M.Si.", "adhi.kusnadi@nusaputra.ac.id", lecturerTempPassword, "LECTURER", true, null);
        User lecHandala   = ensureUser("HANDALA SIMETRIS HARAHAP, ST., M.T.I", "handala.harahap@nusaputra.ac.id", lecturerTempPassword, "LECTURER", true, null);
        User lecAsril     = ensureUser("ASRIL BASRY, M.Kom", "asril.basry@nusaputra.ac.id", lecturerTempPassword, "LECTURER", true, null);
        User lecSomantri  = ensureUser("Ir. SOMANTRI, S.T, M.Kom", "somantri@nusaputra.ac.id", lecturerTempPassword, "LECTURER", true, null);
        User lecGina      = ensureUser("GINA PURNAMA INSANY, S.ST., M.Kom", "gina.insany@nusaputra.ac.id", lecturerTempPassword, "LECTURER", true, null);
        User lecNugraha   = ensureUser("NUGRAHA, M.Kom", "nugraha@nusaputra.ac.id", lecturerTempPassword, "LECTURER", true, null);
        User lecIkhsan    = ensureUser("MUHAMMAD IKHSAN THOHIR, M.Kom", "ikhsan.thohir@nusaputra.ac.id", lecturerTempPassword, "LECTURER", true, null);
        User lecZaenal    = ensureUser("ZAENAL ALAMSYAH, M.Kom", "zaenal.alamsyah@nusaputra.ac.id", lecturerTempPassword, "LECTURER", true, null);
        User lecJasmansyah = ensureUser("Dr. JASMANSYAH, M.Pd", "jasmansyah@nusaputra.ac.id", lecturerTempPassword, "LECTURER", true, null);
        User lecViranie   = ensureUser("VIRANIE DWI MONIKAWATIE, S.Pd., M.Pd.", "viranie.monikawatie@nusaputra.ac.id", lecturerTempPassword, "LECTURER", true, null);
        User lecMuchtar   = ensureUser("MUCHTAR ALI SETYO YUDONO, S.T., MT", "muchtar.yudono@nusaputra.ac.id", lecturerTempPassword, "LECTURER", true, null);
        User lecDwi       = ensureUser("DWI SARTIKA SIMATUPANG, ST.,MT.I", "dwi.simatupang@nusaputra.ac.id", lecturerTempPassword, "LECTURER", true, null);
        User lecNuur      = ensureUser("MUHAMMAD NUUR ROHMAN", "nuur.rohman@nusaputra.ac.id", lecturerTempPassword, "LECTURER", true, null);

        // 1c. Seed students strictly in Informatics Engineering (TI) batches 24 (2024) & 25 (2025) — NO non-TI, NO 26 batch
        // TI24T (Teknik Informatika — Batch 2024 Regular T, Semester 5 in 2026/2027 Gasal)
        User student1 = ensureUser("John Doe", "student@attendsmart.com", defaultSeedPassword, "STUDENT", false, "TI24T");
        User student2 = ensureUser("Maya Patel", "maya.patel@attendsmart.com", defaultSeedPassword, "STUDENT", false, "TI24T");
        ensureUser("Raka Pratama", "raka.pratama@attendsmart.edu", defaultSeedPassword, "STUDENT", false, "TI24T");

        // TI24I (Teknik Informatika — Batch 2024 Int'l I, Semester 5 in 2026/2027 Gasal)
        User student3 = ensureUser("Liam Nguyen", "liam.nguyen@attendsmart.com", defaultSeedPassword, "STUDENT", false, "TI24I");
        ensureUser("Alya Putri", "alya.putri@attendsmart.edu", defaultSeedPassword, "STUDENT", false, "TI24I");
        ensureUser("Daniel Kim", "daniel.kim@attendsmart.edu", defaultSeedPassword, "STUDENT", false, "TI24I");

        // TI25T (Teknik Informatika — Batch 2025 Regular T, Semester 3 in 2026/2027 Gasal)
        ensureUser("Siti Nurhaliza", "siti.nurhaliza@nusaputra.ac.id", defaultSeedPassword, "STUDENT", false, "TI25T");
        ensureUser("Dimas Pratama", "dimas.pratama@nusaputra.ac.id", defaultSeedPassword, "STUDENT", false, "TI25T");

        // TI25I (Teknik Informatika — Batch 2025 Int'l I, Semester 3 in 2026/2027 Gasal)
        User student4 = ensureUser("Sofia Rossi", "sofia.rossi@attendsmart.com", defaultSeedPassword, "STUDENT", false, "TI25I");
        ensureUser("Nadia Rahman", "nadia.rahman@attendsmart.edu", defaultSeedPassword, "STUDENT", false, "TI25I");
        ensureUser("Farhan Malik", "farhan.malik@attendsmart.edu", defaultSeedPassword, "STUDENT", false, "TI25I");
        ensureUser("Chloe Tan", "chloe.tan@attendsmart.edu", defaultSeedPassword, "STUDENT", false, "TI25I");
        ensureUser("Bima Santoso", "bima.santoso@attendsmart.edu", defaultSeedPassword, "STUDENT", false, "TI25T");
        ensureUser("Ethan Brooks", "ethan.brooks@attendsmart.edu", defaultSeedPassword, "STUDENT", false, "TI25T");
        ensureUser("Hana Sato", "hana.sato@attendsmart.edu", defaultSeedPassword, "STUDENT", false, "TI25I");
        ensureUser("Omar Farooq", "omar.farooq@attendsmart.edu", defaultSeedPassword, "STUDENT", false, "TI25I");

        // Migrate any legacy non-TI (SI/TK/DS) or non-24/25 (TI23T) seeded students into TI25T / TI25I
        migrateLegacyAndNonTiStudents();

        // Backfill existing registered students missing a classCode (such as fatima / saafa@gmail.com) to TI24T
        int backfilledClassCount = backfillMissingStudentClassCodes("TI24T");
        backfillBatch2024UniversityIds();

        String johnId = student1.id.toString();
        String mayaId = student2.id.toString();
        String liamId = student3.id.toString();
        String sofiaId = student4.id.toString();

        // Remove superseded demo subjects from earlier seed iterations
        for (String oldCode : Arrays.asList("CS-310", "MATH-302", "SE-301")) {
            Subject old = Subject.findByCode(oldCode);
            if (old != null) {
                old.delete();
            }
        }

        // 2. Archive legacy non-TI demo subjects (kept read-only in prior 2024/2025 Gasal term
        //    so they never clutter the active 2026/2027 Gasal Batch 2024 TI curriculum).
        String legacyArchivedPeriod = "2024/2025 Gasal";
        Subject cs402 = ensureSubject(
                "CS-402",
                "Advanced Algorithm Analysis",
                shafa.id.toString(),
                "Floor 2",
                "Class A",
                "Mon & Wed · 10:00 – 11:30 AM",
                Arrays.asList(johnId, mayaId, liamId),
                legacyArchivedPeriod,
                false,
                List.of(),
                "MONDAY",
                "10:00",
                "11:30",
                "WIB",
                null
        );
        Subject cs410 = ensureSubject(
                "CS-410",
                "Distributed Systems",
                shafa.id.toString(),
                "Floor 3",
                "Class B",
                "Tue & Thu · 01:30 – 03:00 PM",
                Arrays.asList(johnId, sofiaId),
                legacyArchivedPeriod,
                false,
                List.of(),
                "TUESDAY",
                "13:30",
                "15:00",
                "WIB",
                null
        );
        Subject phys405 = ensureSubject(
                "PHYS-405",
                "Quantum Physics",
                tariq.id.toString(),
                "Floor 4",
                "Class A",
                "Tue & Thu · 02:00 – 03:30 PM",
                Arrays.asList(johnId, mayaId, liamId),
                legacyArchivedPeriod,
                false,
                List.of(),
                "TUESDAY",
                "14:00",
                "15:30",
                "WIB",
                null
        );
        Subject hist204 = ensureSubject(
                "HIST-204",
                "European History",
                tariq.id.toString(),
                "Floor 5",
                "Class E",
                "Thu · 03:30 – 05:00 PM",
                Arrays.asList(mayaId, sofiaId),
                legacyArchivedPeriod,
                false,
                List.of(),
                "THURSDAY",
                "15:30",
                "17:00",
                "WIB",
                null
        );

        // 2b. Seed Real Universitas Nusa Putra — Teknik Informatika Curriculum for Batch 24 (TI24T ONLY)
        //     Batch 24 is Semester 5 in 2026/2027 Gasal, Semester 4 in 2025/2026 Genap, Semester 3 in 2025/2026 Gasal.
        //     Batch 25 (TI25T, Semester 3 in 2026/2027 Gasal) is kept separate and NOT auto-enrolled into TI24T's subjects.
        List<String> tiCohorts = List.of("TI24T");

        // ── 2026/2027 Gasal (Active Period — default auto-enrollment) ────────
        ensureSubject(
                "TI-PCD",
                "Pengolahan Citra Digital",
                lecNiko.id.toString(),
                "Floor 3",
                "Class A",
                "Jumat (Friday), 16:00 - 18:30 WIB",
                List.of(),
                ClassCohortService.DEFAULT_ACTIVE_PERIOD,
                true,
                tiCohorts,
                "FRIDAY",
                "16:00",
                "18:30",
                "WIB",
                null
        );
        ensureSubject(
                "TI-EP",
                "Etika Profesi",
                lecIwan.id.toString(),
                "Floor 2",
                "Class B",
                "Senin (Monday), 16:00 - 17:40 WIB",
                List.of(),
                ClassCohortService.DEFAULT_ACTIVE_PERIOD,
                true,
                tiCohorts,
                "MONDAY",
                "16:00",
                "17:40",
                "WIB",
                null
        );
        ensureSubject(
                "TI-MP",
                "Metodologi Penelitian",
                lecIvana.id.toString(),
                "Floor 3",
                "Class C",
                "Kamis (Thursday), 13:00 - 15:30 WIB",
                List.of(),
                ClassCohortService.DEFAULT_ACTIVE_PERIOD,
                true,
                tiCohorts,
                "THURSDAY",
                "13:00",
                "15:30",
                "WIB",
                null
        );
        ensureSubject(
                "TI-PPL",
                "Proyek Perangkat Lunak",
                lecAdhi.id.toString(),
                "Floor 4",
                "Class A",
                "Kamis (Thursday), 16:00 - 18:30 WIB",
                List.of(),
                ClassCohortService.DEFAULT_ACTIVE_PERIOD,
                true,
                tiCohorts,
                "THURSDAY",
                "16:00",
                "18:30",
                "WIB",
                null
        );
        ensureSubject(
                "TI-MPTI",
                "Manajemen Proyek Teknologi Informasi",
                lecHandala.id.toString(),
                "Floor 3",
                "Class B",
                "Jumat (Friday), 13:00 - 14:40 WIB",
                List.of(),
                ClassCohortService.DEFAULT_ACTIVE_PERIOD,
                true,
                tiCohorts,
                "FRIDAY",
                "13:00",
                "14:40",
                "WIB",
                null
        );
        ensureSubject(
                "TI-BDAI",
                "Big Data Architecture and Infrastructure",
                lecAsril.id.toString(),
                "Floor 4",
                "Class B",
                "Rabu (Wednesday), 13:00 - 14:40 WIB",
                List.of(),
                ClassCohortService.DEFAULT_ACTIVE_PERIOD,
                true,
                tiCohorts,
                "WEDNESDAY",
                "13:00",
                "14:40",
                "WIB",
                null
        );
        ensureSubject(
                "TI-TB",
                "Teknologi Blockchain",
                lecSomantri.id.toString(),
                "Floor 4",
                "Class C",
                "Jumat (Friday), 08:00 - 09:40 WIB",
                List.of(),
                ClassCohortService.DEFAULT_ACTIVE_PERIOD,
                true,
                tiCohorts,
                "FRIDAY",
                "08:00",
                "09:40",
                "WIB",
                null
        );

        // ── 2025/2026 Genap (Even Semester) ──────────────────────────────────
        ensureSubject(
                "TI-CS",
                "Cyber Security",
                lecSomantri.id.toString(),
                "Floor 4",
                "Class A",
                "Rabu (Wednesday), 10:00 - 11:40 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GENAP,
                false,
                tiCohorts,
                "WEDNESDAY",
                "10:00",
                "11:40",
                "WIB",
                null
        );
        ensureSubject(
                "TI-CC",
                "Cloud Computing",
                lecSomantri.id.toString(),
                "Floor 4",
                "Class B",
                "Rabu (Wednesday), 13:00 - 15:30 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GENAP,
                false,
                tiCohorts,
                "WEDNESDAY",
                "13:00",
                "15:30",
                "WIB",
                "(dan 1 lainnya)"
        );
        ensureSubject(
                "TI-IOT",
                "Internet Of Things",
                lecAsril.id.toString(),
                "Floor 4",
                "Class C",
                "Kamis (Thursday), 16:00 - 18:30 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GENAP,
                false,
                tiCohorts,
                "THURSDAY",
                "16:00",
                "18:30",
                "WIB",
                "(dan 2 lainnya)"
        );
        ensureSubject(
                "TI-ML",
                "Machine Learning",
                lecGina.id.toString(),
                "Floor 3",
                "Class A",
                "Jumat (Friday), 13:00 - 15:30 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GENAP,
                false,
                tiCohorts,
                "FRIDAY",
                "13:00",
                "15:30",
                "WIB",
                "(dan 2 lainnya)"
        );
        ensureSubject(
                "TI-BD",
                "Big Data",
                lecIvana.id.toString(),
                "Floor 3",
                "Class B",
                "Kamis (Thursday), 13:00 - 15:30 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GENAP,
                false,
                tiCohorts,
                "THURSDAY",
                "13:00",
                "15:30",
                "WIB",
                "(dan 2 lainnya)"
        );
        ensureSubject(
                "TI-PBO",
                "Pemrograman Berorientasi Objek",
                lecNugraha.id.toString(),
                "Floor 2",
                "Class A",
                "Senin (Monday), 10:00 - 12:30 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GENAP,
                false,
                tiCohorts,
                "MONDAY",
                "10:00",
                "12:30",
                "WIB",
                "(dan 1 lainnya)"
        );
        ensureSubject(
                "TI-KB",
                "Kecerdasan Buatan",
                lecIkhsan.id.toString(),
                "Floor 3",
                "Class C",
                "Selasa (Tuesday), 16:20 - 18:50 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GENAP,
                false,
                tiCohorts,
                "TUESDAY",
                "16:20",
                "18:50",
                "WIB",
                "(dan 6 lainnya)"
        );
        ensureSubject(
                "TI-ADPL",
                "Analisis dan Desain Perangkat Lunak",
                lecZaenal.id.toString(),
                "Floor 2",
                "Class C",
                "Senin (Monday), 16:00 - 18:30 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GENAP,
                false,
                tiCohorts,
                "MONDAY",
                "16:00",
                "18:30",
                "WIB",
                "(dan 1 lainnya)"
        );
        ensureSubject(
                "TI-AE",
                "Agama dan Etika",
                lecJasmansyah.id.toString(),
                "Floor 2",
                "Class D",
                "Jumat (Friday), 09:40 - 10:50 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GENAP,
                false,
                tiCohorts,
                "FRIDAY",
                "09:40",
                "10:50",
                "WIB",
                "(dan 1 lainnya)"
        );

        // ── 2025/2026 Gasal (Odd Semester) ───────────────────────────────────
        ensureSubject(
                "TI-BIB",
                "Bahasa Indonesia dan Budaya",
                lecViranie.id.toString(),
                "Floor 2",
                "Class A",
                "Kamis (Thursday), 08:00 - 09:40 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GASAL,
                false,
                tiCohorts,
                "THURSDAY",
                "08:00",
                "09:40",
                "WIB",
                "(dan 1 lainnya)"
        );
        ensureSubject(
                "TI-SPT",
                "Sistem Paralel dan Terdistribusi",
                lecMuchtar.id.toString(),
                "Floor 3",
                "Class A",
                "Selasa (Tuesday), 16:00 - 17:40 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GASAL,
                false,
                tiCohorts,
                "TUESDAY",
                "16:00",
                "17:40",
                "WIB",
                null
        );
        ensureSubject(
                "TI-RPL",
                "Rekayasa Perangkat Lunak",
                lecDwi.id.toString(),
                "Floor 3",
                "Class B",
                "Selasa (Tuesday), 13:00 - 15:30 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GASAL,
                false,
                tiCohorts,
                "TUESDAY",
                "13:00",
                "15:30",
                "WIB",
                null
        );
        ensureSubject(
                "TI-KA",
                "Kompleksitas Algoritma",
                lecZaenal.id.toString(),
                "Floor 2",
                "Class B",
                "Selasa (Tuesday), 10:50 - 12:30 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GASAL,
                false,
                tiCohorts,
                "TUESDAY",
                "10:50",
                "12:30",
                "WIB",
                "(dan 1 lainnya)"
        );
        ensureSubject(
                "TI-IMK",
                "Interaksi Manusia dan Komputer",
                lecIvana.id.toString(),
                "Floor 3",
                "Class C",
                "Rabu (Wednesday), 16:20 - 18:00 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GASAL,
                false,
                tiCohorts,
                "WEDNESDAY",
                "16:20",
                "18:00",
                "WIB",
                null
        );
        ensureSubject(
                "TI-JKKI",
                "Jaringan Komputer dan Keamanan Informasi",
                lecSomantri.id.toString(),
                "Floor 4",
                "Class A",
                "Kamis (Thursday), 13:00 - 16:00 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GASAL,
                false,
                tiCohorts,
                "THURSDAY",
                "13:00",
                "16:00",
                "WIB",
                "(dan 1 lainnya)"
        );
        ensureSubject(
                "TI-PBP",
                "Pemrograman Berbasis Platform",
                lecNugraha.id.toString(),
                "Floor 2",
                "Class C",
                "Jumat (Friday), 13:00 - 15:30 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GASAL,
                false,
                tiCohorts,
                "FRIDAY",
                "13:00",
                "15:30",
                "WIB",
                "(dan 1 lainnya)"
        );
        ensureSubject(
                "TI-MN",
                "Metode Numerik",
                lecNuur.id.toString(),
                "Floor 2",
                "Class D",
                "Rabu (Wednesday), 13:00 - 15:30 WIB",
                List.of(),
                ClassCohortService.PERIOD_2025_2026_GASAL,
                false,
                tiCohorts,
                "WEDNESDAY",
                "13:00",
                "15:30",
                "WIB",
                null
        );

        // 2c. Remove any Batch 25 (e.g. TI25T) students previously auto-enrolled into TI24T-only subjects,
        //     then auto-enroll all Batch 24 & 25 students strictly into subjects matching their own batch cohort.
        pruneMismatchedBatchAutoEnrollments();
        int syncedStudents = classCohortService.syncAllStudentsForActivePeriod();

        // Align existing sessions with updated subject ownership
        syncSessionOwnership(cs402);
        syncSessionOwnership(cs410);
        syncSessionOwnership(phys405);
        syncSessionOwnership(hist204);

        // Backfill legacy sessions missing subjectId
        List<ClassSession> legacySessions = ClassSession.list("subjectId is null");
        for (ClassSession legacy : legacySessions) {
            if ("Advanced Algorithm Analysis".equalsIgnoreCase(legacy.courseName)) {
                legacy.subjectId = cs402.id.toString();
                legacy.courseCode = cs402.code;
                legacy.lecturerId = shafa.id.toString();
                legacy.update();
            }
        }

        // 3. Seed Multiple Class Sessions per Demo Subject
        Instant now = Instant.now();

        // Lecturer Shafa — CS-402 (archived historical sessions only; close any old demo live session)
        ClassSession cs402S1 = ensureSession(cs402, "ATTEND-CS402-01", now.minus(Duration.ofDays(9)), false);
        ClassSession cs402S2 = ensureSession(cs402, "ATTEND-CS402-02", now.minus(Duration.ofDays(5)), false);
        ClassSession cs402S3 = ensureSession(cs402, "ATTEND-CS402-03", now.minus(Duration.ofDays(2)), false);
        closeLegacyLiveSession("ATTEND-CS402-LIVE", now);

        // Lecturer Shafa — CS-410
        ClassSession cs410S1 = ensureSession(cs410, "ATTEND-CS410-01", now.minus(Duration.ofDays(8)), false);
        ClassSession cs410S2 = ensureSession(cs410, "ATTEND-CS410-02", now.minus(Duration.ofDays(4)), false);
        ClassSession cs410S3 = ensureSession(cs410, "ATTEND-CS410-03", now.minus(Duration.ofDays(1)), false);

        // Lecturer Tariq — PHYS-405
        ClassSession physS1 = ensureSession(phys405, "ATTEND-PHYS405-01", now.minus(Duration.ofDays(10)), false);
        ClassSession physS2 = ensureSession(phys405, "ATTEND-PHYS405-02", now.minus(Duration.ofDays(6)), false);
        ClassSession physS3 = ensureSession(phys405, "ATTEND-PHYS405-03", now.minus(Duration.ofDays(2)), false);
        closeLegacyLiveSession("ATTEND-PHYS405-LIVE", now);

        // Lecturer Tariq — HIST-204 (archived historical sessions only; close any old demo live session)
        ClassSession histS1 = ensureSession(hist204, "ATTEND-HIST204-01", now.minus(Duration.ofDays(8)), false);
        ClassSession histS2 = ensureSession(hist204, "ATTEND-HIST204-02", now.minus(Duration.ofDays(3)), false);
        closeLegacyLiveSession("ATTEND-HIST204-LIVE", now);

        // 4. Seed Attendance Records (idempotent by studentId + sessionId)
        ensureAttendance(johnId, cs402S1, "PRESENT", 3);
        ensureAttendance(mayaId, cs402S1, "PRESENT", 5);
        ensureAttendance(liamId, cs402S1, "LATE", 21);
        ensureAttendance(johnId, cs402S2, "PRESENT", 4);
        ensureAttendance(mayaId, cs402S2, "PRESENT", 6);
        ensureAttendance(johnId, cs402S3, "LATE", 18);
        ensureAttendance(liamId, cs402S3, "PRESENT", 2);

        ensureAttendance(johnId, cs410S1, "PRESENT", 4);
        ensureAttendance(sofiaId, cs410S1, "PRESENT", 2);
        ensureAttendance(sofiaId, cs410S2, "PRESENT", 5);
        ensureAttendance(sofiaId, cs410S3, "LATE", 19);

        ensureAttendance(johnId, physS1, "PRESENT", 3);
        ensureAttendance(mayaId, physS1, "PRESENT", 4);
        ensureAttendance(liamId, physS1, "PRESENT", 7);
        ensureAttendance(mayaId, physS2, "LATE", 20);
        ensureAttendance(liamId, physS2, "PRESENT", 5);
        ensureAttendance(johnId, physS3, "LATE", 17);
        ensureAttendance(mayaId, physS3, "PRESENT", 4);

        ensureAttendance(mayaId, histS1, "PRESENT", 5);
        ensureAttendance(sofiaId, histS1, "PRESENT", 6);
        ensureAttendance(sofiaId, histS2, "PRESENT", 4);

        archiveLegacyNonTiSubjects();

        long totalSubjects = Subject.count();
        System.out.println("AttendSmart DatabaseSeeder ready: admin=" + admin.email
                + ", activePeriod=" + classCohortService.getActivePeriod()
                + ", totalSubjects=" + totalSubjects
                + ", backfilledStudents=" + backfilledClassCount
                + ", syncedStudents=" + syncedStudents + ".");
    }

    private void closeLegacyLiveSession(String qrCodePayload, Instant now) {
        ClassSession existing = ClassSession.find("qrCodePayload", qrCodePayload).firstResult();
        if (existing != null && existing.isActive) {
            existing.isActive = false;
            existing.closedAt = now.minus(Duration.ofHours(2));
            existing.update();
        }
    }

    /**
     * Archives any legacy dummy/non-TI subjects without Batch 2024 (TI24*) class cohorts
     * (e.g., CS-402, CS-410, PHYS-405, HIST-204, CS-422, TI-301) into 2024/2025 Gasal
     * so the active 2026/2027 Gasal view shows only real Universitas Nusa Putra Batch 2024 TI classes.
     */
    private void archiveLegacyNonTiSubjects() {
        List<Subject> allSubjects = Subject.listAll();
        for (Subject s : allSubjects) {
            boolean hasBatch24Cohort = s.classCodes != null && s.classCodes.stream()
                    .anyMatch(c -> classCohortService.parseClassCode(c) != null);
            if (!hasBatch24Cohort) {
                boolean changed = false;
                if (!"2024/2025 Gasal".equalsIgnoreCase(s.academicPeriod)) {
                    s.academicPeriod = "2024/2025 Gasal";
                    changed = true;
                }
                if (s.activePeriod) {
                    s.activePeriod = false;
                    changed = true;
                }
                if (changed) {
                    s.update();
                }
                classCohortService.syncOfferingsForSubject(s);
            }
        }
    }

    /**
     * Ensures TI25T (Batch 25 / Semester 3) students are not left auto-enrolled in TI24T-only
     * (Batch 24 / Semester 5) curriculum subjects from earlier seed runs.
     */
    private void pruneMismatchedBatchAutoEnrollments() {
        List<User> students = User.list("role", "STUDENT");
        java.util.Set<String> batch25StudentIds = new java.util.HashSet<>();
        for (User u : students) {
            ClassCohortService.ParsedClassCode parsed = classCohortService.parseClassCode(u.classCode);
            if (parsed != null && "25".equals(parsed.batchYear)) {
                batch25StudentIds.add(u.id.toString());
            }
        }
        if (batch25StudentIds.isEmpty()) {
            return;
        }
        List<Subject> allSubjects = Subject.listAll();
        for (Subject s : allSubjects) {
            if (s.classCodes == null || s.classCodes.isEmpty() || s.enrolledStudentIds == null) {
                continue;
            }
            boolean isBatch24Only = s.classCodes.stream().allMatch(c -> {
                ClassCohortService.ParsedClassCode p = classCohortService.parseClassCode(c);
                return p != null && "24".equals(p.batchYear);
            });
            if (isBatch24Only && s.enrolledStudentIds.removeAll(batch25StudentIds)) {
                s.update();
            }
        }
    }

    /**
     * Leaves any existing TI25* records untouched (hidden from active Batch 2024 lists) and
     * migrates only truly legacy non-TI or invalid cohorts into TI24T / TI24I.
     */
    private void migrateLegacyAndNonTiStudents() {
        List<User> students = User.list("role", "STUDENT");
        for (User u : students) {
            if (u.classCode == null || u.classCode.isBlank()) {
                continue;
            }
            String codeUpper = u.classCode.trim().toUpperCase();
            if (codeUpper.matches("^TI25[A-Z]$")) {
                continue;
            }
            if (classCohortService.parseClassCode(codeUpper) == null) {
                u.classCode = (codeUpper.startsWith("TK") || codeUpper.equals("TI23T")) ? "TI24T" : "TI24I";
                u.update();
            }
        }
    }

    /**
     * Assigns a default batch 24 class code (TI24T) to any existing STUDENT account that has
     * no classCode yet (such as previously self-registered accounts like fatima / saafa@gmail.com).
     */
    private int backfillMissingStudentClassCodes(String defaultClassCode) {
        List<User> students = User.list("role", "STUDENT");
        int updated = 0;
        for (User s : students) {
            if (s.classCode == null || s.classCode.isBlank()) {
                s.classCode = defaultClassCode;
                s.update();
                updated++;
            }
        }
        return updated;
    }

    /**
     * Assigns deterministic Batch 2024 University IDs (NIM format: 20240040001+) to all
     * existing Batch 2024 (TI24*) students that do not have a universityId yet.
     */
    private void backfillBatch2024UniversityIds() {
        List<User> students = User.list("role", "STUDENT");
        java.util.Set<String> usedIds = new java.util.HashSet<>();
        for (User s : students) {
            if (s.universityId != null && !s.universityId.isBlank()) {
                usedIds.add(s.universityId.trim().toUpperCase());
            }
        }

        // Preferred canonical Batch 2024 IDs for core seeded students
        java.util.Map<String, String> preferred = java.util.Map.of(
                "student@attendsmart.com", "20240040001",
                "maya.patel@attendsmart.com", "20240040002",
                "raka.pratama@attendsmart.edu", "20240040003",
                "liam.nguyen@attendsmart.com", "20240040004",
                "alya.putri@attendsmart.edu", "20240040005",
                "daniel.kim@attendsmart.edu", "20240040006"
        );

        int nextSeq = 10;
        for (User s : students) {
            if (s.universityId != null && !s.universityId.isBlank()) {
                continue;
            }
            if (classCohortService.parseClassCode(s.classCode) == null) {
                continue;
            }
            String emailLower = s.email != null ? s.email.trim().toLowerCase() : "";
            String candidate = preferred.get(emailLower);
            if (candidate == null || usedIds.contains(candidate)) {
                do {
                    candidate = String.format("2024004%04d", nextSeq++);
                } while (usedIds.contains(candidate));
            }
            s.universityId = candidate;
            s.update();
            usedIds.add(candidate);
        }
    }

    private User ensureUser(String name, String email, String rawPassword, String role, boolean mustChangePassword, String classCode) {
        User existing = User.findByEmail(email);
        if (existing != null) {
            boolean changed = false;
            if (classCode != null && (existing.classCode == null || existing.classCode.isBlank())) {
                existing.classCode = classCode;
                changed = true;
            }
            if (name != null && !name.equals(existing.name) && "LECTURER".equalsIgnoreCase(role) && email.endsWith("@nusaputra.ac.id")) {
                existing.name = name;
                changed = true;
            }
            if (changed) {
                existing.update();
            }
            return existing;
        }
        User user = new User();
        user.name = name;
        user.email = email;
        user.passwordHash = AuthResource.hashPassword(rawPassword);
        user.role = role;
        user.classCode = classCode;
        user.mustChangePassword = mustChangePassword;
        user.persist();
        return user;
    }

    private Subject ensureSubject(
            String code,
            String name,
            String lecturerId,
            String defaultFloor,
            String defaultRoom,
            String schedule,
            List<String> initialRoster,
            String academicPeriod,
            boolean activePeriod,
            List<String> classCodes,
            String dayOfWeek,
            String startTime,
            String endTime,
            String timezone,
            String lecturerNote
    ) {
        Integer computedSemester = (classCodes != null && !classCodes.isEmpty())
                ? classCohortService.computeSemesterForPeriod(classCodes.get(0), academicPeriod)
                : null;

        Subject existing = Subject.findByCode(code);
        if (existing != null) {
            boolean changed = false;
            boolean lecturerMissing = existing.lecturerId == null || existing.lecturerId.isBlank();
            if (!lecturerMissing) {
                try {
                    User assigned = User.findById(new org.bson.types.ObjectId(existing.lecturerId));
                    if (assigned == null) {
                        lecturerMissing = true;
                    }
                } catch (IllegalArgumentException e) {
                    lecturerMissing = true;
                }
            }
            if (lecturerMissing) {
                existing.lecturerId = lecturerId;
                changed = true;
            }
            if (existing.enrolledStudentIds == null || existing.enrolledStudentIds.isEmpty()) {
                if (!initialRoster.isEmpty()) {
                    existing.enrolledStudentIds = new ArrayList<>(initialRoster);
                    changed = true;
                }
            }
            if (academicPeriod != null && !academicPeriod.equals(existing.academicPeriod)) {
                existing.academicPeriod = academicPeriod;
                changed = true;
            }
            if ((computedSemester == null && existing.semester != null)
                    || (computedSemester != null && !computedSemester.equals(existing.semester))) {
                existing.semester = computedSemester;
                changed = true;
            }
            if (existing.activePeriod != activePeriod) {
                existing.activePeriod = activePeriod;
                changed = true;
            }
            if (classCodes != null && !classCodes.equals(existing.classCodes)) {
                existing.classCodes = new ArrayList<>(classCodes);
                changed = true;
            }
            if (schedule != null && !schedule.equals(existing.schedule)) {
                existing.schedule = schedule;
                changed = true;
            }
            if (dayOfWeek != null && !dayOfWeek.equals(existing.dayOfWeek)) {
                existing.dayOfWeek = dayOfWeek;
                changed = true;
            }
            if (startTime != null && !startTime.equals(existing.startTime)) {
                existing.startTime = startTime;
                changed = true;
            }
            if (endTime != null && !endTime.equals(existing.endTime)) {
                existing.endTime = endTime;
                changed = true;
            }
            if (timezone != null && !timezone.equals(existing.timezone)) {
                existing.timezone = timezone;
                changed = true;
            }
            if ((lecturerNote == null && existing.lecturerNote != null)
                    || (lecturerNote != null && !lecturerNote.equals(existing.lecturerNote))) {
                existing.lecturerNote = lecturerNote;
                changed = true;
            }
            if (changed) {
                existing.update();
            }
            classCohortService.syncOfferingsForSubject(existing);
            return existing;
        }

        Subject subject = new Subject();
        subject.code = code;
        subject.name = name;
        subject.lecturerId = lecturerId;
        subject.defaultFloor = defaultFloor;
        subject.defaultRoom = defaultRoom;
        subject.schedule = schedule;
        subject.academicPeriod = academicPeriod;
        subject.semester = computedSemester;
        subject.activePeriod = activePeriod;
        subject.classCodes = classCodes != null ? new ArrayList<>(classCodes) : new ArrayList<>();
        subject.dayOfWeek = dayOfWeek;
        subject.startTime = startTime;
        subject.endTime = endTime;
        subject.timezone = timezone;
        subject.lecturerNote = lecturerNote;
        subject.enrolledStudentIds = new ArrayList<>(initialRoster);
        subject.persist();
        classCohortService.syncOfferingsForSubject(subject);
        return subject;
    }

    private void syncSessionOwnership(Subject subject) {
        List<ClassSession> sessions = ClassSession.list("subjectId = ?1 or courseCode = ?2",
                subject.id.toString(), subject.code);
        for (ClassSession s : sessions) {
            boolean changed = false;
            if (!subject.id.toString().equals(s.subjectId)) {
                s.subjectId = subject.id.toString();
                changed = true;
            }
            if (!subject.code.equals(s.courseCode)) {
                s.courseCode = subject.code;
                changed = true;
            }
            if (!subject.lecturerId.equals(s.lecturerId)) {
                s.lecturerId = subject.lecturerId;
                changed = true;
            }
            if (changed) {
                s.update();
            }
        }
    }

    private ClassSession ensureSession(Subject subject, String qrCodePayload, Instant createdAt, boolean keepLive) {
        // If keepLive is requested and another live session for this subject already exists, don't create duplicates
        if (keepLive) {
            List<ClassSession> existingLive = ClassSession.<ClassSession>list("subjectId = ?1 and isActive = ?2", subject.id.toString(), true)
                    .stream()
                    .filter(ClassSession::isSessionLive)
                    .toList();
            if (!existingLive.isEmpty()) {
                return existingLive.get(0);
            }
        }

        ClassSession existing = ClassSession.find("qrCodePayload", qrCodePayload).firstResult();
        if (existing != null) {
            boolean changed = false;
            if (!subject.lecturerId.equals(existing.lecturerId)) {
                existing.lecturerId = subject.lecturerId;
                changed = true;
            }
            if (!subject.id.toString().equals(existing.subjectId)) {
                existing.subjectId = subject.id.toString();
                changed = true;
            }
            if (existing.qrSecret == null || existing.qrSecret.isBlank()) {
                existing.qrSecret = qrSecurityService.generateSessionSecret();
                changed = true;
            }
            if (keepLive && !ClassSession.isSessionLive(existing)) {
                Instant now = Instant.now();
                existing.createdAt = now.minus(Duration.ofMinutes(5));
                existing.expiresAt = now.plus(ClassSession.DEFAULT_DURATION);
                existing.closedAt = null;
                existing.isActive = true;
                changed = true;
            }
            if (changed) {
                existing.update();
            }
            return existing;
        }

        ClassSession session = new ClassSession();
        session.subjectId = subject.id.toString();
        session.courseCode = subject.code;
        session.courseName = subject.name;
        session.lecturerId = subject.lecturerId;
        session.floor = subject.defaultFloor;
        session.room = subject.defaultRoom;
        session.qrCodePayload = qrCodePayload;
        session.qrSecret = qrSecurityService.generateSessionSecret();
        session.createdAt = createdAt;
        session.expiresAt = createdAt.plus(ClassSession.DEFAULT_DURATION);
        if (keepLive) {
            session.isActive = true;
            session.closedAt = null;
        } else {
            session.isActive = false;
            session.closedAt = createdAt.plus(Duration.ofMinutes(90));
        }
        session.persist();
        return session;
    }

    private void ensureAttendance(String studentId, ClassSession session, String status, int minutesAfterStart) {
        AttendanceRecord existing = AttendanceRecord.find(
                "studentId = ?1 and sessionId = ?2", studentId, session.id.toString()
        ).firstResult();
        if (existing != null) {
            return;
        }
        AttendanceRecord record = new AttendanceRecord();
        record.studentId = studentId;
        record.sessionId = session.id.toString();
        record.timestamp = session.createdAt.plus(Duration.ofMinutes(minutesAfterStart));
        record.status = status;
        record.verificationMethods = Arrays.asList("QR", "GPS", "FACE");
        record.location = session.floor + " · " + session.room;
        record.persist();
    }
}
