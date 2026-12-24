import assert from "node:assert/strict";

async function checkZoomControls(page) {
  const client = await page.context().newCDPSession(page);
  const camera = () => page.locator(".world-layer").evaluate(el => el.style.transform);
  const controls = () => page.evaluate(() => {
    const nodes = document.querySelectorAll(
      ".topbar, .writing-toggle, .appearance-trigger, .share-button, .toolbar, .tool-button, .board-settings, .zoom-controls",
    );
    return {
      scale: visualViewport.scale,
      positions: [...nodes].map(el => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return [x, y, width, height, el.getAttribute("aria-pressed"), el.getAttribute("aria-expanded")];
      }),
    };
  });
  async function pinch(x, y, scaleFactor, gestureSourceType = "mouse") {
    await page.mouse.move(x, y);
    await client.send("Input.synthesizePinchGesture", { x, y, scaleFactor, gestureSourceType, relativeSpeed: 850 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  }
  try {
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole("button", {name: "Перемещение (H)"}).click();
    const fixed = await controls();
    const buttons = page.locator(".zoom-controls button");
    await buttons.nth(1).click();
    const start = await camera();
    for (const index of [2, 0, 1, 3]) {
      await buttons.nth(index).click();
      assert.deepEqual(await controls(), fixed);
    }
    await buttons.nth(1).click();
    await pinch(670, 390, 1.4);
    assert.notEqual(await camera(), start);
    assert.deepEqual(await controls(), fixed);
    const zoomed = await camera();
    for (const selector of [".toolbar .tool-button", ".writing-toggle", ".zoom-value", ".board-settings"]) {
      const el = await page.locator(selector).first().boundingBox();
      await pinch(Math.round(el.x + el.width / 2), Math.round(el.y + el.height / 2), 1.25);
      assert.equal(await camera(), zoomed);
      assert.deepEqual(await controls(), fixed, selector);
    }
    await page.locator(".board-settings").click();
    await page.locator(".settings-modal").waitFor();
    await pinch(625, 430, 1.25);
    await pinch(625, 430, 1.25, "touch");
    assert.deepEqual(await controls(), fixed);
    await page.keyboard.press("Escape");
    assert.equal(await camera(), zoomed);
    assert.deepEqual(await controls(), fixed);
    await pinch(670, 390, 0.8);
    assert.notEqual(await camera(), zoomed);
    assert.deepEqual(await controls(), fixed);
    const beforeTouch = await camera();
    await pinch(670, 390, 1.45, "touch");
    assert.notEqual(await camera(), beforeTouch);
    assert.deepEqual(await controls(), fixed);
    await buttons.nth(3).click();
    console.log("PASS stable board controls during zoom, trackpad gestures and settings");
  } finally {
    await client.detach();
  }
}

async function checkTrackpad(page, x, y) {
  const client = await page.context().newCDPSession(page);
  try {
    // Check the event outcome, independent of which ancestor handles wheel input.
    const blocksWheel = (x, y) => page.evaluate(([x, y]) => {
      const target = document.elementFromPoint(x, y);
      return !target.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true }));
    }, [x, y]);
    const canvasX = Math.round(page.viewportSize().width * 0.75);
    await page.mouse.move(canvasX, y);
    await page.mouse.move(x, y);
    assert.equal(await blocksWheel(x, y), false, "The canvas under the panel must allow native scrolling");
    for (const distance of [-140, 140]) {
      await client.send("Input.synthesizeScrollGesture", {
        x, y, yDistance: distance, speed: 650, gestureSourceType: "mouse", preventFling: true,
      });
      await page.waitForFunction(d => {
        const top = document.querySelector(".geometry-body").scrollTop;
        return d < 0 ? top > 100 : top < 2;
      }, distance);
    }
    await page.mouse.move(canvasX, y);
    assert.equal(await blocksWheel(canvasX, y), true, "Returning to the canvas must restore pan and zoom capture");
    await page.mouse.move(x, y);
  } finally {
    await client.detach();
  }
}

