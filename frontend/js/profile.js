const API_BASE = "http://localhost:3000/api";
const PROFILE_API_URL = `${API_BASE}/profile`;
const PROFILE_PICTURE_API_URL = `${PROFILE_API_URL}/me/picture`;
const AUTH_ME_URL = `${API_BASE}/auth/me`;
const LOGOUT_URL = `${API_BASE}/auth/logout`;
const RESUMES_API_URL = `${API_BASE}/resumes`;
const INTERVIEW_API_URL = `${API_BASE}/applications/me/interviews`;

const TOKEN_KEY = "careerconnect_token";
const ROLE_KEY = "careerconnect_role";
const MAX_PROFILE_PICTURE_BYTES = 2 * 1024 * 1024;
const PROFILE_PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp"];

const profileForm = document.getElementById("profile-form");
const firstNameInput = document.getElementById("first-name");
const lastNameInput = document.getElementById("last-name");
const companyField = document.getElementById("company-field");
const companyInput = document.getElementById("company");
const headlineLabel = document.getElementById("headline-label");
const headlineInput = document.getElementById("headline");
const skillsField = document.getElementById("skills-field");
const skillsInput = document.getElementById("skills");
const phoneInput = document.getElementById("phone");
const locationInput = document.getElementById("location");
const summaryInput = document.getElementById("summary");
const summaryCount = document.getElementById("summary-count");
const errorMessage = document.getElementById("error-message");
const loginPrompt = document.getElementById("login-prompt");
const profileButton = document.getElementById("profile-button");

const pageTitle = document.getElementById("profile-page-title");
const savedProfileSubtitle = document.getElementById("saved-profile-subtitle");
const summaryInitials = document.getElementById("profile-initials");
const summaryName = document.getElementById("summary-name");
const summaryRole = document.getElementById("summary-role");
const summaryHeadline = document.getElementById("summary-headline");
const summaryCompany = document.getElementById("summary-company");
const summaryLocation = document.getElementById("summary-location");
const summaryEmail = document.getElementById("summary-email");
const profilePictureTrigger = document.getElementById("profile-picture-trigger");
const profilePictureFile = document.getElementById("profile-picture-file");
const profilePictureImage = document.getElementById("profile-picture-image");
const profilePictureControls = document.getElementById("profile-picture-controls");
const profilePictureSave = document.getElementById("profile-picture-save");
const profilePictureCancel = document.getElementById("profile-picture-cancel");
const profilePictureRemove = document.getElementById("profile-picture-remove");
const profilePictureStatus = document.getElementById("profile-picture-status");

const recruiterNavLink = document.getElementById("recruiter-nav-link");
const resumeNavLink = document.getElementById("resume-nav-link");
const logoutButton = document.getElementById("logout-button");
const resumesSection = document.getElementById("resumes-section");
const interviewsSection = document.getElementById("interviews");
const seekerFooterLink = document.getElementById("seeker-footer-link");
const recruiterFooterLink = document.getElementById("recruiter-footer-link");
const upcomingInterviewCount = document.getElementById("upcoming-interview-count");
const pastInterviewCount = document.getElementById("past-interview-count");
const upcomingInterviewList = document.getElementById("upcoming-interview-list");
const pastInterviewList = document.getElementById("past-interview-list");
const upcomingInterviewsEmpty = document.getElementById("upcoming-interviews-empty");
const pastInterviewsEmpty = document.getElementById("past-interviews-empty");
const hideAllPastInterviewsButton = document.getElementById("hide-all-past-interviews");
const toggleHiddenInterviewsButton = document.getElementById("toggle-hidden-interviews");

let profileExists = false;
let currentRole = sessionStorage.getItem(ROLE_KEY) === "recruiter" ? "recruiter" : "job_seeker";
let interviewInvitations = [];
const hiddenPastInterviews = new Set();
let showHiddenInterviews = false;
let savedProfilePictureUrl = null;
let pendingProfilePictureUrl = null;
let selectedProfilePicture = null;
let hasSavedProfilePicture = false;
let profilePictureBusy = false;

