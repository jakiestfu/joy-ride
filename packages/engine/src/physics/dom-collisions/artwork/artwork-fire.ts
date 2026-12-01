import type { Renderer } from '../../../rendering/renderer';
import { v } from '../../../vehicle/simulation';
import { flamethrowerDefaults, type FlamethrowerProfile } from '../../../vehicle/presets';
import { glyphFragments } from '../../artwork/artwork-fragments';
import type { Glyph, Rect, TextFragment, TextRun } from '../../artwork/artwork-types';
import { advanceDomTextFire } from './text-fire';
import { FireSourceIndex } from '../../combustion/fire-source-index';
import { fireBehavior, fireExposure, type FireSource } from '../../combustion/fire-transfer';
import { letterCollisionRect } from '../../artwork/letter-motion';

export const domFireInterval = 1 / 30;
type HeatBounds = { rect: Rect; seen: number };
type FireProfile = Required<FlamethrowerProfile>;
type ProfileFor = (element: Element | undefined, base: Partial<FireProfile>) => FireProfile;

/** Owns heat exposure, active ink fronts, and measured contacts for DOM text and SVG. */
export class DomArtworkFire {
  flameExposure = new Map<TextFragment, number>();
  flameTouched = new Set<TextFragment>();
  flameGlyphHeat = new Map<Glyph, number>();
  flameGlyphTouched = new Set<Glyph>();
  flameSpreadTouched = new Set<TextFragment>();
  burning = new Map<TextFragment, { age: number; profile: FireProfile }>();
  burned = new Set<Element>();
  private spreadElapsed = 0;
  private heatBounds = new Map<TextFragment, HeatBounds>();
  private heatGeneration = 0;

  /** The caller clones this beside its text runs, preserving fragment identity. */
  state() {
    return {
      flameExposure: this.flameExposure,
      flameTouched: this.flameTouched,
      flameGlyphHeat: this.flameGlyphHeat,
      flameGlyphTouched: this.flameGlyphTouched,
      flameSpreadTouched: this.flameSpreadTouched,
      burning: this.burning,
      burned: this.burned,
      spreadElapsed: this.spreadElapsed,
      heatGeneration: this.heatGeneration,
    };
  }

  loadState(state: ReturnType<DomArtworkFire['state']>) {
    this.flameExposure = state.flameExposure;
    this.flameTouched = state.flameTouched;
    this.flameGlyphHeat = state.flameGlyphHeat;
    this.flameGlyphTouched = state.flameGlyphTouched;
    this.flameSpreadTouched = state.flameSpreadTouched;
    this.burning = state.burning;
    this.burned = state.burned;
    this.spreadElapsed = state.spreadElapsed;
    this.heatGeneration = state.heatGeneration;
    this.heatBounds.clear();
  }

  reset() {
    this.flameExposure.clear();
    this.flameTouched.clear();
    this.flameGlyphHeat.clear();
    this.flameGlyphTouched.clear();
    this.flameSpreadTouched.clear();
    this.burning.clear();
    this.burned.clear();
    this.spreadElapsed = 0;
    this.heatBounds.clear();
    this.heatGeneration = 0;
  }

  get measuredBoundsCount() {
    return this.heatBounds.size;
  }

  measuredBounds(piece: TextFragment) {
    return this.heatBounds.get(piece)?.rect;
  }

  removePiece(piece: TextFragment) {
    this.flameExposure.delete(piece);
    this.flameTouched.delete(piece);
    this.flameSpreadTouched.delete(piece);
    this.burning.delete(piece);
    this.heatBounds.delete(piece);
  }

  extinguishPiece(piece: TextFragment) {
    this.burning.delete(piece);
    this.flameExposure.delete(piece);
  }

  directContact(
    piece: TextFragment,
    glyph: Glyph | undefined,
    seconds: number,
    base: FireProfile,
    profileFor: ProfileFor,
    onIgnite: (root: Element | undefined) => void,
  ) {
    if (this.burning.has(piece)) return;
    this.flameTouched.add(piece);
    const exposure = (this.flameExposure.get(piece) ?? 0) + seconds;
    this.flameExposure.set(piece, exposure);
    if (glyph) {
      this.flameGlyphTouched.add(glyph);
      this.flameGlyphHeat.set(glyph, (this.flameGlyphHeat.get(glyph) ?? 0) + seconds);
    }
    const profile = profileFor(glyph?.root, base);
    if (
      Math.max(exposure, glyph ? (this.flameGlyphHeat.get(glyph) ?? 0) : 0) + 1e-6 <
      profile.ignitionSeconds
    )
      return;
    this.burning.set(piece, { age: 0, profile });
    onIgnite(glyph?.root);
    if (glyph) this.flameGlyphHeat.delete(glyph);
  }

