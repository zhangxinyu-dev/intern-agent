import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import axios from "axios";
import * as Lark from "@larksuiteoapi/node-sdk";
import Anthropic from "@anthropic-ai/sdk";
import { chatOnce, createAgentSession, SYSTEM_PROMPT } from "./agent-core.ts";

/** 启动时打印，用于确认是否跑的是最新代码 */
const FEISHU_BOT_VERSION = "plaintext-v3";

const FEISHU_SYSTEM_PROMPT = `${SYSTEM_PROMPT}

【飞书回复格式】
你正在飞书对话中回复。禁止使用任何 Markdown（不要出现 **、##、*、反引号、[]() 等符号）。
用纯中文、冒号和换行排版，例如：
完成的任务：……
学到的技能：……
遇到的问题：……`;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, ".env") });

const appId = process.env.FEISHU_APP_ID;
const appSecret = process.env.FEISHU_APP_SECRET;
const apiKey = process.env.ANTHROPIC_API_KEY;
const baseURL = process.env.ANTHROPIC_BASE_URL;

if (!appId || !appSecret) {
  console.error("缺少环境变量：请在 .env 中设置 FEISHU_APP_ID 和 FEISHU_APP_SECRET");
  process.exit(1);
}

if (!apiKey || !baseURL) {
  console.error("缺少环境变量：请在 .env 中设置 ANTHROPIC_API_KEY 和 ANTHROPIC_BASE_URL");
  process.exit(1);
}

// 禁用系统代理，避免请求被转发到 127.0.0.1 导致 502
const feishuHttpInstance = axios.create({
  proxy: false,
});

const baseConfig = {
  appId,
  appSecret,
  domain: Lark.Domain.Feishu,
  httpInstance: feishuHttpInstance,
};

const larkClient = new Lark.Client(baseConfig);
const wsClient = new Lark.WSClient({
  ...baseConfig,
  loggerLevel: Lark.LoggerLevel.info,
});

const anthropicClient = new Anthropic({ apiKey, baseURL });

const sessions = new Map<string, Anthropic.MessageParam[]>();

const MAX_TEXT_LENGTH = 3800;

function parseMessageText(content: string): string {
  try {
    const parsed = JSON.parse(content) as { text?: string };
    return parsed.text?.trim() ?? "";
  } catch {
    return content.trim();
  }
}

