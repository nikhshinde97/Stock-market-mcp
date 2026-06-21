/**
 * generate_html_report
 *
 * Converts the daily equity research brief into a beautiful, self-contained
 * HTML file and saves it to C:\shareMarket\reports\YYYY-MM-DD.html
 *
 * Features:
 *  - Color-coded sections (green = WATCH/STRONG, red = AVOID, yellow = caution)
 *  - Responsive card layout
 *  - Print-friendly CSS
 *  - All CSS inline — zero external dependencies, works offline
 *  - Opens directly in any browser
 */

import { writeFileSync, mkdirSync, existsSync } from "fs";
import { join } from "path";
import { z } from "zod";
import { logToolCall, logError } from "../utils/logger.js";

export const HtmlReportInputSchema = z.object({
  /** The full daily brief text (markdown format from the daily brief routine) */
  content: z.string().min(50).describe("Full daily brief text to convert to HTML"),
  /** IST date in YYYY-MM-DD format. Defaults to today. */
  date: z.string().optional().describe("Date in YYYY-MM-DD format (e.g. 2026-06-02)"),
  /** Optional custom title override */
  title: z.string().optional().describe("Custom report title"),
});

type Input = z.infer<typeof HtmlReportInputSchema>;

// ─── Markdown → HTML converter ────────────────────────────────────────────────

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function mdToHtml(md: string): string {
  const lines = md.split("\n");
  const out: string[] = [];
  let inTable = false;
  let tableHeaderDone = false;
  let inCodeBlock = false;
  let inList = false;

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i] ?? "";

    // Code blocks
    if (line.trim().startsWith("```")) {
      if (!inCodeBlock) {
        if (inList) { out.push("</ul>"); inList = false; }
        inCodeBlock = true;
        out.push('<pre class="code-block">');
      } else {
        inCodeBlock = false;
        out.push("</pre>");
      }
      continue;
    }
    if (inCodeBlock) {
      out.push(esc(line));
      continue;
    }

    // Section dividers (=====)
    if (/^={10,}/.test(line.trim())) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push('<hr class="section-rule">');
      continue;
    }
    if (/^-{10,}/.test(line.trim())) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push('<hr class="thin-rule">');
      continue;
    }

    // Tables
    if (line.trim().startsWith("|")) {
      if (!inTable) {
        if (inList) { out.push("</ul>"); inList = false; }
        inTable = true;
        tableHeaderDone = false;
        out.push('<table>');
      }
      if (line.trim().replace(/[\|\-\s]/g, "") === "") {
        tableHeaderDone = true;
        continue;
      }
      const cells = line.split("|").slice(1, -1).map(c => (c ?? "").trim());
      const tag = !tableHeaderDone ? "th" : "td";
      out.push(`<tr>${cells.map(c => `<${tag}>${inlineFormat(c)}</${tag}>`).join("")}</tr>`);
      continue;
    } else if (inTable) {
      out.push("</table>");
      inTable = false;
    }

    // Headings
    if (line.startsWith("#### ")) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<h4>${inlineFormat(esc(line.slice(5)))}</h4>`);
      continue;
    }
    if (line.startsWith("### ")) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<h3>${inlineFormat(esc(line.slice(4)))}</h3>`);
      continue;
    }
    if (line.startsWith("## ")) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<h2>${inlineFormat(esc(line.slice(3)))}</h2>`);
      continue;
    }
    if (line.startsWith("# ")) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<h1>${inlineFormat(esc(line.slice(2)))}</h1>`);
      continue;
    }

    // Stock entry lines (key : value format with 3+ spaces leading)
    if (/^   [A-Za-z🚫📋⚠️ ]{3,15}\s*:/.test(line)) {
      if (inList) { out.push("</ul>"); inList = false; }
      const colonIdx = line.indexOf(":");
      const key = line.slice(0, colonIdx).trim();
      const val = line.slice(colonIdx + 1).trim();
      out.push(`<div class="kv-row"><span class="kv-key">${esc(key)}</span><span class="kv-val">${inlineFormat(esc(val))}</span></div>`);
      continue;
    }

    // Bullet points (•, -, *)
    if (/^[•\-\*] /.test(line.trim())) {
      if (!inList) { out.push("<ul>"); inList = true; }
      out.push(`<li>${inlineFormat(esc(line.trim().slice(2)))}</li>`);
      continue;
    }
    // Numbered list
    if (/^\d+\. /.test(line.trim())) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<li class="numbered">${inlineFormat(esc(line.trim().replace(/^\d+\. /, "")))}</li>`);
      continue;
    }
    if (inList) { out.push("</ul>"); inList = false; }

    // Blank line
    if (line.trim() === "") {
      out.push("<br>");
      continue;
    }

    // Blockquote (disclaimer lines)
    if (line.trim().startsWith(">")) {
      out.push(`<blockquote>${inlineFormat(esc(line.trim().slice(1).trim()))}</blockquote>`);
      continue;
    }

    // Regular paragraph
    out.push(`<p>${inlineFormat(esc(line))}</p>`);
  }

  if (inTable) out.push("</table>");
  if (inList) out.push("</ul>");

  return out.join("\n");
}

function inlineFormat(s: string): string {
  return s
    // Bold
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    // Italic
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    // Inline code
    .replace(/`(.+?)`/g, "<code>$1</code>")
    // Colour labels
    .replace(/\b(WATCH|NEWS_CATALYST_WATCH)\b/g, '<span class="badge badge-green">$1</span>')
    .replace(/\b(AVOID|AVOID_FOR_NOW)\b/g, '<span class="badge badge-red">$1</span>')
    .replace(/\b(RESEARCH_FURTHER)\b/g, '<span class="badge badge-blue">$1</span>')
    .replace(/\b(DATA_INSUFFICIENT)\b/g, '<span class="badge badge-grey">$1</span>')
    .replace(/\b(STRONG|BULLISH)\b/g, '<span class="badge badge-green">$1</span>')
    .replace(/\b(BEARISH|HIGH RISK)\b/g, '<span class="badge badge-red">$1</span>')
    .replace(/\b(NEUTRAL|SIDEWAYS)\b/g, '<span class="badge badge-yellow">$1</span>')
    .replace(/🚫/g, '<span class="flag-red">🚫</span>')
    .replace(/📋/g, '<span class="flag-yellow">📋</span>')
    .replace(/⚠️/g, '<span class="flag-yellow">⚠️</span>')
    .replace(/✅/g, '<span class="flag-green">✅</span>')
    .replace(/🟢/g, '<span class="flag-green">🟢</span>')
    .replace(/🔴/g, '<span class="flag-red">🔴</span>')
    .replace(/🟡/g, '<span class="flag-yellow">🟡</span>');
}

// ─── HTML template ─────────────────────────────────────────────────────────────

function buildHtml(content: string, title: string, date: string): string {
  const body = mdToHtml(content);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<style>
  :root {
    --green:   #16a34a;
    --red:     #dc2626;
    --yellow:  #d97706;
    --blue:    #2563eb;
    --grey:    #6b7280;
    --bg:      #f8fafc;
    --card:    #ffffff;
    --border:  #e2e8f0;
    --text:    #1e293b;
    --muted:   #64748b;
    --header:  #0f172a;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    font-size: 14px;
    background: var(--bg);
    color: var(--text);
    line-height: 1.6;
  }
  /* ── Header ── */
  .report-header {
    background: linear-gradient(135deg, #0f172a 0%, #1e3a5f 100%);
    color: white;
    padding: 28px 40px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 3px solid #f59e0b;
  }
  .report-header h1 { font-size: 22px; font-weight: 700; letter-spacing: 0.5px; }
  .report-header .meta { font-size: 12px; color: #94a3b8; margin-top: 4px; }
  .report-header .date-badge {
    background: #f59e0b; color: #0f172a;
    padding: 6px 16px; border-radius: 20px;
    font-weight: 700; font-size: 13px;
  }
  /* ── Layout ── */
  .container { max-width: 1100px; margin: 0 auto; padding: 28px 24px; }
  /* ── Cards ── */
  .card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 20px 24px;
    margin-bottom: 20px;
    box-shadow: 0 1px 3px rgba(0,0,0,0.06);
  }
  /* ── Headings inside content ── */
  h1 { font-size: 20px; font-weight: 700; margin: 24px 0 12px; color: #0f172a; border-bottom: 2px solid var(--border); padding-bottom: 8px; }
  h2 { font-size: 16px; font-weight: 700; margin: 20px 0 10px; color: #1e293b; }
  h3 { font-size: 14px; font-weight: 700; margin: 16px 0 8px; color: #334155; background: #f1f5f9; padding: 6px 10px; border-radius: 6px; border-left: 3px solid #3b82f6; }
  h4 { font-size: 13px; font-weight: 600; margin: 12px 0 6px; color: #475569; }
  p { margin: 6px 0; }
  ul { padding-left: 20px; margin: 6px 0; }
  li { margin: 3px 0; }
  li.numbered { margin: 4px 0; }
  strong { font-weight: 700; }
  code { background: #f1f5f9; padding: 1px 5px; border-radius: 4px; font-size: 12px; font-family: 'Courier New', monospace; color: #7c3aed; }
  pre.code-block { background: #1e293b; color: #e2e8f0; padding: 16px; border-radius: 8px; overflow-x: auto; font-size: 12px; font-family: 'Courier New', monospace; margin: 10px 0; white-space: pre-wrap; }
  blockquote { border-left: 3px solid #e2e8f0; padding: 8px 14px; margin: 10px 0; color: var(--muted); font-size: 12px; background: #f8fafc; border-radius: 0 6px 6px 0; }
  /* ── Tables ── */
  table { width: 100%; border-collapse: collapse; margin: 10px 0; font-size: 13px; }
  th { background: #1e293b; color: white; padding: 8px 12px; text-align: left; font-weight: 600; }
  td { padding: 7px 12px; border-bottom: 1px solid var(--border); }
  tr:nth-child(even) td { background: #f8fafc; }
  tr:hover td { background: #f1f5f9; }
  /* ── Key-Value rows (stock details) ── */
  .kv-row { display: flex; gap: 12px; padding: 4px 0; border-bottom: 1px dashed #f1f5f9; }
  .kv-key { min-width: 110px; font-weight: 600; color: var(--muted); font-size: 12px; flex-shrink: 0; }
  .kv-val { color: var(--text); font-size: 13px; }
  /* ── Badges ── */
  .badge { display: inline-block; padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: 700; letter-spacing: 0.3px; }
  .badge-green  { background: #dcfce7; color: #166534; }
  .badge-red    { background: #fee2e2; color: #991b1b; }
  .badge-yellow { background: #fef3c7; color: #92400e; }
  .badge-blue   { background: #dbeafe; color: #1e40af; }
  .badge-grey   { background: #f1f5f9; color: #475569; }
  /* ── Flags ── */
  .flag-red    { color: var(--red); }
  .flag-yellow { color: var(--yellow); }
  .flag-green  { color: var(--green); }
  /* ── Rules ── */
  .section-rule { border: none; border-top: 3px solid #0f172a; margin: 24px 0; }
  .thin-rule    { border: none; border-top: 1px solid var(--border); margin: 14px 0; }
  hr { border: none; border-top: 1px solid var(--border); margin: 14px 0; }
  /* ── Footer / Disclaimer ── */
  .disclaimer {
    background: #fef3c7;
    border: 1px solid #fde68a;
    border-radius: 8px;
    padding: 14px 18px;
    margin-top: 24px;
    font-size: 12px;
    color: #78350f;
    line-height: 1.7;
  }
  .disclaimer strong { color: #92400e; }
  /* ── Print ── */
  @media print {
    body { background: white; font-size: 12px; }
    .report-header { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .card { box-shadow: none; border: 1px solid #ccc; page-break-inside: avoid; }
    .container { padding: 10px; }
  }
  /* ── Responsive ── */
  @media (max-width: 640px) {
    .report-header { flex-direction: column; gap: 12px; padding: 18px 16px; }
    .container { padding: 14px 12px; }
    .kv-key { min-width: 90px; }
  }
</style>
</head>
<body>

<div class="report-header">
  <div>
    <div class="meta">🇮🇳 INDIAN EQUITY MARKET RESEARCH</div>
    <h1>${esc(title)}</h1>
    <div class="meta">Positional Delivery | Large Capital | Nifty50 + Nifty100 + Nifty500</div>
  </div>
  <div class="date-badge">${esc(date)}</div>
</div>

<div class="container">
  <div class="card">
    ${body}
  </div>

  <div class="disclaimer">
    <strong>⚠️ DISCLAIMER:</strong> This is market research data only — NOT financial advice.
    NOT a recommendation to buy or sell any security. Consult a SEBI-registered investment
    adviser before placing any order. Equity markets carry risk of loss.
    Past performance does not guarantee future returns.
    <br>
    <strong>Generated:</strong> ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
  </div>
</div>

</body>
</html>`;
}

