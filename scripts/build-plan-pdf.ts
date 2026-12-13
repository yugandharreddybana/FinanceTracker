/**
 * Compiles the current plan and execution prompts into docs/MASTER_BUILD_PLAN.pdf.
 *
 * Sources, in order:
 *   docs/MASTER_BUILD_PLAN.md
 *   docs/prompts/**\/*.md (stable path sort)
 *
 * Uses the Playwright package already declared at the repo root and the
 * system Chrome channel so the script does not download a second browser.
 */
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "docs", "MASTER_BUILD_PLAN.pdf");

type Heading = { level: number; text: string; id: string; doc: string };

function walkMarkdown(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkMarkdown(full));
    else if (entry.isFile() && entry.name.endsWith(".md")) out.push(full);
  }
  return out;
}

function sourceFiles(): string[] {
  const prompts = walkMarkdown(path.join(ROOT, "docs", "prompts")).sort((a, b) =>
    a.localeCompare(b)
  );
  return [
    path.join(ROOT, "docs", "MASTER_BUILD_PLAN.md"),
    ...prompts,
  ];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function slug(value: string, used: Map<string, number>): string {
  const base = value
    .toLowerCase()
    .replace(/`/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80) || "section";
  const n = used.get(base) ?? 0;
  used.set(base, n + 1);
  return n === 0 ? base : `${base}-${n + 1}`;
}

function inline(value: string): string {
  let html = escapeHtml(value);
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label, href) => {
    const safe = String(href).startsWith("http") || String(href).startsWith("docs/") || String(href).startsWith("#")
      ? escapeHtml(String(href))
      : escapeHtml(String(href));
    return `<a href="${safe}">${label}</a>`;
  });
  return html;
}

function isTableRow(line: string): boolean {
  return /^\s*\|/.test(line) && /\|/.test(line.trim().slice(1));
}

function parseTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isDividerRow(line: string): boolean {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

function renderMarkdown(markdown: string, docLabel: string, used: Map<string, number>): { html: string; headings: Heading[] } {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const headings: Heading[] = [];
  const parts: string[] = [];
  let i = 0;

  const pushParagraph = (buf: string[]) => {
    if (buf.length === 0) return;
    parts.push(`<p>${inline(buf.join(" "))}</p>`);
    buf.length = 0;
  };

  while (i < lines.length) {
    const line = lines[i];

    if (line.startsWith("```")) {
      const lang = line.slice(3).trim();
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith("```")) {
        body.push(lines[i]);
        i += 1;
      }
      i += 1;
      const diagram = lang === "diagram" || lang === "text" || lang === "" || lang === "mermaid";
      const cls = diagram ? "diagram" : "code";
      const caption = diagram ? `<div class="caption">${escapeHtml(lang || "diagram")}</div>` : "";
      parts.push(`${caption}<pre class="${cls}">${escapeHtml(body.join("\n"))}</pre>`);
      continue;
    }

    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2].trim();
      const id = slug(`${docLabel}-${text}`, used);
      headings.push({ level, text, id, doc: docLabel });
      parts.push(`<h${level} id="${id}">${inline(text)}</h${level}>`);
      i += 1;
      continue;
    }

    if (isTableRow(line)) {
      const rows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i])) {
        if (!isDividerRow(lines[i])) rows.push(parseTableRow(lines[i]));
        i += 1;
      }
      if (rows.length > 0) {
        const header = rows[0];
        const body = rows.slice(1);
        const thead = `<tr>${header.map((c) => `<th>${inline(c)}</th>`).join("")}</tr>`;
        const tbody = body
          .map((row) => `<tr>${row.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`)
          .join("");
        parts.push(`<table><thead>${thead}</thead><tbody>${tbody}</tbody></table>`);
      }
      continue;
    }

    if (/^\s*([-*])\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
        i += 1;
      }
      parts.push(`<ul>${items.map((item) => `<li>${inline(item)}</li>`).join("")}</ul>`);
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i += 1;
      }
      parts.push(`<ol>${items.map((item) => `<li>${inline(item)}</li>`).join("")}</ol>`);
      continue;
    }

    if (/^---+$/.test(line.trim())) {
      parts.push("<hr/>");
      i += 1;
      continue;
    }

    if (line.trim() === "") {
      i += 1;
      continue;
    }

    const buf = [line.trim()];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].startsWith("#") &&
      !lines[i].startsWith("```") &&
      !isTableRow(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^---+$/.test(lines[i].trim())
    ) {
      buf.push(lines[i].trim());
      i += 1;
    }
    pushParagraph(buf);
  }

  return { html: parts.join("\n"), headings };
}

function buildHtml(files: string[]): string {
  const used = new Map<string, number>();
  const sections: string[] = [];
  const toc: Heading[] = [];

  files.forEach((file, index) => {
    const rel = path.relative(ROOT, file);
    const markdown = fs.readFileSync(file, "utf8");
    const rendered = renderMarkdown(markdown, rel, used);
    toc.push(...rendered.headings.filter((h) => h.level <= 2));
    sections.push(
      `<section class="doc${index === 0 ? " first" : ""}"><p class="doc-path">${escapeHtml(rel)}</p>${rendered.html}</section>`
    );
  });

  const tocHtml = toc
    .map(
      (h) =>
        `<li class="toc-l${h.level}"><a href="#${h.id}">${escapeHtml(h.text.replace(/`/g, ""))}</a></li>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>FinanceTracker Master Build Plan</title>
