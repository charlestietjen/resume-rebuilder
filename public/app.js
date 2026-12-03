const historyListEl = document.getElementById("history-list");
const newRunBtn = document.getElementById("new-run-btn");
const apiWarningEl = document.getElementById("api-warning");
const modelBadgeEl = document.getElementById("model-badge");

const formEl = document.getElementById("generate-form");
const companyInputEl = document.getElementById("company-input");
const roleInputEl = document.getElementById("role-input");
const jdInputEl = document.getElementById("jd-input");
const notesInputEl = document.getElementById("notes-input");
const generateBtn = document.getElementById("generate-btn");
const statusTextEl = document.getElementById("status-text");
const errorBoxEl = document.getElementById("error-box");

const resultsSectionEl = document.getElementById("results-section");
const resultTitleEl = document.getElementById("result-title");
const resultMetaEl = document.getElementById("result-meta");
const pageBadgeEl = document.getElementById("page-badge");
const warningsBoxEl = document.getElementById("warnings-box");
const pdfPreviewEl = document.getElementById("pdf-preview");
const coverLetterTextEl = document.getElementById("cover-letter-text");
const copyClBtn = document.getElementById("copy-cl-btn");
const downloadPdfEl = document.getElementById("download-pdf");
const downloadTexEl = document.getElementById("download-tex");
const downloadClEl = document.getElementById("download-cl");
const bookmarkletLinkEl = document.getElementById("bookmarklet-link");
const copyBookmarkletBtn = document.getElementById("copy-bookmarklet-btn");

const linkedJobBadgeEl = document.getElementById("linked-job-badge");

const tabBtns = document.querySelectorAll(".tab-btn");
const tabPanels = {
  tailor: document.getElementById("tab-tailor"),
  feed: document.getElementById("tab-feed"),
  tracker: document.getElementById("tab-tracker"),
};
const feedCountBadgeEl = document.getElementById("feed-count-badge");
const trackerCountBadgeEl = document.getElementById("tracker-count-badge");

const fetchJobsBtn = document.getElementById("fetch-jobs-btn");
const feedKeywordsInputEl = document.getElementById("feed-keywords-input");
const fetchSummaryBoxEl = document.getElementById("fetch-summary-box");
const feedSearchEl = document.getElementById("feed-search");
const feedLocationFilterEl = document.getElementById("feed-location-filter");
const feedSourceFilterEl = document.getElementById("feed-source-filter");
const feedStatusFilterEl = document.getElementById("feed-status-filter");
const feedSortEl = document.getElementById("feed-sort");
const feedListEl = document.getElementById("feed-list");

const statAppliedEl = document.getElementById("stat-applied");
const statWarmIntrosEl = document.getElementById("stat-warm-intros");
const statRepliesEl = document.getElementById("stat-replies");
const statInterviewsEl = document.getElementById("stat-interviews");
const trackerSearchEl = document.getElementById("tracker-search");
const trackerStageFilterEl = document.getElementById("tracker-stage-filter");
const trackerWarmFilterEl = document.getElementById("tracker-warm-filter");
const trackerReplyFilterEl = document.getElementById("tracker-reply-filter");
const trackerTagFilterEl = document.getElementById("tracker-tag-filter");
const trackerListEl = document.getElementById("tracker-list");

let activeRunId = null;
let activeJobId = null;

