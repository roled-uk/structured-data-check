import { extract, flatten, schemaContext, typesOf } from './extract.js';
import { rules } from './rules.js';
import { httpUrl } from './http.js';

const list = (value) => Array.isArray(value) ? value : [value];
const present = (value) => value !== null && value !== undefined && value !== false
  && (typeof value !== 'string' || value.trim() !== '')
  && (typeof value !== 'object' || Object.keys(value).length > 0);
function values(data, path) {
  if (!path.length) return list(data);
  return list(data).flatMap((value) => values(value?.[path[0]], path.slice(1)));
}
const has = (data, property) => property.split('|').some((path) => values(data, path.split('.')).some(present));
const numeric = (value) => (typeof value === 'number' && Number.isFinite(value))
  || (typeof value === 'string' && /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value));

export function isoDate(value) {
  if (typeof value !== 'string') return false;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/);
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1] && Number.isFinite(Date.parse(value));
}

function valueChecks(data, pageUrl, add, path = '') {
  if (!data || typeof data !== 'object') return;
  if (Array.isArray(data)) { data.forEach((value, index) => valueChecks(value, pageUrl, add, `${path}[${index}]`)); return; }
  for (const [key, value] of Object.entries(data)) {
    if (key.startsWith('@')) continue;
    const label = path ? `${path}.${key}` : key;
    if (['datePublished', 'dateModified', 'startDate', 'uploadDate', 'datePosted', 'validThrough'].includes(key) && !isoDate(value)) {
      add('error', 'invalid-date', `${label} must be an ISO 8601 date or date-time.`);
    }
    if (['url', 'image', 'logo', 'item', 'thumbnailUrl', 'contentUrl', 'embedUrl'].includes(key)) {
      for (const entry of list(value)) {
        const target = entry && typeof entry === 'object' ? entry.url ?? entry['@id'] ?? entry.contentUrl : entry;
        try {
          if (typeof target !== 'string' || !target.trim() || /\s/.test(target)) throw new Error();
          const resolved = httpUrl(new URL(target, pageUrl)).href;
          if (!/^https?:\/\//i.test(target)) add('warning', 'relative-url', `${label} resolves to ${resolved}.`);
        } catch { add('error', 'invalid-url', `${label} must be an http(s) URL or a resolvable relative URL.`); }
      }
    }
    if (key === 'price' && !numeric(value)) add('error', 'invalid-price', `${label} must be numeric without a currency symbol.`);
    if (key === 'priceCurrency' && (typeof value !== 'string' || !/^[a-z]{3}$/i.test(value))) add('error', 'invalid-currency', `${label} must be a three-letter currency code.`);
    // Typed children are validated as separate items; untyped value objects still need checks.
    if (Array.isArray(value)) value.forEach((child) => { if (!typesOf(child?.['@type']).length) valueChecks(child, pageUrl, add, label); });
    else if (!typesOf(value?.['@type']).length) valueChecks(value, pageUrl, add, label);
  }
  if (Object.hasOwn(data, 'ratingValue')) {
    const low = data.worstRating ?? 1;
    const high = data.bestRating ?? 5;
    if (![data.ratingValue, low, high].every(numeric) || Number(low) > Number(high)
      || Number(data.ratingValue) < Number(low) || Number(data.ratingValue) > Number(high)) {
      add('error', 'invalid-rating', `${path ? path + '.' : ''}ratingValue must be within worstRating and bestRating (defaults 1 and 5).`);
    }
  }
  if (isoDate(data.datePublished) && isoDate(data.dateModified) && Date.parse(data.dateModified) < Date.parse(data.datePublished)) {
    add('warning', 'modified-before-published', 'dateModified is earlier than datePublished.');
  }
}

export function checkItem(item, pageUrl) {
  const { data, types, parent, property } = item;
  const findings = [];
  const add = (severity, code, message) => { if (!findings.some((finding) => finding.code === code && finding.message === message)) findings.push({ severity, code, message }); };
  if (!schemaContext(item.context)) add('warning', 'invalid-context', '@context is missing or does not identify schema.org.');
  for (const type of types) {
    const rule = Object.hasOwn(rules, type) ? rules[type] : null;
    if (!rule) continue;
    for (const [severity, properties] of [['error', rule.required], ['warning', rule.recommended]]) {
      for (const field of properties) {
        if (field === 'itemReviewed' && ((type === 'Review' && property === 'review') || (type === 'AggregateRating' && property === 'aggregateRating'))) continue;
        if (type === 'ListItem' && field === 'item' && typesOf(parent?.['@type']).includes('BreadcrumbList') && list(parent.itemListElement).at(-1) === data) continue;
        if (type === 'JobPosting' && field === 'jobLocation' && data.jobLocationType === 'TELECOMMUTE' && has(data, 'applicantLocationRequirements')) continue;
        if (!has(data, field)) add(severity, severity === 'error' ? 'missing-required' : 'missing-recommended', `${type}: missing ${severity === 'error' ? 'required' : 'recommended'} property ${field.replaceAll('|', ' or ')}.`);
      }
    }
  }
  valueChecks(data, pageUrl, add);
  if (types.includes('BreadcrumbList')) {
    const entries = list(data.itemListElement);
    if (!Array.isArray(data.itemListElement) || entries.length < 2) add('error', 'invalid-breadcrumbs', 'BreadcrumbList needs at least two ListItems.');
    if (entries.some((entry, index) => !typesOf(entry?.['@type']).includes('ListItem') || entry.position !== index + 1)) {
      add('error', 'breadcrumb-position', 'BreadcrumbList positions must be consecutive integers from 1.');
    }
  }
  if (types.includes('FAQPage') && !list(data.mainEntity).some((question) => typesOf(question?.['@type']).includes('Question') && has(question, 'acceptedAnswer.text'))) {
    add('error', 'invalid-faq', 'FAQPage needs at least one Question with acceptedAnswer.text.');
  }
  return findings;
}

export function auditPage(html, url, { type = [] } = {}) {
  const result = extract(html);
  const selected = type.flatMap(typesOf);
  result.items = result.blocks.flatMap((block) => flatten(block.data).map((item) => ({ ...item, block: block.number, line: block.line })))
    .map((item) => ({ ...item, types: selected.length ? item.types.filter((name) => selected.includes(name)) : item.types }))
    .filter((item) => item.types.length)
    .map((item) => ({ types: item.types, block: item.block, line: item.line, data: item.data,
      docs: [...new Set(item.types.filter((name) => Object.hasOwn(rules, name)).map((name) => rules[name].docs))], findings: checkItem(item, url) }));
  return result;
}
