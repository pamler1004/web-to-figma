(() => {
  const ROOT_ID = "__figma_capture_toolbar__";
  const HOST_ID = "__web_to_figma_panel__";
  const STORAGE_PROXY_KEY = "enableAssetProxyFetch";
  const STORAGE_CONCURRENCY_KEY = "proxyFetchConcurrency";
  const DEFAULT_CONCURRENCY = "8";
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
      #${ROOT_ID} {
        position: fixed;
        top: 16px;
        right: 16px;
        width: min(320px, calc(100vw - 32px));
        text-align: left;
        color-scheme: light;
        z-index: 2147483647;
        border-radius: 14px;
        border: 1px solid #d9dee5;
        background: #ffffff;
        box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        color: #111827;
        overflow: hidden;
      }
      #${ROOT_ID} * { box-sizing: border-box; }
      #${ROOT_ID} .bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 12px;
        border-bottom: 1px solid #e5e7eb;
        background: linear-gradient(180deg, #f9fafb 0%, #ffffff 100%);
      }
      #${ROOT_ID} .title {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 13px;
        font-weight: 600;
      }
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
      #${ROOT_ID} .row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        font-size: 13px;
      }
      #${ROOT_ID} .switch {
        position: relative;
        display: inline-flex;
        width: 40px;
        height: 22px;
        flex-shrink: 0;
      }
      #${ROOT_ID} .switch input {
        position: absolute;
        opacity: 0;
        width: 0;
        height: 0;
      }
      #${ROOT_ID} .switch-slider {
        width: 100%;
        height: 100%;
        border-radius: 999px;
        background: #d1d5db;
        transition: background 0.18s ease;
        position: relative;
      }
      #${ROOT_ID} .switch-slider::after {
        content: "";
        position: absolute;
        top: 2px;
        left: 2px;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background: #ffffff;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
        transition: transform 0.18s ease;
      }
      #${ROOT_ID} .switch input:checked + .switch-slider { background: #111827; }
      #${ROOT_ID} .switch input:checked + .switch-slider::after { transform: translateX(18px); }
      #${ROOT_ID} select {
        min-width: 88px;
        padding: 4px 6px;
        border-radius: 8px;
        border: 1px solid #d1d5db;
        background: #fff;
        color: #111827;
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
      #${ROOT_ID} .capture:hover { background: #1f2937; box-shadow: 0 6px 16px rgba(17, 24, 39, 0.2); }
      #${ROOT_ID} .capture:active { transform: translateY(1px); }
      #${ROOT_ID} .capture:disabled { opacity: 0.65; cursor: default; }
      #${ROOT_ID} .secondary {
        background: #f3f4f6;
        color: #111827;
      }
      #${ROOT_ID} .secondary:hover { background: #e5e7eb; }
      #${ROOT_ID} .actions:not(.hidden) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      #${ROOT_ID} .status { overflow-wrap: anywhere; line-height: 1.4; }
      #${ROOT_ID} .hidden { display: none !important; }
    `);
    return style;
  }

  function createElement(tag, attributes, ...children) {
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    element.append(...children);
    return element;
  }

  function createButton(id, label, extraClass = "") {
    return createElement("button", { id, type: "button", class: `capture ${extraClass}` }, label);
  }

  function createToolbar() {
    const icon = createElement("img", {
      class: "title-logo", src: chrome.runtime.getURL("logo/icon16.png"), alt: "",
    });
    const title = createElement("div", { class: "title" }, icon, "Web to Figma");
    const closeButton = createElement("button", {
      class: "close", type: "button", title: "关闭", "aria-label": "关闭",
    }, "×");
    const header = createElement("div", { class: "bar" }, title, closeButton);

    const proxyInput = createElement("input", { id: "figmaProxyToggle", type: "checkbox" });
    const proxySwitch = createElement("span", { class: "switch" },
      proxyInput, createElement("span", { class: "switch-slider" }));
    const proxy = createElement("label", { class: "row" }, "跨域图片代理模式", proxySwitch);

    const concurrency = createElement("select", { id: "figmaProxyConcurrency" });
    for (const value of ALLOWED) concurrency.append(createElement("option", { value }, value));
    const concurrencyRow = createElement("label", {
      class: "row hidden", id: "figmaConcurrencyRow",
    }, "图片采集并发", concurrency);

    const actions = createElement("div", { class: "actions", id: "figmaCaptureActions" },
      createButton("figmaCaptureBtn", "采集整页"), createButton("figmaSelectBtn", "选取元素", "secondary"));
    const scrollActions = createElement("div", { class: "actions hidden", id: "figmaScrollActions" },
      createButton("figmaPauseBtn", "暂停滚动", "secondary"), createButton("figmaStopBtn", "停止并采集"));
    const status = createElement("p", { class: "hint status hidden", role: "status", "aria-live": "polite" });
    const hint = createElement("p", { class: "hint" }, "开启后由插件拉取图片，可减少丢图，但采集会变慢。");
    const body = createElement("div", { class: "body" }, proxy, concurrencyRow, hint, actions,
      scrollActions, createButton("figmaRetryCopyBtn", "重新复制", "hidden"), status);
    return createElement("section", { id: ROOT_ID }, header, body);
  }

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.setAttribute("data-h2d-ignore", "true");
  const shadow = host.attachShadow({ mode: "open" });
  const root = createToolbar();
  shadow.adoptedStyleSheets = [createStyle()];
  shadow.append(root);
  document.documentElement.appendChild(host);
  window.webToFigmaPanel = host;

  const close = root.querySelector(".close");
  const toggle = root.querySelector("#figmaProxyToggle");
  const concurrency = root.querySelector("#figmaProxyConcurrency");
  const concurrencyRow = root.querySelector("#figmaConcurrencyRow");
  const actions = root.querySelector("#figmaCaptureActions");
  const scrollActions = root.querySelector("#figmaScrollActions");
  const pause = root.querySelector("#figmaPauseBtn");
  const stop = root.querySelector("#figmaStopBtn");
  const retryCopy = root.querySelector("#figmaRetryCopyBtn");
  const status = root.querySelector(".status");
  const runner = window.webToFigmaRunner;
  let control;
  let clipboardHtml;
  let partialCapture = false;
  let missingAssets = 0;
  let settingsWrite = Promise.resolve();

  function showStatus(message) {
    status.textContent = message;
    status.classList.toggle("hidden", !message);
  }

  function setBusy(busy) {
    close.disabled = toggle.disabled = concurrency.disabled = busy;
    actions.classList.toggle("hidden", busy);
    retryCopy.classList.toggle("hidden", busy || !clipboardHtml);
  }

  async function writeClipboard() {
    if (!document.hasFocus()) throw new Error("请回到采集页面后重新复制。");
    if (navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
      await navigator.clipboard.write([new ClipboardItem({ "text/html": clipboardHtml })]);
      return;
    }

    const html = await clipboardHtml.text();
    const onCopy = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      event.clipboardData.setData("text/html", html);
    };
    window.addEventListener("copy", onCopy, { capture: true, once: true });
    try {
      if (!document.execCommand("copy")) throw new Error("此页面无法写入剪贴板。");
    } finally {
      window.removeEventListener("copy", onCopy, true);
    }
  }

  async function copyCapture() {
    try {
      await writeClipboard();
      clipboardHtml = undefined;
      const copied = partialCapture ? "已复制滚动到达的范围。" : "已复制。";
      const missing = missingAssets ? ` 有 ${missingAssets} 项素材未能采集。` : "";
      showStatus(`${copied}回到 Figma 粘贴。${missing}`);
    } catch (error) {
      showStatus(`复制失败 · ${error.message}`);
    }
  }

  async function runCapture(selectElement) {
    clipboardHtml = undefined;
    partialCapture = false;
    setBusy(true);
    showStatus("");
    try {
      await settingsWrite;
      if (selectElement) {
        host.hidden = true;
        const element = await window.webToFigmaEngine.pickElement();
        host.hidden = false;
        if (!element) return;
        showStatus("正在采集选中的元素…");
        ({ html: clipboardHtml, missingAssets } = await runner.captureElement(element));
      } else {
        control = runner.createScrollControl();
        pause.textContent = "暂停滚动";
        stop.disabled = false;
        scrollActions.classList.remove("hidden");
        showStatus("正在滚动加载页面…");
        ({ html: clipboardHtml, missingAssets } = await runner.capturePage(control, (limitHeight) => {
          partialCapture = limitHeight !== undefined;
          scrollActions.classList.add("hidden");
          showStatus("正在生成可粘贴的图层…");
        }));
      }
      await copyCapture();
    } catch (error) {
      showStatus(`采集失败 · ${error.message}`);
    } finally {
      host.hidden = false;
      control = undefined;
      scrollActions.classList.add("hidden");
      setBusy(false);
    }
  }

  close.addEventListener("click", () => {
    host.remove();
    delete window.webToFigmaPanel;
  });
  root.querySelector("#figmaCaptureBtn").addEventListener("click", () => runCapture(false));
  root.querySelector("#figmaSelectBtn").addEventListener("click", () => runCapture(true));
  pause.addEventListener("click", () => {
    if (control.mode === "paused") {
      control.resume();
      pause.textContent = "暂停滚动";
      showStatus("正在滚动加载页面…");
    } else {
      control.pause();
      pause.textContent = "继续滚动";
      showStatus("已暂停。可以继续滚动，或采集目前的范围。");
    }
  });
  stop.addEventListener("click", () => {
    stop.disabled = true;
    control.stop();
  });
  retryCopy.addEventListener("click", async () => {
    setBusy(true);
    await copyCapture();
    setBusy(false);
  });

  function saveSetting(values) {
    settingsWrite = chrome.storage.local.set(values).catch((error) => {
      showStatus(`保存设置失败 · ${error.message}`);
    });
  }

  toggle.disabled = concurrency.disabled = true;
  settingsWrite = chrome.storage.local.get({
    [STORAGE_PROXY_KEY]: false,
    [STORAGE_CONCURRENCY_KEY]: DEFAULT_CONCURRENCY,
  }).then((settings) => {
    toggle.checked = Boolean(settings[STORAGE_PROXY_KEY]);
    concurrency.value = normalize(settings[STORAGE_CONCURRENCY_KEY]);
    concurrencyRow.classList.toggle("hidden", !toggle.checked);
  }).catch((error) => {
    showStatus(`读取设置失败 · ${error.message}`);
  }).finally(() => {
    if (!close.disabled) toggle.disabled = concurrency.disabled = false;
  });
  toggle.addEventListener("change", () => {
    concurrencyRow.classList.toggle("hidden", !toggle.checked);
    saveSetting({ [STORAGE_PROXY_KEY]: toggle.checked });
  });
  concurrency.addEventListener("change", () => {
    saveSetting({ [STORAGE_CONCURRENCY_KEY]: normalize(concurrency.value) });
  });
})();
