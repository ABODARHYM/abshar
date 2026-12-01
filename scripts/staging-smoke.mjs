#!/usr/bin/env node
/**
 * Read-only Staging release smoke checks.
 * No login, order creation, database writes, or account changes are performed.
 */
const apps = [
  ["customer", process.env.CUSTOMER_URL || "https://absher-bi-customer-prep.onrender.com"],
  ["store", process.env.STORE_URL || "https://absher-bi-store-prep.onrender.com"],
  ["driver", process.env.DRIVER_URL || "https://absher-bi-driver-prep.onrender.com"],
  ["admin", process.env.ADMIN_URL || "https://absher-bi-admin-staging.onrender.com"],
];
const backend = (process.env.BACKEND_URL || "https://absher-bi-backend-staging.onrender.com").replace(/\/$/, "");
let failures = 0;

async function request(url) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(15000),
        headers: { "user-agent": "ABSHER-BI-Staging-Smoke/1.0" },
      });
      if (response.ok) return response;
      lastError = new Error(`HTTP ${response.status} ${response.statusText}`);
    } catch (error) {
      lastError = error;
    }
    if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 2000));
  }
  throw lastError || new Error("Request failed");
}

async function check(label, fn) {
  try {
    await fn();
    console.log(`PASS  ${label}`);
  } catch (error) {
    failures++;
    console.error(`FAIL  ${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

for (const [name, rawBase] of apps) {
  const base = rawBase.replace(/\/$/, "");
  await check(`${name}: application page responds with HTML`, async () => {
    const response = await request(`${base}/`);
    const type = response.headers.get("content-type") || "";
    const html = await response.text();
    if (!type.includes("text/html") || !/<html[\s>]/i.test(html)) {
      throw new Error(`Expected HTML, received content-type ${type || "(missing)"}`);
    }
  });

  await check(`${name}: PWA manifest is valid`, async () => {
    const response = await request(`${base}/manifest.json`);
    const manifest = await response.json();
    if (!manifest.name || manifest.display !== "standalone" || !Array.isArray(manifest.icons) || manifest.icons.length < 1) {
      throw new Error("Manifest is missing name, standalone display, or icons");
    }
    for (const icon of manifest.icons) {
      if (!icon.src || !icon.sizes) throw new Error("Manifest contains an invalid icon entry");
      const iconResponse = await request(new URL(icon.src, base).toString());
      if (!(iconResponse.headers.get("content-type") || "").startsWith("image/")) {
        throw new Error(`Icon ${icon.src} is not served as an image`);
      }
    }
  });

  await check(`${name}: service worker is served`, async () => {
    const response = await request(`${base}/sw.js`);
    const source = await response.text();
    if (!source.trim() || source.includes("<!DOCTYPE html>")) {
      throw new Error("Expected JavaScript service-worker source");
    }
  });
}

await check("backend: liveness", async () => {
  const response = await request(`${backend}/api/v1/health`);
  const data = await response.json();
  if (data.status !== "ok") throw new Error("Health response status is not ok");
});

await check("backend: readiness and database connectivity", async () => {
  const response = await request(`${backend}/api/v1/health/ready`);
  const data = await response.json();
  if (data.status !== "ready" || data.database !== "up") {
    throw new Error("Readiness response does not confirm database connectivity");
  }
});

console.log(`\nRESULT: ${failures === 0 ? "PASS" : "FAIL"} — ${failures} failed check(s)`);
if (failures > 0) process.exitCode = 1;
