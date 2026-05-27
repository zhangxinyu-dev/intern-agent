import fs from "fs";
import type Anthropic from "@anthropic-ai/sdk";
import {
  projects,
  saveProjects,
  logs,
  saveLogs,
  type Project,
  type ProjectInput,
  type DailyLog,
} from "./storage.ts";

const SUMMARY_FILE = "summary.md";

const KNOWN_SKILLS = [
  "TypeScript",
  "JavaScript",
  "Python",
  "Java",
  "Go",
  "Vue",
  "Vue3",
  "React",
  "Node.js",
  "Spring",
  "Spring Cloud",
  "MCP",
  "Claude",
  "Agent",
  "Anthropic SDK",
  "Redis",
  "MySQL",
  "Docker",
  "Kubernetes",
  "Git",
  "REST API",
  "微服务",
  "AI Agent",
  "LLM",
  "Tool Calling",
  "dotenv",
];

function normalizeSkill(skill: string): string {
  const trimmed = skill.trim();
  const known = KNOWN_SKILLS.find((s) => s.toLowerCase() === trimmed.toLowerCase());
  return known ?? trimmed;
}

function extractSkillsFromProject(project: ProjectInput): string[] {
  const skills = new Set<string>();
  const text = [
    project.tech_stack,
    project.my_role,
    project.challenges,
    project.outcome,
    project.background,
  ].join(" ");

  for (const part of project.tech_stack.split(/[,，、+/\\|\s]+/)) {
    const trimmed = part.trim();
    if (trimmed.length >= 2) {
      skills.add(normalizeSkill(trimmed));
    }
  }

  for (const skill of KNOWN_SKILLS) {
    if (text.toLowerCase().includes(skill.toLowerCase())) {
      skills.add(skill);
    }
  }

  return [...skills].sort();
}

function todayString(): string {
  return new Date().toISOString().slice(0, 10);
}

function parseLogSkills(skillsText: string): string[] {
  return skillsText
    .split(/[,，、\n]/)
    .map((s) => normalizeSkill(s.trim()))
    .filter(Boolean);
}

type CombinedSkillStats = {
  projectCount: number;
  logMentions: number;
  firstDate?: string;
  lastDate?: string;
  problemCount: number;
  solutionCount: number;
};

function refreshAllProjectSkills() {
  for (let i = 0; i < projects.length; i++) {
    projects[i]!.skills = extractSkillsFromProject(projects[i]!);
  }
  if (projects.length > 0) {
    saveProjects(projects);
  }
}

function buildCombinedSkillStats(): Map<string, CombinedSkillStats> {
  const stats = new Map<string, CombinedSkillStats>();

  const ensure = (skill: string): CombinedSkillStats => {
    const existing = stats.get(skill) ?? {
      projectCount: 0,
      logMentions: 0,
      problemCount: 0,
      solutionCount: 0,
    };
    stats.set(skill, existing);
    return existing;
  };

  for (const project of projects) {
    for (const skill of project.skills) {
      const entry = ensure(skill);
      entry.projectCount += 1;
    }
  }

  for (const log of logs) {
    const skills = parseLogSkills(log.skills_learned);
    const hasProblem =
      log.problems.trim() !== "" && log.problems !== "无" && log.problems !== "暂无";
    const hasSolution =
      log.solutions.trim() !== "" &&
      log.solutions !== "无" &&
      log.solutions !== "暂无" &&
      !log.solutions.includes("未解决");

    for (const skill of skills) {
      const entry = ensure(skill);
      entry.logMentions += 1;
      entry.firstDate =
        !entry.firstDate || log.date < entry.firstDate ? log.date : entry.firstDate;
      entry.lastDate =
        !entry.lastDate || log.date > entry.lastDate ? log.date : entry.lastDate;
      if (hasProblem) entry.problemCount += 1;
      if (hasSolution) entry.solutionCount += 1;
    }
  }

  return stats;
}

