import sideGun from '../../assets/weapons/side-gun-v1.webp?no-inline';
import roofRocket from '../../assets/weapons/roof-rocket-v1.webp?no-inline';

type WeaponArtwork = 'gun' | 'rocket';
const sources = { gun: sideGun, rocket: roofRocket };
// Cropped sprite centerlines: the gun's fuel pipe sits above its bore axis.
const axisY = { gun: 0.55, rocket: 0.5 };
// Immutable decoded artwork is shared by vehicle previews, companions and the player.
// Keep image resources outside weapon simulation/checkpoint state.
const images = new Map<WeaponArtwork, HTMLImageElement>();

function imageFor(kind: WeaponArtwork) {
  if (typeof Image === 'undefined') return null;
  let image = images.get(kind);
  if (!image) {
    image = new Image();
    image.decoding = 'async';
    image.crossOrigin = 'anonymous';
    image.src = sources[kind];
    images.set(kind, image);
  }
  return image.complete && image.naturalWidth > 0 ? image : null;
}
export function warmWeaponArtwork() {
  imageFor('gun');
  imageFor('rocket');
}

/** Artwork faces +X; the receiver/nozzle axis is centered vertically. */
export function drawWeaponArtwork(
  context: CanvasRenderingContext2D,
  kind: WeaponArtwork,
  x: number,
  centerY: number,
  length: number,
) {
  const image = imageFor(kind);
  if (!image) return false;
  const height = (length * image.naturalHeight) / image.naturalWidth;
  context.drawImage(image, x, centerY - height * axisY[kind], length, height);
  return true;
}
