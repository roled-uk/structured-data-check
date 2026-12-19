import { request, httpUrl, errorMessage } from './http.js';
import { discover, matches } from './sitemap.js';
import { auditPage } from './validate.js';

async function readPage(url, options) {
  try {
    const response = await request(url, options);
    if (response.status < 200 || response.status >= 300) return { reason: `HTTP ${response.status}` };
    if (!/^(text\/html|application\/xhtml\+xml)(?:\s*;|\s*$)/i.test(response.headers.get('content-type') || '')) {
      return { reason: 'Non-HTML content type' };
    }
    return { resolvedUrl: response.url, ...auditPage(response.text, response.url, options) };
  } catch (error) {
    return { reason: errorMessage(error) };
  }
}

function explicitPages(options) {
  const { page, limit = 100, include = [], exclude = [], warn = () => {} } = options;
  const filtered = [...new Set(page.map((url) => httpUrl(url).href))]
    .filter((url) => (!include.length || matches(url, include)) && !matches(url, exclude));
  const truncated = filtered.length > limit;
  if (truncated) warn(`The URL list was cut at --limit ${limit}`);
  return { urls: filtered.slice(0, limit), truncated };
}

function summarise(pages, skipped, findings) {
  const summary = { pagesChecked: pages.length, pagesSkipped: skipped.length,
    pagesWithStructuredData: pages.filter((page) => page.hasStructuredData).length,
    itemsByType: {}, errors: 0, warnings: 0, info: 0, commonCodes: [] };
  const counts = new Map();
  for (const page of pages) {
    for (const item of page.items) {
      for (const type of item.types) Object.defineProperty(summary.itemsByType, type, {
        value: (Object.hasOwn(summary.itemsByType, type) ? summary.itemsByType[type] : 0) + 1, enumerable: true, configurable: true,
      });
    }
  }
  for (const finding of [...findings, ...pages.flatMap((page) => [...page.findings, ...page.items.flatMap((item) => item.findings)])]) {
    summary[{ error: 'errors', warning: 'warnings', info: 'info' }[finding.severity]]++;
    counts.set(finding.code, (counts.get(finding.code) || 0) + 1);
  }
  summary.commonCodes = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3).map(([code, count]) => ({ code, count }));
  return summary;
}

export async function run(site, options = {}) {
  const notices = [];
  const warn = options.warn || (() => {});
  options = { ...options, warn: (message) => { notices.push(message); warn(message); } };
  const { concurrency = 4, progress = () => {} } = options;
  const { urls, truncated } = options.page?.length ? explicitPages(options) : await discover(site, options);
  progress(`Found ${urls.length} page URLs; reading pages`);
  const results = new Array(urls.length);
  let next = 0;
  async function worker() {
    while (next < urls.length) {
      const index = next++;
      results[index] = await readPage(urls[index], options);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
  const pages = [];
  const skipped = [];
  for (const [index, url] of urls.entries()) {
    const result = results[index];
    if (result.reason) skipped.push({ url, reason: result.reason });
    else pages.push({ url, ...result });
  }
  progress(`Checked ${pages.length} pages; skipped ${skipped.length}`);
  const findings = [];
  if (pages.some((page) => page.items.some((item) => item.types.includes('FAQPage')))) findings.push({
    severity: 'info', code: 'faq-eligibility',
    message: 'Google stopped showing FAQ rich results in Search in May 2026 (they were limited to well-known government and health sites from 2023). FAQPage markup is still valid but no longer earns a rich result.',
  });
  if (!urls.length) throw new Error('No page URLs found; provide --page or a readable sitemap.');
  if (!pages.length) throw new Error(`No HTML pages checked: ${skipped.map((page) => `${page.url}: ${page.reason}`).join('; ')}`);
  return { summary: summarise(pages, skipped, findings), findings, notices, pages, skipped, truncated };
}
