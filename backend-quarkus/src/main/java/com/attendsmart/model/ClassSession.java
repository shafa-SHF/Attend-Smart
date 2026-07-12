package com.attendsmart.model;

import io.quarkus.mongodb.panache.PanacheMongoEntity;
import io.quarkus.mongodb.panache.common.MongoEntity;
import java.time.Instant;

@MongoEntity(collection = "class_sessions")
public class ClassSession extends PanacheMongoEntity {
    public String courseName;
    public String lecturerId;
    public String qrCodePayload;
    public String floor;
    public String room;
    public boolean isActive;
    public Instant createdAt;

    public static ClassSession findActiveByQrPayload(String qrPayload) {
        return find("qrCodePayload = ?1 and isActive = true", qrPayload).firstResult();
    }
}
