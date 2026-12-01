"use strict";

const $ = (id) => document.getElementById(id);

let staffList = [];

// Get today's date in Indian Standard Time
function getTodayIST() {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).format(new Date());
}

// STAFF DATE LOCK
function setTodayDate() {
    const dateInput = $("date");

    dateInput.value = getTodayIST();
    dateInput.readOnly = true;
}

setTodayDate();

// LOAD STAFF NAMES
async function loadStaff() {
    try {
        const response = await fetch("/api/staff");
        staffList = await response.json();

        $("staff").innerHTML =
            '<option value="">Select Staff</option>' +
            staffList.map(name =>
                `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`
            ).join("");

    } catch (error) {
        alert("Unable to load staff names.");
    }
}

loadStaff();

// MORNING / EVENING LABEL
$("type").addEventListener("change", function () {
    $("timeLabel").textContent =
        this.value === "morning" ? "IN TIME" : "OUT TIME";
});

// STAFF ATTENDANCE SUBMISSION
$("attendanceForm").addEventListener("submit", async function (event) {
    event.preventDefault();

    const date = $("date").value;
    const staff = $("staff").value;
    const type = $("type").value;
    const time = $("time").value;
    const site = $("site").value.trim();

    if (!date || !staff || !type || !time || !site) {
        $("message").textContent = "Please fill all fields.";
        return;
    }

    if (date !== getTodayIST()) {
        $("message").textContent = "You can enter only today's attendance.";
        setTodayDate();
        return;
    }

    if (new Date(date + "T00:00:00+05:30").getDay() === 0) {
        $("message").textContent = "Sunday attendance is not allowed.";
        return;
    }

    $("message").textContent = "Saving attendance...";

    try {
        const response = await fetch("/api/attendance", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                date,
                staff,
                type,
                time,
                site
            })
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error || "Unable to save attendance.");
        }

        $("message").textContent = result.message;
        $("site").value = "";
        $("time").value = "";

    } catch (error) {
        $("message").textContent = error.message;
    }
});

// ADMIN MODAL
$("adminButton").addEventListener("click", function () {
    $("adminModal").classList.remove("hidden");
});

$("closeAdmin").addEventListener("click", function () {
    $("adminModal").classList.add("hidden");
});

// ADMIN LOGIN
$("loginForm").addEventListener("submit", async function (event) {
    event.preventDefault();

    $("loginMessage").textContent = "Checking login...";

    try {
        const response = await fetch("/api/admin/login", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                username: $("username").value,
                password: $("password").value
            })
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error || "Login failed.");
        }

        $("loginSection").classList.add("hidden");
        $("dashboard").classList.remove("hidden");

        $("loginMessage").textContent = "";

        createMissingAttendanceForm();

        await loadRecords();

    } catch (error) {
        $("loginMessage").textContent = error.message;
    }
});

// CREATE ADMIN MISSING ATTENDANCE FORM
function createMissingAttendanceForm() {

    if ($("missingAttendanceForm")) return;

    const formHTML = `
        <div class="missing-attendance-box">

            <h2>Add Missing Attendance</h2>

            <p>Admin can add attendance for previous working days.</p>

            <form id="missingAttendanceForm">

                <label>Date</label>
                <input type="date" id="missingDate" required>

                <label>Staff Name</label>
                <select id="missingStaff" required>
                    <option value="">Select Staff</option>
                    ${staffList.map(name =>
                        `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`
                    ).join("")}
                </select>

                <h3>Morning Attendance</h3>

                <label>IN Time</label>
                <input type="time" id="missingMorningTime">

                <label>Morning Site Name</label>
                <input type="text" id="missingMorningSite" placeholder="Enter site name">

                <h3>Evening Attendance</h3>

                <label>OUT Time</label>
                <input type="time" id="missingEveningTime">

                <label>Evening Site Name</label>
                <input type="text" id="missingEveningSite" placeholder="Enter site name">

                <label>Attendance Edit Password</label>
                <input type="password" id="missingEditPassword" required>

                <button type="submit">SAVE MISSING ATTENDANCE</button>

                <p id="missingMessage"></p>

            </form>

        </div>
    `;

    $("dashboard").insertAdjacentHTML("afterbegin", formHTML);

    $("missingAttendanceForm").addEventListener("submit", saveMissingAttendance);
}

// SAVE MISSING ATTENDANCE
async function saveMissingAttendance(event) {

    event.preventDefault();

    const date = $("missingDate").value;
    const staff = $("missingStaff").value;

    const morningTime = $("missingMorningTime").value;
    const morningSite = $("missingMorningSite").value.trim();

    const eveningTime = $("missingEveningTime").value;
    const eveningSite = $("missingEveningSite").value.trim();

    const editPassword = $("missingEditPassword").value;

    const message = $("missingMessage");

    if (!date || !staff || !editPassword) {
        message.textContent = "Please fill date, staff and edit password.";
        return;
    }

    if (new Date(date + "T00:00:00+05:30").getDay() === 0) {
        message.textContent = "Sunday attendance is not allowed.";
        return;
    }

    if (!morningTime && !eveningTime) {
        message.textContent = "Enter at least one attendance time.";
        return;
    }

    if (
        (morningTime && !morningSite) ||
        (!morningTime && morningSite) ||
        (eveningTime && !eveningSite) ||
        (!eveningTime && eveningSite)
    ) {
        message.textContent = "Enter both time and site together.";
        return;
    }

    message.textContent = "Saving missing attendance...";

    try {

        const response = await fetch("/api/admin/records", {
            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({
                date,
                staff,
                morningTime,
                morningSite,
                eveningTime,
                eveningSite,
                editPassword
            })
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error || "Unable to save attendance.");
        }

        message.textContent = result.message;

        $("missingAttendanceForm").reset();

        await loadRecords();

    } catch (error) {
        message.textContent = error.message;
    }
}

// LOAD ADMIN ATTENDANCE RECORDS
async function loadRecords() {

    try {

        const response = await fetch("/api/admin/records");

        if (!response.ok) {
            throw new Error("Please login again.");
        }

        const records = await response.json();

        records.sort((a, b) => b.date.localeCompare(a.date));

        if (records.length === 0) {
            $("recordsBody").innerHTML =
                '<tr><td colspan="6">No attendance records found.</td></tr>';
            return;
        }

        $("recordsBody").innerHTML = records.map(record => `
            <tr>
                <td>${escapeHTML(record.date)}</td>
                <td>${escapeHTML(record.staff)}</td>
                <td>${escapeHTML(record.morningTime || "-")}</td>
                <td>${escapeHTML(record.morningSite || "-")}</td>
                <td>${escapeHTML(record.eveningTime || "-")}</td>
                <td>${escapeHTML(record.eveningSite || "-")}</td>
            </tr>
        `).join("");

    } catch (error) {

        $("recordsBody").innerHTML =
            `<tr><td colspan="6">${escapeHTML(error.message)}</td></tr>`;
    }
}

// HTML SAFETY
function escapeHTML(value) {

    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);

}

// ADMIN LOGOUT
$("logoutButton").addEventListener("click", async function () {

    await fetch("/api/admin/logout", {
        method: "POST"
    });

    $("dashboard").classList.add("hidden");
    $("loginSection").classList.remove("hidden");

    $("username").value = "";
    $("password").value = "";

    $("loginMessage").textContent = "";

});