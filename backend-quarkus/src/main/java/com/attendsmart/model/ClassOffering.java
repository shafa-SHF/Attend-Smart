package com.attendsmart.model;

import io.quarkus.mongodb.panache.PanacheMongoEntity;
import io.quarkus.mongodb.panache.common.MongoEntity;

import java.util.List;

/**
 * Links a lecturer, subject, TI batch cohort (strictly Batch 2024 or 2025 — never 2026),
 * semester number, and academic term (e.g., "2026/2027 Gasal") for scalable multi-batch
 * and multi-semester scheduling.
 */
@MongoEntity(collection = "class_offerings")
public class ClassOffering extends PanacheMongoEntity {
    public String lecturerId;
    public String subjectId;
    public String subjectCode;
    public String subjectName;
    /** Strictly TI batch 24 or 25 class code (e.g., TI24T, TI24I, TI25T, TI25I). */
    public String batchCode;
    /** Strictly 2024 or 2025 (no 2026). */
    public Integer batchYear;
    /** Computed semester number for this batch in academicTerm (e.g., 5 for 2024, 3 for 2025 in 2026/2027 Gasal). */
    public Integer semesterNumber;
    /** Academic term label, e.g. "2026/2027 Gasal", "2026/2027 Genap", "2025/2026 Genap", "2025/2026 Gasal". */
    public String academicTerm;
    /** "ODD" (Gasal) or "EVEN" (Genap). */
    public String termType;
    /** True only when academicTerm is the currently ongoing active term (2026/2027 Gasal). */
    public boolean isCurrentTerm;
    public String defaultFloor;
    public String defaultRoom;
    public String schedule;
    public String dayOfWeek;
    public String startTime;
    public String endTime;
    public String timezone;

    public static List<ClassOffering> findBySubjectId(String subjectId) {
        return list("subjectId", subjectId);
    }

    public static List<ClassOffering> findByLecturerId(String lecturerId) {
        return list("lecturerId", lecturerId);
    }

    public static long deleteBySubjectId(String subjectId) {
        return delete("subjectId", subjectId);
    }
}
