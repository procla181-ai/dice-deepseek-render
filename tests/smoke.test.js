"use strict";

const { spawn } = require("node:child_process");
const path = require("node:path");

const port = 18765;
const baseUrl = `http://127.0.0.1:${port}`;
const appPassword = "render-test-password";
const child = spawn(process.execPath, ["server.js"], {
  cwd: path.join(__dirname, ".."),
  env: {
    ...process.env,
    PORT: String(port),
    DEEPSEEK_API_KEY: "test-key-not-sent",
    APP_PASSWORD: appPassword
  },
  stdio: ["ignore", "pipe", "pipe"]
});

let logs = "";
child.stdout.on("data", (chunk) => { logs += chunk.toString(); });
child.stderr.on("data", (chunk) => { logs += chunk.toString(); });

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitForHealth() {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) return response.json();
    } catch (_error) {
      // The server can take a moment to bind to the test port.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Server did not become healthy.\n" + logs);
}

async function run() {
  const health = await waitForHealth();
  assert(health.ok === true, "Health response is not OK");
  assert(health.api_key_configured === true, "Test API key was not detected");
  assert(health.password_configured === true, "Test app password was not detected");

  const wrongAuth = await fetch(`${baseUrl}/auth`, {
    method: "POST",
    headers: { "X-App-Password": "wrong-password" }
  });
  assert(wrongAuth.status === 401, "Wrong password should return 401");

  const correctAuth = await fetch(`${baseUrl}/auth`, {
    method: "POST",
    headers: { "X-App-Password": appPassword }
  });
  assert(correctAuth.status === 200, "Correct password should authenticate");

  const page = await fetch(`${baseUrl}/`);
  const html = await page.text();
  assert(page.status === 200, "Homepage should return 200");
  assert(html.includes("双骰序列筛选器"), "Homepage content is missing");
  assert(html.includes("网站访问密码"), "Password UI is missing");

  process.stdout.write("Render smoke test: OK\n");
}

run().then(() => {
  child.kill("SIGTERM");
}).catch((error) => {
  child.kill("SIGTERM");
  process.stderr.write((error && error.stack) || String(error));
  process.stderr.write("\n");
  process.exitCode = 1;
});
