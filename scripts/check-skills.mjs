import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skillsDir = path.join(root, ".agents", "skills");
const maxSkillBytes = 32 * 1024;
const scriptExtensions = new Set([".py", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".sh", ".ps1"]);
const problems = [];
let skillCount = 0;
let scriptCount = 0;

function walk(dir) {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function relative(file) {
  return path.relative(root, file).split(path.sep).join("/");
}

function skillRootFor(file) {
  let dir = path.dirname(file);
  while (dir.startsWith(skillsDir)) {
    if (statSync(path.join(dir, "SKILL.md"), { throwIfNoEntry: false })?.isFile()) return dir;
    if (dir === skillsDir) break;
    dir = path.dirname(dir);
  }
  return null;
}

const skillFiles = walk(skillsDir).filter((file) => path.basename(file) === "SKILL.md");

for (const file of skillFiles) {
  skillCount += 1;
  const text = readFileSync(file, "utf8");
  const bytes = Buffer.byteLength(text, "utf8");
  if (bytes > maxSkillBytes) {
    problems.push(`${relative(file)}: ${bytes} bytes exceeds the ${maxSkillBytes}-byte limit`);
  }

  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") {
    problems.push(`${relative(file)}: missing YAML frontmatter`);
    continue;
  }
  const close = lines.indexOf("---", 1);
  if (close === -1) {
    problems.push(`${relative(file)}: unterminated YAML frontmatter`);
    continue;
  }
  const description = lines
    .slice(1, close)
    .find((line) => /^description\s*:/.test(line));
  if (!description || !description.slice(description.indexOf(":") + 1).trim()) {
    problems.push(`${relative(file)}: frontmatter has no description`);
  }
}

for (const file of walk(skillsDir)) {
  const ext = path.extname(file).toLowerCase();
  let looksLikeScript = scriptExtensions.has(ext);
  if (!looksLikeScript) {
    const firstBytes = readFileSync(file).subarray(0, 2).toString("utf8");
    looksLikeScript = firstBytes === "#!";
  }
  if (!looksLikeScript) continue;

  scriptCount += 1;
  const skillRoot = skillRootFor(file);
  const source = skillRoot ? path.join(skillRoot, "SOURCE.md") : null;
  if (!source || !statSync(source, { throwIfNoEntry: false })?.isFile()) {
    problems.push(`${relative(file)}: skill scripts require SOURCE.md in the same skill folder`);
  }
}

if (problems.length > 0) {
  console.error("Skill validation failed:");
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}

console.log(`Skill validation passed: ${skillCount} SKILL.md file(s), ${scriptCount} script file(s).`);