<style>
  @page { size: A4; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: #1c2430; font-size: 11pt; line-height: 1.45; }
  h1 { font-size: 20pt; margin: 0 0 8px; page-break-after: avoid; color: #0f2744; }
  h2 { font-size: 14pt; margin: 18px 0 6px; page-break-after: avoid; color: #16375c; border-bottom: 1px solid #d5deea; padding-bottom: 2px; }
  h3 { font-size: 12pt; margin: 14px 0 4px; page-break-after: avoid; color: #24507a; }
  h4 { font-size: 11pt; margin: 10px 0 4px; page-break-after: avoid; }
  p { margin: 6px 0; }
  a { color: #1d4e89; text-decoration: none; }
  code { font-family: "Cascadia Code", "SFMono-Regular", Consolas, monospace; font-size: 9pt; background: #f3f6fa; padding: 0 3px; border-radius: 3px; }
  pre { font-family: "Cascadia Code", Consolas, monospace; font-size: 8.5pt; line-height: 1.35; background: #f6f8fb; border: 1px solid #d5deea; border-radius: 6px; padding: 8px 10px; white-space: pre-wrap; word-break: break-word; page-break-inside: avoid; }
  pre.diagram { background: #f4f7f4; border-color: #c5d5c8; }
  .caption { font-size: 8.5pt; letter-spacing: 0.04em; text-transform: uppercase; color: #5c6b7a; margin-top: 8px; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0 12px; page-break-inside: avoid; font-size: 9pt; }
  th, td { border: 1px solid #c9d4e3; padding: 4px 6px; vertical-align: top; text-align: left; }
  th { background: #e7eef7; }
  ul, ol { margin: 6px 0 6px 18px; padding: 0; }
  li { margin: 2px 0; }
  hr { border: 0; border-top: 1px solid #d5deea; margin: 12px 0; }
  .cover { margin-bottom: 18px; }
  .cover h1 { font-size: 26pt; }
  .meta { color: #526174; font-size: 10pt; }
  .doc { page-break-before: always; }
  .doc.first { page-break-before: auto; }
  .doc-path { font-family: Consolas, monospace; font-size: 8.5pt; color: #607084; margin-top: 0; }
  .toc { page-break-after: always; }
  .toc ol { list-style: none; margin-left: 0; }
  .toc li { margin: 2px 0; }
  .toc-l1 { font-weight: 650; margin-top: 8px; }
  .toc-l2 { margin-left: 14px; font-weight: 400; }
</style>
</head>
<body>
<section class="cover">
  <h1>FinanceTracker Master Build Plan</h1>
  <p class="meta">React, Express, and Prisma architecture blueprint and Phase 1 execution prompts. Generated from the current Markdown sources.</p>
</section>
<section class="toc">
  <h1>Contents</h1>
  <ol>${tocHtml}</ol>
</section>
${sections.join("\n")}
</body>
</html>`;
}

async function main() {
  const files = sourceFiles();
  for (const file of files) {
    if (!fs.existsSync(file)) {
      console.error(`Missing source: ${path.relative(ROOT, file)}`);
      process.exit(1);
    }
  }
  const html = buildHtml(files);
  const requiredSections = ["Master Build Plan", "Phase 1 Master Prompt"];
  for (let subphase = 1; subphase <= 7; subphase++) {
    requiredSections.push(`Sub-Phase 1.${subphase}`);
  }
  if (!html.includes("<table>") || requiredSections.some((heading) => !html.includes(heading))) {
    console.error("HTML compiler dropped a required section.");
    process.exit(1);
  }
  const htmlPath = path.join(ROOT, "docs", ".MASTER_BUILD_PLAN.preview.html");
  fs.writeFileSync(htmlPath, html);

  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  await page.goto(`file://${htmlPath}`, { waitUntil: "load" });
  await page.pdf({
    path: OUT,
    format: "A4",
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate:
      '<div style="font-size:8px;width:100%;padding:0 12mm;color:#526174;font-family:Arial,sans-serif;">FinanceTracker Master Build Plan</div>',
    footerTemplate:
      '<div style="font-size:8px;width:100%;padding:0 12mm;color:#526174;font-family:Arial,sans-serif;"><span>docs/MASTER_BUILD_PLAN.pdf</span><span style="float:right">Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>',
    margin: { top: "16mm", bottom: "14mm", left: "12mm", right: "12mm" },
  });
  await browser.close();
  fs.rmSync(htmlPath, { force: true });

  const stat = fs.statSync(OUT);
  const fd = fs.openSync(OUT, "r");
  const magic = Buffer.alloc(5);
  fs.readSync(fd, magic, 0, 5, 0);
  fs.closeSync(fd);
  if (magic.toString() !== "%PDF-" || stat.size < 50_000) {
    console.error(`PDF check failed (size ${stat.size}, magic ${magic.toString()})`);
    process.exit(1);
  }
  console.log(`Wrote ${path.relative(ROOT, OUT)} (${stat.size} bytes) from ${files.length} markdown files.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
