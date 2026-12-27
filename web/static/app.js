"use strict";

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_WAITS = 6; // rate-limit pauses allowed per request before giving up

const SAMPLE = `Software Development Engineer I

We are looking for an early-career engineer to design, build and run scalable services used by millions of customers.

Required
- Experience with at least one general-purpose language such as Java, Python, C++, Go or TypeScript
- Data structures, algorithms and object-oriented design
- A bachelor's degree, finished or in progress, in Computer Science or a related field

Preferred
- A previous technical internship or solid project experience
- Cloud platforms (preferably AWS)
- SQL and NoSQL databases
- Git and open-source contributions
- Clear written and spoken communication`;

const $ = (id) => document.getElementById(id);
const state = {
  items: [], // { id, file, status: ready|working|done|error, note, result }
  job: null,
  jobText: "", // the description that state.job was made from
  running: null, // AbortController while screening
  open: new Set(), // ids of expanded candidates
};
let nextId = 1;

/* ---------- Helpers ---------- */

// Everything from the AI or a file goes through textContent, never innerHTML.
function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter((child) => child !== null));
  return node;
}

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const nameOf = (item) => item.result.candidate.name || item.file.name;
const ranked = () =>
  state.items.filter((item) => item.result).sort((a, b) => b.result.match.score - a.result.match.score);

function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Stopped", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

// POST, and when the AI service is at its limit, count down and try again.
async function post(url, options, signal, onWait) {
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      const headers = { ...options.headers, "X-Access-Code": encodeURIComponent($("code").value.trim()) };
      response = await fetch(url, { method: "POST", signal, ...options, headers });
    } catch (error) {
      if (error.name === "AbortError") throw error;
      throw new Error("Can't reach the app's server. Check that it is still running.");
    }
    const body = await response.json().catch(() => ({}));
    if (response.ok) return body;
    if (response.status === 401) {
      const denied = new Error(body.error || "Enter the access code to continue.");
      denied.name = "AccessError";
      throw denied;
    }
    if (response.status === 413) throw new Error("This file is too large to upload.");
    if (response.status !== 429 || attempt >= MAX_WAITS || body.retry_after > 120) {
      throw new Error(
        response.status === 429
          ? "The AI service is at its usage limit. Try again later."
          : body.error || "Something went wrong on the server. Please try again.",
      );
    }
    for (let left = body.retry_after; left > 0; left--) {
      onWait(left);
      await pause(1000, signal);
    }
    onWait(0);
  }
}

/* ---------- Files ---------- */

function addFiles(files) {
  const problems = [];
  for (const file of files) {
    if (!/\.(pdf|docx)$/i.test(file.name)) problems.push(`${file.name} isn't a PDF or DOCX.`);
    else if (file.size > MAX_BYTES) problems.push(`${file.name} is larger than 4 MB.`);
    else if (!state.items.some((item) => item.file.name === file.name && item.file.size === file.size)) {
      state.items.push({ id: nextId++, file, status: "ready", note: "Ready", result: null });
    }
  }
  $("form-error").textContent = problems.join(" ");
  render();
}

function removeItem(id) {
  state.items = state.items.filter((item) => item.id !== id);
  render();
  $("files").focus();
}

/* ---------- Screening ---------- */

