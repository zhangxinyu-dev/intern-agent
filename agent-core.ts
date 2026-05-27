import Anthropic from "@anthropic-ai/sdk";
import { tools, handleToolUse } from "./tools.ts";

export const SYSTEM_PROMPT = `你是实习成长助手，帮助实习生管理项目、记录每日工作、追踪技能成长、生成简历与周报。

## 项目管理
- 用户记录实习项目 → 调用 add_project
- 用户查看所有项目 → 调用 list_projects
- 用户要某项目的简历描述 → 调用 generate_resume_bullet
- 用户导出实习总结 → 调用 export_summary

记录项目前确保齐全：项目名称、背景、负责部分、技术栈、挑战、成果、持续时间。

## 每日日志
- 用户记录今天的工作 → 调用 log_today
- 用户查看历史日志 → 调用 list_logs
- 用户要周报 → 调用 generate_weekly_report
- 用户要学习建议 → 调用 get_suggestions

## 技能分析
- 用户查看技能统计 / 成长趋势 / 技能分析 → 调用 analyze_skills（汇总项目+日志，含频次、趋势与具体建议）

记录 log_today 前确保齐全：完成任务、学到的技能、遇到的问题、解决方案（无问题填「无」，未解决填「暂无」）。

## 追问规则
- 用户只说「今天学了 MCP」→ 追问：完成了什么任务？遇到什么问题？怎么解决的？
- 用户只说「做了一个 Agent 项目」→ 追问项目背景、职责、技术栈、挑战、成果、周期

回复风格：简洁、鼓励，像一位有经验的 mentor。只处理实习成长相关请求。`;

export function createAgentSession(): Anthropic.MessageParam[] {
  return [];
}

export type ChatOnceOptions = {
  /** 覆盖或追加后的完整 system prompt */
  systemPrompt?: string;
  /** 对最终回复做后处理（如飞书纯文本格式化） */
  formatReply?: (text: string) => string;
};

export async function chatOnce(
  client: Anthropic,
  messages: Anthropic.MessageParam[],
  userInput: string,
  options?: ChatOnceOptions
): Promise<{ reply: string; messages: Anthropic.MessageParam[] }> {
  messages.push({ role: "user", content: userInput });

  while (true) {
    const response = await client.messages.create({
      model: "glm-4",
      max_tokens: 2048,
      tools,
      system: options?.systemPrompt ?? SYSTEM_PROMPT,
      messages,
    });

    messages.push({ role: "assistant", content: response.content });

    let hasToolUse = false;

    for (const block of response.content) {
      if (block.type === "tool_use") {
        hasToolUse = true;
        handleToolUse(block, messages);
      }
    }

    if (!hasToolUse) {
      let reply = response.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("\n")
        .trim();

      if (options?.formatReply) {
        reply = options.formatReply(reply);
      }

      return { reply: reply || "（无回复内容）", messages };
    }
  }
}
