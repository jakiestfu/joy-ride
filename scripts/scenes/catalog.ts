import { recordingScenes } from '../../scenes/index.ts';
import type { RecordingScene } from './model.ts';

export function selectScenes(selection: string): readonly RecordingScene[] {
  if (selection === 'all') return recordingScenes;
  if (selection === 'weapons' || selection === 'features')
    return recordingScenes.filter((scene) => scene.group === selection);
  const names = [...new Set(selection.split(',').map((name) => name.trim()))];
  return names.map((name) => {
    const scene = recordingScenes.find((item) => item.name === name);
    if (!scene)
      throw new Error(
        `Unknown scene "${name}". Choose ${recordingScenes.map((item) => item.name).join(', ')}, weapons, features, or all.`,
      );
    return scene;
  });
}