function analyzeSkillsText(): string {
  if (projects.length === 0 && logs.length === 0) {
    return "暂无项目和日志记录，无法分析技能。请先使用 add_project 或 log_today 添加数据。";
  }

  refreshAllProjectSkills();
  const stats = buildCombinedSkillStats();

  if (stats.size === 0) {
    return "未识别到技能标签。请在项目中填写技术栈，或在日志中记录学到的技能。";
  }

  const recentCutoff = new Date();
  recentCutoff.setDate(recentCutoff.getDate() - 7);
  const recentCutoffStr = recentCutoff.toISOString().slice(0, 10);

  const sorted = [...stats.entries()].sort(
    (a, b) => b[1].projectCount + b[1].logMentions - (a[1].projectCount + a[1].logMentions)
  );

  const progressing: string[] = [];
  const needsWork: string[] = [];
  const suggestions: string[] = [];

  for (const [skill, s] of stats) {
    const total = s.projectCount + s.logMentions;
    const recentActivity = s.lastDate !== undefined && s.lastDate >= recentCutoffStr;
    const solvedRatio = s.problemCount > 0 ? s.solutionCount / s.problemCount : 1;

    if (recentActivity && (s.logMentions >= 2 || solvedRatio >= 0.5 || s.projectCount >= 1)) {
      progressing.push(
        `${skill}（合计${total}次：项目${s.projectCount}、日志${s.logMentions}${s.lastDate ? `，最近${s.lastDate}` : ""}）`
      );
    }

    if (
      s.problemCount > s.solutionCount ||
      (recentActivity && s.problemCount > 0 && solvedRatio < 0.5)
    ) {
      needsWork.push(
        `${skill}（${s.problemCount}个问题，${s.solutionCount}个已解决，需加强）`
      );
      suggestions.push(
        `针对「${skill}」：安排 1-2 小时专项练习，或向 mentor 请教未解决的问题。`
      );
    }

    if (s.logMentions === 0 && s.projectCount > 0) {
      suggestions.push(`「${skill}」仅在项目中出现：建议写入每日日志，记录实际练习过程。`);
    }

    if (s.logMentions === 1 && s.projectCount === 0) {
      suggestions.push(`「${skill}」仅提及一次：建议通过小项目巩固，并持续记录到 log_today。`);
    }

    if (s.lastDate && s.lastDate < recentCutoffStr && total >= 1) {
      suggestions.push(`「${skill}」最近7天未练习：建议复习文档或在新任务中应用。`);
    }
  }

  const topSkills = sorted.slice(0, 5).map(([skill]) => skill);
  const uniqueSuggestions = [...new Set(suggestions)];

  return [
    `数据来源：${projects.length} 个项目，${logs.length} 条日志，共 ${stats.size} 项技能`,
    "",
    "## 技能频次排行（项目 + 日志）",
    ...sorted.map(([skill, s], i) => {
      const total = s.projectCount + s.logMentions;
      return `${i + 1}. ${skill} — 合计 ${total} 次（项目 ${s.projectCount}，日志 ${s.logMentions}）`;
    }),
    "",
    `核心擅长技术栈：${topSkills.join("、")}`,
    "",
    "## 成长趋势",
    progressing.length > 0
      ? progressing.map((s) => `- ${s}`).join("\n")
      : "- 暂无足够数据，建议持续记录项目和日志",
    "",
    "## 需要加强的方向",
    needsWork.length > 0
      ? needsWork.map((s) => `- ${s}`).join("\n")
      : "- 暂无明显短板，继续保持",
    "",
    "## 具体建议",
    uniqueSuggestions.length > 0
      ? uniqueSuggestions.map((s, i) => `${i + 1}. ${s}`).join("\n")
      : "1. 整体进展良好，可尝试综合性项目整合多项技能。",
  ].join("\n");
}

