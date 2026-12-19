import { httpUrl, errorMessage } from './http.js';
import { run } from './run.js';
import { report } from './report.js';

export const usage = `Usage: structured-data-check [url] [options]

Check website JSON-LD against Google rich result properties.
  --sitemap URL       Use this sitemap instead of robots.txt discovery
  --page URL          Check only these pages (repeatable)
  --limit N           Maximum pages (default 100)
  --concurrency N     Concurrent page requests (default 4)
  --timeout MS        Request timeout (default 10000)
  --include REGEX     Include matching path and query (repeatable)
  --exclude REGEX     Exclude matching path and query (repeatable)
  --type NAME         Check only these types (repeatable)
  --fail-on LEVEL     error, warning or none (default error)
  --json              Print one JSON document
  --no-colour         Turn off colour (also honours NO_COLOR)
  --help, -h          Show this help

Examples:
  structured-data-check https://example.com --limit 20
  structured-data-check --page https://example.org/article --type Article --json
`;

export function parseArgs(args) {
  const options = { page: [], include: [], exclude: [], type: [], limit: 100, concurrency: 4, timeout: 10000, failOn: 'error' };
  const flags = { '--help': 'help', '-h': 'help', '--json': 'json', '--no-colour': 'noColour' };
  const values = ['sitemap', 'page', 'limit', 'concurrency', 'timeout', 'include', 'exclude', 'type', 'fail-on'];
  let site;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (Object.hasOwn(flags, arg)) { options[flags[arg]] = true; continue; }
    if (!arg.startsWith('-')) {
      if (site) throw new Error('Only one positional site URL is allowed.');
      site = httpUrl(arg).href;
      continue;
    }
    const name = arg.slice(2);
    if (!arg.startsWith('--') || !values.includes(name)) throw new Error(`Unknown option: ${arg}`);
    const value = args[++i];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}`);
    if (['limit', 'concurrency', 'timeout'].includes(name)) {
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) throw new Error(`${arg} must be a positive integer.`);
      if (name === 'timeout' && Number(value) > 2147483647) throw new Error('--timeout must not exceed 2147483647 ms.');
      options[name] = Number(value);
    } else if (name === 'include' || name === 'exclude') {
      try { options[name].push(new RegExp(value)); } catch { throw new Error(`Invalid regular expression for ${arg}`); }
    } else if (name === 'page') options.page.push(httpUrl(value).href);
    else if (name === 'sitemap') options.sitemap = httpUrl(value).href;
    else if (name === 'type') options.type.push(value);
    else {
      if (!['error', 'warning', 'none'].includes(value)) throw new Error('--fail-on must be error, warning or none.');
      options.failOn = value;
    }
  }
  site ||= options.page[0] || options.sitemap;
  if (!site && !options.help) throw new Error('Provide a site URL, --sitemap or --page.');
  return { site, options };
}

export async function main(args = process.argv.slice(2), { stdout = process.stdout, stderr = process.stderr, env = process.env, runImpl = run } = {}) {
  try {
    const { site, options } = parseArgs(args);
    if (options.help) { stdout.write(usage); return 0; }
    const result = await runImpl(site, options);
    stdout.write(options.json ? JSON.stringify(result, null, 2) + '\n' : report(result, Boolean(stdout.isTTY && !options.noColour && !Object.hasOwn(env, 'NO_COLOR'))));
    return options.failOn !== 'none' && (result.summary.errors > 0 || (options.failOn === 'warning' && result.summary.warnings > 0)) ? 1 : 0;
  } catch (error) {
    stderr.write(`structured-data-check: ${errorMessage(error)}\n`);
    return 2;
  }
}
