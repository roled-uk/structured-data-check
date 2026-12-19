import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { gzipSync } from 'node:zlib';
import { request, httpUrl } from '../src/http.js';
import { discover, extractLocs, matches } from '../src/sitemap.js';
import { run } from '../src/run.js';
import { main } from '../src/cli.js';

const html = (data) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...data })}</script>`;

async function serve(t, handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}

test('request uses safe GET, versioned User-Agent, timeout and gzip decoding', async () => {
  let calls = 0;
  const result = await request('https://example.com/file.gz#fragment', { timeout: 1234, fetchImpl: async (url, options) => {
    calls++;
    assert.equal(url, 'https://example.com/file.gz');
    assert.equal(options.method, 'GET');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.headers['User-Agent'], 'structured-data-check/1.0.0');
    assert.ok(options.signal instanceof AbortSignal);
    return new Response(gzipSync('Example'), { status: 200 });
  } });
  assert.equal(result.text, 'Example');
  assert.equal(calls, 1);
  assert.equal((await request('https://example.com', { fetchImpl: async () => new Response('Already decoded', { headers: { 'content-encoding': 'gzip' } }) })).text, 'Already decoded');
  await assert.rejects(request('https://example.com', { timeout: 5, fetchImpl: async (url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
  }) }), /timed out after 5 ms/);
});

test('request rejects credentials and unsupported protocols before fetching', async () => {
  let calls = 0;
  for (const value of ['https://name:secret@example.com', 'ftp://example.com', 'file:///example', 'not a URL']) {
    await assert.rejects(request(value, { fetchImpl: async () => { calls++; } }));
  }
  assert.equal(calls, 0);
  assert.equal(httpUrl('https://example.com/path#item').href, 'https://example.com/path');
});

test('sitemap entity extraction handles namespaces, CDATA and commented locations', () => {
  assert.deepEqual(extractLocs('<urlset><!-- <loc>https://example.net</loc> --><x:loc>https://example.com/?a=1&amp;b=&#50;</x:loc><loc><![CDATA[https://example.org/?a=1&b=2]]></loc></urlset>'), ['https://example.com/?a=1&b=2', 'https://example.org/?a=1&b=2']);
  assert.equal(matches('https://example.com/page?q=1', [/q=1/g]), true);
  assert.equal(matches('https://example.com/page?q=1', [/example\.com/]), false);
});

test('local sitemap run checks HTML, skips other responses and summarises items and FAQ once', async (t) => {
  const seen = [];
  const base = await serve(t, (req, res) => {
    seen.push({ path: req.url, agent: req.headers['user-agent'], credentials: req.headers.authorization });
    if (req.url === '/robots.txt') return res.end('Sitemap: /index.xml');
    if (req.url === '/index.xml') return res.end('<sitemapindex><sitemap><loc>/pages.xml</loc></sitemap></sitemapindex>');
    if (req.url === '/pages.xml') return res.end(`<urlset>${['/one', '/two', '/plain', '/missing', '/empty', '/rdf'].map((path) => `<url><loc>${base}${path}</loc></url>`).join('')}</urlset>`);
    if (req.url === '/missing') { res.writeHead(404); return res.end('Missing'); }
    if (req.url === '/plain') { res.setHeader('Content-Type', 'text/plain'); return res.end('Example'); }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.url === '/empty') return res.end('<p>Example</p>');
    if (req.url === '/rdf') return res.end('<div vocab="https://schema.org">Example</div>');
    res.end(html({ '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'Example?', acceptedAnswer: { '@type': 'Answer', text: 'Example.' } }] }));
  });
  const result = await run(base);
  assert.equal(result.summary.pagesChecked, 4);
  assert.equal(result.summary.pagesSkipped, 2);
  assert.equal(result.summary.pagesWithStructuredData, 3);
  assert.deepEqual(result.summary.itemsByType, { FAQPage: 2, Question: 2, Answer: 2 });
  assert.equal(result.summary.errors, 0);
  assert.equal(result.summary.warnings, 0);
  assert.equal(result.summary.info, 3);
  assert.deepEqual(result.findings.map((finding) => finding.code), ['faq-eligibility']);
  assert.ok(result.skipped.some((page) => page.reason === 'HTTP 404'));
  assert.ok(result.skipped.some((page) => page.reason === 'Non-HTML content type'));
  assert.ok(result.summary.commonCodes.some(({ code }) => code === 'no-structured-data'));
  assert.ok(seen.every((entry) => entry.agent === 'structured-data-check/1.0.0' && entry.credentials === undefined));
  assert.equal(seen.filter((entry) => entry.path === '/robots.txt').length, 1);
  let stdout = '';
  let stderr = '';
  assert.equal(await main([base, '--json'], { stdout: { write: (text) => { stdout += text; } }, stderr: { write: (text) => { stderr += text; } } }), 0);
  assert.equal(JSON.parse(stdout).summary.pagesChecked, 4);
  assert.equal(stderr, '');
});

test('explicit pages bypass sitemap, deduplicate, filter, limit and retain input order', async () => {
  const seen = [];
  const notices = [];
  const result = await run(undefined, { page: ['https://example.com/a?check=1', 'https://example.com/a?check=1', 'https://example.com/b?check=1', 'https://example.com/c?check=1', 'https://example.com/skip?check=1'],
    include: [/check=1/], exclude: [/skip/], limit: 2, concurrency: 1, warn: (message) => notices.push(message),
    fetchImpl: async (url) => { seen.push(url); return new Response(html({ '@type': 'Person', name: 'Example' }), { headers: { 'content-type': 'application/xhtml+xml' } }); },
  });
  assert.deepEqual(seen, ['https://example.com/a?check=1', 'https://example.com/b?check=1']);
  assert.deepEqual(result.pages.map((page) => page.url), seen);
  assert.equal(result.truncated, true);
  assert.match(notices[0], /--limit 2/);
  assert.deepEqual(result.notices, notices);
  assert.equal(result.summary.warnings, 6);
});

test('page requests respect concurrency and retain order despite completion order', async () => {
  let active = 0;
  let maximum = 0;
  const page = ['a', 'b', 'c', 'd'].map((path) => `https://example.com/${path}`);
  const result = await run(undefined, { page, concurrency: 2, fetchImpl: async (url) => {
    active++;
    maximum = Math.max(maximum, active);
    await new Promise((resolve) => setTimeout(resolve, url.endsWith('/a') ? 15 : 1));
    active--;
    return new Response('<p>Example</p>', { headers: { 'content-type': 'text/html' } });
  } });
  assert.equal(maximum, 2);
  assert.deepEqual(result.pages.map((entry) => entry.url), page);
});

