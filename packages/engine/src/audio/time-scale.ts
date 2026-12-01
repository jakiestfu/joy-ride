/** A context-local control signal adds pitch offset without overwriting a voice's own
 * playbackRate/frequency automation. No AudioContext or browser prototypes are patched. */
const clocks = new WeakMap<BaseAudioContext, ConstantSourceNode>();
function clock(context: BaseAudioContext) {
  let source = clocks.get(context);
  if (!source && typeof context.createConstantSource === 'function') {
    source = context.createConstantSource();
    source.offset.value = 0;
    source.start();
    clocks.set(context, source);
  }
  return source;
}
export function setAudioTimeScale(context: BaseAudioContext, factor: number) {
  const source = clock(context);
  if (!source) return;
  const value = 1200 * Math.log2(Number.isFinite(factor) && factor > 0 ? Math.min(1, factor) : 1);
  const now = context.currentTime;
  // The world already eased the ramp; do not add another long smoothing envelope.
  source.offset.cancelScheduledValues(now);
  source.offset.setValueAtTime(source.offset.value, now);
  source.offset.linearRampToValueAtTime(value, now + 1 / 120);
}
export function disposeAudioTimeScale(context: BaseAudioContext) {
  const source = clocks.get(context);
  if (!source) return;
  source.stop();
  source.disconnect();
  clocks.delete(context);
}
export function timeScaled<T extends AudioBufferSourceNode | OscillatorNode>(node: T): T {
  // Lightweight audio test doubles may not implement optional synthesis facilities.
  if (!node.detune || !node.context) return node;
  const source = clock(node.context);
  if (!source) return node;
  source.connect(node.detune);
  node.addEventListener(
    'ended',
    () => {
      try {
        source.disconnect(node.detune);
      } catch {
        /* graph already disposed */
      }
    },
    { once: true },
  );
  return node;
}
