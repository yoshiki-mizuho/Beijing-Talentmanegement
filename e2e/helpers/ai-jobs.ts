import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export async function runAiJobsOnce() {
  await execFileAsync(process.execPath, ["--import", "tsx", "scripts/run-ai-jobs.ts"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      HUB_NAME: "talenthub",
      PLATFORM_USER_ORG_GRPC_ADDR: "127.0.0.1:50051",
      PLATFORM_LLM_GRPC_ADDR: "127.0.0.1:50051",
    },
    timeout: 7 * 60 * 1000,
  });
}

export async function setFakeLlmError(error: "unavailable" | null) {
  await fetch("http://127.0.0.1:50052/__fake/llm-error", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ error }),
  });
}
