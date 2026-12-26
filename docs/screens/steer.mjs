// Films Lineo while an agent works and writes to it from the task page: see README.md.
//   LINEO_UI=http://localhost:5173 node steer.mjs frames
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const UI = process.env.LINEO_UI ?? "http://localhost:5173";
const MESSAGE = "Add a 3 euro fee for pay on delivery.";
const EVERY_MS = 100;
const [out = "frames"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROME, channel: process.env.CHROME ? undefined : "chrome", args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1160, height: 800 }, deviceScaleFactor: 1.25, colorScheme: "dark" });
const get = async (path) => (await page.request.get(`${UI}/api${path}`)).json();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

let task;
for (let i = 0; i < 300 && !task; i++, await sleep(200)) task = (await get("/tasks")).find((t) => t.status === "in_progress" && t.activities_total);
if (!task) throw new Error("No agent started a task");
await page.goto(`${UI}/#/w/${task.workspace}/task/${task.id}`, { waitUntil: "domcontentloaded" });
await page.waitForSelector("main h1");
const box = page.getByLabel("Message the agents");

let filming = true;
const film = (async () => {
  const start = Date.now();
  while (filming) {
    const at = Date.now() - start;
    await page.screenshot({ path: `${out}/${String(at).padStart(6, "0")}.png`, clip: { x: 236, y: 40, width: 924, height: 760 } });
    await sleep(Math.max(0, EVERY_MS - (Date.now() - start - at)));
  }
})();
await sleep(1500);
await box.click();
await box.pressSequentially(MESSAGE, { delay: 45 });
await sleep(300);
await box.press("Enter");
console.log("sent");
for (let i = 0; i < 400; i++, await sleep(250)) {
  const now = await get(`/tasks/${task.id}`);
  if (now.status === "done") break;
}
await sleep(2500);
filming = false;
await film;
await browser.close();
