import { setAudioTimeScale, disposeAudioTimeScale } from './time-scale';
import { EngineSim } from '../vendor/engine-sim/engine-sim.js';
import type { VehiclePreset } from '../vehicle/presets';
import type { Controls } from '../vehicle/simulation';
import { TireAudio, type TireAudioContact } from './tire-audio';
import { EngineShutdownAudio } from './engine-shutdown';
import { ElectricVehicleAudio } from './electric-audio';
import { HornAudio } from './horn-audio';
import { CrashAudio } from './crash-audio';
import { FlamethrowerAudio } from './flamethrower-audio';
import { BoostAudio } from './boost-audio';
import { RocketAudio } from './rocket-audio';
import { clampVolume } from './proximity';
import { soundBank, disposeSoundBank } from './sound-bank';
import { SampleLoop, SampleShot } from './sample-audio';
import { weaponAudioConfig } from './weapon-audio-config';
import { audioMixDb, gainFromDb } from './audio-mix';

export type EngineAudioOptions = { idleSound?: boolean; masterVolume?: number; audioSet?: string };

/** Bridges the visual driving model to Engine_Sim's procedural Web Audio engine. */
export class EngineAudio {
  private engine: EngineSim | null = null;
  private tires: TireAudio | null = null;
  private shutdown: EngineShutdownAudio | null = null;
  private electric: ElectricVehicleAudio | null = null;
  private horn: HornAudio | null = null;
  private crashes: CrashAudio | null = null;
  private flamethrower: FlamethrowerAudio | null = null;
  private boost: BoostAudio | null = null;
  private rockets: RocketAudio | null = null;
  private gunshot: SampleShot | null = null;
  private ricochets: SampleShot[] = [];
  private lastRicochetAt = -Infinity;
  private crunch: SampleShot | null = null;
  private combustibleExplosion: SampleShot | null = null;
  private burningFire: SampleLoop | null = null;
  private electricCharge: SampleLoop | null = null;
  private electricBolt: SampleShot | null = null;
  private ghostMode: SampleLoop | null = null;
  private attractor: SampleLoop | null = null;
  private fireOutput: GainNode | null = null;
  private hornPressed = false;
  private output: GainNode | null = null;
  private engineStartPromise: Promise<void> | null = null;
  private stopTimer: number | null = null;
  private disposed = false;
  private stopping = false;
  private ready = false;
  private active = true;
  private idleSound: boolean;
  private driving = false;
  private engineAudible: boolean | null = null;
  private masterVolume: number;
  private readonly audioSet: string;
  private proximity = 1;
  private appliedVolume = -1;
  private baseLaunchFlareRpm = 2400;
  private timeScale = 1;

  get playbackRate() {
    return this.timeScale;
  }

  setTimeScale(factor: number) {
    const next = Number.isFinite(factor) && factor > 0 ? Math.min(1, factor) : 1;
    if (next === this.timeScale && (!this.engine || this.engine.timeScale === next)) return;
    this.timeScale = next;
    if (this.engine) {
      this.engine.timeScale = this.timeScale;
      setAudioTimeScale(this.engine.ctx, this.timeScale);
    }
  }

  constructor(
    private preset: VehiclePreset,
    options: EngineAudioOptions = {},
  ) {
    this.idleSound = options.idleSound ?? true;
    this.masterVolume = clampVolume(options.masterVolume ?? 1);
    this.audioSet = options.audioSet ?? 'default';
  }

  get rpm(): number | null {
    return this.ready ? (this.engine?.physics.rpm ?? null) : null;
  }
  get gear(): number | null {
    return this.ready ? (this.engine?.physics.gear ?? null) : null;
  }
  /** Visual tailpipe bursts follow the drivetrain's actual exhaust reports. */
  takeExhaustPops(): number[] {
    if (!this.ready || !this.engine) return [];
    const now = this.engine.ctx.currentTime;
    const pops = this.engine.takePops();
    if (this.preset.sound.electric || !this.active) return [];
    return pops
      .filter((pop: { time: number; amp: number }) => now - pop.time < 0.25)
      .map((pop: { time: number; amp: number }) => Math.max(0, Math.min(1, pop.amp)));
  }
  /** The same limiter used by the procedural drivetrain and sound. */
  get redlineRpm(): number | null {
    return this.engine?.physics.engine.redlineRpm ?? null;
  }
  get outputVolume(): number {
    return this.masterVolume * this.proximity;
  }

  silenceTires() {
    this.tires?.silence();
  }

