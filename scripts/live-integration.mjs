import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { promisify } from "node:util";
import { spawn } from "node:child_process";
import { PartnerCheck } from "../tools/scripts/check_partner.mjs";

const execFileAsync = promisify(execFile);
const root = new URL("../", import.meta.url);
const screenshotDir = new URL("../artifacts/screenshots/", import.meta.url);

const sites = [
  {
    name: "DENTRA",
    folder: "apps/dentra-navigator",
    host: "127.0.0.1",
    port: 8080,
    baseUrl: "http://127.0.0.1:8080",
    network: "dentra_navigator",
    expectedText: "Choose who receives it",
  },
  {
    name: "Aiya",
    folder: "apps/aiya-dental-clinic",
    host: "127.0.0.1",
    port: 8081,
    openAs: "localhost",
    baseUrl: "http://localhost:8081",
    network: "aiya_dental_clinic",
    expectedText: "booking stay on the clinic's origin",
  },
  {
    name: "Peer B",
    folder: "apps/peer-b-readonly-clinic",
    host: "127.0.0.1",
    port: 8083,
    openAs: "localhost",
    baseUrl: "http://localhost:8083",
    network: "peer_b_readonly_clinic",
    expectedText: "no booking capability",
  },
];

function startServer(site) {
  const args = [
    "tools/scripts/serve_site.mjs",
    site.folder,
    "--host",
    site.host,
    "--port",
    String(site.port),
  ];
  if (site.openAs) args.push("--open-as", site.openAs);

  const child = spawn(process.execPath, args, {
    cwd: root,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.output = "";
  child.stderrOutput = "";
  child.stdout.on("data", (chunk) => {
    child.output += chunk.toString();
  });
  child.stderr.on("data", (chunk) => {
    child.stderrOutput += chunk.toString();
  });
  return child;
}

async function waitUntilListening(site, child) {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`${site.name} server exited early: ${child.stderrOutput || child.output}`);
    }
    try {
      const response = await fetch(`${site.baseUrl}/agent-manifest.json`);
      if (response.ok) return;
    } catch {
      // The process can print its URL just before the socket is ready to accept here.
    }
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  throw new Error(`${site.name} did not listen on ${site.baseUrl}`);
}

async function expectFile(url, { cors = false, contains = null, csp = null } = {}) {
  const response = await fetch(url, {
    headers: { Origin: "http://127.0.0.1:8080" },
  });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  if (cors && response.headers.get("access-control-allow-origin") !== "*") {
    throw new Error(`${url} is missing Access-Control-Allow-Origin: *`);
  }
  if (csp && response.headers.get("content-security-policy") !== csp) {
    throw new Error(`${url} has the wrong worker Content-Security-Policy`);
  }
  const body = await response.text();
  if (contains && !body.includes(contains)) {
    throw new Error(`${url} does not contain ${JSON.stringify(contains)}`);
  }
  return body;
}

async function checkPublishedFiles(site) {
  const publicFiles = [
    "agent-manifest.json",
    `${site.network}.network.json`,
    "links.json",
    "agent-mcp.json",
    ".well-known/nsdeploy.json",
    ".well-known/nsdeploy-agent.json",
  ];
  await expectFile(`${site.baseUrl}/`, { contains: site.expectedText });
  for (const file of publicFiles) {
    await expectFile(`${site.baseUrl}/${file}`, { cors: true });
  }
  await expectFile(`${site.baseUrl}/bridge/action-bridge.html`);
  await expectFile(`${site.baseUrl}/runtime/sandbox-worker.js`, {
    csp: "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'",
  });
}

async function runPartnerCheck(url, origin = null) {
  const lines = [];
  const args = origin ? [url, "--origin", origin] : [url];
  const code = await PartnerCheck.main(args, globalThis.fetch, (line) => lines.push(line));
  if (code !== 0) throw new Error(lines.join("\n"));
  return lines.join("\n");
}

