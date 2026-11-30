# Vehicle editor

Run this from the repository root:

```sh
pnpm run vehicle-editor
```

The command opens `http://127.0.0.1:5173/vehicle-editor/`. It reuses this checkout's site server or starts it on port 5173. If another project uses that port, it stops with an explanation.

## Edit a vehicle

1. Choose a vehicle, or select **New vehicle** to make a copy.
2. Edit its name, sound, handling, power, or tools. **Place vehicle points** lets you position wheels, lights, and mounted tools on the preview.
3. Use **Replace image** for a top-down PNG, JPEG, or WebP with the nose facing right. Use **Import JSON** to reopen an exported preset.
4. Select **Save vehicle** to keep changes in this browser, or **Export JSON** for a portable file. **Cancel** discards unsaved changes.

Saving a built-in vehicle creates a browser override; **Restore original** removes it. Custom vehicles can be deleted. Saving does not change repository source files.

This page is a developer tool. It is excluded from production site and npm runtime builds; the normal vehicle dialog keeps vehicle selection and everyday settings.

For automation, `pnpm run vehicle-editor --no-open` prints the URL without opening a browser.