function getToken() {
    return sessionStorage.getItem(TOKEN_KEY);
}

function clearSession() {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(ROLE_KEY);
}

function handleUnauthorized(response) {
    if (response.status !== 401) {
        return false;
    }

    clearSession();
    loginPrompt.hidden = false;
    logoutButton.hidden = true;
    return true;
}

function showMessage(text, isSuccess = false) {
    errorMessage.textContent = text;
    errorMessage.classList.toggle("success", isSuccess);
}

function showProfilePictureStatus(message) {
    profilePictureStatus.textContent = message;
}

function updateProfilePictureControls() {
    const hasPendingPicture = Boolean(selectedProfilePicture);
    profilePictureControls.hidden = !hasPendingPicture && !hasSavedProfilePicture;
    profilePictureTrigger.setAttribute(
        "aria-label",
        hasSavedProfilePicture ? "Change profile picture" : "Choose a profile picture"
    );
    profilePictureSave.hidden = !hasPendingPicture;
    profilePictureCancel.hidden = !hasPendingPicture;
    profilePictureRemove.hidden = !hasSavedProfilePicture;
    profilePictureTrigger.disabled = profilePictureBusy;
    profilePictureSave.disabled = profilePictureBusy;
    profilePictureCancel.disabled = profilePictureBusy;
    profilePictureRemove.disabled = profilePictureBusy;
}

function showProfilePicture(url) {
    if (url) {
        profilePictureImage.src = url;
        profilePictureImage.hidden = false;
        summaryInitials.hidden = true;
    } else {
        profilePictureImage.removeAttribute("src");
        profilePictureImage.hidden = true;
        summaryInitials.hidden = false;
    }
}

function revokeProfilePictureUrl(url) {
    if (url) {
        URL.revokeObjectURL(url);
    }
}

async function loadProfilePicture() {
    const token = getToken();
    if (!token) {
        return false;
    }

    profilePictureTrigger.disabled = true;
    showProfilePictureStatus("Loading profile picture...");
    try {
        const response = await fetch(PROFILE_PICTURE_API_URL, {
            headers: { Authorization: `Bearer ${token}` }
        });

        if (response.status === 404) {
            revokeProfilePictureUrl(savedProfilePictureUrl);
            savedProfilePictureUrl = null;
            hasSavedProfilePicture = false;
            if (!selectedProfilePicture) {
                showProfilePicture(null);
                showProfilePictureStatus("");
            }
            updateProfilePictureControls();
            return true;
        }

        if (!response.ok) {
            if (handleUnauthorized(response)) {
                showProfilePictureStatus("Your session has expired. Please log in again.");
                return false;
            }
            let data = {};
            try {
                data = await response.json();
            } catch (error) {
                data = {};
            }
            showProfilePictureStatus(data.message || "Unable to load your profile picture.");
            return false;
        }

        const image = await response.blob();
        if (image.type !== "image/webp") {
            showProfilePictureStatus("The server returned an unsupported profile picture.");
            return false;
        }

        const imageUrl = URL.createObjectURL(image);
        revokeProfilePictureUrl(savedProfilePictureUrl);
        savedProfilePictureUrl = imageUrl;
        hasSavedProfilePicture = true;
        if (!selectedProfilePicture) {
            showProfilePicture(savedProfilePictureUrl);
            showProfilePictureStatus("");
        }
        updateProfilePictureControls();
        return true;
    } catch (error) {
        showProfilePictureStatus("Unable to load your profile picture. Please try again.");
        return false;
    } finally {
        profilePictureTrigger.disabled = profilePictureBusy;
    }
}

function clearPendingProfilePicture() {
    revokeProfilePictureUrl(pendingProfilePictureUrl);
    pendingProfilePictureUrl = null;
    selectedProfilePicture = null;
    profilePictureFile.value = "";
    showProfilePicture(hasSavedProfilePicture ? savedProfilePictureUrl : null);
    updateProfilePictureControls();
}

