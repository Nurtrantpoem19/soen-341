// AI Job Matching Suggestions panel on the job search page (Sprint 4).
// Exports initializeJobRecommendations for the jsdom tests; in the browser it starts itself.
// All AI and job text is written with textContent, never innerHTML.
(function (root) {
    function createRecommendationRequest(environment) {
        return async function request(path, options = {}) {
            const token = environment.sessionStorage.getItem("careerconnect_token");
            if (!token) throw Object.assign(new Error("Please log in to get job recommendations."), { status: 401 });
            let response;
            try {
                response = await environment.fetch(`http://localhost:3000/api${path}`, {
                    ...options,
                    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }
                });
            } catch {
                throw new Error("Unable to connect to the server. Please try again.");
            }
            if (response.status === 401) {
                environment.sessionStorage.removeItem("careerconnect_token");
                throw Object.assign(new Error("Your session has expired. Please log in again."), { status: 401 });
            }
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw Object.assign(new Error(data.message || "Unable to load recommendations. Please try again."), { status: response.status });
            return data;
        };
    }

    function initializeJobRecommendations({ document, request }) {
        const get = id => document.getElementById(id);
        const form = get("recommendation-form");
        const select = get("recommendation-resume");
        const button = get("recommendation-button");
        const status = get("recommendation-status");
        const list = get("recommendation-list");

        function element(tag, text, className) {
            const node = document.createElement(tag);
            if (text !== undefined) node.textContent = text;
            if (className) node.className = className;
            return node;
        }

        function showLogin() {
            form.hidden = true;
            list.replaceChildren();
            status.textContent = "";
            get("recommendation-login").hidden = false;
        }

        function card(item) {
            const li = element("li", undefined, "job-card recommendation-card");
            const header = element("div", undefined, "job-card-header");
            const heading = element("div");
            const title = element("h3");
            const link = element("a", item.title);
            link.href = `job.html?id=${encodeURIComponent(item.jobId)}`;
            title.append(link);
            heading.append(title, element("p", `${item.company} · ${item.location}`, "job-company"));
            const score = element("span", `${item.score}% fit`, "recommendation-score");
            score.dataset.level = item.score >= 80 ? "high" : item.score >= 60 ? "medium" : "low";
            header.append(heading, score);
            const tags = element("div", undefined, "job-tags");
            tags.append(element("span", item.employmentType, "job-tag"));
            item.matchedSkills.forEach(skill => tags.append(element("span", skill, "job-tag recommendation-skill")));
            li.append(header, element("p", item.reason, "recommendation-reason"), tags);
            return li;
        }

        function render(result) {
            list.replaceChildren(...result.recommendations.map(card));
            status.textContent = result.recommendations.length
                ? ""
                : "No strong matches right now. Try again after updating your resume or profile, or when new jobs are posted.";
        }

        function setResumes(resumes, preferredId) {
            select.replaceChildren(...resumes.map(resume => new document.defaultView.Option(resume.original_name, String(resume.id))));
            if (resumes.some(resume => resume.id === preferredId)) select.value = String(preferredId);
            button.disabled = resumes.length === 0;
            if (!resumes.length) {
                status.replaceChildren("Upload a resume first on the ", Object.assign(element("a", "resume page"), { href: "resume.html" }), " to get recommendations.");
            }
        }

        async function load() {
            let resumes;
            try {
                resumes = (await request("/resumes")).resumes || [];
            } catch (error) {
                if (error.status === 401) return showLogin();
                status.textContent = error.message;
                return;
            }
            let saved = null;
            try {
                saved = await request("/job-recommendations");
            } catch (error) {
                if (error.status === 401) return showLogin();
                if (error.status !== 404) status.textContent = error.message;
            }
            form.hidden = false;
            setResumes(resumes, saved ? saved.resumeId : null);
            if (saved && resumes.length) render(saved);
        }

        async function submit(event) {
            if (event) event.preventDefault();
            if (!select.value) return;
            button.disabled = true;
            button.textContent = "Finding jobs…";
            status.textContent = "This usually takes 10 to 30 seconds.";
            try {
                render(await request("/job-recommendations", { method: "POST", body: JSON.stringify({ resumeId: Number(select.value) }) }));
            } catch (error) {
                if (error.status === 401) showLogin();
                else status.textContent = error.message || "Unable to get recommendations. Please try again.";
            } finally {
                button.disabled = false;
                button.textContent = "Get AI recommendations";
            }
        }

        form.addEventListener("submit", submit);
        return { ready: load(), submit };
    }

    if (typeof module === "object" && module.exports) module.exports = { initializeJobRecommendations, createRecommendationRequest };
    else initializeJobRecommendations({ document: root.document, request: createRecommendationRequest(root) });
})(globalThis);
