import { request, httpUrl, errorMessage } from './http.js';
import { decodeEntities } from './html.js';

export function extractLocs(xml) {
  const source = xml.replace(/<!--[\s\S]*?-->/g, '');
  return [...source.matchAll(/<(?:[\w.-]+:)?loc\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?loc\s*>/gi)]
    .map((match) => match[1].split(/(<!\[CDATA\[[\s\S]*?\]\]>)/g)
      .map((part) => part.startsWith('<![CDATA[') ? part.slice(9, -3) : decodeEntities(part)).join('').trim());
}

export function matches(url, patterns = []) {
  const parsed = new URL(url);
  return patterns.some((pattern) => {
    pattern.lastIndex = 0;
    return pattern.test(parsed.pathname + parsed.search);
  });
}

export async function discover(site, options = {}) {
  const { sitemap, limit = 100, include = [], exclude = [], warn = () => {} } = options;
  const base = httpUrl(site);
  let roots = sitemap ? [sitemap] : [];
  if (!sitemap) {
    try {
      const robots = await request(new URL('/robots.txt', base), options);
      if (robots.status >= 200 && robots.status < 300) {
        roots = robots.text.split(/\r?\n/).flatMap((line) => {
          const match = line.match(/^\s*Sitemap:\s*([^#]+?)(?:\s*#.*)?$/i);
          return match ? [match[1].trim()].filter(Boolean) : [];
        });
      }
    } catch (error) {
      warn(`Could not read robots.txt: ${errorMessage(error)}`);
    }
    if (!roots.length) roots = ['/sitemap.xml'];
  }
  const visited = new Set();
  const seen = new Set();
  const urls = [];
  let truncated = false;
  async function visit(value, depth, parent) {
    if (truncated) return;
    let url;
    try { url = httpUrl(new URL(value, parent)).href; }
    catch { warn('Ignoring an invalid sitemap URL'); return; }
    if (visited.has(url)) return;
    if (depth > 3) { warn(`Sitemap depth limit reached: ${url}`); return; }
    visited.add(url);
    try {
      const result = await request(url, options);
      if (result.status < 200 || result.status >= 300) {
        warn(`Could not read sitemap: ${url} (HTTP ${result.status})`);
        return;
      }
      const xml = result.text.replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*<\?xml[\s\S]*?\?>/, '').trim();
      const root = xml.match(/^<(?:[\w.-]+:)?(sitemapindex|urlset)(?=[\s/>])/i)?.[1].toLowerCase();
      if (!root) { warn(`Sitemap XML not found: ${url}`); return; }
      for (const loc of extractLocs(xml)) {
        if (root === 'sitemapindex') {
          await visit(loc, depth + 1, result.url);
        } else {
          let page;
          try { page = httpUrl(loc); } catch { continue; }
          if (page.host !== base.host || seen.has(page.href)) continue;
          seen.add(page.href);
          if ((include.length && !matches(page, include)) || matches(page, exclude)) continue;
          if (urls.length === limit) { truncated = true; break; }
          urls.push(page.href);
        }
        if (truncated) break;
      }
    } catch (error) {
      warn(`Could not read sitemap: ${url}: ${errorMessage(error)}`);
    }
  }
  for (const root of roots) {
    await visit(root, 0, base);
    if (truncated) break;
  }
  if (truncated) warn(`The URL list was cut at --limit ${limit}`);
  return { urls, truncated };
}
