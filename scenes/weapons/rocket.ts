import { hold, textTarget, weaponScene } from '../../scripts/scenes/model.ts';
export default weaponScene({
  name: 'rocket',
  description: 'A roof-mounted rocket hits text and throws the fragments outward.',
  targets: [textTarget('BOOM', { breakable: { health: 15 } })],
  commands: hold('rocket', 400, 450),
  atMs: 1900,
  durationMs: 2500,
});
