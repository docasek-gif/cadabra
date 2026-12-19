# Cadabra

A free, open-source CAD app that teaches kids to design real, printable parts.
Installs like an app and works fully offline. No accounts, no ads, no tracking, and nothing is ever sent over the network.

- **Cadabra**: kid mode, ages 7-10
- **Cadabra Teen**: preteens and young teens

Status: Milestone 1 (setup) complete. There are no CAD features yet. See [docs/SPEC.md](docs/SPEC.md) for the plan.

## Try it

Open the website once, then install it:

- **iPad (Safari):** Share button > Add to Home Screen
- **Windows / Mac (Chrome or Edge):** install icon in the address bar
- **Fire tablet (Silk):** menu > Add to Home Screen (best effort)

After the first load it works in airplane mode.

## For developers

Needs Node 22+.

```
npm install
npx playwright install chromium webkit   # once, for the browser tests
npm run dev          # develop
npm run build        # production build into dist/
npm run preview      # serve the build to test install and offline
npm test             # unit tests
npm run test:e2e     # browser smoke tests (Chromium and WebKit)
```

Pushing to `main` runs the tests and deploys to GitHub Pages.

## Error log

Errors are saved only on the device. A grown-up can open Settings and tap **Export error log** to save a plain text file.

## License

MIT. The Fredoka font is under the SIL Open Font License (see `public/fonts/OFL.txt`).
