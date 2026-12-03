#!/usr/bin/env node
/**
 * Daily "next actions" digest — opt-in per member (Settings → Daily digest).
 * Thin trigger: the app computes and sends the emails (POST /api/cron/digest).
 *
 * Env:  APP_URL (e.g. http://jobless-web:3000), CRON_SECRET (same value as the app's)
 * Run:  node cron/digest/digest.js [--dry-run]
 * Cron: 0 8 * * *
 */
const path = require("path");
try {
  process.loadEnvFile(path.join(__dirname, ".env"));
} catch {
  /* optional */
}

const base = (process.env.APP_URL || "").replace(/\/+$/, "");
const secret = process.env.CRON_SECRET || "";
if (!base || !secret) {
  console.error("digest: set APP_URL and CRON_SECRET");
  process.exit(1);
}
const dry = process.argv.includes("--dry-run");

fetch(`${base}/api/cron/digest${dry ? "?dry=1" : ""}`, { method: "POST", headers: { Authorization: `Bearer ${secret}` } })
  .then(async (r) => {
    const body = await r.text();
    console.log(`digest: HTTP ${r.status} ${body}`);
    process.exit(r.ok ? 0 : 1);
  })
  .catch((e) => {
    console.error("digest: request failed", e);
    process.exit(1);
  });
