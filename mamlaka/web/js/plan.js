// The slow part of a change between two dates: when each pixel changes. It runs in a worker, or in the page. See change.js.
import { arrivals } from './spread.js';
import { planFront } from './front.js';

/** `land` is for arrivals in spread.js, or null for a fade. `edges` has the moving border of each empire by id. Returns a plan for each picture. */
export function planChange({ land, edges, pictures, ...place }) {
  const field = land && arrivals(land), borders = (field?.empires ?? []).map((id) => edges[id]);
  return pictures.map((p) => p && planFront({ ...p, ...place, field, edges: borders }));
}
if (typeof WorkerGlobalScope !== 'undefined') {
  onmessage = ({ data: { id, job } }) => {
    try {
      const result = planChange(job);
      postMessage({ id, result }, [...new Set(result.flatMap((p) => (p ? Object.values(p) : [])).filter(ArrayBuffer.isView).map((a) => a.buffer))]);
    } catch (error) { postMessage({ id, error: String(error?.stack ?? error) }); }
  };
}
