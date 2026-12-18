import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const python = process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python";
if (!existsSync(python)) throw new Error("Create the Python virtual environment first. See README.md.");
const result = spawnSync(python, process.argv.slice(2), { stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
