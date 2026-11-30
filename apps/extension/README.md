# Joy Ride browser extension

Click the extension's toolbar icon to start or stop Joy Ride on the current page. The sim is bundled into the extension and loads only after the first click. It uses the same `@joy-ride/embed` controller as the bookmarklet; the overlay and controls are isolated in a shadow root.

Build from the workspace root:

```sh
pnpm install
pnpm run build:extension
pnpm --filter @joy-ride/extension build:firefox
pnpm --filter @joy-ride/extension build:safari
```

Load `apps/extension/.output/chrome-mv3` as an unpacked Chrome or Edge extension. The Firefox output is in `apps/extension/.output/firefox-mv2` and can be loaded temporarily from `about:debugging`. Safari requires packaging the `safari-mv2` output as a Safari Web Extension.

The [latest release](https://github.com/jakiestfu/joy-ride/releases/latest) includes Chrome/Edge and Firefox ZIPs. Extract the Chrome/Edge ZIP and select its folder in the browser's **Load unpacked** dialog. The Firefox ZIP can be loaded temporarily from `about:debugging`; permanent Firefox installation requires signing.

The extension requests `activeTab` and `scripting` so a toolbar click can inject Joy Ride into the current tab without persistent access to every site. Browser-owned pages such as extension stores cannot be injected.
