# structured-data-check

[![CI](https://github.com/roled-uk/structured-data-check/actions/workflows/ci.yml/badge.svg)](https://github.com/roled-uk/structured-data-check/actions/workflows/ci.yml) [![Licence: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

structured-data-check is a command-line tool for people who maintain websites and want to check their JSON-LD against a selection of Google rich result properties. It reads pages from a sitemap or a list of URLs and reports findings for each page.

- Finds JSON-LD blocks, including nested typed items and graphs, and reports invalid JSON.
- Checks selected required and recommended properties for supported types.
- Checks values such as dates, URLs, prices, currencies and ratings, as well as breadcrumb and FAQ structures.
- Detects Microdata and RDFa and notes when a page has no structured data.
- Produces a text or JSON report with page results, skipped pages and a site summary.

## Usage

You need Node.js 20 or newer. Run without installing:

```sh
npx github:roled-uk/structured-data-check#v1.0.0 <args>
```

Or clone the repository and run `node bin/structured-data-check.js` from its root. For example:

```sh
node bin/structured-data-check.js https://example.com --limit 20
node bin/structured-data-check.js --page https://example.com/article --type Article --json
node bin/structured-data-check.js https://example.com --sitemap https://example.com/sitemap.xml --exclude '^/archive/'
node bin/structured-data-check.js --page https://example.com/products/one --page https://example.com/products/two --fail-on warning
```

Without `--page` or `--sitemap`, the tool looks for sitemaps in the site's `robots.txt`, falling back to `/sitemap.xml` when none are listed. Sitemap page URLs must have the same host as the site URL. Explicit pages bypass sitemap discovery. Filters match the path and query, and the page limit applies after filtering.

A text report can look like this:

```text
https://example.com/product
  Product (JSON-LD block 1, HTML line 12)
    error [missing-required] Product: missing required property name.

Site summary: 1 page checked; 0 skipped; 1 with structured data.
Items by type: Product 1.
1 error; 0 warnings; 0 info notes.
Top codes: missing-required 1.
```

## Options

| Option | Description | Default |
| --- | --- | --- |
| `--sitemap URL` | Use this sitemap instead of discovering one through robots.txt. | Discover from robots.txt, then fall back to /sitemap.xml |
| `--page URL` | Check only the specified pages; repeat for more pages. | Use sitemap discovery |
| `--limit N` | Maximum number of pages. | 100 |
| `--concurrency N` | Number of concurrent page requests. | 4 |
| `--timeout MS` | Request timeout in milliseconds. | 10000 |
| `--include REGEX` | Include matching paths and queries; repeatable. | Include all |
| `--exclude REGEX` | Exclude matching paths and queries; repeatable. | Exclude none |
| `--type NAME` | Check only the specified types; repeatable. | All types |
| `--fail-on LEVEL` | Set the finding threshold: `error`, `warning` or `none`. | `error` |
| `--json` | Print one JSON document. | Text report |
| `--no-colour` | Disable colour; the tool also honours `NO_COLOR`. | Colour on terminals unless `NO_COLOR` is set |
| `--help`, `-h` | Show help. | Off |

The limit, concurrency and timeout must be positive integers. URLs must use HTTP or HTTPS and must not contain credentials.

## Results and exit codes

Findings have three severities: `error` for problems such as missing required properties or invalid values, `warning` for issues such as missing recommended properties, and `info` for notes such as unchecked markup. A report also lists pages skipped because they could not be read as HTML. Notices describe discovery or truncation issues.

- `0`: no findings meet the selected failure threshold, or `--fail-on none` is set; help also exits with 0.
- `1`: findings meet the threshold. By default errors cause failure; `--fail-on warning` includes warnings. Info notes do not cause failure.
- `2`: an argument or runtime error prevented the check, including when no page URLs are found or no HTML pages can be checked.

## Limitations

- The rule table is a short subset of Google's documentation, not every property or rich result requirement.
- The tool reads HTML as served; it misses JSON-LD added by JavaScript.
- Microdata and RDFa are detected but not checked.
- Google decides whether to show rich results, so passing these checks does not guarantee one.
- Google no longer shows FAQ rich results, as of May 2026.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

See [SECURITY.md](SECURITY.md).

## Licence

MIT, copyright 2026 Roled; see [LICENSE](LICENSE).