export const tools: Anthropic.Tool[] = [
  {
    name: "add_project",
    description: "记录一个实习项目",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "项目名称" },
        background: { type: "string", description: "项目背景" },
        my_role: { type: "string", description: "负责部分" },
        tech_stack: { type: "string", description: "技术栈" },
        challenges: { type: "string", description: "遇到的挑战" },
        outcome: { type: "string", description: "最终成果" },
        duration: { type: "string", description: "持续时间" },
      },
      required: ["name", "background", "my_role", "tech_stack", "challenges", "outcome", "duration"],
    },
  },
  {
    name: "list_projects",
    description: "查看所有实习项目记录",
    input_schema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "analyze_skills",
    description:
      "统计项目和日志中的技能标签频次，分析成长趋势，识别进步明显的技能与需加强的方向，并给出具体建议",
    input_schema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "generate_resume_bullet",
    description: "根据项目名称生成 STAR 格式简历描述",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "项目名称" },
      },
      required: ["name"],
    },
  },
  {
    name: "export_summary",
    description: "将所有项目导出为 Markdown 实习总结，保存到 summary.md",
    input_schema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "log_today",
    description: "记录今天的工作内容",
    input_schema: {
      type: "object",
      properties: {
        date: { type: "string", description: "日期 YYYY-MM-DD，默认今天" },
        tasks_completed: { type: "string", description: "完成的任务" },
        skills_learned: { type: "string", description: "学到的技能，多个用逗号分隔" },
        problems: { type: "string", description: "遇到的问题" },
        solutions: { type: "string", description: "解决方案，未解决可填「暂无」" },
      },
      required: ["tasks_completed", "skills_learned", "problems", "solutions"],
    },
  },
  {
    name: "list_logs",
    description: "查看所有每日工作记录",
    input_schema: {
      type: "object",
      properties: {
        keyword: { type: "string", description: "可选，按关键词过滤" },
      },
    },
  },
  {
    name: "generate_weekly_report",
    description: "把最近7天的日志汇总成周报",
    input_schema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "get_suggestions",
    description: "根据历史记录给出下一步学习建议",
    input_schema: {
      type: "object",
      properties: {},
    },
  },
];

function formatProject(project: Project, index?: number): string {
  const prefix = index !== undefined ? `${index + 1}. ` : "";
  const skillsText =
    project.skills.length > 0 ? project.skills.join("、") : "（待提取）";
  return [
    `${prefix}${project.name}（${project.duration}）`,
    `  项目背景：${project.background}`,
    `  负责部分：${project.my_role}`,
    `  技术栈：${project.tech_stack}`,
    `  技能标签：${skillsText}`,
    `  遇到挑战：${project.challenges}`,
    `  最终成果：${project.outcome}`,
  ].join("\n");
}

function formatResumeBullet(project: Project): string {
  const oneLiner = `在${project.duration}期间，负责${project.name}中${project.my_role}，采用${project.tech_stack}应对${project.challenges}，最终${project.outcome}`;

  return [
    `# ${project.name} — 简历描述（STAR）`,
    "",
    "**情境（Situation）**",
    project.background,
    "",
    "**任务（Task）**",
    project.my_role,
    "",
    "**行动（Action）**",
    `技术栈：${project.tech_stack}`,
    `挑战与应对：${project.challenges}`,
    "",
    "**结果（Result）**",
    project.outcome,
    "",
    `**持续时间**：${project.duration}`,
    "",
    "**一句话简历 bullet：**",
    oneLiner,
  ].join("\n");
}

function buildSummaryMarkdown(): string {
  const lines: string[] = [
    "# 实习项目总结",
    "",
    `> 导出时间：${new Date().toLocaleString("zh-CN")}`,
    "",
    `共 ${projects.length} 个项目`,
    "",
  ];

  if (projects.length === 0) {
    lines.push("暂无项目记录。");
    return lines.join("\n");
  }

  refreshAllProjectSkills();
  const stats = buildCombinedSkillStats();
  if (stats.size > 0) {
    const skillRank = [...stats.entries()]
      .sort(
        (a, b) => b[1].projectCount + b[1].logMentions - (a[1].projectCount + a[1].logMentions)
      )
      .map(([s, c]) => `${s}（项目${c.projectCount}+日志${c.logMentions}）`)
      .join("、");
    lines.push("## 技能概览", "", skillRank, "");
  }

  for (const project of projects) {
    lines.push(
      `## ${project.name}`,
      "",
      `- **持续时间**：${project.duration}`,
      `- **项目背景**：${project.background}`,
      `- **负责部分**：${project.my_role}`,
      `- **技术栈**：${project.tech_stack}`,
      `- **技能标签**：${project.skills.length > 0 ? project.skills.join("、") : "无"}`,
      `- **遇到挑战**：${project.challenges}`,
      `- **最终成果**：${project.outcome}`,
      "",
      "### 简历描述（STAR）",
      "",
      formatResumeBullet(project),
      ""
    );
  }

  return lines.join("\n");
}

