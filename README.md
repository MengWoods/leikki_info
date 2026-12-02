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
- **Feed failures** — If one feed fails, the collector retains eligible events from its previous snapshot, marks them outdated and reports the failure in Actions. If both feeds fail, it keeps the previous snapshot. The calendar warns when the snapshot is over 36 hours old or lacks full coverage through next week.

## Sources and ratings

- **Listings** come from the [Espoo Events API](https://api.espoo.fi/events/v1/) and [Linked Events API](https://api.hel.fi/linkedevents/v1/). The collector merges duplicates and includes scheduled public sessions at venues in the three cities. Vantaa has fewer listings, so its city calendar and other family venues are available in the link directory.
- **Age and price** depend on organiser data. Events with unknown ages appear as possible matches under every age filter. Check the original event page for eligibility, fees and registration.
- **Recommendation stars** use a rules-based score that favours free active play and clear practical information. Each card shows its score breakdown under **Why this rating?**
