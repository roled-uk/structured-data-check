import test from 'node:test';
import assert from 'node:assert/strict';
import { checkItem, auditPage, isoDate } from '../src/validate.js';
import { rules } from '../src/rules.js';

const url = 'https://example.com/page';
const check = (type, data, extra = {}) => checkItem({ data, types: [type], context: 'https://schema.org', ...extra }, url);
const hasCode = (findings, code) => findings.some((finding) => finding.code === code);
const examples = {
  Article: { headline: 'Example', image: url, datePublished: '2026-01-01', dateModified: '2026-01-02', author: { name: 'Example' } },
  Product: { name: 'Example', offers: { price: 0 }, review: { author: { name: 'Example' } } },
  Offer: { price: '0.00', priceCurrency: 'GBP', availability: 'https://schema.org/InStock', url },
  AggregateRating: { ratingValue: 4, ratingCount: 10, itemReviewed: { name: 'Example' }, bestRating: 5, worstRating: 1 },
  Review: { author: { name: 'Example' }, reviewRating: { ratingValue: 4 }, itemReviewed: { name: 'Example' }, datePublished: '2026-01-01' },
  BreadcrumbList: { itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Example', item: url }, { '@type': 'ListItem', position: 2, name: 'Example' }] },
  ListItem: { position: 1, name: 'Example', item: url },
  FAQPage: { mainEntity: [{ '@type': 'Question', name: 'Example?', acceptedAnswer: { '@type': 'Answer', text: 'Example.' } }] },
  Question: { name: 'Example?', acceptedAnswer: { text: 'Example.' } },
  Answer: { text: 'Example.' },
  Organization: { name: 'Example', url, logo: url },
  LocalBusiness: { name: 'Example', address: { addressLocality: 'Example' }, url, telephone: 'Example', openingHoursSpecification: { dayOfWeek: 'Monday' } },
  Event: { name: 'Example', startDate: '2026-01-01', location: { name: 'Example', address: 'Example' }, description: 'Example', image: url, offers: { price: 0 }, performer: { name: 'Example' } },
  Recipe: { name: 'Example', image: url, author: { name: 'Example' }, recipeIngredient: ['Example'], recipeInstructions: 'Example', totalTime: 'PT1H' },
  VideoObject: { name: 'Example', thumbnailUrl: url, uploadDate: '2026-01-01T10:00:00Z', description: 'Example', contentUrl: url, duration: 'PT1M' },
  JobPosting: { title: 'Example', description: 'Example', datePosted: '2026-01-01', hiringOrganization: { name: 'Example' }, jobLocation: { address: 'Example' }, validThrough: '2026-12-31', employmentType: 'FULL_TIME', baseSalary: { value: 1 } },
  SoftwareApplication: { name: 'Example', offers: { price: 0 }, review: { author: { name: 'Example' } }, applicationCategory: 'Example', operatingSystem: 'Example' },
  WebSite: { name: 'Example', url, alternateName: 'Example site' },
  Person: { name: 'Example', image: url, description: 'Example', sameAs: url },
};
examples.NewsArticle = examples.Article;
examples.BlogPosting = examples.Article;

for (const [type, example] of Object.entries(examples)) {
  test(`${type} passes populated properties and reports missing properties`, () => {
    assert.deepEqual(check(type, example), []);
    const findings = check(type, {});
    assert.ok(findings.length > 0);
    assert.ok(hasCode(findings, rules[type].required.length ? 'missing-required' : 'missing-recommended'));
    assert.ok(rules[type].docs.startsWith('https://developers.google.com/search/'));
    assert.equal(findings.find((finding) => finding.code === 'missing-required')?.severity, rules[type].required.length ? 'error' : undefined);
  });
}

test('each required and recommended property is independently checked', () => {
  for (const [type, example] of Object.entries(examples)) {
    for (const [severity, properties] of [['error', rules[type].required], ['warning', rules[type].recommended]]) {
      for (const property of properties) {
        const data = structuredClone(example);
        for (const path of property.split('|')) {
          const keys = path.split('.');
          let object = data;
          for (const key of keys.slice(0, -1)) object = object?.[key];
          if (object) delete object[keys.at(-1)];
        }
        assert.ok(check(type, data).some((finding) => finding.severity === severity && finding.message.includes(property.replaceAll('|', ' or '))), `${type}: ${property}`);
      }
    }
  }
});

test('alternative required properties accept each documented option', () => {
  for (const field of ['offers', 'review', 'aggregateRating']) assert.equal(hasCode(check('Product', { name: 'Example', [field]: { name: 'Example' } }), 'missing-required'), false);
  assert.equal(hasCode(check('Product', { name: 'Example', offers: [] }), 'missing-required'), true);
  assert.equal(hasCode(check('Offer', { priceSpecification: { price: '0', priceCurrency: 'GBP' } }), 'missing-required'), false);
  assert.equal(hasCode(check('AggregateRating', { ...examples.AggregateRating, ratingCount: undefined, reviewCount: 10 }), 'missing-required'), false);
  assert.equal(hasCode(check('Person', { alternateName: 'Example' }), 'missing-required'), false);
  for (const review of ['review', 'aggregateRating']) assert.equal(hasCode(check('SoftwareApplication', { name: 'Example', offers: { price: 0 }, [review]: { name: 'Example' } }), 'missing-required'), false);
});

test('nested review and aggregate rating infer itemReviewed; standalone ones require it', () => {
  for (const [type, property] of [['Review', 'review'], ['AggregateRating', 'aggregateRating']]) {
    const data = { ...examples[type] };
    delete data.itemReviewed;
    assert.equal(hasCode(check(type, data), 'missing-required'), true);
    assert.equal(hasCode(check(type, data, { property, parent: { '@type': 'Product' } }), 'missing-required'), false);
  }
});

test('last breadcrumb may omit item, earlier breadcrumbs may not', () => {
  const data = structuredClone(examples.BreadcrumbList);
  const wrap = (value) => auditPage(`<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', ...value })}</script>`, url);
  assert.ok(wrap(data).items.every((item) => item.findings.length === 0));
  delete data.itemListElement[0].item;
  assert.ok(wrap(data).items[1].findings.some((finding) => finding.code === 'missing-required'));
  data.itemListElement[0].item = { '@id': url, name: 'Example' };
  delete data.itemListElement[0].name;
  assert.ok(wrap(data).items.every((item) => item.findings.length === 0));
});

test('remote job location alternative requires applicant location requirements', () => {
  const data = { ...examples.JobPosting, jobLocation: undefined, jobLocationType: 'TELECOMMUTE' };
  assert.ok(hasCode(check('JobPosting', data), 'missing-required'));
  data.applicantLocationRequirements = { name: 'Example' };
  assert.equal(hasCode(check('JobPosting', data), 'missing-required'), false);
});

test('unknown and special object property type names cannot access inherited rules', () => {
  for (const type of ['Unknown', 'constructor', '__proto__']) assert.deepEqual(check(type, {}), []);
});

test('all requested dates accept ISO dates and date-times and reject invalid calendars', () => {
  for (const value of ['2024-02-29', '2026-01-01T12:30', '2026-01-01T12:30:59.123Z', '2026-01-01T12:30:00+01:00']) assert.equal(isoDate(value), true, value);
  for (const value of ['2026-02-29', '2026-04-31', '2026-00-01', '2026-13-01', '2026-01-00', '2026-01-01T25:00:00Z', '01/02/2026', 2026, '', null]) assert.equal(isoDate(value), false, String(value));
  for (const key of ['datePublished', 'dateModified', 'startDate', 'uploadDate', 'datePosted', 'validThrough']) {
    assert.equal(hasCode(check('Unknown', { [key]: '2026-01-01' }), 'invalid-date'), false);
    assert.equal(hasCode(check('Unknown', { [key]: 'yesterday' }), 'invalid-date'), true);
  }
});

test('URL checks handle absolute, relative, arrays, objects, credentials and protocols', () => {
  for (const key of ['url', 'image', 'logo', 'item', 'thumbnailUrl', 'contentUrl', 'embedUrl']) {
    for (const value of [url, [url], { '@id': url }, { '@type': 'ImageObject', url }]) assert.equal(hasCode(check('Unknown', { [key]: value }), 'invalid-url'), false);
    for (const value of ['/image.jpg', '../page', '//example.org/page', '?query=1', '#item']) {
      const findings = check('Unknown', { [key]: value });
      assert.ok(hasCode(findings, 'relative-url'));
      assert.ok(findings.some((finding) => finding.message.includes(new URL(value, url).href.replace(/#.*$/, ''))));
    }
    for (const value of ['javascript:alert(1)', 'data:text/plain,Example', 'ftp://example.com', 'https://example.com:invalid', 'https://name:secret@example.com', '', null, {}, { '@type': 'ImageObject' }, 42]) assert.ok(hasCode(check('Unknown', { [key]: value }), 'invalid-url'), key);
  }
});

test('prices and currency codes accept numeric strings and reject symbols and malformed values', () => {
  for (const price of [0, 10.5, '0', '10.50']) assert.equal(hasCode(check('Unknown', { price }), 'invalid-price'), false);
  for (const price of ['£10', '$10', '1,000', '', ' ', null, true, [], Infinity]) assert.ok(hasCode(check('Unknown', { price }), 'invalid-price'));
  for (const priceCurrency of ['GBP', 'EUR', 'usd']) assert.equal(hasCode(check('Unknown', { priceCurrency }), 'invalid-currency'), false);
  for (const priceCurrency of ['£', 'GB', 'GBPP', '', 123]) assert.ok(hasCode(check('Unknown', { priceCurrency }), 'invalid-currency'));
});

test('rating bounds validate defaults, custom bounds and numeric types', () => {
  for (const data of [{ ratingValue: 1 }, { ratingValue: '5' }, { ratingValue: 8, worstRating: 0, bestRating: 10 }]) assert.equal(hasCode(check('Unknown', data), 'invalid-rating'), false);
  for (const data of [{ ratingValue: 0 }, { ratingValue: 6 }, { ratingValue: 'bad' }, { ratingValue: false }, { ratingValue: 3, worstRating: 5, bestRating: 1 }, { ratingValue: 3, bestRating: 'bad' }]) assert.ok(hasCode(check('Unknown', data), 'invalid-rating'));
  assert.ok(hasCode(check('Unknown', { reviewRating: { ratingValue: 8 } }), 'invalid-rating'));
});

test('breadcrumb positions, FAQ content and date order have pass and fail cases', () => {
  assert.equal(hasCode(check('BreadcrumbList', examples.BreadcrumbList), 'breadcrumb-position'), false);
  for (const positions of [[0, 1], [1, 3], [1, 1], [2, 1], ['1', 2]]) assert.ok(hasCode(check('BreadcrumbList', { itemListElement: positions.map((position) => ({ '@type': 'ListItem', position })) }), 'breadcrumb-position'));
  assert.ok(hasCode(check('BreadcrumbList', { itemListElement: [{ '@type': 'ListItem', position: 1 }] }), 'invalid-breadcrumbs'));
  assert.equal(hasCode(check('FAQPage', examples.FAQPage), 'invalid-faq'), false);
  for (const mainEntity of [[], { '@type': 'Question', acceptedAnswer: { text: '' } }, { '@type': 'Person', acceptedAnswer: { text: 'Example' } }]) assert.ok(hasCode(check('FAQPage', { mainEntity }), 'invalid-faq'));
  assert.ok(hasCode(check('Unknown', { datePublished: '2026-01-02', dateModified: '2026-01-01' }), 'modified-before-published'));
  assert.equal(hasCode(check('Unknown', { datePublished: '2026-01-01', dateModified: '2026-01-02' }), 'modified-before-published'), false);
});
