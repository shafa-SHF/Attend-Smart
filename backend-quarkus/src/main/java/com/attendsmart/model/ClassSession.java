package com.attendsmart.model;

import com.fasterxml.jackson.annotation.JsonIgnore;
import io.quarkus.mongodb.panache.PanacheMongoEntity;
import io.quarkus.mongodb.panache.common.MongoEntity;
import java.time.Duration;
import java.time.Instant;

@MongoEntity(collection = "class_sessions")
public class ClassSession extends PanacheMongoEntity {
    public static final Duration DEFAULT_DURATION = Duration.ofHours(2);

    public String subjectId;
    public String courseCode;
    public String courseName;
    public String lecturerId;
    public String qrCodePayload;
    /**
     * Per-session cryptographic secret used to derive HMAC-SHA256 rotating QR codes.
     * Never serialized to API clients.
     */
    @JsonIgnore
    public String qrSecret;
    public String floor;
    public String room;
    public boolean isActive;
    public Instant createdAt;
    public Instant expiresAt;
    public Instant closedAt;

    public static boolean isSessionLive(ClassSession session) {
        if (session == null || !session.isActive) {
            return false;
        }
        Instant now = Instant.now();
        if (session.closedAt != null && !now.isBefore(session.closedAt)) {
            return false;
        }
        Instant effectiveEnd = session.expiresAt != null
                ? session.expiresAt
                : (session.createdAt != null ? session.createdAt.plus(DEFAULT_DURATION) : null);
        return effectiveEnd == null || now.isBefore(effectiveEnd);
    }

    public static ClassSession findActiveByQrPayload(String qrPayload) {
        ClassSession session = find("qrCodePayload = ?1 and isActive = ?2", qrPayload, true).firstResult();
        return isSessionLive(session) ? session : null;
    }

    /**
     * Returns a shallow copy safe to serialize for STUDENT callers:
     * strips qrCodePayload and qrSecret so students cannot read QR payloads from session listings.
     */
    public static ClassSession redactedForStudent(ClassSession source) {
        if (source == null) {
            return null;
        }
        ClassSession copy = new ClassSession();
        copy.id = source.id;
        copy.subjectId = source.subjectId;
        copy.courseCode = source.courseCode;
        copy.courseName = source.courseName;
        copy.lecturerId = source.lecturerId;
        copy.qrCodePayload = null;
        copy.qrSecret = null;
        copy.floor = source.floor;
        copy.room = source.room;
        copy.isActive = source.isActive;
        copy.createdAt = source.createdAt;
        copy.expiresAt = source.expiresAt;
        copy.closedAt = source.closedAt;
        return copy;
    }
}
