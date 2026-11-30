# Site ant artwork

`ant.webp` and `ant-crushed.webp` are aligned 256px sprites with transparent backgrounds, generated with the built-in imagegen tool and compressed for the site. They are ordinary image children of the site-only `SiteAnt` div; the engine has no ant type. The original generated files remain in Codex's generated-images directory.

## Prompt set

Alive:

> Use case: stylized-concept. Asset type: production top-down sprite for a browser driving toy. Generate ONE isolated black garden ant viewed exactly from directly overhead, head facing straight up. Semi-realistic detailed game sprite: three glossy charcoal-black body segments, narrow waist, six clearly visible spindly legs, two antennae, subtly brown joint highlights, clean readable silhouette even displayed at 44px tall. Natural anatomy, not mascot, no face expression, no outline sticker, no text. Entire ant and all extremities fit comfortably centered inside a square canvas with generous transparent padding. Transparent background, no scenery, no ground plane, no cast shadow beyond a tiny soft contact shadow. This is the alive/intact sprite; no fluid or crushed parts. Sharp edges and high-quality material detail. Keep it neutral so it works on light and dark webpage backgrounds.

Crushed (edit of the alive sprite):

> Use case: precise-object-edit. Edit target: the attached ant sprite. Create its crushed-state sprite for a playful top-down driving game. Preserve the exact same overhead camera, body center, head-up orientation, image canvas dimensions, material palette, and scale/registration as the original so the two images can swap with CSS without jumping. The same black ant now flattened under a car tire: compressed slightly asymmetric abdomen with a split shell, legs splayed and bent, antennae crumpled. Clearly reads as squashed rather than a different insect or a simply rotated intact ant. Detailed charcoal chitin shell fragments close to body, a tiny hint of sickly yellow-green fluid on damaged shell, but NO broad puddle and NO painted background because a real simulated green paint puddle will be rendered separately beneath it by the game. Keep whole insect inside canvas with original transparent padding. Preserve genuine transparent background. No red blood, no text, no extra insects, no scenery.
