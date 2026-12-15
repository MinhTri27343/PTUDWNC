import { readFileSync, writeFileSync } from "node:fs";

// Small, dependency-free renderer for the headings, paragraphs, lists, tables,
// links and code fences used in REPORT.md. No network/CDN is needed to read HTML.
const root = new URL("../", import.meta.url);
const escape = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const inline = text => {
  const code = [];
  let value = text.replace(/`([^`]+)`/g, (_, content) => `\u0000${code.push(`<code>${escape(content)}</code>`) - 1}\u0000`);
  value = escape(value).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
      if (!/^(https?:\/\/|[\w./#-])/.test(href) || /^[\w+.-]+:(?!\/\/)/.test(href)) throw new Error(`Unsupported link ${href}`);
      return `<a href="${href}">${label}</a>`;
    });
  return value.replace(/\u0000(\d+)\u0000/g, (_, index) => code[Number(index)]);
};
const lines = readFileSync(new URL("REPORT.md", root), "utf8").split(/\r?\n/);
const blocks = [], toc = [];
const cells = line => line.trim().replace(/^\||\|$/g, "").split("|").map(cell => cell.trim());
let i = 0;
while (i < lines.length) {
  const line = lines[i];
  if (!line.trim()) { i++; continue; }
  if (line.startsWith("```")) {
    const content = [];
    i++;
    while (i < lines.length && !lines[i].startsWith("```")) content.push(lines[i++]);
    if (i === lines.length) throw new Error("Unclosed code fence");
    blocks.push(`<pre><code>${escape(content.join("\n"))}</code></pre>`); i++; continue;
  }
  const heading = line.match(/^(#{1,6}) (.+)$/);
  if (heading) {
    const level = heading[1].length, id = `section-${toc.length + 1}`;
    toc.push({ id, level, text: heading[2] });
    blocks.push(`<h${level} id="${id}">${inline(heading[2])}</h${level}>`); i++; continue;
  }
  if (line.startsWith("|") && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? "")) {
    const header = cells(line); i += 2;
    const rows = [];
    while (i < lines.length && lines[i].startsWith("|")) rows.push(cells(lines[i++]));
    if (rows.some(row => row.length !== header.length)) throw new Error("Inconsistent table columns");
    blocks.push(`<div class="table-wrap"><table><thead><tr>${header.map(c => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(c => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`); continue;
  }
  if (/^(- |\d+\. )/.test(line)) {
    const ordered = /^\d/.test(line), tag = ordered ? "ol" : "ul", items = [];
    const pattern = ordered ? /^\d+\. (.+)$/ : /^- (.+)$/;
    while (i < lines.length && pattern.test(lines[i])) items.push(`<li>${inline(lines[i++].replace(pattern, "$1"))}</li>`);
    blocks.push(`<${tag}>${items.join("")}</${tag}>`); continue;
  }
  const paragraph = [line]; i++;
  while (i < lines.length && lines[i].trim() && !/^(#|\||```|- |\d+\. )/.test(lines[i])) paragraph.push(lines[i++]);
  blocks.push(`<p>${inline(paragraph.join(" "))}</p>`);
}
const html = `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ShopLite — Báo cáo lựa chọn kỹ thuật</title>
<style>
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#23332d;background:#f1f4f2;line-height:1.7}body{margin:0}main{max-width:1050px;margin:32px auto;padding:40px;background:white;border-radius:16px}h1{font-size:2rem;line-height:1.3;color:#204c38}h2{margin-top:2.4rem;border-bottom:2px solid #dce9e1;padding-bottom:.4rem}h3{margin-top:1.7rem}a{color:#176649}nav{padding:20px;background:#edf5f0;border-radius:10px}nav a{display:block}table{border-collapse:collapse;width:100%;font-size:.92rem}th,td{border:1px solid #d5dfd9;text-align:left;vertical-align:top;padding:10px}th{background:#e9f1ec}.table-wrap{overflow-x:auto}pre{padding:18px;background:#172c22;color:#e7f2eb;border-radius:8px;overflow-x:auto;line-height:1.5}code{font-family:Consolas,monospace}p code,li code,td code{background:#edf1ef;padding:2px 4px;border-radius:3px}footer{margin-top:36px;border-top:1px solid #ccc;font-size:.85rem;color:#58685f}@media(max-width:700px){main{margin:0;padding:20px;border-radius:0}}@media print{:root{background:white}main{margin:0;padding:0;max-width:none}nav{display:none}pre{white-space:pre-wrap;color:black;background:#eee}a{color:inherit}tr,pre{break-inside:avoid}}
</style></head><body><main><nav aria-label="Mục lục"><strong>Mục lục</strong>${toc.filter(h => h.level === 2).map(h => `<a href="#${h.id}">${inline(h.text)}</a>`).join("")}</nav>${blocks.join("\n")}<footer>Được tạo từ REPORT.md bằng npm run report:html. Nội dung HTML không phụ thuộc mạng.</footer></main></body></html>\n`;
writeFileSync(new URL("REPORT.html", root), html, "utf8");
console.log(`Generated REPORT.html (${toc.length} headings).`);
