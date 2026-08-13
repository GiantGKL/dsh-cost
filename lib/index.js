/**
 * dsh-cost — Host half: serves the DeepSeek account balance over a same-origin
 * HTTP route on the harness web server, computed in the Host process (no
 * sandboxed subprocess needed, so Windows restricted-token TLS issues never
 * apply). The API key is resolved through the credentials service and never
 * leaves the process; responses carry balance numbers only.
 *
 * @module dsh-cost
 */

const name = 'dsh-cost';
const inject = ['webServer'];

/** Balance endpoint base; overridable through the `llm-deepseek` settings section. */
const DEFAULT_BASE_URL = 'https://api.deepseek.com';
/** Credential reference (environment-variable name) for the DeepSeek API key. */
const DEFAULT_API_KEY_ENV = 'DEEPSEEK_API_KEY';
/** Estimated USD→CNY rate (2026-08 central parity ≈ 6.7888). Bump when it drifts. */
const USD_CNY = 6.79;
/** Hard bound on the upstream call. */
const FETCH_TIMEOUT_MS = 15000;

/** Respond with one JSON body. Never writes the key anywhere. */
function sendJson(res, body) {
	const payload = JSON.stringify(body);
	res.writeHead(200, {
		'content-type': 'application/json; charset=utf-8',
		'cache-control': 'no-store',
		'content-length': Buffer.byteLength(payload)
	});
	res.end(payload);
}

/** Resolve one balance_infos entry's numeric field (wire values are strings). */
function num(value) {
	const n = typeof value === 'number' ? value : Number.parseFloat(String(value));
	return Number.isFinite(n) ? n : 0;
}

/**
 * GET /api/plugins/dsh-cost/balance
 * → { ok: true, currency: 'CNY', total, granted, toppedUp, sourceCurrency, converted, rate }
 * or { ok: false, reason: 'no-key' | 'fetch-failed' | 'method', status? }
 */
async function handleBalance(ctx, req, res) {
	if (req.method !== 'GET') return sendJson(res, { ok: false, reason: 'method' });
	try {
		// Follow the llm-deepseek adapter's own configuration when present.
		const settings = ctx.get('settings');
		let apiKeyEnv = DEFAULT_API_KEY_ENV;
		let baseURL = DEFAULT_BASE_URL;
		if (settings !== undefined) {
			const cfg = settings.get('llm-deepseek');
			if (cfg !== null && typeof cfg === 'object') {
				if (typeof cfg.apiKeyEnv === 'string' && cfg.apiKeyEnv.length > 0) apiKeyEnv = cfg.apiKeyEnv;
				if (typeof cfg.baseURL === 'string' && cfg.baseURL.length > 0) baseURL = cfg.baseURL.replace(/\/+$/, '');
			}
		}

		const credentials = ctx.get('credentials');
		let key = '';
		if (credentials !== undefined) {
			const resolved = await credentials.resolve(apiKeyEnv);
			if (resolved !== undefined && typeof resolved.value === 'string' && resolved.value.length > 0) key = resolved.value;
		}
		if (key.length === 0) return sendJson(res, { ok: false, reason: 'no-key' });

		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
		let response;
		try {
			response = await fetch(`${baseURL}/user/balance`, {
				headers: { Authorization: `Bearer ${key}` },
				signal: controller.signal
			});
		} finally {
			clearTimeout(timer);
		}
		if (!response.ok) return sendJson(res, { ok: false, reason: 'fetch-failed', status: response.status });

		const data = await response.json();
		const infos = data !== null && typeof data === 'object' && Array.isArray(data.balance_infos) ? data.balance_infos : [];
		const pick = infos.find((info) => info !== null && typeof info === 'object' && info.currency === 'CNY');
		const entry = pick !== undefined ? pick : infos[0];
		if (entry === null || typeof entry !== 'object') return sendJson(res, { ok: false, reason: 'fetch-failed' });

		const source = typeof entry.currency === 'string' ? entry.currency : 'CNY';
		const converted = source === 'USD';
		const toCny = (value) => converted ? value * USD_CNY : value;

		return sendJson(res, {
			ok: true,
			currency: 'CNY',
			total: toCny(num(entry.total_balance)),
			granted: toCny(num(entry.granted_balance)),
			toppedUp: toCny(num(entry.topped_up_balance)),
			sourceCurrency: source,
			converted,
			rate: converted ? USD_CNY : null
		});
	} catch {
		return sendJson(res, { ok: false, reason: 'fetch-failed' });
	}
}

export async function apply(ctx) {
	ctx.effect(() => ctx.webServer.register({
		kind: 'exact',
		path: '/api/plugins/dsh-cost/balance',
		handler: (req, res) => handleBalance(ctx, req, res)
	}));
}

export { name, inject };
