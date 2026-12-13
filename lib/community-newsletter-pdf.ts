import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { PlatformNewsletter } from "@/lib/platform-email";
import { formatISTDate } from "@/lib/time-format";

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
type TrackedTextOptions = Parameters<PDFPage["drawText"]>[1] & { characterSpacing?: number };

function drawTrackedText(page: PDFPage, text: string, options: TrackedTextOptions) {
  const { characterSpacing = 0, ...drawOptions } = options;
  if (!characterSpacing || !drawOptions.font || !drawOptions.size || text.includes("\n")) {
    page.drawText(text, drawOptions);
    return;
  }

  const glyphs = Array.from(text);
  const naturalWidth = glyphs.reduce((width, glyph) => width + drawOptions.font!.widthOfTextAtSize(glyph, drawOptions.size!), 0);
  const maxWidth = drawOptions.maxWidth;
  const spacing = maxWidth && glyphs.length > 1
    ? Math.min(characterSpacing, Math.max(0, (maxWidth - naturalWidth) / (glyphs.length - 1)))
    : characterSpacing;
  const { maxWidth: _maxWidth, ...glyphOptions } = drawOptions;
  let x = typeof drawOptions.x === "number" ? drawOptions.x : 0;
  const y = typeof drawOptions.y === "number" ? drawOptions.y : 0;
  for (const glyph of glyphs) {
    page.drawText(glyph, { ...glyphOptions, x, y });
    x += drawOptions.font.widthOfTextAtSize(glyph, drawOptions.size) + spacing;
  }
}

function safeText(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, "-");
}

function drawWrapped(page: PDFPage, text: string, x: number, y: number, maxWidth: number, font: PDFFont, size: number, color: ReturnType<typeof rgb>, lineHeight = size * 1.55) {
  const words = safeText(text).split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = candidate;
  }
  if (line) lines.push(line);
  lines.forEach((row, index) => page.drawText(row, { x, y: y - index * lineHeight, size, font, color }));
  return y - lines.length * lineHeight;
}

function pageBase(page: PDFPage, regular: PDFFont, bold: PDFFont, pageNumber: number) {
  const navy = rgb(0.12, 0.11, 0.2);
  const purple = rgb(0.39, 0.29, 0.9);
  const muted = rgb(0.43, 0.44, 0.54);
  page.drawRectangle({ x: 0, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT, color: rgb(1, 1, 1) });
  page.drawRectangle({ x: 0, y: 678, width: PAGE_WIDTH, height: 114, color: navy });
  page.drawRectangle({ x: 0, y: 674, width: PAGE_WIDTH, height: 4, color: purple });
  page.drawText("foundly", { x: 42, y: 745, size: 24, font: bold, color: rgb(1, 1, 1) });
  drawTrackedText(page, "COMMUNITY NEWSLETTER", { x: 42, y: 723, size: 8, font: bold, color: rgb(0.8, 0.76, 1), characterSpacing: 1.2 });
  page.drawText("A community progress report", { x: 42, y: 696, size: 10, font: regular, color: rgb(0.91, 0.9, 0.95) });
  page.drawLine({ start: { x: 42, y: 45 }, end: { x: 570, y: 45 }, thickness: 0.8, color: rgb(0.88, 0.87, 0.92) });
  page.drawText("FOUNDLY  /  COMMUNITY UPDATE", { x: 42, y: 27, size: 7, font: bold, color: muted });
  page.drawText(`PAGE ${pageNumber} OF 24`, { x: 505, y: 27, size: 7, font: bold, color: muted });
}

function sectionTitle(page: PDFPage, title: string, subtitle: string, regular: PDFFont, bold: PDFFont, y: number) {
  page.drawText(title, { x: 42, y, size: 21, font: bold, color: rgb(0.13, 0.12, 0.2) });
  drawWrapped(page, subtitle, 42, y - 22, 520, regular, 9, rgb(0.44, 0.44, 0.54), 13);
}

const CHART_COLORS = [rgb(0.39, 0.29, 0.9), rgb(0.39, 0.68, 0.5), rgb(0.95, 0.63, 0.28), rgb(0.25, 0.57, 0.83), rgb(0.83, 0.38, 0.49), rgb(0.52, 0.47, 0.72)];

function drawPieChart(page: PDFPage, rows: { label: string; value: number }[], cx: number, cy: number, radius: number, regular: PDFFont, bold: PDFFont, centerLabel: string) {
  const values = rows.map((row) => Math.max(0, Math.floor(row.value)));
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!total) {
    page.drawCircle({ x: cx, y: cy, size: radius, color: rgb(0.94, 0.93, 0.97) });
    page.drawCircle({ x: cx, y: cy, size: radius * 0.58, color: rgb(1, 1, 1) });
    page.drawText("NO DATA", { x: cx - 22, y: cy - 3, size: 7, font: bold, color: rgb(0.53, 0.53, 0.62) });
    return;
  }
  let angle = -Math.PI / 2;
  rows.forEach((row, index) => {
    const value = values[index];
    if (!value) return;
    const sweep = value / total * Math.PI * 2;
    const segments = Math.max(3, Math.ceil(sweep / (Math.PI / 18)));
    const points = Array.from({ length: segments + 1 }, (_, step) => {
      const theta = angle + sweep * step / segments;
      return `${(cx + Math.cos(theta) * radius).toFixed(2)} ${(cy + Math.sin(theta) * radius).toFixed(2)}`;
    });
    page.drawSvgPath(`M ${cx} ${cy} L ${points.join(" L ")} Z`, { color: CHART_COLORS[index % CHART_COLORS.length], borderColor: rgb(1, 1, 1), borderWidth: 1 });
    angle += sweep;
  });
  page.drawCircle({ x: cx, y: cy, size: radius * 0.54, color: rgb(1, 1, 1) });
  page.drawText(total.toLocaleString("en-US"), { x: cx - 28, y: cy + 2, size: 14, font: bold, color: rgb(0.13, 0.12, 0.2), maxWidth: 56 });
  page.drawText(centerLabel.toUpperCase(), { x: cx - 31, y: cy - 11, size: 5.5, font: bold, color: rgb(0.48, 0.48, 0.57), maxWidth: 62 });
  rows.forEach((row, index) => {
    const y = cy + radius - index * 25;
    page.drawRectangle({ x: cx + radius + 30, y: y - 1, width: 8, height: 8, color: CHART_COLORS[index % CHART_COLORS.length] });
    page.drawText(safeText(row.label), { x: cx + radius + 45, y, size: 8, font: regular, color: rgb(0.32, 0.32, 0.42), maxWidth: 155 });
    page.drawText(`${Math.max(0, Math.floor(row.value)).toLocaleString("en-US")}  ·  ${total ? Math.round(Math.max(0, row.value) / total * 100) : 0}%`, { x: cx + radius + 45, y: y - 11, size: 7, font: bold, color: rgb(0.48, 0.48, 0.57), maxWidth: 155 });
  });
}