  setMasterVolume(volume: number) {
    const next = clampVolume(volume);
    if (Math.abs(next - this.masterVolume) < 0.001) return;
    this.masterVolume = next;
    this.syncOutputVolume();
    this.rockets?.setMasterVolume(this.masterVolume);
    this.fireOutput?.gain.setTargetAtTime(
      this.masterVolume,
      this.fireOutput.context.currentTime,
      0.055,
    );
  }

  setProximity(proximity: number) {
    this.proximity = clampVolume(proximity);
    this.syncOutputVolume();
  }

  private syncOutputVolume() {
    if (!this.output) return;
    const volume = this.outputVolume;
    if (Math.abs(volume - this.appliedVolume) < 0.001) return;
    const fadeIn = this.appliedVolume <= 0 && volume > 0;
    this.appliedVolume = volume;
    const now = this.output.context.currentTime;
    if (fadeIn) {
      this.output.gain.cancelScheduledValues(now);
      this.output.gain.setValueAtTime(this.output.gain.value, now);
      this.output.gain.linearRampToValueAtTime(volume, now + 0.3);
    } else this.output.gain.setTargetAtTime(volume, now, 0.055);
  }

  /** Call from a click or key press so browsers allow the AudioContext to run. */
  async start() {
    if (this.engine || this.disposed || this.stopping) return;
    try {
      const initialEngineAudible = !this.preset.sound.electric && this.active && this.idleSound;
      const engine = new EngineSim(null, {
        engine: this.preset.sound.engineId,
        vehicle: this.preset.sound.vehicleId,
        turbo: this.preset.sound.turbo ?? false,
        // EngineSim fades this procedural voice in over 300 ms on start.
        volume: initialEngineAudible ? gainFromDb(audioMixDb.engine) : 0,
      });
      this.engine = engine;
      this.engineAudible = initialEngineAudible;
      this.setTimeScale(this.timeScale);
      this.baseLaunchFlareRpm = engine.physics.launchFlareRpm;
      this.output = engine.ctx.createGain();
      this.output.gain.value = this.outputVolume;
      this.appliedVolume = this.outputVolume;
      this.output.connect(engine.ctx.destination);
      engine.connect(this.output);
      void soundBank(engine.ctx, this.audioSet).initialize();
      this.tires = new TireAudio(engine.ctx, this.output);
      this.horn = new HornAudio(engine.ctx, this.preset.sound.horn, this.output);
      this.crashes = new CrashAudio(engine.ctx, this.output);
      this.flamethrower = new FlamethrowerAudio(engine.ctx, this.output);
      this.boost = new BoostAudio(engine.ctx, this.output);
      this.rockets = new RocketAudio(engine.ctx, this.masterVolume);
      this.gunshot = new SampleShot(
        engine.ctx,
        this.output,
        'machine-gun',
        gainFromDb(audioMixDb.machineGun),
      );
      this.ricochets = ['bullet-ricochet-1', 'bullet-ricochet-2', 'bullet-ricochet-3'].map(
        (id) => new SampleShot(engine.ctx, this.output!, id, gainFromDb(audioMixDb.ricochet)),
      );
      this.crunch = new SampleShot(engine.ctx, this.output, 'crush', gainFromDb(audioMixDb.crush));
      this.combustibleExplosion = new SampleShot(
        engine.ctx,
        this.output,
        'combustible-explosion',
        gainFromDb(audioMixDb.combustibleExplosion),
        { queueWhileLoading: true },
      );
      this.fireOutput = engine.ctx.createGain();
      this.fireOutput.gain.value = this.masterVolume;
      this.fireOutput.connect(engine.ctx.destination);
      this.burningFire = new SampleLoop(
        engine.ctx,
        this.fireOutput,
        'burning-fire',
        gainFromDb(audioMixDb.burningFire),
        { followLevel: true },
      );
      this.horn.setPressed(this.hornPressed && this.active);
      if (this.preset.sound.electric) {
        this.electric = new ElectricVehicleAudio(
          engine.ctx,
          this.preset.sound.electric,
          this.output,
        );
      } else this.shutdown = new EngineShutdownAudio(engine.ctx, this.output);
      if (engine.ctx.state === 'suspended') await engine.ctx.resume();
      if (this.disposed || this.stopping) return;
      this.engineStartPromise = engine.start();
      await this.engineStartPromise;
      if (this.disposed) return;
      if (this.stopping) {
        engine.stop();
        return;
      }
      this.ready = true;
      this.applyPreset(true);
      this.syncEngineVolume();
    } catch (error) {
      if (this.disposed) return;
      this.shutdown?.dispose();
      this.shutdown = null;
      this.electric?.dispose();
      this.electric = null;
      this.tires?.dispose();
      this.tires = null;
      this.horn?.dispose();
      this.horn = null;
      this.crashes?.dispose();
      this.crashes = null;
      this.flamethrower?.dispose();
      this.flamethrower = null;
      this.boost?.dispose();
      this.boost = null;
      this.rockets?.dispose();
      this.rockets = null;
      this.gunshot?.dispose();
      this.gunshot = null;
      this.ricochets.forEach((sound) => sound.dispose());
      this.ricochets = [];
      this.crunch?.dispose();
      this.crunch = null;
      this.combustibleExplosion?.dispose();
      this.combustibleExplosion = null;
      this.burningFire?.dispose();
      this.burningFire = null;
      this.electricCharge?.dispose();
      this.electricCharge = null;
      this.electricBolt?.dispose();
      this.electricBolt = null;
      this.ghostMode?.dispose();
      this.ghostMode = null;
      this.attractor?.dispose();
      this.attractor = null;
      this.fireOutput?.disconnect();
      this.fireOutput = null;
      if (this.engine) {
        disposeAudioTimeScale(this.engine.ctx);
        disposeSoundBank(this.engine.ctx);
      }
      this.engine?.dispose();
      this.engine = null;
      this.output?.disconnect();
      this.output = null;
      this.appliedVolume = -1;
      this.engineStartPromise = null;
      this.ready = false;
      if (!this.stopping) console.warn('Joy Ride engine audio could not start.', error);
    }
  }

