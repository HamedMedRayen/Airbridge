// Cross-platform helper: npm run setup | seed | dev | start | test
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PY = process.platform === "win32" ? "python" : "python3";
const NPM = process.platform === "win32" ? "npm.cmd" : "npm";
const shell = process.platform === "win32";

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd: path.join(ROOT, cwd), stdio: "inherit", shell });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
function start(name, cmd, args, cwd) {
  const p = spawn(cmd, args, { cwd: path.join(ROOT, cwd), shell, env: process.env });
  const tag = `[${name}] `;
  p.stdout.on("data", (d) => process.stdout.write(d.toString().replace(/^/gm, tag)));
  p.stderr.on("data", (d) => process.stderr.write(d.toString().replace(/^/gm, tag)));
  p.on("exit", (code) => { console.log(`${tag}stopped (${code})`); process.exit(code ?? 0); });
  return p;
}

const engine = () => start("engine", PY, ["-m", "uvicorn", "app.main:app", "--port", "8000"], "engine");
const server = () => start("server", "node", ["src/index.js"], "server");

switch (process.argv[2]) {
  case "setup":
    run(PY, ["-m", "pip", "install", "-r", "requirements.txt"], "engine");
    run(NPM, ["install"], "server");
    run(NPM, ["install"], "web");
    run(NPM, ["run", "build"], "web");
    console.log("\nSetup done. Next: npm run seed, then npm run dev");
    break;
  case "seed":
    run(PY, ["-m", "app.seed", "--wipe"], "engine");
    break;
  case "dev":
    engine(); server(); start("web", NPM, ["run", "dev"], "web");
    console.log("Open http://localhost:5173 (first plan takes about 15 s)");
    break;
  case "start":
    engine(); server();
    console.log("Open http://localhost:4000");
    break;
  case "test":
    run(PY, ["-m", "pytest", "-q", "tests"], ".");
    break;
  default:
    console.log("usage: npm run setup | seed | dev | start | test");
}
