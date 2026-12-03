// J2J "Save this job" — popup logic. Talks to /api/v1 with a personal token.
const $ = (id) => document.getElementById(id);
const store = chrome.storage.local;
let conn = null;
let tab = null;

function show(which) {
  $("setup").hidden = which !== "setup";
  $("save").hidden = which !== "save";
}

async function api(path, body) {
  const res = await fetch(`${conn.server.replace(/\/+$/, "")}/api/v1${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${conn.token}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  return { status: res.status, data };
}

async function preview() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^https?:/.test(tab.url || "")) {
    $("status").textContent = "Open a job posting, then click the extension.";
    return;
  }
  $("status").textContent = "Reading this page…";
  try {
    const { status, data } = await api("/applications/from-url?dry_run=1", { url: tab.url });
    if (status === 401) {
      $("status").textContent = "Your token was rejected. Update it in Settings.";
      return;
    }
    if (data.reason === "already_tracked") {
      $("status").textContent = `Already in your tracker: ${data.existing.company} — ${data.existing.role} (${data.existing.status}).`;
      return;
    }
    const w = data.wouldSave || {};
    $("company").value = w.company || "";
    $("role").value = w.role && w.role !== "Unknown role" ? w.role : (tab.title || "").split(/[|–—-]/)[0].trim();
    $("status").textContent = data.ok === false ? data.error || "Couldn't read the page — fill in the fields." : "Check the details, then save.";
  } catch {
    $("status").textContent = "Couldn't reach J2J. Check the address in Settings.";
  }
  $("go").disabled = false;
}

$("setup").addEventListener("submit", async (e) => {
  e.preventDefault();
  conn = { server: $("server").value.trim(), token: $("token").value.trim() };
  await store.set({ conn });
  show("save");
  preview();
});

$("save").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("go").disabled = true;
  $("result").className = "";
  $("result").textContent = "Saving…";
  const { status, data } = await api("/applications/from-url", {
    url: tab.url,
    company: $("company").value.trim(),
    role: $("role").value.trim(),
    status: $("state").value,
  });
  if (data.saved) {
    $("result").className = "ok";
    $("result").textContent = `Saved ${data.company} — ${data.role} as ${data.status}.`;
  } else {
    $("result").className = "err";
    $("result").textContent = data.reason === "already_tracked" ? "Already in your tracker." : data.error || `Couldn't save (HTTP ${status}).`;
    $("go").disabled = false;
  }
});

$("gear").addEventListener("click", () => {
  $("server").value = conn?.server || "";
  $("token").value = conn?.token || "";
  show("setup");
});

store.get("conn").then(({ conn: c }) => {
  conn = c || null;
  if (!conn) {
    $("server").value = "https://j2j.pxndey.com";
    show("setup");
  } else {
    show("save");
    preview();
  }
});