profilePictureTrigger.addEventListener("click", function () {
    if (!profilePictureBusy) {
        profilePictureFile.click();
    }
});

profilePictureFile.addEventListener("change", function () {
    const file = profilePictureFile.files && profilePictureFile.files[0];
    if (!file) {
        return;
    }

    if (file.size === 0 || file.size > MAX_PROFILE_PICTURE_BYTES) {
        profilePictureFile.value = "";
        showProfilePictureStatus("Choose a non-empty image no larger than 2 MiB.");
        return;
    }

    if (file.type && !PROFILE_PICTURE_TYPES.includes(file.type.toLowerCase())) {
        profilePictureFile.value = "";
        showProfilePictureStatus("Choose a JPEG, PNG, or WebP image.");
        return;
    }

    try {
        revokeProfilePictureUrl(pendingProfilePictureUrl);
        selectedProfilePicture = file;
        pendingProfilePictureUrl = URL.createObjectURL(file);
        showProfilePicture(pendingProfilePictureUrl);
        showProfilePictureStatus("Preview selected. Save to update your profile picture.");
        updateProfilePictureControls();
    } catch (error) {
        selectedProfilePicture = null;
        pendingProfilePictureUrl = null;
        profilePictureFile.value = "";
        showProfilePictureStatus("Unable to preview this image. Choose another file.");
        updateProfilePictureControls();
    }
});

profilePictureCancel.addEventListener("click", function () {
    if (profilePictureBusy) {
        return;
    }
    clearPendingProfilePicture();
    showProfilePictureStatus("Picture selection cancelled.");
});

profilePictureSave.addEventListener("click", async function () {
    if (!selectedProfilePicture || profilePictureBusy) {
        return;
    }

    const token = getToken();
    if (!token) {
        showProfilePictureStatus("Please log in to save a profile picture.");
        loginPrompt.hidden = false;
        return;
    }

    const formData = new FormData();
    formData.append("picture", selectedProfilePicture);
    profilePictureBusy = true;
    updateProfilePictureControls();
    showProfilePictureStatus("Saving profile picture...");

    try {
        const response = await fetch(PROFILE_PICTURE_API_URL, {
            method: "PUT",
            headers: { Authorization: `Bearer ${token}` },
            body: formData
        });

        if (!response.ok) {
            if (handleUnauthorized(response)) {
                clearPendingProfilePicture();
                showProfilePictureStatus("Your session has expired. Please log in again.");
                return;
            }
            let data = {};
            try {
                data = await response.json();
            } catch (error) {
                data = {};
            }
            clearPendingProfilePicture();
            showProfilePictureStatus(data.message || "Unable to save your profile picture.");
            return;
        }

        const savedUrl = pendingProfilePictureUrl;
        pendingProfilePictureUrl = null;
        selectedProfilePicture = null;
        profilePictureFile.value = "";
        revokeProfilePictureUrl(savedProfilePictureUrl);
        savedProfilePictureUrl = savedUrl;
        hasSavedProfilePicture = true;
        showProfilePicture(savedProfilePictureUrl);
        showProfilePictureStatus("Profile picture saved.");
    } catch (error) {
        clearPendingProfilePicture();
        showProfilePictureStatus("Unable to connect to the server. Your existing picture was kept.");
    } finally {
        profilePictureBusy = false;
        updateProfilePictureControls();
    }
});