async function run() {
  const text = $("jd").value.trim();
  const error = $("form-error");
  error.textContent = "";
  if (text.length < 40) {
    error.textContent = "Paste a job description first, at least a sentence or two.";
    return $("jd").focus();
  }
  if (!state.items.length) {
    error.textContent = "Add at least one resume.";
    return $("files").focus();
  }

  if (!$("access").hidden && !$("code").value.trim()) {
    error.textContent = "Enter the access code.";
    return $("code").focus();
  }

  const jobChanged = text !== state.jobText;
  if (!jobChanged && state.items.every((item) => item.result)) {
    error.textContent = "These resumes are already scored for this job. Add more, or change the job description.";
    return;
  }

  const controller = (state.running = new AbortController());
  const { signal } = controller;
  if (jobChanged) {
    state.job = null;
    state.jobText = "";
    for (const item of state.items) Object.assign(item, { status: "ready", note: "Ready", result: null });
  }
  render();

  let current = null;
  try {
    if (!state.job) {
      const reading = "Reading the job description…";
      setStatus(reading);
      state.job = await post(
        "/api/job",
        { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ description: text }) },
        signal,
        (left) => setStatus(left ? `AI usage limit reached. Continuing in ${left}s.` : reading),
      );
      state.jobText = text;
    }

    const queue = state.items.filter((item) => !item.result);
    for (const [index, item] of queue.entries()) {
      current = item;
      const progress = `Screening ${index + 1} of ${queue.length}: ${item.file.name}`;
      Object.assign(item, { status: "working", note: "Screening…" });
      setStatus(progress);
      render();
      const form = new FormData();
      form.append("file", item.file);
      form.append("job", JSON.stringify(state.job));
      try {
        item.result = await post("/api/resume", { body: form }, signal, (left) =>
          setStatus(left ? `AI usage limit reached. Continuing in ${left}s.` : progress),
        );
        Object.assign(item, { status: "done", note: `Scored ${item.result.match.score}` });
      } catch (failure) {
        if (failure.name === "AbortError" || failure.name === "AccessError") throw failure;
        Object.assign(item, { status: "error", note: failure.message });
      }
      render();
    }
    const failed = state.items.filter((item) => item.status === "error").length;
    setStatus(
      `${plural(ranked().length, "candidate")} ranked.` + (failed ? ` ${plural(failed, "file")} couldn't be scored.` : ""),
    );
  } catch (failure) {
    if (current && !current.result) Object.assign(current, { status: "ready", note: "Ready" });
    if (failure.name === "AbortError") {
      setStatus("Stopped. Select “Screen resumes” to continue.");
    } else {
      setStatus("");
      error.textContent = failure.message;
      if (failure.name === "AccessError") $("access").hidden = false;
    }
  } finally {
    state.running = null;
    render();
  }
}

/* ---------- Rendering ---------- */

function setStatus(text) {
  $("status").textContent = text;
}

function render() {
  const busy = Boolean(state.running);
  const results = ranked();

  $("jd").readOnly = busy;
  $("sample").disabled = busy;
  $("files").disabled = busy;
  $("code").readOnly = busy;
  $("run").disabled = busy;
  $("run").textContent = busy ? "Screening…" : "Screen resumes";
  $("stop").hidden = !busy;
  $("clear").hidden = busy || state.items.length < 2;
  $("export").hidden = busy || !results.length;
  $("empty").hidden = busy || Boolean(state.job) || results.length > 0;
  $("caution").hidden = !results.length;

  $("file-list").replaceChildren(
    ...state.items.map((item) => {
      const name = el("span", "file-name", item.file.name);
      name.title = item.file.name;
      const row = el("li", "", name, el("span", `file-state ${item.status}`, item.note));
      if (!busy) {
        const remove = el("button", "link", "Remove");
        remove.type = "button";
        remove.setAttribute("aria-label", `Remove ${item.file.name}`);
        remove.onclick = () => removeItem(item.id);
        row.append(remove);
      }
      return row;
    }),
  );

  renderJob();
  $("ranking").replaceChildren(...results.map(candidateRow));
}

function renderJob() {
  $("job").hidden = !state.job;
  if (!state.job) return;
  const { role, required_skills: skills, minimum_experience: years } = state.job;
  $("job").replaceChildren(
    el("h3", "", role),
    el("p", "", skills.length ? `Requires: ${skills.join("; ")}` : "No required skills listed"),
    el("p", "", years ? `Minimum experience: ${plural(years, "year")}` : "No minimum experience stated"),
  );
}

