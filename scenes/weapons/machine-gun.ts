import { hold, textTarget, weaponScene } from '../../scripts/scenes/model.ts';
export default weaponScene({
  name: 'machine-gun',
  description: 'A parked car shoots two machine guns through breakable text.',
  targets: [textTarget('BREAK', { breakable: { health: 45 } })],
  commands: hold('machineGun', 350, 1850),
  atMs: 1050,
  durationMs: 3200,
});
