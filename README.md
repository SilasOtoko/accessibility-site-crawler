# axe-core Site Accessibility Auditor

Crawls all pages of a website, runs [axe-core](https://github.com/dequelabs/axe-core) accessibility checks on each one, and writes every violation to a CSV file.

Checks against **WCAG 2.0 A/AA**, **WCAG 2.1 AA**, and axe's **best-practice** rules.

---

## Requirements

- [Node.js](https://nodejs.org/) v18 or higher
- Internet access (to reach the site being audited)

---

## First-Time Setup

From the `axe-audit` folder in your terminal:

```bash
npm install
```

This installs two dependencies: `playwright` (headless browser) and `axe-core` (accessibility engine). It will also download a headless Chrome binary the first time (~100 MB).

---

## Usage

```bash
node audit.js <start-url> [max-pages] [output-file]
```

| Argument | Required | Default | Description |
|---|---|---|---|
| `start-url` | Yes | — | The URL to start crawling from |
| `max-pages` | No | `100` | Maximum number of pages to audit |
| `output-file` | No | `audit-YYYY-MM-DD.csv` | Name of the CSV output file |

### Examples

```bash
# Audit up to 100 pages, output named by today's date
node audit.js https://www.aavld.org

# Audit up to 50 pages
node audit.js https://www.aavld.org 50

# Audit up to 200 pages, save to a specific file
node audit.js https://www.aavld.org 200 aavld-audit.csv
```

---

## Output

The CSV file will be created in the same folder where you run the command. Each row represents one violation instance, with these columns:

| Column | Description |
|---|---|
| Page URL | The page where the violation was found |
| Violation ID | axe rule ID (e.g. `color-contrast`, `image-alt`) |
| Severity | `critical`, `serious`, `moderate`, or `minor` |
| Rule Description | Plain-English description of the rule |
| WCAG / Tags | Relevant WCAG criteria and tags (e.g. `wcag2aa`, `wcag143`) |
| HTML Element | The offending HTML snippet (truncated to 300 chars) |
| Fix Summary | Plain-English description of what needs to be fixed |
| Help URL | Link to axe documentation for this rule |

---

## How It Works

1. Opens a headless Chrome browser and navigates to the start URL
2. Collects all internal links on the page and adds them to a queue
3. Repeats for each page in the queue (up to `max-pages`)
4. On each page, injects and runs axe-core to detect accessibility violations
5. Writes each violation to the CSV in real time
6. Waits 600ms between pages to avoid overloading the server

The crawler only follows links within the same domain — it will not follow outbound links to external sites (e.g. MemberClicks, journal sites, etc.).

---

## Limitations

**Login-protected pages** — pages behind a member login (such as MemberClicks-gated content) will not be auditable without additional configuration. The crawler will hit the login wall and either skip the page or audit the login page itself.

**JavaScript-heavy content** — the crawler waits for `domcontentloaded` before running axe. If a page relies heavily on JavaScript to render content after load, some elements may not be present during the audit. Increase the `PAGE_TIMEOUT` value at the top of `audit.js` if pages are timing out.

**Iframe content** — axe-core does not cross iframe boundaries by default. Content embedded in iframes (e.g. a Job Target career board embed) will not be included in results.

**Dynamic/paginated content** — content that only appears after user interaction (modals, accordions, dropdowns) will not be tested unless it is present on initial page load.

---

## Tips

- Run the audit during off-peak hours if auditing a live production site.
- Open the CSV in Excel or Google Sheets and filter by **Severity** to prioritize critical and serious issues first.
- The **Violation ID** column is useful for grouping — sort by it to see all instances of the same rule across the whole site at once.
- The **Help URL** column links directly to axe's documentation for every rule, with guidance on how to fix it.
