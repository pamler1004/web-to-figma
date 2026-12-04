# Web to Figma

A Chrome extension that captures the current web page or a selected element and copies it as editable layers for Figma.

## Install locally

1. Open `chrome://extensions/` and turn on **Developer mode**.
2. Click **Load unpacked** and select this repository.
3. Pin Web to Figma to the browser toolbar for easy access.

## Capture

1. Click the extension icon on the page you want to capture.
2. Choose **采集整页** (Capture page) or **选取元素** (Select element). Press Escape to exit element selection. On a fixed-height page, Capture page scrolls and exports the main scrolling area.
3. While a long page loads, use **暂停滚动** (Pause scrolling), **继续滚动** (Resume), or **停止并采集** (Stop and capture). Stopping captures from the top through the furthest point reached. Automatic scrolling takes up to 24 steps. If the feed keeps growing, the capture ends at the furthest point reached.
4. When the panel confirms the copy, switch to Figma Design and paste. If copying failed, return to the page and use **重新复制** (Copy again).

Enable the optional image proxy if cross-origin images are missing. Only content currently present in the page can be captured. Sites that replace offscreen rows as you scroll may require several separate element captures.

## Development

Run the regression tests with `node --test tests/*.test.cjs`. The extension loads directly from the repository with no build step.

## License

[MIT](LICENSE)
