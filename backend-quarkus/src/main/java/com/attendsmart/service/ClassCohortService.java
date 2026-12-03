package com.attendsmart.service;

import com.attendsmart.model.ClassOffering;
import com.attendsmart.model.Subject;
import com.attendsmart.model.User;
import jakarta.enterprise.context.ApplicationScoped;
import org.eclipse.microprofile.config.inject.ConfigProperty;

import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Recognizes student class cohort codes strictly for batches 24 (2024) and 25 (2025)
 * (no 26 / 2026 batch) and automatically enrolls students into the active academic
 * period's subjects assigned to their class (e.g., TI24T, TI25T).
 */
@ApplicationScoped
public class ClassCohortService {

    public static final String DEFAULT_ACTIVE_PERIOD = "2026/2027 Gasal";
    public static final String PERIOD_2025_2026_GENAP = "2025/2026 Genap";
    public static final String PERIOD_2025_2026_GASAL = "2025/2026 Gasal";

    /**
     * Strictly matches Informatics Engineering (TI) Batch 2024 (24) + section letter
     * (e.g. TI24T, TI24I). Intentionally excludes non-TI programs and batches 25 (2025) and 26 (2026).
     */
    private static final Pattern SUPPORTED_CLASS_PATTERN =
            Pattern.compile("^(TI)(24)([A-Z])$");

    /**
     * Strictly matches Batch 2024 University IDs (NIM):
     * - Standard Universitas Nusa Putra numeric format starting with 2024 (e.g. 20240040001)
     * - Or TI24-prefixed student IDs (e.g. TI24T-001, TI240001)
     * Rejects non-2024 batches such as 2023, 2025, 2026, TI25*, TI26*.
     */
    private static final Pattern BATCH_2024_UNIVERSITY_ID_PATTERN =
            Pattern.compile("^(2024\\d{4,8}|TI24[A-Z]?-?\\d{3,6})$");

    private static final Pattern OTHER_YEAR_UNIVERSITY_ID_PATTERN =
            Pattern.compile("^(20\\d{2})\\d{4,8}$");

    /** Parses academic period labels like "2026/2027 Gasal" or "2025/2026 Genap". */
    private static final Pattern ACADEMIC_PERIOD_PATTERN =
            Pattern.compile("^(\\d{4})/(\\d{4})\\s+(Gasal|Genap)$", Pattern.CASE_INSENSITIVE);

    private static final Map<String, String> PROGRAM_NAMES = Map.of(
            "TI", "Teknik Informatika (Informatics Engineering)"
    );

    @ConfigProperty(name = "attendsmart.academic.active-period", defaultValue = DEFAULT_ACTIVE_PERIOD)
    String activePeriod;

    public static class ParsedClassCode {
        public final String normalizedCode;
        public final String programCode;
        public final String programName;
        public final String batchYear; // "24" or "25"
        public final int entryYear;    // 2024 or 2025
        public final String section;   // e.g. "T"

        public ParsedClassCode(
                String normalizedCode,
                String programCode,
                String programName,
                String batchYear,
                String section
        ) {
            this.normalizedCode = normalizedCode;
            this.programCode = programCode;
            this.programName = programName;
            this.batchYear = batchYear;
            this.entryYear = 2000 + Integer.parseInt(batchYear);
            this.section = section;
        }
    }

    public String getActivePeriod() {
        return (activePeriod == null || activePeriod.isBlank()) ? DEFAULT_ACTIVE_PERIOD : activePeriod.trim();
    }

    /**
     * Returns {@code "ODD"} for Gasal terms and {@code "EVEN"} for Genap terms.
     */
    public String getTermType(String academicPeriodLabel) {
        if (academicPeriodLabel == null || academicPeriodLabel.isBlank()) {
            return "ODD";
        }
        return academicPeriodLabel.toLowerCase(Locale.ROOT).contains("genap") ? "EVEN" : "ODD";
    }

    public boolean isOddTerm(String academicPeriodLabel) {
        return "ODD".equals(getTermType(academicPeriodLabel));
    }

    /**
     * Returns the queued Even (Genap) period that follows the active Odd (Gasal) period.
     * Example: when active period is "2026/2027 Gasal", returns "2026/2027 Genap".
     */
    public String getNextQueuedPeriod() {
        String period = getActivePeriod();
        Matcher pm = ACADEMIC_PERIOD_PATTERN.matcher(period);
        if (pm.matches()) {
            int startYear = Integer.parseInt(pm.group(1));
            int endYear = Integer.parseInt(pm.group(2));
            boolean isGasal = "Gasal".equalsIgnoreCase(pm.group(3));
            if (isGasal) {
                return startYear + "/" + endYear + " Genap";
            }
            return (startYear + 1) + "/" + (endYear + 1) + " Gasal";
        }
        return "2026/2027 Genap";
    }

