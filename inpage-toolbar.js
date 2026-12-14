(() => {
  const ROOT_ID = "__figma_capture_toolbar__";
  const HOST_ID = "__web_to_figma_panel__";
  const STORAGE_PROXY_KEY = "enableAssetProxyFetch";
  const STORAGE_CONCURRENCY_KEY = "proxyFetchConcurrency";
  const DEFAULT_CONCURRENCY = "8";
  const SCROLL_SCOPE_HOVER_MS = 120;
  const MAX_RESULTS = 6;
  const HISTORY_BUDGET = 48 * 1024 * 1024;
  const ALLOWED = new Set(["4", "6", "8", "10", "12", "16", "20"]);

  function normalize(value) {
    const str = String(value ?? "");
    if (str === "infinite" || str === "∞") return "20";
    return ALLOWED.has(str) ? str : DEFAULT_CONCURRENCY;
  }

  const existing = document.getElementById(HOST_ID);
  if (existing && existing === window.webToFigmaPanel) return;
  existing?.remove();
  const legacyPanel = document.getElementById(ROOT_ID);
  if (legacyPanel?.hasAttribute("data-figma-capture-ignore")) {
    legacyPanel.remove();
    document.getElementById("__figma_capture_toolbar_style__")?.remove();
  }

  function createStyle() {
    const style = new CSSStyleSheet();
    style.replaceSync(`
      :host([hidden]) { display: none !important; }
      #${ROOT_ID} {
        position: fixed;
        top: 16px;
        right: 16px;
        width: min(322px, max(0px, calc(100vw - 32px)));
        box-sizing: border-box;
        text-align: left;
        color-scheme: light;
        z-index: 2147483647;
        border-radius: 14px;
        border: 1px solid #d9dee5;
        background: #ffffff;
        box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        color: #111827;
        max-height: max(0px, calc(100vh - 32px));
        overflow: auto;
      }
      #${ROOT_ID} * { box-sizing: border-box; }
      #${ROOT_ID} .bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-right: 12px;
        border-bottom: 1px solid #e5e7eb;
        background: linear-gradient(180deg, #f9fafb 0%, #ffffff 100%);
      }
      #${ROOT_ID} .title {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex: 1;
        align-self: stretch;
        padding: 10px 12px;
        min-height: 40px;
        font-size: 13px;
        font-weight: 600;
        cursor: grab;
        touch-action: none;
        user-select: none;
      }
      .drag-shield {
        position: fixed;
        inset: 0;
        z-index: 2147483647;
        cursor: grabbing;
        pointer-events: auto;
      }
      #${ROOT_ID}.dragging { user-select: none; }
      #${ROOT_ID}.dragging .title { cursor: grabbing; }
      #${ROOT_ID} .title-logo {
        width: 16px;
        height: 16px;
        display: block;
        flex-shrink: 0;
      }
      #${ROOT_ID} .close {
        border: 0;
        background: transparent;
        cursor: pointer;
        color: #6b7280;
        font-size: 20px;
        line-height: 1;
        border-radius: 6px;
        transition: background 0.15s ease, color 0.15s ease;
      }
      #${ROOT_ID} .close:hover { background: #f3f4f6; color: #374151; }
      #${ROOT_ID} .body { padding: 12px; display: grid; gap: 10px; }
      #${ROOT_ID} .image-settings {
        border-top: 1px solid #e5e7eb;
        padding-top: 6px;
      }
      #${ROOT_ID} .image-settings summary {
        display: flex;
        align-items: center;
        gap: 9px;
        min-height: 34px;
        padding: 6px 8px;
        border-radius: 7px;
        font-size: 13px;
        font-weight: 600;
        list-style: none;
        cursor: pointer;
      }
      #${ROOT_ID} .image-settings summary::-webkit-details-marker { display: none; }
      #${ROOT_ID} .image-settings summary:hover { background: #f3f4f6; }
      #${ROOT_ID} .settings-state {
        margin-left: auto;
        color: #6b7280;
        font-size: 12px;
        font-weight: 400;
      }
      #${ROOT_ID} .image-settings[open] .settings-state { display: none; }
      #${ROOT_ID} .image-settings summary::after,
      #${ROOT_ID} .settings-select::after {
        content: "";
        width: 6px;
        height: 6px;
        flex: none;
        border-right: 1.5px solid #6b7280;
        border-bottom: 1.5px solid #6b7280;
        transform: translateY(-1px) rotate(45deg);
      }
      #${ROOT_ID} .image-settings[open] summary::after {
        margin-left: auto;
        transform: translateY(2px) rotate(225deg);
      }
      #${ROOT_ID} .settings-body { padding: 8px 8px 4px; }
      #${ROOT_ID} .settings-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        min-height: 32px;
        font-size: 13px;
      }
      #${ROOT_ID} .settings-proxy { cursor: pointer; }
      #${ROOT_ID} .settings-proxy:has(input:disabled) { cursor: default; }
      #${ROOT_ID} .settings-copy { display: grid; gap: 3px; }
      #${ROOT_ID} .settings-copy .hint { line-height: 1.5; }
      #${ROOT_ID} .switch {
        position: relative;
        display: inline-flex;
        width: 38px;
        height: 22px;
        flex: none;
      }
      #${ROOT_ID} .switch input {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        margin: 0;
        opacity: 0;
        cursor: inherit;
      }
      #${ROOT_ID} .switch-slider {
        width: 100%;
        height: 100%;
        border: 1px solid #8a95a5;
        border-radius: 999px;
        background: #e5e7eb;
        position: relative;
        pointer-events: none;
        transition: background 0.18s ease, border-color 0.18s ease;
      }
      #${ROOT_ID} .settings-proxy:hover input:not(:checked, :disabled) + .switch-slider {
        background: #d9dee5;
      }
      #${ROOT_ID} .switch-slider::after {
        content: "";
        position: absolute;
        top: 2px;
        left: 2px;
        width: 16px;
        height: 16px;
        border-radius: 50%;
        background: #ffffff;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16);
        transition: transform 0.18s ease;
      }
      #${ROOT_ID} .switch input:checked + .switch-slider {
        border-color: #111827;
        background: #111827;
      }
      #${ROOT_ID} .switch input:checked + .switch-slider::after { transform: translateX(16px); }
      #${ROOT_ID} .switch input:disabled + .switch-slider { opacity: 0.55; }
      #${ROOT_ID} .settings-concurrency {
        margin-top: 10px;
        padding-top: 10px;
        border-top: 1px solid #e5e7eb;
      }
      #${ROOT_ID} .settings-select { position: relative; flex: none; }
      #${ROOT_ID} .settings-select::after {
        position: absolute;
        right: 9px;
        top: calc(50% - 4px);
        pointer-events: none;
      }
      #${ROOT_ID} .settings-select select {
        appearance: none;
        min-height: 32px;
        min-width: 69px;
        padding: 4px 22px 4px 8px;
        border: 1px solid #8a95a5;
        border-radius: 7px;
        background: #fff;
        color: inherit;
        font: inherit;
        font-variant-numeric: tabular-nums;
        cursor: pointer;
      }
      #${ROOT_ID} .settings-select select:hover:not(:disabled) { background: #f3f4f6; }
      #${ROOT_ID} .settings-select select:disabled { cursor: default; opacity: 0.55; }
      #${ROOT_ID} .image-settings summary:focus-visible,
      #${ROOT_ID} .settings-select select:focus-visible,
      #${ROOT_ID} .switch input:focus-visible + .switch-slider {
        outline: 2px solid #2563eb;
        outline-offset: 2px;
      }
      @media (prefers-reduced-motion: reduce) {
        #${ROOT_ID} .switch-slider, #${ROOT_ID} .switch-slider::after { transition: none; }
      }
      #${ROOT_ID} .hint { font-size: 12px; color: #6b7280; margin: 0; }
      #${ROOT_ID} .actions { display: grid; gap: 8px; }
      #${ROOT_ID} .capture {
        width: 100%;
        border: 0;
        border-radius: 8px;
        background: #111827;
        color: #fff;
        font-size: 13px;
        padding: 9px 12px;
        cursor: pointer;
        transition: transform 0.08s ease, box-shadow 0.2s ease, background 0.15s ease;
      }
      #${ROOT_ID} #figmaCaptureActions .capture {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding-inline: 7px;
        white-space: nowrap;
      }
      #${ROOT_ID} #figmaScreenBtn { grid-column: 1 / -1; }
      #${ROOT_ID} .capture kbd {
        min-width: 0;
        opacity: 0.75;
        font: 11px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      #${ROOT_ID} .shortcut-help { grid-column: 1 / -1; }
      #${ROOT_ID} .capture:hover { background: #1f2937; box-shadow: 0 6px 16px rgba(17, 24, 39, 0.2); }
      #${ROOT_ID} .capture:active { transform: translateY(1px); }
      #${ROOT_ID} .capture:disabled { opacity: 0.65; cursor: default; }
      #${ROOT_ID} .secondary {
        background: #f3f4f6;
        color: #111827;
      }
      #${ROOT_ID} .secondary:hover { background: #e5e7eb; }
      #${ROOT_ID} .actions:not(.hidden) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      #${ROOT_ID} .result { border-top: 1px solid #e5e7eb; display: grid; gap: 8px; padding-top: 10px; }
      #${ROOT_ID} .preview canvas { display: block; width: 100%; height: auto; max-height: 140px; object-fit: contain; background: #f3f4f6; border-radius: 8px; }
      #${ROOT_ID} .preview { display: grid; gap: 5px; }
      #${ROOT_ID} .tray { display: flex; gap: 6px; overflow-x: auto; padding: 2px; }
      #${ROOT_ID} .tray button { flex: 0 0 auto; background: #f3f4f6; color: #374151; border: 1px solid transparent; border-radius: 6px; padding: 4px 8px; cursor: pointer; }
      #${ROOT_ID} .tray button[aria-pressed="true"] { border-color: #2563eb; color: #1d4ed8; }
      #${ROOT_ID} .scope { display: grid; gap: 8px; }
      #${ROOT_ID} .status { overflow-wrap: anywhere; line-height: 1.4; }
      .outline { position: fixed; z-index: 2147483646; pointer-events: none; border: 2px dashed #2563eb; box-sizing: border-box; background: rgb(37 99 235 / 8%); }
      .outline.confirmed { border-style: solid; }
      .hidden { display: none !important; }
    `);
    return style;
  }

  function createElement(tag, attributes, ...children) {
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    element.append(...children);
    return element;
  }

  function createButton(id, label, extraClass = "", command) {
    const button = createElement("button", { id, type: "button", class: `capture ${extraClass}` }, label);
    if (command) button.append(createElement("kbd", { "data-command": command, hidden: "" }));
    return button;
  }

  function createToolbar() {
    const icon = createElement("img", {
      class: "title-logo", src: chrome.runtime.getURL("logo/icon16.png"), alt: "", draggable: "false",
    });
    const title = createElement("div", { class: "title" }, icon, "Web to Figma");
    const closeButton = createElement("button", {
      class: "close", type: "button", title: "关闭", "aria-label": "关闭",
    }, "×");
    const header = createElement("div", { class: "bar" }, title, closeButton);

    const proxyInput = createElement("input", {
      id: "figmaProxyToggle", type: "checkbox", role: "switch",
      "aria-labelledby": "figmaProxyLabel", "aria-describedby": "figmaProxyHint",
    });
    const proxy = createElement("label", { class: "settings-row settings-proxy" },
      createElement("span", { class: "settings-copy" },
        createElement("span", { id: "figmaProxyLabel" }, "跨域图片代理"),
        createElement("span", { class: "hint", id: "figmaProxyHint" }, "缺图时通过代理重试。")),
      createElement("span", { class: "switch" }, proxyInput,
        createElement("span", { class: "switch-slider", "aria-hidden": "true" })));

    const concurrency = createElement("select", { id: "figmaProxyConcurrency" });
    for (const value of ALLOWED) concurrency.append(createElement("option", { value }, `${value} 张`));
    const concurrencyRow = createElement("label", {
      class: "settings-row settings-concurrency hidden", id: "figmaConcurrencyRow",
    }, "同时补抓", createElement("span", { class: "settings-select" }, concurrency));
    const imageSettings = createElement("details", { class: "image-settings" },
      createElement("summary", {}, "图片设置", createElement("span", { class: "settings-state" })),
      createElement("div", { class: "settings-body" }, proxy, concurrencyRow));

    const actions = createElement("div", { class: "actions", id: "figmaCaptureActions" },
      createButton("figmaScreenBtn", "当前屏", "", "capture-screen"),
      createButton("figmaSelectBtn", "选取元素", "secondary", "capture-element"),
      createButton("figmaCaptureBtn", "滚动采集", "secondary"),
      createElement("p", { class: "hint shortcut-help", hidden: "" },
        "可在 Chrome 的扩展程序快捷键设置中绑定按键。"));
    const scope = createElement("section", { class: "scope hidden", id: "figmaScope", "aria-label": "滚动范围", tabindex: "-1" },
      createElement("p", { class: "hint", id: "figmaScopeLabel" }),
      createElement("p", { class: "hint", id: "figmaScopeHint" }),
      createElement("div", { class: "actions" },
        createButton("figmaCloseScope", "返回", "secondary"), createButton("figmaStartScroll", "开始滚动")));
    const scrollActions = createElement("div", { class: "actions hidden", id: "figmaScrollActions" },
      createButton("figmaPauseBtn", "暂停滚动", "secondary"), createButton("figmaStopBtn", "停止并采集"),
      createButton("figmaCancelScroll", "取消采集", "secondary"));
    const status = createElement("p", { class: "hint status hidden", role: "status", "aria-live": "polite" });
    const result = createElement("section", { class: "result hidden", "aria-label": "采集结果" },
      createElement("div", { class: "tray", role: "group", "aria-label": "本页采集记录" }),
      createElement("div", { class: "preview" }),
      createElement("p", { class: "hint", id: "figmaResultDetails" }),
      createElement("div", { class: "actions" },
        createButton("figmaRetryCopyBtn", "重新复制"),
        createButton("figmaClearHistory", "清空采集", "secondary")));
    const body = createElement("div", { class: "body" }, actions, scope, scrollActions, status, result, imageSettings);
    return createElement("section", { id: ROOT_ID }, header, body);
  }

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.hidden = true;
  host.setAttribute("data-h2d-ignore", "true");
  const shadow = host.attachShadow({ mode: "closed" });
  const root = createToolbar();
  shadow.adoptedStyleSheets = [createStyle()];
  const outline = createElement("div", { class: "outline hidden", "aria-hidden": "true" });
  const dragShield = createElement("div", { class: "drag-shield hidden", "aria-hidden": "true" });
  shadow.append(outline, dragShield, root);
  document.documentElement.appendChild(host);
  window.webToFigmaPanel = host;

  const dragHandle = root.querySelector(".title");
  const close = root.querySelector(".close");
  const toggle = root.querySelector("#figmaProxyToggle");
  const concurrency = root.querySelector("#figmaProxyConcurrency");
  const concurrencyRow = root.querySelector("#figmaConcurrencyRow");
  const proxyState = root.querySelector(".settings-state");
  const actions = root.querySelector("#figmaCaptureActions");
  const shortcutKeys = actions.querySelectorAll("kbd");
  const shortcutHelp = actions.querySelector(".shortcut-help");
  const scope = root.querySelector("#figmaScope");
  const scopeLabel = root.querySelector("#figmaScopeLabel");
  const scopeHint = root.querySelector("#figmaScopeHint");
  const startScroll = root.querySelector("#figmaStartScroll");
  const scrollActions = root.querySelector("#figmaScrollActions");
  const pause = root.querySelector("#figmaPauseBtn");
  const stop = root.querySelector("#figmaStopBtn");
  const cancel = root.querySelector("#figmaCancelScroll");
  const copyButton = root.querySelector("#figmaRetryCopyBtn");
  const clearButton = root.querySelector("#figmaClearHistory");
  const result = root.querySelector(".result");
  const tray = root.querySelector(".tray");
  const preview = root.querySelector(".preview");
  const details = root.querySelector("#figmaResultDetails");
  const status = root.querySelector(".status");
  const runner = window.webToFigmaRunner;
  const engine = window.webToFigmaEngine;
  const history = window.webToFigmaHistory ||= { entries: [], selected: null, sequence: 0 };
  const listeners = new AbortController();
  let drag;
  let dragClickPointer;
  let control;
  let area;
  let choosingScope = false;
  let scopeConfirmed = false;
  let hoveredArea;
  let scopeHoverTimer;
  let busy = false;
  let copying = false;
  let settingsWrite = Promise.resolve();

  function placePanel(position) {
    const { width, height } = root.getBoundingClientRect();
    const left = Math.max(0, Math.min(position.left, window.innerWidth - width));
    const top = Math.max(0, Math.min(position.top, window.innerHeight - height));
    Object.assign(root.style, { left: `${left}px`, top: `${top}px`, right: "auto" });
    return { left, top };
  }

  function endDrag() {
    if (!drag) return;
    const { pointerId } = drag;
    drag = undefined;
    root.classList.remove("dragging");
    dragShield.classList.add("hidden");
    if (dragHandle.hasPointerCapture(pointerId)) dragHandle.releasePointerCapture(pointerId);
  }

  function fitPanel() {
    if (host.hidden) {
      endDrag();
    } else if (window.webToFigmaPanelPosition) {
      placePanel(window.webToFigmaPanelPosition);
    }
  }

  function stopDragEvent(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  dragHandle.addEventListener("pointerdown", (event) => {
    if (drag || !event.isPrimary || event.button !== 0) return;
    stopDragEvent(event);
    const { left, top } = root.getBoundingClientRect();
    drag = {
      pointerId: event.pointerId,
      offsetX: event.clientX - left,
      offsetY: event.clientY - top,
    };
    dragClickPointer = event.pointerId;
    clearScopeHover();
    root.classList.add("dragging");
    dragShield.classList.remove("hidden");
    dragHandle.setPointerCapture(event.pointerId);
  });
  dragHandle.addEventListener("lostpointercapture", (event) => {
    if (event.pointerId === drag?.pointerId) endDrag();
  });

  const captureDrag = { capture: true, signal: listeners.signal };
  window.addEventListener("pointerdown", (event) => {
    if (drag) {
      stopDragEvent(event);
    } else {
      dragClickPointer = undefined;
    }
  }, captureDrag);
  window.addEventListener("pointermove", (event) => {
    if (event.pointerId !== drag?.pointerId) return;
    stopDragEvent(event);
    window.webToFigmaPanelPosition = placePanel({
      left: event.clientX - drag.offsetX,
      top: event.clientY - drag.offsetY,
    });
  }, captureDrag);
  for (const type of ["pointerup", "pointercancel"]) {
    window.addEventListener(type, (event) => {
      if (event.pointerId !== drag?.pointerId) return;
      stopDragEvent(event);
      endDrag();
    }, captureDrag);
  }
  window.addEventListener("mousemove", (event) => {
    if (drag) stopDragEvent(event);
  }, captureDrag);
  window.addEventListener("mouseup", (event) => {
    if (dragClickPointer !== undefined && event.button === 0) stopDragEvent(event);
  }, captureDrag);
  // Chromium can still dispatch a click for a captured pointer after pointerup.
  window.addEventListener("click", (event) => {
    if (dragClickPointer === undefined || event.pointerId !== dragClickPointer) return;
    dragClickPointer = undefined;
    stopDragEvent(event);
  }, captureDrag);
  window.addEventListener("blur", endDrag, { signal: listeners.signal });
  window.addEventListener("resize", fitPanel, { signal: listeners.signal });
  const panelResize = new ResizeObserver(fitPanel);
  panelResize.observe(root);

  function showStatus(message) {
    status.textContent = message;
    status.classList.toggle("hidden", !message);
  }

  function updateControls() {
    close.disabled = toggle.disabled = concurrency.disabled = busy || copying;
    actions.classList.toggle("hidden", busy || choosingScope);
    scope.classList.toggle("hidden", busy || !choosingScope);
    result.classList.toggle("hidden", busy || !history.selected);
    actions.inert = scope.inert = tray.inert = copying;
    copyButton.disabled = clearButton.disabled = copying;
    startScroll.disabled = !scopeConfirmed || busy || copying;
  }

  function showScopeOutline() {
    const bounds = choosingScope && !busy && runner.visibleBounds(area);
    outline.classList.toggle("hidden", !bounds);
    outline.classList.toggle("confirmed", scopeConfirmed);
    if (bounds) {
      const inset = area ? 0 : 2;
      const { left, top, right, bottom } = bounds;
      Object.assign(outline.style, {
        left: `${left + inset}px`, top: `${top + inset}px`,
        width: `${Math.max(0, right - left - inset * 2)}px`,
        height: `${Math.max(0, bottom - top - inset * 2)}px`,
      });
    }
  }

  function updateScope() {
    const name = area && (area.getAttribute("aria-label")?.trim() || (area.id && `#${area.id}`) || area.localName);
    const label = name ? name.slice(0, 75) : "整个网页";
    scopeLabel.textContent = `${scopeConfirmed ? "已选定" : "预览范围"} · ${label}`;
    scopeHint.textContent = scopeConfirmed
      ? "按 Esc 可重选范围。"
      : "悬停预览，点击网页或按 Enter 选定。";
    updateControls();
    showScopeOutline();
  }

  function clearScopeHover() {
    clearTimeout(scopeHoverTimer);
    scopeHoverTimer = undefined;
    hoveredArea = undefined;
  }

  function updateHoveredScope(event) {
    if (!choosingScope || scopeConfirmed || busy || copying || event.pointerType === "touch") return;
    const path = event.composedPath();
    if (path.includes(host)) {
      clearScopeHover();
      return;
    }
    const element = path.find((node) => node instanceof Element);
    if (!element) return;
    const nextArea = runner.scrollAreaFor(element);
    if (nextArea === area) {
      clearScopeHover();
      return;
    }
    if (nextArea === hoveredArea) return;

    clearScopeHover();
    hoveredArea = nextArea;
    // Keep the chosen area when the pointer briefly crosses the page on its way to the panel.
    scopeHoverTimer = setTimeout(() => {
      area = hoveredArea;
      clearScopeHover();
      updateScope();
    }, SCROLL_SCOPE_HOVER_MS);
  }

  function confirmScope(nextArea) {
    clearScopeHover();
    area = nextArea;
    scopeConfirmed = true;
    updateScope();
    startScroll.focus();
  }

  function closeScope() {
    clearScopeHover();
    choosingScope = false;
    scopeConfirmed = false;
    updateScope();
    root.querySelector("#figmaCaptureBtn").focus();
  }

  function dimensions(entry) {
    return `${Math.round(entry.width)} × ${Math.round(entry.height)} px`;
  }

  function renderHistory() {
    tray.replaceChildren();
    preview.replaceChildren();
    const { entries, selected } = history;
    if (!selected) {
      details.textContent = "";
      return;
    }
    for (const entry of entries) {
      const button = createElement("button", {
        type: "button",
        "aria-pressed": String(entry === selected),
        "aria-label": `第 ${entry.number} 次采集 · ${entry.label} · ${dimensions(entry)}`,
      }, `${entry.number} · ${entry.label}`);
      button.addEventListener("click", () => {
        history.selected = entry;
        showStatus("");
        renderHistory();
        tray.querySelector('[aria-pressed="true"]')?.focus();
      });
      tray.append(button);
    }

    const fullPreview = selected.label === "当前屏";
    const caption = selected.thumbnail ? (fullPreview ? "采集预览" : "可见部分预览") : "预览暂不可用";
    if (selected.thumbnail) preview.append(selected.thumbnail);
    preview.append(createElement("span", { class: "hint" }, caption));
    const summary = [dimensions(selected), selected.limitReason,
      selected.missingFrames ? `${selected.missingFrames} 个内嵌页面未能采集` : "",
      selected.missingAssets ? `${selected.missingAssets} 项素材缺失` : ""].filter(Boolean);
    const fonts = selected.fonts.slice(0, 3).join("、");
    if (fonts) summary.push(`网页字体 ${fonts}${selected.fonts.length > 3 ? " 等" : ""}`);
    details.textContent = summary.join(" · ");
  }

  function rememberCapture(capture) {
    const entry = { ...capture, number: ++history.sequence };
    history.entries.unshift(entry);
    let bytes = entry.html.size;
    let length = 1;
    while (length < MAX_RESULTS && length < history.entries.length) {
      const previous = history.entries[length];
      bytes += previous.html.size;
      if (bytes > HISTORY_BUDGET) break;
      length++;
    }
    history.entries.length = length;
    history.selected = entry;
    renderHistory();
  }

  async function capturePreviewImage() {
    if (document.visibilityState !== "visible" || !document.hasFocus()) return null;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const oldVisibility = root.style.visibility;
    root.style.visibility = "hidden";
    try {
      // Wait for the hidden panel and the current scroll offset to be painted.
      const painted = await new Promise((resolve) => {
        const timeout = setTimeout(() => resolve(false), 200);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          clearTimeout(timeout);
          resolve(true);
        }));
      });
      if (!painted || !document.hasFocus()) return null;
      const image = await chrome.runtime.sendMessage({ type: "FIGMA_CAPTURE_PREVIEW" });
      if (!image || viewportWidth !== window.innerWidth || viewportHeight !== window.innerHeight) return null;
      const bytes = Uint8Array.from(atob(image.slice(image.indexOf(",") + 1)), (value) => value.charCodeAt(0));
      return { blob: new Blob([bytes], { type: "image/jpeg" }), viewportWidth, viewportHeight };
    } finally {
      root.style.visibility = oldVisibility;
    }
  }

  function makeThumbnail(bitmap, left, top, width, height) {
    const scale = Math.min(1, 560 / width, 300 / height);
    const canvas = createElement("canvas", { role: "img", "aria-label": "已采集网页的预览" });
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext("2d").drawImage(bitmap, left, top, width, height, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  async function captureThumbnail(bounds) {
    if (!bounds) return null;
    try {
      const shot = await capturePreviewImage();
      if (!shot) return null;
      const bitmap = await createImageBitmap(shot.blob);
      try {
        const scaleX = bitmap.width / shot.viewportWidth;
        const scaleY = bitmap.height / shot.viewportHeight;
        return makeThumbnail(bitmap, bounds.left * scaleX, bounds.top * scaleY,
          (bounds.right - bounds.left) * scaleX, (bounds.bottom - bounds.top) * scaleY);
      } finally {
        bitmap.close();
      }
    } catch {
      return null;
    }
  }

  async function writeClipboard(blob) {
    if (!document.hasFocus()) throw new Error("请回到采集页面后重新复制。");
    if (navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
      await navigator.clipboard.write([new ClipboardItem({ "text/html": blob })]);
      return;
    }

    const text = await blob.text();
    const onCopy = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      event.clipboardData.setData("text/html", text);
    };
    window.addEventListener("copy", onCopy, { capture: true, once: true });
    try {
      if (!document.execCommand("copy")) throw new Error("此页面无法写入剪贴板。");
    } finally {
      window.removeEventListener("copy", onCopy, true);
    }
  }

  async function copyCapture() {
    const entry = history.selected;
    if (!entry || copying) return;
    copying = true;
    updateControls();
    try {
      await writeClipboard(entry.html);
      const copied = entry.partial ? "已复制滚动到达的范围。" : "已复制。";
      const missing = entry.missingAssets ? ` 有 ${entry.missingAssets} 项素材未能采集。` : "";
      const missingFrames = entry.missingFrames ? ` 有 ${entry.missingFrames} 个内嵌页面未能采集。` : "";
      showStatus(`${copied}回到 Figma 粘贴。${missing}${missingFrames}`);
    } catch (error) {
      showStatus(`复制失败 · ${error.message}`);
    } finally {
      copying = false;
      updateControls();
    }
  }

  function elementFrames(doc, frames = []) {
    for (const iframe of doc.querySelectorAll("iframe")) {
      const child = iframe.contentDocument;
      if (!child?.defaultView || !iframe.clientWidth || !iframe.clientHeight) continue;
      frames.push(child.defaultView);
      elementFrames(child, frames);
    }
    return frames;
  }

  async function prepareCaptureFrames() {
    let frames = elementFrames(document);
    if (frames.some((frame) => !frame.webToFigmaRunner)) {
      await chrome.runtime.sendMessage({ type: "FIGMA_PREPARE_ELEMENT_FRAMES" });
      frames = elementFrames(document);
    }
    return frames.filter((frame) => frame.webToFigmaRunner);
  }

  async function runCapture(mode, { keyboard = false } = {}) {
    if (busy || copying) return;
    busy = true;
    if (keyboard) host.hidden = true;
    clearScopeHover();
    choosingScope = false;
    scopeConfirmed = false;
    updateControls();
    showScopeOutline();
    showStatus("");
    let thumbnail;
    let partial = false;
    let limitReason;
    try {
      await settingsWrite;
      let capture;
      let label;
      if (mode === "element") {
        const frames = await prepareCaptureFrames();
        host.hidden = true;
        const element = await engine.pickElement(undefined, frames, { keyboard });
        host.hidden = keyboard;
        if (!element) return;
        label = "元素";
        showStatus("正在采集选中的元素…");
        const selectionRunner = element.ownerDocument.defaultView?.webToFigmaRunner;
        if (!element.isConnected || !selectionRunner) throw new Error("选中的元素已从网页移除，请重新选取。");
        const bounds = runner.visibleBounds(element, engine.topElementRect(element));
        capture = await selectionRunner.captureElement(element);
        thumbnail = await captureThumbnail(bounds);
      } else if (mode === "screen") {
        label = "当前屏";
        showStatus("正在采集当前屏…");
        await prepareCaptureFrames();
        capture = await runner.captureScreen();
        thumbnail = await captureThumbnail(runner.visibleBounds());
      } else {
        label = area ? "滚动区" : "整页";
        control = runner.createScrollControl();
        pause.textContent = "暂停滚动";
        pause.disabled = stop.disabled = cancel.disabled = false;
        scrollActions.classList.remove("hidden");
        showStatus("正在滚动加载页面…");
        capture = await runner.capturePage(control, (limitHeight, canScroll) => {
          partial = limitHeight !== undefined;
          if (partial) limitReason = control.mode === "stopped" ? "已采集到停止位置" : "已达到自动滚动上限";
          scrollActions.classList.add("hidden");
          showStatus(canScroll
            ? "正在生成可粘贴的图层…"
            : "当前页没有可滚动的内容，正在生成图层…");
        }, {
          area,
          onProgress(height, atBottom) {
            showStatus(`已覆盖 ${height} px · ${atBottom ? "正在等待后续内容" : "正在滚动并等待素材"}`);
          },
          async onPreview(bounds) { thumbnail = await captureThumbnail(bounds); },
        });
      }
      rememberCapture({ thumbnail, ...capture, label, partial, limitReason });
      await copyCapture();
    } catch (error) {
      showStatus(error.name === "AbortError" ? "已取消采集，滚动位置已恢复。" : `采集失败 · ${error.message}`);
    } finally {
      host.hidden = false;
      control = undefined;
      scrollActions.classList.add("hidden");
      busy = false;
      updateControls();
    }
  }

  async function updateShortcuts() {
    try {
      const commands = await chrome.runtime.sendMessage({ type: "FIGMA_CAPTURE_SHORTCUTS" });
      const keys = Object.fromEntries(commands.map(({ name, shortcut }) => [name, shortcut]));
      let missing = false;
      for (const key of shortcutKeys) {
        const shortcut = keys[key.dataset.command];
        key.textContent = key.title = shortcut || "";
        key.hidden = !shortcut;
        if (!shortcut) missing = true;
      }
      shortcutHelp.hidden = !missing;
    } catch {
      // The buttons still work if Chrome cannot read the shortcuts.
    }
  }

  window.webToFigmaOpenToolbar = (mode) => {
    void updateShortcuts();
    if (mode) {
      void runCapture(mode, { keyboard: true });
    } else if (!busy) {
      host.hidden = false;
      fitPanel();
    }
  };

  close.addEventListener("click", () => {
    endDrag();
    panelResize.disconnect();
    clearScopeHover();
    listeners.abort();
    host.remove();
    delete window.webToFigmaPanel;
    delete window.webToFigmaOpenToolbar;
  });
  window.addEventListener("pointermove", updateHoveredScope, {
    capture: true, passive: true, signal: listeners.signal,
  });
  window.addEventListener("click", (event) => {
    if (!choosingScope || busy || copying) return;
    const path = event.composedPath();
    if (path.includes(host)) return;
    const element = path.find((node) => node instanceof Element);
    if (!element) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!scopeConfirmed) confirmScope(runner.scrollAreaFor(element));
  }, { capture: true, signal: listeners.signal });
  window.addEventListener("keydown", (event) => {
    if (!choosingScope || busy || copying || event.repeat) return;
    const path = event.composedPath();
    const confirm = event.key === "Enter" && !scopeConfirmed
      && (shadow.activeElement === scope || !path.includes(host));
    if (!confirm && event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (confirm) {
      confirmScope(hoveredArea === undefined ? area : hoveredArea);
    } else if (scopeConfirmed) {
      scopeConfirmed = false;
      updateScope();
      scope.focus();
    } else {
      closeScope();
    }
  }, { capture: true, signal: listeners.signal });
  window.addEventListener("resize", showScopeOutline, { signal: listeners.signal });
  window.addEventListener("scroll", showScopeOutline, { capture: true, signal: listeners.signal });
  root.querySelector("#figmaScreenBtn").addEventListener("click", () => runCapture("screen"));
  root.querySelector("#figmaSelectBtn").addEventListener("click", () => runCapture("element"));
  root.querySelector("#figmaCaptureBtn").addEventListener("click", () => {
    host.hidden = true;
    try {
      area = runner.findScrollArea();
    } finally {
      host.hidden = false;
    }
    choosingScope = true;
    scopeConfirmed = false;
    showStatus("");
    updateScope();
    scope.focus();
  });
  root.querySelector("#figmaCloseScope").addEventListener("click", closeScope);
  startScroll.addEventListener("click", () => runCapture("scroll"));
  pause.addEventListener("click", () => {
    if (control.mode === "paused") {
      control.resume();
      pause.textContent = "暂停滚动";
      showStatus("正在滚动加载页面…");
    } else {
      control.pause();
      pause.textContent = "继续滚动";
      showStatus("已暂停。可继续滚动或采集已到达的范围。");
    }
  });
  stop.addEventListener("click", () => {
    pause.disabled = stop.disabled = cancel.disabled = true;
    control.stop();
  });
  cancel.addEventListener("click", () => {
    pause.disabled = stop.disabled = cancel.disabled = true;
    control.cancel();
  });
  copyButton.addEventListener("click", copyCapture);
  clearButton.addEventListener("click", () => {
    clearScopeHover();
    history.entries.length = 0;
    history.selected = null;
    history.sequence = 0;
    area = undefined;
    choosingScope = false;
    scopeConfirmed = false;
    showStatus("");
    renderHistory();
    updateScope();
    root.querySelector("#figmaScreenBtn").focus();
  });
  renderHistory();
  updateControls();

  function saveSetting(values) {
    settingsWrite = chrome.storage.local.set(values).catch((error) => {
      showStatus(`保存设置失败 · ${error.message}`);
    });
  }

  function updateProxySettings() {
    concurrencyRow.classList.toggle("hidden", !toggle.checked);
    proxyState.textContent = toggle.checked ? "代理已开启" : "代理已关闭";
  }

  toggle.disabled = concurrency.disabled = true;
  settingsWrite = chrome.storage.local.get({
    [STORAGE_PROXY_KEY]: false,
    [STORAGE_CONCURRENCY_KEY]: DEFAULT_CONCURRENCY,
  }).then((settings) => {
    toggle.checked = Boolean(settings[STORAGE_PROXY_KEY]);
    concurrency.value = normalize(settings[STORAGE_CONCURRENCY_KEY]);
    updateProxySettings();
  }).catch((error) => {
    showStatus(`读取设置失败 · ${error.message}`);
  }).finally(() => {
    if (!close.disabled) toggle.disabled = concurrency.disabled = false;
  });
  toggle.addEventListener("change", () => {
    updateProxySettings();
    saveSetting({ [STORAGE_PROXY_KEY]: toggle.checked });
  });
  concurrency.addEventListener("change", () => {
    saveSetting({ [STORAGE_CONCURRENCY_KEY]: normalize(concurrency.value) });
  });
})();
