// the first few minutes, from a cold play on a phone: nothing on the map covers the goal or jumps,
// good news is readable, a hired friend never gets stuck, and a band that went along is not forgotten
import { test, expect } from "./fixtures.js";
import { YAWN_LIMIT } from "../src/engine/campaign.ts";
import { endTurn, newGame, pack, settled, state, toSave } from "./helpers.js";

const SIZES = {
  phone: { width: 390, height: 844 },
  "short phone": { width: 360, height: 640 },
  ipad: { width: 820, height: 1180 },
};

const seed = (page, game) =>
  page.addInitScript(([g]) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("lanternkeep:settings", JSON.stringify({ music: false, sfx: false }));
    if (g) localStorage.setItem("lanternkeep:save", g);
  }, [game ? toSave(game) : null]);

const box = (page, selector) => page.locator(selector).first().boundingBox();
const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** a fort battle the first band is sure to win, with a fourth lantern so the bands grow too */
const fortWin = () => {
  const g = structuredClone(newGame(pack, 1));
  const foe = g.gloom.find((b) => b.id === "g-moss");
  for (const u of foe.units) u.hp = 1;
  foe.yawns = YAWN_LIMIT;
  g.gloom = g.gloom.filter((b) => b.id !== "g-mill");
  g.lit.push("pebble", "mill");
  g.bands[0].at = "pebble";
  g.bands[0].to = "moss";
  return endTurn(pack, g);
};

for (const [name, viewport] of Object.entries(SIZES)) {
  test.describe(name, () => {
    test.use({ viewport });

    test("the hint never covers the Lantern Keep or its gloom", async ({ page }) => {
      await seed(page, null);
      await page.goto("/");
      await page.locator("#play").click();
      await expect(page.locator(".hint")).toHaveText("Tap a glowing town to walk there.");
      await settled(page);
      const hint = await box(page, ".hint");
      const keep = await box(page, '[data-place="keep"]');
      const gloom = await box(page, '[data-place="keep"] .token.gloom');
      expect(overlap(hint, keep), `hint ${JSON.stringify(hint)} keep ${JSON.stringify(keep)}`).toBe(false);
      expect(overlap(hint, gloom)).toBe(false);
      // and nothing else sits on the keep's gloom either
      const top = await page.evaluate(() => {
        const r = document.querySelector('[data-place="keep"] .token.gloom').getBoundingClientRect();
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest("[data-place]")?.dataset.place;
      });
      expect(top).toBe("keep");
    });

    test("the map holds still when the info line or the hint changes", async ({ page }) => {
      await seed(page, null);
      await page.goto("/");
      await page.locator("#play").click();
      await settled(page);
      const board = await box(page, ".board");
      for (const place of ["keep", "fern", "pebble", "cloud", "keep"]) {
        await page.locator(`[data-place="${place}"]`).click();
        await settled(page);
        expect(await box(page, ".board"), `after tapping ${place}`).toEqual(board);
      }
      await expect(page.locator(".hint")).toHaveText("Tap Go when you are ready.");
    });

    test("every good-news moment sits on a solid surface", async ({ page }) => {
      await seed(page, fortWin());
      await page.goto("/");
      await page.locator("#play").click();
      await page.locator("#skip").click();
      await page.locator("#battle-ok").click();
      const seen = [];
      while (await page.locator("#moment-ok").isVisible()) {
        await settled(page);
        const kind = await page.locator(".moment").getAttribute("data-moment");
        const look = await page.evaluate(() => {
          const s = getComputedStyle(document.querySelector(".moment"));
          const alpha = (c) => {
            const n = c.match(/[\d.]+/g) ?? [];
            return n.length > 3 ? Number(n[3]) : 1;
          };
          const layer = s.backgroundImage !== "none" ? (s.backgroundImage.match(/rgba?\([^)]*\)/g) ?? []) : [s.backgroundColor];
          return { layer, opaque: layer.length > 0 && layer.every((c) => alpha(c) === 1) && Number(s.opacity) === 1 };
        });
        expect(look.opaque, `${kind}: ${look.layer.join(" ")}`).toBe(true);
        seen.push(kind);
        await page.locator("#moment-ok").click();
      }
      expect(seen).toEqual(expect.arrayContaining(["lit", "bands", "size", "joined"]));
    });
  });
}

test.describe("phone", () => {
  test.use({ viewport: SIZES.phone });

  const full = () => {
    const g = structuredClone(newGame(pack, 5));
    g.coins = 500;
    g.lit.push("pebble");
    return g;
  };
  const cell = (page, band, slot) => page.locator(`[data-band="${band}"][data-slot="${slot}"]`);

  test("a friend hired into full bands is told what to do, and only real spots light up", async ({ page }) => {
    await seed(page, full());
    await page.goto("/");
    await page.locator("#play").click();
    await page.locator("#camp").click();
    await page.locator("#tab-hire").click();
    await page.locator('[data-hire="archer"]').click();
    await expect(page.locator(".lead")).toContainText("full");
    await expect(page.locator(".lead")).toContainText("swap");
    await page.locator("#tab-bands").click();
    const g0 = await state(page);
    const newcomer = g0.fighters.at(-1).id;
    await page.locator(`[data-benched="${newcomer}"]`).click();
    // the empty spots in a full band are shut, and only the friends to swap with light up
    for (const b of g0.bands)
      for (const [slot, id] of b.slots.entries()) {
        const c = cell(page, b.id, slot);
        if (id === null) {
          await expect(c).not.toHaveClass(/target/);
          await expect(c).toHaveClass(/locked/);
        } else await expect(c).toHaveClass(/target/);
      }
    const empty = g0.bands[0].slots.indexOf(null);
    await cell(page, 1, empty).click();
    await expect(page.locator(".lead")).toContainText(`${g0.bands[0].name} is full`);
    expect((await state(page)).bands).toEqual(g0.bands);
    // the swap the words point at works
    await cell(page, 1, 1).click();
    expect((await state(page)).bands[0].slots[1]).toBe(newcomer);
    await expect(page.locator("[data-benched]")).toHaveCount(1);
  });

  test("a fighter moving inside its own full band can still use the empty spots", async ({ page }) => {
    await seed(page, full());
    await page.goto("/");
    await page.locator("#play").click();
    await page.locator("#camp").click();
    const g0 = await state(page);
    const empty = g0.bands[0].slots.indexOf(null);
    await cell(page, 1, 1).click();
    await expect(cell(page, 1, empty)).toHaveClass(/target/);
    await expect(cell(page, 2, g0.bands[1].slots.indexOf(null))).not.toHaveClass(/target/);
    await cell(page, 1, empty).click();
    expect((await state(page)).bands[0].slots[empty]).toBe(g0.bands[0].slots[1]);
  });

  test("the turn 3 coins hint never sends a kid to hire into full bands", async ({ page }) => {
    await seed(page, { ...full(), turn: 3, coins: 100 });
    await page.goto("/");
    await page.locator("#play").click();
    await expect(page.locator(".hint")).not.toHaveText(/new friends/);
    await expect(page.locator(".hint")).toHaveText(/gear/);
  });

  test("two bands at one gloom: the result says the second band helped too", async ({ page }) => {
    const g = structuredClone(newGame(pack, 1));
    for (const u of g.gloom.find((b) => b.id === "g-mill").units) u.hp = 1;
    for (const b of g.bands) b.to = "mill";
    await seed(page, endTurn(pack, g));
    await page.goto("/");
    await page.locator("#play").click();
    await page.locator("#skip").click();
    await expect(page.locator(".resultcard")).toContainText(`${g.bands[1].name} helped too`);
  });
});
