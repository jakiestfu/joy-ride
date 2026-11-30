# Browser package assembly

This private workspace package builds the public `@joy-ride/joy-ride` package into `dist/`. Its entrypoints are `index.js`, `embed.js`, and `bookmarklet.js`, with adjacent types, chunks, and assets. Install the public package in your app:

```sh
npm install @joy-ride/joy-ride
```

```ts
import JoyRide from '@joy-ride/joy-ride';

const ride = JoyRide.mount();
await ride.ready;
// Call ride.dispose() when the page or component is removed.
```

Import and mount on the client, after page elements exist. Importing the module does not start a ride. For a script that starts automatically, see the [quick start](../../README.md#add-it-to-a-page).

The distribution includes its styles and assets. When self-hosting, copy the entire distribution, including `embed-assets` and `embed-chunks`.

## Working on this package

- `src/configuration/`: mount options and HTML attributes.
- `src/controller/`: the public controller, events, and presentation state.
- `src/startup/`: script, bookmarklet, and arrival entry points.
- `src/mount.tsx`: assembles the browser host.

The [API guide](../ui/src/documentation/api.md) covers configuration, routing, arrivals, controls, objectives, and events. See the [publishing guide](../../docs/npm-publishing.md) to build and release the public package.
