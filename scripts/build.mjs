import {execFileSync} from "node:child_process";

const tasks = process.env.WORKERS_CI === "1" ? ["website"] : ["native:build", "plugin:build"];
for (const task of tasks) {
  execFileSync(process.execPath, [process.env.npm_execpath, "run", task], {stdio: "inherit"});
}