function buildBookmarkletCode(origin) {
  const fn = () => {
    const sel = window.getSelection ? window.getSelection().toString().trim() : "";
    let text = sel;
    if (!text) {
      const docs = [document];
      const iframes = document.querySelectorAll("iframe");
      for (let i = 0; i < iframes.length; i++) {
        try {
          if (iframes[i].contentDocument) docs.push(iframes[i].contentDocument);
        } catch (_e) {
          /* ignore cross-origin iframe */
        }
      }
      const specificSelectors = [
        "#jobDescriptionText",
        "[data-testid='jobsearch-JobComponent-description']",
        ".jobs-description__content",
        ".show-more-less-html__markup",
      ];
      for (const d of docs) {
        for (const s of specificSelectors) {
          const el = d.querySelector(s);
          if (el && el.innerText && el.innerText.trim().length > 150) {
            text = el.innerText.trim();
            break;
          }
        }
        if (text) break;
      }
      if (!text) {
        for (const s of ["main", "article"]) {
          const el = document.querySelector(s);
          if (el && el.innerText && el.innerText.trim().length > 150) {
            text = el.innerText.trim();
            break;
          }
        }
      }
      if (!text) {
        text = (document.body && document.body.innerText ? document.body.innerText : "").trim();
      }
      let trimmed = text;
      const startMarkers = [
        /Full job description\s*/i,
        /About the job\s*/i,
      ];
      for (const re of startMarkers) {
        const m = trimmed.match(re);
        if (m && m.index !== undefined) {
          const candidate = trimmed.slice(m.index + m[0].length);
          if (candidate.trim().length > 100) {
            trimmed = candidate;
            break;
          }
        }
      }
      const endMarkers = [
        /\n\s*Report job\b/i,
        /\n\s*Report this job\b/i,
        /\n\s*Set alert for similar jobs\b/i,
      ];
      for (const re of endMarkers) {
        const m = trimmed.match(re);
        if (m && m.index !== undefined && m.index > 100) {
          trimmed = trimmed.slice(0, m.index);
          break;
        }
      }
      text = trimmed.replace(/\n{3,}/g, "\n\n").trim();
    }
    const payload = JSON.stringify({
      title: document.title || "",
      url: location.href,
      text: text.slice(0, 15000),
    });
    window.open("__ORIGIN__/#import=" + encodeURIComponent(payload), "_blank");
  };
  return "javascript:(" + fn.toString().replace("__ORIGIN__", origin) + ")();";
}

function setupBookmarklet() {
  const code = buildBookmarkletCode(window.location.origin);
  bookmarkletLinkEl.href = code;
  copyBookmarkletBtn.addEventListener("click", async () => {
    await navigator.clipboard.writeText(code);
    const orig = copyBookmarkletBtn.textContent;
    copyBookmarkletBtn.textContent = "Copied!";
    setTimeout(() => {
      copyBookmarkletBtn.textContent = orig;
    }, 1500);
  });
}

function setActiveJobLink(job) {
  if (!job) {
    activeJobId = null;
    linkedJobBadgeEl.classList.add("hidden");
    linkedJobBadgeEl.textContent = "";
    return;
  }
  activeJobId = job.id;
  linkedJobBadgeEl.textContent = `Tracked: ${job.company} — ${job.title} [${job.sources.join(", ")}]`;
  linkedJobBadgeEl.classList.remove("hidden");
}

async function importFromHash() {
  if (!window.location.hash.startsWith("#import=")) return;
  try {
    const encoded = window.location.hash.slice("#import=".length);
    const data = JSON.parse(decodeURIComponent(encoded));
    const headerLines = [];
    if (data.title) headerLines.push(`Title: ${data.title}`);
    if (data.url) headerLines.push(`URL: ${data.url}`);
    const body = data.text || "";
    jdInputEl.value = headerLines.length > 0
      ? `${headerLines.join("\n")}\n\n${body}`
      : body;
    statusTextEl.textContent = data.title
      ? `Imported "${data.title}" — saving to Job Tracker...`
      : "Imported job text — saving to Job Tracker...";
    history.replaceState(null, "", "/");
    jdInputEl.focus();

    const res = await fetch("/api/jobs/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: data.title || "",
        url: data.url || "",
        text: data.text || "",
      }),
    });
    if (res.ok) {
      const { job, merged } = await res.json();
      setActiveJobLink(job);
      if (!companyInputEl.value && job.company && job.company !== "Unknown Company") {
        companyInputEl.value = job.company;
      }
      if (!roleInputEl.value && job.title && job.title !== "Imported Position") {
        roleInputEl.value = job.title;
      }
      statusTextEl.textContent = merged
        ? `Merged with existing job (${job.sources.join(" + ")}) in Job Tracker.`
        : `Saved to Job Tracker (source: ${job.primarySource}).`;
      refreshJobCounts();
    }
  } catch {
    // Ignore malformed hash
  }
}

async function checkHealth() {
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    modelBadgeEl.textContent = data.model || "gemini";
    if (!data.hasApiKey) {
      apiWarningEl.classList.remove("hidden");
    } else {
      apiWarningEl.classList.add("hidden");
    }
  } catch {
    // Ignore transient startup error
  }
}