function formatLog(log: DailyLog, index?: number): string {
  const prefix = index !== undefined ? `${index + 1}. ` : "";
  return [
    `${prefix}[${log.date}]`,
    `  完成任务：${log.tasks_completed}`,
    `  学到技能：${log.skills_learned}`,
    `  遇到问题：${log.problems}`,
    `  解决方案：${log.solutions}`,
  ].join("\n");
}

function getRecentLogs(days: number): DailyLog[] {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days + 1);
  const cutoffStr = cutoff.toISOString().slice(0, 10);
  return logs
    .filter((log) => log.date >= cutoffStr)
    .sort((a, b) => a.date.localeCompare(b.date));
}

function generateWeeklyReportText(): string {
  const recent = getRecentLogs(7);

  if (recent.length === 0) {
    return "最近7天暂无日志记录，无法生成周报。";
  }

  const allSkills = new Set<string>();
  const allTasks: string[] = [];
  const allProblems: string[] = [];
  const allSolutions: string[] = [];

  for (const log of recent) {
    parseLogSkills(log.skills_learned).forEach((s) => allSkills.add(s));
    if (log.tasks_completed.trim()) allTasks.push(`[${log.date}] ${log.tasks_completed}`);
    if (log.problems.trim() && log.problems !== "无") {
      allProblems.push(`[${log.date}] ${log.problems}`);
    }
    if (
      log.solutions.trim() &&
      log.solutions !== "无" &&
      log.solutions !== "暂无"
    ) {
      allSolutions.push(`[${log.date}] ${log.solutions}`);
    }
  }

  return [
    `# 实习周报（${recent[0]!.date} ~ ${recent[recent.length - 1]!.date}）`,
    "",
    `记录天数：${recent.length} 天`,
    "",
    "## 本周完成任务",
    allTasks.map((t) => `- ${t}`).join("\n") || "- 无",
    "",
    "## 本周学习技能",
    [...allSkills].map((s) => `- ${s}`).join("\n") || "- 无",
    "",
    "## 本周遇到的问题",
    allProblems.map((p) => `- ${p}`).join("\n") || "- 无",
    "",
    "## 本周解决方案",
    allSolutions.map((s) => `- ${s}`).join("\n") || "- 无",
    "",
    "## 成长分析摘要",
    analyzeSkillsText(),
  ].join("\n");
}

function getSuggestionsText(): string {
  if (logs.length === 0 && projects.length === 0) {
    return "暂无历史记录。建议：每天下班前用 log_today 记录工作内容，并用 add_project 记录项目，之后可调用 analyze_skills 分析成长。";
  }

  refreshAllProjectSkills();
  const stats = buildCombinedSkillStats();
  const recent = getRecentLogs(7);
  const suggestions: string[] = [];

  if (recent.length < 3) {
    suggestions.push("记录频率偏低：建议每个工作日至少记录一条日志，便于追踪成长曲线。");
  }

  for (const [skill, s] of stats) {
    if (s.problemCount > s.solutionCount) {
      suggestions.push(
        `「${skill}」有 ${s.problemCount - s.solutionCount} 个未解决问题：建议专门安排时间查阅文档或向 mentor 请教。`
      );
    }
    if (s.logMentions + s.projectCount === 1) {
      suggestions.push(`「${skill}」仅提及一次：建议通过小项目加深实践，巩固所学。`);
    }
  }

  const recentSkills = new Set(recent.flatMap((l) => parseLogSkills(l.skills_learned)));
  const olderLogs = logs.filter((l) => !recent.some((r) => r.date === l.date));
  const olderSkills = new Set(olderLogs.flatMap((l) => parseLogSkills(l.skills_learned)));

  for (const skill of olderSkills) {
    if (!recentSkills.has(skill)) {
      suggestions.push(`「${skill}」最近7天未继续练习：建议复习或应用到新任务中，避免技能生疏。`);
    }
  }

  if (suggestions.length === 0) {
    suggestions.push("整体进展良好！建议：尝试挑战一个综合性小项目，或主动承担 Agent/MCP 相关的新任务。");
  }

  return ["# 下一步学习建议", "", ...suggestions.map((s, i) => `${i + 1}. ${s}`)].join("\n");
}

