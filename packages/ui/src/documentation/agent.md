# Joy Ride: add it to an existing website

> Official entry point for coding agents integrating Joy Ride into a user's website.

Work in the user's website project. Inspect its framework, page structure, and lifecycle before editing. Follow the user's goals and constraints. Read the current documentation before choosing an installation method or configuration:

- [Getting started and project overview](https://jakiestfu.github.io/joy-ride/README.md)
- [Installation, HTML attributes, JavaScript API, and configuration](https://jakiestfu.github.io/joy-ride/docs/api.md)

The [interactive documentation](https://jakiestfu.github.io/joy-ride/docs/) and [live examples](https://jakiestfu.github.io/joy-ride/) provide visual reference. The Markdown links above are the canonical instructions for package names, script URLs, options, and lifecycle behavior. Do not rely on remembered API details.

## Integration workflow

1. Identify the site's client entry point and choose the documented integration: CDN `embed.js` for a script, `@joy-ride/game` for self-contained JavaScript, or `@joy-ride/game/react` for an existing React 19 application. The JavaScript/CDN builds include React; the React entry shares the application's React and React DOM. Use the React component's lifecycle or mount after page content exists and dispose when the host view is removed. Choose one integration per page.
2. Select a small, intentional set of existing elements for Joy Ride behaviors. Use the documented `data-jr-*` attributes or JavaScript bindings. Keep navigation, forms, and essential controls usable.
3. Configure only what the user needs, using the public API and the documented settings. Avoid importing Joy Ride's internal workspace packages, including `@joy-ride/engine`, `@joy-ride/browser`, and `@joy-ride/ui`. They are not subpaths of the installed public package.
4. Run the site's checks and test the real page in a browser. Confirm the ride mounts once, driving and chosen interactions work, essential controls remain usable, and there are no console errors. Report what changed and any limitations.

If the user asked for guidance rather than implementation, explain the integration without changing their project.
