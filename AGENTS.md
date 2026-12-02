# Working on Leikki

Leikki is a static Finnish and English calendar of family activities in Espoo, Helsinki and Vantaa. See [README.md](README.md) for setup, deployment and listing rules.

## Project layout

- `index.html` contains the UI, styles and translation strings. It loads the checked-in snapshot from `data/activities.json` over HTTP.
- `scripts/update-activities.mjs` collects events and generates the snapshot. Collector tests live in `scripts/update-activities.test.mjs`.
- `.github/workflows/update-activities.yml` runs the daily collection at 01:00 in `Europe/Helsinki` and publishes snapshot changes.

## Development

- Use Node.js 22 or newer and install dependencies with `npm ci`.
- Run `npm test` after collector changes. Use `npm run serve` and open http://localhost:4173 to check UI changes.
- Use `npm run update` when you need to refresh the snapshot from live APIs. It rewrites `data/activities.json`. Set `NOW` to an ISO timestamp when you need to reproduce a particular collection date.

## Conventions

- Update both Finnish and English strings when changing UI copy. Keep controls keyboard-accessible and check affected layouts at mobile widths.
- Use Finnish local dates for the collection window, which runs from today through next Sunday. Keep the collector, calendar and freshness checks aligned when changing date logic.
- Keep the collector output and the frontend reader in sync. Account for snapshots already deployed and preserve the fallback that retains eligible prior events when a source fails.
- Treat the snapshot as generated data and leave it out of unrelated changes.
