(() => {
  const MAX_SCROLL_STEPS = 24;
  const SCROLL_DELAY_MS = 150;
  const BOTTOM_DELAY_MS = 650;
  const MAX_BOTTOM_CHECKS = 4;
  const ASSET_READY_TIMEOUT_MS = 2000;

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
              && element.scrollHeight - element.clientHeight > Math.max(1, rootTravel)
              && /^(auto|scroll|overlay)$/.test(window.getComputedStyle(element).overflowY));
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
      if (mode === "stopped") return;
      mode = next;
      wake?.();
    }
    return {
      get mode() { return mode; },
      pause: () => setMode("paused"),
      resume: () => setMode("running"),
      stop: () => setMode("stopped"),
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

  async function preparePage(control, scroller) {
    const initialHeight = scroller.height;
    if (initialHeight <= scroller.viewportHeight) return;

    scroller.move(0);
    let reached = 0;
    let steps = 0;
    let settledHeight;
    let bottomChecks = 0;
    let hasGrown = false;
    while (true) {
      const height = scroller.height;
      hasGrown ||= height > initialHeight;
      reached = Math.max(reached, Math.ceil(scroller.top + scroller.viewportHeight));
      if (control.mode === "stopped") return Math.min(height, reached);
      if (control.mode === "paused") {
        await control.wait();
        continue;
      }

      const bottom = Math.max(0, height - scroller.viewportHeight);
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
      await control.wait(SCROLL_DELAY_MS);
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

  async function waitForAssetsReady(images, limitHeight) {
    const pending = images.filter((image) => !image.closest("[data-h2d-ignore='true']")
      && !image.complete
      && (limitHeight === undefined || image.getBoundingClientRect().top < limitHeight));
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
        new Promise((resolve) => { timer = setTimeout(resolve, ASSET_READY_TIMEOUT_MS); }),
      ]);
    } finally {
      clearTimeout(timer);
      for (const image of lazy) {
        if (image.loading === "eager") image.loading = "lazy";
      }
    }
  }

  function sizeScrollArea(result, area, limitHeight) {
    const { root, documentRect, viewportRect } = result;
    const contentHeight = Math.min(documentRect.height, limitHeight ?? documentRect.height);
    const height = viewportRect.height + Math.max(0, contentHeight - area.clientHeight);
    documentRect.width = viewportRect.width;
    documentRect.height = viewportRect.height = height;
    resizeNodeHeight(root, height, false);
    delete root.styles.maxHeight;
    root.styles.overflowY = contentHeight < area.scrollHeight ? "hidden" : "visible";
  }

  async function capturePage(control, onSerialize = () => {}) {
    const area = findScrollArea();
    const scroller = createScroller(area);
    const { top, left } = scroller;
    try {
      const limitHeight = await preparePage(control, scroller);
      onSerialize(limitHeight);
      if (scroller.top || scroller.left) scroller.move(0);
      const clipBottom = area && limitHeight !== undefined
        ? area.getBoundingClientRect().top + area.clientTop + limitHeight
        : limitHeight;
      return await window.webToFigmaEngine.serialize(area || document, {
        limitHeight: clipBottom,
        waitForAssetsReady,
        transform(result) {
          if (area) sizeScrollArea(result, area, limitHeight);
          else sizeCapture(result, true, limitHeight);
        },
      });
    } finally {
      if (scroller.top !== top || scroller.left !== left) scroller.move(top, left);
    }
  }

  function captureElement(element) {
    return window.webToFigmaEngine.serialize(element, {
      waitForAssetsReady,
      transform: (result) => sizeCapture(result, false),
    });
  }

  window.webToFigmaRunner = { createScrollControl, capturePage, captureElement, sizeCapture };
})();
