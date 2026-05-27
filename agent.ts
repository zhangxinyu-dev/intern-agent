import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import readline from "readline";
import Anthropic from "@anthropic-ai/sdk";
import { chatOnce, createAgentSession } from "./agent-core.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, ".env") });

const apiKey = process.env.ANTHROPIC_API_KEY;
const baseURL = process.env.ANTHROPIC_BASE_URL;

if (!apiKey || !baseURL) {
  console.error("缺少环境变量：请在 .env 中设置 ANTHROPIC_API_KEY 和 ANTHROPIC_BASE_URL");
  process.exit(1);
}

const client = new Anthropic({ apiKey, baseURL });
const messages = createAgentSession();

async function main() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const askUser = () => {
    rl.question("你：", async (userInput) => {
      if (userInput === "退出") {
        rl.close();
        return;
      }

      console.log("\n========== 实习成长助手 ==========\n");
      const { reply } = await chatOnce(client, messages, userInput);

      console.log("\n========== 助手回复 ==========\n");
      console.log(reply);
      askUser();
    });
  };

  askUser();
}

main();
