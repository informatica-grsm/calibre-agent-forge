import "server-only";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { fmtDuration, fmtPct, fmtUsd, type Report } from "./reports";

const PHASE: Record<string, string> = { INICIO: "Inicio", PROCESO: "Proceso", REVISION: "Revisión", FIN: "Fin" };
const hours = (s: number | null) => (s == null ? null : Math.round((s / 3600) * 100) / 100);
const fmtDate = (d: Date | null) => (d ? d.toISOString().slice(0, 16).replace("T", " ") : "");

/* ───────────── CSV (detalle de actividades terminadas) ───────────── */

/** Evita inyección de fórmulas al abrir el CSV en Excel / Sheets. */
function csvCell(v: unknown) {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function reportToCsv(r: Report) {
  const head = ["ref", "titulo", "prioridad", "asignados", "agente", "creada", "terminada", "vence", "lead_time_h", "cycle_time_h", "devoluciones", "tokens", "coste_usd"];
  const rows = r.detail.map((d) => [
    d.ref,
    d.title,
    d.priority,
    d.assignees,
    d.agent,
    fmtDate(d.createdAt),
    fmtDate(d.approvedAt),
    fmtDate(d.dueAt),
    hours(d.leadSecs),
    hours(d.cycleSecs),
    d.rejects,
    d.tokens,
    d.costUsd.toFixed(4),
  ]);
  // BOM + «;» para que Excel en español lo abra con acentos y columnas correctas.
  return "﻿" + [head, ...rows].map((r) => r.map(csvCell).join(";")).join("\r\n");
}

/* ───────────── XLSX (una hoja por sección) ───────────── */

export async function reportToXlsx(r: Report, labels: { scope: string }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Calibre · Kanban para agentes";
  wb.created = new Date();

  const sheet = (name: string, columns: { header: string; key: string; width?: number; fmt?: string }[], rows: Record<string, unknown>[]) => {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 14, style: c.fmt ? { numFmt: c.fmt } : {} }));
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEECE6" } };
    rows.forEach((row) => ws.addRow(row));
    if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
    return ws;
  };

  const k = r.kpis;
  const summary = wb.addWorksheet("Resumen");
  summary.columns = [
    { header: "Indicador", key: "k", width: 34 },
    { header: "Valor", key: "v", width: 22 },
  ];
  summary.getRow(1).font = { bold: true };
  [
    ["Periodo", `${r.filters.from} a ${r.filters.to} (${r.tz})`],
    ["Alcance", labels.scope],
    ["Actividades creadas", k.created],
    ["Actividades terminadas", k.completed],
    ["En curso ahora (WIP)", k.wip],
    ["En revisión ahora", k.inReview],
    ["Lead time medio (h)", hours(k.leadSecs)],
    ["Cycle time medio (h)", hours(k.cycleSecs)],
    ["Espera media de revisión (h)", hours(k.reviewWaitSecs)],
    ["Tasa de rechazo", k.rejectRate],
    ["Aprobadas al primer intento", k.firstPassRate],
    ["Terminadas a tiempo", k.onTimeRate],
    ["Vencidas abiertas", k.overdue],
    ["Reservas de agente vencidas", k.expiredLeases],
    ["Ejecuciones", k.runs],
    ["Tokens de entrada", k.tokensIn],
    ["Tokens de salida", k.tokensOut],
    ["Coste (USD)", k.costUsd],
  ].forEach(([key, v]) => {
    const row = summary.addRow({ k: key, v });
    if (typeof v === "number" && String(key).match(/Tasa|intento|tiempo$/)) row.getCell(2).numFmt = "0%";
    if (String(key).startsWith("Coste")) row.getCell(2).numFmt = "$#,##0.00";
  });

  sheet("Por día", [{ header: "Día", key: "day", width: 12 }, { header: "Creadas", key: "created" }, { header: "Terminadas", key: "completed" }], r.series);
  sheet(
    "Por fase",
    [{ header: "Fase", key: "phase" }, { header: "Tiempo medio (h)", key: "h", fmt: "0.00", width: 18 }, { header: "Tramos medidos", key: "n", width: 16 }],
    r.phaseTimes.map((p) => ({ phase: PHASE[p.phase], h: hours(p.avgSecs), n: p.n })),
  );
  sheet(
    "Agentes",
    [
      { header: "Agente", key: "name", width: 26 },
      { header: "Tipo", key: "kind" },
      { header: "Responsable", key: "owner", width: 20 },
      { header: "Ejecuciones", key: "runs" },
      { header: "Aprobadas", key: "approved" },
      { header: "Devueltas", key: "rejected" },
      { header: "% aprobación", key: "approvalRate", fmt: "0%" },
      { header: "Abandonos", key: "expiredLeases" },
      { header: "Duración media (h)", key: "h", fmt: "0.00", width: 18 },
      { header: "Tokens", key: "tokens", fmt: "#,##0" },
      { header: "Coste (USD)", key: "costUsd", fmt: "$#,##0.00" },
    ],
    r.agents.map((a) => ({ ...a, h: hours(a.avgRunSecs) })),
  );
  sheet(
    "Personas",
    [
      { header: "Persona", key: "name", width: 24 },
      { header: "Asignadas", key: "assigned" },
      { header: "Abiertas", key: "open" },
      { header: "Terminadas", key: "completed" },
      { header: "Vencidas", key: "overdue" },
      { header: "A tiempo", key: "onTimeRate", fmt: "0%" },
      { header: "Devoluciones", key: "rejections" },
    ],
    r.people,
  );
  sheet(
    "Proyectos",
    [
      { header: "Clave", key: "key", width: 10 },
      { header: "Proyecto", key: "name", width: 28 },
      { header: "Avance", key: "progress", fmt: "0%" },
      { header: "Total", key: "total" },
      { header: "En curso", key: "wip" },
      { header: "Vencidas", key: "overdue" },
      { header: "Terminadas en periodo", key: "completedInPeriod", width: 22 },
    ],
    r.projects,
  );
  sheet(
    "Actividades",
    [
      { header: "Ref.", key: "ref", width: 10 },
      { header: "Título", key: "title", width: 44 },
      { header: "Prioridad", key: "priority", width: 10 },
      { header: "Asignados", key: "assignees", width: 24 },
      { header: "Agente", key: "agent", width: 22 },
      { header: "Creada", key: "createdAt", fmt: "yyyy-mm-dd hh:mm", width: 18 },
      { header: "Terminada", key: "approvedAt", fmt: "yyyy-mm-dd hh:mm", width: 18 },
      { header: "Vence", key: "dueAt", fmt: "yyyy-mm-dd", width: 12 },
      { header: "Lead time (h)", key: "lead", fmt: "0.00" },
      { header: "Cycle time (h)", key: "cycle", fmt: "0.00" },
      { header: "Devoluciones", key: "rejects" },
      { header: "Tokens", key: "tokens", fmt: "#,##0" },
      { header: "Coste (USD)", key: "costUsd", fmt: "$#,##0.00" },
    ],
    r.detail.map((d) => ({ ...d, lead: hours(d.leadSecs), cycle: hours(d.cycleSecs) })),
  );
  sheet(
    "Devoluciones",
    [
      { header: "Ref.", key: "ref", width: 10 },
      { header: "Actividad", key: "title", width: 36 },
      { header: "Motivo", key: "body", width: 60 },
      { header: "Por", key: "by", width: 28 },
      { header: "Fecha", key: "at", fmt: "yyyy-mm-dd hh:mm", width: 18 },
    ],
    r.reasons,
  );

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ───────────── PDF (resumen ejecutivo + gráfico + detalle) ───────────── */

