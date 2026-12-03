package com.attendsmart.model;

import io.quarkus.mongodb.panache.PanacheMongoEntity;
import io.quarkus.mongodb.panache.common.MongoEntity;
import org.bson.codecs.pojo.annotations.BsonIgnore;
import java.time.Instant;
import java.util.List;

@MongoEntity(collection = "attendance_records")
public class AttendanceRecord extends PanacheMongoEntity {
    public String studentId;
    public String sessionId;
    public Instant timestamp;
    public String status; // PRESENT, ABSENT, LATE
    public List<String> verificationMethods; // QR, GPS, FACE, SURROUNDINGS_360
    public String location;
    public String facePhotoBase64;
    public boolean surroundingsVerified;
    public List<String> surroundingsSnapshotsBase64;

    @BsonIgnore
    public String studentName;

    @BsonIgnore
    public String studentEmail;

    @BsonIgnore
    public String subjectId;

    @BsonIgnore
    public String courseCode;

    @BsonIgnore
    public String courseName;

    public static List<AttendanceRecord> findByStudent(String studentId) {
        return list("studentId", studentId);
    }

    public static List<AttendanceRecord> findBySession(String sessionId) {
        return list("sessionId", sessionId);
    }
}
