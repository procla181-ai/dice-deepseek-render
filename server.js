"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { timingSafeEqual } = require("node:crypto");

const HOST = "0.0.0.0";
const PORT = Number(process.env.PORT) || 10000;
const API_URL = "https://api.deepseek.com/chat/completions";
const ALLOWED_MODELS = new Set(["deepseek-v4-flash", "deepseek-v4-pro"]);
const MAX_REQUEST_BYTES = 1024 * 1024;
const HTML_PATH = path.join(__dirname, "public", "index.html");
const APP_PASSWORD = String(process.env.APP_PASSWORD || "").trim();
const ANALYSIS_WINDOW_MS = 10 * 60 * 1000;
const ANALYSIS_RATE_LIMIT = Math.max(1, Number(process.env.ANALYSIS_RATE_LIMIT) || 30);
const analysisRequests = new Map();

function getApiKey() {
  return String(process.env.DEEPSEEK_API_KEY || "").trim();
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left || ""), "utf8");
  const rightBuffer = Buffer.from(String(right || ""), "utf8");
  return leftBuffer.length === rightBuffer.length &&
    leftBuffer.length > 0 && timingSafeEqual(leftBuffer, rightBuffer);
}

function isAppPasswordConfigured() {
  return APP_PASSWORD.length >= 12;
}

function hasValidAppPassword(req) {
  return isAppPasswordConfigured() && safeEqual(req.headers["x-app-password"], APP_PASSWORD);
}

function clientAddress(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return forwarded || req.socket.remoteAddress || "unknown";
}

function allowAnalysisRequest(req) {
  const now = Date.now();
  const key = clientAddress(req);
  const existing = analysisRequests.get(key);
  const record = existing && now - existing.startedAt < ANALYSIS_WINDOW_MS ?
    existing : { startedAt: now, count: 0 };
  record.count += 1;
  analysisRequests.set(key, record);
  return record.count <= ANALYSIS_RATE_LIMIT;
}

function setCommonHeaders(res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
}

function sendJson(res, status, value) {
  setCommonHeaders(res);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(value));
}

function sendText(res, status, value) {
  setCommonHeaders(res);
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(value);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_REQUEST_BYTES) {
        reject(new Error("请求数据过大"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch (_error) {
        reject(new Error("请求JSON格式错误"));
      }
    });
    req.on("error", reject);
  });
}

function compactPayload(value) {
  const payload = value && typeof value === "object" ? value : {};
  return {
    generated_at: String(payload.generated_at || ""),
    selected_date: String(payload.selected_date || ""),
    current: payload.current && typeof payload.current === "object" ? payload.current : {},
    strategy: payload.strategy && typeof payload.strategy === "object" ? payload.strategy : {},
    daily_tiers: payload.daily_tiers && typeof payload.daily_tiers === "object" ? payload.daily_tiers : {},
    overall_tiers: payload.overall_tiers && typeof payload.overall_tiers === "object" ? payload.overall_tiers : {},
    recent_days: Array.isArray(payload.recent_days) ? payload.recent_days.slice(0, 14) : [],
    recent_history: Array.isArray(payload.recent_history) ? payload.recent_history.slice(-40) : [],
    database: payload.database && typeof payload.database === "object" ? payload.database : {}
  };
}

function systemPrompt() {
  return [
    "你是一个严谨的概率统计决策助手，负责分析双骰序列筛选系统产生的统计摘要，并给出本轮直接建议。",
    "你只能解释已提供的数据，不能更改系统概率，不能声称能预测随机骰子的下一次结果。",
    "不得建议加注、追损、倍投、借款或自动下注；样本不足时必须明确说明。",
    "决策约束：只能选择current.recommendation给出的方向，或者选择“暂不参与”；严禁推荐相反方向。当前概率低于55%、单双相同、没有有效后续样本时，必须选择“暂不参与”。",
    "样本阶段：有效样本少于30条为“数据收集期”，建议等级只能是“观察”并注明仅记录验证；30至99条为“初步验证期”；100条及以上为“策略评估期”，此时比较最近50条与总体表现后再提出策略调整建议。不得因单次输赢修改规则。",
    "重点分析：当前直接建议、样本可靠性、55%-不足60%、60%-不足70%、70%及以上三个档位的命中表现、预测概率与实际胜率是否校准、近期波动和后续数据记录。",
    "请输出合法JSON，不要使用Markdown代码块。固定格式：",
    JSON.stringify({
      headline: "一句话结论",
      decision: {
        action: "单、双或暂不参与",
        level: "观察、一般或较强",
        reason: "本轮建议理由",
        adjustment: "当前阶段的策略调整建议"
      },
      current_assessment: "当前推荐与样本可靠性说明",
      calibration: "概率校准情况",
      tier_insights: [
        { range: "55%-不足60%", assessment: "分析" },
        { range: "60%-不足70%", assessment: "分析" },
        { range: "70%及以上", assessment: "分析" }
      ],
      risk_alerts: ["风险提示"],
      data_actions: ["仅与数据记录、样本验证有关的下一步"],
      disclaimer: "统计结果不代表下一次一定发生"
    })
  ].join("\n");
}

