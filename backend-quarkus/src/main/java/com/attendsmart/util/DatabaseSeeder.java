package com.attendsmart.util;

import com.attendsmart.model.User;
import com.attendsmart.resource.AuthResource;
import io.quarkus.runtime.StartupEvent;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;

@ApplicationScoped
public class DatabaseSeeder {

    void onStart(@Observes StartupEvent ev) {
        if (User.count() == 0) {
            // Seed Student
            User student = new User();
            student.name = "John Doe";
            student.email = "student@attendsmart.com";
            student.passwordHash = AuthResource.hashPassword("password");
            student.role = "STUDENT";
            student.persist();

            // Seed Lecturer
            User lecturer = new User();
            lecturer.name = "Prof. Julian Sterling";
            lecturer.email = "lecturer@attendsmart.com";
            lecturer.passwordHash = AuthResource.hashPassword("password");
            lecturer.role = "LECTURER";
            lecturer.persist();

            // Seed Admin
            User admin = new User();
            admin.name = "System Admin";
            admin.email = "admin@attendsmart.com";
            admin.passwordHash = AuthResource.hashPassword("password");
            admin.role = "ADMIN";
            admin.persist();

            System.out.println("Database seeded with default accounts: student@attendsmart.com, lecturer@attendsmart.com, admin@attendsmart.com (password: 'password')");
        }
    }
}
