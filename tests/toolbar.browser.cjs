// Install Playwright and its Chromium browser, then run: node --test tests/toolbar.browser.cjs
const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const path = require("node:path");
const test = require("node:test");
const { setTimeout: delay } = require("node:timers/promises");
const { chromium } = require("playwright");

const framePage = `<!doctype html><style>body { margin: 0 }</style>
  <button style="width: 100vw; height: 100vh">Frame control</button>
  <script>
    window.input = [];
    for (const type of ["pointermove", "pointerup", "mouseup", "click"]) {
      document.addEventListener(type, (event) => window.input.push([type, event.buttons, event.clientX, event.clientY]));
    }
  </script>`;

async function serve(html) {
  const server = createServer((request, response) => {
    response.setHeader("Content-Type", "text/html");
    response.end(typeof html === "function" ? html(request.url) : html);
  });
  await new Promise((resolve) => server.listen(0, resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function waitFor(check) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await check();
    if (result) return result;
    await delay(50);
  }
  assert.fail("Expected browser state did not appear");
}

test("installed extension drags within the viewport without interfering with controls or frames",
  { timeout: 45000 }, async (t) => {
    const cross = await serve(framePage);
    const fixture = await serve((url) => url === "/frame" ? framePage : `<!doctype html>
      <style>
        body { margin: 0; background: #f4f6fa; font: 16px sans-serif }
        main { position: absolute; left: 450px; top: 80px; padding: 16px; background: #dfeaff }
        iframe { position: absolute; top: 230px; width: 240px; height: 190px; border: 0 }
        #same { left: 100px } #cross { left: 380px }
        #under { position: absolute; left: 50px; top: 475px }
      </style>
      <main id="sample"><strong>Capture sample</strong><p>Editable layers</p></main>
      <iframe id="same" title="Same-origin frame" src="/frame"></iframe>
      <iframe id="cross" title="Cross-origin frame" src="${cross.url.replace("127.0.0.1", "localhost")}/frame"></iframe>
      <button id="under">Page control</button>
      <script>
        window.input = [];
        for (const type of ["pointermove", "pointerup", "mouseup", "click"]) {
          document.addEventListener(type, (event) => window.input.push([type, event.target.id]));
        }
      </script>`);
    t.after(async () => { await Promise.all([fixture.close(), cross.close()]); });

    const extensionPath = path.resolve(__dirname, "..");
    const browser = await chromium.launchPersistentContext("", {
      channel: "chromium",
      executablePath: process.env.TOOLBAR_CHROMIUM,
      headless: !process.env.TOOLBAR_HEADED,
      viewport: { width: 1000, height: 750 },
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    });
    t.after(() => browser.close());
    const worker = browser.serviceWorkers()[0] || await browser.waitForEvent("serviceworker");
    const page = browser.pages()[0];
    await page.goto(fixture.url);
    const tabId = await worker.evaluate(async (url) => {
      return (await chrome.tabs.query({})).find((tab) => tab.url === url).id;
    }, page.url());
    const popup = await browser.newPage();
    await popup.goto(new URL("/popup.html", worker.url()).href);

    async function openPanel() {
      await page.bringToFront();
      await worker.evaluate((tabId) => chrome.tabs.update(tabId, { active: true }), tabId);
      assert.equal(await worker.evaluate(async () => {
        return (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
      }), tabId);
      assert.deepEqual(await popup.evaluate(() => chrome.runtime.sendMessage({ type: "FIGMA_CAPTURE_START" })),
        { ok: true });
    }

    const cdp = await browser.newCDPSession(page);
    t.diagnostic((await cdp.send("Browser.getVersion")).product);
    async function inspect(selector = "section") {
      const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
      const { nodeId } = await cdp.send("DOM.querySelector", {
        nodeId: root.nodeId, selector: "#__web_to_figma_panel__",
      });
      if (!nodeId) return null;
      const { node: host } = await cdp.send("DOM.describeNode", { nodeId, pierce: true });
      const { object } = await cdp.send("DOM.resolveNode", {
        backendNodeId: host.shadowRoots[0].backendNodeId, objectGroup: "panel-inspection",
      });
      try {
        const { result, exceptionDetails } = await cdp.send("Runtime.callFunctionOn", {
          objectId: object.objectId,
          arguments: [{ value: selector }],
          returnByValue: true,
          functionDeclaration: `function (selector) {
            const node = this.querySelector(selector);
            const { left, top, right, bottom, width, height } = node.getBoundingClientRect();
            return {
              left, top, right, bottom, width, height, hidden: this.host.hidden,
              viewportWidth: innerWidth, viewportHeight: innerHeight,
              text: node.textContent, cursor: getComputedStyle(node).cursor,
              userSelect: getComputedStyle(node).userSelect, checked: node.checked, open: node.open,
              shielding: getComputedStyle(this.querySelector(".drag-shield")).display !== "none",
            };
          }`,
        });
        assert.equal(exceptionDetails, undefined);
        return result.value;
      } finally {
        await cdp.send("Runtime.releaseObjectGroup", { objectGroup: "panel-inspection" });
      }
    }

    async function click(selector) {
      const { left, top, width, height } = await inspect(selector);
      await page.mouse.click(left + width / 2, top + height / 2);
    }

    async function startDrag() {
      const handle = await inspect(".title");
      assert.equal(handle.cursor, "grab");
      await page.mouse.move(handle.left + 24, handle.top + 16);
      await page.mouse.down();
      const active = await inspect(".title");
      assert.equal(active.cursor, "grabbing");
      assert.equal(active.userSelect, "none");
      assert.equal(active.shielding, true);
    }

    function position({ left, top }) {
      return [left, top];
    }

    function inViewport(rect) {
      return rect.left >= 0 && rect.top >= 0
        && rect.right <= rect.viewportWidth && rect.bottom <= rect.viewportHeight;
    }

    await openPanel();
    await page.locator("#__web_to_figma_panel__").waitFor({ state: "attached", timeout: 5000 });
    const initial = await inspect();
    assert.ok(initial);
    const same = page.frames().find((frame) => frame.url() === `${fixture.url}/frame`);
    const other = page.frames().find((frame) => frame.url().includes("localhost"));
    assert.equal(await page.locator("#cross").evaluate((iframe) => iframe.contentDocument), null);
    await startDrag();
    await page.evaluate(() => { window.input = []; });
    await other.evaluate(() => { window.input = []; });
    await same.evaluate(() => { window.input = []; });
    // Both frames are crossed while the pointer is down, then released over the page control.
    await page.mouse.move(470, 310, { steps: 12 });
    assert.deepEqual(position(await inspect()), [445, 293]);
    await page.mouse.move(200, 310, { steps: 12 });
    assert.deepEqual(position(await inspect()), [175, 293]);
    await page.mouse.move(65, 485, { steps: 12 });
    await page.mouse.up();
    const moved = await inspect();
    assert.deepEqual(position(moved), [40, 468]);
    assert.notDeepEqual(position(initial), position(moved));
    assert.equal(moved.shielding, false);
    assert.deepEqual(await same.evaluate(() => window.input), []);
    assert.deepEqual(await other.evaluate(() => window.input), []);
    assert.deepEqual(await page.evaluate(() => window.input), []);

    // Releasing over a frame must leave it usable without sending it a drag click.
    await startDrag();
    await page.mouse.move(470, 310, { steps: 8 });
    await page.mouse.up();
    assert.equal((await inspect()).shielding, false);
    assert.deepEqual(await other.evaluate(() => window.input), []);
    await other.getByRole("button").click({ position: { x: 20, y: 20 } });
    assert.ok((await other.evaluate(() => window.input)).some(([type]) => type === "click"));

    await startDrag();
    await page.mouse.move(-25, -25);
    await page.mouse.up();
    assert.deepEqual(position(await inspect()), [0, 0]);

    await startDrag();
    await page.mouse.move(1200, 950, { steps: 8 });
    await page.mouse.up();
    const edge = await inspect();
    assert.ok(inViewport(edge));
    assert.equal(edge.right, edge.viewportWidth);
    assert.equal(edge.bottom, edge.viewportHeight);
    await click("summary");
    assert.equal((await inspect(".image-settings")).open, true);
    const expanded = await waitFor(async () => {
      const rect = await inspect();
      return rect.top < edge.top && inViewport(rect) && rect;
    });
    await click("#figmaProxyToggle");
    assert.equal((await inspect("#figmaProxyToggle")).checked, true);
    await waitFor(async () => {
      const rect = await inspect();
      return rect.height > expanded.height && inViewport(rect);
    });
    await click("summary");
    assert.equal((await inspect(".image-settings")).open, false);
    const collapsed = await waitFor(async () => {
      const rect = await inspect();
      return rect.height < expanded.height && inViewport(rect) && rect;
    });
    assert.equal(collapsed.left, expanded.left);

    await page.setViewportSize({ width: 750, height: 565 });
    const resized = await waitFor(async () => {
      const rect = await inspect();
      return rect.viewportWidth === 750 && rect.viewportHeight === 565 && inViewport(rect) && rect;
    });
    t.diagnostic(`Drag position ${position(moved)}, edge ${edge.right}×${edge.bottom}, `
      + `expanded top ${expanded.top}, resized bottom-right ${resized.right}×${resized.bottom}`);

    // Move away from the edges so transient capture content has room to grow.
    await startDrag();
    await page.mouse.move(96, 40, { steps: 10 });
    await page.mouse.up();
    const saved = position(await inspect());
    await click("#figmaSelectBtn");
    await waitFor(async () => (await inspect()).hidden);
    await page.keyboard.press("Escape");
    await waitFor(async () => !(await inspect()).hidden);
    assert.deepEqual(position(await inspect()), saved);

    await click("#figmaSelectBtn");
    await waitFor(async () => (await inspect()).hidden);
    await page.locator("#sample strong").click();
    const elementResult = await waitFor(async () => {
      const result = await inspect(".tray");
      return /1 · 元素/.test(result.text) && result;
    });
    assert.match(elementResult.text, /1 · 元素/);
    await waitFor(async () => (await inspect(".status")).text.includes("已复制。"));
    assert.deepEqual(position(await inspect()), saved);

    await click("#figmaScreenBtn");
    const screenResult = await waitFor(async () => {
      const result = await inspect(".tray");
      return /2 · 当前屏/.test(result.text) && result;
    });
    assert.match(screenResult.text, /2 · 当前屏/);
    await waitFor(async () => (await inspect(".status")).text.includes("已复制。"));
    assert.deepEqual(position(await inspect()), saved);

    await click("#figmaCaptureBtn");
    await page.keyboard.press("Enter");
    await click("#figmaStartScroll");
    const scrollResult = await waitFor(async () => {
      const result = await inspect(".tray");
      return /3 · 整页/.test(result.text) && result;
    });
    assert.match(scrollResult.text, /3 · 整页/);
    await waitFor(async () => (await inspect(".status")).text.includes("已复制。"));
    assert.deepEqual(position(await inspect()), saved);

    if (process.env.TOOLBAR_SCREENSHOT) await page.screenshot({ path: process.env.TOOLBAR_SCREENSHOT });
    await click(".close");
    await waitFor(async () => await inspect() === null);
    await openPanel();
    assert.deepEqual(position(await inspect()), saved);
    t.diagnostic(`Capture history ${scrollResult.text}; reopened at ${saved}`);
  });
