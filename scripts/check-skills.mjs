import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skillsDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, ".agents", "skills");
const maxSkillBytes = 32 * 1024;
const scriptExtensions = new Set([".py", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".sh", ".ps1"]);
const problems = [];
let skillCount = 0;
let scriptCount = 0;
let csvCount = 0;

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

function parseCsv(text, label = "", issues = []) {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let line = 1;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else if (char === "\r" || char === "\n") {
        if (char === "\r" && source[index + 1] === "\n") index += 1;
        line += 1;
        field += "\n";
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      if (field === "") {
        quoted = true;
      } else {
        const kind = field.trim() === "" ? "quoted field has leading whitespace" : "quote inside unquoted field";
        issues.push(`${label}:${line}: ${kind}`);
      }
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      line += 1;
    } else {
      field += char;
    }
  }
  if (quoted) issues.push(`${label}:${line}: unterminated quoted field`);
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function checkCsv(file) {
  csvCount += 1;
  const text = readFileSync(file, "utf8");
  const label = relative(file);
  const issues = [];
  const rows = parseCsv(text, label, issues);
  for (const issue of issues) problems.push(issue);
  if (rows.length === 0) {
    problems.push(`${label}: empty CSV`);
    return;
  }
  const width = rows[0].length;
  for (const [index, row] of rows.entries()) {
    if (row.length !== width) {
      problems.push(`${label}:${index + 1}: ${row.length} fields, expected ${width}`);
    }
    for (const cell of row) {
      if (/^deprecated:\s*use /i.test(cell.trim())) {
        problems.push(`${label}:${index + 1}: placeholder value ${JSON.stringify(cell.trim())}`);
      }
    }
  }
}

function checkStackList(file) {
  const text = readFileSync(file, "utf8");
  const match = text.match(/\*\*Available stacks:\*\*([^\n]*)/);
  if (!match) return;
  const listed = new Set(Array.from(match[1].matchAll(/`([^`]+)`/g), (item) => item[1]));
  const skillRoot = skillRootFor(file);
  if (!skillRoot) return;
  const stacksDir = path.join(skillRoot, "data", "stacks");
  if (!statSync(stacksDir, { throwIfNoEntry: false })?.isDirectory()) return;
  for (const stack of readdirSync(stacksDir).filter((name) => name.endsWith(".csv"))) {
    const name = path.basename(stack, ".csv");
    if (!listed.has(name)) {
      problems.push(`${relative(file)}: available stacks omits ${name}`);
    }
  }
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
  checkStackList(file);
}

for (const file of walk(skillsDir).filter((item) => path.extname(item).toLowerCase() === ".csv")) {
  checkCsv(file);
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

console.log(
  `Skill validation passed: ${skillCount} SKILL.md file(s), ${scriptCount} script file(s), ${csvCount} CSV file(s).`,
);