async function renderWithChromium(site) {
  const fileName = site.name.toLowerCase().replaceAll(" ", "-") + ".png";
  const screenshot = new URL(fileName, screenshotDir);
  const args = [
    "--headless=new",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--no-proxy-server",
    "--hide-scrollbars",
    "--window-size=1440,1200",
    `--screenshot=${screenshot.pathname}`,
    `${site.baseUrl}/`,
  ];
  await execFileAsync("chromium", args, {
    cwd: root,
    timeout: 20_000,
    maxBuffer: 2_000_000,
  });

  const { stdout } = await execFileAsync("chromium", [
    "--headless=new",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--no-proxy-server",
    "--dump-dom",
    `${site.baseUrl}/`,
  ], {
    cwd: root,
    timeout: 20_000,
    maxBuffer: 4_000_000,
  });
  if (!stdout.includes(site.expectedText)) {
    throw new Error(`${site.name} did not render its expected content in Chromium`);
  }
  return screenshot.pathname;
}

async function stopServer(child) {
  if (child.exitCode !== null) return;
  child.kill("SIGTERM");
  await Promise.race([
    new Promise((resolve) => child.once("exit", resolve)),
    new Promise((resolve) => setTimeout(resolve, 1_000)),
  ]);
  if (child.exitCode === null) child.kill("SIGKILL");
}

const servers = sites.map((site) => startServer(site));
try {
  await Promise.all(sites.map((site, index) => waitUntilListening(site, servers[index])));
  console.log("LIVE: three independent origins are listening");

  for (const site of sites) {
    await checkPublishedFiles(site);
    console.log(`HTTP: ${site.name} public files, CORS, bridge and worker policy passed`);
  }
  // The official local server applies CORS only to protocol-defined files. The custom
  // directory is same-origin in development; its deployment CORS rule lives in _headers.
  await expectFile(`${sites[0].baseUrl}/agent-directory.json`);

  const dentraReport = await runPartnerCheck(`${sites[0].baseUrl}/dentra_navigator`);
  const aiyaReport = await runPartnerCheck(
    `${sites[1].baseUrl}/aiya_dental_clinic`,
    sites[0].baseUrl,
  );
  const peerReport = await runPartnerCheck(
    `${sites[2].baseUrl}/peer_b_readonly_clinic`,
    sites[0].baseUrl,
  );
  const aiyaActions = await expectFile(`${sites[1].baseUrl}/bridge/bridge-actions.js`);
  const aiyaBooking = await expectFile(`${sites[1].baseUrl}/bridge/booking-window.js`);
  const peerActions = await expectFile(`${sites[2].baseUrl}/bridge/bridge-actions.js`);
  if (!aiyaActions.includes('name: "search_slots"')
      || !aiyaBooking.includes('name: "book_demo_appointment"')) {
    throw new Error("Aiya bridge source is missing its read or booking action");
  }
  if (!peerActions.includes('name: "search_slots"')
      || peerActions.includes("book_demo_appointment")) {
    throw new Error("Peer B bridge source does not match its read-only contract");
  }
  console.log("PARTNER: DENTRA publishes no shared actions");
  console.log("PARTNER: Aiya exposes slot search and demo booking to DENTRA");
  console.log("PARTNER: Peer B exposes read-only clinic state and slot search");

  let chromiumAvailable = true;
  try {
    await execFileAsync("chromium", ["--version"], { timeout: 5_000 });
  } catch {
    chromiumAvailable = false;
  }
  if (chromiumAvailable) {
    await mkdir(screenshotDir, { recursive: true });
    for (const site of sites) {
      const screenshot = await renderWithChromium(site);
      console.log(`BROWSER: ${site.name} rendered in Chromium -> ${screenshot}`);
    }
  } else {
    console.log("BROWSER: screenshot check skipped because this machine has no usable Chromium binary");
  }

  if (![dentraReport, aiyaReport, peerReport].every((report) => report.includes("OK:"))) {
    throw new Error("One or more official partner checks did not report OK");
  }
  console.log("LIVE INTEGRATION PASSED");
} finally {
  await Promise.all(servers.map(stopServer));
}
