import { compile } from "node-tectonic";
import { tmpdir } from "node:os";
import path from "node:path";
import { formatISTDateTime } from "@/lib/time-format";

export const AUDIT_PAGE_COUNT = 100;
const LEDGER_PAGES = 89;
const ROWS_PER_PAGE = 20;
export type AuditTone = "purple" | "green" | "amber" | "red" | "blue" | "gray";
export type AuditMetric = { label: string; value: number | string; note?: string };
export type AuditChart = { title: string; kind: "bar" | "pie"; rows: Array<{ label: string; value: number; tone?: AuditTone }> };
export type AuditTable = { columns: string[]; rows: Array<Array<string | number | null>> };
export type AuditInsightPage = { title: string; subtitle: string; paragraphs?: string[]; metrics?: AuditMetric[]; charts?: AuditChart[]; table?: AuditTable };
export type AuditLedger = { title: string; subtitle: string; columns: string[]; rows: Array<Array<string | number | null>>; pages: number; tone?: AuditTone };
export type LatexAuditInput = { mode: "LIVE DATABASE" | "LOCAL PREVIEW"; generatedAt: string; preparedFor: string; metrics: AuditMetric[]; overview: AuditInsightPage[]; ledgers: AuditLedger[] };

function plain(value: unknown) {
  return String(value ?? "--").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "-").replace(/\s+/g, " ").trim();
}
function tex(value: unknown, limit = 84) {
  const raw = plain(value);
  const clipped = raw.length > limit ? raw.slice(0, limit - 3) + "..." : raw;
  return clipped.replace(/\\/g, "\\textbackslash{}").replace(/([#$%&_{}])/g, "\\$1")
    .replace(/~/g, "\\textasciitilde{}").replace(/\^/g, "\\textasciicircum{}");
}
function tint(name?: AuditTone) {
  const value = name ?? "purple";
  return value[0].toUpperCase() + value.slice(1);
}
function metricCard(metric: AuditMetric) {
  return "\\fcolorbox{FoundlyLine}{FoundlyPale}{\\begin{minipage}[t][1.22cm][c]{0.285\\textwidth}{\\scriptsize\\color{FoundlyMuted}\\textbf{" +
    tex(metric.label, 26).toUpperCase() + "}}\\par{\\large\\bfseries\\color{FoundlyInk}" + tex(metric.value, 22) +
    "}\\par{\\tiny\\color{FoundlyMuted}" + tex(metric.note ?? "Current records", 34) + "}\\end{minipage}}";
}
function metricGrid(metrics: AuditMetric[]) {
  const selected = metrics.slice(0, 6);
  while (selected.length < 6) selected.push({ label: "Additional records", value: "—", note: "No value supplied" });
  const slash = String.fromCharCode(92);
  return "\\begin{center}\\begin{tabularx}{\\textwidth}{@{}X@{\\hspace{4pt}}X@{\\hspace{4pt}}X@{}}\n" +
    metricCard(selected[0]) + " & " + metricCard(selected[1]) + " & " + metricCard(selected[2]) + " " + slash + slash + "[7pt]\n" +
    metricCard(selected[3]) + " & " + metricCard(selected[4]) + " & " + metricCard(selected[5]) + "\\end{tabularx}\\end{center}";
}
function chartTex(chart: AuditChart) {
  const rows = chart.rows.slice(0, chart.kind === "pie" ? 8 : 10);
  if (chart.kind === "bar") {
    const maximum = Math.max(1, ...rows.map((row) => Math.max(0, row.value)));
    const bars = rows.map((row, index) => {
      const y = (rows.length - index - 1) * 0.37;
      const width = Math.max(0, Math.min(6.1, 6.1 * Math.max(0, row.value) / maximum));
      let result = "\\node[anchor=west,font=\\tiny,text=FoundlyMuted] at (0," + (y + 0.1) + ") {" + tex(row.label, 22) +
        "};\\fill[FoundlyLine] (2.35," + y + ") rectangle (8.65," + (y + 0.19) + ");";
      if (width) result += "\\fill[Foundly" + tint(row.tone) + "] (2.35," + y + ") rectangle (" + (2.35 + width).toFixed(3) + "," + (y + 0.19) + ");";
      return result + "\\node[anchor=west,font=\\tiny\\bfseries,text=FoundlyInk] at (8.8," + (y + 0.1) + ") {" + tex(row.value, 16) + "};";
    }).join("\n");
    return "\\noindent{\\small\\bfseries\\color{FoundlyInk}" + tex(chart.title, 68) +
      "}\\par\\vspace{4pt}\\begin{tikzpicture}[x=1cm,y=0.38cm]\n" + bars + "\n\\end{tikzpicture}";
  }
  const positive = rows.filter((row) => Number.isFinite(row.value) && row.value > 0);
  const total = positive.reduce((sum, row) => sum + row.value, 0);
  let start = 0;
  const wedges = positive.map((row) => {
    const end = start + 360 * row.value / total;
    const wedge = "\\fill[Foundly" + tint(row.tone) + ",draw=white,line width=0.8pt] (0,0) -- (" + start.toFixed(3) +
      ":1.18) arc (" + start.toFixed(3) + ":" + end.toFixed(3) + ":1.18) -- cycle;";
    start = end;
    return wedge;
  }).join("\n");
  const legend = positive.map((row, index) => {
    const y = (1.0 - index * 0.34).toFixed(2);
    return "\\node[anchor=west,fill=Foundly" + tint(row.tone) + ",minimum size=3pt,inner sep=1pt] at (2," + y +
      ") {};\\node[anchor=west,font=\\scriptsize,text=FoundlyInk] at (2.2," + y + ") {" + tex(row.label, 28) +
      "\\quad\\textbf{" + tex(row.value, 16) + "}};";
  }).join("\n");
  return "\\noindent{\\small\\bfseries\\color{FoundlyInk}" + tex(chart.title, 68) +
    "}\\par\\vspace{5pt}\\begin{tikzpicture}[x=1cm,y=1cm]\n" +
    (wedges || "\\fill[FoundlyLine] (0,0) circle (1.18);") + "\n" + legend + "\n\\end{tikzpicture}";
}
function tableTex(table: AuditTable, rowLimit = 24) {
  const columns = table.columns.slice(0, 8);
  if (!columns.length) return "";
  const count = columns.length;
  const spec = "@{}*{" + count + "}{>{\\raggedright\\arraybackslash}X}@{}";
  const header = columns.map((column) => "\\textbf{\\scriptsize " + tex(column, 22) + "}").join(" & ");
  const slash = String.fromCharCode(92);
  const body = table.rows.slice(0, rowLimit).map((row) =>
    columns.map((_, index) => "\\scriptsize " + tex(row[index] ?? "—", Math.max(12, Math.floor(102 / count)))).join(" & "),
  ).join(" " + slash + slash + "\n\\addlinespace[2pt]\n");
  const empty = "\\multicolumn{" + count + "}{l}{\\small No records in this snapshot.} \\\\";
  return "\\begin{tabularx}{\\textwidth}{" + spec + "}\\toprule\n" + header + " \\\\ \\midrule\n" +
    (body || empty) + "\\bottomrule\\end{tabularx}";
}
function titleTex(title: string, subtitle: string, label: string) {
  return "\\noindent{\\scriptsize\\bfseries\\color{FoundlyPurple}" + tex(label.toUpperCase(), 40) +
    "}\\par\\vspace{3pt}{\\Large\\bfseries\\color{FoundlyInk}" + tex(title, 74) +
    "\\par}\\vspace{3pt}{\\small\\color{FoundlyMuted}" + tex(subtitle, 140) +
    "\\par}\\vspace{8pt}{\\color{FoundlyLine}\\hrule height 0.7pt}\\vspace{12pt}";
}
function overviewTex(page: AuditInsightPage, index: number) {
  const parts = [titleTex(page.title, page.subtitle, "Operations overview / " + String(index + 3).padStart(2, "0"))];
  if (page.paragraphs?.length) parts.push(page.paragraphs.slice(0, 9).map((value) => "\\noindent\\small " + tex(value, 210) + "\\par\\vspace{7pt}").join("\n"));
  if (page.metrics?.length) parts.push(metricGrid(page.metrics));
  if (page.charts?.length) parts.push(page.charts.slice(0, 2).map(chartTex).join("\\vspace{12pt}\n"));
  if (page.table) parts.push(tableTex(page.table, 15));
  return parts.join("\n\\vspace{8pt}\n");
}
function ledgerTex(ledger: AuditLedger, pageIndex: number, offset: number) {
  const rows = ledger.rows.slice(offset, offset + ROWS_PER_PAGE).map((row) => row.slice(0, ledger.columns.length));
  const first = ledger.rows.length ? offset + 1 : 0;
  const last = Math.min(offset + rows.length, ledger.rows.length);
  const note = "Rows " + first + "-" + last + " of " + ledger.rows.length.toLocaleString() +
    " loaded; page " + (pageIndex + 1) + " of " + ledger.pages;
  return titleTex(ledger.title, ledger.subtitle + " / Detail page " + (pageIndex + 1) + " of " + ledger.pages, "Operational ledger / " + tint(ledger.tone)) +
    "\\noindent\\scriptsize\\color{FoundlyMuted}" + tex(note, 110) + "\\par\\vspace{5pt}\n" +
    tableTex({ columns: ledger.columns, rows }, ROWS_PER_PAGE) +
    "\n\\vfill\\noindent\\scriptsize\\color{FoundlyMuted}" + tex(ledger.subtitle, 145) +
    ". Detail is limited to the rows printed here; section totals are summarized in the overview.\\par";
}

function buildLatex(input: LatexAuditInput) {
  if (input.overview.length !== 8) throw new Error("The LaTeX audit requires eight overview pages.");
  if (input.ledgers.reduce((sum, ledger) => sum + ledger.pages, 0) !== LEDGER_PAGES) throw new Error("Audit ledger page allocations must total 89.");
  if (input.ledgers.some((ledger) => ledger.pages < 1 || !ledger.columns.length || ledger.columns.length > 8)) throw new Error("An audit ledger has invalid pages or columns.");
  const timestamp = `${formatISTDateTime(input.generatedAt)} IST`;
  const sections = input.ledgers.map((ledger, index) => {
    const first = 11 + input.ledgers.slice(0, index).reduce((sum, item) => sum + item.pages, 0);
    return [String(first).padStart(2, "0") + "-" + String(first + ledger.pages - 1).padStart(2, "0"), ledger.title, ledger.rows.length.toLocaleString() + " rows"];
  });
  const cards = metricGrid(input.metrics);
  const cover = "\\thispagestyle{fancy}\\vspace*{1cm}\\noindent\\colorbox{FoundlyPurple}{\\parbox[c][1.05cm][c]{1.05cm}{\\centering\\color{white}\\Huge\\bfseries F}}\\hspace{10pt}{\\Large\\bfseries\\color{FoundlyInk} foundly}\\hfill\\colorbox{FoundlyGreen!12}{\\parbox[c][0.5cm][c]{2.15cm}{\\centering\\scriptsize\\bfseries\\color{FoundlyGreen}CONFIDENTIAL}}\\par\\vspace{1.8cm}{\\scriptsize\\bfseries\\color{FoundlyPurple}ADMINISTRATOR DOCUMENTATION / " + tex(input.mode, 22) +
    "\\par\\vspace{14pt}{\\fontsize{31}{36}\\selectfont\\bfseries\\color{FoundlyInk}Live operations\\par\\bfseries audit report\\par}\\vspace{14pt}{\\large\\color{FoundlyMuted}A compiled LaTeX snapshot of platform operations, member services, and administrative records.\\par}\\vspace{18pt}{\\color{FoundlyPurple}\\rule{\\linewidth}{1.4pt}}\\vspace{16pt}" + cards +
    "\\vspace{22pt}\\fcolorbox{FoundlyLine}{FoundlyPale}{\\begin{minipage}{0.94\\linewidth}\\textbf{REPORT SCOPE}\\par\\vspace{5pt}Members, item reports, candidate matches, ownership claims, complaints, support deadlines, notification events, dispatches, account risk, session activity, service availability, and administrator audit actions.\\end{minipage}}\\par\\vspace{18pt}\\textbf{Prepared for:} " +
    tex(input.preparedFor, 80) + "\\par\\textbf{Snapshot generated:} " + tex(timestamp, 45) +
    "\\par\\vspace{18pt}\\small This administrator report excludes passwords, private OCR text, claim answers, exact private addresses, signatures, and raw IP addresses. Ledger pages show a bounded recent subset; summary totals reflect all supplied records.\\par\\vfill\\noindent\\scriptsize\\color{FoundlyMuted}FOUNDLY / AUDIT SERIES / 100-PAGE EDITION";
  const executive = titleTex("Executive summary", "Snapshot highlights and the contents of this 100-page report.", "Live operations / 02") +
    cards + "\\vspace{10pt}\\noindent{\\small\\bfseries\\color{FoundlyInk}REPORT CONTENTS}\\par\\vspace{4pt}" +
    tableTex({ columns: ["PAGES", "SECTION", "RECORDS / COVERAGE"], rows: [["01-10", "Executive overview", "Scope, status, complaints, notifications and activity"], ...sections, ["100", "Report manifest", "Generation record and limitations"]] }, 16) +
    "\\vspace{10pt}\\noindent\\small Snapshot: " + tex(timestamp, 45) + ". Ledger pages list only the rows described on each page.\\par";
  const pages = [cover, executive, ...input.overview.map(overviewTex)];
  input.ledgers.forEach((ledger) => {
    for (let page = 0; page < ledger.pages; page += 1) pages.push(ledgerTex(ledger, page, page * ROWS_PER_PAGE));
  });
  const manifestRows = input.ledgers.map((ledger, index) => {
    const first = 11 + input.ledgers.slice(0, index).reduce((sum, item) => sum + item.pages, 0);
    return [String(first).padStart(2, "0") + "-" + String(first + ledger.pages - 1).padStart(2, "0"), ledger.title, String(ledger.rows.length)];
  });
  pages.push(titleTex("Report manifest and closeout", "Final register of source mode, coverage, and document handling notes.", "Report closeout / 100") +
    tableTex({ columns: ["PAGES", "SECTION", "ROWS LOADED"], rows: [["01-10", "Overview and charts", "Summary pages"], ...manifestRows, ["100", "Manifest", "End of report"]] }, 15) +
    "\\vspace{14pt}\\fcolorbox{FoundlyLine}{FoundlyPale}{\\begin{minipage}{0.94\\linewidth}\\textbf{DOCUMENT CONTROL}\\par\\vspace{4pt}Source: " +
    tex(input.mode, 24) + ". Prepared for: " + tex(input.preparedFor, 62) + ". Generated: " + tex(timestamp, 45) +
    ".\\par\\vspace{4pt}Keep within authorized administration channels and follow the data retention policy.\\end{minipage}}\\par\\vfill\\noindent{\\large\\bfseries\\color{FoundlyPurple}END OF REPORT}\\par\\scriptsize Foundly administrative audit / LaTeX typeset edition");
  if (pages.length !== AUDIT_PAGE_COUNT) throw new Error("Report page model produced " + pages.length + " pages; exactly 100 are required.");

  const texDocument = [
    "\\documentclass[10pt]{article}",
    "\\usepackage[paper=a4paper,margin=16mm,headheight=15pt,footskip=22pt]{geometry}",
    "\\usepackage[T1]{fontenc}", "\\usepackage{lmodern}", "\\usepackage{xcolor}",
    "\\usepackage{array,booktabs,tabularx}", "\\usepackage{tikz}", "\\usepackage{fancyhdr}", "\\usepackage{microtype}",
    "\\definecolor{FoundlyInk}{HTML}{202033}", "\\definecolor{FoundlyMuted}{HTML}{73758A}",
    "\\definecolor{FoundlyPurple}{HTML}{6651E8}", "\\definecolor{FoundlyGreen}{HTML}{329268}",
    "\\definecolor{FoundlyAmber}{HTML}{D89B32}", "\\definecolor{FoundlyRed}{HTML}{C95763}",
    "\\definecolor{FoundlyBlue}{HTML}{4284B8}", "\\definecolor{FoundlyGray}{HTML}{8B90A0}",
    "\\definecolor{FoundlyPale}{HTML}{F5F3FC}", "\\definecolor{FoundlyLine}{HTML}{E3E0EF}",
    "\\pagestyle{fancy}", "\\fancyhf{}",
    "\\fancyhead[L]{\\scriptsize\\bfseries\\color{FoundlyInk}FOUNDLY / ADMINISTRATIVE AUDIT}",
    "\\fancyhead[R]{\\scriptsize\\color{FoundlyMuted}" + tex(input.mode, 24) + "}",
    "\\fancyfoot[L]{\\scriptsize\\color{FoundlyMuted}CONFIDENTIAL / " + tex(timestamp, 45) + "}",
    "\\fancyfoot[R]{\\scriptsize\\bfseries\\color{FoundlyPurple}PAGE \\thepage\\ OF 100}",
    "\\renewcommand{\\headrulewidth}{0.6pt}", "\\renewcommand{\\footrulewidth}{0.4pt}",
    "\\renewcommand{\\headrule}{\\hbox to\\headwidth{\\color{FoundlyLine}\\leaders\\hrule height \\headrulewidth\\hfill}}",
    "\\renewcommand{\\footrule}{\\hbox to\\headwidth{\\color{FoundlyLine}\\leaders\\hrule height \\footrulewidth\\hfill}}",
    "\\setlength{\\parindent}{0pt}", "\\setlength{\\parskip}{3pt}", "\\setlength{\\tabcolsep}{4pt}",
    "\\renewcommand{\\arraystretch}{1.15}", "\\raggedbottom", "\\begin{document}", "\\setcounter{page}{1}",
    pages.join("\\newpage\n"), "\\clearpage",
    "\\ifnum\\value{page}=101\\else\\errmessage{Foundly audit report must contain exactly 100 pages}\\fi",
    "\\immediate\\write16{FOUNDLY_AUDIT_PAGES=\\number\\numexpr\\value{page}-1\\relax}", "\\end{document}",
  ].join("\n");
  return texDocument;
}

export function createLatexAuditSource(input: LatexAuditInput) {
  return buildLatex(input);
}
export async function compileLatexAuditPdf(input: LatexAuditInput) {
  const result = await compile({
    tex: buildLatex(input),
    returnBuffer: true,
    untrusted: true,
    timeout: 180_000,
    env: { ...process.env, TECTONIC_CACHE_DIR: process.env.TECTONIC_CACHE_DIR || path.join(tmpdir(), "foundly-tectonic-cache") },
  });
  if (!result.success || !result.pdfBuffer) {
    const message = result.failure?.code === "network"
      ? "Tectonic needs internet access to download its LaTeX support bundle the first time it runs."
      : result.failure?.message ?? "Tectonic did not produce a PDF.";
    console.error("Tectonic audit compilation failed:", result.failure, result.stderr?.slice(-1800));
    throw new Error(message);
  }
  // The TeX source asserts the shipped page counter after the final \clearpage.
  return result.pdfBuffer;
}
export function auditPdfResponse(pdf: Buffer, mode: LatexAuditInput["mode"], date: string) {
  const prefix = mode === "LOCAL PREVIEW" ? "foundly-local-audit-latex" : "foundly-live-audit-latex";
  const safeDate = date.slice(0, 10).replace(/[^0-9-]/g, "");
  return new Response(new Uint8Array(pdf), { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": "attachment; filename=\"" + prefix + "-" + (safeDate || "report") + ".pdf\"",
    "Content-Length": String(pdf.byteLength),
    "Cache-Control": "private, no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
    "X-Foundly-Audit-Typesetting": "LaTeX / Tectonic",
  } });
}