/** 飞书文本消息不支持 Markdown，转为纯文本（所有出站消息必须经过此函数） */
export function formatReplyForFeishu(text: string): string {
  let formatted = text.replace(/\r\n/g, "\n");

  // 标题：## 标题 -> 标题：
  formatted = formatted.replace(/^#{1,6}\s*(.+)$/gm, (_, title: string) => `${title.trim()}：`);

  // 多轮剥离成对标记（支持跨行）
  for (let i = 0; i < 6; i++) {
    const prev = formatted;
    formatted = formatted.replace(/\*\*\*(.+?)\*\*\*/gs, "$1");
    formatted = formatted.replace(/\*\*(.+?)\*\*/gs, "$1");
    formatted = formatted.replace(/__(.+?)__/gs, "$1");
    formatted = formatted.replace(/~~(.+?)~~/gs, "$1");
    if (formatted === prev) break;
  }

  // 单行斜体
  formatted = formatted.replace(/(?<![*_])\*([^*\n]+)\*(?![*_])/g, "$1");
  formatted = formatted.replace(/(?<![*_])_([^_\n]+)_(?![*_])/g, "$1");

  // 行内代码、链接
  formatted = formatted.replace(/`([^`]+)`/g, "$1");
  formatted = formatted.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1：$2");

  // 分隔线、列表
  formatted = formatted.replace(/^[-*_]{3,}\s*$/gm, "");
  formatted = formatted.replace(/^\s*[-*+]\s+/gm, "· ");
  formatted = formatted.replace(/^\s*(\d+)\.\s+/gm, "$1、");

  // 清除残留 Markdown 符号（含全角＊、零宽字符）
  formatted = formatted.replace(/\*\*/g, "");
  formatted = formatted.replace(/[*＊`#]/g, "");
  formatted = formatted.replace(/^>\s?/gm, "");
  formatted = formatted.replace(/[\u200B-\u200D\uFEFF]/g, "");

  // 兜底：成对星号再扫一遍
  while (formatted.includes("**")) {
    formatted = formatted.replace(/\*\*/g, "");
  }

  return formatted
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** 构建飞书 text 消息的 content 字段（唯一出口） */
function buildFeishuMessageContent(text: string): string {
  let plainText = formatReplyForFeishu(text);

  if (plainText.includes("*") || plainText.includes("#")) {
    console.warn("[飞书] 检测到 Markdown 残留，已强制清除");
    plainText = plainText.replace(/\*\*/g, "").replace(/[*#`]/g, "");
  }

  return JSON.stringify({ text: truncateText(plainText) });
}

function truncateText(text: string): string {
  if (text.length <= MAX_TEXT_LENGTH) {
    return text;
  }
  return `${text.slice(0, MAX_TEXT_LENGTH)}\n\n（内容过长，已截断）`;
}

function assertFeishuOk(res: { code?: number; msg?: string }, action: string) {
  if (res.code !== undefined && res.code !== 0) {
    throw new Error(`${action}失败: ${res.msg ?? "unknown"} (code: ${res.code})`);
  }
}

/** 优先回复原消息，否则向会话发送新消息（所有文本必经 formatReplyForFeishu） */
async function sendFeishuMessage(options: {
  chatId: string;
  text: string;
  messageId?: string;
}) {
  const content = buildFeishuMessageContent(options.text);

  if (options.messageId) {
    const res = await larkClient.im.v1.message.reply({
      path: { message_id: options.messageId },
      data: {
        msg_type: "text",
        content,
      },
    });
    assertFeishuOk(res, "回复消息");
    return;
  }

  const res = await larkClient.im.v1.message.create({
    params: { receive_id_type: "chat_id" },
    data: {
      receive_id: options.chatId,
      msg_type: "text",
      content,
    },
  });
  assertFeishuOk(res, "发送消息");
}

async function handleIncomingMessage(data: {
  message: {
    chat_id: string;
    message_id: string;
    message_type: string;
    content: string;
    sender?: { sender_type?: string };
  };
}) {
  const { message } = data;
  const sendOpts = { chatId: message.chat_id, messageId: message.message_id };

  if (message.sender?.sender_type === "app") {
    return;
  }

  if (message.message_type !== "text") {
    await sendFeishuMessage({
      ...sendOpts,
      text: "目前仅支持文本消息，请发送文字。",
    });
    return;
  }

  const text = parseMessageText(message.content);
  if (!text) {
    return;
  }

  console.log(`[飞书] 收到消息 (${message.chat_id}): ${text}`);

  let session = sessions.get(message.chat_id);
  if (!session) {
    session = createAgentSession();
    sessions.set(message.chat_id, session);
  }

  try {
    const { reply, messages } = await chatOnce(anthropicClient, session, text, {
      systemPrompt: FEISHU_SYSTEM_PROMPT,
      formatReply: formatReplyForFeishu,
    });
    sessions.set(message.chat_id, messages);

    const preview = formatReplyForFeishu(reply).slice(0, 80);
    console.log(`[飞书] 回复 (${message.chat_id}): ${preview}...`);

    // 始终发送格式化后的纯文本（避免 chatOnce 历史里仍带 Markdown 的 reply 原样发出）
    await sendFeishuMessage({ ...sendOpts, text: formatReplyForFeishu(reply) });
  } catch (error) {
    console.error("[飞书] Agent 处理失败:", error);
    try {
      await sendFeishuMessage({
        ...sendOpts,
        text: "处理消息时出错，请稍后再试。",
      });
    } catch (sendError) {
      console.error("[飞书] 发送错误提示失败:", sendError);
    }
  }
}

const eventDispatcher = new Lark.EventDispatcher({}).register({
  "im.message.receive_v1": async (data) => {
    await handleIncomingMessage(data);
  },
});

let isShuttingDown = false;

async function shutdown(signal: string) {
  if (isShuttingDown) {
    process.exit(1);
  }
  isShuttingDown = true;
  console.log(`\n收到 ${signal}，正在关闭飞书机器人…`);

  try {
    await wsClient.close();
  } catch {
    // ignore
  }

  process.exit(0);
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

console.log("正在启动飞书长连接机器人…");
console.log(`版本: ${FEISHU_BOT_VERSION}`);
console.log(`App ID: ${appId}`);

wsClient.start({ eventDispatcher });

console.log("飞书长连接已启动，等待消息…（Ctrl+C 退出）");
console.log("若 Ctrl+C 无反应，请新开终端执行: pkill -f 'ts-node feishu'");