function sampleStage(sampleCount) {
  if (sampleCount < 30) return "数据收集期";
  if (sampleCount < 100) return "初步验证期";
  return "策略评估期";
}

function normalizeAnalysis(value, analysisData) {
  const source = value && typeof value === "object" ? value : {};
  const decisionSource = source.decision && typeof source.decision === "object" ? source.decision : {};
  const data = analysisData && typeof analysisData === "object" ? analysisData : {};
  const current = data.current && typeof data.current === "object" ? data.current : {};
  const strategy = data.strategy && typeof data.strategy === "object" ? data.strategy : {};
  const currentSide = current.recommendation === "单" || current.recommendation === "双" ? current.recommendation : "";
  const confidence = Math.max(0, Math.min(100, Number(current.confidence) || 0));
  const validFollowups = Math.max(0, Number(current.valid_followups) || 0);
  const effectiveSamples = Math.max(0, Number(strategy.effective_samples) || 0);
  const stage = sampleStage(effectiveSamples);
  const mayFollow = Boolean(currentSide) && confidence >= 55 && validFollowups > 0;
  const requestedAction = String(decisionSource.action || "").trim();
  const action = mayFollow && requestedAction === currentSide ? currentSide : "暂不参与";
  const requestedLevel = String(decisionSource.level || "").trim();
  const level = effectiveSamples < 30 || action === "暂不参与" ? "观察" :
    (["一般", "较强"].includes(requestedLevel) ? requestedLevel : "一般");
  let adjustment = String(decisionSource.adjustment || "").trim();
  if (effectiveSamples < 30) {
    adjustment = "先累计至少30条有效样本，本阶段仅记录验证，不调整原概率规则。";
  } else if (effectiveSamples < 100) {
    adjustment = "继续累计到100条有效样本，再比较最近50条与总体表现后评估策略。";
  } else if (!adjustment) {
    adjustment = "已进入策略评估期；仅在最近50条与总体结果持续一致时再考虑调整。";
  }
  return {
    headline: String(source.headline || "分析已完成"),
    decision: {
      action,
      level,
      stage,
      probability: Number(confidence.toFixed(2)),
      effective_samples: effectiveSamples,
      reason: String(decisionSource.reason || (mayFollow ? "请结合当前概率和历史有效样本谨慎验证。" : "当前数据不满足直接建议条件。")),
      adjustment,
      usage_note: effectiveSamples < 30 ? "仅记录验证" : "统计建议"
    },
    current_assessment: String(source.current_assessment || "暂无当前评估"),
    calibration: String(source.calibration || "暂无校准结论"),
    tier_insights: Array.isArray(source.tier_insights) ? source.tier_insights.slice(0, 6).map((item) => ({
      range: String(item && item.range || "概率档位"),
      assessment: String(item && item.assessment || "暂无分析")
    })) : [],
    risk_alerts: Array.isArray(source.risk_alerts) ? source.risk_alerts.slice(0, 8).map(String) : [],
    data_actions: Array.isArray(source.data_actions) ? source.data_actions.slice(0, 8).map(String) : [],
    disclaimer: String(source.disclaimer || "统计结果只反映历史记录，不代表下一次一定发生。")
  };
}

