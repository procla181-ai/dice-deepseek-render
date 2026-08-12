# 双骰 DeepSeek 分析系统 · Render 部署版

这是从 Windows 免 Python版本转换而来的 GitHub/Render 部署仓库。网页、DeepSeek 服务端和 Render 配置全部位于同一个仓库中。

## 功能与安全

- 保留原有 Excel 数据库、概率计算、每日分档胜率和 DeepSeek 智能建议功能。
- DeepSeek API Key 只保存在 Render 环境变量中，不会进入网页或 GitHub。
- `APP_PASSWORD` 用于阻止他人通过你的公开网址消耗 DeepSeek API 余额。
- `/analyze` 默认限制同一来源每 10 分钟最多 30 次请求，可通过 `ANALYSIS_RATE_LIMIT` 调整。
- 网页数据仍保存在当前浏览器的本地存储中；请定期点击“下载最新数据库”。换电脑时导入最新 Excel。

## 仓库结构

```text
.
├─ public/
│  └─ index.html       # 完整网页和内置初始数据库
├─ tests/
│  └─ smoke.test.js    # 不调用DeepSeek的部署自检
├─ server.js           # Render Node服务端和DeepSeek代理
├─ package.json
├─ render.yaml         # Render Blueprint一键配置
├─ .env.example
└─ DEPLOY_RENDER.md    # 中文部署教程
```

## 本地测试（可选）

需要 Node.js 20 或更高版本：

```bash
npm install
npm test
```

启动时需要设置 `DEEPSEEK_API_KEY` 和 `APP_PASSWORD`。正式使用建议直接按 [DEPLOY_RENDER.md](DEPLOY_RENDER.md) 部署到 Render。

## 重要提醒

不要把真实 API Key 写进 `.env.example`、`server.js`、`render.yaml` 或 GitHub。Render 免费 Web Service 空闲 15 分钟后会休眠，下一次打开通常需要等待约一分钟唤醒；这不会删除浏览器里的本地记录。
