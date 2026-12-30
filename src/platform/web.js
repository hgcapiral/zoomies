// A browser, or the Android app (Capacitor's WebView): the comic is read straight from the file
// the user picks, with nothing extracted to disk. Bookmarks are kept in localStorage.
//
// - Browser: the file comes from a file input. Pages are Blob URLs; a .cbz page stored without
//   compression is just a slice of the picked file. A picked file can only be read during this
//   session, so reopening a bookmark after a restart asks for the file again (the bookmark's
//   place is kept when it's the same comic: name and size).
// - Android app: the file comes from the system's document picker through the ComicFiles
//   plugin (android/app/src/main/java/com/zoomies/reader/), which keeps lasting access to it,
//   so a bookmark reopens its comic directly, even after a restart. A .cbz is read a range at a
//   time through the app's own server (ComicFileServer, /_zoomies_/...), and its pages are that
//   server's URLs, each read from the file when it's shown: nothing is loaded into memory. A
//   .cbr (RAR4, not solid) is read the same way, the server unpacking one page at a time
//   (ComicRar); other RARs are unpacked here, all at once, like in a browser.
import { zipEntries, zipEntryBlob } from './zip.js';

export const available = true;
export const isDesktop = false;
export const detectionWorkers = 2; // see src/bubbles.js

const IMAGE = /\.(jpe?g|png|webp)$/i;
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const BOOKMARKS_KEY = 'bookmarks';
const isNativeApp = !!window.Capacitor?.isNativePlatform?.();

const mimeOf = (name) => MIME[name.split('.').pop().toLowerCase()] ?? '';
const isPage = (name) => IMAGE.test(name) && !name.includes('__MACOSX');
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
const withoutExtension = (name) => name.replace(/\.[^.]+$/, '');

// A comic is known by its file's name and size in a browser, which gives no path; in the
// Android app by its document URI. Bookmarks from before the app kept files carry the former.
const comicId = (file) => `${file.name}|${file.size}`;
const isFileUri = (id) => /^(content|file):\/\//.test(id);
const comicNames = new Map(); // comic id -> its name, for comics opened this session

function comicName(id) {
  if (comicNames.has(id)) return comicNames.get(id);
  if (!isFileUri(id)) return withoutExtension(id.slice(0, id.lastIndexOf('|')));
  // Normally the picker gives the name; this is a fallback, e.g. ".../primary%3ADownload%2FX.cbz"
  try {
    return withoutExtension(decodeURIComponent(id.split('/').pop()).split(/[/:]/).pop());
  } catch {
    return id;
  }
}

// --- Bookmarks ---

const readable = new Map(); // Android app: document URI -> whether it can still be read

function readBookmarks() {
  try {
    return JSON.parse(localStorage.getItem(BOOKMARKS_KEY)) ?? [];
  } catch {
    return [];
  }
}

function writeBookmarks(bookmarks) {
  try { localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(bookmarks)); } catch { /* not persisted */ }
  return shown(bookmarks);
}

// Most recently opened first; marked missing when the file can't be read any more
function shown(bookmarks) {
  return [...bookmarks]
    .sort((a, b) => b.lastOpened - a.lastOpened)
    .map(b => (readable.get(b.filePath) === false ? { ...b, missing: true } : b));
}

export async function getBookmarks() {
  const bookmarks = readBookmarks();
  const uris = bookmarks.map(b => b.filePath).filter(isFileUri);
  if (isNativeApp && uris.length > 0) {
    try {
      const { readable: canRead } = await comicFiles('check', { uris });
      uris.forEach((uri, i) => readable.set(uri, canRead[i]));
    } catch { /* shown as they are */ }
  }
  return shown(bookmarks);
}

export async function saveBookmark({ filePath, lastPage, totalPages }) {
  const old = readBookmarks();
  const name = comicNames.get(filePath) ?? old.find(b => b.filePath === filePath)?.name ?? comicName(filePath);
  const bookmarks = old.filter(b => b.filePath !== filePath);
  bookmarks.push({ filePath, name, lastPage, totalPages, lastOpened: Date.now() });
  return writeBookmarks(bookmarks);
}

export async function removeBookmark(filePath) {
  // The app gives up its lasting access to the file, unless the comic is open (its bookmark
  // comes back with the next page turned)
  if (isNativeApp && isFileUri(filePath) && loaded?.filePath !== filePath) {
    comicFiles('release', { uri: filePath }).catch(() => {});
  }
  return writeBookmarks(readBookmarks().filter(b => b.filePath !== filePath));
}

// A bookmark from before the app kept files (name and size) takes the file's URI once it's
// picked again, so its place isn't lost
function adoptOldBookmark({ uri, name, size }) {
  const bookmarks = readBookmarks();
  const old = bookmarks.find(b => b.filePath === `${name}|${size}`);
  if (!old || bookmarks.some(b => b.filePath === uri)) return;
  old.filePath = uri;
  writeBookmarks(bookmarks);
}

