import test from 'node:test';
import assert from 'node:assert/strict';
import { main, parseArgs } from '../src/cli.js';
import { report } from '../src/report.js';

const finding = (severity) => ({ severity, code: 'example-code', message: 'Example finding.' });
const result = (errors = 0, warnings = 0) => ({ summary: { pagesChecked: 1, pagesSkipped: 1, pagesWithStructuredData: 1, itemsByType: { Person: 1 }, errors, warnings, info: 1, commonCodes: [{ code: 'example-code', count: 1 }] }, findings: [finding('info')], notices: ['Example notice.'], pages: [{ url: 'https://example.com', findings: [], items: [{ types: ['Person'], line: 3, block: 2, findings: errors ? [finding('error')] : warnings ? [finding('warning')] : [] }] }], skipped: [{ url: 'https://example.com/skip', reason: 'HTTP 404' }], truncated: false });

async function invoke(args, data = result(), env = {}) {
  let stdout = '';
  let stderr = '';
  let calls = 0;
  const code = await main(args, { env, stdout: { isTTY: true, write: (text) => { stdout += text; } }, stderr: { write: (text) => { stderr += text; } }, runImpl: async () => { calls++; return data; } });
  return { code, stdout, stderr, calls };
}

test('option defaults and every supported value option', () => {
  const defaults = parseArgs(['https://example.com']);
  assert.equal(defaults.site, 'https://example.com/');
  assert.deepEqual(defaults.options, { page: [], include: [], exclude: [], type: [], limit: 100, concurrency: 4, timeout: 10000, failOn: 'error' });
  const { options } = parseArgs(['https://example.com', '--sitemap', 'https://example.com/map.xml', '--page', 'https://example.org/one', '--page', 'https://example.org/two', '--limit', '2', '--concurrency', '1', '--timeout', '50', '--include', 'one', '--include', 'two', '--exclude', 'skip', '--exclude', 'other', '--type', 'Article', '--type', 'Person', '--fail-on', 'warning', '--json', '--no-colour']);
  assert.equal(options.sitemap, 'https://example.com/map.xml');
  assert.equal(options.page.length, 2);
  assert.equal(options.include.length, 2);
  assert.equal(options.exclude.length, 2);
  assert.deepEqual(options.type, ['Article', 'Person']);
  assert.equal(options.limit, 2);
  assert.equal(options.concurrency, 1);
  assert.equal(options.timeout, 50);
  assert.equal(options.failOn, 'warning');
  assert.equal(options.json, true);
  assert.equal(options.noColour, true);
  assert.equal(parseArgs(['--page', 'https://example.org/one']).site, 'https://example.org/one');
  assert.equal(parseArgs(['--sitemap', 'https://example.net/map.xml']).site, 'https://example.net/map.xml');
});

test('usage errors reject unknown flags, invalid values, missing values and unsafe URLs', async () => {
  const cases = [[], ['--unknown'], ['https://example.com', 'https://example.org'], ['--page'], ['--limit', '--json'], ['--fail-on', 'info'], ['--include', '['], ['--exclude', '['], ['ftp://example.com'], ['--page', 'https://name:secret@example.com'], ['--sitemap', 'file:///example'], ['--json=true'], ['https://example.com', '--timeout', '2147483648']];
  for (const option of ['--limit', '--concurrency', '--timeout']) for (const value of ['0', '-1', '1.5', 'NaN', '9007199254740992']) cases.push(['https://example.com', option, value]);
  for (const args of cases) {
    assert.throws(() => parseArgs(args));
    const output = await invoke(args);
    assert.equal(output.code, 2, JSON.stringify(args));
    assert.equal(output.calls, 0);
    assert.equal(output.stdout, '');
    assert.match(output.stderr, /^structured-data-check: /);
  }
});

test('help and short help print usage and two examples without running', async () => {
  for (const option of ['--help', '-h']) {
    const output = await invoke([option]);
    assert.equal(output.code, 0);
    assert.equal(output.calls, 0);
    assert.match(output.stdout, /^Usage:/);
    assert.match(output.stdout, /structured-data-check https:\/\/example.com --limit 20/);
    assert.match(output.stdout, /structured-data-check --page https:\/\/example.org\/article --type Article --json/);
    assert.equal(output.stderr, '');
  }
});

test('exit codes implement error, warning and none thresholds including info notes', async () => {
  for (const [level, errors, warnings, expected] of [['error', 1, 0, 1], ['error', 0, 1, 0], ['warning', 0, 1, 1], ['warning', 1, 0, 1], ['warning', 0, 0, 0], ['none', 1, 1, 0]]) {
    assert.equal((await invoke(['https://example.com', '--fail-on', level], result(errors, warnings))).code, expected);
  }
  assert.equal((await invoke(['https://example.com'], result(1))).code, 1);
  let stdout = '';
  let stderr = '';
  assert.equal(await main(['https://example.com'], { stdout: { write: (text) => { stdout += text; } }, stderr: { write: (text) => { stderr += text; } }, runImpl: async () => { throw new Error('Example runtime failure'); } }), 2);
  assert.equal(stdout, '');
  assert.match(stderr, /Example runtime failure/);
});

test('JSON output is exactly one document, including notices, skips and all findings', async () => {
  const data = result(1, 1);
  const output = await invoke(['https://example.com', '--json'], data);
  assert.deepEqual(JSON.parse(output.stdout), data);
  assert.equal(output.stderr, '');
  assert.equal(output.stdout.includes('\u001b['), false);
});

test('text report includes item location, findings, skips, counts and top codes', () => {
  const text = report(result(1));
  for (const expected of ['Person (JSON-LD block 2, HTML line 3)', 'error [example-code] Example finding.', 'Skipped https://example.com/skip: HTTP 404', '1 pages checked', '1 with structured data', 'Items by type: Person 1', 'Top codes: example-code 1', 'Notice: Example notice.']) assert.ok(text.includes(expected), expected);
  assert.match(report(result()), /No findings\./);
});

test('no-colour and NO_COLOR disable ANSI colour even in a terminal', async () => {
  assert.ok((await invoke(['https://example.com'], result(1))).stdout.includes('\u001b['));
  assert.equal((await invoke(['https://example.com', '--no-colour'], result(1))).stdout.includes('\u001b['), false);
  assert.equal((await invoke(['https://example.com'], result(1), { NO_COLOR: '' })).stdout.includes('\u001b['), false);
});
