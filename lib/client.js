window.__ModuleLoader__.load({
	id: "dsh-cost",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		//#region dsh-cost client
		/**
		 * dsh-cost — Client half: renders the live conversation cost (RMB) and the
		 * DeepSeek account balance into the composer dock, next to the shipped
		 * token stats line.
		 *
		 * Data sources (no custom Host RPC is required for the cost):
		 *  - token usage  → standard `useProjection('tokenUsage')` slot prop;
		 *  - model        → `connection.api.sessions.models({ sessionId })` (the
		 *                   existing session wire face the model picker uses);
		 *  - balance      → same-origin GET /api/plugins/dsh-cost/balance served
		 *                   by this package's Host half.
		 */
		const name = "dsh-cost";
		const inject = ["connection", "timer"];

		/** 人民币元 / 每百万 tokens。缓存写入按输入价计费（DeepSeek 无单独写入费）。 */
		const PRICING = {
			"deepseek-v4-pro": { input: 2.95, cacheRead: 0.025, output: 5.91, label: "DeepSeek-V4-Pro" },
			"deepseek-v4-flash": { input: 0.95, cacheRead: 0.019, output: 1.9, label: "DeepSeek-V4-Flash" },
			"deepseek-chat": { input: 2, cacheRead: 0.2, output: 3, label: "DeepSeek-Chat" },
			"deepseek-reasoner": { input: 4, cacheRead: 1, output: 16, label: "DeepSeek-Reasoner" }
		};

		function pickPricing(model) {
			const m = String(model).toLowerCase();
			if (m.includes("reasoner")) return PRICING["deepseek-reasoner"];
			if (m.includes("chat") || m.includes("v3")) return PRICING["deepseek-chat"];
			if (m.includes("flash")) return PRICING["deepseek-v4-flash"];
			return PRICING["deepseek-v4-pro"];
		}

		function compact(n) {
			if (n >= 1000000) return (n / 1000000).toFixed(1) + "M";
			if (n >= 1000) return (n / 1000).toFixed(1) + "K";
			return String(Math.round(n));
		}

		function formatCost(c) {
			if (c >= 100) return c.toFixed(2);
			if (c >= 1) return c.toFixed(3);
			return c.toFixed(4);
		}

		const apply = (ctx) => {
			const slots = ctx.get("slots");
			if (slots === undefined) return;

			// Package-owned stylesheet, removed with the plugin.
			const style = document.createElement("style");
			style.dataset.plugin = "dsh-cost";
			style.dataset.pluginCss = "dsh-cost/style.css";
			style.textContent =
				".dsh-cost { display: inline-flex; align-items: baseline; gap: 6px; font-size: 11px; line-height: 1; color: var(--dsw-alias-label-secondary); white-space: nowrap; user-select: none; cursor: default; }" +
				".dsh-cost__cost:hover { color: var(--dsw-alias-label-primary); }" +
				".dsh-cost__balance { cursor: pointer; }" +
				".dsh-cost__balance:hover { color: var(--dsw-alias-label-primary); }";
			document.head.appendChild(style);
			ctx.effect(() => () => style.remove());

			function CostReadout(props) {
				const usage = typeof props.useProjection === "function" ? props.useProjection("tokenUsage") : undefined;
				const [selection, setSelection] = react.useState(null);
				const [modelLoaded, setModelLoaded] = react.useState(false);
				const [balance, setBalance] = react.useState(null);

				// Model query through the existing session wire face; 5s watchdog.
				react.useEffect(() => {
					let alive = true;
					setModelLoaded(false);
					const sessionId = props.sessionId;
					if (typeof sessionId !== "string") {
						setModelLoaded(true);
						return;
					}
					const guard = ctx.timeout(() => {
						if (!alive) return;
						setSelection(null);
						setModelLoaded(true);
					}, 5000);
					const finish = (value) => {
						if (!alive) return;
						setSelection(value);
						setModelLoaded(true);
					};
					ctx.connection.api.sessions.models({ sessionId })
						.then(({ result }) => {
							if (!result.ok || result.value === undefined || result.value.current === undefined) return finish(null);
							const current = result.value.current;
							return finish({
								provider: typeof current.provider === "string" ? current.provider : "",
								model: typeof current.model === "string" ? current.model : ""
							});
						})
						.catch(() => finish(null));
					return () => {
						alive = false;
						guard();
					};
				}, [props.sessionId]);

				// Balance: same-origin Host route; 60s poll + click refresh; 10s watchdog.
				const fetchBalance = () => {
					let settled = false;
					const guard = ctx.timeout(() => {
						if (settled) return;
						settled = true;
						setBalance({ ok: false, reason: "fetch-failed" });
					}, 10000);
					const controller = new AbortController();
					const settle = (value) => {
						if (settled) return;
						settled = true;
						setBalance(value);
					};
					fetch("/api/plugins/dsh-cost/balance", { signal: controller.signal })
						.then((response) => response.json())
						.then((data) => settle(data !== null && typeof data === "object" ? data : { ok: false, reason: "fetch-failed" }))
						.catch(() => settle({ ok: false, reason: "fetch-failed" }));
				};
				react.useEffect(() => {
					fetchBalance();
					const stop = ctx.interval(fetchBalance, 60000);
					return stop;
				}, [props.sessionId]);

				// ---- cost ----
				const provider = selection !== null && typeof selection.provider === "string" ? selection.provider : "";
				const model = selection !== null && typeof selection.model === "string" ? selection.model : "";
				const isDeepSeek = provider === "" || provider.toLowerCase().includes("deepseek");
				let costNode = null;
				if (modelLoaded && isDeepSeek && usage !== undefined && usage !== null) {
					const tier = pickPricing(model === "" ? "deepseek-v4-pro" : model);
					const inputTokens = (typeof usage.uncachedInputTokens === "number" ? usage.uncachedInputTokens : 0) +
						(typeof usage.cacheWriteTokens === "number" ? usage.cacheWriteTokens : 0);
					const hitTokens = typeof usage.cacheReadTokens === "number" ? usage.cacheReadTokens : 0;
					const outputTokens = typeof usage.outputTokens === "number" ? usage.outputTokens : 0;
					const cost = (inputTokens * tier.input + hitTokens * tier.cacheRead + outputTokens * tier.output) / 1000000;
					if (cost > 0) {
						const tip = "对话花费估算 · 按 " + tier.label + " 计费\n" +
							"输入 " + compact(inputTokens) + "（含缓存写入） · 输出 " + compact(outputTokens) + " · 缓存命中 " + compact(hitTokens) + "\n" +
							"每百万 tokens：输入 ¥" + tier.input + " / 输出 ¥" + tier.output + " / 缓存命中 ¥" + tier.cacheRead + "\n" +
							"汇率为估算值，仅供参考";
						costNode = react.createElement("span", { className: "dsh-cost__cost", title: tip }, "¥ " + formatCost(cost));
					}
				}

				// ---- balance (Host already converts to RMB) ----
				let balanceNode = null;
				if (balance !== null && typeof balance === "object") {
					if (balance.ok === false && balance.reason === "no-key") {
						balanceNode = react.createElement(
							"span",
							{ className: "dsh-cost__balance", title: "未配置 DeepSeek API Key（DEEPSEEK_API_KEY），无法查询余额" },
							"余额 —"
						);
					} else if (balance.ok === true && typeof balance.total === "number" && isFinite(balance.total)) {
						let tip = "账户余额 ¥" + balance.total.toFixed(2);
						if (typeof balance.toppedUp === "number" && isFinite(balance.toppedUp)) tip += "（充值 ¥" + balance.toppedUp.toFixed(2);
						if (typeof balance.granted === "number" && isFinite(balance.granted)) tip += " · 赠金 ¥" + balance.granted.toFixed(2);
						tip += "）";
						if (balance.converted === true && typeof balance.rate === "number") tip += "\n已按 1 USD ≈ ¥" + balance.rate + " 折算（估算值，仅供参考）";
						tip += "\n点击刷新";
						balanceNode = react.createElement(
							"span",
							{ className: "dsh-cost__balance", title: tip, onClick: fetchBalance },
							"余额 ¥" + balance.total.toFixed(2)
						);
					}
				}

				if (costNode === null && balanceNode === null) return null;
				const children = [];
				if (costNode !== null) children.push(costNode);
				if (costNode !== null && balanceNode !== null) children.push(react.createElement("span", { key: "sep" }, "·"));
				if (balanceNode !== null) children.push(balanceNode);
				return react.createElement("span", { className: "dsh-cost" }, children);
			}

			slots.inject("conversation.composer.dock", () => slots.register(
				{ name: "conversation.composer.dock", id: "dsh-cost", order: 100, label: "DeepSeek 花费" },
				(props) => react.createElement(CostReadout, props)
			));
		};
		//#endregion
		exports.name = name;
		exports.inject = inject;
		exports.apply = apply;
		return module.exports;
	}
});
