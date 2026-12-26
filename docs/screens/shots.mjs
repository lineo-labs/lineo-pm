// Takes every screenshot of the docs, light and dark, from the Lineo at LINEO_UI: see README.md.
//   node shots.mjs out          all of them
//   node shots.mjs out home     only some
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const UI = process.env.LINEO_UI ?? "http://localhost:5173";
const [out = "out", ...only] = process.argv.slice(2);

// `clip`: from and to, in pixels from the top; the sidebar shows only with `sidebar`
const SHOTS = [
  { name: "home", route: "", width: 1100, clip: [0, 670], sidebar: true },
  { name: "board", route: "board", width: 1160, clip: [10, 700] },
  { name: "task", open: ["tasks", "Rate limiting on the API"], width: 1160, clip: [40, 640] },
  { name: "finished-task", open: ["tasks", "Login with email and password"], width: 1160, clip: [40, 520] },
  { name: "thread", open: ["threads", "Public API for partners"], width: 1160, clip: [40, 775] },
  { name: "page", open: ["knowledge", "Checkout and payments"], width: 1160, clip: [40, 850] },
  { name: "decisions", route: "decisions", width: 1060, clip: [40, 605] },
  { name: "agents-see", route: "project", width: 1060, clip: [40, 920] },
  { name: "brainstorm", open: ["brainstorms", "Opening the API to partners"], width: 1240, clip: [0, 795] },
];
const VIEW = { tasks: "task", threads: "thread", knowledge: "page", brainstorms: "brainstorm" };

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME, channel: process.env.CHROME ? undefined : "chrome", args: ["--no-sandbox"] });

const routeOf = async (page, { route, open }) => {
  if (!open) return route;
  const [list, title] = open;
  const response = await page.request.get(`${UI}/api/${list}?workspace=shop`);
  const found = (await response.json()).find((item) => item.title === title);
  if (!found) throw new Error(`"${title}" is not in ${list}: is it the sample shop?`);
  return `${VIEW[list]}/${found.id}`;
};

const take = async (theme) => {
  const context = await browser.newContext({ deviceScaleFactor: 2, colorScheme: theme, reducedMotion: "reduce" });
  await context.addInitScript((t) => localStorage.setItem("lineo.theme", t), theme);
  const page = await context.newPage();
  for (const shot of SHOTS.filter((s) => !only.length || only.includes(s.name))) {
    const [from, to] = shot.clip;
    await page.setViewportSize({ width: shot.width, height: shot.sidebar ? to : 1000 });
    await page.goto("about:blank");
    await page.goto(`${UI}/#/w/shop/${await routeOf(page, shot)}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("main h1", { timeout: 10000 });
    await page.waitForFunction(() => !document.querySelector("main .skeleton"));
    await page.waitForTimeout(600);
    const left = shot.sidebar ? 0 : await page.evaluate(() => document.querySelector("main").getBoundingClientRect().left);
    await page.screenshot({ path: `${out}/${shot.name}-${theme}.png`, clip: { x: left, y: from, width: shot.width - left, height: to - from } });
  }
};
await Promise.all([take("light"), take("dark")]);
await browser.close();