  setPreset(preset: VehiclePreset) {
    this.preset = preset;
    this.horn?.setProfile(preset.sound.horn);
    if (this.ready) this.applyPreset();
  }

  /** Hold to sound the selected vehicle's horn; starts audio on the key gesture if needed. */
  setHorn(pressed: boolean) {
    this.hornPressed = pressed;
    if (pressed && !this.engine && !this.disposed && !this.stopping) void this.start();
    this.horn?.setPressed(pressed && this.active && !this.stopping);
  }

  /** Mirrors actual muzzle emission, after the panels finish opening. */
  setFlamethrowerFiring(firing: boolean) {
    this.flamethrower?.setPressed(firing && this.active && !this.stopping);
  }

  /** Follow the actual boost impulse, including charged burnout launches. */
  setBoosting(boosting: boolean) {
    this.boost?.setBoosting(boosting && this.active && !this.stopping);
  }

  playRocketLaunch(proximity: number) {
    if (this.active && !this.stopping) this.rockets?.playLaunch(proximity);
  }

  playRocketExplosion(proximity: number) {
    if (this.active && !this.stopping) this.rockets?.playExplosion(proximity);
  }

  playCombustibleExplosion(proximity = 1) {
    if (this.active && !this.stopping) this.combustibleExplosion?.play(proximity);
  }

  setRocketFlightProximity(proximity: number) {
    this.rockets?.setFlightProximity(this.active && !this.stopping ? proximity : 0);
  }

  setBurningFireProximity(proximity: number) {
    this.burningFire?.setLevel(this.active && !this.stopping ? proximity : 0);
  }

  setElectricCharge(level: number) {
    if (
      level > 0 &&
      this.active &&
      !this.stopping &&
      !this.electricCharge &&
      this.engine &&
      this.output
    )
      this.electricCharge = new SampleLoop(
        this.engine.ctx,
        this.output,
        'electric-charge',
        gainFromDb(audioMixDb.electricCharge),
      );
    this.electricCharge?.setLevel(this.active && !this.stopping ? level : 0);
  }

  playElectricBolt(proximity = 1) {
    if (!this.active || this.stopping || !this.engine || !this.output) return;
    this.electricBolt ??= new SampleShot(
      this.engine.ctx,
      this.output,
      'electric-bolt',
      gainFromDb(audioMixDb.electricBolt),
      { queueWhileLoading: true },
    );
    this.electricBolt.play(proximity);
  }

  setGhostMode(active: boolean) {
    if (active && this.active && !this.stopping && !this.ghostMode && this.engine && this.output)
      this.ghostMode = new SampleLoop(
        this.engine.ctx,
        this.output,
        'ghost-mode',
        gainFromDb(audioMixDb.ghostMode),
      );
    this.ghostMode?.setLevel(this.active && !this.stopping && active ? 1 : 0);
  }

