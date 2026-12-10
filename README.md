# Web to Figma

A Chrome extension that copies web content as editable layers or a screenshot for Figma.

## Install locally

1. Open `chrome://extensions/` and turn on **Developer mode**.
2. Click **Load unpacked** and select this repository.
3. Pin Web to Figma to the browser toolbar for easy access.

## Capture

1. Click the extension icon on the page you want to capture.
2. Choose **当前屏** (Current screen), **选取元素** (Select element), or **滚动采集** (Scroll capture). In element selection, hover over a component and use ↑ to select an outer container or ↓ to move back inside. Click to capture the highlighted element. Press Escape to exit.
3. Scroll capture highlights its suggested area. Hover over the page to preview an area. Click the page or press Enter to confirm it, then choose **开始滚动** to begin. Press Escape to unlock a confirmed area or leave range selection. If you select the whole page on a fixed layout, the extension scrolls the main content area and includes the surrounding page in the capture. Pause, resume, stop and keep the reached range, or cancel to restore the original position without exporting. Automatic scrolling takes up to 24 steps. If the feed keeps growing, capture ends at the furthest point reached.
4. When the panel confirms the copy, switch to Figma Design and paste. Review the exported dimensions, visible-area preview and missing assets in the results. The tray keeps up to six recent captures for this page, subject to a memory limit. Select one and click **重新复制** to copy it again without recapturing. Choose **清空采集** to clear the tray and reset the panel. Your last copy stays on the system clipboard.

Choose **截图复制** (Copy screenshot) for canvas editors, maps, or other pages that are missing content in the layer capture. Pan and zoom to frame the content first. The extension copies the visible page as a PNG image and hides its panel during the screenshot. Paste it into Figma as a single image layer. The screenshot appears in the capture tray and can be copied again.

### Capture an open menu or hover state

Keep the pointer on the webpage after opening the dropdown or triggering the hover state. You can use these shortcuts with the extension panel closed:

- **Alt+Shift+Y** (**Option+Shift+Y** on Mac) highlights the element under the pointer. Move onto the expanded menu if needed, use **↑** or **↓** to adjust the selection, and press **Enter** to copy. Press **Escape** to cancel.
- **Alt+Shift+U** (**Option+Shift+U** on Mac) copies the current screen, including visible overlays such as tooltips that disappear if you move the pointer.

Both shortcuts copy editable layers. You can change the bindings at `chrome://extensions/shortcuts`. Native browser popups, such as the option list of a standard HTML select, are rendered outside the webpage.

Current screen includes visible content inside same-origin iframes as editable layers. Element selection also works inside those frames.

Enable the optional image proxy if cross-origin images are missing. Only content currently present in the page can be captured. Sites that replace offscreen rows as you scroll may require several separate element captures.

## Development

Run the regression tests with `node --test tests/*.test.cjs`. The extension loads directly from the repository with no build step.

## License

[MIT](LICENSE)