profilePictureRemove.addEventListener("click", async function () {
    if (!hasSavedProfilePicture || profilePictureBusy) {
        return;
    }

    const token = getToken();
    if (!token) {
        showProfilePictureStatus("Please log in to remove your profile picture.");
        loginPrompt.hidden = false;
        return;
    }

    profilePictureBusy = true;
    updateProfilePictureControls();
    showProfilePictureStatus("Removing profile picture...");
    try {
        const response = await fetch(PROFILE_PICTURE_API_URL, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` }
        });
        if (!response.ok) {
            if (handleUnauthorized(response)) {
                showProfilePictureStatus("Your session has expired. Please log in again.");
                return;
            }
            let data = {};
            try {
                data = await response.json();
            } catch (error) {
                data = {};
            }
            showProfilePictureStatus(data.message || "Unable to remove your profile picture.");
            return;
        }

        clearPendingProfilePicture();
        revokeProfilePictureUrl(savedProfilePictureUrl);
        savedProfilePictureUrl = null;
        hasSavedProfilePicture = false;
        showProfilePicture(null);
        showProfilePictureStatus("Profile picture removed. Your initials are shown.");
    } catch (error) {
        showProfilePictureStatus("Unable to connect to the server. Your picture was kept.");
    } finally {
        profilePictureBusy = false;
        updateProfilePictureControls();
    }
});

profilePictureImage.addEventListener("error", function () {
    showProfilePicture(null);
    showProfilePictureStatus("Unable to display this picture. Your initials are shown.");
});

function updateSummaryCount() {
    summaryCount.textContent = String(summaryInput.value.length);
}

function formatFileSize(bytes) {
    if (bytes < 1024 * 1024) {
        return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function applyRoleLayout(role, email) {
    const isRecruiter = role === "recruiter";
    currentRole = isRecruiter ? "recruiter" : "job_seeker";
    sessionStorage.setItem(ROLE_KEY, currentRole);

    pageTitle.textContent = isRecruiter ? "Recruiter Profile" : "My Profile";
    savedProfileSubtitle.textContent = isRecruiter
        ? "Share your role and company details for candidates and your team."
        : "Keep your contact details, headline, and skills up to date.";

    summaryRole.textContent = isRecruiter ? "Recruiter" : "Job Seeker";
    summaryRole.hidden = false;
    summaryEmail.textContent = email || "";

    companyField.hidden = !isRecruiter;
    companyInput.required = isRecruiter;
    skillsField.hidden = isRecruiter;
    skillsInput.required = !isRecruiter;

    headlineLabel.textContent = isRecruiter ? "Role / Title" : "Headline";
    headlineInput.placeholder = isRecruiter
        ? "e.g. Technical Recruiter"
        : "e.g. Junior Software Developer";

    resumesSection.hidden = isRecruiter;
    interviewsSection.hidden = isRecruiter;
    recruiterNavLink.hidden = !isRecruiter;
    resumeNavLink.hidden = isRecruiter;
    recruiterFooterLink.hidden = !isRecruiter;
    seekerFooterLink.hidden = isRecruiter;
    logoutButton.hidden = false;

    updateSummary();
}

function updateSummary() {
    const firstName = firstNameInput.value.trim();
    const lastName = lastNameInput.value.trim();
    const headline = headlineInput.value.trim();
    const company = companyInput.value.trim();
    const location = locationInput.value.trim();

    const initials = (firstName.charAt(0) + lastName.charAt(0)) || "?";

    summaryInitials.textContent = initials;
    summaryName.textContent = `${firstName} ${lastName}`.trim() || "Your Name";
    summaryHeadline.textContent =
        headline ||
        (currentRole === "recruiter"
            ? "Add your recruiting title"
            : "Add a headline to stand out to recruiters");
    summaryCompany.textContent = company ? `Company: ${company}` : "";
    summaryCompany.hidden = !company;
    summaryLocation.textContent = location;
}

function fillForm(profile) {
    firstNameInput.value = profile.firstName || "";
    lastNameInput.value = profile.lastName || "";
    companyInput.value = profile.company || "";
    headlineInput.value = profile.headline || "";
    phoneInput.value = profile.phone || "";
    locationInput.value = profile.location || "";
    summaryInput.value = profile.summary || "";
    skillsInput.value = Array.isArray(profile.skills) ? profile.skills.join(", ") : "";
    updateSummaryCount();
    updateSummary();
}

async function loadAccount() {
    const token = getToken();
    if (!token) {
        showMessage("Please log in to view your profile.");
        loginPrompt.hidden = false;
        return null;
    }

    try {
        const response = await fetch(AUTH_ME_URL, {
            headers: { Authorization: `Bearer ${token}` }
        });

        if (!response.ok) {
            if (handleUnauthorized(response)) {
                showMessage("Your session has expired. Please log in again.");
                return null;
            }
            const data = await response.json();
            showMessage(data.message || "Unable to verify your account.");
            return null;
        }

        const data = await response.json();
        applyRoleLayout(data.user.role, data.user.email);
        return data.user;
    } catch (error) {
        showMessage("Unable to connect to the server. Please try again.");
        return null;
    }
}

async function loadProfile() {
    const token = getToken();
    if (!token) {
        return;
    }

    try {
        const response = await fetch(`${PROFILE_API_URL}/me`, {
            headers: { Authorization: `Bearer ${token}` }
        });

        if (response.status === 404) {
            showMessage(
                currentRole === "recruiter"
                    ? "Complete your recruiter profile so your company details are saved."
                    : "Complete your profile to start applying to jobs.",
                true
            );
            return;
        }

        const data = await response.json();

        if (!response.ok) {
            if (handleUnauthorized(response)) {
                showMessage("Your session has expired. Please log in again.");
                return;
            }
            showMessage(data.message || "Unable to load your profile.");
            return;
        }

        profileExists = true;
        fillForm(data.profile);
    } catch (error) {
        showMessage("Unable to connect to the server. Please try again.");
    }
}

async function downloadProfileResume(resume, button) {
    const token = getToken();
    if (!token) {
        return;
    }

    button.disabled = true;
    button.textContent = "Downloading...";

    try {
        const response = await fetch(`${RESUMES_API_URL}/${encodeURIComponent(resume.id)}/download`, {
            headers: { Authorization: `Bearer ${token}` }
        });

        if (!response.ok) {
            if (handleUnauthorized(response)) {
                showMessage("Your session has expired. Please log in again.");
                return;
            }
            const data = await response.json();
            showMessage(data.message || "Unable to download resume.");
            return;
        }

        const fileUrl = URL.createObjectURL(await response.blob());
        const link = document.createElement("a");
        link.href = fileUrl;
        link.download = resume.original_name;
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(function () {
            URL.revokeObjectURL(fileUrl);
        }, 1000);
    } catch (error) {
        showMessage("Unable to download resume. Please try again.");
    } finally {
        button.textContent = "Download";
        button.disabled = false;
    }
}

function renderProfileResume(resume) {
    const item = document.createElement("li");
    item.className = "interview-item profile-resume-item";

    const details = document.createElement("div");
    const name = document.createElement("h4");
    name.textContent = resume.original_name;

    const meta = document.createElement("p");
    let metaText = formatFileSize(resume.file_size);
    if (resume.uploaded_at) {
        const uploadedAt = new Date(resume.uploaded_at);
        if (!Number.isNaN(uploadedAt.getTime())) {
            metaText += ` · Uploaded ${uploadedAt.toLocaleDateString()}`;
        }
    }
    meta.textContent = metaText;
    details.append(name, meta);

    const downloadBtn = document.createElement("button");
    downloadBtn.type = "button";
    downloadBtn.className = "secondary-button";
    downloadBtn.textContent = "Download";
    downloadBtn.addEventListener("click", function () {
        downloadProfileResume(resume, downloadBtn);
    });

    item.append(details, downloadBtn);
    return item;
}

async function loadProfileResumes() {
    const status = document.getElementById("profile-resumes-status");
    const list = document.getElementById("profile-resume-list");
    const token = getToken();

    if (!token) {
        status.textContent = "Please log in to view your resumes.";
        return;
    }

    try {
        const response = await fetch(RESUMES_API_URL, {
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await response.json();

        if (!response.ok) {
            if (handleUnauthorized(response)) {
                status.textContent = "Your session has expired. Please log in again.";
                return;
            }
            status.textContent = data.message || "Unable to load your resumes.";
            return;
        }

        const resumes = Array.isArray(data.resumes) ? data.resumes : [];
        list.replaceChildren(...resumes.map(renderProfileResume));
        status.textContent = resumes.length
            ? ""
            : "You have not uploaded a resume yet.";
    } catch (error) {
        status.textContent = "Unable to connect to the server. Please try again.";
    }
}

function createInterviewIcon(pathData) {
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("width", "16");
    icon.setAttribute("height", "16");
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("focusable", "false");

    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", pathData);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.8");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    icon.append(path);
    return icon;
}

function createInterviewDetail(iconPath, text) {
    const detail = document.createElement("span");
    detail.className = "interview-detail";
    detail.append(createInterviewIcon(iconPath));

    const label = document.createElement("span");
    label.textContent = text;
    detail.append(label);
    return detail;
}

function formatInterviewDate(scheduledAt) {
    if (Number.isNaN(scheduledAt.getTime())) {
        return "Date and time unavailable";
    }

    const date = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        weekday: "short",
        month: "long",
        day: "numeric",
        year: "numeric"
    }).format(scheduledAt);
    const time = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        hour: "numeric",
        minute: "2-digit"
    }).format(scheduledAt);
    return `${date} at ${time} ET`;
}

function renderInterviewInvitation(record, isUpcoming) {
    const { invitation, scheduledAt, key } = record;
    const item = document.createElement("li");
    item.className = `interview-item interview-card${isUpcoming ? "" : " past-interview-card"}`;

    const dateBlock = document.createElement("div");
    dateBlock.className = "interview-date-block";
    if (Number.isNaN(scheduledAt.getTime())) {
        dateBlock.textContent = "Date unavailable";
    } else {
        const month = document.createElement("span");
        month.className = "interview-date-month";
        month.textContent = new Intl.DateTimeFormat("en-US", {
            timeZone: "America/New_York",
            month: "short"
        }).format(scheduledAt);

        const day = document.createElement("strong");
        day.className = "interview-date-day";
        day.textContent = new Intl.DateTimeFormat("en-US", {
            timeZone: "America/New_York",
            day: "numeric"
        }).format(scheduledAt);

        const year = document.createElement("span");
        year.className = "interview-date-year";
        year.textContent = new Intl.DateTimeFormat("en-US", {
            timeZone: "America/New_York",
            year: "numeric"
        }).format(scheduledAt);
        dateBlock.append(month, day, year);
    }

    const content = document.createElement("div");
    content.className = "interview-card-content";
    const headingRow = document.createElement("div");
    headingRow.className = "interview-card-heading";
    const heading = document.createElement("h5");
    heading.textContent = `${invitation.jobTitle} at ${invitation.company}`;
    headingRow.append(heading);
    const badge = document.createElement("span");
    badge.className = `interview-status-badge${isUpcoming ? " upcoming" : " past"}`;
    badge.textContent = isUpcoming ? "Upcoming" : "Past";
    headingRow.append(badge);
    content.append(headingRow);

    const time = document.createElement("time");
    time.className = "interview-detail";
    if (!Number.isNaN(scheduledAt.getTime())) {
        time.dateTime = scheduledAt.toISOString();
    }
    time.append(createInterviewIcon("M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"));
    const timeLabel = document.createElement("span");
    timeLabel.textContent = formatInterviewDate(scheduledAt);
    time.append(timeLabel);
    content.append(time);

    if (invitation.location) {
        content.append(createInterviewDetail(
            "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z M12 10a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
            invitation.location
        ));
    }

    if (invitation.meetingLink) {
        let safeMeetingUrl = null;
        try {
            const meetingUrl = new URL(invitation.meetingLink);
            if (meetingUrl.protocol === "https:" && !meetingUrl.username && !meetingUrl.password) {
                safeMeetingUrl = meetingUrl.href;
            }
        } catch (error) {
            safeMeetingUrl = null;
        }
        if (safeMeetingUrl) {
            const link = document.createElement("a");
            link.className = "interview-detail interview-meeting-link";
            link.href = safeMeetingUrl;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.append(createInterviewIcon("M14 3h7v7m-1-6-9 9M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"));
            const linkLabel = document.createElement("span");
            linkLabel.textContent = "Join interview";
            link.append(linkLabel);
            content.append(link);
        } else {
            content.append(createInterviewDetail(
                "M14 3h7v7m-1-6-9 9M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
                `Meeting link: ${invitation.meetingLink}`
            ));
        }
    }

    if (invitation.message) {
        const message = document.createElement("div");
        message.className = "interview-message";
        const messageLabel = document.createElement("span");
        messageLabel.className = "interview-message-label";
        messageLabel.textContent = "Recruiter message";
        const messageText = document.createElement("p");
        messageText.textContent = invitation.message;
        message.append(messageLabel, messageText);
        content.append(message);
    }

    if (!isUpcoming) {
        const hideButton = document.createElement("button");
        hideButton.type = "button";
        hideButton.className = "interview-hide-button";
        const isHidden = hiddenPastInterviews.has(key);
        hideButton.textContent = isHidden ? "Restore" : "Hide";
        hideButton.setAttribute(
            "aria-label",
            `${isHidden ? "Restore" : "Hide"} interview: ${invitation.jobTitle} at ${invitation.company}`
        );
        hideButton.addEventListener("click", function () {
            if (isHidden) {
                hiddenPastInterviews.delete(key);
            } else {
                hiddenPastInterviews.add(key);
            }
            renderInterviewInvitations();
        });
        content.append(hideButton);
    }

    item.append(dateBlock, content);
    return item;
}

function renderInterviewInvitations() {
    const now = Date.now();
    const upcoming = [];
    const past = [];
    interviewInvitations.forEach(function (record) {
        if (record.scheduledAt.getTime() >= now) {
            upcoming.push(record);
        } else {
            past.push(record);
        }
    });
    upcoming.sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
    past.sort((a, b) => b.scheduledAt.getTime() - a.scheduledAt.getTime());

    const visiblePast = showHiddenInterviews
        ? past
        : past.filter(record => !hiddenPastInterviews.has(record.key));
    upcomingInterviewCount.textContent = String(upcoming.length);
    pastInterviewCount.textContent = String(visiblePast.length);

    upcomingInterviewList.replaceChildren(...upcoming.map(record => renderInterviewInvitation(record, true)));
    pastInterviewList.replaceChildren(...visiblePast.map(record => renderInterviewInvitation(record, false)));
    upcomingInterviewsEmpty.hidden = upcoming.length > 0;
    pastInterviewsEmpty.hidden = visiblePast.length > 0;
    if (!visiblePast.length && hiddenPastInterviews.size && !showHiddenInterviews) {
        pastInterviewsEmpty.textContent = "All past interviews are hidden.";
    } else {
        pastInterviewsEmpty.textContent = "No past interviews.";
    }

    hideAllPastInterviewsButton.hidden = past.length === 0;
    toggleHiddenInterviewsButton.hidden = hiddenPastInterviews.size === 0;
    toggleHiddenInterviewsButton.textContent = showHiddenInterviews
        ? "Hide hidden interviews"
        : `Show hidden interviews (${hiddenPastInterviews.size})`;
}

async function loadInterviewInvitations() {
    const status = document.getElementById("interview-status");
    const token = getToken();
    if (!token) {
        status.textContent = "Please log in to view your interview invitations.";
        return;
    }

    try {
        const response = await fetch(INTERVIEW_API_URL, {
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await response.json();
        if (!response.ok) {
            if (handleUnauthorized(response)) {
                status.textContent = "Your session has expired. Please log in again.";
                return;
            }
            status.textContent = data.message || "Unable to load interview invitations.";
            return;
        }

        const invitations = Array.isArray(data.invitations) ? data.invitations : [];
        interviewInvitations = invitations.map(function (invitation, key) {
            return { invitation, key, scheduledAt: new Date(invitation.scheduledAt) };
        });
        hiddenPastInterviews.clear();
        showHiddenInterviews = false;
        renderInterviewInvitations();
        status.textContent = invitations.length
            ? ""
            : "You have no interview invitations yet.";
    } catch (error) {
        status.textContent = "Unable to connect to the server. Please try again.";
    }
}

hideAllPastInterviewsButton.addEventListener("click", function () {
    interviewInvitations.forEach(function (record) {
        if (!(record.scheduledAt.getTime() >= Date.now())) {
            hiddenPastInterviews.add(record.key);
        }
    });
    showHiddenInterviews = false;
    renderInterviewInvitations();
});

toggleHiddenInterviewsButton.addEventListener("click", function () {
    showHiddenInterviews = !showHiddenInterviews;
    renderInterviewInvitations();
});

[firstNameInput, lastNameInput, companyInput, headlineInput, locationInput].forEach(function (input) {
    input.addEventListener("input", updateSummary);
});

summaryInput.addEventListener("input", updateSummaryCount);

logoutButton.addEventListener("click", async function () {
    const token = getToken();
    if (token) {
        try {
            await fetch(LOGOUT_URL, {
                method: "POST",
                headers: { Authorization: `Bearer ${token}` }
            });
        } catch (error) {
            // Still clear local session if request fails.
        }
    }
    clearSession();
    window.location.href = "login.html";
});

profileForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    const isRecruiter = currentRole === "recruiter";
    const profile = {
        firstName: firstNameInput.value.trim(),
        lastName: lastNameInput.value.trim(),
        company: isRecruiter ? companyInput.value.trim() : "",
        phone: phoneInput.value.trim(),
        location: locationInput.value.trim(),
        headline: headlineInput.value.trim(),
        summary: summaryInput.value.trim(),
        skills: isRecruiter
            ? []
            : skillsInput.value.split(",").map(function (skill) { return skill.trim(); }).filter(Boolean)
    };

    showMessage("");

    if (
        !profile.firstName ||
        !profile.lastName ||
        !profile.phone ||
        !profile.location ||
        !profile.headline
    ) {
        showMessage("Please complete all required fields.");
        return;
    }

    if (isRecruiter && !profile.company) {
        showMessage("Please enter your company or organization.");
        return;
    }

    if (!isRecruiter && profile.skills.length === 0) {
        showMessage("Please add at least one skill.");
        return;
    }

    const token = getToken();
    if (!token) {
        showMessage("Please log in to save your profile.");
        loginPrompt.hidden = false;
        return;
    }

    profileButton.textContent = "Saving...";
    profileButton.disabled = true;

    try {
        const response = await fetch(profileExists ? `${PROFILE_API_URL}/me` : PROFILE_API_URL, {
            method: profileExists ? "PUT" : "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify(profile)
        });

        const data = await response.json();

        if (!response.ok) {
            if (handleUnauthorized(response)) {
                showMessage("Your session has expired. Please log in again.");
                return;
            }
            showMessage(data.message || "Unable to save your profile.");
            return;
        }

        profileExists = true;
        fillForm(data.profile);
        showMessage("Profile saved successfully.", true);
    } catch (error) {
        showMessage("Unable to connect to the server. Please try again.");
    } finally {
        profileButton.textContent = "Save Profile";
        profileButton.disabled = false;
    }
});

async function initProfilePage() {
    const user = await loadAccount();
    if (!user) {
        return;
    }

    await Promise.all([loadProfile(), loadProfilePicture()]);
    if (user.role !== "recruiter") {
        loadProfileResumes();
        loadInterviewInvitations();
    }
}

initProfilePage();