  setAttractor(active: boolean) {
    if (active && this.active && !this.stopping && !this.attractor && this.engine && this.output)
      this.attractor = new SampleLoop(
        this.engine.ctx,
        this.output,
        'attractor',
        gainFromDb(audioMixDb.attractor),
      );
    this.attractor?.setLevel(this.active && !this.stopping && active ? 1 : 0);
  }

  playCrush() {
    if (this.active && !this.stopping) this.crunch?.play();
  }

  playCrash(impactSpeedMps: number) {
    if (this.active && !this.stopping) this.crashes?.play(impactSpeedMps);
  }

  /** One recorded report for each twin-gun volley. */
  playGunshot() {
    if (this.active && !this.stopping && !this.disposed) this.gunshot?.play();
  }

  playBulletImpact(proximity = 1) {
    if (!this.active || this.stopping || this.disposed || !this.engine) return;
    const now = this.engine.ctx.currentTime;
    if (
      now - this.lastRicochetAt < weaponAudioConfig.bulletRicochetMinimumGapSeconds ||
      Math.random() >= weaponAudioConfig.bulletRicochetChance
    )
      return;
    this.lastRicochetAt = now;
    this.ricochets[Math.floor(Math.random() * this.ricochets.length)]?.play(proximity);
  }

  private applyPreset(initialStart = false) {
    if (!this.engine || this.disposed) return;
    if (this.preset.sound.electric) {
      this.shutdown?.dispose();
      this.shutdown = null;
      this.electric ??= new ElectricVehicleAudio(
        this.engine.ctx,
        this.preset.sound.electric,
        this.output ?? this.engine.ctx.destination,
      );
      this.electric.setRange(this.preset.sound.electric);
    } else {
      this.electric?.dispose();
      this.electric = null;
      this.shutdown ??= new EngineShutdownAudio(
        this.engine.ctx,
        this.output ?? this.engine.ctx.destination,
      );
      this.engine.setEngineType(this.preset.sound.engineId);
      this.engine.setVehicle(this.preset.sound.vehicleId);
      this.engine.setTurbo(this.preset.sound.turbo ?? false);
    }
    if (!initialStart) this.engineAudible = null;
    this.syncEngineVolume();
  }

  setIdleSound(enabled: boolean) {
    this.idleSound = enabled;
    this.syncEngineVolume();
  }

  private syncEngineVolume() {
    if (!this.ready || !this.engine) return;
    const audible =
      !this.preset.sound.electric &&
      this.active &&
      !this.stopping &&
      (this.idleSound || this.driving);
    if (audible === this.engineAudible) return;
    const fadeIn = audible && this.engineAudible !== true;
    this.engineAudible = audible;
    this.engine.setVolume(audible ? gainFromDb(audioMixDb.engine) : 0, fadeIn ? 0.3 : 0.05);
  }

  setActive(active: boolean) {
    if (this.active === active) return;
    this.active = active;
    this.syncEngineVolume();
    if (!active) {
      this.tires?.silence();
      this.electric?.silence();
      this.horn?.silence();
      this.crashes?.silence();
      this.flamethrower?.silence();
      this.boost?.silence();
      this.rockets?.silence();
      this.gunshot?.silence();
      this.ricochets.forEach((sound) => sound.silence());
      this.crunch?.silence();
      this.combustibleExplosion?.silence();
      this.burningFire?.silence();
      this.electricCharge?.silence();
      this.electricBolt?.silence();
      this.ghostMode?.silence();
      this.attractor?.silence();
    } else this.horn?.setPressed(this.hornPressed && !this.stopping);
  }

