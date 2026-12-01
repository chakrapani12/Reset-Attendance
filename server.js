"use strict";

require("dotenv").config();

const express = require("express");
const session = require("express-session");
const Database = require("better-sqlite3");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

// ========================================
// PATHS
// ========================================

const DATA_DIR = path.join(__dirname, "data");
const JSON_FILE = path.join(DATA_DIR, "attendance.json");
const DB_FILE = path.join(DATA_DIR, "attendance.db");

if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

// ========================================
// STAFF
// ========================================

const STAFF = [
    "ABRAR",
    "ARAVIND",
    "BHARATH",
    "CHAKRAPANI",
    "GOPI",
    "VENU"
];

// ========================================
// SQLITE DATABASE
// ========================================

const db = new Database(DB_FILE);

db.pragma("journal_mode = WAL");

db.exec(`
    CREATE TABLE IF NOT EXISTS attendance (
        id TEXT PRIMARY KEY,
        date TEXT NOT NULL,
        staff TEXT NOT NULL,
        morningTime TEXT DEFAULT '',
        morningSite TEXT DEFAULT '',
        eveningTime TEXT DEFAULT '',
        eveningSite TEXT DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_attendance_date
    ON attendance(date);

    CREATE INDEX IF NOT EXISTS idx_attendance_staff
    ON attendance(staff);
`);

// ========================================
// IMPORT OLD JSON RECORDS
// ========================================

function migrateJSON() {
    if (!fs.existsSync(JSON_FILE)) {
        console.log("No JSON file found. Skipping migration.");
        return;
    }

    const raw = fs.readFileSync(JSON_FILE, "utf8");
    const records = JSON.parse(raw);

    if (!Array.isArray(records)) {
        throw new Error("Attendance JSON must contain an array.");
    }

    const insert = db.prepare(`
        INSERT OR IGNORE INTO attendance (
            id,
            date,
            staff,
            morningTime,
            morningSite,
            eveningTime,
            eveningSite
        )
        VALUES (
            @id,
            @date,
            @staff,
            @morningTime,
            @morningSite,
            @eveningTime,
            @eveningSite
        )
    `);

    const migrate = db.transaction((items) => {
        for (const record of items) {
            insert.run({
                id: String(record.id),
                date: record.date,
                staff: record.staff,
                morningTime: record.morningTime || "",
                morningSite: record.morningSite || "",
                eveningTime: record.eveningTime || "",
                eveningSite: record.eveningSite || ""
            });
        }
    });

    migrate(records);

    console.log(
        `JSON migration checked: ${records.length} records.`
    );
}

migrateJSON();

// ========================================
// DATE FUNCTIONS
// ========================================

function getTodayIST() {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).format(new Date());
}

function validDate(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) {
        return false;
    }

    const parsed = new Date(date + "T00:00:00Z");

    return !isNaN(parsed.getTime()) &&
        parsed.toISOString().slice(0, 10) === date;
}

function isSunday(date) {
    return new Date(date + "T00:00:00Z").getUTCDay() === 0;
}

// ========================================
// MIDDLEWARE
// ========================================

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(session({
    secret: process.env.SESSION_SECRET || "change-this-secret",
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: "strict",
        secure: process.env.NODE_ENV === "production",
        maxAge: 8 * 60 * 60 * 1000
    }
}));

app.use(express.static(path.join(__dirname, "public")));

// ========================================
// DATABASE HELPERS
// ========================================

function readAttendance() {
    return db.prepare(`
        SELECT * FROM attendance
        ORDER BY date DESC
    `).all();
}

function adminOnly(req, res, next) {
    if (!req.session.admin) {
        return res.status(401).json({
            error: "Admin login required."
        });
    }

    next();
}

function checkEditPassword(password) {
    return Boolean(
        process.env.EDIT_PASSWORD &&
        password === process.env.EDIT_PASSWORD
    );
}

// ========================================
// STAFF LIST
// ========================================

app.get("/api/staff", (req, res) => {
    res.json(STAFF);
});

// ========================================
// STAFF ATTENDANCE
// ========================================

app.post("/api/attendance", (req, res) => {
    try {
        const { date, staff, type, time, site } = req.body;

        if (date !== getTodayIST()) {
            return res.status(403).json({
                error: "Staff can enter attendance only for today's date."
            });
        }

        if (
            !STAFF.includes(staff) ||
            !["morning", "evening"].includes(type) ||
            !/^\d{2}:\d{2}$/.test(time || "") ||
            !site?.trim()
        ) {
            return res.status(400).json({
                error: "Please fill all fields correctly."
            });
        }

        if (isSunday(date)) {
            return res.status(400).json({
                error: "Sunday attendance is not allowed."
            });
        }

        let record = db.prepare(`
            SELECT * FROM attendance
            WHERE date = ? AND staff = ?
        `).get(date, staff);

        if (!record) {
            const id = Date.now().toString();

            db.prepare(`
                INSERT INTO attendance (
                    id, date, staff
                )
                VALUES (?, ?, ?)
            `).run(id, date, staff);

            record = { id };
        }

        if (type === "morning") {
            db.prepare(`
                UPDATE attendance
                SET morningTime = ?, morningSite = ?
                WHERE id = ?
            `).run(time, site.trim(), record.id);
        } else {
            db.prepare(`
                UPDATE attendance
                SET eveningTime = ?, eveningSite = ?
                WHERE id = ?
            `).run(time, site.trim(), record.id);
        }

        res.json({
            message: "Attendance saved successfully."
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            error: "Unable to save attendance."
        });
    }
});

