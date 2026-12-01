/**
 * Loopback trust fence and JSON writer for this plugin's host routes.
 *
 * The switch changes how the machine starts, so only the desktop browser may
 * call it: the socket address must be loopback, the `Host` header must name a
 * loopback authority, and a cross-site fetch is refused. `X-Forwarded-For` is
 * never consulted.
 */

/** IPv4 127/8 predicate over four decimal octets. */
function isIPv4Loopback(value) {
	const parts = value.split('.');
	return (
		parts.length === 4 &&
		parts[0] === '127' &&
		parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
	);
}

/** Whether a socket remote address is loopback (127/8, ::1, or IPv4-mapped). */
function isLoopbackAddress(address) {
	if (typeof address !== 'string') return false;
	const normalized = address.toLowerCase();
	if (normalized === '::1') return true;
	if (normalized.startsWith('::ffff:')) return isIPv4Loopback(normalized.slice('::ffff:'.length));
	return isIPv4Loopback(normalized);
}

/** Whether a URL hostname names a loopback authority. */
function isLoopbackHostname(hostname) {
	return hostname === 'localhost' || hostname === '[::1]' || isIPv4Loopback(hostname);
}

/**
 * Whether this request provably came from the desktop browser.
 * @param request - the incoming HTTP request.
 * @returns true for a loopback socket, a loopback Host, and no cross-site marker.
 */
export function isLoopbackRequest(request) {
	if (!isLoopbackAddress(request?.socket?.remoteAddress)) return false;
	const host = request?.headers?.host;
	if (typeof host !== 'string') return false;
	let authority;
	try {
		authority = new URL('http://' + host);
	} catch {
		return false;
	}
	if (!isLoopbackHostname(authority.hostname)) return false;
	if (request.headers['sec-fetch-site'] === 'cross-site') return false;
	const origin = request.headers?.origin;
	if (origin === undefined) return true;
	try {
		return new URL(origin).host === authority.host;
	} catch {
		return false;
	}
}

/** Default response headers. */
const JSON_HEADERS = {
	'content-type': 'application/json; charset=utf-8',
	'referrer-policy': 'no-referrer',
	'cache-control': 'no-store',
};

/**
 * Write one JSON response.
 * @param res - the server response.
 * @param status - HTTP status code.
 * @param body - JSON-serializable body.
 */
export function writeJson(res, status, body) {
	let payload;
	try {
		payload = JSON.stringify(body);
	} catch {
		payload = JSON.stringify({ ok: false, error: 'response could not be serialized' });
	}
	res.writeHead(status, JSON_HEADERS);
	res.end(payload);
}