  update(
    seconds: number,
    controls: Controls,
    speedMps: number,
    skidSlipMps = 0,
    skidHeat = 0,
    boostCharge = 0,
    tireContacts?: readonly TireAudioContact[],
  ) {
    if (!this.engine || this.disposed || !this.ready) return;
    this.driving = Math.abs(controls.throttle) > 0.01 || speedMps > 0.45;
    this.syncEngineVolume();
    // Engine_Sim has its own drivetrain. Keep its wheel speed tied to the
    // visible car so hitting a wall or reversing never leaves the sound racing.
    this.engine.physics.ww = Math.max(0, speedMps) / Math.max(0.01, this.engine.physics.r);
    // Slip the clutch toward a modest rev target. Feedback keeps a long
    // burnout from climbing to the limiter once the charge is complete.
    const charging = controls.action && controls.throttle > 0.5 && controls.boost;
    const physics = this.engine.physics;
    const targetRpm = Math.min(
      physics.engine.redlineRpm * 0.55,
      physics.engine.idleRpm + 1500 + 900 * boostCharge,
    );
    const clutch = Math.max(0.08, Math.min(0.7, 0.4 + (physics.rpm - targetRpm) * 0.0003));
    this.engine.setClutchOverride(charging ? clutch : null);
    this.engine.physics.launchFlareRpm =
      this.baseLaunchFlareRpm + (charging ? 900 * boostCharge : 0);
    this.engine.setThrottle(Math.abs(controls.throttle));
    this.engine.setBrake(controls.action ? 0.85 : 0);
    this.engine.update(seconds);
    this.electric?.update(
      speedMps,
      controls.throttle,
      this.active && !this.stopping && (this.idleSound || this.driving),
    );
    this.tires?.update(
      seconds,
      this.active
        ? (tireContacts ?? [
            {
              skidding: skidSlipMps > 0,
              slipMps: skidSlipMps,
              speedMps,
              wheelSpeedMps: speedMps,
              loadN: this.preset.massKg * 9.81,
              heat: skidHeat,
              grip: 1,
            },
          ])
        : [],
      this.preset.massKg,
    );
  }

  /** Play the engine wind-down, then release the audio graph. */
  stop() {
    if (this.disposed || this.stopping) return;
    if (!this.engine) {
      this.dispose();
      return;
    }
    this.stopping = true;
    this.ready = false;
    this.tires?.silence();
    this.electric?.silence();
    this.hornPressed = false;
    this.horn?.silence();
    this.crashes?.silence();
    this.flamethrower?.silence();
    this.boost?.silence();
    this.rockets?.silence();
    this.gunshot?.silence();
    this.ricochets.forEach((sound) => sound.silence());
    this.crunch?.silence();
    this.combustibleExplosion?.silence();
    this.burningFire?.silence();
    this.electricCharge?.silence();
    this.electricBolt?.silence();
    this.ghostMode?.silence();
    this.attractor?.silence();
    this.engine?.setThrottle(0);
    this.engine?.stop();
    const tailSeconds = this.preset.sound.electric ? 0 : (this.shutdown?.stop(this.preset) ?? 0);
    this.stopTimer = window.setTimeout(
      () => {
        this.stopTimer = null;
        if (this.engineStartPromise) {
          void this.engineStartPromise.then(
            () => this.dispose(),
            () => this.dispose(),
          );
        } else this.dispose();
      },
      Math.max(650, tailSeconds * 1000),
    );
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.ready = false;
    if (this.stopTimer !== null) window.clearTimeout(this.stopTimer);
    this.stopTimer = null;
    this.shutdown?.dispose();
    this.shutdown = null;
    this.electric?.dispose();
    this.electric = null;
    this.tires?.dispose();
    this.tires = null;
    this.horn?.dispose();
    this.horn = null;
    this.crashes?.dispose();
    this.crashes = null;
    this.flamethrower?.dispose();
    this.flamethrower = null;
    this.boost?.dispose();
    this.boost = null;
    this.rockets?.dispose();
    this.rockets = null;
    this.gunshot?.dispose();
    this.gunshot = null;
    this.ricochets.forEach((sound) => sound.dispose());
    this.ricochets = [];
    this.crunch?.dispose();
    this.crunch = null;
    this.combustibleExplosion?.dispose();
    this.combustibleExplosion = null;
    this.burningFire?.dispose();
    this.burningFire = null;
    this.electricCharge?.dispose();
    this.electricCharge = null;
    this.electricBolt?.dispose();
    this.electricBolt = null;
    this.ghostMode?.dispose();
    this.ghostMode = null;
    this.attractor?.dispose();
    this.attractor = null;
    this.fireOutput?.disconnect();
    this.fireOutput = null;
    this.hornPressed = false;
    const engine = this.engine;
    if (engine) {
      if (this.engineStartPromise) {
        void this.engineStartPromise.then(
          () => engine.dispose(),
          () => engine.dispose(),
        );
      } else engine.dispose();
    }
    if (engine) {
      disposeAudioTimeScale(engine.ctx);
      disposeSoundBank(engine.ctx);
    }
    this.engine = null;
    this.engineAudible = null;
    this.output?.disconnect();
    this.output = null;
    this.appliedVolume = -1;
  }
}
