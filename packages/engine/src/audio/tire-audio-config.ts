/** Tire pitch tuning, relative to the original recording. */
export const tireAudioConfig = {
  /** Global transpose: 0 is unchanged, -12 is one octave lower. */
  pitchShiftSemitones: -3,
  /** 1 preserves the physics-driven range; larger values exaggerate it. */
  pitchDynamics: 1.8,
};

export type TireAudioConfig = typeof tireAudioConfig;
