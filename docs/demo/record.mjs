// Draws every frame of stage.html in a headless Chrome and saves them as PNG files: see README.md.
//   node record.mjs frames            all the frames
//   node record.mjs frames 3 7.5      only those seconds, to check them
//   LINEO_UI=http://localhost:5173 LINEO_WORKSPACE=shop node record.mjs decisions   takes decisions.png again
//   node record.mjs social            the social preview of the repository, from social.html
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const FPS = 20;
const here = new URL(".", import.meta.url);
const [out = "frames", ...only] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROME, channel: process.env.CHROME ? undefined : "chrome", args: ["--no-sandbox"] });

if (out === "decisions") {
  const page = await browser.newPage({ viewport: { width: 760, height: 500 }, deviceScaleFactor: 2, colorScheme: "dark" });
  await page.goto(`${process.env.LINEO_UI}/#/w/${process.env.LINEO_WORKSPACE}/decisions`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: new URL("decisions.png", here).pathname, clip: { x: 0, y: 84, width: 760, height: 332 } });
} else if (out === "social") {
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 } });
  await page.goto(new URL("social.html", here).href);
  await page.screenshot({ path: new URL("../public/social-preview.png", here).pathname });
} else {
  mkdirSync(out, { recursive: true });
  const open = async () => {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1.25 });
    await page.goto(new URL("stage.html", here).href);
    return page;
  };
  const pages = await Promise.all([open(), open(), open()]);
  const total = await pages[0].evaluate(() => window.DURATION);
  const times = only.length ? only.map(Number) : Array.from({ length: Math.round(total * FPS) }, (_, i) => i / FPS);
  // a frame depends only on its time: the pages share them out
  await Promise.all(
    pages.map(async (page, n) => {
      for (let i = n; i < times.length; i += pages.length) {
        await page.evaluate((s) => window.render(s), times[i]);
        await page.screenshot({ path: `${out}/${String(i).padStart(4, "0")}.png` });
      }
    }),
  );
}
await browser.close();
