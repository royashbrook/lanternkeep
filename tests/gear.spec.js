import { test, expect } from "./fixtures.js";
import { SAVE, newGame, overflow, pack, settled, smallTargets, state, toSave } from "./helpers.js";
import { MAX_FIGHTERS, recruit } from "../src/engine/campaign.ts";

// every phone the game should fit, plus the tablet it is made for
const SIZES = {
  "phone 390x844": { width: 390, height: 844 },
  "phone 375x667": { width: 375, height: 667 },
  "phone 360x640": { width: 360, height: 640 },
  "ipad portrait": { width: 820, height: 1180 },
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

for (const [name, viewport] of Object.entries(SIZES)) {
  test(`${name}: the gear picker shows every fighter, from one to a full camp`, async ({ page }) => {
    test.setTimeout(240000);
    await page.setViewportSize(viewport);
    await page.addInitScript(() => localStorage.setItem("lanternkeep:settings", JSON.stringify({ music: false, sfx: false })));
    await page.goto("/");
    for (let n = 1; n <= MOST; n++) {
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
      expect(await overflow(page), `${n} fighters: the page scrolls`).toBe(false);
      expect(await hidden(page), `${n} fighters`).toEqual([]);
      expect(await smallTargets(page), `${n} fighters: small targets`).toEqual([]);
      // the last one can be reached and picked, and the gear is still there to buy for it
      const last = page.locator(".who").last();
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport({ ratio: 1 });
      await last.click();
      await expect(last).toHaveAttribute("aria-pressed", "true");
      const buy = page.locator('[data-gear="stick"]');
      await buy.scrollIntoViewIfNeeded();
      // a scroll can stop a fraction of a pixel short, which still leaves the button whole to a finger
      await expect(buy).toBeInViewport({ ratio: 0.95 });
      await expect(buy).toHaveAccessibleName(new RegExp(`for ${g.fighters.at(-1).name} for`));
    }
  });
}
