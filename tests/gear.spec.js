import { test, expect } from "./fixtures.js";
import { SAVE, newGame, overflow, pack, settled, smallTargets, state, toSave } from "./helpers.js";
import { MAX_FIGHTERS, recruit } from "../src/engine/campaign.ts";

// every phone the game should fit, plus the tablet it is made for
const SIZES = {
  "phone 390x844": { width: 390, height: 844 },
  "phone 375x667": { width: 375, height: 667 },
  "phone 360x640": { width: 360, height: 640 },
  "phone landscape 844x390": { width: 844, height: 390 },
  "ipad portrait": { width: 820, height: 1180 },
};
/** where the gear sits furthest from the picker, so the name matters most */
const NAME_SIZES = {
  "phone 390x844": SIZES["phone 390x844"],
  "phone 360x640": SIZES["phone 360x640"],
  "phone 320x568": { width: 320, height: 568 },
  "phone landscape 844x390": SIZES["phone landscape 844x390"],
  "ipad portrait": SIZES["ipad portrait"],
};
const captains = pack.gloom.filter((d) => d.captain);
/** the most fighters a camp can hold: every hire, then every captain who wakes past the limit */
const MOST = MAX_FIGHTERS + captains.length;

/** a camp with exactly n fighters, hired the real way, and captains past the hiring limit */
function crowd(n) {
  let g = structuredClone(newGame(pack, 5));
  g.lit = pack.places.filter((p) => p.id !== pack.goal).map((p) => p.id);
  g.coins = 1_000_000;
  const classes = Object.keys(pack.classes);
  for (let i = 0; i < 500 && g.fighters.length < Math.min(n, MAX_FIGHTERS); i++) g = recruit(pack, g, classes[i % classes.length]);
  g = structuredClone(g);
  if (n < g.fighters.length) {
    g.fighters = g.fighters.slice(0, n);
    const ids = new Set(g.fighters.map((f) => f.id));
    for (const b of g.bands) b.slots = b.slots.map((s) => (s !== null && ids.has(s) ? s : null));
  }
  for (const d of captains.slice(0, Math.max(0, n - MAX_FIGHTERS))) {
    const c = d.captain;
    g.fighters.push({ id: g.nextId++, name: c.name, cls: c.cls, level: c.level, xp: 0, gear: null, plan: [...pack.classes[c.cls].plan], captain: true });
    g.gloom = g.gloom.filter((b) => b.id !== d.id);
  }
  return g;
}

/** what keeps a picker card from being seen whole: cut by its row, or past the screen's sides */
const hidden = (page) =>
  page.evaluate(() => {
    const row = document.querySelector(".whorow");
    const box = row.getBoundingClientRect();
    const out = [];
    if (row.scrollWidth > row.clientWidth + 1) out.push(`the row scrolls sideways ${row.scrollWidth} > ${row.clientWidth}`);
    for (const el of row.querySelectorAll(".who")) {
      const r = el.getBoundingClientRect();
      if (r.left < box.left - 1 || r.right > box.right + 1 || r.left < -1 || r.right > innerWidth + 1) out.push(`${el.getAttribute("aria-label")} cut at ${Math.round(r.left)}..${Math.round(r.right)}`);
    }
    return out;
  });

/** a quiet page at this size, ready for camps to be loaded into it */
async function start(page, viewport) {
  await page.setViewportSize(viewport);
  await page.addInitScript(() => localStorage.setItem("lanternkeep:settings", JSON.stringify({ music: false, sfx: false })));
  await page.goto("/");
}
/** loads a camp of n fighters and opens its Gear tab */
async function openGear(page, n) {
  const g = crowd(n);
  expect(g.fighters.length).toBe(n);
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [SAVE, toSave(g)]);
  await page.reload();
  await page.locator("#play").click();
  expect((await state(page)).fighters.length, `${n} fighters loaded`).toBe(n);
  await page.locator("#camp").click();
  await page.locator("#tab-gear").click();
  await expect(page.locator(".who")).toHaveCount(n);
  await settled(page);
  return g;
}

for (const [name, viewport] of Object.entries(SIZES)) {
  test(`${name}: the gear picker shows every fighter, from one to a full camp`, async ({ page }) => {
    test.setTimeout(240000);
    await start(page, viewport);
    for (let n = 1; n <= MOST; n++) {
      const g = await openGear(page, n);
      expect(await overflow(page), `${n} fighters: the page scrolls`).toBe(false);
      expect(await hidden(page), `${n} fighters`).toEqual([]);
      expect(await smallTargets(page), `${n} fighters: small targets`).toEqual([]);
      // the last one can be reached and picked, and the gear is still there to buy for it
      const last = page.locator(".who").last();
      await last.scrollIntoViewIfNeeded();
      // a scroll can stop a fraction of a pixel short, which still leaves a card or a button whole to a finger
      await expect(last).toBeInViewport({ ratio: 0.99 });
      await last.click();
      await expect(last).toHaveAttribute("aria-pressed", "true");
      const buy = page.locator('[data-gear="stick"]');
      await buy.scrollIntoViewIfNeeded();
      await expect(buy).toBeInViewport({ ratio: 0.99 });
      await expect(buy).toHaveAccessibleName(new RegExp(`for ${g.fighters.at(-1).name} for`));
    }
  });
}