async function loadHistory() {
  const res = await fetch("/api/runs");
  const { runs } = await res.json();
  historyListEl.innerHTML = "";

  if (!runs || runs.length === 0) {
    historyListEl.innerHTML = `<li class="history-empty">No generated applications yet.</li>`;
    return;
  }

  for (const run of runs) {
    const li = document.createElement("li");
    li.className = `history-item${run.id === activeRunId ? " active" : ""}`;
    li.dataset.id = run.id;

    const dateStr = new Date(run.createdAt).toLocaleDateString();
    const pagesLabel = run.pageCount ? `${run.pageCount}p` : "";

    li.innerHTML = `
      <div class="history-title">${escapeHtml(run.company)}</div>
      <div class="history-sub">
        <span>${escapeHtml(run.role)}</span>
        <span>${dateStr}${pagesLabel ? ` · ${pagesLabel}` : ""}</span>
      </div>
    `;
    li.addEventListener("click", () => selectRun(run.id));
    historyListEl.appendChild(li);
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderRunResults(data) {
  const { metadata, coverLetter } = data;
  activeRunId = metadata.id;

  resultTitleEl.textContent = `${metadata.company} — ${metadata.role}`;
  resultMetaEl.textContent = `Folder: outputs/${metadata.id}/ · Model: ${metadata.model}`;

  if (metadata.pageCount !== null) {
    pageBadgeEl.textContent = `${metadata.pageCount} page${metadata.pageCount === 1 ? "" : "s"}`;
    pageBadgeEl.classList.toggle("badge-warn", metadata.pageCount > 1);
    pageBadgeEl.classList.remove("hidden");
  } else {
    pageBadgeEl.classList.add("hidden");
  }

  if (metadata.warnings && metadata.warnings.length > 0) {
    warningsBoxEl.textContent = metadata.warnings.join("\n");
    warningsBoxEl.classList.remove("hidden");
  } else {
    warningsBoxEl.classList.add("hidden");
  }

  const baseUrl = `/api/runs/${encodeURIComponent(metadata.id)}`;
  pdfPreviewEl.src = `${baseUrl}/resume.pdf?t=${Date.now()}`;
  downloadPdfEl.href = `${baseUrl}/resume.pdf`;
  downloadTexEl.href = `${baseUrl}/resume.tex`;
  downloadClEl.href = `${baseUrl}/cover_letter.txt`;

  coverLetterTextEl.value = coverLetter || "";
  resultsSectionEl.classList.remove("hidden");

  for (const item of historyListEl.querySelectorAll(".history-item")) {
    item.classList.toggle("active", item.dataset.id === activeRunId);
  }
}

async function selectRun(id) {
  errorBoxEl.classList.add("hidden");
  const res = await fetch(`/api/runs/${encodeURIComponent(id)}`);
  if (!res.ok) {
    return;
  }
  const data = await res.json();
  renderRunResults(data);
}

formEl.addEventListener("submit", async (e) => {
  e.preventDefault();
  errorBoxEl.classList.add("hidden");

  const jobDescription = jdInputEl.value.trim();
  if (!jobDescription) return;

  generateBtn.disabled = true;
  statusTextEl.textContent = "Tailoring with Gemini and compiling LaTeX via tectonic.exe...";

  try {
    const res = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jobDescription,
        notes: notesInputEl.value.trim(),
        companyOverride: companyInputEl.value.trim(),
        roleOverride: roleInputEl.value.trim(),
        jobId: activeJobId ?? undefined,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Generation failed.");
    }

    renderRunResults(data);
    await loadHistory();
    statusTextEl.textContent = `Saved to outputs/${data.metadata.id}/`;
  } catch (err) {
    errorBoxEl.textContent = err instanceof Error ? err.message : String(err);
    errorBoxEl.classList.remove("hidden");
    statusTextEl.textContent = "";
  } finally {
    generateBtn.disabled = false;
  }
});

copyClBtn.addEventListener("click", async () => {
  if (!coverLetterTextEl.value) return;
  await navigator.clipboard.writeText(coverLetterTextEl.value);
  const orig = copyClBtn.textContent;
  copyClBtn.textContent = "Copied!";
  setTimeout(() => {
    copyClBtn.textContent = orig;
  }, 1500);
});

newRunBtn.addEventListener("click", () => {
  activeRunId = null;
  setActiveJobLink(null);
  jdInputEl.value = "";
  notesInputEl.value = "";
  companyInputEl.value = "";
  roleInputEl.value = "";
  statusTextEl.textContent = "";
  errorBoxEl.classList.add("hidden");
  resultsSectionEl.classList.add("hidden");
  for (const item of historyListEl.querySelectorAll(".history-item")) {
    item.classList.remove("active");
  }
  switchTab("tailor");
  jdInputEl.focus();
});

function switchTab(tabName) {
  for (const btn of tabBtns) {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  }
  for (const [name, panel] of Object.entries(tabPanels)) {
    panel.classList.toggle("hidden", name !== tabName);
  }
  if (tabName === "feed") {
    loadFeed();
  } else if (tabName === "tracker") {
    loadTracker();
  }
}

for (const btn of tabBtns) {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
}

function formatRelativeAge(isoStr) {
  if (!isoStr) return "Unknown date";
  const diffMs = Date.now() - Date.parse(isoStr);
  if (Number.isNaN(diffMs)) return "Unknown date";
  const mins = Math.max(1, Math.floor(diffMs / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function renderTagChips(job, onRefresh) {
  const wrap = document.createElement("div");
  wrap.className = "job-tags-row";

  for (const tag of job.tags || []) {
    const chip = document.createElement("span");
    chip.className = "tag-chip";
    chip.innerHTML = `${escapeHtml(tag)} <button type="button" title="Remove tag">&times;</button>`;
    chip.querySelector("button").addEventListener("click", async () => {
      await fetch(`/api/jobs/${job.id}/tags/${encodeURIComponent(tag)}`, {
        method: "DELETE",
      });
      onRefresh();
    });
    wrap.appendChild(chip);
  }

  const form = document.createElement("form");
  form.className = "tag-add-inline";
  form.innerHTML = `<input type="text" placeholder="+ tag" />`;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = form.querySelector("input");
    const tag = input.value.trim();
    if (!tag) return;
    await fetch(`/api/jobs/${job.id}/tags`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tag }),
    });
    input.value = "";
    onRefresh();
  });
  wrap.appendChild(form);
  return wrap;
}

