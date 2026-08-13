# dsh-cost

DeepSeek Harness (DSH) 插件：在会话底部统计行（composer dock，即 token 统计所在行）实时显示当前对话的费用和 DeepSeek 账户余额。**币种跟随界面语言自动切换：中文界面显示人民币（¥），英文界面显示美元（$）。**

DSH plugin for the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness): live conversation cost and DeepSeek account balance in the composer stats row. **Currency follows the UI locale: RMB (¥) in Chinese UI, USD ($) in English UI.**

## 功能 Features

- **对话花费**：按整段会话日志的累计 token 用量 × DeepSeek 官方定价实时估算；中文界面按人民币显示（`¥ 0.0123`），英文界面按美元显示（`$ 0.0018`），悬停显示输入/输出/缓存命中 token 明细与所用定价档位。
- **账户余额**：调用 DeepSeek 官方 `GET /user/balance` 接口；账号为 USD 时中文界面自动按估算汇率折算成人民币，账号为 CNY 时英文界面自动折成美元；点击立即刷新，每 60 秒自动轮询。
- **只支持 DeepSeek**：非 DeepSeek 模型时花费自动隐藏；未配置 API Key 时余额显示「余额 — / Balance —」。
- 支持模型：`deepseek-v4-pro` / `deepseek-v4-flash` / `deepseek-chat` / `deepseek-reasoner`（其余 DeepSeek 模型按 v4-pro 档估算）。

## 安装 Install

```sh
npm install dsh-cost
```

然后在部署的 `cordis.yml`（或 profile 的 `cordis.patch.yml`）中挂载：

```yaml
plugins:
  - name: 'dsh-cost'
```

Web 客户端由 `dsh.client`（`platform: web`）自动组合，无需其他配置。

## 配置 Config

Host 半自动跟随 `llm-deepseek` 适配器的设置（`$DSH_HOME/settings.yaml`）：

| 设置项 | 默认值 | 说明 |
| --- | --- | --- |
| `llm-deepseek.apiKeyEnv` | `DEEPSEEK_API_KEY` | API Key 的凭据引用（环境变量名），通过 `credentials` 服务解析（`$DSH_HOME/.credentials.yaml` / 环境变量 / `.env`） |
| `llm-deepseek.baseURL` | `https://api.deepseek.com` | 余额接口所在地址 |

未配置任何 API Key 时，余额显示「余额 —」，不影响费用显示。

## 定价 Pricing（每百万 tokens / per 1M tokens）

| 模型 Model | 输入·人民币 In·RMB | 输出·人民币 Out·RMB | 缓存命中·人民币 Hit·RMB | 输入·美元 In·USD | 输出·美元 Out·USD | 缓存命中·美元 Hit·USD |
| --- | --- | --- | --- | --- | --- | --- |
| deepseek-v4-pro | ¥2.95 | ¥5.91 | ¥0.025 | $0.435 | $0.87 | $0.003625 |
| deepseek-v4-flash | ¥0.95 | ¥1.90 | ¥0.019 | $0.14 | $0.28 | $0.0028 |
| deepseek-chat | ¥2 | ¥3 | ¥0.2 | $0.28 | $0.42 | $0.07 |
| deepseek-reasoner | ¥4 | ¥16 | ¥1 | $0.55 | $2.19 | $0.14 |

- 缓存写入按输入价计费（DeepSeek 无单独写入费）。
- 人民币为官方人民币价；美元为官方美元价（v4 系列与部署自带 pi-ai 数据一致）。
- 余额折算用估算汇率 1 USD ≈ ¥6.79（2026-08 中间价 6.7888）；官方调价或汇率变动时，改 `lib/client.js` 的 `PRICING` 表与 `lib/index.js` 的 `USD_CNY` 即可。

## 隐私与安全 Privacy

- API Key 只通过凭据服务解析、只用于给 `api.deepseek.com` 发 Bearer 请求；**不写入日志、不进入命令行、不返回浏览器**。
- 余额接口挂在本部署 Web 服务器的同源路径 `/api/plugins/dsh-cost/balance`，只返回余额数字（无密钥），`Cache-Control: no-store`。
- 余额查询在 Host 进程内完成（原生 `fetch`），不经过沙箱子进程。

## 限制 Limitations

- 只支持 DeepSeek 系模型与 DeepSeek 官方余额接口。
- 余额折算用写死的估算汇率，非实时汇率。
- 花费为按官方定价的**估算**（token 数来自 Harness 的 `tokenUsage` 投影，不包含优惠、税费等）。

## License

MIT © 2026 GiantGKL