    /**
     * Returns {@code true} only when a subject belongs to the currently ongoing active academic
     * period (2026/2027 Gasal). Past/archived terms and queued even (Genap) terms are strictly
     * read-only and return {@code false}.
     */
    public boolean isActivePeriodSubject(Subject subject) {
        if (subject == null) {
            return false;
        }
        if (subject.academicPeriod == null || subject.academicPeriod.isBlank()) {
            return true;
        }
        return getActivePeriod().equalsIgnoreCase(subject.academicPeriod.trim())
                && isOddTerm(subject.academicPeriod);
    }

    /**
     * Classifies a subject's academic period relative to the ongoing odd (Gasal) semester:
     * - {@code ACTIVE}: matches the currently ongoing odd (Gasal) period (2026/2027 Gasal)
     * - {@code QUEUED_AFTER_GASAL}: even (Genap) semester subjects staged for after the odd semester
     * - {@code ARCHIVED}: earlier odd (Gasal) terms (e.g. 2025/2026 Gasal)
     */
    public String classifyTermStatus(String academicPeriodLabel) {
        String active = getActivePeriod();
        if (academicPeriodLabel == null || academicPeriodLabel.isBlank()
                || active.equalsIgnoreCase(academicPeriodLabel.trim())) {
            return "ACTIVE";
        }
        if ("EVEN".equals(getTermType(academicPeriodLabel))) {
            return "QUEUED_AFTER_GASAL";
        }
        return "ARCHIVED";
    }

    /**
     * Computes the student's semester number for a given batch class code and academic period.
     * Formula: {@code (periodStartYear - entryYear) * 2 + (Gasal ? 1 : 2)}.
     *
     * Examples in 2026/2027 Gasal (Odd — ongoing):
     *   - Batch 24 (2024) -> (2026 - 2024) * 2 + 1 = Semester 5
     *   - Batch 25 (2025) -> (2026 - 2025) * 2 + 1 = Semester 3
     */
    public Integer computeSemesterForPeriod(String rawClassCode, String academicPeriodLabel) {
        ParsedClassCode parsed = parseClassCode(rawClassCode);
        if (parsed == null) {
            return null;
        }
        String period = (academicPeriodLabel == null || academicPeriodLabel.isBlank())
                ? getActivePeriod()
                : academicPeriodLabel.trim();
        Matcher pm = ACADEMIC_PERIOD_PATTERN.matcher(period);
        if (!pm.matches()) {
            return null;
        }
        int startYear = Integer.parseInt(pm.group(1));
        boolean isGasal = "Gasal".equalsIgnoreCase(pm.group(3));
        int sem = (startYear - parsed.entryYear) * 2 + (isGasal ? 1 : 2);
        return sem > 0 ? sem : null;
    }

    /**
     * Populates transient academic cohort fields ({@code batchYear}, {@code currentSemester},
     * {@code activeAcademicPeriod}, {@code activeTermType}, {@code nextQueuedPeriod},
     * {@code nextQueuedSemester}, {@code programName}) on a {@link User} object before serialization.
     */
    public void enrichUserCohortMetadata(User user) {
        if (user == null) {
            return;
        }
        String period = getActivePeriod();
        String nextPeriod = getNextQueuedPeriod();
        user.activeAcademicPeriod = period;
        user.activeTermType = getTermType(period);
        user.nextQueuedPeriod = nextPeriod;

        ParsedClassCode parsed = parseClassCode(user.classCode);
        if (parsed != null) {
            user.batchYear = parsed.entryYear;
            user.currentSemester = computeSemesterForPeriod(parsed.normalizedCode, period);
            user.nextQueuedSemester = computeSemesterForPeriod(parsed.normalizedCode, nextPeriod);
            user.programName = parsed.programName;
        } else {
            user.batchYear = null;
            user.currentSemester = null;
            user.nextQueuedSemester = null;
            user.programName = null;
        }
    }

