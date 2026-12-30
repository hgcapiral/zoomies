// Renderer-side client for the panel / speech bubble detection workers.
//
// platform.detectionWorkers workers run side by side, each on its own page: onnxruntime-web
// runs one thread per worker (more threads need cross-origin isolation, which Android's
// WebView doesn't offer), so on a phone two workers find a comic's bubbles about 1.8 times
// as fast (1.31 → 0.72 s a page on a POCO F9 Pro), while a single page takes a little longer
// (1.41 s). A third worker added little. The desktop app keeps one.
import platform from './platform/index.js';

const workers = []; // { worker, busy: number of requests it hasn't answered }
let nextId = 0;
const pending = new Map(); // request id -> { resolve, reject, owner }
let handover = Promise.resolve(); // settles once the previous request has been sent to a worker

function startWorker() {
  const owner = { worker: new Worker(new URL('./bubbleWorker.js', import.meta.url), { type: 'module' }), busy: 0 };
  owner.worker.onmessage = ({ data: { id, result, error } }) => {
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    request.owner.busy--;
    if (error) request.reject(new Error(error));
    else request.resolve(result);
  };
  workers.push(owner);
  return owner;
}

// The least busy worker, starting them as needed
function freeWorker() {
  while (workers.length < platform.detectionWorkers) startWorker();
  return workers.reduce((best, w) => (w.busy < best.busy ? w : best));
}

/**
 * Detect the panels and the speech bubbles / captions on a page, each in reading order.
 * @param {string} pageUrl URL of the page image (file:// on the desktop; blob: or the Android
 *   app's /_zoomies_/ server on the web)
 * @param {{ rtl?: boolean, style?: 'comic' | 'manga', current?: boolean }} options rtl: right-to-left
 *   reading order (manga); style: which panel-detection pipeline to use; current: the page on screen
 *   (detected before pages requested in advance)
 * @returns {Promise<{ panels: object[], bubbles: object[] }>} rects { x, y, w, h } normalised to 0..1;
 *   each bubble also has maskUrl, a PNG of its shape over that rect (for CSS mask-image)
 */
export function detectPage(pageUrl, { rtl = false, style = 'comic', current = false } = {}) {
  // A worker gets the file's raw bytes. Files are read in parallel but handed over in call
  // order, each to the least busy worker: the app asks for the page on screen first.
  const read = platform.readPage(pageUrl);
  const posted = handover.then(() => read).then(buffer => {
    const id = nextId++;
    const owner = freeWorker();
    owner.busy++;
    const result = new Promise((resolve, reject) => pending.set(id, { resolve, reject, owner }));
    owner.worker.postMessage({ id, buffer, rtl, style, current }, [buffer]);
    return { result }; // wrapped, so `posted` settles on sending rather than on the result
  });
  handover = posted.catch(() => {}); // a page that can't be read mustn't hold up the next ones
  return posted.then(({ result }) => result);
}

// Start the workers and load the detection models in the background, so the first page
// shown in Panel or Bubble View doesn't wait for them
export function warmUpDetection() {
  while (workers.length < platform.detectionWorkers) startWorker();
  workers.forEach(({ worker }) => worker.postMessage({ warmUp: true }));
}
