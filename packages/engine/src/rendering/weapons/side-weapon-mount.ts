import { drawWeaponArtwork, warmWeaponArtwork } from './weapon-artwork';
import type { Vec2 } from '../../vehicle/simulation';
import { machineGunProfile, type VehiclePreset } from '../../vehicle/presets';

export type SideWeaponSprite = {
  image: CanvasImageSource;
  source: { x: number; y: number; width: number; height: number };
  lengthM: number;
  widthM: number;
};

// The shared hardware ends at the physical emission point in both firing modes.
const receiverRearM = -0.65;
const muzzleXM = 0.35;
const panelLengthM = 1.04;

/** The same body-space muzzle position is used by drawing and projectiles. */
export function sideWeaponMuzzle(preset: VehiclePreset, side: number): Vec2 {
  const profile = machineGunProfile(preset);
  return {
    x: profile.xM + muzzleXM,
    y: side * (preset.geometry.widthM / 2 + profile.revealM * 0.45),
  };
}

/** Exclude the two painted strips that slide outward as weapon covers. */
export function clipSideWeaponPanels(
  context: CanvasRenderingContext2D,
  preset: VehiclePreset,
  zoom: number,
  imageLengthM: number,
  imageWidthM: number,
  open: number,
  paddingM = 0,
) {
  if (open <= 0) return;
  const progress = open * open * (3 - 2 * open);
  const profile = machineGunProfile(preset);
  const edge = (preset.geometry.widthM * zoom) / 2;
  const depth = zoom * 0.16 * progress;
  context.beginPath();
  context.rect(
    (-imageLengthM / 2 - paddingM) * zoom,
    (-imageWidthM / 2 - paddingM) * zoom,
    (imageLengthM + paddingM * 2) * zoom,
    (imageWidthM + paddingM * 2) * zoom,
  );
  for (const side of [-1, 1])
    context.rect(
      (profile.xM + receiverRearM) * zoom,
      side > 0 ? -edge : edge - depth,
      zoom * panelLengthM,
      depth,
    );
  context.clip('evenodd');
}

