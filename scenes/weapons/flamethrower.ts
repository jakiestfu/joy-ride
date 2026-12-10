import { hold, textTarget, weaponScene } from '../../scripts/scenes/model.ts';
export default weaponScene({
  name: 'flamethrower',
  description: 'Side-mounted flamethrowers ignite and consume a word.',
  targets: [
    {
      ...textTarget('BURN', {
        burnable: { burnSeconds: 2.5, ignitionSeconds: 0.05, spreadSeconds: 0.15 },
      }),
      x: 385,
    },
  ],
  commands: hold('flamethrower', 350, 2200),
  atMs: 1450,
  durationMs: 4500,
});
