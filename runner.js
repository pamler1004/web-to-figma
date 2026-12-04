(() => {
  const MAX_SCROLL_STEPS = 24;
  const SCROLL_DELAY_MS = 420;
  const MEDIA_POLL_MS = 150;
  const MAX_MEDIA_POLLS = 6;
  const BOTTOM_DELAY_MS = 1600;
  const MAX_BOTTOM_CHECKS = 4;
  const ASSET_READY_TIMEOUT_MS = 2000;
  const SCROLL_ASSET_READY_TIMEOUT_MS = 4500;

  function canScrollVertically(element) {
    return element.clientHeight > 0
      && element.scrollHeight - element.clientHeight > 1
      && /^(auto|scroll|overlay)$/.test(window.getComputedStyle(element).overflowY);
  }

  function scrollAreaFor(element) {
    const root = document.scrollingElement || document.documentElement;
    while (element && element !== root && element !== document.body) {
      if (canScrollVertically(element)) return element;
      element = element.parentElement || element.getRootNode?.().host;
    }
    return null;
  }

  function findScrollArea() {
    const root = document.scrollingElement || document.documentElement;
    const rootOverflow = window.getComputedStyle(root).overflowY;
    const pageOverflow = rootOverflow === "visible" && document.body
      ? window.getComputedStyle(document.body).overflowY
      : rootOverflow;
    const rootTravel = /^(hidden|clip)$/.test(pageOverflow)
      ? 0
      : Math.max(0, root.scrollHeight - window.innerHeight);
    if (rootTravel >= window.innerHeight * 0.5) return null;

    // Sample the visible page instead of querying styles for every descendant.
    const hits = new Map();
    const scrollable = new Map();
    for (const x of [0.18, 0.36, 0.5, 0.64, 0.82]) {
      for (const y of [0.25, 0.5, 0.75]) {
        const left = window.innerWidth * x;
        const top = window.innerHeight * y;
        let element = document.elementFromPoint?.(left, top);
        while (element?.shadowRoot) {
          const child = element.shadowRoot.elementFromPoint(left, top);
          if (!child || child === element) break;
          element = child;
        }
        while (element && element !== root) {
          if (!scrollable.has(element)) {
            scrollable.set(element, element.clientHeight >= window.innerHeight * 0.45
              && element.clientWidth >= window.innerWidth * 0.3
              && element.scrollHeight - element.clientHeight > rootTravel
              && canScrollVertically(element));
          }
          if (scrollable.get(element)) {
            hits.set(element, (hits.get(element) || 0) + (x === 0.5 ? 2 : 1));
            break;
          }
          element = element.parentElement || element.getRootNode?.().host;
        }
      }
    }

    let area = null;
    let mostHits = 2;
    for (const [element, count] of hits) {
      if (count > mostHits) {
        area = element;
        mostHits = count;
      }
    }
    return area;
  }

  function createScroller(area) {
    const element = area || document.scrollingElement || document.documentElement;
    return {
      area,
      get height() { return element.scrollHeight; },
      get viewportHeight() { return area ? area.clientHeight : window.innerHeight; },
      get top() { return area ? area.scrollTop : window.scrollY; },
      get left() { return area ? area.scrollLeft : window.scrollX; },
      move(top, left = 0) {
        (area || window).scrollTo({ top, left, behavior: "instant" });
      },
    };
  }

  function createScrollControl() {
    let mode = "running";
    let wake;
    function setMode(next) {
      if (mode === "stopped" || mode === "canceled") return;
      mode = next;
      wake?.();
    }
    return {
      get mode() { return mode; },
      pause: () => setMode("paused"),
      resume: () => setMode("running"),
      stop: () => setMode("stopped"),
      cancel: () => setMode("canceled"),
      wait(ms) {
        return new Promise((resolve) => {
          const timer = ms === undefined ? undefined : setTimeout(() => wake(), ms);
          wake = () => {
            clearTimeout(timer);
            wake = undefined;
            resolve();
          };
        });
      },
    };
  }

  function checkCanceled(control) {
    if (control.mode !== "canceled") return;
    const error = new Error("已取消采集");
    error.name = "AbortError";
    throw error;
  }

  async function waitAtScrollPosition(control, scroller) {
    await control.wait(SCROLL_DELAY_MS);
    if (control.mode !== "running") return;

    const root = scroller.area || document;
    const bounds = visibleBounds(scroller.area);
    if (!bounds) return;
    for (let attempt = 0; attempt < MAX_MEDIA_POLLS && control.mode === "running"; attempt++) {
      const pending = Array.from(root.querySelectorAll?.("img,video") ?? []).some((media) => {
        const loading = media.localName === "img"
          ? !media.complete
          : !media.poster && media.networkState === 2 && media.readyState < 2;
        return loading && intersect(bounds, media.getBoundingClientRect());
      });
      if (!pending) return;
      await control.wait(MEDIA_POLL_MS);
    }
  }

  async function preparePage(control, scroller, onProgress) {
    checkCanceled(control);
    const initialHeight = scroller.height;
    if (initialHeight <= scroller.viewportHeight) return;

    scroller.move(0);
    onProgress?.(scroller.viewportHeight, false);
    await waitAtScrollPosition(control, scroller);
    let reached = 0;
    let steps = 0;
    let settledHeight;
    let bottomChecks = 0;
    let hasGrown = false;
    while (true) {
      checkCanceled(control);
      const height = scroller.height;
      hasGrown ||= height > initialHeight;
      reached = Math.max(reached, Math.ceil(scroller.top + scroller.viewportHeight));
      if (control.mode === "stopped") return Math.min(height, reached);
      if (control.mode === "paused") {
        await control.wait();
        continue;
      }

      const bottom = Math.max(0, height - scroller.viewportHeight);
      onProgress?.(Math.min(height, reached), scroller.top >= bottom - 1);
      if (scroller.top >= bottom - 1) {
        if (settledHeight === height) return;
        if (bottomChecks >= MAX_BOTTOM_CHECKS) return Math.min(height, reached);
        bottomChecks++;
        settledHeight = height;
        await control.wait(BOTTOM_DELAY_MS);
        continue;
      }
      if (steps >= MAX_SCROLL_STEPS) return hasGrown ? Math.min(height, reached) : undefined;

      const step = Math.max(1, Math.floor(scroller.viewportHeight * 0.8));
      scroller.move(Math.min(bottom, scroller.top + step));
      steps++;
      await waitAtScrollPosition(control, scroller);
    }
  }

  function resizeNodeHeight(node, height, clip) {
    const { rect, styles } = node;
    const delta = height - rect.height;
    rect.height = height;
    if (Number.isFinite(rect.cssHeight)) rect.cssHeight = Math.max(0, rect.cssHeight + delta);
    if (/^-?[\d.]+px$/.test(styles.height)) {
      styles.height = `${Math.max(0, parseFloat(styles.height) + delta)}px`;
    }
    if (clip) styles.overflowY = "hidden";
  }

  function contentBottom(node, limit) {
    const { rect, styles, childNodes } = node;
    let bottom = Math.min(limit, rect.y + rect.height);
    const childLimit = styles?.overflowY && styles.overflowY !== "visible" ? bottom : limit;
    for (const child of childNodes ?? []) {
      bottom = Math.max(bottom, contentBottom(child, childLimit));
    }
    return bottom;
  }

  function sizeCapture(result, isPage, limitHeight) {
    const { root, documentRect, viewportRect } = result;
    if (!isPage) {
      documentRect.width = viewportRect.width;
      documentRect.height = viewportRect.height;
      return;
    }

    const documentHeight = documentRect.height;
    const contentHeight = documentHeight === viewportRect.height
      ? Math.ceil(contentBottom(root, documentHeight)) || documentHeight
      : documentHeight;
    const height = Math.min(contentHeight, limitHeight ?? contentHeight);
    const clipped = height < contentHeight;
    documentRect.height = height;
    viewportRect.height = height;
    resizeNodeHeight(root, Math.max(0, height - root.rect.y), clipped);

    if (clipped) {
      const body = root.childNodes?.find((node) => node.tag === "BODY");
      if (body && body.rect.y + body.rect.height > height) {
        resizeNodeHeight(body, Math.max(0, height - body.rect.y), false);
      }
    }
  }

  async function waitForAssetsReady(images, limitHeight, bounds, timeout = ASSET_READY_TIMEOUT_MS) {
    const pending = images.filter((image) => !image.closest("[data-h2d-ignore='true']")
      && !image.complete
      && (limitHeight === undefined || image.getBoundingClientRect().top < limitHeight)
      && (!bounds || intersect(bounds, image.getBoundingClientRect())));
    const lazy = pending.filter((image) => !image.complete && image.loading === "lazy");
    for (const image of lazy) image.loading = "eager";

    let timer;
    try {
      const ready = [document.fonts?.ready];
      for (const image of pending) {
        if (!image.complete) ready.push(image.decode());
      }
      await Promise.race([
        Promise.allSettled(ready),
        new Promise((resolve) => { timer = setTimeout(resolve, timeout); }),
      ]);
    } finally {
      clearTimeout(timer);
      for (const image of lazy) {
        if (image.loading === "eager") image.loading = "lazy";
      }
    }
  }

  function expandScrollNode(node, area, contentHeight) {
    const height = node.rect.height + Math.max(0, contentHeight - area.clientHeight);
    resizeNodeHeight(node, height, false);
    delete node.styles.maxHeight;
    node.styles.overflowY = contentHeight < area.scrollHeight ? "hidden" : "visible";
  }

  function sizeScrollArea(result, area, limitHeight) {
    const { root, documentRect, viewportRect } = result;
    const contentHeight = Math.min(documentRect.height, limitHeight ?? documentRect.height);
    expandScrollNode(root, area, contentHeight);
    documentRect.width = viewportRect.width;
    documentRect.height = viewportRect.height = root.rect.height;
  }

  function expandPageScrollArea(node, area, areaId, contentHeight) {
    if (node.id === areaId) {
      expandScrollNode(node, area, contentHeight);
      return node.rect.y + node.rect.height;
    }
    for (const child of node.childNodes ?? []) {
      const bottom = expandPageScrollArea(child, area, areaId, contentHeight);
      if (bottom === undefined) continue;
      if (bottom > node.rect.y + node.rect.height) {
        resizeNodeHeight(node, bottom - node.rect.y, false);
        delete node.styles.maxHeight;
      }
      return bottom;
    }
  }

  function sizePageWithScrollArea(result, area, areaId, limitHeight) {
    const contentHeight = Math.min(area.scrollHeight, limitHeight ?? area.scrollHeight);
    const bottom = areaId && expandPageScrollArea(result.root, area, areaId, contentHeight);
    if (!Number.isFinite(bottom)) throw new Error("主滚动区已变化，请重新选择后再采集。");
    const height = Math.ceil(Math.max(result.viewportRect.height, result.documentRect.height, bottom));
    resizeNodeHeight(result.root, Math.max(0, height - result.root.rect.y), true);
    result.viewportRect.height = result.documentRect.height = height;
  }

  function viewportBounds() {
    return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  }

  function intersect(a, b) {
    const left = Math.max(a.left, b.left);
    const top = Math.max(a.top, b.top);
    const right = Math.min(a.right, b.right);
    const bottom = Math.min(a.bottom, b.bottom);
    return right > left && bottom > top ? { left, top, right, bottom } : null;
  }

  function visibleBounds(element, rect = element?.getBoundingClientRect()) {
    const viewport = viewportBounds();
    return rect ? intersect(viewport, rect) : viewport;
  }

  function sizeViewportCapture(result, bounds) {
    const { root } = result;
    const width = bounds.right;
    const height = bounds.bottom;
    const size = { x: 0, y: 0, width, height };
    Object.assign(result.viewportRect, size);
    Object.assign(result.documentRect, size);
    resizeNodeHeight(root, height, true);
    Object.assign(root.rect, size, { cssWidth: width });
    root.styles.overflowX = "hidden";

    const body = root.childNodes?.find((node) => node.tag === "BODY");
    if (body) {
      const { x, y, width: bodyWidth, height: bodyHeight } = body.rect;
      const area = intersect(bounds, { left: x, top: y, right: x + bodyWidth, bottom: y + bodyHeight });
      if (area) {
        resizeNodeHeight(body, area.bottom - area.top, false);
        Object.assign(body.rect, { x: area.left, y: area.top, width: area.right - area.left });
      }
    }
  }

  async function capturePage(control, onSerialize = () => {}, {
    area = findScrollArea(), onProgress, onPreview,
  } = {}) {
    const scrollArea = area ?? findScrollArea();
    const expandedArea = area === null ? scrollArea : null;
    if (scrollArea?.isConnected === false) throw new Error("滚动区已从网页移除，请重新选择。");
    const scroller = createScroller(scrollArea);
    const { top, left } = scroller;
    const pageScroller = expandedArea ? createScroller(null) : null;
    const pageTop = pageScroller?.top;
    const pageLeft = pageScroller?.left;
    try {
      if (pageScroller && (pageTop || pageLeft)) pageScroller.move(0);
      const canScroll = scroller.height > scroller.viewportHeight;
      const limitHeight = await preparePage(control, scroller, onProgress);
      if (scrollArea?.isConnected === false) throw new Error("滚动区已从网页移除，请重新选择。");
      onSerialize(limitHeight, canScroll);
      if (scroller.top || scroller.left) scroller.move(0);
      let clipBottom = scrollArea && limitHeight !== undefined
        ? scrollArea.getBoundingClientRect().top + scrollArea.clientTop + limitHeight
        : limitHeight;
      if (expandedArea && clipBottom !== undefined) clipBottom = Math.max(window.innerHeight, clipBottom);
      if (onPreview) await onPreview(visibleBounds(area));
      return await window.webToFigmaEngine.serialize(area || document, {
        limitHeight: clipBottom,
        expandedArea,
        waitForAssetsReady: (images, limit, bounds) =>
          waitForAssetsReady(images, limit, bounds, SCROLL_ASSET_READY_TIMEOUT_MS),
        transform(result, areaId) {
          if (area) sizeScrollArea(result, area, limitHeight);
          else if (expandedArea) sizePageWithScrollArea(result, expandedArea, areaId, limitHeight);
          else sizeCapture(result, true, limitHeight);
        },
      });
    } finally {
      if (scroller.top !== top || scroller.left !== left) scroller.move(top, left);
      if (pageScroller && (pageScroller.top !== pageTop || pageScroller.left !== pageLeft)) {
        pageScroller.move(pageTop, pageLeft);
      }
    }
  }

  function* captureNodes(node) {
    yield node;
    for (const child of node.childNodes ?? []) yield* captureNodes(child);
  }

  function frameGeometry(frame) {
    const bounds = frame.getBoundingClientRect();
    const scaleX = bounds.width / frame.offsetWidth;
    const scaleY = bounds.height / frame.offsetHeight;
    const left = bounds.left + frame.clientLeft * scaleX;
    const top = bounds.top + frame.clientTop * scaleY;
    return { left, top, right: left + frame.clientWidth * scaleX,
      bottom: top + frame.clientHeight * scaleY, scaleX, scaleY };
  }

  async function collectVisibleFrames(bounds) {
    const work = [];
    for (const frame of document.querySelectorAll?.("iframe") ?? []) {
      const childDocument = frame.contentDocument;
      const childRunner = childDocument?.defaultView?.webToFigmaRunner;
      if (!childDocument || !frame.clientWidth || !frame.clientHeight) continue;
      const geometry = frameGeometry(frame);
      const visible = intersect(bounds, geometry);
      if (!visible || window.getComputedStyle(frame).visibility !== "visible") continue;
      const { left, top, scaleX, scaleY } = geometry;
      const childBounds = { left: (visible.left - left) / scaleX, top: (visible.top - top) / scaleY,
        right: (visible.right - left) / scaleX, bottom: (visible.bottom - top) / scaleY };
      const entry = { frame, childDocument, geometry };
      if (!childRunner) {
        work.push(entry);
        continue;
      }
      work.push(childRunner.collectScreen(childBounds).then((capture) => ({ ...entry, capture }), () => entry));
    }
    return Promise.all(work);
  }

  function appendFrameCapture(result, node, entry, prefix) {
    const { capture, geometry: { left, top, scaleX, scaleY } } = entry;
    const assetKeys = new Map();
    for (const [key, asset] of capture.assets) {
      const name = key.replace(/^rasterized:/, `rasterized:${prefix}`);
      assetKeys.set(key, name);
      if (!result.assets.get(name)?.blob) result.assets.set(name, { ...asset, url: name });
    }
    for (const [family, font] of Object.entries(capture.fonts)) {
      if (Object.hasOwn(result.fonts, family)) result.fonts[family].usages.push(...font.usages);
    }
    result.fonts = { ...capture.fonts, ...result.fonts };
    for (const layer of captureNodes(capture.root)) {
      layer.id = prefix + layer.id;
      if (layer.placeholderUrl) layer.placeholderUrl = assetKeys.get(layer.placeholderUrl) ?? layer.placeholderUrl;
      const rect = layer.rect;
      rect.x = left + rect.x * scaleX;
      rect.y = top + rect.y * scaleY;
      rect.width *= scaleX;
      rect.height *= scaleY;
      if (rect.quad) {
        for (const point of Object.values(rect.quad)) {
          point.x = left + point.x * scaleX;
          point.y = top + point.y * scaleY;
        }
      }
    }
    node.tag = "DIV";
    node.styles.overflowX = node.styles.overflowY = "hidden";
    node.childNodes = [capture.root];
  }

  async function screenOptions(bounds) {
    const viewport = viewportBounds();
    const frames = await collectVisibleFrames(bounds);
    return {
      bounds,
      waitForAssetsReady,
      transform(result) {
        sizeViewportCapture(result, viewport);
        if (!frames.length) return;
        const nodes = new Map(Array.from(captureNodes(result.root), (node) => [node.id, node]));
        for (const [index, entry] of frames.entries()) {
          const { frame, childDocument, capture } = entry;
          const node = nodes.get(window.webToFigmaEngine.getCapturedNodeId(frame));
          if (!node) continue;
          if (capture && frame.contentDocument === childDocument) {
            appendFrameCapture(result, node, entry, `frame-${index + 1}-`);
            result.missingFrames = (result.missingFrames ?? 0) + (capture.missingFrames ?? 0);
          } else {
            result.missingFrames = (result.missingFrames ?? 0) + 1;
          }
        }
      },
    };
  }

  async function collectScreen(bounds) {
    return window.webToFigmaEngine.collect(document, await screenOptions(bounds));
  }

  async function captureScreen() {
    return window.webToFigmaEngine.serialize(document, await screenOptions(viewportBounds()));
  }

  function captureElement(element) {
    return window.webToFigmaEngine.serialize(element, {
      waitForAssetsReady,
      transform: (result) => sizeCapture(result, false),
    });
  }

  window.webToFigmaRunner = {
    createScrollControl, capturePage, captureScreen, collectScreen, captureElement, sizeCapture,
    findScrollArea, scrollAreaFor, visibleBounds,
  };
})();