// ========================================
// ADMIN LOGIN
// ========================================

app.post("/api/admin/login", (req, res) => {
    const username = process.env.ADMIN_USERNAME;
    const password = process.env.ADMIN_PASSWORD;

    if (
        username &&
        password &&
        req.body.username === username &&
        req.body.password === password
    ) {
        return req.session.regenerate((err) => {
            if (err) {
                return res.status(500).json({
                    error: "Unable to start admin session."
                });
            }

            req.session.admin = true;

            res.json({
                message: "Login successful."
            });
        });
    }

    res.status(401).json({
        error: "Invalid username or password."
    });
});

// ========================================
// ADMIN VIEW RECORDS
// ========================================

app.get("/api/admin/records", adminOnly, (req, res) => {
    res.json(readAttendance());
});

// ========================================
// ADMIN ADD MISSING ATTENDANCE
// ========================================

app.post("/api/admin/records", adminOnly, (req, res) => {
    try {
        const {
            date,
            staff,
            morningTime,
            morningSite,
            eveningTime,
            eveningSite,
            editPassword
        } = req.body;

        if (!checkEditPassword(editPassword)) {
            return res.status(403).json({
                error: "Incorrect attendance edit password."
            });
        }

        if (!validDate(date) || !STAFF.includes(staff)) {
            return res.status(400).json({
                error: "Please select a valid date and staff member."
            });
        }

        if (isSunday(date)) {
            return res.status(400).json({
                error: "Sunday attendance is not allowed."
            });
        }

        if (
            (!morningTime || !morningSite?.trim()) &&
            (!eveningTime || !eveningSite?.trim())
        ) {
            return res.status(400).json({
                error: "Enter at least one complete attendance entry."
            });
        }

        if (
            (morningTime && !morningSite?.trim()) ||
            (!morningTime && morningSite?.trim()) ||
            (eveningTime && !eveningSite?.trim()) ||
            (!eveningTime && eveningSite?.trim())
        ) {
            return res.status(400).json({
                error: "Time and site must be entered together."
            });
        }

        const existing = db.prepare(`
            SELECT id FROM attendance
            WHERE date = ? AND staff = ?
        `).get(date, staff);

        if (existing) {
            return res.status(409).json({
                error: "Attendance already exists. Use Edit instead."
            });
        }

        db.prepare(`
            INSERT INTO attendance (
                id,
                date,
                staff,
                morningTime,
                morningSite,
                eveningTime,
                eveningSite
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(
            Date.now().toString(),
            date,
            staff,
            morningTime || "",
            morningSite || "",
            eveningTime || "",
            eveningSite || ""
        );

        res.json({
            message: "Missing attendance added successfully."
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            error: "Unable to add attendance."
        });
    }
});

// ========================================
// ADMIN EDIT ATTENDANCE
// ========================================

app.put("/api/admin/records/:id", adminOnly, (req, res) => {
    try {
        if (!checkEditPassword(req.body.editPassword)) {
            return res.status(403).json({
                error: "Incorrect attendance edit password."
            });
        }

        const record = db.prepare(`
            SELECT * FROM attendance WHERE id = ?
        `).get(req.params.id);

        if (!record) {
            return res.status(404).json({
                error: "Attendance record not found."
            });
        }

        const fields = [
            "morningTime",
            "morningSite",
            "eveningTime",
            "eveningSite"
        ];

        const updated = { ...record };

        for (const field of fields) {
            if (req.body[field] !== undefined) {
                updated[field] = String(req.body[field]).trim();
            }
        }

        if (
            (updated.morningTime && !updated.morningSite) ||
            (!updated.morningTime && updated.morningSite) ||
            (updated.eveningTime && !updated.eveningSite) ||
            (!updated.eveningTime && updated.eveningSite)
        ) {
            return res.status(400).json({
                error: "Time and site must be entered together."
            });
        }

        db.prepare(`
            UPDATE attendance
            SET morningTime = ?,
                morningSite = ?,
                eveningTime = ?,
                eveningSite = ?
            WHERE id = ?
        `).run(
            updated.morningTime,
            updated.morningSite,
            updated.eveningTime,
            updated.eveningSite,
            record.id
        );

        res.json({
            message: "Attendance updated successfully."
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            error: "Unable to update attendance."
        });
    }
});

// ========================================
// ADMIN LOGOUT
// ========================================

app.post("/api/admin/logout", (req, res) => {
    req.session.destroy(() => {
        res.json({
            message: "Logged out."
        });
    });
});

// ========================================
// START SERVER
// ========================================

app.listen(PORT, "0.0.0.0", () => {
    console.log("--------------------------------");
    console.log("RESET ILLUMINATIONS ATTENDANCE");
    console.log("--------------------------------");
    console.log(`Website: http://localhost:${PORT}`);
    console.log(`Database: ${DB_FILE}`);
    console.log("Date restriction: India Standard Time");
});