test('sitemap override, filters, same host, duplicates, cycles, fallback and truncation', async () => {
  const seen = [];
  const notices = [];
  const responses = {
    'https://example.com/robots.txt': { text: 'No sitemap here' },
    'https://example.com/sitemap.xml': { text: '<sitemapindex><loc>/sitemap.xml</loc><loc>/pages.xml</loc></sitemapindex>' },
    'https://example.com/pages.xml': { text: '<urlset><loc>https://example.org/other</loc><loc>https://example.com/a?yes=1</loc><loc>https://example.com/a?yes=1</loc><loc>https://example.com/skip?yes=1</loc><loc>https://example.com/b?yes=1</loc><loc>https://example.com/c?yes=1</loc></urlset>' },
  };
  const fetchImpl = async (url) => {
    seen.push(url);
    assert.ok(Object.hasOwn(responses, url), `Unexpected request: ${url}`);
    return new Response(responses[url].text);
  };
  const result = await discover('https://example.com', { fetchImpl, include: [/yes=1/], exclude: [/skip/], limit: 1, warn: (message) => notices.push(message) });
  assert.deepEqual(result.urls, ['https://example.com/a?yes=1']);
  assert.equal(result.truncated, true);
  assert.equal(seen.filter((url) => url.endsWith('/sitemap.xml')).length, 1);
  assert.match(notices[0], /--limit 1/);
  seen.length = 0;
  await discover('https://example.com', { fetchImpl, sitemap: 'https://example.com/pages.xml' });
  assert.deepEqual(seen, ['https://example.com/pages.xml']);
});

test('redirected HTML resolves relative values against its final URL', async (t) => {
  const base = await serve(t, (req, res) => {
    if (req.url === '/old') { res.writeHead(302, { Location: '/new/page' }); return res.end(); }
    res.setHeader('content-type', 'text/html');
    res.end(html({ '@type': 'Person', name: 'Example', image: 'photo.jpg' }));
  });
  const result = await run(base, { page: [base + '/old'] });
  assert.equal(result.pages[0].resolvedUrl, base + '/new/page');
  assert.ok(result.pages[0].items[0].findings.some((finding) => finding.message.includes(base + '/new/photo.jpg')));
});

test('request failures are skipped with reasons; discovery and complete failures are runtime errors', async () => {
  const fetchImpl = async (url) => {
    if (url.endsWith('/broken')) throw new Error('Example request failed');
    return new Response('<p>Example</p>', { headers: { 'content-type': 'text/html' } });
  };
  const result = await run(undefined, { page: ['https://example.com/ok', 'https://example.com/broken'], fetchImpl });
  assert.equal(result.skipped[0].reason, 'Example request failed');
  await assert.rejects(run(undefined, { page: ['https://example.com/broken'], fetchImpl }), /No HTML pages checked.*Example request failed/);
  await assert.rejects(run('https://example.com', { fetchImpl: async () => new Response('Missing', { status: 404 }) }), /No page URLs found/);
});

test('type filtering excludes other items from counts, findings and FAQ note', async () => {
  const result = await run(undefined, { page: ['https://example.com'], type: ['Person'], fetchImpl: async () => new Response(html({ '@graph': [{ '@type': 'FAQPage' }, { '@type': 'Person', name: 'Example' }] }), { headers: { 'content-type': 'text/html' } }) });
  assert.deepEqual(result.summary.itemsByType, { Person: 1 });
  assert.equal(result.summary.errors, 0);
  assert.deepEqual(result.findings, []);
});
