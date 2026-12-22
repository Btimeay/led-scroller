# led-scroller
LED Scroller by Wansan: scrolls text or a logo across the screen like an LED ticker, even over PowerPoint.

## What's in this repository
- `app/`: the Windows app (Electron 33.4.11). `app/licence.js` handles Pro activation with a Gumroad licence key.
- `test/`: licence checks with simulated Gumroad replies. Run them with `node --test test/licence.test.js`.
- `package.json`: the build settings. `npm ci`, then `npm run dist`, makes the portable .exe in `dist/`.
- `.github/workflows/release.yml`: builds and releases the app when a version tag is pushed.
- `build/electron-builder-package.json`: the old settings, used up to v2.2. Kept for reference.

The code for v2.0 was taken from the released v2.0 .exe, and v2.1 added Gumroad licence keys.
Downloads are on the [Releases](https://github.com/Btimeay/led-scroller/releases/latest) page.