  removeGlyph(glyph: Glyph) {
    this.flameGlyphHeat.delete(glyph);
    this.flameGlyphTouched.delete(glyph);
    for (const piece of glyphFragments(glyph)) this.removePiece(piece);
  }

  private syncBounds(runs: readonly TextRun[], eligible: (run: TextRun) => boolean) {
    const generation = ++this.heatGeneration;
    for (const run of runs) {
      if (!eligible(run)) continue;
      for (const glyph of run.glyphs)
        for (const piece of glyphFragments(glyph)) {
          if (piece.destroyed || piece.burnFinished) continue;
          this.heatBounds.set(piece, { rect: letterCollisionRect(piece), seen: generation });
        }
    }
    for (const [piece, entry] of this.heatBounds)
      if (entry.seen !== generation) this.heatBounds.delete(piece);
  }

  burningSources(): FireSource[] {
    const sources: FireSource[] = [];
    for (const [piece, fire] of this.burning) {
      if (piece.destroyed || piece.burnFinished) continue;
      const rect = letterCollisionRect(piece);
      sources.push({
        point: v(rect.x + rect.width / 2, rect.y + rect.height / 2),
        radiusPx: fire.profile.spreadRadiusPx,
        spreadSeconds: fire.profile.spreadSeconds,
        profile: fireBehavior(fire.profile),
        bounds: rect,
      });
    }
    return sources;
  }

  expose(
    index: FireSourceIndex,
    dt: number,
    runs: readonly TextRun[],
    eligible: (run: TextRun) => boolean,
    profileFor: ProfileFor,
    onIgnite: (root: Element | undefined) => void,
  ) {
    this.syncBounds(runs, eligible);
    const owners = new Map<TextFragment, Glyph>();
    for (const run of runs)
      for (const glyph of run.glyphs)
        for (const piece of glyphFragments(glyph)) owners.set(piece, glyph);
    const inkExposure = new Map<TextFragment, { heat: number; profile: FireSource['profile'] }>();
    for (const [piece, entry] of this.heatBounds) {
      if (this.burning.has(piece)) continue;
      const glyph = owners.get(piece);
      if (!glyph) continue;
      const profile = profileFor(glyph.root, flamethrowerDefaults);
      let heat = 0;
      let sourceProfile: FireSource['profile'];
      for (const source of index.near(entry.rect)) {
        const amount = fireExposure(dt, source, entry.rect, profile.spreadSeconds);
        if (amount > heat) {
          heat = amount;
          sourceProfile = source.profile;
        }
      }
      if (heat > 0) inkExposure.set(piece, { heat, profile: sourceProfile });
    }
    for (const [piece, { heat, profile: sourceProfile }] of inkExposure) {
      const glyph = owners.get(piece)!;
      const profile = profileFor(glyph.root, sourceProfile ?? flamethrowerDefaults);
      const exposure = (this.flameExposure.get(piece) ?? 0) + heat * profile.ignitionSeconds;
      this.flameExposure.set(piece, exposure);
      this.flameSpreadTouched.add(piece);
      if (exposure + 1e-6 >= profile.ignitionSeconds) {
        this.burning.set(piece, { age: 0, profile });
        onIgnite(glyph.root);
      }
    }
  }

  advance(
    dt: number,
    renderer: Renderer,
    runs: readonly TextRun[],
    eligible: (run: TextRun) => boolean,
    burnLifetime: (element: Element | undefined) => number | undefined,
    destructibleBurnSeconds: number | undefined,
  ) {
    this.spreadElapsed += dt;
    if (this.spreadElapsed >= domFireInterval) {
      const elapsed = this.spreadElapsed;
      for (const [glyph, heat] of this.flameGlyphHeat) {
        if (this.flameGlyphTouched.has(glyph)) continue;
        const remaining = Math.max(0, heat - elapsed * 0.12);
        if (remaining === 0 || glyph.burnFinished) this.flameGlyphHeat.delete(glyph);
        else this.flameGlyphHeat.set(glyph, remaining);
      }
      this.flameGlyphTouched.clear();
      for (const [piece, exposure] of this.flameExposure) {
        if (this.flameTouched.has(piece) || this.flameSpreadTouched.has(piece)) continue;
        const remaining = Math.max(0, exposure - elapsed * 0.2);
        if (remaining === 0) this.flameExposure.delete(piece);
        else this.flameExposure.set(piece, remaining);
      }
      this.flameTouched.clear();
      this.flameSpreadTouched.clear();
      if (this.burning.size) this.syncBounds(runs, eligible);
      else this.heatBounds.clear();
      this.spreadElapsed = 0;
    }
    advanceDomTextFire(
      {
        runs,
        burning: this.burning,
        flameExposure: this.flameExposure,
        burned: this.burned,
        burnLifetime,
        destructibleBurnSeconds,
      },
      dt,
      renderer,
    );
  }
}