// --- Opening comics ---

const picked = new Map(); // browser: comic id -> File picked this session, so its bookmark reopens it
let loaded = null; // { filePath, pages } of the comic open now

export async function openComicFile(onStart) {
  if (isNativeApp) {
    const file = await pickDocument();
    return file && loadDocument(file, onStart);
  }
  const file = await pickFile();
  return file && loadFile(file, onStart);
}

export async function openComic(filePath, onStart) {
  if (loaded?.filePath === filePath) return loaded;
  if (isNativeApp) {
    if (isFileUri(filePath)) {
      // Rejects when the file was moved or deleted, or the access was taken away
      return loadDocument(await comicFiles('describe', { uri: filePath }), onStart);
    }
    const file = await pickDocument(); // a bookmark from before the app kept files: once more
    return file && loadDocument(file, onStart);
  }
  const file = picked.get(filePath) ?? await pickFile();
  return file && loadFile(file, onStart);
}

function setLoaded(filePath, pages) {
  if (pages.length === 0) throw new Error('No pages found in this comic');
  pages.sort(byName);
  loaded?.pages.forEach(url => url.startsWith('blob:') && URL.revokeObjectURL(url));
  loaded = { filePath, pages: pages.map(page => page.url) };
  return loaded;
}

// A .cbr unpacked here goes into memory all at once: the file and then every page, so about
// twice its size (measured on a phone: a 171 MB .cbr added ~290 MB). Above BIG_RAR that can take
// a minute, and if the phone runs out of memory, Android closes the app, so the user is asked
// first. That's a browser, or in the Android app a RAR its server can't read a page at a time
// (RAR5, solid, encrypted). A .cbz has no such limit; the desktop app unpacks to disk.
const BIG_RAR = 2 ** 30;
const sizeText = (bytes) => (bytes >= 2 ** 30 ? `${(bytes / 2 ** 30).toFixed(1)} GB` : `${Math.round(bytes / 2 ** 20)} MB`);

function confirmBigRar(size) {
  if (!(size > BIG_RAR)) return true;
  // The Android app reads most .cbr files a page at a time: this one is the exception
  const why = isNativeApp
    ? `This .cbr is ${sizeText(size)} and can't be read a page at a time (it may be a newer RAR5 or a "solid" archive), so it has to be unpacked into memory all at once.`
    : `This .cbr is ${sizeText(size)}. A .cbr has to be unpacked into memory all at once.`;
  return window.confirm(
    `${why} It can take a minute or more to open, and if the phone runs out of memory, Zoomies will close.\n\n` +
    'The same comic as a .cbz would open straight away.\n\nOpen it anyway?'
  );
}

// Unpacks a .cbr from read() (its bytes); running out of memory gets a message that says so
async function rarPagesOf(read, size) {
  try {
    return await rarPages(await read());
  } catch (error) {
    const outOfMemory = error instanceof RangeError || /memory|alloc|\bOOM\b/i.test(String(error?.message ?? error));
    if (!outOfMemory) throw error;
    throw Object.assign(new Error(`Out of memory unpacking a .cbr: ${error?.message ?? error}`), {
      userMessage: `There isn't enough memory to open this .cbr (${sizeText(size)}): a .cbr is unpacked into memory all at once. ` +
        'Close other apps and try again, or use the same comic as a .cbz, which opens a page at a time.',
    });
  }
}

// Go by the file's signature: some .cbr files are zips and some .cbz files are RARs
const isRar = (firstBytes) => String.fromCharCode(...new Uint8Array(firstBytes).slice(0, 4)) === 'Rar!';

// --- Browser: a File from a file input ---

// The browser's file picker; null if it was closed without choosing
function pickFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.cbz,.cbr,.zip,.rar';
    input.style.display = 'none';
    const finish = (file) => {
      input.remove();
      resolve(file);
    };
    input.addEventListener('change', () => finish(input.files[0] ?? null), { once: true });
    input.addEventListener('cancel', () => finish(null), { once: true });
    document.body.append(input);
    input.click();
  });
}

async function loadFile(file, onStart) {
  const filePath = comicId(file);
  if (loaded?.filePath === filePath) return loaded;
  const rar = isRar(await file.slice(0, 7).arrayBuffer());
  if (rar && !confirmBigRar(file.size)) return null;
  onStart();
  comicNames.set(filePath, withoutExtension(file.name));
  const pages = rar ? await rarPagesOf(() => file.arrayBuffer(), file.size) : await zipFilePages(file);
  picked.set(filePath, file);
  return setLoaded(filePath, pages);
}

async function zipFilePages(file) {
  const entries = (await zipEntries(file)).filter(e => !e.directory && !e.encrypted && isPage(e.name));
  return Promise.all(entries.map(async (entry) => ({
    name: entry.name,
    url: URL.createObjectURL(await zipEntryBlob(file, entry, mimeOf(entry.name))),
  })));
}