const C = { ink: "#1b2330", ink3: "#5f6879", line: "#dcd9d0", s1: "#257de0", s2: "#f47230", gold: "#7a5d17", plate: "#f4f2ec" };

export function reportToPdf(r: Report, labels: { scope: string; generatedBy: string }): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: 40, bufferPages: true, info: { Title: "Reporte · Calibre Kanban", Author: labels.generatedBy } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on("end", () => res(Buffer.concat(chunks))));
  const W = doc.page.width - 80;
  const left = 40;

  const ensure = (h: number) => {
    if (doc.y + h > doc.page.height - 50) doc.addPage();
  };
  const h2 = (t: string) => {
    ensure(40);
    doc.moveDown(0.8).font("Helvetica-Bold").fontSize(12).fillColor(C.ink).text(t, left);
    doc.moveDown(0.3);
  };

  // Cabecera
  doc.font("Helvetica").fontSize(8).fillColor(C.gold).text("CALIBRE · KANBAN PARA AGENTES", left);
  doc.font("Helvetica-Bold").fontSize(20).fillColor(C.ink).text("Reporte de actividad");
  doc
    .font("Helvetica")
    .fontSize(9)
    .fillColor(C.ink3)
    .text(`Periodo: ${r.filters.from} a ${r.filters.to} (${r.tz}) · Alcance: ${labels.scope}`)
    .text(`Generado el ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC por ${labels.generatedBy}`);

  // KPIs en rejilla 4 x 2
  const k = r.kpis;
  const kpis: [string, string, string][] = [
    ["Terminadas", String(k.completed), `${k.created} creadas`],
    ["En curso (WIP)", String(k.wip), `${k.inReview} en revisión`],
    ["Lead time", fmtDuration(k.leadSecs), "creación a fin"],
    ["Cycle time", fmtDuration(k.cycleSecs), "toma a fin"],
    ["Espera de revisión", fmtDuration(k.reviewWaitSecs), "envío a decisión"],
    ["Tasa de rechazo", fmtPct(k.rejectRate), `1ª aprobación ${fmtPct(k.firstPassRate)}`],
    ["A tiempo", fmtPct(k.onTimeRate), `${k.overdue} vencidas abiertas`],
    ["Coste", fmtUsd(k.costUsd), `${(k.tokensIn + k.tokensOut).toLocaleString("es")} tokens`],
  ];
  doc.moveDown(1);
  const top = doc.y;
  const cw = (W - 3 * 8) / 4;
  kpis.forEach(([label, value, hint], i) => {
    const x = left + (i % 4) * (cw + 8);
    const y = top + Math.floor(i / 4) * 62;
    doc.roundedRect(x, y, cw, 54, 6).fillAndStroke(C.plate, C.line);
    doc.fillColor(C.ink3).font("Helvetica").fontSize(7).text(label.toUpperCase(), x + 8, y + 7, { width: cw - 16 });
    doc.fillColor(C.ink).font("Helvetica-Bold").fontSize(15).text(value, x + 8, y + 18, { width: cw - 16 });
    doc.fillColor(C.ink3).font("Helvetica").fontSize(7).text(hint, x + 8, y + 39, { width: cw - 16, ellipsis: true, lineBreak: false });
  });
  doc.y = top + 2 * 62;

  // Gráfico: creadas y terminadas por día
  h2("Actividades creadas y terminadas por día");
  const chartH = 120;
  ensure(chartH + 30);
  const cy = doc.y;
  const max = Math.max(1, ...r.series.flatMap((d) => [d.created, d.completed]));
  const plotL = left + 22;
  const plotW = W - 22;
  const slot = plotW / Math.max(1, r.series.length);
  const bw = Math.max(1, Math.min(8, (slot - 3) / 2));
  const yOf = (v: number) => cy + chartH - (v / max) * chartH;
  [0, Math.ceil(max / 2), max].forEach((t) => {
    doc.moveTo(plotL, yOf(t)).lineTo(plotL + plotW, yOf(t)).lineWidth(0.5).strokeColor(C.line).stroke();
    doc.fillColor(C.ink3).fontSize(7).text(String(t), left, yOf(t) - 3, { width: 18, align: "right" });
  });
  r.series.forEach((d, i) => {
    const cx = plotL + slot * i + slot / 2;
    if (d.created) doc.rect(cx - bw - 0.5, yOf(d.created), bw, yOf(0) - yOf(d.created)).fill(C.s2);
    if (d.completed) doc.rect(cx + 0.5, yOf(d.completed), bw, yOf(0) - yOf(d.completed)).fill(C.s1);
    if (i % Math.ceil(r.series.length / 8) === 0) doc.fillColor(C.ink3).fontSize(7).text(d.day.slice(5), cx - 15, cy + chartH + 4, { width: 30, align: "center" });
  });
  doc.y = cy + chartH + 16;
  doc.rect(left, doc.y + 2, 7, 7).fill(C.s2);
  doc.fillColor(C.ink).fontSize(8).text("Creadas", left + 11, doc.y + 1, { continued: false });
  doc.rect(left + 60, doc.y - 8, 7, 7).fill(C.s1);
  doc.fillColor(C.ink).fontSize(8).text("Terminadas", left + 71, doc.y - 9);

  // Tiempo por fase
  h2("Tiempo medio en cada fase");
  const pmax = Math.max(1, ...r.phaseTimes.map((p) => p.avgSecs ?? 0));
  r.phaseTimes.forEach((p) => {
    ensure(16);
    const y = doc.y;
    doc.fillColor(C.ink).font("Helvetica").fontSize(9).text(PHASE[p.phase], left, y, { width: 70 });
    doc.rect(left + 75, y + 2, (W - 170) * ((p.avgSecs ?? 0) / pmax) || 0.1, 7).fill(C.s1);
    doc.fillColor(C.ink).fontSize(9).text(fmtDuration(p.avgSecs), left + W - 85, y, { width: 85, align: "right" });
    doc.y = y + 15;
  });

  // Tablas
  /** numFrom: índice desde el que las columnas son numéricas (alineadas a la derecha). */
  const table = (title: string, head: string[], widths: number[], rows: string[][], numFrom = 2) => {
    h2(title);
    if (!rows.length) {
      doc.font("Helvetica").fontSize(9).fillColor(C.ink3).text("Sin datos en el periodo.", left);
      return;
    }
    const total = widths.reduce((a, b) => a + b, 0);
    const ws = widths.map((w) => (w / total) * W);
    const drawRow = (cells: string[], bold: boolean) => {
      const heights = cells.map((c, i) => doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8).heightOfString(c, { width: ws[i] - 6 }));
      const h = Math.max(...heights) + 6;
      ensure(h + 2);
      const y = doc.y;
      let x = left;
      cells.forEach((c, i) => {
        doc.fillColor(bold ? C.ink3 : C.ink).font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8).text(c, x + 3, y + 3, { width: ws[i] - 6, align: i >= numFrom ? "right" : "left" });
        x += ws[i];
      });
      doc.moveTo(left, y + h).lineTo(left + W, y + h).lineWidth(0.5).strokeColor(C.line).stroke();
      doc.y = y + h;
    };
    drawRow(head, true);
    rows.forEach((r) => drawRow(r, false));
  };

  table(
    "Por agente",
    ["Agente", "Responsable", "Ejec.", "Aprob.", "Devueltas", "% aprob.", "Abandonos", "Tokens", "Coste"],
    [3, 2.4, 1, 1, 1.3, 1.3, 1.5, 1.5, 1.2],
    r.agents.map((a) => [a.name, a.owner, String(a.runs), String(a.approved), String(a.rejected), fmtPct(a.approvalRate), String(a.expiredLeases), a.tokens.toLocaleString("es"), fmtUsd(a.costUsd)]),
  );
  table(
    "Por persona",
    ["Persona", "Asignadas", "Abiertas", "Terminadas", "Vencidas", "A tiempo", "Devoluciones"],
    [3, 1.3, 1.3, 1.3, 1.3, 1.3, 1.5],
    r.people.map((p) => [p.name, String(p.assigned), String(p.open), String(p.completed), String(p.overdue), fmtPct(p.onTimeRate), String(p.rejections)]),
  );
  table(
    "Por proyecto",
    ["Proyecto", "Avance", "Total", "En curso", "Vencidas", "Terminadas"],
    [3.5, 1.2, 1, 1.2, 1.2, 1.4],
    r.projects.map((p) => [`${p.key} · ${p.name}`, fmtPct(p.progress), String(p.total), String(p.wip), String(p.overdue), String(p.completedInPeriod)]),
  );
  table(
    `Actividades terminadas (${r.detail.length}${r.detail.length > 60 ? ", se muestran 60" : ""})`,
    ["Ref.", "Título", "Agente", "Lead time", "Cycle time", "Devol.", "Coste"],
    [1, 4, 2, 1.4, 1.4, 0.8, 1],
    r.detail.slice(0, 60).map((d) => [d.ref, d.title, d.agent || "-", fmtDuration(d.leadSecs), fmtDuration(d.cycleSecs), String(d.rejects), fmtUsd(d.costUsd)]),
    3,
  );
  table(
    "Motivos de devolución recientes",
    ["Ref.", "Motivo", "Por"],
    [1, 5, 2],
    r.reasons.map((x) => [x.ref, x.body.slice(0, 300), x.by]),
    99,
  );

  // Pie de página con numeración
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    doc.page.margins.bottom = 0; // escribir en el margen sin crear otra página
    doc.font("Helvetica").fontSize(7).fillColor(C.ink3).text(`Página ${i + 1} de ${range.count}`, left, doc.page.height - 30, { width: W, align: "right", lineBreak: false });
  }
  doc.end();
  return done;
}
