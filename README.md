# Leikki

Leikki is a Finnish and English calendar of **free and paid family activities for ages 0–15 in Espoo, Helsinki and Vantaa**. It covers **today through the end of next week** in Finnish local time.

- Pick a day, then filter by age, city, price or activity type. Share the URL to link to that day.
- Sort by recommendation or start time. Bookmarked events appear first and are saved in your browser.
- See the regional forecast when available, or add `?weather-preview=1` to preview it with sample data.

## Run locally

Requires **Node.js 22+**.

```sh
npm ci
npm run serve
```

Open [localhost:4173](http://localhost:4173). The site loads the checked-in snapshot from `data/activities.json` over HTTP.

Run `npm test` to check the collector and `npm run update` to refresh the snapshot locally. Set `NOW` to an ISO timestamp to reproduce a specific collection date.

## Deploy and update

- **Vercel** — Import the repository, select **Other**, leave the build command empty and use `.` as the output directory. With Git integration, snapshot commits trigger deployments.
- **GitHub Actions** — The collector runs daily at **01:00 Finnish time** and needs repository write access. To run it manually, go to **Actions → Update family activities → Run workflow**.
- If a feed fails, eligible prior listings from that feed are retained and marked stale. If all feeds fail, the snapshot file stays unchanged. GitHub Actions health checks report counts and warn when a city has no listings or listing volume drops sharply.

## Sources and ratings

- Listings come from Espoo Events and Helsinki Linked Events, including library listings, and from the public calendars of Vantaa (individual dated sessions), EMMA, Museo Leikki, MLL and Heureka. The collector also reads Helsinki City Museum programmes and opening hours, Lux Helsinki festival dates and Espoo youth centre holiday notices. Daily exceptions apply, and some providers may have no eligible sessions. Listings merge when start time, city, normalized venue and title match. Multi-day exhibitions show daily visiting or venue hours when available, mark estimates with ≈, omit closed days, and group listings with unknown hours separately. Dictionary-based English titles are labelled, and venue-based environment labels are estimates.
- Dated reschedules, museum open days and all-ages events are eligible. Cancelled events and undated postponements are excluded. Equivalent sessions share a card for one Helsinki calendar day. The calendar button adds the earliest visible session. Other start times appear below the main time. The next day has its own card.
- Photos come from the source listing, its API or the corresponding official page. Preserve supplied credits and licence metadata. When the photographer is missing, display the source. Leave a card without an image if no source photo is available.
- **Age and price** depend on organiser data. Events with unknown ages appear as possible matches under every age filter. Check the original event page for eligibility, fees and registration.
- **Recommendation stars** use a rules-based score that favours free active play and clear practical information. Each card shows its score breakdown under **Why this rating?**
