# 实习生成长管理 Agent（intern-agent）

面向实习场景的 Agent 应用，专注于 **项目管理**、**每日工作日志**、**技能成长分析** 与 **简历/总结输出**。支持命令行对话和飞书机器人两种使用方式。

## 核心功能

### 项目管理（5 个 Tool）

| Tool | 功能 |
|------|------|
| `add_project` | 记录实习项目（背景、职责、技术栈、挑战、成果、周期），自动提取技能标签 |
| `list_projects` | 查看所有项目记录 |
| `analyze_skills` | 汇总项目 + 日志中的技能频次，分析成长趋势并给出建议 |
| `generate_resume_bullet` | 根据项目名称生成 STAR 格式简历描述 |
| `export_summary` | 导出 Markdown 实习总结到 `summary.md` |

### 每日日志（4 个 Tool）

| Tool | 功能 |
|------|------|
| `log_today` | 记录今日工作（任务、技能、问题、解决方案） |
| `list_logs` | 查看历史日志，支持关键词过滤 |
| `generate_weekly_report` | 汇总最近 7 天日志为周报 |
| `get_suggestions` | 根据历史记录给出下一步学习建议 |

## 技术栈

- **TypeScript** — Agent 应用开发
- **Claude Agent SDK**（`@anthropic-ai/sdk`）— 大模型对话与 Tool Calling
- **GLM 模型** — 智谱 Anthropic 兼容接口（`glm-4`）
- **飞书 SDK**（`@larksuiteoapi/node-sdk`）— WebSocket 长连接机器人
- **dotenv** — 环境变量管理
- **JSON 文件** — 本地数据持久化

## Agent 架构

```
用户输入（CLI / 飞书）
        ↓
   agent-core.chatOnce()
        ↓
   Agent Loop → LLM（System Prompt + Tools）
        ↓
   handleToolUse() → projects.json / logs.json
        ↓
   文本回复（飞书侧经 formatReplyForFeishu 转纯文本）
```

| 模块 | 职责 |
|------|------|
| `agent.ts` | 命令行入口，多轮对话 REPL |
| `feishu.ts` | 飞书长连接机器人，监听 `im.message.receive_v1` |
| `agent-core.ts` | 共用 Agent Loop、System Prompt、`chatOnce()` |
| `tools.ts` | 全部 Tool 定义与执行逻辑 |
| `storage.ts` | `Project` / `DailyLog` 类型与 JSON 读写 |

## 项目结构

```
intern-agent/
├── agent.ts          # CLI 入口
├── feishu.ts         # 飞书机器人入口
├── agent-core.ts     # 共用 Agent 核心逻辑
├── tools.ts          # Tool 定义与实现
├── storage.ts        # 数据持久化
├── projects.json     # 项目数据
├── logs.json         # 每日日志数据
├── summary.md        # 导出的实习总结（运行 export_summary 后生成）
├── .env              # 环境变量（不提交 Git）
├── .env.example      # 环境变量模板
└── package.json
```

## 快速开始

### 1. 配置环境变量

```bash
cd intern-agent
cp .env.example .env
```

`.env` 示例：

```env
ANTHROPIC_API_KEY=your_api_key_here
ANTHROPIC_BASE_URL=https://open.bigmodel.cn/api/anthropic
FEISHU_APP_ID=your_feishu_app_id
FEISHU_APP_SECRET=your_feishu_app_secret
```

### 2. 安装依赖

```bash
npm install
```

### 3. 启动方式

**命令行：**

```bash
npm start
# 或
npx ts-node agent.ts
```

输入「退出」结束对话。

**飞书机器人：**

```bash
npm run feishu
```

终端出现 `[ws] ws client ready` 后，在飞书中向机器人发消息即可。

### 4. 飞书后台配置（使用机器人时必做）

1. 登录 [飞书开放平台](https://open.feishu.cn/app) → 选择应用  
2. **事件与回调** → 订阅方式：**使用长连接接收事件**（保存时本地 `npm run feishu` 须在运行）  
3. 添加事件：`im.message.receive_v1`  
4. 开通权限：`im:message` 相关（接收、发送消息）  
5. 将机器人加入群聊或单聊  

## 使用示例

**记录今日工作**

```
你：今天学了飞书机器人接入，完成了 Claude Agent SDK demo，遇到 502 报错，已修复 SDK 调用方式
Agent：[调用 log_today] → 确认已记录
```

**分析技能成长**

```
你：帮我分析一下技能成长情况
Agent：[调用 analyze_skills] → 输出频次排行、进步方向与具体建议
```

**记录项目并生成简历**

```
你：记录项目 OrbiX Agent Demo，我负责 Tool 设计，技术栈 TypeScript + Claude SDK…
Agent：[调用 add_project]

你：给 OrbiX Agent Demo 生成简历描述
Agent：[调用 generate_resume_bullet] → STAR 格式 + 一句话 bullet
```

**导出实习总结**

```
你：导出一份实习总结
Agent：[调用 export_summary] → 生成 summary.md
```

## 说明

- 飞书回复会自动去除 Markdown（`**`、`##` 等），以纯文本展示  
- 飞书 HTTP 请求已配置 `proxy: false`，避免本地代理导致 502  
- `projects.json`、`logs.json` 默认在 `.gitignore` 中，不会提交到 Git  
