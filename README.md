# Zoomies

A reader for comics and manga (`.cbz`, `.cbr`) on Windows and Android that zooms in on what you're
reading: a magnifying lens, one panel at a time, or one speech bubble at a time.

## Features

- **Lens** (L): a magnifier that follows the mouse.
- **Panel View** (P): pops out an enlarged copy of each panel, with its bubbles, over its spot on
  the page.
- **Bubble View** (B): pops out each speech bubble or caption, cut to its shape, in reading order.
- ←/→ or clicking the left or right half steps through panels or bubbles, then turns the page.
  ↑/↓ (or Page Up/Page Down, or Shift+←/→) skips straight to the previous or next page, for
  covers, credits and ads where every logo and credit box would be a stop.
  Press P or B again, or Esc, to go back to the lens.
- **Manga mode** reads right to left, with an option for ← to go forward. The **Panel detector**
  setting picks the comic rules or the trained manga model, separately from the reading direction.
- The whole comic is detected in the background, starting with the page on screen.
- Recently Read bookmarks remember your page in each comic. Colour themes in the settings.

## Running it

```sh
npm install
npm run dev
```

This starts Vite on port 5173 and then the Electron window. There's no packaged desktop build yet.

## Android

The same app runs on Android, wrapped with [Capacitor](https://capacitorjs.com) (the `android/`
folder). On the phone, comics are opened with the system file picker and read straight from the
file a page at a time, .cbz and .cbr alike, so even big volumes open instantly. Zoomies keeps
access to the files you open, so Recently Read reopens them directly, even after a restart.

Touch controls are the same in every view: tap the right or left side to step through panels or
bubbles (or turn the page), tap the middle for the menu bar, and swipe to turn the page. Holding
brings up a magnifier: in Lens view it stays on and follows your swipes like a cursor (Lens Speed
in the settings) until you hold again; in Bubble View, holding a bubble jumps to it.

You need [Android Studio](https://developer.android.com/studio) (its setup installs the Android SDK
and Java), and a phone with USB debugging turned on (Settings → About phone → tap Build number
7 times, then Settings → Developer options → USB debugging).

```sh
npm run android:sync   # build the web app and copy it into android/
npm run android:open   # open the project in Android Studio, then press Run with the phone plugged in
```

Run `npm run android:sync` again after changing anything in `src/`. `npm run android:run` builds and
installs on a plugged-in phone without opening Android Studio.

## Detection models

Panels and bubbles are found on your computer with two ONNX models (run with `onnxruntime-web`) and
rule-based fallbacks. The models, their sources and their licences are listed in
[`public/models/README.md`](public/models/README.md). The manga panel model is AGPL-3.0, so
distributing the app with it means releasing its source under AGPL-3.0 as well.

`tools/` has the regression and model-trial scripts used to test detection changes.