function tailorFromJob(job) {
  setActiveJobLink(job);
  companyInputEl.value = job.company && job.company !== "Unknown Company" ? job.company : "";
  roleInputEl.value = job.title && job.title !== "Imported Position" ? job.title : "";
  const header = [
    `Title: ${job.title}`,
    `Company: ${job.company}`,
    job.location ? `Location: ${job.location}` : "",
    job.url ? `URL: ${job.url}` : "",
  ].filter(Boolean).join("\n");
  jdInputEl.value = job.description ? `${header}\n\n${job.description}` : header;
  statusTextEl.textContent = `Loaded "${job.title}" at ${job.company} into Tailor form.`;
  switchTab("tailor");
  jdInputEl.focus();
}

async function refreshJobCounts() {
  try {
    const res = await fetch("/api/jobs?limit=500");
    if (!res.ok) return;
    const data = await res.json();
    const activeCount = (data.jobs || []).filter((j) => j.status !== "archived").length;
    feedCountBadgeEl.textContent = String(activeCount);
    trackerCountBadgeEl.textContent = String(data.stats?.totalApplied ?? 0);
  } catch {
    // ignore
  }
}

async function loadFeed() {
  const params = new URLSearchParams();
  if (feedSearchEl.value.trim()) params.set("search", feedSearchEl.value.trim());
  if (feedLocationFilterEl.value !== "all") params.set("locationType", feedLocationFilterEl.value);
  if (feedSourceFilterEl.value !== "all") params.set("source", feedSourceFilterEl.value);
  if (feedStatusFilterEl.value !== "all") params.set("status", feedStatusFilterEl.value);
  params.set("sort", feedSortEl.value);

  const res = await fetch(`/api/jobs?${params.toString()}`);
  const data = await res.json();
  const jobs = data.jobs || [];

  refreshJobCounts();
  feedListEl.innerHTML = "";

  if (jobs.length === 0) {
    feedListEl.innerHTML =
      `<div class="card empty-state">No matching jobs found. Click <strong>Fetch Fresh Jobs</strong> or adjust your filters.</div>`;
    return;
  }

  for (const job of jobs) {
    const card = document.createElement("article");
    card.className = "card job-card";

    const statusBadgeClass = job.status === "applied"
      ? "badge-applied"
      : job.status === "saved"
      ? "badge-saved"
      : "";

    const sourceBadges = (job.sources || [])
      .map((s) => `<span class="badge badge-source">${escapeHtml(s)}</span>`)
      .join("");

    const titleHtml = job.url
      ? `<a href="${escapeHtml(job.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(job.title)}</a>`
      : escapeHtml(job.title);

    const kwText = (job.matchedKeywords || []).slice(0, 6).join(", ");
    const locText = job.location || (job.isRemote ? "Remote" : "Unspecified");

    card.innerHTML = `
      <div class="job-card-header">
        <div>
          <h3 class="job-card-title">${titleHtml}</h3>
          <div class="job-card-sub">
            <strong>${escapeHtml(job.company)}</strong> · ${escapeHtml(locText)} · ${formatRelativeAge(job.postedAt || job.fetchedAt)}
            ${job.salary ? ` · ${escapeHtml(job.salary)}` : ""}
          </div>
          ${kwText ? `<div class="job-card-sub">Matched: ${escapeHtml(kwText)}</div>` : ""}
        </div>
        <div class="job-badges">
          <span class="badge badge-score">Score ${job.matchScore}</span>
          ${sourceBadges}
          <span class="badge ${statusBadgeClass}">${escapeHtml(job.status)}</span>
        </div>
      </div>
      <div class="job-desc-preview hidden">${escapeHtml(job.description || "No description available.")}</div>
      <div class="job-actions">
        <button class="btn btn-primary btn-sm action-tailor" type="button">Tailor Resume</button>
        ${
          job.status !== "applied"
            ? `<button class="btn btn-secondary btn-sm action-apply" type="button">Mark Applied</button>`
            : `<button class="btn btn-secondary btn-sm action-view-tracker" type="button">View in Tracker</button>`
        }
        ${
          job.status !== "saved" && job.status !== "applied"
            ? `<button class="btn btn-secondary btn-sm action-save" type="button">Save</button>`
            : ""
        }
        ${
          job.status !== "archived"
            ? `<button class="btn btn-secondary btn-sm action-archive" type="button">Archive</button>`
            : ""
        }
        <button class="btn btn-secondary btn-sm action-toggle-desc" type="button">Show Description</button>
      </div>
    `;

    const descEl = card.querySelector(".job-desc-preview");
    const toggleBtn = card.querySelector(".action-toggle-desc");
    toggleBtn.addEventListener("click", () => {
      const hidden = descEl.classList.toggle("hidden");
      toggleBtn.textContent = hidden ? "Show Description" : "Hide Description";
    });

    card.querySelector(".action-tailor").addEventListener("click", () => tailorFromJob(job));

    const applyBtn = card.querySelector(".action-apply");
    if (applyBtn) {
      applyBtn.addEventListener("click", async () => {
        await fetch(`/api/jobs/${job.id}/application`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ appliedVia: job.primarySource }),
        });
        await loadFeed();
        await loadTracker();
      });
    }

    const viewTrackerBtn = card.querySelector(".action-view-tracker");
    if (viewTrackerBtn) {
      viewTrackerBtn.addEventListener("click", () => switchTab("tracker"));
    }

    const saveBtn = card.querySelector(".action-save");
    if (saveBtn) {
      saveBtn.addEventListener("click", async () => {
        await fetch(`/api/jobs/${job.id}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "saved" }),
        });
        loadFeed();
      });
    }

    const archiveBtn = card.querySelector(".action-archive");
    if (archiveBtn) {
      archiveBtn.addEventListener("click", async () => {
        await fetch(`/api/jobs/${job.id}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "archived" }),
        });
        loadFeed();
      });
    }

    card.insertBefore(renderTagChips(job, loadFeed), card.querySelector(".job-actions"));
    feedListEl.appendChild(card);
  }
}