// --- Android app: a document picked through the ComicFiles plugin ---

// Calls a ComicFiles method. The plugin object is kept wrapped: Capacitor's plugin proxies
// answer any property, `then` included, so awaiting one directly never settles.
let pluginLoad = null;
function comicFiles(method, options) {
  pluginLoad ??= import('@capacitor/core').then(({ registerPlugin }) => ({ plugin: registerPlugin('ComicFiles') }));
  return pluginLoad.then(({ plugin }) => plugin[method](options));
}

// The system's document picker; null if it was closed without choosing
async function pickDocument() {
  const file = await comicFiles('pick');
  return file.cancelled ? null : file;
}

const serverUrl = (what, params) => `/_zoomies_/${what}?${new URLSearchParams(params)}`;

// Bytes [start, end) of a picked document, or all of it
async function documentBytes(uri, start, end) {
  const range = start === undefined ? {} : { start, end };
  const response = await fetch(serverUrl('bytes', { u: uri, ...range }));
  if (!response.ok) throw new Error(`Could not read the comic (${response.status})`);
  return response.arrayBuffer();
}

async function loadDocument({ uri, name, size }, onStart) {
  if (loaded?.filePath === uri) return loaded;
  const rar = isRar(await documentBytes(uri, 0, 7));
  const rarEntries = rar ? await rarEntriesOf(uri) : null; // null: unpack it here instead
  if (rar && !rarEntries && !confirmBigRar(size)) return null;
  onStart();
  comicNames.set(uri, withoutExtension(name));
  readable.set(uri, true);
  adoptOldBookmark({ uri, name, size });

  let pages;
  if (rarEntries) {
    pages = rarEntries
      .filter(e => isPage(e.name))
      .map(e => ({ name: e.name, url: serverUrl('rar-entry', { u: uri, i: e.i, type: mimeOf(e.name) }) }));
  } else if (rar) {
    pages = await rarPagesOf(() => documentBytes(uri), size);
  } else {
    const archive = { size, read: (start, end) => documentBytes(uri, start, end) };
    pages = (await zipEntries(archive))
      .filter(e => !e.directory && !e.encrypted && isPage(e.name) && (e.method === 0 || e.method === 8))
      .map(e => ({
        name: e.name,
        url: serverUrl('entry', { u: uri, offset: e.offset, size: e.compressedSize, method: e.method, type: mimeOf(e.name) }),
      }));
  }
  return setLoaded(uri, pages);
}

// A .cbr's files ({ i, name, size }), if the app's server can unpack them one at a time (RAR4,
// not solid, not encrypted); otherwise null
async function rarEntriesOf(uri) {
  try {
    const response = await fetch(serverUrl('rar-list', { u: uri }));
    if (!response.ok) return null;
    const { solid, encrypted, entries } = await response.json();
    return solid || encrypted ? null : entries;
  } catch {
    return null;
  }
}

// --- Both ---

// RAR needs the whole archive in memory: the unrar WebAssembly build reads from a buffer
async function rarPages(data) {
  const [{ createExtractorFromData }, { default: wasmUrl }] = await Promise.all([
    import('node-unrar-js'),
    import('node-unrar-js/esm/js/unrar.wasm?url'),
  ]);
  const wasmBinary = await fetch(wasmUrl).then(response => response.arrayBuffer());
  const extractor = await createExtractorFromData({ wasmBinary, data });
  const { files } = extractor.extract({ files: (header) => !header.flags.directory && isPage(header.name) });
  return [...files].map(({ fileHeader, extraction }) => ({
    name: fileHeader.name,
    url: URL.createObjectURL(new Blob([extraction], { type: mimeOf(fileHeader.name) })),
  }));
}

// Pages are Blob URLs or the app server's URLs: either way their bytes can simply be fetched
export async function readPage(pageUrl) {
  const response = await fetch(pageUrl);
  if (!response.ok) throw new Error(`Could not read the page (${response.status})`);
  return response.arrayBuffer();
}

export function setWindowIcon() {
  // only the desktop app has a window icon
}

// --- Android app only (Capacitor plugins, loaded on first use) ---

/** Take over Android's Back button; returns a function that gives it back */
export function onBackButton(handler) {
  if (!isNativeApp) return () => {};
  let listener = null;
  let removed = false;
  import('@capacitor/app')
    .then(({ App }) => App.addListener('backButton', handler))
    .then((handle) => {
      if (removed) handle.remove();
      else listener = handle;
    });
  return () => {
    removed = true;
    listener?.remove();
  };
}

export function exitApp() {
  if (isNativeApp) import('@capacitor/app').then(({ App }) => App.exitApp());
}

/** A short, light vibration, e.g. when the lens appears under a held finger */
export function haptic() {
  if (!isNativeApp) return;
  import('@capacitor/haptics')
    .then(({ Haptics, ImpactStyle }) => Haptics.impact({ style: ImpactStyle.Light }))
    .catch(() => { /* no vibration motor */ });
}
