import { BrowserSession } from '@joy-ride/browser';

const items = document.querySelector('#items')!;
const fragment = document.createDocumentFragment();
for (let i = 0; i < 5000; i++) {
  const item = document.createElement('span');
  item.className = 'item';
  item.textContent = `Item ${i}`;
  fragment.append(item);
}
items.append(fragment);
if (new URLSearchParams(location.search).has('paint')) {
  window.__driveDrawCounts = {};
  window.__drivePerf = {};
  for (let index = 0; index < 12; index++) {
    const button = document.createElement('button');
    button.dataset.jrLiquid = ['paint', 'oil', 'water', 'mud'][index % 4];
    button.textContent = `Liquid ${index}`;
    Object.assign(button.style, {
      position: 'absolute',
      left: `${25 + (index % 4) * 270}px`,
      top: `${80 + Math.floor(index / 4) * 200}px`,
      width: '230px',
      height: '150px',
      borderRadius: '28px',
      background: ['#e03139', '#2f9e44', '#1971c2'][index % 3],
    });
    document.querySelector('main')!.append(button);
  }
}
const session = new BrowserSession(document.querySelector<HTMLCanvasElement>('#world')!, {
  overlay: true,
  initialMode: 'car',
  initialAngle: 0,
  viewportWalls: false,
  audioEnabled: false,
  masterVolume: 0,
  quality: 'high',
  showToolbar: false,
  onReady: (world) => {
    window.driveReview = { world, session };
  },
});