// Exercise native scrolling, including momentum at the ends. Count visual
// transitions instead of assuming a particular refresh rate on CI machines.
export async function checkPanelScroll(page, touch = false) {
  const panel = page.locator(".geometry-body");
  const box = await panel.boundingBox();
  const x = Math.round(box.x + box.width * 0.23);
  const y = Math.round(box.y + box.height / 2);
  const position = () => page.locator(".world-layer").evaluate(el => el.style.transform);
  const waitForScrollEnd = () => page.waitForFunction(() =>
    !document.querySelector(".geometry-body").hasAttribute("data-scrolling"));
  const before = await position();
  await page.mouse.move(x, y);
  await panel.evaluate(el => {
    window.panelTrace = { moves: 0, transitions: 0, max: 0, blocked: false, scrolling: false };
    const stats = window.panelTrace;
    el.addEventListener("transitionrun", event => {
      if (stats.moves && event.target.matches(".geo-tile")) stats.transitions++;
    });
    el.addEventListener("scroll", () => {
      stats.moves++;
      stats.max = Math.max(stats.max, el.scrollTop);
      if (stats.scrolling || !el.hasAttribute("data-scrolling")) return;
      stats.scrolling = true;
      const button = el.querySelector(".geo-tile");
      stats.blocked = button.disabled || getComputedStyle(button).pointerEvents === "none";
    }, { passive: true });
  });
  if (touch) {
    const client = await page.context().newCDPSession(page);
    try {
      const send = (type, dy) => client.send("Input.dispatchTouchEvent", {
        type, touchPoints: type === "touchEnd" ? [] : [{ x, y: y + dy }],
      });
      await send("touchStart", 55);
      for (let i = 1; i <= 8; i++) await send("touchMove", 55 - 15 * i);
      await send("touchEnd", 0);
    } finally {
      await client.detach();
    }
    await page.waitForFunction(() => window.panelTrace.max > 40);
  } else {
    await checkTrackpad(page, x, y);
    const delta = await panel.evaluate(el => Math.ceil((el.scrollHeight - el.clientHeight) / 8));
    const atEdge = d => {
      const el = document.querySelector(".geometry-body");
      return d < 0 ? el.scrollTop < 1 : el.scrollHeight - el.clientHeight - el.scrollTop < 1;
    };
    for (let round = 0; round < 2; round++) {
      for (const direction of [1, -1]) {
        for (let i = 0; i < 10; i++) await page.mouse.wheel(0, direction * delta);
        // Chromium on macOS can settle a few pixels short after a burst of wheel events.
        await waitForScrollEnd();
        if (!await page.evaluate(atEdge, direction)) await page.mouse.wheel(0, direction * delta);
        await page.waitForFunction(atEdge, direction);
      }
    }
  }
  await waitForScrollEnd();
  const stats = await page.evaluate(() => window.panelTrace);
  console.log("Panel scroll", touch ? "touch" : "wheel", stats);
  assert.ok(stats.moves > 1 && stats.max > 40);
  assert.equal(stats.scrolling, true, "Suppress hover only while the list is moving");
  assert.equal(stats.transitions, 0, "Scrolling should not start per-tile animations");
  assert.equal(stats.blocked, false, "Tools must remain clickable even during a fling");
  if (!touch) {
    const first = panel.locator(".geo-tile").first();
    await first.hover();
    assert.ok(await first.evaluate(el =>
      getComputedStyle(el).backgroundColor !== getComputedStyle(el.nextElementSibling).backgroundColor
    ), "Hover feedback must return after scroll");
  }
  assert.equal(await position(), before, "The canvas must not pan or zoom under the panel");
  assert.ok(await page.getByRole("tab", { name: "Построения", selected: true }).isVisible());
}