// ─── Tool entry point ─────────────────────────────────────────────────────────

export async function generateHtmlReport(rawInput: unknown): Promise<{ markdown: string; data: { filePath: string; saved: boolean } }> {
  const input = HtmlReportInputSchema.parse(rawInput) as Input;
  logToolCall("generate_html_report", { date: input.date });

  // Resolve today's date in IST
  let dateStr = input.date ?? "";
  if (!dateStr) {
    try {
      dateStr = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
    } catch {
      dateStr = new Date().toISOString().slice(0, 10);
    }
  }

  const title = input.title ?? `Daily Equity Research Brief — ${dateStr}`;

  try {
    // Create reports directory
    const reportsDir = process.env.REPORTS_DIR ?? "C:\\shareMarket\\reports";
    if (!existsSync(reportsDir)) {
      mkdirSync(reportsDir, { recursive: true });
    }

    const filePath = join(reportsDir, `${dateStr}.html`);
    const html = buildHtml(input.content, title, dateStr);
    writeFileSync(filePath, html, "utf-8");

    const fileUrl = `file:///${filePath.replace(/\\/g, "/")}`;

    return {
      markdown: `## ✅ HTML Report Saved\n\n**File:** \`${filePath}\`\n\n**Open in browser:** ${fileUrl}\n\n_Right-click the path above and open in your browser, or navigate to \`C:\\shareMarket\\reports\\${dateStr}.html\`_`,
      data: { filePath, saved: true },
    };
  } catch (err) {
    logError("generateHtmlReport", err);
    return {
      markdown: `## ❌ HTML Report Failed\n\nCould not save HTML report: ${String(err)}\n\nCheck that \`C:\\shareMarket\\reports\\\` is writable.`,
      data: { filePath: "", saved: false },
    };
  }
}
