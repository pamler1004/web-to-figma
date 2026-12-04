const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(require.resolve("../runner.js"), "utf8");

function makePage({ height = 3600, grows = false, scrollY = 0, inner = false } = {}) {
  const scrollingElement = { scrollHeight: height };
  const scrolls = [];
  const window = {
    innerHeight: 800,
    scrollY,
    scrollX: 0,
    scrollTo({ top, left }) {
      this.scrollY = Math.max(0, Math.min(top, scrollingElement.scrollHeight - this.innerHeight));
      this.scrollX = left;
      scrolls.push(this.scrollY);
      if (grows && this.scrollY > 0) scrollingElement.scrollHeight += 800;
    },
  };
  const innerScrolls = [];
  const sidebar = { clientHeight: 800, clientWidth: 220, scrollHeight: 10000, overflowY: "auto" };
  const feed = {
    clientHeight: 600,
    clientWidth: 620,
    clientTop: 2,
    scrollHeight: 2200,
    scrollTop: 70,
    scrollLeft: 0,
    overflowY: "auto",
    getBoundingClientRect: () => ({ top: 100 }),
    scrollTo({ top, left }) {
      this.scrollTop = top;
      this.scrollLeft = left;
      innerScrolls.push(top);
      if (grows && top > 0) this.scrollHeight += 500;
    },
  };
  const document = {
    scrollingElement,
    ...(inner && {
      elementFromPoint: (x, y) => x < 250 ? sidebar : y < 100 || y > 700 ? null : feed,
    }),
  };
  window.innerWidth = 1000;
  window.getComputedStyle = (element) => ({ overflowY: element.overflowY || "visible" });
  let serialized;
  const context = vm.createContext({ window, document, setTimeout, clearTimeout });
  context.window.webToFigmaEngine = {
    async serialize(target, options) {
      serialized = { target, options, scrollY: window.scrollY, innerScrollTop: feed.scrollTop };
      return "capture";
    },
  };
  vm.runInContext(source, context);
  return {
    runner: window.webToFigmaRunner,
    window,
    document,
    scrolls,
    feed,
    innerScrolls,
    get serialized() { return serialized; },
  };
}

test("pause holds the scroll position, then stop captures the portion reached", async () => {
  const page = makePage({ grows: true, scrollY: 100 });
  const control = page.runner.createScrollControl();
  const job = page.runner.capturePage(control);
  control.pause();
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepEqual(page.scrolls, [0]);

  control.stop();
  assert.equal(await job, "capture");
  assert.equal(page.serialized.options.limitHeight, 800);
  assert.equal(page.serialized.scrollY, 0);
  assert.equal(page.window.scrollY, 100);
});

test("short pages skip scroll delays and preserve the full capture", async () => {
  const page = makePage({ height: 800 });
  const control = page.runner.createScrollControl();
  await page.runner.capturePage(control);
  assert.equal(page.serialized.options.limitHeight, undefined);
  assert.deepEqual(page.scrolls, []);
});

test("full-page dimensions use document height instead of viewport height", () => {
  const { runner } = makePage();
  const root = { rect: { y: 0, height: 3600, cssHeight: 3600 }, styles: {} };
  const result = { root, documentRect: { height: 3600 }, viewportRect: { height: 800 } };
  runner.sizeCapture(result, true);
  assert.equal(result.viewportRect.height, 3600);
  assert.equal(result.root.rect.height, 3600);
});

test("a stopped page uses the reached height for the frame and document wrappers", () => {
  const { runner } = makePage();
  const body = { tag: "BODY", rect: { y: 8, height: 3584, cssHeight: 3584 }, styles: {}, childNodes: [] };
  const root = { rect: { y: 0, height: 3600, cssHeight: 3600 }, styles: {}, childNodes: [body] };
  const result = { root, documentRect: { height: 3600 }, viewportRect: { height: 800 } };
  runner.sizeCapture(result, true, 1440);
  assert.equal(result.viewportRect.height, 1440);
  assert.equal(result.documentRect.height, 1440);
  assert.equal(root.rect.height, 1440);
  assert.equal(body.rect.height, 1432);
});

test("an element uses its own bounds even when its internal content scrolls", () => {
  const { runner } = makePage();
  const result = {
    root: { rect: { height: 250 }, styles: {}, childNodes: [] },
    documentRect: { height: 1000 },
    viewportRect: { height: 250 },
  };
  runner.sizeCapture(result, false);
  assert.equal(result.documentRect.height, 250);
  assert.equal(result.viewportRect.height, 250);
});