async function callDeepSeek(model, analysisData) {
  const apiKey = getApiKey();
  if (!apiKey) {
    const error = new Error("未检测到DeepSeek API密钥，请先运行 SetAPIKey.bat");
    error.statusCode = 401;
    throw error;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);
  try {
    const body = {
      model,
      messages: [
        { role: "system", content: systemPrompt() },
        { role: "user", content: "请根据以下JSON统计摘要进行分析：\n" + JSON.stringify(compactPayload(analysisData)) }
      ],
      response_format: { type: "json_object" },
      stream: false,
      temperature: 0.2,
      max_tokens: 1800,
      thinking: { type: model === "deepseek-v4-pro" ? "enabled" : "disabled" }
    };
    if (model === "deepseek-v4-pro") body.reasoning_effort = "high";

    const response = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + apiKey
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });

    const rawText = await response.text();
    let responseData = {};
    try {
      responseData = JSON.parse(rawText);
    } catch (_error) {
      responseData = {};
    }
    if (!response.ok) {
      const detail = responseData && responseData.error && responseData.error.message;
      const error = new Error(detail || "DeepSeek接口请求失败（HTTP " + response.status + "）");
      error.statusCode = response.status;
      throw error;
    }

    const content = responseData && responseData.choices && responseData.choices[0] &&
      responseData.choices[0].message && responseData.choices[0].message.content;
    if (!content) throw new Error("DeepSeek没有返回分析内容，请稍后重试");
    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch (_error) {
      parsed = {
        headline: "分析已返回",
        current_assessment: content,
        calibration: "模型返回了非结构化内容",
        tier_insights: [],
        risk_alerts: [],
        data_actions: [],
        disclaimer: "统计结果只反映历史记录，不代表下一次一定发生。"
      };
    }
    return {
      analysis: normalizeAnalysis(parsed, analysisData),
      model,
      usage: responseData.usage || null,
      created_at: new Date().toISOString()
    };
  } catch (error) {
    if (error && error.name === "AbortError") {
      const timeoutError = new Error("DeepSeek分析超时，请检查网络后重试");
      timeoutError.statusCode = 504;
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

const server = http.createServer(async (req, res) => {
  setCommonHeaders(res);

  const requestUrl = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  if (req.method === "GET" && requestUrl.pathname === "/health") {
    sendJson(res, 200, {
      ok: true,
      api_key_configured: Boolean(getApiKey()),
      password_required: true,
      password_configured: isAppPasswordConfigured(),
      service: "DeepSeek骰子分析接口",
      version: "2.0.0"
    });
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/auth") {
    if (!isAppPasswordConfigured()) {
      sendJson(res, 503, { ok: false, error: "网站访问密码尚未配置或不足12位" });
      return;
    }
    if (!hasValidAppPassword(req)) {
      sendJson(res, 401, { ok: false, error: "网站访问密码错误" });
      return;
    }
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === "GET" && (requestUrl.pathname === "/" || requestUrl.pathname === "/index.html")) {
    try {
      const html = fs.readFileSync(HTML_PATH);
      setCommonHeaders(res);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
    } catch (_error) {
      sendText(res, 404, "未找到网页文件 public/index.html。\n");
    }
    return;
  }

  if (req.method === "GET" && requestUrl.pathname === "/favicon.ico") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/analyze") {
    if (!isAppPasswordConfigured()) {
      sendJson(res, 503, { ok: false, error: "网站访问密码尚未配置或不足12位" });
      return;
    }
    if (!hasValidAppPassword(req)) {
      sendJson(res, 401, { ok: false, error: "网站访问密码错误，请重新输入" });
      return;
    }
    if (!allowAnalysisRequest(req)) {
      sendJson(res, 429, { ok: false, error: "请求过于频繁，请10分钟后再试" });
      return;
    }
    try {
      const requestData = await readJson(req);
      const model = ALLOWED_MODELS.has(requestData.model) ? requestData.model : "deepseek-v4-flash";
      const result = await callDeepSeek(model, requestData.data);
      sendJson(res, 200, { ok: true, ...result });
    } catch (error) {
      const status = Number(error && error.statusCode) || 500;
      sendJson(res, status >= 400 && status < 600 ? status : 500, {
        ok: false,
        error: error && error.message ? error.message : "分析失败，请稍后重试"
      });
    }
    return;
  }

  sendJson(res, 404, { ok: false, error: "接口不存在" });
});

server.on("error", (error) => {
  if (error && error.code === "EADDRINUSE") {
    process.stderr.write("启动端口已被占用：" + PORT + "\n");
    process.exit(0);
  }
  process.stderr.write("接口启动失败：" + (error && error.message || String(error)) + "\n");
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  process.stdout.write("DeepSeek骰子分析网站已启动：http://" + HOST + ":" + PORT + "\n");
  process.stdout.write(getApiKey() ?
    "API密钥：已检测到\n" : "API密钥：未设置，请在Render配置 DEEPSEEK_API_KEY\n");
  process.stdout.write(isAppPasswordConfigured() ?
    "网站访问密码：已配置\n" : "网站访问密码：未设置或不足12位，请在Render配置 APP_PASSWORD\n");
});
