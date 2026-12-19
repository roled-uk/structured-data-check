import { attributes } from './html.js';

export const typesOf = (value) => [...new Set((Array.isArray(value) ? value : [value])
  .filter((type) => typeof type === 'string').map((type) => type.replace(/^https?:\/\/schema\.org\//i, '')))];

export function schemaContext(value) {
  if (Array.isArray(value)) return value.some(schemaContext);
  if (value && typeof value === 'object') return schemaContext(value['@vocab']);
  return typeof value === 'string' && /^https?:\/\/schema\.org\/?$/i.test(value);
}

export function extract(html) {
  const blocks = [];
  const findings = [];
  let microdata = false;
  let rdfa = false;
  // Consume raw-text elements and comments whole so their contents cannot become tags.
  const tokens = /<!--[\s\S]*?-->|<(script|style|textarea|title)\b(?:"[^"]*"|'[^']*'|[^'">])*\/>|<(script|style|textarea|title)\b(?:"[^"]*"|'[^']*'|[^'">])*>([\s\S]*?)<\/\2\s*>|<[a-z][\w:-]*\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
  for (const match of html.matchAll(tokens)) {
    if (match[0].startsWith('<!--')) continue;
    const opening = match[0].match(/^<(?:"[^"]*"|'[^']*'|[^'">])*>/)[0];
    const attrs = attributes(opening);
    microdata ||= attrs.has('itemscope') || attrs.has('itemtype');
    rdfa ||= attrs.has('typeof') || attrs.has('vocab');
    if (match[2]?.toLowerCase() !== 'script' || !/^application\/ld\+json\s*(?:;.*)?$/i.test((attrs.get('type') || '').trim())) continue;
    const block = { number: blocks.length + 1, line: html.slice(0, match.index).split('\n').length };
    let text = match[3].trim();
    for (let i = 0; i < 2; i++) {
      text = text.replace(/^<!--([\s\S]*)-->$/, '$1').trim()
        .replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1').trim();
    }
    try { block.data = JSON.parse(text); }
    catch (error) {
      findings.push({ severity: 'error', code: 'invalid-json', message: `JSON-LD block ${block.number}: ${error.message}` });
    }
    blocks.push(block);
  }
  if (microdata || rdfa) findings.push({ severity: 'info', code: 'unchecked-markup', message: `${[microdata && 'Microdata', rdfa && 'RDFa'].filter(Boolean).join(' and ')} detected but not checked.` });
  if (!blocks.length && !microdata && !rdfa) findings.push({ severity: 'info', code: 'no-structured-data', message: 'No structured data found.' });
  return { blocks, findings, hasStructuredData: Boolean(blocks.length || microdata || rdfa) };
}

export function flatten(data, context, parent = null, property = '') {
  if (Array.isArray(data)) return data.flatMap((value) => flatten(value, context, parent, property));
  if (!data || typeof data !== 'object') return [];
  const current = Object.hasOwn(data, '@context') ? data['@context'] : context;
  const types = typesOf(data['@type']);
  const items = types.length ? [{ data, types, context: current, parent, property }] : [];
  for (const [key, value] of Object.entries(data)) {
    if (!key.startsWith('@') || key === '@graph') items.push(...flatten(value, current, data, key));
  }
  return items;
}