/** Body-colored covers fold outward on narrow telescopic mounting brackets. */
export function drawSideWeaponMount(
  context: CanvasRenderingContext2D,
  center: Vec2,
  angle: number,
  preset: VehiclePreset,
  zoom: number,
  open: number,
  kind: 'gun' | 'flame',
  flash = 0,
  opacity = 1,
  sprite?: SideWeaponSprite,
) {
  if (open <= 0) return;
  warmWeaponArtwork();
  const profile = machineGunProfile(preset);
  const edge = (preset.geometry.widthM * zoom) / 2;
  const progress = open * open * (3 - 2 * open);
  const reveal = profile.revealM * progress * zoom;
  const panelHalfHeight = zoom * 0.08 * (1 - progress * 0.7);
  context.save();
  context.translate(center.x, center.y);
  context.rotate(-angle);
  context.globalAlpha *= opacity * Math.min(1, open * 10);
  for (const side of [-1, 1]) {
    context.save();
    context.translate(profile.xM * zoom, -side * edge);
    context.scale(1, -side);
    // Only the cut body seam is dark; open space around the hardware stays transparent.
    const recess = context.createLinearGradient(0, -zoom * 0.16, 0, zoom * 0.045);
    recess.addColorStop(0, '#070b0e');
    recess.addColorStop(0.75, '#252d31');
    recess.addColorStop(1, 'rgba(12,18,22,0)');
    context.fillStyle = recess;
    context.fillRect(
      zoom * receiverRearM,
      -zoom * 0.16 * progress,
      zoom * panelLengthM,
      zoom * 0.205 * progress,
    );
    const exposed = Math.max(0, reveal - panelHalfHeight);
    if (exposed > 0) {
      context.save();
      context.beginPath();
      context.rect(zoom * receiverRearM, 0, zoom * (panelLengthM + 0.3), exposed);
      context.clip();
      for (const x of [-0.5, 0.16]) {
        const rail = context.createLinearGradient((x - 0.02) * zoom, 0, (x + 0.02) * zoom, 0);
        rail.addColorStop(0, '#1b2227');
        rail.addColorStop(0.45, '#b8c2c7');
        rail.addColorStop(0.6, '#68767d');
        rail.addColorStop(1, '#242d32');
        context.fillStyle = rail;
        context.fillRect((x - 0.022) * zoom, 0, zoom * 0.044, exposed);
      }
      const gunY = reveal * 0.45;
      context.translate(0, gunY);
      const recoil = kind === 'gun' ? flash * zoom * 0.018 : 0;
      context.shadowColor = 'rgba(0,0,0,.6)';
      context.shadowBlur = zoom * 0.045;
      context.shadowOffsetY = zoom * 0.025;
      if (!drawWeaponArtwork(context, 'gun', receiverRearM * zoom - recoil, 0, zoom)) {
        // First-frame/CPU fallback until the immutable sprite has decoded.
        const steel = context.createLinearGradient(0, -zoom * 0.07, 0, zoom * 0.07);
        steel.addColorStop(0, '#30383c');
        steel.addColorStop(0.3, '#adb5b6');
        steel.addColorStop(0.55, '#59646a');
        steel.addColorStop(1, '#141b20');
        context.fillStyle = steel;
        context.fillRect(receiverRearM * zoom, -zoom * 0.085, zoom * 0.43, zoom * 0.17);
        context.fillRect(-zoom * 0.22, -zoom * 0.035, zoom * 0.57, zoom * 0.07);
      }
      context.shadowBlur = 0;
      context.shadowOffsetY = 0;
      if (flash > 0) {
        context.save();
        context.globalAlpha *= flash;
        const x = muzzleXM * zoom;
        const radius = zoom * (kind === 'flame' ? 0.075 : 0.14);
        const light = context.createRadialGradient(x, 0, 0, x, 0, radius);
        light.addColorStop(0, kind === 'flame' ? '#b2d8ff' : '#fffbea');
        light.addColorStop(0.22, kind === 'flame' ? '#ffb14d' : '#ffcf75');
        light.addColorStop(1, 'rgba(255,128,24,0)');
        context.fillStyle = light;
        context.fillRect(x - radius, -radius, radius * 2, radius * 2);
        if (kind === 'gun') {
          context.fillStyle = '#fff4c7';
          context.beginPath();
          context.moveTo(x, -zoom * 0.025);
          context.lineTo(x + zoom * 0.19, -zoom * 0.008);
          context.lineTo(x + zoom * 0.24, 0);
          context.lineTo(x + zoom * 0.19, zoom * 0.008);
          context.lineTo(x, zoom * 0.025);
          context.closePath();
          context.fill();
        }
        context.restore();
      }
      context.restore();
    }
    context.fillStyle = preset.roofRocket.panelColor;
    context.strokeStyle = '#22292b';
    context.lineWidth = Math.max(0.8, zoom * 0.025);
    context.beginPath();
    context.roundRect(
      zoom * receiverRearM,
      reveal - panelHalfHeight,
      zoom * panelLengthM,
      panelHalfHeight * 2,
      zoom * 0.025,
    );
    context.fill();
    context.stroke();
    if (sprite) {
      const sourceWidth = (panelLengthM / sprite.lengthM) * sprite.source.width;
      const sourceHeight = (0.16 / sprite.widthM) * sprite.source.height;
      const sourceX =
        sprite.source.x +
        ((profile.xM + receiverRearM + sprite.lengthM / 2) / sprite.lengthM) * sprite.source.width;
      const sampleY = -side * (preset.geometry.widthM / 2 - 0.08);
      const sourceY =
        sprite.source.y +
        ((sampleY - 0.08 + sprite.widthM / 2) / sprite.widthM) * sprite.source.height;
      context.save();
      context.scale(1, -side);
      context.beginPath();
      context.roundRect(
        zoom * receiverRearM,
        -side * reveal - panelHalfHeight,
        zoom * panelLengthM,
        panelHalfHeight * 2,
        zoom * 0.025,
      );
      context.clip();
      context.drawImage(
        sprite.image,
        sourceX,
        sourceY,
        sourceWidth,
        sourceHeight,
        zoom * receiverRearM,
        -side * reveal - panelHalfHeight,
        zoom * panelLengthM,
        panelHalfHeight * 2,
      );
      context.restore();
    }
    context.restore();
  }
  context.restore();
}