    /**
     * Parses and validates a student class code. Only batches 24 (2024) and 25 (2025) are allowed.
     * Returns {@code null} if invalid or unsupported (including batch 26).
     */
    public ParsedClassCode parseClassCode(String rawClassCode) {
        if (rawClassCode == null || rawClassCode.isBlank()) {
            return null;
        }
        String normalized = rawClassCode.trim().toUpperCase(Locale.ROOT).replaceAll("\\s+", "");
        Matcher m = SUPPORTED_CLASS_PATTERN.matcher(normalized);
        if (!m.matches()) {
            return null;
        }
        String program = m.group(1);
        String batch = m.group(2);
        String section = m.group(3);
        String programName = PROGRAM_NAMES.getOrDefault(program, program);
        return new ParsedClassCode(normalized, program, programName, batch, section);
    }

    /**
     * Validates a raw class code and returns a human-readable error message if invalid,
     * or {@code null} if valid. Strictly allows Informatics Engineering (TI) Batch 2024 (TI24*) only.
     */
    public String validateClassCode(String rawClassCode) {
        if (rawClassCode == null || rawClassCode.isBlank()) {
            return "Class code is required (Batch 2024 TI cohorts only, e.g., TI24T, TI24I).";
        }
        String normalized = rawClassCode.trim().toUpperCase(Locale.ROOT).replaceAll("\\s+", "");
        if (!normalized.startsWith("TI")) {
            return "Unsupported program in class code '" + rawClassCode.trim()
                    + "'. Only Informatics Engineering (TI) Batch 2024 cohorts are currently active (e.g., TI24T, TI24I).";
        }
        if (normalized.matches("^TI(25|26)[A-Z0-9]*$")) {
            return "Batch 2025 and Batch 2026 are currently excluded. Only Batch 2024 TI cohorts (TI24*) are active (e.g., TI24T, TI24I).";
        }
        if (parseClassCode(normalized) == null) {
            return "Unsupported class code '" + rawClassCode.trim()
                    + "'. Only Batch 2024 TI cohorts (TI24*) are currently active (e.g., TI24T, TI24I).";
        }
        return null;
    }

    /**
     * Returns true if {@code subject} is assigned to {@code classCode} (exact match such as TI24T/TI25T,
     * or matching TI batch 24/25 cohort when a student is in another TI section like TI24I/TI25I).
     */
    public boolean subjectMatchesClass(Subject subject, String classCode) {
        if (subject == null || subject.classCodes == null || subject.classCodes.isEmpty()) {
            return false;
        }
        ParsedClassCode parsed = parseClassCode(classCode);
        if (parsed == null) {
            return false;
        }

        for (String assigned : subject.classCodes) {
            if (assigned == null || assigned.isBlank()) continue;
            String normAssigned = assigned.trim().toUpperCase(Locale.ROOT);
            if (normAssigned.equals(parsed.normalizedCode)) {
                return true;
            }
            // Also recognize same program + batch (e.g. TI24* matches TI24T curriculum; TI25* matches TI25T)
            ParsedClassCode assignedParsed = parseClassCode(normAssigned);
            if (assignedParsed != null
                    && assignedParsed.programCode.equals(parsed.programCode)
                    && assignedParsed.batchYear.equals(parsed.batchYear)) {
                return true;
            }
        }
        return false;
    }

    /**
     * Automatically enrolls {@code student} in all active-period ({@code 2026/2027 Gasal}) subjects
     * assigned to their class cohort. Returns the count of subjects the student is enrolled in for
     * their class in the active period.
     */
    public int syncActiveEnrollmentForStudent(User student) {
        if (student == null || student.id == null || !"STUDENT".equalsIgnoreCase(student.role)) {
            return 0;
        }
        ParsedClassCode parsed = parseClassCode(student.classCode);
        if (parsed == null) {
            return 0;
        }

        String studentId = student.id.toString();
        String currentPeriod = getActivePeriod();
        List<Subject> allSubjects = Subject.listAll();
        int enrolledCount = 0;

        for (Subject subject : allSubjects) {
            // Only the ongoing active odd (Gasal) semester is auto-enrolled now;
            // even (Genap) subjects remain queued for after Gasal and are never auto-enrolled early.
            boolean isCurrentActiveOdd = currentPeriod.equalsIgnoreCase(subject.academicPeriod)
                    && isOddTerm(subject.academicPeriod);
            if (!isCurrentActiveOdd) {
                continue;
            }
            if (!subjectMatchesClass(subject, parsed.normalizedCode)) {
                continue;
            }

            if (subject.enrolledStudentIds == null) {
                subject.enrolledStudentIds = new ArrayList<>();
            }
            if (!subject.enrolledStudentIds.contains(studentId)) {
                subject.enrolledStudentIds.add(studentId);
                subject.update();
            }
            enrolledCount++;
        }

        return enrolledCount;
    }