test("an endlessly growing feed stops automatically at the scroll budget", async () => {
  const page = makePage({ grows: true });
  await page.runner.capturePage({ mode: "running", wait: async () => {} });
  assert.equal(page.serialized.options.limitHeight, 24 * 640 + 800);
  assert.equal(page.scrolls.length, 26);
});

test("a very tall finite page does not silently lose content past the scroll budget", async () => {
  const page = makePage({ height: 30000 });
  await page.runner.capturePage({ mode: "running", wait: async () => {} });
  assert.equal(page.serialized.options.limitHeight, undefined);
  assert.equal(page.scrolls.length, 26);
});

test("a short document fits rendered content and clips descendants of a scrollable element", () => {
  const { runner } = makePage();
  const root = {
    rect: { y: 0, height: 300, cssHeight: 300 },
    styles: {},
    childNodes: [{
      rect: { y: 0, height: 300 },
      styles: { overflowY: "auto" },
      childNodes: [{ rect: { y: 0, height: 600 } }],
    }, { rect: { y: 375, height: 25 } }],
  };
  const result = { root, documentRect: { height: 800 }, viewportRect: { height: 800 } };
  runner.sizeCapture(result, true);
  assert.equal(result.documentRect.height, 400);
  assert.equal(result.viewportRect.height, 400);
  assert.equal(root.rect.height, 400);
});

test("stopping a paused nested capture exports the initial viewport and restores the feed", async () => {
  const page = makePage({ height: 800, inner: true, grows: true });
  const control = page.runner.createScrollControl();
  const job = page.runner.capturePage(control);
  control.pause();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(page.innerScrolls, [0]);

  control.stop();
  assert.equal(await job, "capture");
  assert.equal(page.serialized.target, page.feed);
  assert.equal(page.serialized.innerScrollTop, 0);
  assert.equal(page.serialized.options.limitHeight, 702);
  assert.equal(page.feed.scrollTop, 70);
  assert.deepEqual(page.scrolls, []);

  const result = {
    root: { rect: { y: 100, height: 604, cssHeight: 604 }, styles: { overflowY: "auto", height: "604px" } },
    viewportRect: { height: 604, width: 620 },
    documentRect: { height: 2700, width: 620 },
  };
  page.serialized.options.transform(result);
  assert.equal(result.viewportRect.height, 604);
  assert.equal(result.documentRect.height, 604);
  assert.equal(result.root.rect.height, 604);
});

test("small document overflow does not take priority over the main scroll area", async () => {
  const page = makePage({ height: 820, inner: true });
  await page.runner.capturePage({ mode: "running", wait: async () => {} });
  assert.equal(page.serialized.target, page.feed);
  assert.equal(Math.max(...page.innerScrolls), 1600);
  assert.deepEqual(page.scrolls, []);
});

test("explicit scroll area is used even when the document can also scroll", async () => {
  const page = makePage({ height: 3600, inner: true, scrollY: 180 });
  await page.runner.capturePage({ mode: "running", wait: async () => {} }, undefined, { area: page.feed });
  assert.equal(page.serialized.target, page.feed);
  assert.equal(Math.max(...page.innerScrolls), 1600);
  assert.equal(page.feed.scrollTop, 70);
  assert.equal(page.window.scrollY, 180);
  assert.deepEqual(page.scrolls, []);
});

test("canceling a scroll capture restores the position without exporting", async () => {
  const page = makePage({ height: 800, inner: true });
  const control = page.runner.createScrollControl();
  const job = page.runner.capturePage(control, undefined, { area: page.feed });
  control.cancel();
  await assert.rejects(job, { name: "AbortError" });
  assert.equal(page.feed.scrollTop, 70);
  assert.equal(page.serialized, undefined);
});

test("capture screen uses viewport coordinates and preserves the current scroll", async () => {
  const page = makePage({ scrollY: 1300 });
  await page.runner.captureScreen();
  const { options, scrollY } = page.serialized;
  assert.equal(scrollY, 1300);
  assert.deepEqual({ ...options.bounds }, { left: 0, top: 0, right: 1000, bottom: 800 });

  const body = { tag: "BODY", rect: { x: 8, y: -1292, width: 984, height: 3584 }, styles: {} };
  const root = { rect: { x: 0, y: -1300, width: 1000, height: 3600 }, styles: {}, childNodes: [body] };
  const result = { root, viewportRect: {}, documentRect: {} };
  options.transform(result);
  assert.equal(result.viewportRect.height, 800);
  assert.equal(result.documentRect.width, 1000);
  assert.equal(root.rect.y, 0);
  assert.equal(body.rect.y, 0);
  assert.equal(body.rect.height, 800);
  assert.deepEqual(page.scrolls, []);
});

