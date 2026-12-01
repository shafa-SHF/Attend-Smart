package com.attendsmart.service;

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
     * Strictly matches Informatics Engineering (TI) + batch 24 or 25 + section letter
     * (e.g. TI24T, TI24I, TI25T, TI25I). Intentionally rejects non-TI programs (SI, TK, DS, etc.)
     * and batch 26 (2026) or any other batch year.
     */
    private static final Pattern SUPPORTED_CLASS_PATTERN =
            Pattern.compile("^(TI)(24|25)([A-Z])$");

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
     * or {@code null} if valid. Strictly allows Informatics Engineering (TI) batches 24 and 25 only.
     */
    public String validateClassCode(String rawClassCode) {
        if (rawClassCode == null || rawClassCode.isBlank()) {
            return "Class code is required (e.g., TI24T, TI24I, TI25T, TI25I).";
        }
        String normalized = rawClassCode.trim().toUpperCase(Locale.ROOT).replaceAll("\\s+", "");
        if (!normalized.startsWith("TI")) {
            return "Unsupported program in class code '" + rawClassCode.trim()
                    + "'. Only Informatics Engineering (TI) batches 24 and 25 are supported (e.g., TI24T, TI24I, TI25T, TI25I).";
        }
        if (normalized.matches("^TI26[A-Z0-9]*$")) {
            return "Batch 26 (2026) is not supported. Only TI batches 24 (2024) and 25 (2025) are allowed (e.g., TI24T, TI24I, TI25T, TI25I).";
        }
        if (parseClassCode(normalized) == null) {
            return "Unsupported class code '" + rawClassCode.trim()
                    + "'. Only TI batches 24 (2024) and 25 (2025) are supported (e.g., TI24T, TI24I, TI25T, TI25I).";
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