function drawMetricCard(page: PDFPage, x: number, y: number, width: number, title: string, value: number, accent: ReturnType<typeof rgb>, regular: PDFFont, bold: PDFFont, detail: string) {
  page.drawRectangle({ x, y, width, height: 104, color: rgb(0.99, 0.99, 1), borderColor: rgb(0.89, 0.88, 0.94), borderWidth: 0.8 });
  page.drawRectangle({ x, y, width: 4, height: 104, color: accent });
  drawWrapped(page, title.toUpperCase(), x + 15, y + 81, width - 28, bold, 7, rgb(0.47, 0.47, 0.56), 9);
  page.drawText(Math.max(0, Math.floor(value)).toLocaleString("en-US"), { x: x + 15, y: y + 39, size: 25, font: bold, color: rgb(0.13, 0.12, 0.2) });
  drawWrapped(page, detail, x + 15, y + 23, width - 27, regular, 7.5, rgb(0.47, 0.47, 0.56), 10);
}

function drawComplaintStatusCard(page: PDFPage, x: number, y: number, width: number, title: string, value: number, detail: string, color: ReturnType<typeof rgb>, tint: ReturnType<typeof rgb>, regular: PDFFont, bold: PDFFont) {
  page.drawRectangle({ x: x - 2, y: y - 2, width: width + 4, height: 128, color: rgb(1, 1, 1), borderColor: color, borderWidth: 2.2 });
  page.drawRectangle({ x, y, width, height: 124, color: tint, borderColor: color, borderWidth: 0.8 });
  page.drawRectangle({ x, y, width: 5, height: 124, color });
  page.drawCircle({ x: x + 21, y: y + 101, size: 4, color });
  page.drawText(title.toUpperCase(), { x: x + 33, y: y + 98, size: 7.2, font: bold, color, maxWidth: width - 43 });
  page.drawText(Math.max(0, Math.floor(value)).toLocaleString("en-US"), { x: x + 17, y: y + 51, size: 27, font: bold, color: rgb(0.13, 0.12, 0.2) });
  drawWrapped(page, detail, x + 17, y + 30, width - 29, regular, 7.4, rgb(0.43, 0.44, 0.54), 10);
}

function drawEditorialPage(page: PDFPage, pageNumber: number, section: { title: string; subtitle: string; kicker: string; paragraphs: string[]; tips: string[] }, regular: PDFFont, bold: PDFFont) {
  pageBase(page, regular, bold, pageNumber);
  sectionTitle(page, section.title, section.subtitle, regular, bold, 635);
  drawTrackedText(page, section.kicker.toUpperCase(), { x: 42, y: 548, size: 8, font: bold, color: rgb(0.39, 0.29, 0.9), characterSpacing: 0.8 });
  let y = drawWrapped(page, section.paragraphs[0], 42, 520, 510, regular, 11, rgb(0.25, 0.25, 0.34), 18) - 23;
  section.paragraphs.slice(1).forEach((paragraph) => { y = drawWrapped(page, paragraph, 42, y, 510, regular, 9.5, rgb(0.43, 0.44, 0.54), 15) - 18; });
  const cardY = 160;
  page.drawRectangle({ x: 42, y: cardY, width: 528, height: 186, color: rgb(0.98, 0.975, 1), borderColor: rgb(0.89, 0.87, 0.96), borderWidth: 0.8 });
  drawTrackedText(page, "PRACTICAL CHECKLIST", { x: 58, y: cardY + 159, size: 8, font: bold, color: rgb(0.39, 0.29, 0.9), characterSpacing: 0.6 });
  section.tips.slice(0, 4).forEach((tip, index) => {
    const lineY = cardY + 132 - index * 31;
    page.drawCircle({ x: 63, y: lineY + 3, size: 3, color: index === 3 ? rgb(0.25, 0.61, 0.39) : rgb(0.39, 0.29, 0.9) });
    drawWrapped(page, tip, 76, lineY, 470, regular, 8.5, rgb(0.25, 0.25, 0.34), 12);
  });
  page.drawRectangle({ x: 42, y: 91, width: 528, height: 42, color: rgb(0.96, 0.95, 1) });
  drawTrackedText(page, "FOUNDLY COMMUNITY OPERATIONS", { x: 56, y: 115, size: 7, font: bold, color: rgb(0.39, 0.29, 0.9), characterSpacing: 0.5 });
  page.drawText("Keep reports accurate, private, and considerate.", { x: 56, y: 100, size: 8, font: regular, color: rgb(0.43, 0.44, 0.54) });
}

