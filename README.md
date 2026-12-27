# GPlayer

A desktop video player for Windows, built with Electron, with YouTube-style controls and keyboard shortcuts.

## Download

**[Download GPlayer for Windows](https://github.com/gevorg-harutyunyan/gplayer/releases/latest/download/GPlayer-Setup.exe)** (Windows 10/11, 64-bit, about 130 MB)

Run the file and the player installs itself. It is not code-signed, so Windows may show a warning: choose **More info**, then **Run anyway**.

## Features

- Opens local files directly and can be set as the default player
- Switches audio tracks and subtitles (embedded, or `.srt` / `.vtt` / `.ass` files)
- Chapters, hover previews, miniplayer, speeds from 0.25x to 3x, HD / 2K / 4K badge
- Plays formats Chromium can't (AC3 audio, AVI, WMV and others) by converting them with ffmpeg during playback

## Run

```
npm install
npm start
```

The first start downloads ffmpeg for Windows (about 30 MB).

## Build the installer

Needs [NSIS](https://nsis.sourceforge.io) (`makensis`) on the PATH.

```
npm run dist
```

The result is `dist/GPlayer-Setup.exe`.

## Shortcuts

| Key | Action |
| --- | --- |
| Space / K | Play or pause (hold Space for 2x) |
| J / L | Back / forward 10 seconds |
| ← / → | Back / forward 5 seconds |
| ↑ / ↓, M | Volume, mute |
| F, I, C | Full screen, miniplayer, subtitles |
| 0–9, Home, End | Jump to a position |
| , / . | Previous / next frame |
| Shift + , / . | Slower / faster |
| Shift + P / N | Previous / next video in the folder |
| Ctrl + ← / → | Previous / next chapter |
| + / −, O, W | Subtitle size, text opacity, background |
| ? | Full list |
