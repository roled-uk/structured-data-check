import { gunzipSync } from 'node:zlib';

export function httpUrl(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Only http and https URLs are allowed');
  }
  if (url.username || url.password) throw new Error('URLs must not contain credentials');
  url.hash = '';
  return url;
}

export async function request(value, { timeout = 10000, fetchImpl = fetch } = {}) {
  const url = httpUrl(value);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetchImpl(url.href, {
      method: 'GET', redirect: 'follow', credentials: 'omit',
      headers: { 'User-Agent': 'structured-data-check/1.0.0' }, signal: controller.signal,
    });
    let body = Buffer.from(await response.arrayBuffer());
    // Fetch already decodes Content-Encoding: gzip. Magic bytes also cover .gz
    // files served without that header, without attempting to decode twice.
    if (body[0] === 0x1f && body[1] === 0x8b) body = gunzipSync(body);
    return { url: response.url || url.href, status: response.status,
      headers: response.headers, text: body.toString('utf8') };
  } catch (error) {
    if (controller.signal.aborted) throw new Error(`Request timed out after ${timeout} ms`, { cause: error });
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function errorMessage(error) {
  return error.cause?.code ? `${error.message} (${error.cause.code})` : error.message;
}