fetchJobsBtn.addEventListener("click", async () => {
  fetchJobsBtn.disabled = true;
  fetchJobsBtn.textContent = "Fetching...";
  fetchSummaryBoxEl.classList.add("hidden");

  try {
    const rawKw = feedKeywordsInputEl.value.trim();
    const keywords = rawKw
      ? rawKw.split(",").map((s) => s.trim()).filter(Boolean)
      : undefined;

    const res = await fetch("/api/jobs/fetch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keywords }),
    });
    const summary = await res.json();
    if (!res.ok) throw new Error(summary.error || "Fetch failed");

    const parts = (summary.sources || []).map((s) =>
      s.error
        ? `${s.source}: error (${s.error})`
        : `${s.source}: ${s.relevant} matched (${s.inserted} new, ${s.merged} merged)`
    );
    fetchSummaryBoxEl.textContent =
      `Fetched at ${new Date(summary.fetchedAt).toLocaleTimeString()} — ` +
      `${summary.totalInserted} new, ${summary.totalMerged} merged. ` +
      parts.join(" · ");
    fetchSummaryBoxEl.classList.remove("hidden");
    await loadFeed();
  } catch (err) {
    fetchSummaryBoxEl.textContent = err instanceof Error ? err.message : String(err);
    fetchSummaryBoxEl.classList.remove("hidden");
  } finally {
    fetchJobsBtn.disabled = false;
    fetchJobsBtn.textContent = "Fetch Fresh Jobs (≤ 3d)";
  }
});