export function handleToolUse(
  block: Anthropic.Messages.ToolUseBlock,
  messages: Anthropic.MessageParam[]
) {
  console.log("调用工具：", block.name);

  if (block.name === "add_project") {
    const input = block.input as ProjectInput;
    const skills = extractSkillsFromProject(input);
    const project: Project = { ...input, skills };
    const existingIndex = projects.findIndex((p) => p.name === project.name);

    if (existingIndex === -1) {
      projects.push(project);
    } else {
      projects[existingIndex] = project;
    }
    saveProjects(projects);

    console.log("已记录项目：", project.name);

    messages.push({
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: block.id,
          content: `已记录项目：${project.name}\n技能标签：${skills.length > 0 ? skills.join("、") : "无"}`,
        },
      ],
    });
    return;
  }

  if (block.name === "list_projects") {
    messages.push({
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: block.id,
          content:
            projects.length > 0
              ? projects.map((p, i) => formatProject(p, i)).join("\n\n")
              : "暂无项目记录",
        },
      ],
    });
    return;
  }

  if (block.name === "analyze_skills") {
    console.log("正在分析技能…");
    messages.push({
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: block.id,
          content: analyzeSkillsText(),
        },
      ],
    });
    return;
  }

  if (block.name === "generate_resume_bullet") {
    const input = block.input as { name: string };
    const project = projects.find((p) => p.name === input.name);

    if (!project) {
      messages.push({
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: block.id,
            content: `未找到项目：${input.name}`,
          },
        ],
      });
      return;
    }

    messages.push({
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: block.id,
          content: formatResumeBullet(project),
        },
      ],
    });
    return;
  }

  if (block.name === "export_summary") {
    const markdown = buildSummaryMarkdown();
    fs.writeFileSync(SUMMARY_FILE, markdown);

    console.log("已导出：", SUMMARY_FILE);

    messages.push({
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: block.id,
          content: `已导出实习总结到 ${SUMMARY_FILE}（${projects.length} 个项目）`,
        },
      ],
    });
    return;
  }

  if (block.name === "log_today") {
    const input = block.input as Partial<DailyLog> & {
      tasks_completed: string;
      skills_learned: string;
      problems: string;
      solutions: string;
    };
    const date = input.date ?? todayString();
    const entry: DailyLog = {
      date,
      tasks_completed: input.tasks_completed,
      skills_learned: input.skills_learned,
      problems: input.problems,
      solutions: input.solutions,
    };

    const existingIndex = logs.findIndex((l) => l.date === date);
    if (existingIndex === -1) {
      logs.push(entry);
    } else {
      logs[existingIndex] = entry;
    }
    saveLogs(logs);

    console.log("已记录每日日志：", date);

    messages.push({
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: block.id,
          content: `已成功记录 ${date} 的工作内容`,
        },
      ],
    });
    return;
  }

  if (block.name === "list_logs") {
    const input = block.input as { keyword?: string };
    let results = [...logs].sort((a, b) => b.date.localeCompare(a.date));

    if (input.keyword?.trim()) {
      const kw = input.keyword.toLowerCase();
      results = results.filter(
        (l) =>
          l.date.includes(kw) ||
          l.tasks_completed.toLowerCase().includes(kw) ||
          l.skills_learned.toLowerCase().includes(kw) ||
          l.problems.toLowerCase().includes(kw) ||
          l.solutions.toLowerCase().includes(kw)
      );
    }

    messages.push({
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: block.id,
          content:
            results.length > 0
              ? results.map((l, i) => formatLog(l, i)).join("\n\n")
              : "暂无每日记录",
        },
      ],
    });
    return;
  }

  if (block.name === "generate_weekly_report") {
    messages.push({
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: block.id,
          content: generateWeeklyReportText(),
        },
      ],
    });
    return;
  }

  if (block.name === "get_suggestions") {
    messages.push({
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: block.id,
          content: getSuggestionsText(),
        },
      ],
    });
  }
}
