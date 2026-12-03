package com.attendsmart.model;

import io.quarkus.mongodb.panache.PanacheMongoEntity;
import io.quarkus.mongodb.panache.common.MongoEntity;
import org.bson.codecs.pojo.annotations.BsonIgnore;

@MongoEntity(collection = "users")
public class User extends PanacheMongoEntity {
    public String name;
    public String email;
    public String universityId; // Batch 2024 University ID / NIM (e.g., 20240040001)
    public String passwordHash;
    public String role; // STUDENT, LECTURER, ADMIN
    public String classCode; // Batch 2024 TI cohorts only (e.g., TI24T, TI24I)
    public boolean mustChangePassword;

    /**
     * Transient academic cohort metadata computed from classCode + active academic period
     * (e.g. TI24T in 2026/2027 Gasal -> batchYear=2024, currentSemester=5;
     *       TI25T in 2026/2027 Gasal -> batchYear=2025, currentSemester=3).
     */
    @BsonIgnore
    public Integer batchYear;

    @BsonIgnore
    public Integer currentSemester;

    @BsonIgnore
    public String activeAcademicPeriod;

    @BsonIgnore
    public String activeTermType; // ODD (Gasal) or EVEN (Genap)

    @BsonIgnore
    public String nextQueuedPeriod; // e.g. "2026/2027 Genap"

    @BsonIgnore
    public Integer nextQueuedSemester; // e.g. 6 for Batch 24, 4 for Batch 25

    @BsonIgnore
    public String programName;

    /**
     * Base64-encoded JPEG/PNG snapshot captured during student registration.
     * Used as the biometric baseline for face matching during attendance check-in.
     * When null, the verify-face endpoint falls back to an approved result so that
     * students without a registered template can still check in.
     */
    public String faceTemplate;

    public static User findByEmail(String email) {
        return find("email", email).firstResult();
    }

    public static User findByUniversityId(String universityId) {
        if (universityId == null || universityId.isBlank()) {
            return null;
        }
        return find("universityId", universityId.trim().toUpperCase()).firstResult();
    }
}