function candidateRow(item, index) {
  const { candidate, match, truncated } = item.result;

  const fill = el("span");
  fill.style.width = `${match.score}%`;
  const bar = el("span", "bar", fill);
  bar.setAttribute("aria-hidden", "true");

  const summary = el(
    "summary",
    "",
    el("span", "rank", String(index + 1)),
    el("span", "name", nameOf(item)),
    el("span", "score", String(match.score), el("small", "", " / 100")),
    bar,
    el("span", "verdict", match.verdict),
  );

  const years = candidate.total_experience_years;
  const experience = candidate.experiences.map((job) =>
    [[job.role, job.company].filter(Boolean).join(" at "), job.duration].filter(Boolean).join(", "),
  );
  if (years) experience.unshift(`${plural(years, "year")} in total`);
  if (match.experience_met !== null) {
    experience.unshift(match.experience_met ? "Meets the experience requirement" : "Below the experience requirement");
  }

  const detail = el(
    "div",
    "detail",
    truncated ? el("p", "wide", "This resume is very long, so only the first part was scored.") : null,
    group("Matching skills", match.matching_skills, "skills", "None found"),
    match.partial_skills.length ? group("Partly matching", match.partial_skills, "skills partial", "") : null,
    group("Missing skills", match.missing_skills, "skills missing", "None"),
    group("How the score adds up", match.breakdown, "", ""),
    group("Experience", experience, "", "None listed"),
    group("Education", candidate.education, "", "None listed"),
    group("Contact", [candidate.email, candidate.phone], "", "None listed"),
    group("File", [item.file.name], "", ""),
  );

  const details = el("details", "", summary, detail);
  details.open = state.open.has(item.id);
  details.ontoggle = () => (details.open ? state.open.add(item.id) : state.open.delete(item.id));
  return el("li", "", details);
}

function group(title, values, className, fallback) {
  const list = values.filter(Boolean);
  return el(
    "div",
    "",
    el("h3", "", title),
    list.length ? el("ul", className, ...list.map((value) => el("li", "", value))) : el("p", "none", fallback),
  );
}

/* ---------- CSV ---------- */

function csvCell(value) {
  let text = String(value ?? "");
  // Stop spreadsheets from running resume text as a formula. Phone numbers like +91 stay as they are.
  if (/^[=@\t\r]/.test(text) || (/^[+-]/.test(text) && !/^[+-][\d\s()-]+$/.test(text))) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function exportCsv() {
  const rows = [["Rank", "Name", "Score", "Email", "Phone", "Matching skills", "Partly matching", "Missing skills", "Score breakdown", "Verdict", "File"]];
  ranked().forEach((item, index) => {
    const { candidate, match } = item.result;
    rows.push([
      index + 1, nameOf(item), match.score, candidate.email, candidate.phone,
      match.matching_skills.join("; "), match.partial_skills.join("; "), match.missing_skills.join("; "),
      match.breakdown.join("; "), match.verdict, item.file.name,
    ]);
  });
  const csv = "\ufeff" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const link = el("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  link.download = "shortlist.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/* ---------- Events ---------- */

$("form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!state.running) run();
});
$("stop").onclick = () => state.running?.abort();
$("export").onclick = exportCsv;
$("sample").onclick = () => {
  if ($("jd").value.trim() && !confirm("Replace the job description you entered?")) return;
  $("jd").value = SAMPLE;
};
$("clear").onclick = () => {
  state.items = [];
  render();
  $("files").focus();
};
$("files").onchange = (event) => {
  addFiles([...event.target.files]);
  event.target.value = ""; // lets the same file be chosen again after removal
};

// Accept drops on the box, and stop a near miss from navigating away from the page.
for (const type of ["dragover", "drop"]) window.addEventListener(type, (event) => event.preventDefault());
$("drop").addEventListener("dragover", () => $("drop").classList.add("over"));
$("drop").addEventListener("dragleave", () => $("drop").classList.remove("over"));
$("drop").addEventListener("drop", (event) => {
  $("drop").classList.remove("over");
  if (!state.running) addFiles([...event.dataTransfer.files]);
});

fetch("/api/config")
  .then((response) => response.json())
  .then((config) => ($("access").hidden = !config.access_code_required))
  .catch(() => {}); // if this fails, the field still appears when the server asks for a code

render();
