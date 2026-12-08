# Job Search Pro

Job Search Pro is a Chrome extension that opens LinkedIn job searches for multiple locations and keeps your job titles, locations, saved searches, and search history in your browser.

![Job Search Pro showing saved searches and recent search history](docs/images/job-search-pro-saved-history.jpg)

## Install in Chrome

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode**, then click **Load unpacked**.
3. Select this project's `dist` folder. If you downloaded a ZIP, extract it and select the folder containing `manifest.json`. To create `dist` from source, follow the build instructions below.
4. Open **Job Search Pro** from Chrome's Extensions menu.

The first search starts with three example job titles and Paris, Île-de-France, and Lyon. The default filters show jobs posted in the past 24 hours, with the most recent first. Use the library buttons beside **Job titles** and **Locations** to manage entries. Click the × on a tag to deselect it. Use the library to delete entries. You can view results and apply for jobs on LinkedIn.

## Development and testing

Use Node.js 20.19+ or 22.12+ and pnpm.

Install dependencies and build the extension:

```sh
pnpm install
pnpm build
```

To preview the interface locally, run:

```sh
pnpm dev --host 127.0.0.1 --port 4173
```

Open [the local preview](http://127.0.0.1:4173/popup.html). The preview uses its own browser storage, and the browser's pop-up settings may limit opening several tabs. Load `dist` in Chrome to test the extension's service worker, storage, and tab creation. After rebuilding, click **Reload** on the extension's card in `chrome://extensions`.

Run the tests:

```sh
pnpm test
pnpm exec playwright install chromium --no-shell
pnpm test:e2e
```

- `src/core/search.ts` builds Boolean queries, normalizes search criteria, and defines the LinkedIn URL parameters.
- `src/core/controller.ts` and `src/service-worker.ts` update local data, create tabs, and record launch progress.
- `src/components/` contains the search, saved searches, history, settings, and dialogs.
- Playwright runs the built extension in an isolated browser profile. It blocks requests to LinkedIn and inspects the tabs and URLs the extension creates.

## Search compatibility

The built-in locations use verified LinkedIn location IDs. For a custom location, select it in LinkedIn Jobs, then choose **Import current location** in the extension. You can also paste a LinkedIn Jobs search link with a selected location in the same dialog. The saved ID is used for future searches. LinkedIn may ignore locations sent by name alone.

LinkedIn may apply filters and sorting differently depending on your account and the search interface. Minute-level and other custom date ranges rely on URL parameters. Job Search Pro validates the search links and reports which tabs Chrome opened. Check the LinkedIn results page to see which filters were applied.

Under **Advanced filters**, you can add contract keywords in any language. The extension combines the selected terms with Boolean OR so LinkedIn can match any of them in a job description. [LinkedIn filter help](https://www.linkedin.com/help/linkedin/answer/a507441/filter-and-sort-job-search-results) · [LinkedIn Boolean search help](https://www.linkedin.com/help/learning/answer/a524335)

## Local data

Contract keywords are stored locally and included in JSON backups. In **Settings**, you can import or export a backup, clear search history, or reset local data. [Privacy Policy](PRIVACY.md)

Job highlighting is off by default. Enable it under **Settings → LinkedIn Jobs** to highlight Promoted and Applied cards. Chrome requests LinkedIn site access when you first enable the feature. This preference is stored in the current browser and excluded from backups.

## Feedback

Report bugs or ask questions in [GitHub Issues](https://github.com/Yusup64/job-search-pro/issues).