export async function generateCommunityNewsletterPdf(newsletter: PlatformNewsletter, generatedAt = new Date(), recipientName = "Foundly member") {
  const pdf = await PDFDocument.create();
  pdf.setTitle("Foundly Community Newsletter");
  pdf.setAuthor("Foundly");
  pdf.setSubject("Community activity, member growth, and recovery progress");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const stats = newsletter.stats.slice(0, 8).map((item) => ({ label: safeText(item.label), value: Math.max(0, Math.floor(item.value)) }));
  const trend = (newsletter.registrationTrend || []).slice(-6);
  const formattedDate = formatISTDate(generatedAt, { year: "numeric", month: "long", day: "numeric" });
  const greetingName = safeText(recipientName).replace(/\s+/g, " ").trim().slice(0, 80) || "Foundly member";
  const purple = rgb(0.39, 0.29, 0.9);
  const palePurple = rgb(0.96, 0.95, 1);
  const muted = rgb(0.43, 0.44, 0.54);
  const dark = rgb(0.13, 0.12, 0.2);
  const green = rgb(0.25, 0.61, 0.39);
  const metricValue = (pattern: RegExp) => stats.find((stat) => pattern.test(stat.label))?.value || 0;

  // Page 1: executive summary and community impact.
  {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pageBase(page, regular, bold, 1);
    drawTrackedText(page, "COMMUNITY IMPACT", { x: 42, y: 635, size: 8, font: bold, color: purple, characterSpacing: 1.1 });
    page.drawText("A stronger circle of help", { x: 42, y: 604, size: 25, font: bold, color: dark });
    drawWrapped(page, newsletter.intro || "Here is the latest progress from the Foundly community.", 42, 580, 515, regular, 10, muted, 15);
    page.drawText(`REPORT DATE  ${formattedDate.toUpperCase()}`, { x: 42, y: 531, size: 8, font: bold, color: muted });
    page.drawText("Dear", { x: 42, y: 510, size: 9, font: regular, color: dark });
    page.drawText(`${greetingName},`, { x: 64, y: 510, size: 9, font: bold, color: dark, maxWidth: 480 });

    const cardGap = 12;
    const cardWidth = (528 - cardGap) / 2;
    const cardHeight = 78;
    stats.slice(0, 6).forEach((stat, index) => {
      const column = index % 2;
      const row = Math.floor(index / 2);
      const x = 42 + column * (cardWidth + cardGap);
      const y = 430 - row * (cardHeight + 12);
      page.drawRectangle({ x, y, width: cardWidth, height: cardHeight, color: palePurple, borderColor: rgb(0.88, 0.86, 0.96), borderWidth: 0.8 });
      page.drawRectangle({ x, y, width: 4, height: cardHeight, color: purple });
      drawWrapped(page, stat.label.toUpperCase(), x + 17, y + 55, cardWidth - 32, bold, 7, muted, 9);
      page.drawText(stat.value.toLocaleString("en-US"), { x: x + 17, y: y + 20, size: 24, font: bold, color: dark });
    });

    page.drawRectangle({ x: 42, y: 104, width: 528, height: 92, color: rgb(0.97, 0.985, 0.97), borderColor: rgb(0.84, 0.92, 0.85), borderWidth: 0.8 });
    drawTrackedText(page, "THE COMMUNITY MAKES THE DIFFERENCE", { x: 58, y: 171, size: 8, font: bold, color: green, characterSpacing: 0.6 });
    drawWrapped(page, "Every thoughtful report and verified handoff helps an item find its way home. Thank you for making Foundly a more helpful, accountable place for everyone.", 58, 151, 490, regular, 10, dark, 16);
  }

  // Page 2: a true vector chart that remains crisp in print and email previews.
  {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pageBase(page, regular, bold, 2);
    sectionTitle(page, "Member growth", "New member registrations across the latest six calendar months.", regular, bold, 635);
    const chartX = 75;
    const chartY = 180;
    const chartWidth = 460;
    const chartHeight = 330;
    const maxValue = Math.max(1, ...trend.map((point) => Math.max(0, Math.floor(point.value))));
    page.drawRectangle({ x: 42, y: 145, width: 528, height: 385, color: rgb(0.995, 0.994, 1), borderColor: rgb(0.9, 0.89, 0.94), borderWidth: 0.8 });
    for (let step = 0; step <= 4; step++) {
      const y = chartY + (chartHeight * step) / 4;
      page.drawLine({ start: { x: chartX, y }, end: { x: chartX + chartWidth, y }, thickness: 0.6, color: rgb(0.9, 0.89, 0.94) });
      const label = Math.round((maxValue * step) / 4).toLocaleString("en-US");
      page.drawText(label, { x: 49, y: y - 3, size: 7, font: regular, color: muted });
    }
    const slot = chartWidth / Math.max(trend.length, 1);
    trend.forEach((point, index) => {
      const value = Math.max(0, Math.floor(point.value));
      const barHeight = value ? Math.max(4, (value / maxValue) * (chartHeight - 8)) : 3;
      const barWidth = Math.min(42, slot * 0.48);
      const x = chartX + index * slot + (slot - barWidth) / 2;
      page.drawRectangle({ x, y: chartY, width: barWidth, height: barHeight, color: index === trend.length - 1 ? purple : rgb(0.58, 0.5, 0.92) });
      page.drawText(value.toLocaleString("en-US"), { x: x - 3, y: chartY + barHeight + 8, size: 8, font: bold, color: dark, maxWidth: barWidth + 8 });
      const month = safeText(point.label).slice(0, 12);
      page.drawText(month, { x: chartX + index * slot + 2, y: chartY - 18, size: 7, font: regular, color: muted, maxWidth: slot - 4 });
    });
    drawTrackedText(page, "REGISTERED MEMBERS", { x: 75, y: 545, size: 7, font: bold, color: muted, characterSpacing: 0.8 });
    page.drawRectangle({ x: 42, y: 92, width: 528, height: 30, color: palePurple });
    page.drawText(`Six-month registrations shown: ${trend.reduce((sum, point) => sum + Math.max(0, Math.floor(point.value)), 0).toLocaleString("en-US")}`, { x: 55, y: 103, size: 9, font: bold, color: dark });
    page.drawText("Monthly totals are calculated from registered account creation dates.", { x: 42, y: 72, size: 8, font: regular, color: muted });
  }

  // Page 3: progress notes, responsible use, and reporting context.
  {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pageBase(page, regular, bold, 3);
    sectionTitle(page, "Progress & service notes", "A concise view of the work happening across the Foundly community.", regular, bold, 635);
    drawTrackedText(page, "COMMUNITY SCORECARD", { x: 42, y: 550, size: 8, font: bold, color: purple, characterSpacing: 0.8 });
    const rows = stats.slice(0, 8);
    rows.forEach((stat, index) => {
      const y = 515 - index * 38;
      page.drawRectangle({ x: 42, y: y - 9, width: 528, height: 31, color: index % 2 === 0 ? palePurple : rgb(1, 1, 1), borderColor: rgb(0.9, 0.89, 0.94), borderWidth: 0.5 });
      page.drawText(stat.label, { x: 54, y, size: 9, font: regular, color: dark, maxWidth: 385 });
      page.drawText(stat.value.toLocaleString("en-US"), { x: 475, y, size: 10, font: bold, color: purple, maxWidth: 75 });
    });
    const noteY = 130;
    page.drawRectangle({ x: 42, y: noteY, width: 528, height: 104, color: rgb(0.98, 0.98, 0.99), borderColor: rgb(0.89, 0.88, 0.93), borderWidth: 0.8 });
    drawTrackedText(page, "ABOUT THIS REPORT", { x: 58, y: noteY + 78, size: 8, font: bold, color: dark, characterSpacing: 0.7 });
    drawWrapped(page, "Figures are a point-in-time summary generated from Foundly records when this newsletter was prepared. A report or possible match is not a confirmed handoff; returned-item totals reflect records marked returned. Do not use this newsletter as proof of identity or ownership.", 58, noteY + 58, 490, regular, 8.5, muted, 13);
    page.drawText("Thank you for helping belongings find their way home.", { x: 42, y: 118, size: 11, font: bold, color: purple });
    page.drawText(`Prepared ${formattedDate}  |  Foundly Community Operations`, { x: 42, y: 97, size: 8, font: regular, color: muted });
  }

  // Page 4: show the report-to-return journey with only recorded totals.
  {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pageBase(page, regular, bold, 4);
    sectionTitle(page, "Recovery in motion", "A clear path helps a report become a reviewed match and, when confirmed, a safe return.", regular, bold, 635);
    const metrics = [
      { label: "COMMUNITY REPORTS", value: metricValue(/reports/i), color: purple },
      { label: "ACTIVE MATCHES", value: metricValue(/matches/i), color: rgb(0.55, 0.46, 0.88) },
      { label: "ITEMS RETURNED", value: metricValue(/returned/i), color: green },
    ];
    const gap = 12;
    const width = (528 - gap * 2) / 3;
    metrics.forEach((metric, index) => {
      const x = 42 + index * (width + gap);
      page.drawRectangle({ x, y: 452, width, height: 94, color: palePurple, borderColor: rgb(0.88, 0.86, 0.96), borderWidth: 0.8 });
      page.drawRectangle({ x, y: 452, width: 4, height: 94, color: metric.color });
      drawWrapped(page, metric.label, x + 15, 523, width - 25, bold, 7, muted, 9);
      page.drawText(metric.value.toLocaleString("en-US"), { x: x + 15, y: 477, size: 23, font: bold, color: dark });
    });
    drawTrackedText(page, "A RESPONSIBLE RECOVERY JOURNEY", { x: 42, y: 399, size: 8, font: bold, color: purple, characterSpacing: 0.9 });
    const steps = [
      ["01  REPORT", "Share a useful description and the place an item was last seen."],
      ["02  MATCH", "Review possible matches suggested by the available report details."],
      ["03  VERIFY", "Keep private ownership details private while a claim is reviewed."],
      ["04  RETURN", "Confirm a safe handoff and record the outcome."],
    ];
    const stepGap = 10;
    const stepWidth = (528 - stepGap * 3) / 4;
    steps.forEach(([heading, copy], index) => {
      const x = 42 + index * (stepWidth + stepGap);
      page.drawRectangle({ x, y: 230, width: stepWidth, height: 132, color: index === 3 ? rgb(0.96, 0.985, 0.97) : rgb(0.99, 0.99, 1), borderColor: rgb(0.89, 0.88, 0.94), borderWidth: 0.8 });
      page.drawText(heading, { x: x + 10, y: 337, size: 7, font: bold, color: index === 3 ? green : purple });
      drawWrapped(page, copy, x + 10, 315, stepWidth - 20, regular, 8, muted, 13);
    });
    page.drawRectangle({ x: 42, y: 107, width: 528, height: 82, color: rgb(0.97, 0.985, 0.97), borderColor: rgb(0.84, 0.92, 0.85), borderWidth: 0.8 });
    drawTrackedText(page, "TRUST IS PART OF EVERY HANDOFF", { x: 58, y: 165, size: 8, font: bold, color: green, characterSpacing: 0.6 });
    drawWrapped(page, "A possible match is a prompt to review details, not proof of ownership. Keep exact locations and identifying information inside the secure claim process.", 58, 145, 490, regular, 9, dark, 14);
  }

  // Page 5: make member support and complaint resolution easy to scan.
  {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pageBase(page, regular, bold, 5);
    sectionTitle(page, "Member support", "Clear follow-up and timely responses keep the recovery process accountable.", regular, bold, 635);
    const resolved = metricValue(/complaints resolved/i);
    const open = metricValue(/open complaints/i);
    const supportTotal = resolved + open;
    const resolutionRate = supportTotal ? Math.round((resolved / supportTotal) * 100) : 0;
    const cardY = 454;
    const cardWidth = 254;
    page.drawRectangle({ x: 42, y: cardY, width: cardWidth, height: 112, color: rgb(0.96, 0.985, 0.97), borderColor: rgb(0.84, 0.92, 0.85), borderWidth: 0.8 });
    page.drawRectangle({ x: 316, y: cardY, width: cardWidth, height: 112, color: rgb(1, 0.98, 0.94), borderColor: rgb(0.94, 0.88, 0.74), borderWidth: 0.8 });
    drawTrackedText(page, "RESOLVED COMPLAINTS", { x: 58, y: 536, size: 8, font: bold, color: green, characterSpacing: 0.5 });
    page.drawText(resolved.toLocaleString("en-US"), { x: 58, y: 484, size: 31, font: bold, color: dark });
    drawWrapped(page, "Cases marked resolved in the current system snapshot.", 58, 468, 214, regular, 8.5, muted, 12);
    drawTrackedText(page, "OPEN COMPLAINTS", { x: 332, y: 536, size: 8, font: bold, color: rgb(0.59, 0.43, 0.14), characterSpacing: 0.5 });
    page.drawText(open.toLocaleString("en-US"), { x: 332, y: 484, size: 31, font: bold, color: dark });
    drawWrapped(page, "Cases still waiting for review or a recorded resolution.", 332, 468, 214, regular, 8.5, muted, 12);

    drawTrackedText(page, "RESOLUTION SHARE OF RECORDED CASES", { x: 42, y: 408, size: 8, font: bold, color: purple, characterSpacing: 0.6 });
    page.drawRectangle({ x: 42, y: 376, width: 528, height: 12, color: rgb(0.94, 0.93, 0.97) });
    if (resolutionRate > 0) page.drawRectangle({ x: 42, y: 376, width: 528 * resolutionRate / 100, height: 12, color: green });
    page.drawText(`${resolutionRate}%`, { x: 42, y: 352, size: 15, font: bold, color: dark });
    page.drawText(`${supportTotal.toLocaleString("en-US")} complaint record${supportTotal === 1 ? "" : "s"} in this snapshot`, { x: 92, y: 356, size: 9, font: regular, color: muted });

    page.drawRectangle({ x: 42, y: 163, width: 528, height: 145, color: rgb(0.99, 0.99, 1), borderColor: rgb(0.89, 0.88, 0.94), borderWidth: 0.8 });
    drawTrackedText(page, "WHAT A USEFUL FOLLOW-UP INCLUDES", { x: 58, y: 280, size: 8, font: bold, color: purple, characterSpacing: 0.6 });
    const followUps = ["A clear description of the issue and any relevant report reference.", "A reply within the deadline shown in the member message center.", "A status update recorded by the member or support administrator."];
    followUps.forEach((copy, index) => {
      const y = 251 - index * 31;
      page.drawCircle({ x: 63, y: y + 3, size: 3, color: index === 2 ? green : purple });
      drawWrapped(page, copy, 76, y, 470, regular, 9, dark, 13);
    });
    page.drawText("Support totals are point-in-time counts and may change after this report is prepared.", { x: 42, y: 126, size: 8, font: regular, color: muted });
  }

  // Page 6: finish with the source, scope, and a clear community commitment.
  {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pageBase(page, regular, bold, 6);
    sectionTitle(page, "Looking ahead", "A transparent snapshot of the records behind this community update.", regular, bold, 635);
    page.drawRectangle({ x: 42, y: 442, width: 528, height: 128, color: dark });
    drawTrackedText(page, "BELONGINGS FIND THEIR WAY HOME", { x: 62, y: 535, size: 8, font: bold, color: rgb(0.81, 0.76, 1), characterSpacing: 1 });
    drawWrapped(page, "Every accurate report, thoughtful claim review, and completed handoff strengthens a more helpful community.", 62, 506, 474, bold, 17, rgb(1, 1, 1), 23);
    page.drawText("Thank you for being part of Foundly.", { x: 62, y: 463, size: 10, font: regular, color: rgb(0.9, 0.89, 0.95) });

    drawTrackedText(page, "REPORTING SCOPE", { x: 42, y: 406, size: 8, font: bold, color: purple, characterSpacing: 0.8 });
    const scopeRows = [
      ["Members and reports", "Registered member accounts and all item reports recorded at preparation time."],
      ["Matches and returns", "Matches in notified, claimed, or confirmed states; items explicitly marked returned."],
      ["Support", "Complaints classified as resolved or still open in the system snapshot."],
      ["Registration trend", "New member accounts grouped by calendar month for the six months shown."],
    ];
    scopeRows.forEach(([label, detail], index) => {
      const y = 368 - index * 52;
      page.drawRectangle({ x: 42, y: y - 13, width: 528, height: 42, color: index % 2 === 0 ? palePurple : rgb(1, 1, 1), borderColor: rgb(0.9, 0.89, 0.94), borderWidth: 0.5 });
      page.drawText(label, { x: 54, y, size: 8, font: bold, color: dark, maxWidth: 145 });
      drawWrapped(page, detail, 209, y, 345, regular, 8, muted, 11);
    });
    page.drawText(`Prepared ${formattedDate}  |  Foundly Community Operations`, { x: 42, y: 111, size: 8, font: regular, color: muted });
    page.drawLine({ start: { x: 42, y: 91 }, end: { x: 570, y: 91 }, thickness: 1, color: rgb(0.88, 0.87, 0.92) });
    page.drawText("Community activity is a shared effort. Thank you for helping keep every update considerate, accurate, and private.", { x: 42, y: 72, size: 8.5, font: regular, color: dark, maxWidth: 528 });
  }

  // Page 7: a clear KPI summary that opens the expanded report section.
  {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pageBase(page, regular, bold, 7);
    sectionTitle(page, "Community at a glance", "The core numbers behind this issue, prepared from the current Foundly snapshot.", regular, bold, 635);
    drawMetricCard(page, 42, 418, 164, "Registered members", metricValue(/registered members/i), purple, regular, bold, "Member accounts in the system.");
    drawMetricCard(page, 224, 418, 164, "Community reports", metricValue(/reports/i), rgb(0.25, 0.57, 0.83), regular, bold, "Lost and found reports recorded.");
    drawMetricCard(page, 406, 418, 164, "Items returned", metricValue(/items returned/i), green, regular, bold, "Reports marked returned.");
    page.drawRectangle({ x: 42, y: 186, width: 528, height: 174, color: palePurple, borderColor: rgb(0.89, 0.87, 0.96), borderWidth: 0.8 });
    drawTrackedText(page, "HOW TO READ THIS SNAPSHOT", { x: 58, y: 331, size: 8, font: bold, color: purple, characterSpacing: 0.7 });
    drawWrapped(page, "These figures describe records currently held by Foundly. They are service counts, not a measure of individual performance. Later pages explain what each metric includes and show the available six-month member registration trend.", 58, 305, 487, regular, 10, dark, 16);
    page.drawText(`Prepared ${formattedDate}  ·  Values can change after this report is issued.`, { x: 58, y: 215, size: 8, font: regular, color: muted });
  }

  // Page 8: pie chart showing each month's share of six-month new registrations.
  {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pageBase(page, regular, bold, 8);
    sectionTitle(page, "Member growth mix", "Each slice represents one month of new member registrations in the six-month window.", regular, bold, 635);
    const rows = trend.map((point) => ({ label: safeText(point.label), value: Math.max(0, Math.floor(point.value)) }));
    page.drawRectangle({ x: 42, y: 210, width: 528, height: 318, color: rgb(0.995, 0.994, 1), borderColor: rgb(0.9, 0.89, 0.94), borderWidth: 0.8 });
    drawPieChart(page, rows, 200, 333, 112, regular, bold, "New members");
    drawTrackedText(page, "SIX-MONTH REGISTRATION SHARE", { x: 58, y: 497, size: 7, font: bold, color: muted, characterSpacing: 0.6 });
    page.drawText(`${trend.reduce((sum, point) => sum + Math.max(0, Math.floor(point.value)), 0).toLocaleString("en-US")} new member registrations`, { x: 58, y: 174, size: 9, font: bold, color: dark });
    page.drawText("A zero value remains visible in the legend and is not treated as a missing month.", { x: 58, y: 157, size: 7.5, font: regular, color: muted });
  }

  // Page 9: a second view of the same recorded trend as a monthly bar chart.
  {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pageBase(page, regular, bold, 9);
    sectionTitle(page, "Registration pace", "A month-by-month comparison makes changes in new account activity easier to scan.", regular, bold, 635);
    const chartX = 82; const chartY = 186; const chartWidth = 450; const chartHeight = 300;
    const maxValue = Math.max(1, ...trend.map((point) => Math.max(0, Math.floor(point.value))));
    page.drawRectangle({ x: 42, y: 149, width: 528, height: 387, color: rgb(0.995, 0.994, 1), borderColor: rgb(0.9, 0.89, 0.94), borderWidth: 0.8 });
    for (let step = 0; step <= 4; step++) {
      const y = chartY + chartHeight * step / 4;
      page.drawLine({ start: { x: chartX, y }, end: { x: chartX + chartWidth, y }, thickness: 0.6, color: rgb(0.9, 0.89, 0.94) });
      page.drawText(Math.round(maxValue * step / 4).toLocaleString("en-US"), { x: 50, y: y - 3, size: 7, font: regular, color: muted });
    }
    const slot = chartWidth / Math.max(1, trend.length);
    trend.forEach((point, index) => {
      const value = Math.max(0, Math.floor(point.value));
      const height = value ? Math.max(4, value / maxValue * (chartHeight - 9)) : 3;
      const width = Math.min(43, slot * 0.48);
      const x = chartX + index * slot + (slot - width) / 2;
      page.drawRectangle({ x, y: chartY, width, height, color: index === trend.length - 1 ? purple : rgb(0.58, 0.5, 0.92) });
      page.drawText(value.toLocaleString("en-US"), { x: x - 4, y: chartY + height + 8, size: 8, font: bold, color: dark, maxWidth: width + 8 });
      page.drawText(safeText(point.label).slice(0, 12), { x: chartX + index * slot + 2, y: chartY - 18, size: 7, font: regular, color: muted, maxWidth: slot - 4 });
    });
    drawTrackedText(page, "NEW REGISTRATIONS", { x: chartX, y: 505, size: 7, font: bold, color: muted, characterSpacing: 0.7 });
    page.drawText("Only registration dates in the reporting window are included.", { x: 58, y: 171, size: 8, font: regular, color: muted });
  }

  // Page 10: pie chart of returned reports versus all other report states.
  {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pageBase(page, regular, bold, 10);
    sectionTitle(page, "Return progress", "Returned items are compared with reports not currently marked returned.", regular, bold, 635);
    const reports = metricValue(/reports/i); const returned = metricValue(/items returned/i);
    const remaining = Math.max(0, reports - returned);
    page.drawRectangle({ x: 42, y: 210, width: 528, height: 318, color: rgb(0.995, 0.994, 1), borderColor: rgb(0.9, 0.89, 0.94), borderWidth: 0.8 });
    drawPieChart(page, [{ label: "Marked returned", value: Math.min(returned, reports) }, { label: "Not marked returned", value: remaining }], 204, 333, 112, regular, bold, "All reports");
    page.drawText("The chart uses report count as its denominator. It does not imply that every open report is eligible for return.", { x: 58, y: 195, size: 8, font: regular, color: muted, maxWidth: 490 });
    drawMetricCard(page, 42, 68, 254, "Returned reports", returned, green, regular, bold, "Explicitly recorded as returned.");
    drawMetricCard(page, 316, 68, 254, "All reports", reports, purple, regular, bold, "Lost and found reports in the snapshot.");
  }

  // Page 11: pie chart showing the complaint resolution split.
  {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pageBase(page, regular, bold, 11);
    sectionTitle(page, "Support resolution mix", "Open cases and resolved cases make up the full complaint status snapshot.", regular, bold, 635);
    const resolved = metricValue(/complaints resolved/i); const open = metricValue(/open complaints/i);
    page.drawRectangle({ x: 42, y: 210, width: 528, height: 318, color: rgb(0.995, 0.994, 1), borderColor: rgb(0.9, 0.89, 0.94), borderWidth: 0.8 });
    drawPieChart(page, [{ label: "Resolved", value: resolved }, { label: "Open / in review", value: open }], 204, 333, 112, regular, bold, "Complaints");
    const total = resolved + open;
    page.drawText(`Resolution share: ${total ? Math.round(resolved / total * 100) : 0}%`, { x: 58, y: 195, size: 9, font: bold, color: dark });
    page.drawText("Priority is tracked separately from workflow status.", { x: 58, y: 181, size: 8, font: regular, color: muted });
    drawMetricCard(page, 42, 68, 254, "Resolved", resolved, green, regular, bold, "Cases marked resolved.");
    drawMetricCard(page, 316, 68, 254, "Open / in review", open, rgb(0.25, 0.57, 0.83), regular, bold, "Cases awaiting a recorded resolution.");
  }

  // Page 12: complaint priority cards echo the admin status colors in print.
  {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pageBase(page, regular, bold, 12);
    sectionTitle(page, "Complaint priority", "Open and review cases, high-priority cases, and resolved complaints at a glance.", regular, bold, 635);
    const blue = rgb(0.16, 0.48, 0.82);
    const red = rgb(0.82, 0.24, 0.29);
    const openCount = metricValue(/open complaints/i);
    const resolvedCount = metricValue(/complaints resolved/i);
    drawComplaintStatusCard(page, 44, 420, 164, "Open / review", openCount, "Cases awaiting review or a recorded resolution.", blue, rgb(0.95, 0.975, 1), regular, bold);
    drawComplaintStatusCard(page, 224, 420, 164, "High priority", metricValue(/high priority complaints/i), "Priority cases; included in open / review.", red, rgb(1, 0.96, 0.96), regular, bold);
    drawComplaintStatusCard(page, 404, 420, 164, "Resolved", resolvedCount, "Cases recorded with a resolved status.", green, rgb(0.95, 0.99, 0.96), regular, bold);
    page.drawRectangle({ x: 42, y: 180, width: 528, height: 174, color: rgb(0.99, 0.99, 1), borderColor: rgb(0.89, 0.88, 0.94), borderWidth: 0.8 });
    drawTrackedText(page, "HOW TO READ THESE STATUS CARDS", { x: 58, y: 325, size: 8, font: bold, color: purple, characterSpacing: 0.6 });
    drawWrapped(page, "Open / review and resolved are separate case states. High priority is a subset of open / review cases and is shown separately to make urgent work easier to spot; do not add it to the open total.", 58, 298, 488, regular, 10, rgb(0.25, 0.25, 0.34), 16);
    page.drawText("BLUE  /  OPEN OR IN REVIEW", { x: 58, y: 224, size: 7.5, font: bold, color: blue });
    page.drawText("RED  /  HIGH PRIORITY", { x: 235, y: 224, size: 7.5, font: bold, color: red });
    page.drawText("GREEN  /  RESOLVED", { x: 412, y: 224, size: 7.5, font: bold, color: green });
    page.drawText("Snapshot counts reflect the complaint records available when this newsletter was prepared.", { x: 42, y: 145, size: 8, font: regular, color: muted, maxWidth: 528 });
  }

  // Page 13: matching activity and review guidance.
  {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pageBase(page, regular, bold, 13);
    sectionTitle(page, "Possible matches", "Matching activity can help members focus their search while keeping ownership decisions human-reviewed.", regular, bold, 635);
    drawMetricCard(page, 42, 408, 254, "Active item matches", metricValue(/active item matches/i), purple, regular, bold, "Matches in notified, claimed, or confirmed states.");
    drawMetricCard(page, 316, 408, 254, "Community reports", metricValue(/reports/i), rgb(0.25, 0.57, 0.83), regular, bold, "Reports available to the matching process.");
    page.drawRectangle({ x: 42, y: 173, width: 528, height: 174, color: rgb(0.98, 0.975, 1), borderColor: rgb(0.89, 0.87, 0.96), borderWidth: 0.8 });
    drawTrackedText(page, "REVIEW A POSSIBLE MATCH", { x: 58, y: 318, size: 8, font: bold, color: purple, characterSpacing: 0.6 });
    drawWrapped(page, "Compare distinctive features, approximate location, and timing. Ask the claimant for a private ownership detail that was not included in the public report. Do not disclose the finder’s private contact details before the claim is approved.", 58, 291, 488, regular, 9, dark, 14);
  }

  // Page 14: six-month movement and the best available comparison.
  {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pageBase(page, regular, bold, 14);
    sectionTitle(page, "Six-month momentum", "The first and latest registration counts show how the community changed across the reporting window.", regular, bold, 635);
    const lastTrend = trend[trend.length - 1];
    const first = Math.max(0, Math.floor(trend[0]?.value || 0)); const latest = Math.max(0, Math.floor(lastTrend?.value || 0));
    const delta = latest - first;
    drawMetricCard(page, 42, 407, 254, `First month · ${safeText(trend[0]?.label || "Not available")}`, first, rgb(0.25, 0.57, 0.83), regular, bold, "New registrations in the first month shown.");
    drawMetricCard(page, 316, 407, 254, `Latest month · ${safeText(lastTrend?.label || "Not available")}`, latest, purple, regular, bold, "New registrations in the most recent month shown.");
    page.drawRectangle({ x: 42, y: 238, width: 528, height: 112, color: delta >= 0 ? rgb(0.96, 0.985, 0.97) : rgb(1, 0.98, 0.95), borderColor: delta >= 0 ? rgb(0.84, 0.92, 0.85) : rgb(0.94, 0.88, 0.74), borderWidth: 0.8 });
    drawTrackedText(page, "CHANGE BETWEEN THE SHOWN MONTHS", { x: 58, y: 320, size: 8, font: bold, color: delta >= 0 ? green : rgb(0.62, 0.45, 0.16), characterSpacing: 0.5 });
    page.drawText(`${delta > 0 ? "+" : ""}${delta.toLocaleString("en-US")}`, { x: 58, y: 270, size: 31, font: bold, color: dark });
    page.drawText("This is a simple endpoint comparison; it is not a forecast.", { x: 42, y: 199, size: 8, font: regular, color: muted });
  }

  const editorialSections = [
    { title: "Make a useful report", subtitle: "A clear report gives the community better information to search against.", kicker: "01 · Report clearly", paragraphs: ["Start with the item itself: what it is, what it looks like, and when it was last seen. Choose lost or found carefully so the report reaches the right workflow.", "Use a practical location description and an approximate event date. Add a photo that shows the item without exposing private information."], tips: ["Use the common item name and category.", "Include brand, color, and model when known.", "Give an approximate date and place.", "Keep one report focused on one item."] },
    { title: "Photograph items well", subtitle: "A useful photo can make a visual search and a human review more effective.", kicker: "02 · Photo quality", paragraphs: ["Take the photo in even light, keep the item in focus, and include enough of its shape to recognize it. If an important mark is small, add a second close view when the upload flow supports it.", "Before publishing, check the public preview. Personal documents and sensitive text should remain private."], tips: ["Use a sharp, well-lit image.", "Show the complete item where possible.", "Avoid unrelated people and background clutter.", "Review the privacy-masked preview."] },
    { title: "Describe distinguishing details", subtitle: "Specific details help separate one everyday item from another.", kicker: "03 · Useful details", paragraphs: ["A color alone may describe thousands of objects. Add a maker, model, case, sticker, scratch, engraving, or other detail that is genuinely distinctive.", "Keep at least one private ownership clue out of the public description so a finder can ask the claimant to verify it."], tips: ["Describe one or two unique marks.", "Include model information when available.", "Do not publish a full serial number.", "Reserve a detail for private verification."] },
    { title: "How possible matches work", subtitle: "The platform compares report details and presents likely connections for review.", kicker: "04 · Matching", paragraphs: ["A possible match is a suggestion based on available report information. Similar color, category, timing, and place can help bring two reports together, but none of those signals proves ownership.", "Members should compare private details and continue through the secure claim process before arranging a return."], tips: ["Open the report and compare its details.", "Check place and time as well as appearance.", "Treat a match as a lead, not a decision.", "Use the claim workflow to verify ownership."] },
    { title: "Review an ownership claim", subtitle: "A fair review protects both the person claiming an item and the member who found it.", kicker: "05 · Claim review", paragraphs: ["The claimant should provide details that identify the item without exposing their password, full identity number, or other unnecessary sensitive data.", "The finder can approve or reject the request in the dashboard. Exact pickup details and contact information remain private until the workflow permits them to be shared."], tips: ["Ask for a detail hidden from the public listing.", "Review evidence without sharing it publicly.", "Use the recorded approve or reject action.", "Keep communication inside Foundly where possible."] },
    { title: "Protect personal information", subtitle: "Good privacy habits reduce risk while reports are visible to the community.", kicker: "06 · Privacy", paragraphs: ["Public reports should contain enough information to recognize an item, not enough to impersonate its owner. Avoid publishing home addresses, full ID numbers, passwords, or full payment-card details.", "Use the private claim channel for ownership details. Report suspicious requests to the administrator."], tips: ["Use approximate public locations.", "Keep serial and identity numbers private.", "Never share passwords or one-time codes.", "Report requests for unnecessary personal data."] },
    { title: "Plan a safe handoff", subtitle: "A return should be convenient, documented, and safe for both members.", kicker: "07 · In-person collection", paragraphs: ["If the platform offers an in-person handoff, choose a public, accessible location and confirm the plan through the secure agreement. Tell someone you trust when and where you are meeting.", "Check the item and record the outcome in the handoff workflow so the report status remains accurate."], tips: ["Choose a public meeting place.", "Confirm the arrangement in the dashboard.", "Do not meet at a private residence by default.", "Record the completed handoff promptly."] },
    { title: "Courier collection and tracking", subtitle: "Courier workflows keep the collection status and receipt visible to both parties.", kicker: "08 · Courier route", paragraphs: ["When a courier route is available, check the delivery address and contact details before consent. Track each status update from dispatch through delivery.", "Foundly records the selected courier, route, status history, and receipt. The confirmation is based on the updates stored by the service."], tips: ["Review address details before consent.", "Keep the courier receipt and tracking code.", "Check status changes in your dashboard.", "Contact support if a scan or delivery is missing."] },
    { title: "Use member support effectively", subtitle: "A focused support request is easier to route and resolve.", kicker: "09 · Support", paragraphs: ["Choose the complaint category that best describes the issue and explain the effect in plain language. Include a report or service reference when you have one.", "The member dashboard shows status changes and response deadlines. Reply in the same thread so the service record stays complete."], tips: ["Use a concise subject.", "Describe the issue and requested next step.", "Include the SR reference from the email.", "Reply before the displayed deadline."] },
  ];
  editorialSections.forEach((section, index) => {
    const pageNumber = 15 + index;
    drawEditorialPage(pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]), pageNumber, section, regular, bold);
  });

  // Page 24: a final reading guide and compact snapshot for the recipient.
  {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pageBase(page, regular, bold, 24);
    sectionTitle(page, "Thank you for being part of Foundly", "The community grows through careful reporting, thoughtful review, and safe returns.", regular, bold, 635);
    page.drawRectangle({ x: 42, y: 419, width: 528, height: 146, color: dark });
    drawTrackedText(page, "DEAR COMMUNITY MEMBER", { x: 62, y: 529, size: 8, font: bold, color: rgb(0.81, 0.76, 1), characterSpacing: 0.8 });
    drawWrapped(page, "Every accurate report makes it easier to search. Every careful claim review protects a member. Every recorded handoff helps close the loop.", 62, 500, 470, bold, 15, rgb(1, 1, 1), 22);
    page.drawText(`Prepared for ${greetingName}  ·  ${formattedDate}`, { x: 62, y: 439, size: 8, font: regular, color: rgb(0.9, 0.89, 0.95), maxWidth: 470 });
    drawMetricCard(page, 42, 265, 164, "Members", metricValue(/registered members/i), purple, regular, bold, "Registered community.");
    drawMetricCard(page, 224, 265, 164, "Reports", metricValue(/reports/i), rgb(0.25, 0.57, 0.83), regular, bold, "Lost and found records.");
    drawMetricCard(page, 406, 265, 164, "Returned", metricValue(/items returned/i), green, regular, bold, "Recorded recovery outcomes.");
    drawTrackedText(page, "REPORTING NOTES", { x: 42, y: 224, size: 8, font: bold, color: purple, characterSpacing: 0.7 });
    drawWrapped(page, "All figures are point-in-time counts. Registration charts cover the six calendar months shown. Complaint status counts separate resolved cases from cases still open or in review. A possible match is not proof of ownership.", 42, 202, 520, regular, 9, muted, 14);
    page.drawLine({ start: { x: 42, y: 111 }, end: { x: 570, y: 111 }, thickness: 1, color: rgb(0.88, 0.87, 0.92) });
    drawTrackedText(page, "FOUNDLY COMMUNITY OPERATIONS", { x: 42, y: 91, size: 8, font: bold, color: purple, characterSpacing: 0.6 });
    page.drawText("Helping belongings find their way home.", { x: 42, y: 73, size: 8.5, font: regular, color: dark });
  }

  return new Uint8Array(await pdf.save());
}