for (const el of [feedLocationFilterEl, feedSourceFilterEl, feedStatusFilterEl, feedSortEl]) {
  el.addEventListener("change", loadFeed);
}
feedSearchEl.addEventListener("input", loadFeed);

async function loadTracker() {
  const params = new URLSearchParams({ status: "applied", sort: "applied" });
  if (trackerSearchEl.value.trim()) params.set("search", trackerSearchEl.value.trim());
  if (trackerStageFilterEl.value !== "all") params.set("stage", trackerStageFilterEl.value);
  if (trackerWarmFilterEl.value !== "all") params.set("warmIntro", trackerWarmFilterEl.value);
  if (trackerReplyFilterEl.value !== "all") params.set("reply", trackerReplyFilterEl.value);
  if (trackerTagFilterEl.value) params.set("tag", trackerTagFilterEl.value);

  const res = await fetch(`/api/jobs?${params.toString()}`);
  const data = await res.json();
  const jobs = data.jobs || [];
  const stats = data.stats || {};

  statAppliedEl.textContent = String(stats.totalApplied ?? 0);
  statWarmIntrosEl.textContent = String(stats.warmIntrosSent ?? 0);
  statRepliesEl.textContent = String(stats.repliesReceived ?? 0);
  statInterviewsEl.textContent = String(stats.interviews ?? 0);
  trackerCountBadgeEl.textContent = String(stats.totalApplied ?? 0);

  const currentTag = trackerTagFilterEl.value;
  trackerTagFilterEl.innerHTML = `<option value="">Tag: All</option>`;
  for (const tag of data.tags || []) {
    const opt = document.createElement("option");
    opt.value = tag;
    opt.textContent = tag;
    if (tag === currentTag) opt.selected = true;
    trackerTagFilterEl.appendChild(opt);
  }

  trackerListEl.innerHTML = "";
  if (jobs.length === 0) {
    trackerListEl.innerHTML =
      `<div class="card empty-state">No applied jobs match the current filters.</div>`;
    return;
  }

  for (const job of jobs) {
    const app = job.application || {};
    const card = document.createElement("article");
    card.className = "card job-card";

    const titleHtml = job.url
      ? `<a href="${escapeHtml(job.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(job.title)}</a>`
      : escapeHtml(job.title);

    const sourceBadges = (job.sources || [])
      .map((s) => `<span class="badge badge-source">${escapeHtml(s)}</span>`)
      .join("");

    const appliedDate = app.appliedAt
      ? new Date(app.appliedAt).toLocaleDateString()
      : "Today";

    card.innerHTML = `
      <div class="job-card-header">
        <div>
          <h3 class="job-card-title">${titleHtml}</h3>
          <div class="job-card-sub">
            <strong>${escapeHtml(job.company)}</strong> · ${escapeHtml(job.location || (job.isRemote ? "Remote" : ""))} · Applied ${escapeHtml(appliedDate)}
          </div>
        </div>
        <div class="job-badges">
          ${sourceBadges}
          <span class="badge badge-applied">${escapeHtml(app.stage || "applied")}</span>
        </div>
      </div>

      <div class="app-editor-grid">
        <div class="app-field">
          <label>Stage</label>
          <select class="f-stage">
            ${["applied", "screening", "interview", "offer", "rejected", "ghosted", "withdrawn"]
              .map((s) => `<option value="${s}" ${app.stage === s ? "selected" : ""}>${s}</option>`)
              .join("")}
          </select>
        </div>

        <div class="app-field">
          <label>Applied Via</label>
          <input class="f-via" type="text" value="${escapeHtml(app.appliedVia || job.primarySource || "")}" placeholder="indeed, linkedin, company-site" />
        </div>

        <div class="app-field">
          <label>Warm Introduction</label>
          <label class="checkbox-inline">
            <input class="f-warm-sent" type="checkbox" ${app.warmIntroSent ? "checked" : ""} />
            Warm intro sent
          </label>
        </div>

        <div class="app-field">
          <label>Warm Intro Sent To</label>
          <input class="f-warm-to" type="text" value="${escapeHtml(app.warmIntroTo || "")}" placeholder="Name / Title" />
        </div>

        <div class="app-field">
          <label>Channel</label>
          <select class="f-warm-channel">
            <option value="">Select channel...</option>
            ${["LinkedIn", "Email", "Slack", "Discord", "X/Twitter", "In-Person", "Other"]
              .map((c) => `<option value="${c}" ${app.warmIntroChannel === c ? "selected" : ""}>${c}</option>`)
              .join("")}
          </select>
        </div>

        <div class="app-field">
          <label>Reply Status</label>
          <label class="checkbox-inline">
            <input class="f-reply-received" type="checkbox" ${app.replyReceived ? "checked" : ""} />
            Reply received
          </label>
        </div>

        <div class="app-field app-field-full">
          <label>Reply Summary / Follow-up Notes</label>
          <input class="f-reply-summary" type="text" value="${escapeHtml(app.replySummary || "")}" placeholder="e.g., Recruiter scheduled 30m screen for Thursday" />
        </div>

        <div class="app-field app-field-full">
          <label>Application Notes</label>
          <textarea class="f-notes" rows="2" placeholder="General notes about this application...">${escapeHtml(app.notes || "")}</textarea>
        </div>
      </div>

      <div class="job-actions">
        <button class="btn btn-primary btn-sm action-save-app" type="button">Save Changes</button>
        <button class="btn btn-secondary btn-sm action-tailor" type="button">Tailor Resume</button>
        ${
          job.runId
            ? `<button class="btn btn-secondary btn-sm action-open-run" type="button">Open Tailored Run</button>`
            : ""
        }
        <span class="status-text app-save-status"></span>
      </div>
    `;

    card.insertBefore(renderTagChips(job, loadTracker), card.querySelector(".job-actions"));

    const saveStatusEl = card.querySelector(".app-save-status");
    card.querySelector(".action-save-app").addEventListener("click", async () => {
      const payload = {
        stage: card.querySelector(".f-stage").value,
        appliedVia: card.querySelector(".f-via").value.trim(),
        warmIntroSent: card.querySelector(".f-warm-sent").checked,
        warmIntroTo: card.querySelector(".f-warm-to").value.trim(),
        warmIntroChannel: card.querySelector(".f-warm-channel").value,
        replyReceived: card.querySelector(".f-reply-received").checked,
        replySummary: card.querySelector(".f-reply-summary").value.trim(),
        notes: card.querySelector(".f-notes").value.trim(),
      };
      const putRes = await fetch(`/api/jobs/${job.id}/application`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (putRes.ok) {
        saveStatusEl.textContent = "Saved!";
        setTimeout(() => {
          loadTracker();
        }, 400);
      }
    });

    card.querySelector(".action-tailor").addEventListener("click", () => tailorFromJob(job));

    const openRunBtn = card.querySelector(".action-open-run");
    if (openRunBtn && job.runId) {
      openRunBtn.addEventListener("click", async () => {
        await selectRun(job.runId);
        switchTab("tailor");
      });
    }

    trackerListEl.appendChild(card);
  }
}

for (const el of [trackerStageFilterEl, trackerWarmFilterEl, trackerReplyFilterEl, trackerTagFilterEl]) {
  el.addEventListener("change", loadTracker);
}
trackerSearchEl.addEventListener("input", loadTracker);

setupBookmarklet();
importFromHash();
checkHealth();
loadHistory();
refreshJobCounts();
