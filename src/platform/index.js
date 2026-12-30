// Where the app runs: the Electron desktop app (Node and IPC to the main process), or a
// browser / the Android app (Capacitor), where comics are read from the file the user picks.
//
// Both modules have the same exports:
//   isDesktop
//   detectionWorkers: how many detection workers run side by side (src/bubbles.js)
//   getBookmarks() / saveBookmark({ filePath, lastPage, totalPages }) / removeBookmark(filePath)
//     -> the bookmarks, most recently opened first: { filePath, name, lastPage, totalPages, missing? }
//   openComicFile(onStart) / openComic(filePath, onStart) -> { filePath, pages: [url] }, or null
//     if the user cancelled; openComic throws if the comic can't be opened. onStart() is called
//     once a file is chosen and loading begins. `filePath` identifies the comic (on the web it's
//     the file's name and size, not a path).
//   readPage(url) -> ArrayBuffer of a page image's file, for the detection worker
//   setWindowIcon(icoBytes)
//   onBackButton(handler) -> undo function; exitApp(); haptic() (Android app only, else no-ops)
import * as desktop from './electron.js';
import * as web from './web.js';

const platform = desktop.available ? desktop : web;
export default platform;