/** what is wrong with the line that says who the gear is for, while this buy button is in use */
const lineTrouble = (page, gear) =>
  page.evaluate((id) => {
    const out = [];
    const line = document.querySelector(".gearfor");
    const button = document.querySelector(`[data-gear="${id}"]`);
    const l = line.getBoundingClientRect(), b = button.getBoundingClientRect();
    const panel = document.querySelector(".campbody").getBoundingClientRect();
    // readable: all of it inside the panel, on one line, not cut, big enough and dark enough
    if (l.top < panel.top - 1 || l.bottom > panel.bottom + 1 || l.left < panel.left - 1 || l.right > panel.right + 1) out.push(`the line is at ${Math.round(l.top)}..${Math.round(l.bottom)}, outside the panel`);
    const words = document.createRange();
    words.selectNodeContents(line);
    const w = words.getBoundingClientRect();
    if (w.left < l.left || w.right > l.right || line.scrollWidth > line.clientWidth) out.push(`the words are cut: ${Math.round(w.width)} in ${Math.round(l.width)}`);
    if (w.height > 34) out.push(`the words wrap: ${Math.round(w.height)} tall`);
    const size = parseFloat(getComputedStyle(line.querySelector("b")).fontSize);
    if (size < 14) out.push(`the name is ${size}px`);
    const light = (css) => {
      const [r, g, bl, a = 1] = css.match(/[\d.]+/g).map(Number);
      if (a < 1) return NaN;
      const [x, y, z] = [r, g, bl].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * x + 0.7152 * y + 0.0722 * z;
    };
    const style = getComputedStyle(line);
    const [lo, hi] = [light(style.color), light(style.backgroundColor)].sort((x, y) => x - y);
    if (!((hi + 0.05) / (lo + 0.05) >= 4.5)) out.push(`weak contrast: ${style.color} on ${style.backgroundColor}`);
    // nothing is drawn over the name, and a tap anywhere on the button lands on the button
    const name = line.querySelector("b").getBoundingClientRect();
    for (const x of [name.left + 2, name.left + name.width / 2, name.right - 2])
      if (!line.contains(document.elementFromPoint(x, name.top + name.height / 2))) out.push(`something covers the name at ${Math.round(x)}`);
    for (const [x, y] of [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]])
      if (!button.contains(document.elementFromPoint(b.left + b.width * x, b.top + b.height * y))) out.push(`${id}: the button is covered at ${x}, ${y}`);
    return out;
  }, gear);

/** the line sits on top of this gear card */
const overCard = (page, gear) =>
  page.evaluate((id) => {
    const l = document.querySelector(".gearfor").getBoundingClientRect();
    const c = document.querySelector(`[data-gear="${id}"]`).closest(".gearcard").getBoundingClientRect();
    return l.bottom > c.top + 1 && l.top < c.bottom - 1;
  }, gear);

const longest = captains.map((d) => d.captain.name).concat(pack.names).sort((a, b) => b.length - a.length)[0];

for (const [name, viewport] of Object.entries(NAME_SIZES)) {
  test(`${name}: the gear says who it is for, all the way down the list`, async ({ page }) => {
    await start(page, viewport);
    const items = Object.keys(pack.gear);
    const line = page.locator(".gearfor");
    for (const n of [7, 20, 42]) {
      const g = await openGear(page, n);
      // the first fighter is the furthest from the gear. a full camp has the longest name in the game
      const long = g.fighters.findIndex((f) => f.name === longest);
      if (n === 42) expect(long).toBeGreaterThan(-1);
      for (const i of [0, long > -1 ? long : n - 1]) {
        const f = g.fighters[i];
        const what = `${n} fighters, ${f.name}`;
        await page.locator(".who").nth(i).click();
        // it follows the pick at once
        await expect(line, what).toHaveText(f.captain ? `Gear for ${f.name}` : `Gear for ${f.name} the ${f.cls}`);
        const last = page.locator(`[data-gear="${items.at(-1)}"]`);
        await last.scrollIntoViewIfNeeded();
        await expect(last).toBeInViewport({ ratio: 0.99 });
        await expect(line, what).toBeInViewport({ ratio: 0.99 });
        expect(await lineTrouble(page, items.at(-1)), what).toEqual([]);
        expect(await overCard(page, items.at(-1)), `${what}: the line is over the last card`).toBe(false);
        // going back up by keyboard, no button stops underneath the line
        for (const id of [...items].reverse()) {
          await page.locator(`[data-gear="${id}"]`).focus();
          expect(await lineTrouble(page, id), what).toEqual([]);
        }
        expect(await overflow(page), what).toBe(false);
      }
    }
  });
}