export async function checkPanels([page, peer]) {
  page.setDefaultTimeout(5500);
  const btn = name => page.getByRole("button", { name, exact:true });
  const click = name => btn(name).click();
  const tab = name => page.getByRole("tab",{name,exact:true}).click();
  const verifyAlignmentSwitch = async () => {
    const panel = page.locator(".geometry-panel");
    const toggle = panel.getByRole("switch", {name: "Ровные фигуры"});
    const wasOn = await toggle.getAttribute("aria-checked") === "true";
    const line = panel.getByRole("button", {name: "Отрезок", exact: true});
    await line.click();
    await page.mouse.click(page.viewportSize().width - 18, 365);
    const restart = panel.getByRole("button", {name: "Начать построение заново"});
    await restart.waitFor();
    const scroll = await panel.locator(".geometry-body").evaluate(async el => {
      // Adding Restart can wrap the tool count and resize the scroll area.
      // Wait for that layout to settle before measuring the alignment switch.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      el.scrollTop = 90;
      return el.scrollTop;
    });
    for (const enabled of [!wasOn, wasOn]) {
      await toggle.click();
      assert.ok(await panel.isVisible(), "Alignment must keep the construction panel open");
      assert.equal(await toggle.getAttribute("aria-checked"), String(enabled));
      assert.equal(await page.getByRole("tab",{name:"Построения"}).getAttribute("aria-selected"), "true");
      assert.equal(await line.getAttribute("aria-pressed"), "true");
      assert.ok(await restart.isVisible(), "First endpoint must survive switching");
      assert.equal(await page.evaluate(() => localStorage.getItem("trilk-auto-shapes")), enabled ? "on" : "off");
      assert.equal(await panel.locator(".geometry-body").evaluate(el => el.scrollTop), scroll);
    }
    await restart.click();
    console.log("PASS alignment on/off preserves the tab, tool, scroll position and first endpoint", page.viewportSize().width);
  };
  const saved = p => p.getByText("Всё сохранено",{exact:true}).waitFor();
  const count = (p,selector,n) => p.waitForFunction(([s,n])=>document.querySelectorAll(s).length===n,[selector,n],{timeout:5500});
  await Promise.all([page,peer].map(saved));
  await checkZoomControls(page);
  const bucket="Заливка (B)";
  await click(bucket);
  await click("Непрозрачность 50%");
  await click("Цвет заливки #ef7d64");
  await click(bucket);
  assert.equal(await btn(bucket).getAttribute("aria-pressed"),"true");
  await count(page,".fill-options",0);
  await click(bucket);
  await count(page,".fill-options",1);
  assert.equal(await btn("Непрозрачность 50%").getAttribute("aria-pressed"),"true");
  assert.equal(await btn("Цвет заливки #ef7d64").getAttribute("aria-pressed"),"true");
  await click(bucket);
  console.log("PASS repeat fill toggles panel and retains settings");
  await page.keyboard.press("g");
  const tabs = page.getByRole("tab");
  assert.deepEqual(await tabs.allTextContents(), ["Фигуры","Построения"]);
  await tab("Построения");
  await checkPanelScroll(page);
  await verifyAlignmentSwitch();
  assert.equal(await tabs.nth(1).getAttribute("aria-selected"), "true");
  assert.equal(await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].some(f=>f.family.includes("Golos Text") && f.status==="loaded");
  }),true);
  await click("Свернуть геометрию");
  await page.keyboard.press("v");
  await click("Справка");
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await peer.reload();
  await saved(peer);
  const exported = peer.waitForEvent("download");
  await peer.getByRole("button",{name:"Меню доски"}).click();
  await peer.getByRole("button",{name:"Экспортировать PNG"}).click();
  assert.ok((await exported).suggestedFilename().endsWith(".png"));
  await page.setViewportSize({width:390,height:790});
  await click("Геометрия (G)");
  assert.deepEqual(await tabs.allTextContents(), ["Фигуры","Построения"]);
  await tab("Построения");
  await checkPanelScroll(page, true);
  await verifyAlignmentSwitch();
  assert.ok(await page.locator(".geometry-panel").evaluate(p=>p.scrollWidth<=p.clientWidth));
  console.log("PASS geometry tabs, font, mobile and export");
}