    /**
     * When a student switches class cohorts, removes them from previously auto-enrolled
     * class-linked subjects that no longer match the new class, then enrolls them into the new class.
     */
    public int reassignStudentClassAndSync(User student, String previousClassCode) {
        if (student == null || student.id == null || !"STUDENT".equalsIgnoreCase(student.role)) {
            return 0;
        }
        String studentId = student.id.toString();
        String currentPeriod = getActivePeriod();

        if (previousClassCode != null && !previousClassCode.isBlank()
                && !previousClassCode.equalsIgnoreCase(student.classCode)) {
            List<Subject> allSubjects = Subject.listAll();
            for (Subject subject : allSubjects) {
                if (subject.classCodes == null || subject.classCodes.isEmpty()) {
                    continue;
                }
                // Strictly only adjust rosters in the current active academic period; never alter past/queued terms
                if (!isActivePeriodSubject(subject)) continue;

                boolean matchedOld = subjectMatchesClass(subject, previousClassCode);
                boolean matchesNew = subjectMatchesClass(subject, student.classCode);
                if (matchedOld && !matchesNew
                        && subject.enrolledStudentIds != null
                        && subject.enrolledStudentIds.remove(studentId)) {
                    subject.update();
                }
            }
        }

        return syncActiveEnrollmentForStudent(student);
    }

    /**
     * Synchronizes the {@link ClassOffering} documents in MongoDB for a given {@link Subject}.
     * Creates one offering per assigned TI batch code (strictly Batch 2024 or 2025 — never 2026)
     * linking {@code lecturerId}, {@code subjectId}, {@code batchCode}, {@code batchYear},
     * {@code semesterNumber}, {@code academicTerm}, and {@code isCurrentTerm}.
     */
    public List<ClassOffering> syncOfferingsForSubject(Subject subject) {
        if (subject == null || subject.id == null) {
            return Collections.emptyList();
        }
        String subjectId = subject.id.toString();
        String term = (subject.academicPeriod != null && !subject.academicPeriod.isBlank())
                ? subject.academicPeriod.trim()
                : getActivePeriod();
        boolean currentTerm = isActivePeriodSubject(subject);
        String termType = getTermType(term);

        ClassOffering.deleteBySubjectId(subjectId);

        List<ClassOffering> created = new ArrayList<>();
        if (subject.classCodes == null || subject.classCodes.isEmpty()) {
            return created;
        }

        LinkedHashSet<String> seenCodes = new LinkedHashSet<>();
        for (String rawCode : subject.classCodes) {
            ParsedClassCode parsed = parseClassCode(rawCode);
            if (parsed == null || !seenCodes.add(parsed.normalizedCode)) {
                continue;
            }
            ClassOffering offering = new ClassOffering();
            offering.lecturerId = subject.lecturerId;
            offering.subjectId = subjectId;
            offering.subjectCode = subject.code;
            offering.subjectName = subject.name;
            offering.batchCode = parsed.normalizedCode;
            offering.batchYear = parsed.entryYear; // strictly 2024 or 2025
            Integer computedSem = computeSemesterForPeriod(parsed.normalizedCode, term);
            offering.semesterNumber = computedSem != null ? computedSem : subject.semester;
            offering.academicTerm = term;
            offering.termType = termType;
            offering.isCurrentTerm = currentTerm;
            offering.defaultFloor = subject.defaultFloor;
            offering.defaultRoom = subject.defaultRoom;
            offering.schedule = subject.schedule;
            offering.dayOfWeek = subject.dayOfWeek;
            offering.startTime = subject.startTime;
            offering.endTime = subject.endTime;
            offering.timezone = subject.timezone;
            offering.persist();
            created.add(offering);
        }
        return created;
    }

