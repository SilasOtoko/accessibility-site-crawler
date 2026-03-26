#!/usr/bin/env node

/**
 * axe-core site accessibility auditor
 * Usage: node audit.js <start-url> [max-pages] [output-file]
 *
 * Examples:
 *   node audit.js https://www.aavld.org
 *   node audit.js https://www.aavld.org 50
 *   node audit.js https://www.aavld.org 100 my-audit.csv
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const axePath = require.resolve('axe-core');

// ── Config ────────────────────────────────────────────────────────────────────

const START_URL   = process.argv[2];
const MAX_PAGES   = parseInt(process.argv[3] || '100', 10);
const OUTPUT_FILE = process.argv[4] || `audit-${new Date().toISOString().slice(0, 10)}.csv`;
const DELAY_MS    = 600; // pause between pages (ms) — be polite to the server
const PAGE_TIMEOUT = 30000;

// ── Helpers ───────────────────────────────────────────────────────────────────

function getOrigin(url) {
  try { return new URL(url).origin; } catch { return null; }
}

function normalizeUrl(href, base) {
  try {
    const u = new URL(href, base);
    u.hash = '';
    // Drop query strings that look like Joomla component params (noisy, often duplicates)
    if (u.searchParams.has('option') && u.searchParams.has('view')) {
      // Keep Joomla component URLs but deduplicate by stripping Itemid
      u.searchParams.delete('Itemid');
    }
    return u.href;
  } catch { return null; }
}

function csvEscape(val) {
  if (val == null) return '""';
  return '"' + String(val).replace(/"/g, '""') + '"';
}

function csvRow(fields) {
  return fields.map(csvEscape).join(',') + '\n';
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  if (!START_URL) {
    console.error('Usage: node audit.js <start-url> [max-pages] [output-file]');
    console.error('Example: node audit.js https://www.aavld.org 100 audit.csv');
    process.exit(1);
  }

  const origin = getOrigin(START_URL);
  if (!origin) {
    console.error('Invalid URL:', START_URL);
    process.exit(1);
  }

  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('  axe-core Accessibility Auditor');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`  Start URL : ${START_URL}`);
  console.log(`  Max pages : ${MAX_PAGES}`);
  console.log(`  Output    : ${OUTPUT_FILE}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  const visited = new Set();
  const queue   = [normalizeUrl(START_URL, START_URL)];

  // Totals for summary
  const totals = { critical: 0, serious: 0, moderate: 0, minor: 0, pages: 0, errors: 0 };

  // Open output CSV
  const out = fs.createWriteStream(OUTPUT_FILE, { encoding: 'utf8' });
  out.write(csvRow([
    'Page URL',
    'Violation ID',
    'Severity',
    'Rule Description',
    'WCAG / Tags',
    'HTML Element (truncated)',
    'Fix Summary',
    'Help URL',
  ]));

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (compatible; axe-audit-bot/1.0)',
  });

  while (queue.length > 0 && totals.pages < MAX_PAGES) {
    const url = queue.shift();
    if (!url || visited.has(url)) continue;
    visited.add(url);
    totals.pages++;

    const pageLabel = `[${totals.pages}/${MAX_PAGES}]`;
    process.stdout.write(`${pageLabel} ${url} ... `);

    let page;
    try {
      page = await context.newPage();

      // Suppress console noise from the audited page
      page.on('console', () => {});
      page.on('pageerror', () => {});

      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: PAGE_TIMEOUT });

      // ── Crawl: collect internal links ──────────────────────────────────────
      const hrefs = await page.$$eval('a[href]', els => els.map(a => a.href));
      for (const href of hrefs) {
        const normalized = normalizeUrl(href, url);
        if (normalized && normalized.startsWith(origin) && !visited.has(normalized)) {
          if (!queue.includes(normalized)) queue.push(normalized);
        }
      }

      // ── Audit: run axe-core ────────────────────────────────────────────────
      await page.addScriptTag({ path: axePath });
      const results = await page.evaluate(async () => {
        return await window.axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'] },
        });
      });

      let pageViolations = 0;
      for (const violation of results.violations) {
        const tags = violation.tags
          .filter(t => t.startsWith('wcag') || t.startsWith('best-practice'))
          .join('; ');
        for (const node of violation.nodes) {
          out.write(csvRow([
            url,
            violation.id,
            violation.impact || '',
            violation.description,
            tags,
            (node.html || '').slice(0, 300),
            node.failureSummary ? node.failureSummary.replace(/\n/g, ' ') : '',
            violation.helpUrl,
          ]));
          pageViolations++;
          totals[violation.impact] = (totals[violation.impact] || 0) + 1;
        }
      }

      console.log(`${pageViolations} violation${pageViolations !== 1 ? 's' : ''}`);

    } catch (err) {
      console.log(`ERROR — ${err.message.split('\n')[0]}`);
      totals.errors++;
    } finally {
      if (page) await page.close().catch(() => {});
    }

    if (queue.length > 0) await sleep(DELAY_MS);
  }

  await browser.close();
  out.end();

  // ── Summary ────────────────────────────────────────────────────────────────
  const totalViolations = (totals.critical || 0) + (totals.serious || 0) +
                          (totals.moderate || 0) + (totals.minor || 0);
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('  Audit Complete');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`  Pages audited  : ${totals.pages}`);
  console.log(`  Pages errored  : ${totals.errors}`);
  console.log(`  Total violations: ${totalViolations}`);
  console.log(`    Critical : ${totals.critical || 0}`);
  console.log(`    Serious  : ${totals.serious  || 0}`);
  console.log(`    Moderate : ${totals.moderate || 0}`);
  console.log(`    Minor    : ${totals.minor    || 0}`);
  console.log(`\n  Output saved to: ${OUTPUT_FILE}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
}

main().catch(err => {
  console.error('\nFatal error:', err.message);
  process.exit(1);
});
