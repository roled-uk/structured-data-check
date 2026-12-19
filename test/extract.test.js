import test from 'node:test';
import assert from 'node:assert/strict';
import { extract, flatten, schemaContext, typesOf } from '../src/extract.js';
import { decodeEntities } from '../src/html.js';
import { auditPage } from '../src/validate.js';

test('extracts attribute orders, quotes, case, parameters, lines and multiple blocks', () => {
  const html = `<html>\n<script data-note="a > b" TYPE='Application/LD+JSON; charset=utf-8'>{"name":"A &amp; B"}</script>
<script async type=application/ld+json>{"name":"Example"}</script>
<script type="application/json">ignored</script></html>`;
  const result = extract(html);
  assert.equal(result.blocks.length, 2);
  assert.equal(result.blocks[0].line, 2);
  assert.equal(result.blocks[0].data.name, 'A &amp; B');
  assert.equal(result.blocks[1].number, 2);
  assert.equal(result.findings.length, 0);
});

test('strips comment and CDATA wrappers without decoding JSON contents', () => {
  for (const text of ['<!-- {"name":"Example"} -->', '<![CDATA[{"name":"Example"}]]>', '<!-- <![CDATA[{"name":"Example"}]]> -->']) {
    assert.equal(extract(`<script type="application/ld+json">${text}</script>`).blocks[0].data.name, 'Example');
  }
  const value = '<!-- text --> <![CDATA[text]]> &quot;';
  assert.equal(extract(`<script type="application/ld+json">${JSON.stringify({ value })}</script>`).blocks[0].data.value, value);
});

test('ignores scripts and markup inside comments and raw-text elements', () => {
  const fake = '<script type="application/ld+json">{}</script>';
  const result = extract(`<!-- ${fake} --><textarea>${fake}</textarea><style>${fake}</style><script>const text = '<div itemscope>';</script><div data-note="typeof=Example">Example</div>`);
  assert.equal(result.blocks.length, 0);
  assert.deepEqual(result.findings.map((finding) => finding.code), ['no-structured-data']);
});

test('invalid JSON includes parser message and correct block number, then continues', () => {
  const result = extract('<script type="application/ld+json">{}</script><script type="application/ld+json">{"x":}</script><script type="application/ld+json">[]</script>');
  let parserMessage;
  try { JSON.parse('{"x":}'); } catch (error) { parserMessage = error.message; }
  assert.equal(result.findings[0].severity, 'error');
  assert.equal(result.findings[0].message, `JSON-LD block 2: ${parserMessage}`);
  assert.equal(result.blocks.length, 3);
  assert.deepEqual(result.blocks[2].data, []);
  assert.equal(extract('<script type="application/ld+json">&quot;Example&quot;</script>').findings[0].code, 'invalid-json');
});

test('flattens arrays, graphs and nested typed objects with inherited contexts', () => {
  const data = [{ '@context': { '@vocab': 'https://schema.org/' }, '@graph': [
    { '@type': ['https://schema.org/Article', 'http://schema.org/BlogPosting'], author: { '@type': 'Person', name: 'Example' }, mainEntity: { '@type': 'Question' } },
    { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem' }] },
  ] }];
  const items = flatten(data);
  assert.deepEqual(items.map((item) => item.types[0]), ['Article', 'Person', 'Question', 'BreadcrumbList', 'ListItem']);
  assert.ok(items.every((item) => schemaContext(item.context)));
  assert.equal(items[1].property, 'author');
  assert.equal(items[1].parent, items[0].data);
  assert.deepEqual(typesOf(4), []);
  assert.deepEqual(flatten([null, 3, 'Example']), []);
});

test('schema.org contexts accept supported forms and reject unrelated contexts', () => {
  for (const context of ['http://schema.org', 'https://schema.org/', { '@vocab': 'https://schema.org' }, ['https://example.com', 'https://schema.org']]) assert.ok(schemaContext(context));
  for (const context of [undefined, null, 'https://schema.org.example.com', {}, { '@vocab': 'https://example.org' }]) assert.equal(schemaContext(context), false);
  const wrap = (data) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
  assert.ok(auditPage(wrap({ '@type': 'Person', name: 'Example' }), 'https://example.com').items[0].findings.some((finding) => finding.code === 'invalid-context'));
  const nested = auditPage(wrap({ '@context': 'https://schema.org', '@type': 'Article', author: { '@context': 'https://example.net', '@type': 'Person', name: 'Example' } }), 'https://example.com');
  assert.ok(nested.items[1].findings.some((finding) => finding.code === 'invalid-context'));
});

test('detects Microdata and RDFa attributes and distinguishes absent structured data', () => {
  for (const attr of ['itemscope', 'ITEMTYPE="https://schema.org/Person"', 'typeof="Person"', 'vocab="https://schema.org"']) {
    const result = extract(`<div ${attr}>Example</div>`);
    assert.equal(result.hasStructuredData, true);
    assert.deepEqual(result.findings.map((finding) => finding.code), ['unchecked-markup']);
    assert.equal(result.findings[0].severity, 'info');
  }
  assert.equal(extract('<p>Example</p>').hasStructuredData, false);
  assert.equal(extract('<p>Example</p>').findings[0].severity, 'info');
});

test('type selection normalises schema prefixes and retains malformed block errors', () => {
  const result = auditPage('<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Person"},{"@type":"WebSite"}]}</script><script type="application/ld+json">broken</script>', 'https://example.com', { type: ['https://schema.org/Person'] });
  assert.equal(result.items.length, 1);
  assert.deepEqual(result.items[0].types, ['Person']);
  assert.equal(result.findings[0].code, 'invalid-json');
  assert.equal(result.items[0].line, 1);
  const multi = auditPage('<script type="application/ld+json">{"@context":"https://schema.org","@type":["Answer","Person"],"text":"Example"}</script>', 'https://example.com', { type: ['Answer'] });
  assert.deepEqual(multi.items[0].types, ['Answer']);
  assert.deepEqual(multi.items[0].findings, []);
});

test('decodes sitemap named and numeric entities safely and only once', () => {
  assert.equal(decodeEntities('&amp;&lt;&gt;&quot;&apos;&nbsp;&#65;&#x1F600;'), '&<>"\'\u00a0A😀');
  assert.equal(decodeEntities('&amp;lt;&unknown;&#x110000;&#0;&#55296;'), '&lt;&unknown;\ufffd\ufffd\ufffd');
});
