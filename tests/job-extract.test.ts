import assert from "node:assert/strict";
import { test } from "node:test";
import { extractFromHtml, extractFromLever, htmlToText, parseJobUrl, splitTitle } from "../lib/job-extract";
import { isPrivateAddress } from "../lib/core/prefill";

test("ATS URL recognition", () => {
  assert.deepEqual(parseJobUrl("https://boards.greenhouse.io/stripe/jobs/6012345"), { kind: "greenhouse", company: "Stripe", slug: "stripe", jobId: "6012345" });
  assert.equal(parseJobUrl("https://job-boards.greenhouse.io/ramp-network/jobs/42")?.company, "Ramp Network");
  assert.deepEqual(parseJobUrl("https://boards.greenhouse.io/embed/job_app?for=figma&token=77"), { kind: "greenhouse", company: "Figma", slug: "figma", jobId: "77" });
  assert.deepEqual(parseJobUrl("https://jobs.lever.co/plaid/abc-123"), { kind: "lever", company: "Plaid", slug: "plaid", jobId: "abc-123" });
  assert.equal(parseJobUrl("https://jobs.ashbyhq.com/notion/xyz")?.kind, "ashby");
  assert.equal(parseJobUrl("https://nvidia.wd5.myworkdayjobs.com/en-US/x")?.company, "Nvidia");
  assert.equal(parseJobUrl("https://careers.datadoghq.com/detail/1")?.company, "Datadoghq");
  assert.equal(parseJobUrl("https://www.linkedin.com/jobs/view/1")?.company, "");
  assert.equal(parseJobUrl("javascript:alert(1)"), null);
});

test("JSON-LD JobPosting", () => {
  const html = `<html><head><script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: "Software Engineer, New Grad",
    hiringOrganization: { "@type": "Organization", name: "Acme" },
    jobLocation: [{ address: { addressLocality: "New York", addressRegion: "NY" } }],
    baseSalary: { currency: "USD", value: { minValue: 150000, maxValue: 180000 } },
    description: "<p>Build things.</p><ul><li>TypeScript</li><li>Postgres</li></ul>",
  })}</script></head></html>`;
  const j = extractFromHtml(html, "https://acme.com/careers/1");
  assert.equal(j.company, "Acme");
  assert.equal(j.role, "Software Engineer, New Grad");
  assert.equal(j.location, "New York, NY");
  assert.equal(j.salary, "$150k–$180k");
  assert.equal(j.description, "Build things.\n\n• TypeScript\n• Postgres");
  assert.equal(j.source, "jsonld");
});

test("OpenGraph / title fallback", () => {
  const j = extractFromHtml(`<title>Backend Engineer at Ramp | Careers</title>`, "https://ramp.com/careers/x");
  assert.equal(j.role, "Backend Engineer");
  assert.equal(j.company, "Ramp");
  assert.deepEqual(splitTitle("Stripe - Payments Engineer", "Stripe"), { role: "Payments Engineer", company: "Stripe" });
});

test("Lever + HTML text", () => {
  const j = extractFromLever({ text: "Data Analyst", categories: { location: "Remote" }, descriptionPlain: "Hi", salaryRange: { min: 90000, max: 110000 } }, "Plaid", "u");
  assert.equal(j.salary, "$90k–$110k");
  assert.equal(j.location, "Remote");
  assert.equal(htmlToText("&lt;p&gt;Hello &amp;amp; bye&lt;/p&gt;"), "Hello & bye");
});

test("SSRF: private addresses are blocked", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.1", "172.20.0.1", "169.254.169.254", "::1", "fd00::1", "::ffff:127.0.0.1", "100.64.0.1"]) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ["8.8.8.8", "140.82.112.3", "2606:4700::1111"]) assert.ok(!isPrivateAddress(ip), ip);
});

test("IP hosts carry no company", () => {
  assert.equal(parseJobUrl("http://169.254.169.254/latest")?.company, "");
  assert.equal(parseJobUrl("http://[::1]:3000/x")?.company, "");
});
