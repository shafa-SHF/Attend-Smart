package com.attendsmart.model;

import io.quarkus.mongodb.panache.PanacheMongoEntity;
import io.quarkus.mongodb.panache.common.MongoEntity;

@MongoEntity(collection = "users")
public class User extends PanacheMongoEntity {
    public String name;
    public String email;
    public String passwordHash;
    public String role; // STUDENT, LECTURER, ADMIN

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
}
