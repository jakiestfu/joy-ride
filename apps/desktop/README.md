# Joy Ride desktop pet

Joy Ride runs as a transparent, borderless desktop pet with a tray menu. **Park** leaves the car on screen while clicks pass through the window. **Drive** focuses the pet for keyboard controls, car dragging, and its settings menu. The window returns to Park when it loses focus.

Run `pnpm --filter @joy-ride/desktop start` from the workspace root. This builds static assets and starts Electron; it does not start a second Vite server. Use `pnpm --filter @joy-ride/desktop package` for an unpacked build, or `pnpm --filter @joy-ride/desktop dist` for an installer on the current operating system.

The initial pet covers the primary display. On macOS it lives in the menu bar; on Windows it lives in the notification area; Linux tray placement depends on the desktop environment. Park mode is click-through, but like other transparent desktop pets, the window is a normal OS window rather than a wallpaper replacement.

The [latest release](https://github.com/jakiestfu/joy-ride/releases/latest) provides separate macOS downloads for Apple silicon and Intel, a Windows installer, and Linux AppImage and DEB packages. These builds are currently unsigned.