test("current screen adds visible iframe layers at the frame's scaled position", async () => {
  const page = makePage();
  const layer = { id: "content", rect: { x: 5, y: 10, width: 30, height: 20 }, placeholderUrl: "rasterized:0" };
  const child = {
    root: layer,
    assets: new Map([["rasterized:0", { blob: {}, url: "rasterized:0" }]]),
    fonts: {},
  };
  const iframe = {
    clientWidth: 100, clientHeight: 100, offsetWidth: 100, offsetHeight: 100,
    clientLeft: 0, clientTop: 0,
    getBoundingClientRect: () => ({ left: 930, top: 120, width: 200, height: 200 }),
    contentDocument: { defaultView: { webToFigmaRunner: {
      async collectScreen(bounds) {
        assert.deepEqual({ ...bounds }, { left: 0, top: 0, right: 35, bottom: 100 });
        return child;
      },
    } } },
  };
  const frameNode = { id: "embed", tag: "IFRAME", styles: {}, childNodes: [] };
  const existingAsset = { blob: {}, url: "rasterized:0" };
  const result = {
    root: { id: "root", rect: {}, styles: {}, childNodes: [frameNode] },
    viewportRect: {}, documentRect: {}, fonts: {},
    assets: new Map([["rasterized:0", existingAsset]]),
  };
  page.document.querySelectorAll = () => [iframe];
  page.window.getComputedStyle = () => ({ visibility: "visible" });
  page.window.webToFigmaEngine.getCapturedNodeId = (element) => element === iframe && frameNode.id;
  await page.runner.captureScreen();
  page.serialized.options.transform(result);
  assert.equal(frameNode.tag, "DIV");
  assert.equal(frameNode.styles.overflowY, "hidden");
  assert.deepEqual(frameNode.childNodes[0].rect, { x: 940, y: 140, width: 60, height: 40 });
  assert.equal(result.assets.get("rasterized:0"), existingAsset);
  assert.ok(result.assets.has(frameNode.childNodes[0].placeholderUrl));
  assert.equal(result.assets.size, 2);
});

test("whole-page capture scrolls the inner feed and expands it inside the exported shell", async () => {
  const page = makePage({ height: 800, inner: true });
  await page.runner.capturePage({ mode: "running", wait: async () => {} }, undefined, { area: null });
  assert.notEqual(page.serialized.target, page.feed);
  assert.equal(Math.max(...page.innerScrolls), 1600);
  assert.equal(page.feed.scrollTop, 70);
  assert.deepEqual(page.scrolls, []);
  assert.equal(page.serialized.options.expandedArea, page.feed);

  const node = (id, y, height, childNodes = []) => ({
    id, rect: { y, height, cssHeight: height }, styles: {}, childNodes,
  });
  const header = node("header", 0, 100);
  const sidebar = node("sidebar", 100, 700);
  const feed = node("feed", 100, 604);
  const body = node("body", 0, 800, [header, sidebar, feed]);
  const result = {
    root: node("html", 0, 800, [body]),
    documentRect: { height: 800 },
    viewportRect: { height: 800 },
  };
  page.serialized.options.transform(result, "feed");
  assert.equal(feed.rect.height, 2204);
  assert.equal(result.viewportRect.height, 2304);
  assert.equal(body.rect.height, 2304);
  assert.equal(header.rect.height, 100);
  assert.equal(sidebar.rect.height, 700);
});

test("visible pending images delay movement while later segments can continue", async () => {
  const page = makePage({ height: 1600 });
  const image = {
    localName: "img",
    complete: false,
    getBoundingClientRect: () => ({ left: 10, top: 30, right: 70, bottom: 80 }),
  };
  page.document.querySelectorAll = () => [image];
  const positionsWhileWaiting = [];
  const control = {
    mode: "running",
    async wait() {
      positionsWhileWaiting.push(page.window.scrollY);
      if (positionsWhileWaiting.length === 2) image.complete = true;
    },
  };

  await page.runner.capturePage(control);
  assert.deepEqual(positionsWhileWaiting.slice(0, 2), [0, 0]);
  assert.ok(positionsWhileWaiting.some((position) => position > 0));
});
