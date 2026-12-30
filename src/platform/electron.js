// The Electron desktop app: the main process (electron/main.cjs) opens and extracts comics and
// keeps the bookmarks; pages are file:// URLs of the extracted images.
const node = window.require
  ? { ipcRenderer: window.require('electron').ipcRenderer, fs: window.require('fs'), url: window.require('url') }
  : null;

export const available = !!node;
export const isDesktop = true;
export const detectionWorkers = 1; // see src/bubbles.js

export const getBookmarks = () => node.ipcRenderer.invoke('bookmarks-get');
export const saveBookmark = (bookmark) => node.ipcRenderer.invoke('bookmarks-save', bookmark);
export const removeBookmark = (filePath) => node.ipcRenderer.invoke('bookmarks-remove', filePath);

// The main process shows the open dialog itself; null if it was cancelled (or the comic failed)
export function openComicFile(onStart) {
  onStart();
  return node.ipcRenderer.invoke('open-comic-file');
}

export async function openComic(filePath, onStart) {
  onStart();
  const result = await node.ipcRenderer.invoke('open-comic-path', filePath);
  if (!result || result.pages.length === 0) throw new Error(`Could not open ${filePath}`);
  return result;
}

// Read the file ourselves (rather than fetch it), avoiding file:// fetch restrictions
export async function readPage(pageUrl) {
  const file = await node.fs.promises.readFile(node.url.fileURLToPath(pageUrl));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
}

export function setWindowIcon(ico) {
  node.ipcRenderer.send('window-icon', ico);
}

// Android-only features: nothing to do on the desktop
export const onBackButton = () => () => {};
export const exitApp = () => {};
export const haptic = () => {};