    /**
     * Populates derived multi-batch offering & term fields on a {@link Subject} before JSON serialization.
     */
    public void populateSubjectOfferingMetadata(Subject subject, List<ClassOffering> offerings) {
        if (subject == null) {
            return;
        }
        String term = (subject.academicPeriod != null && !subject.academicPeriod.isBlank())
                ? subject.academicPeriod.trim()
                : getActivePeriod();
        subject.academicTerm = term;
        subject.termType = getTermType(term);
        subject.termStatus = classifyTermStatus(term);
        subject.isCurrentTerm = isActivePeriodSubject(subject);
        subject.semesterNumber = subject.semester;

        List<ClassOffering> safeOfferings = offerings != null ? offerings : Collections.emptyList();
        subject.offerings = safeOfferings;

        LinkedHashSet<Integer> years = new LinkedHashSet<>();
        for (ClassOffering off : safeOfferings) {
            if (off.batchYear != null && off.batchYear == 2024) {
                years.add(off.batchYear);
            }
        }
        if (years.isEmpty() && subject.classCodes != null) {
            for (String code : subject.classCodes) {
                ParsedClassCode parsed = parseClassCode(code);
                if (parsed != null) {
                    years.add(parsed.entryYear);
                }
            }
        }
        subject.batchYears = new ArrayList<>(years);

        if (!safeOfferings.isEmpty()) {
            subject.batchCode = safeOfferings.get(0).batchCode;
            subject.batchYear = safeOfferings.get(0).batchYear;
            if (subject.semesterNumber == null) {
                subject.semesterNumber = safeOfferings.get(0).semesterNumber;
            }
        } else if (subject.classCodes != null && !subject.classCodes.isEmpty()) {
            ParsedClassCode first = parseClassCode(subject.classCodes.get(0));
            if (first != null) {
                subject.batchCode = first.normalizedCode;
                subject.batchYear = first.entryYear;
                if (subject.semesterNumber == null) {
                    subject.semesterNumber = computeSemesterForPeriod(first.normalizedCode, term);
                }
            }
        } else {
            subject.batchCode = null;
            subject.batchYear = null;
        }
    }

    /**
     * Returns true when an academic term is writable by an Admin for scheduling new/upcoming offerings:
     * allows the active ongoing term (2026/2027 Gasal) or the upcoming queued Even term (2026/2027 Genap),
     * while blocking past/archived terms (e.g. 2025/2026 Gasal, 2025/2026 Genap).
     */
    public boolean isSchedulableTermForCreate(String academicTermLabel) {
        if (academicTermLabel == null || academicTermLabel.isBlank()) {
            return true;
        }
        String trimmed = academicTermLabel.trim();
        return getActivePeriod().equalsIgnoreCase(trimmed)
                || getNextQueuedPeriod().equalsIgnoreCase(trimmed);
    }

    /**
     * Normalizes a raw university ID (trimmed, uppercased, whitespace removed).
     */
    public String normalizeUniversityId(String rawUniversityId) {
        if (rawUniversityId == null) {
            return null;
        }
        String norm = rawUniversityId.trim().toUpperCase(Locale.ROOT).replaceAll("\\s+", "");
        return norm.isEmpty() ? null : norm;
    }

    /**
     * Validates that a student university ID belongs strictly to Batch 2024.
     * Returns {@code null} when valid, or a clear error message rejecting non-2024 IDs.
     */
    public String validateBatch2024UniversityId(String rawUniversityId) {
        String normalized = normalizeUniversityId(rawUniversityId);
        if (normalized == null) {
            return "University ID is required (must be a Batch 2024 ID, e.g., 20240040001).";
        }
        Matcher otherYear = OTHER_YEAR_UNIVERSITY_ID_PATTERN.matcher(normalized);
        if (otherYear.matches() && !"2024".equals(otherYear.group(1))) {
            return "University ID '" + rawUniversityId.trim() + "' belongs to Batch " + otherYear.group(1)
                    + ". Only Batch 2024 student IDs (starting with 2024, e.g., 20240040001) are accepted.";
        }
        if (normalized.matches("^TI(?!24)\\d{2}[A-Z0-9-]*$")) {
            return "University ID '" + rawUniversityId.trim()
                    + "' is not a Batch 2024 ID. Only Batch 2024 student IDs (starting with 2024 or TI24) are accepted.";
        }
        if (!BATCH_2024_UNIVERSITY_ID_PATTERN.matcher(normalized).matches()) {
            return "Invalid Batch 2024 University ID '" + rawUniversityId.trim()
                    + "'. Enter a valid Batch 2024 student ID starting with 2024 (e.g., 20240040001).";
        }
        return null;
    }

    /**
     * Validates a batchYear filter query parameter: strictly Batch 2024 only (excludes 2025 & 2026).
     */
    public boolean isSupportedBatchYear(Integer batchYear) {
        return batchYear != null && batchYear == 2024;
    }

    /**
     * Backfills all students who have a supported 24/25 classCode into their active-period subjects.
     */
    public int syncAllStudentsForActivePeriod() {
        List<User> students = User.list("role", "STUDENT");
        int totalSynced = 0;
        for (User student : students) {
            if (parseClassCode(student.classCode) != null) {
                syncActiveEnrollmentForStudent(student);
                totalSynced++;
            }
        }
        return totalSynced;
    }
}
