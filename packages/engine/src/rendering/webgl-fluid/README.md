GPU fluid solver adapted from [Pavel Dobryakov's WebGL Fluid Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation), commit `a2d292931f19d9b3b9f564e23e6c32729d2121c3`.

The `solver.ts` module ports its splat, advection, curl/vorticity, divergence, pressure, and gradient subtraction passes to a WebGL2 TypeScript class. A body-boundary pass, added for this project, sets the moving vehicle's velocity inside a rounded silhouette and deflects surrounding flow before and after pressure projection. It changes the motion of smoke already on the page without clearing density under the car. UI controls, bloom, sunrays, and pointer handling from the upstream demo are not included. The original MIT license is in this directory.

For a visual check, drive repeated circles through the smoke with diagnostics enabled. The plume should move around the car and spread into its wake; the diagnostic frame rate should remain near 60 FPS on a desktop browser.
