package com.attendsmart.model;

import io.quarkus.mongodb.panache.PanacheMongoEntity;
import io.quarkus.mongodb.panache.common.MongoEntity;
import org.bson.codecs.pojo.annotations.BsonIgnore;

import java.util.ArrayList;
import java.util.List;

@MongoEntity(collection = "subjects")
public class Subject extends PanacheMongoEntity {
    public String code;
    public String name;
    public String lecturerId;
    public String defaultFloor;
    public String defaultRoom;
    public String schedule;
    /** Academic period label, e.g. "2026/2027 Gasal", "2025/2026 Genap", "2025/2026 Gasal". */
    public String academicPeriod;
    /** Target semester number for this subject's cohort (e.g. 5 for TI24T in 2026/2027 Gasal, 3 for TI25T). */
    public Integer semester;
    /** True when this subject belongs to the active enrollment period (2026/2027 Gasal). */
    public boolean activePeriod;
    /** Class cohorts linked to this subject (batches 24 and 25 only, e.g. TI24T, TI25T). */
    public List<String> classCodes = new ArrayList<>();
    /** Structured schedule fields (WIB) for accurate next-session countdown calculation. */
    public String dayOfWeek;   // MONDAY..FRIDAY
    public String startTime;   // HH:mm (24h WIB)
    public String endTime;     // HH:mm (24h WIB)
    public String timezone;    // WIB
    /** Optional co-teaching note, e.g. "(dan 1 lainnya)". */
    public String lecturerNote;
    public List<String> enrolledStudentIds = new ArrayList<>();

    @BsonIgnore
    public String lecturerName;

    @BsonIgnore
    public String termType; // ODD (Gasal) or EVEN (Genap)

    @BsonIgnore
    public String termStatus; // ACTIVE, QUEUED_AFTER_GASAL, ARCHIVED

    @BsonIgnore
    public boolean isCurrentTerm;

    @BsonIgnore
    public String academicTerm;

    @BsonIgnore
    public Integer semesterNumber;

    @BsonIgnore
    public String batchCode;

    @BsonIgnore
    public Integer batchYear;

    @BsonIgnore
    public List<Integer> batchYears = new ArrayList<>();

    @BsonIgnore
    public List<ClassOffering> offerings = new ArrayList<>();

    public boolean isStudentEnrolled(String studentId) {
        return studentId != null
                && enrolledStudentIds != null
                && enrolledStudentIds.contains(studentId);
    }

    public static Subject findByCode(String code) {
        return find("code", code).firstResult();
    }

    public static List<Subject> findByLecturer(String lecturerId) {
        return list("lecturerId", lecturerId);
    }

    public static List<Subject> findByEnrolledStudent(String studentId) {
        return list("enrolledStudentIds", studentId);
    }
}
