---
name: add-vehicle
description: Add a production vehicle preset and top-down sprite to Joy Ride.
---

# Add a vehicle

1. Choose a specific model year and trim. Check manufacturer or primary technical sources for length, width, wheelbase, curb mass, engine layout, output and gearbox. Keep arcade handling values separate from published specifications.
2. Give the vehicle a distinct `VehiclePreset.category` from `vehicleCategories`, a stable ID, a sound profile that matches its engine architecture, lamp points, exhaust layout, geometry and a matching fallback color. Check that the selected EngineSim profile has the correct cylinder layout and approximate gear count, torque and redline.
3. Create a transparent, exact overhead sprite with the nose pointing right. The roof and body should be recognizable at 120–200 CSS pixels. **Do not include tires, wheel faces, tire edges or wheel protrusions**: the renderer simulates all four tires independently. Generate or edit the image with the image generation tool and inspect the full-size output before accepting it.
4. Prepare a WebP under `packages/engine/src/assets/vehicles/` using the existing sprite dimensions and `?no-inline` import. Check the alpha by compositing the finished WebP on both light and dark backgrounds; raw transparent-image previews can show misleading hidden RGB. Reject actual opaque halos or detached pixels. Check that the nose, mirrors, wing and lamps survive any alpha cleanup.
5. Inspect the car in the vehicle dialog and live renderer. Confirm the four simulated wheels emerge from the correct fenders when steering, the headlamps and taillamps match the artwork, the crop does not stretch the body, and the car is legible in both themes. Tune `image.crop`, `image.scale`, axle locations and track widths where necessary.
6. Keep gallery artwork out of initial transfer. The homepage garage should request only visible nearby sprites; the full selection grid should load only when opened. Compare initial page JavaScript and image transfer against the prior build before accepting the addition.
7. Add a meaningful catalog/profile test and update the built-in ID documentation. Do not use generated artwork with invented text, manufacturer badges or third-party source photos.
