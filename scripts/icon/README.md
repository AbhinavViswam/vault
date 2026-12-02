# App icon & splash generator

Draws the Vault mark (white V-shaped shield with a keyhole on a violet gradient) as SVG and
renders every PNG the app needs into `assets/images/`.

```bash
cd scripts/icon
npm init -y && npm i @resvg/resvg-js@2   # one-time, kept out of the app's dependencies
node build.mjs ../../assets/images
```

Outputs: `icon.png` (1024, full-bleed), `android-icon-background.png`, `android-icon-foreground.png`
and `android-icon-monochrome.png` (adaptive icon; mark kept inside the 66dp safe zone),
`splash-icon.png` (rounded tile used by the splash screen and `components/brand-splash.tsx`).

The mark itself is `KEYS.keyhole` in `keys.mjs`; colours are the `BG` gradient in `marks.mjs`.
After changing assets, rebuild the native app (icons/splash are native).
