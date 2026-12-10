# Create Vehicle

Open [Create Vehicle](https://jakiestfu.github.io/joy-ride/vehicle-creator/) from the main navigation. Locally, run `pnpm dev` and visit `http://127.0.0.1:5173/vehicle-creator/`.

## Make it yours

Choose a vehicle or select **New vehicle** to make a copy. Edit its name, sound, and tuning while watching the preview. **Debug** in the preview’s lower-right corner shows the renderer’s geometry and guides.

Use **Place vehicle points** to position wheels, lights, exhaust outlets, and tools. Select a part, then click its position on the car. Paired points mirror automatically; exhaust outlets are placed individually.

**Start test drive** runs your current edits without saving. **End test drive** or Escape returns to editing. Your draft stays intact.

## Put it on your page

1. **Your vehicle image.** Replace the artwork with a transparent, top-down PNG, JPEG, or WebP, nose facing right. Download the image beside your JavaScript file, or select **Embed image as Base64** to include it in the code. **Prompt your AI** provides the same image prompt used by the repository, customized to your vehicle description.
2. **Install Joy Ride.** Choose JavaScript or HTML and follow the installation snippet.
3. **Define your vehicle and go.** Copy the displayed code. It defines your vehicle and mounts a simulation using the public `@joy-ride/game` API. Copying includes the full Base64 image when selected, even though the preview abbreviates it.

The generated configuration requires vehicle focus for driving: click or Tab to the vehicle to play, then Tab back to the page to release input. Engine sounds use the library’s bundled audio.

## Save or share your work

**Save vehicle** keeps the preset in this browser and adds it to the playground’s vehicle picker. **Discard changes** resets unsaved edits. Saving a built-in creates a browser override; **Restore original** removes it. Custom vehicles can be deleted.

**Export JSON** creates an editable backup with its image included. **Import JSON** opens it again, including in another browser. These actions live beside the vehicle selector. Saving never publishes a vehicle or changes repository files.

The creator is a Next.js site page with its own loading boundary. Its editing UI stays out of the homepage’s initial bundle and the npm runtime.
