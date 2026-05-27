import fs from "fs";

export type Project = {
  name: string;
  background: string;
  my_role: string;
  tech_stack: string;
  challenges: string;
  outcome: string;
  duration: string;
  skills: string[];
};

export type ProjectInput = Omit<Project, "skills">;

const PROJECTS_FILE = "projects.json";

export function loadProjects(): Project[] {
  if (fs.existsSync(PROJECTS_FILE)) {
    const raw = JSON.parse(fs.readFileSync(PROJECTS_FILE, "utf-8")) as Array<
      Project & { skills?: string[] }
    >;
    return raw.map((p) => ({
      ...p,
      skills: p.skills ?? [],
    }));
  }
  return [];
}

export function saveProjects(projects: Project[]) {
  fs.writeFileSync(PROJECTS_FILE, JSON.stringify(projects, null, 2));
}

export const projects: Project[] = loadProjects();

export type DailyLog = {
  date: string;
  tasks_completed: string;
  skills_learned: string;
  problems: string;
  solutions: string;
};

const LOGS_FILE = "logs.json";

export function loadLogs(): DailyLog[] {
  if (fs.existsSync(LOGS_FILE)) {
    return JSON.parse(fs.readFileSync(LOGS_FILE, "utf-8"));
  }
  return [];
}

export function saveLogs(logs: DailyLog[]) {
  fs.writeFileSync(LOGS_FILE, JSON.stringify(logs, null, 2));
}

export const logs: DailyLog[] = loadLogs();
