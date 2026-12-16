#!/usr/bin/env node
// Kit engine (managed: changes come from kit-update.sh). Project-specific setup (storage seed,
// mocked sign-in) lives in probe.setup.mjs next to this file.
//
// One browser check, printed as JSON. Agents call this instead of writing their own harness.
//   node e2e/tools/probe.mjs --url /account [--size phone|computer|390x844] [--theme light|dark]
//     [--state offline|online] [--signed-in] [--wait ".selector"]
//     [--styles ".card,.row"] [--props transform,border-radius,animation-name]
//     [--press ".card,.row"] [--boxes "main > *"] [--shot /abs/dir/name.png] [--base http://…]
// CSS variables work as props: --props --dur-press,--radius-card (or --props=--dur-press).
// Base URL: --base, else PROBE_BASE, else baseURL from playwright.config.*, else http://127.0.0.1:5173.
import { chromium } from "@playwright/test";
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const SIZES = { phone: [390, 844], computer: [1440, 900], "small-phone": [375, 667], "smallest-phone": [360, 640] };
const DEFAULT_PROPS = ["transform", "opacity", "animation-name", "transition-duration", "border-radius",
  "background-color", "color", "font-size", "height", "padding-top", "padding-bottom"];

const FLAGS = new Set(["signed-in"]); // options without a value; every other option takes one
function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    const eq = argv[i].indexOf("=");
    if (eq > 0) { o[argv[i].slice(2, eq)] = argv[i].slice(eq + 1); continue; }
    const k = argv[i].slice(2);
    // a value may itself start with "--" (CSS variables: --props --dur-press)
    o[k] = FLAGS.has(k) || argv[i + 1] === undefined ? true : argv[++i];
  }
  return o;
}
const list = (v) => (typeof v === "string" ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);

function baseUrl(o) {
  if (o.base) return o.base;
  if (process.env.PROBE_BASE) return process.env.PROBE_BASE;
  for (const dir of [join(here, "..", ".."), join(here, "..")]) {
    for (const f of ["playwright.config.ts", "playwright.config.js", "playwright.config.mjs"]) {
      const p = join(dir, f);
      if (existsSync(p)) {
        const m = readFileSync(p, "utf8").match(/baseURL:\s*["'`]([^"'`]+)["'`]/);
        if (m) return m[1];
      }
    }
  }
  return "http://127.0.0.1:5173";
}

async function read(page, sel, props) {
  return page.locator(sel).first().evaluate((el, props) => {
    const cs = getComputedStyle(el), b = getComputedStyle(el, "::before"), a = getComputedStyle(el, "::after");
    const out = Object.fromEntries(props.map((p) => [p, cs.getPropertyValue(p)]));
    out["::before opacity"] = b.content !== "none" ? b.opacity : null;
    out["::after opacity"] = a.content !== "none" ? a.opacity : null;
    return out;
  }, props);
}

const scale = (t) => { const m = /^matrix\(([^,]+),\s*([^,]+)/.exec(t || ""); return m ? Math.hypot(+m[1], +m[2]) : 1; };

async function main() {
  const o = args(process.argv.slice(2));
  const [w, h] = SIZES[o.size || "phone"] || String(o.size).split("x").map(Number);
  const theme = o.theme === "dark" ? "dark" : "light";
  const out = { url: o.url || "/", size: `${w}x${h}`, theme, state: o.state || "online" };
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme, baseURL: baseUrl(o) });
  const page = await context.newPage();
  const setupFile = join(here, "probe.setup.mjs");
  if (existsSync(setupFile)) {
    const { setup } = await import(pathToFileURL(setupFile).href);
    const body = typeof setup === "function" ? setup.toString().replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "") : "";
    if (!body || /\{\s*\}\s*$/.test(body)) {
      out.warning = "e2e/tools/probe.setup.mjs is still the template: no seeded data, sign-in or mocks. " +
        "Filling it is a project task: add it to the plan, never write a script elsewhere.";
      console.error(`probe: ${out.warning}`);
    }
    if (setup) await setup({ context, page, signedIn: !!o["signed-in"], options: o });
  }
  try {
    await page.goto(out.url, { waitUntil: "networkidle" });
    if (o.wait) await page.locator(o.wait).first().waitFor();
    if (o.state === "offline") {
      await context.setOffline(true);
      await page.evaluate(() => window.dispatchEvent(new Event("offline")));
      await page.waitForTimeout(500);
    }
    const props = list(o.props).length ? list(o.props) : DEFAULT_PROPS;
    if (o.styles) {
      out.styles = {};
      for (const sel of list(o.styles)) {
        out.styles[sel] = (await page.locator(sel).count()) ? await read(page, sel, props) : "not found";
      }
    }
    if (o.press) {
      out.press = {};
      for (const sel of list(o.press)) {
        const el = page.locator(sel).first();
        if (!(await el.count())) { out.press[sel] = "not found"; continue; }
        if (!(await el.isVisible())) { out.press[sel] = "not visible (needs a setup? see probe.setup.mjs)"; continue; }
        await el.scrollIntoViewIfNeeded();
        const box = await el.boundingBox();
        if (!box) { out.press[sel] = "not visible"; continue; }
        const rest = await read(page, sel, props);
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        // Sample on every frame while held: a short squash animation is seen even if it's over
        // by the end of the hold.
        await el.evaluate((node) => {
          const sc = (t) => { const m = /^matrix\(([^,]+),\s*([^,]+)/.exec(t); return m ? Math.hypot(+m[1], +m[2]) : 1; };
          const ly = (p) => { const st = getComputedStyle(node, p); return st.content !== "none" ? Number(st.opacity || 0) : 0; };
          const peak = { minScale: 1, maxLayer: 0, run: true };
          const tick = () => {
            peak.minScale = Math.min(peak.minScale, sc(getComputedStyle(node).transform));
            peak.maxLayer = Math.max(peak.maxLayer, ly("::before"), ly("::after"));
            if (peak.run) requestAnimationFrame(tick);
          };
          window.__kitPeak = peak; tick();
        });
        await page.mouse.down();
        const hold = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--dur-press")) || 150);
        await page.waitForTimeout(Math.max(hold + 150, 300));
        const pressed = await read(page, sel, props);
        const peak = await page.evaluate(() => { window.__kitPeak.run = false; return window.__kitPeak; });
        await page.mouse.move(0, 0);
        await page.mouse.up();
        const restLayer = Math.max(Number(rest["::before opacity"] || 0), Number(rest["::after opacity"] || 0));
        out.press[sel] = {
          seen: peak.minScale < scale(rest.transform) - 0.001 ? "squash" : peak.maxLayer > restLayer + 0.001 ? "layer" : "none",
          peak: { scale: +peak.minScale.toFixed(3), layer: peak.maxLayer },
          changed_at_end: Object.fromEntries(Object.keys(pressed).filter((k) => pressed[k] !== rest[k]).map((k) => [k, [rest[k], pressed[k]]])),
        };
      }
    }
    if (o.boxes) {
      out.boxes = await page.$$eval(o.boxes, (els) => els.map((el) => {
        const r = el.getBoundingClientRect();
        return { el: el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + [...el.classList].map((c) => "." + c).join(""),
          x: Math.round(r.x), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height) };
      }));
    }
    if (o.shot) {
      mkdirSync(dirname(o.shot), { recursive: true });
      await page.screenshot({ path: o.shot, fullPage: true });
      out.shot = o.shot;
    }
  } catch (e) {
    out.error = String(e.message || e).split("\n")[0];
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(out, null, 1));
  process.exit(out.error ? 1 : 0);
}
main();
