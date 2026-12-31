import { zoneLabel } from './zone';
import { company } from './company';
import { dayShare } from './attendance-day';

export interface EmployeeAttendanceSummary {
  full_name: string;
  employee_code: string;
  user_type?: string;
  onTimePresent: number;
  latePresent: number;
  totalPresent: number;
  totalLeaves: number;
  leavesGranted: number;
  wfhDays?: number;
  absentDays?: number;
  attendanceRate?: number;
}

export interface PdfReportData {
  title?: string;
  from: string;
  to: string;
  generatedAt: string;
  summary: {
    attended: number;
    onTime: number;
    late: number;
    open: number;
    absent?: number;
    /** Late arrivals HR has not decided about yet; they still count as present. */
    awaitingHr?: number;
    onLeave?: number;
    wfh?: number;
    total: number;
    employeesCount?: number;
    approvedLeaveDays?: number;
  };
  employeeSummaries?: EmployeeAttendanceSummary[];
  rows?: Array<{
    full_name: string;
    employee_code: string;
    attendance_date: string;
    check_in_at?: string | null;
    check_out_at?: string | null;
    worked?: string | null;
    status: string;
    late_review?: string | null;
  }>;
}

function sanitizeText(str: string): string {
  return String(str ?? '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2022\u00B7]/g, '|')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[\\()]/g, '\\$&');
}

/** A company's logo for the top of the report, from client/public/brands/<company>/report.jpg. */
export type ReportLogo = {
  bytes: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
  grey: boolean;
};

/** Reads the size of a JPEG. Null when it is not one a PDF can show as it is. */
export function readLogo(bytes: Uint8Array<ArrayBuffer>): ReportLogo | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff;) {
    const marker = bytes[at + 1];
    const isSize = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isSize) {
      const height = bytes[at + 5] * 256 + bytes[at + 6];
      const width = bytes[at + 7] * 256 + bytes[at + 8];
      const colours = bytes[at + 9];
      return width && height && (colours === 1 || colours === 3)
        ? { bytes, width, height, grey: colours === 1 }
        : null;
    }
    at += 2 + bytes[at + 2] * 256 + bytes[at + 3];
  }
  return null;
}

/** The logo's size on the page: as large as fits in the space, without changing its shape. */
function fitLogo(logo: ReportLogo, maxWidth: number, maxHeight: number) {
  const scale = Math.min(maxWidth / logo.width, maxHeight / logo.height);
  const round = (size: number) => Math.round(size * 10) / 10;
  return { width: round(logo.width * scale), height: round(logo.height * scale) };
}

const [gold, goldGreen, goldBlue] = [1, 3, 5].map(
  (at) => parseInt(company.highlight.slice(at, at + 2), 16) / 255,
);

export function generatePdfBlob(data: PdfReportData, logo: ReportLogo | null): Blob {
  const pages: string[] = [];
  const pageWidth = 595.28; // A4 standard width (pt)
  const pageHeight = 841.89; // A4 standard height (pt)
  const margin = 32;
  const contentWidth = pageWidth - margin * 2; // 531.28 pt

  // If employeeSummaries is provided, generate the executive summarized report
  const summaries: EmployeeAttendanceSummary[] = data.employeeSummaries || [];
  const dateRangeStr = `${data.from} to ${data.to}`;

  // Layout Constants for Summarized Report
  const cols = [
    { name: 'EMPLOYEE NAME', w: 122, align: 'left' },
    { name: 'CODE', w: 48, align: 'left' },
    { name: 'ON-TIME', w: 46, align: 'center' },
    { name: 'LATE', w: 42, align: 'center' },
    { name: 'PRESENT', w: 48, align: 'center' },
    { name: 'ABSENT', w: 44, align: 'center' },
    { name: 'LEAVES REQ', w: 54, align: 'center' },
    { name: 'GRANTED', w: 56, align: 'center' },
    { name: 'ATTENDANCE', w: 71, align: 'center' },
  ];

  // If no summaries provided but rows exist, derive summaries on the fly
  let finalSummaries = summaries;
  if (finalSummaries.length === 0 && data.rows && data.rows.length > 0) {
    const map = new Map<string, EmployeeAttendanceSummary>();
    for (const r of data.rows) {
      const key = r.employee_code || r.full_name;
      if (!map.has(key)) {
        map.set(key, {
          full_name: r.full_name || 'Unknown',
          employee_code: r.employee_code || '-',
          onTimePresent: 0,
          latePresent: 0,
          totalPresent: 0,
          absentDays: 0,
          totalLeaves: 0,
          leavesGranted: 0,
        });
      }
      const item = map.get(key)!;
      const share = dayShare(r);
      item.totalPresent += share.present;
      item.absentDays = (item.absentDays || 0) + share.absent;
      if (r.status === 'ON_TIME') item.onTimePresent++;
      else if (r.status === 'LATE_ENTRY') item.latePresent++;
      else if (r.status === 'ON_LEAVE') {
        item.totalLeaves++;
        item.leavesGranted++;
      }
    }
    finalSummaries = Array.from(map.values()).sort((a, b) =>
      a.full_name.localeCompare(b.full_name),
    );
  }

  const rowsPerPage = 22;
  const numPages = Math.max(1, Math.ceil(finalSummaries.length / rowsPerPage));

  // Compute Grand Totals across all employees
  const grandTotals = finalSummaries.reduce(
    (acc, curr) => ({
      onTime: acc.onTime + curr.onTimePresent,
      late: acc.late + curr.latePresent,
      totalPresent: acc.totalPresent + curr.totalPresent,
      absentDays: acc.absentDays + (curr.absentDays || 0),
      totalLeaves: acc.totalLeaves + curr.totalLeaves,
      leavesGranted: acc.leavesGranted + curr.leavesGranted,
    }),
    { onTime: 0, late: 0, totalPresent: 0, absentDays: 0, totalLeaves: 0, leavesGranted: 0 },
  );

  for (let p = 0; p < numPages; p++) {
    const pageRecords = finalSummaries.slice(p * rowsPerPage, (p + 1) * rowsPerPage);
    const isLastPage = p === numPages - 1;
    let stream = '';

    const text = (
      x: number,
      y: number,
      str: string,
      font = '/F1',
      size = 8.5,
      r = 0.1,
      g = 0.1,
      b = 0.1,
    ) => {
      const clean = sanitizeText(str);
      stream += `BT ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg ${font} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${clean}) Tj ET\n`;
    };

    const rect = (
      x: number,
      y: number,
      w: number,
      h: number,
      r: number,
      g: number,
      b: number,
      fill = true,
    ) => {
      stream += `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} ${fill ? 'rg' : 'RG'} ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${fill ? 'f' : 'S'}\n`;
    };

    // Without a logo the name takes its place. Helvetica Bold is about 0.6 of its size wide.
    const nameSize = (size: number) => ({
      width: company.name.length * size * 0.6,
      height: size,
    });

    // Top strip in the brand's highlight
    rect(0, pageHeight - 6, pageWidth, 6, gold, goldGreen, goldBlue, true);

    let curY = pageHeight - 34;
    if (p === 0) {
      // 1. The company's logo
      const { width: logoW, height: logoH } = logo ? fitLogo(logo, 135, 19.6) : nameSize(12);
      if (logo)
        stream += `q\n${logoW.toFixed(2)} 0 0 ${logoH.toFixed(2)} ${margin.toFixed(2)} ${(curY - logoH + 2).toFixed(2)} cm\n/Logo Do\nQ\n`;
      else text(margin, curY - 11, company.name, '/F2', 12, 0.067, 0.067, 0.067);

      // 2. Company & Document Title Block
      text(
        margin + logoW + 14,
        curY - 11,
        '| WORKFORCE ATTENDANCE & LEAVE SUMMARY',
        '/F2',
        10.5,
        0.067,
        0.067,
        0.067,
      );
      curY -= 26;
      text(
        margin,
        curY,
        `${company.reportName}   |   Reporting Period: ${dateRangeStr}   |   Generated: ${data.generatedAt} ${zoneLabel()}`,
        '/F1',
        7.5,
        0.45,
        0.45,
        0.45,
      );
      curY -= 12;

      // 6-Column Executive KPI Summary Grid Box
      rect(margin, curY - 44, contentWidth, 46, 0.965, 0.965, 0.97, true);
      rect(margin, curY - 44, contentWidth, 46, gold, goldGreen, goldBlue, false);

      const kpiW = contentWidth / 6;
      const kpis = [
        ['ACTIVE STAFF', finalSummaries.length],
        ['TOTAL PRESENT', grandTotals.totalPresent || data.summary.attended || 0],
        ['ON TIME', grandTotals.onTime || data.summary.onTime || 0],
        ['LATE ENTRIES', grandTotals.late || data.summary.late || 0],
        ['ABSENT DAYS', grandTotals.absentDays || data.summary.absent || 0],
        [
          'LEAVES GRANTED',
          grandTotals.leavesGranted ??
            (data.summary.approvedLeaveDays || data.summary.onLeave || 0),
        ],
      ];

      kpis.forEach(([label, val], idx) => {
        text(margin + idx * kpiW + 8, curY - 14, String(label), '/F2', 7, 0.45, 0.45, 0.45);
        text(margin + idx * kpiW + 8, curY - 34, String(val), '/F2', 13.5, 0.067, 0.067, 0.067);
      });
      curY -= 58;
    } else {
      // Subsequent Pages Header with compact logo
      const { width: logoW, height: logoH } = logo ? fitLogo(logo, 85, 12.4) : nameSize(9);
      if (logo)
        stream += `q\n${logoW.toFixed(2)} 0 0 ${logoH.toFixed(2)} ${margin.toFixed(2)} ${(curY - logoH + 2).toFixed(2)} cm\n/Logo Do\nQ\n`;
      else text(margin, curY - 8, company.name, '/F2', 9, 0.067, 0.067, 0.067);
      text(
        margin + logoW + 8,
        curY - 8,
        '| WORKFORCE ATTENDANCE & LEAVE SUMMARY',
        '/F2',
        8.5,
        0.067,
        0.067,
        0.067,
      );
      text(pageWidth - margin - 100, curY - 8, dateRangeStr, '/F1', 8, 0.45, 0.45, 0.45);
      curY -= 20;
    }

    // Table Header Bar (Deep Obsidian Charcoal)
    rect(margin, curY - 20, contentWidth, 22, 0.067, 0.067, 0.067, true);
    let colX = margin + 6;
    cols.forEach((c) => {
      text(colX, curY - 14, c.name, '/F2', 7.5, gold, goldGreen, goldBlue);
      colX += c.w;
    });
    curY -= 22;

    // Table Rows
    if (pageRecords.length === 0) {
      rect(margin, curY - 22, contentWidth, 24, 0.98, 0.98, 0.98, true);
      text(
        margin + 20,
        curY - 15,
        'No workforce records found in the selected reporting range.',
        '/F1',
        8.5,
        0.4,
        0.4,
        0.4,
      );
      curY -= 24;
    } else {
      pageRecords.forEach((r, idx) => {
        const rowHeight = 22;
        const isAlt = idx % 2 === 1;
        if (isAlt) {
          rect(margin, curY - rowHeight + 4, contentWidth, rowHeight, 0.965, 0.965, 0.975, true);
        }
        rect(margin, curY - rowHeight + 4, contentWidth, rowHeight, 0.88, 0.88, 0.9, false);

        colX = margin + 6;

        // 1. Employee Name
        text(colX, curY - 12, r.full_name || '-', '/F2', 8.5, 0.1, 0.1, 0.1);
        colX += cols[0].w;

        // 2. Code
        text(colX, curY - 12, r.employee_code || '-', '/F1', 8, 0.35, 0.35, 0.35);
        colX += cols[1].w;

        // 3. On-time Present
        text(colX + 14, curY - 12, String(r.onTimePresent), '/F2', 8.5, 0.251, 0.408, 0.294); // brand green, darkened
        colX += cols[2].w;

        // 4. Late Present
        text(
          colX + 12,
          curY - 12,
          String(r.latePresent),
          '/F2',
          8.5,
          r.latePresent > 0 ? 0.576 : 0.4,
          0.2,
          0.1,
        ); // Warm Rose
        colX += cols[3].w;

        // 5. Total Present
        text(colX + 16, curY - 12, String(r.totalPresent), '/F2', 9, 0.05, 0.05, 0.05); // Bold Obsidian
        colX += cols[4].w;

        // 6. Absent Days
        const absVal = r.absentDays || 0;
        text(
          colX + 14,
          curY - 12,
          String(absVal),
          '/F2',
          8.5,
          absVal > 0 ? 0.82 : 0.4,
          absVal > 0 ? 0.15 : 0.4,
          absVal > 0 ? 0.15 : 0.4,
        ); // Crimson if absent
        colX += cols[5].w;

        // 7. Total Leaves Requested
        text(colX + 16, curY - 12, String(r.totalLeaves), '/F1', 8.5, 0.35, 0.35, 0.35);
        colX += cols[6].w;

        // 8. Leaves Granted
        text(
          colX + 18,
          curY - 12,
          String(r.leavesGranted),
          '/F2',
          8.5,
          r.leavesGranted > 0 ? 0.424 : 0.35,
          r.leavesGranted > 0 ? 0.345 : 0.35,
          r.leavesGranted > 0 ? 0.184 : 0.35,
        ); // Brand brown / grey
        colX += cols[7].w;

        // 9. Attendance Rate
        const rateStr = r.attendanceRate !== undefined ? `${r.attendanceRate}%` : '-';
        text(colX + 18, curY - 12, rateStr, '/F2', 8, 0.2, 0.2, 0.2);

        curY -= rowHeight;
      });

      // Add Company Totals Row on the Last Page
      if (isLastPage) {
        const totalsHeight = 24;
        rect(margin, curY - totalsHeight + 4, contentWidth, totalsHeight, 0.93, 0.93, 0.94, true);
        rect(
          margin,
          curY - totalsHeight + 4,
          contentWidth,
          totalsHeight,
          gold,
          goldGreen,
          goldBlue,
          false,
        );

        colX = margin + 6;
        text(
          colX,
          curY - 13,
          `TOTALS (${finalSummaries.length} EMPLOYEES)`,
          '/F2',
          8.5,
          0.067,
          0.067,
          0.067,
        );
        colX += cols[0].w;

        text(colX, curY - 13, '-', '/F1', 8, 0.5, 0.5, 0.5);
        colX += cols[1].w;

        text(colX + 14, curY - 13, String(grandTotals.onTime), '/F2', 8.5, 0.251, 0.408, 0.294);
        colX += cols[2].w;

        text(colX + 12, curY - 13, String(grandTotals.late), '/F2', 8.5, 0.576, 0.075, 0.078);
        colX += cols[3].w;

        text(colX + 16, curY - 13, String(grandTotals.totalPresent), '/F2', 9, 0.067, 0.067, 0.067);
        colX += cols[4].w;

        text(
          colX + 14,
          curY - 13,
          String(grandTotals.absentDays),
          '/F2',
          8.5,
          grandTotals.absentDays > 0 ? 0.82 : 0.4,
          0.15,
          0.15,
        );
        colX += cols[5].w;

        text(colX + 16, curY - 13, String(grandTotals.totalLeaves), '/F2', 8.5, 0.3, 0.3, 0.3);
        colX += cols[6].w;

        text(
          colX + 18,
          curY - 13,
          String(grandTotals.leavesGranted),
          '/F2',
          8.5,
          0.424,
          0.345,
          0.184,
        );
        colX += cols[7].w;

        const totalWork = grandTotals.totalPresent + grandTotals.absentDays;
        const overallRate =
          totalWork > 0 ? Math.round((grandTotals.totalPresent / totalWork) * 100) : 100;
        text(colX + 18, curY - 13, `${overallRate}%`, '/F2', 8.5, 0.067, 0.067, 0.067);

        curY -= totalsHeight;
        const waiting = data.summary.awaitingHr || 0;
        if (waiting > 0)
          text(
            margin,
            curY - 12,
            `${waiting} late arrival${waiting === 1 ? ' is' : 's are'} still waiting for an HR decision and counted as present.`,
            '/F2',
            8.5,
            0.576,
            0.075,
            0.078,
          );
      }
    }

    // Page Footer
    const footerY = 22;
    rect(margin, footerY + 12, contentWidth, 0.5, 0.85, 0.85, 0.85, false);
    text(
      margin,
      footerY,
      `${company.name} HRMS | Confidential Workforce Attendance & Leave Summary`,
      '/F1',
      7.5,
      0.5,
      0.5,
      0.5,
    );
    text(
      pageWidth - margin - 55,
      footerY,
      `Page ${p + 1} of ${numPages}`,
      '/F2',
      7.5,
      0.5,
      0.5,
      0.5,
    );

    pages.push(stream);
  }

  // Construct Binary PDF Document with the company's logo XObject
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let curOffset = 0;

  const appendStr = (str: string) => {
    const encoded = new TextEncoder().encode(str);
    parts.push(encoded);
    curOffset += encoded.length;
  };

  const appendBytes = (bytes: Uint8Array) => {
    parts.push(bytes);
    curOffset += bytes.length;
  };

  const addObj = (objContent: string) => {
    offsets.push(curOffset);
    appendStr(objContent + '\n');
  };

  appendStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  // Object 1: Catalog
  addObj('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj');

  // Object 2: Pages
  const pageObjIds = pages.map((_, i) => 5 + i * 2);
  const kidsStr = pageObjIds.map((id) => `${id} 0 R`).join(' ');
  addObj(`2 0 obj\n<< /Type /Pages /Kids [ ${kidsStr} ] /Count ${pages.length} >>\nendobj`);

  // Object 3: Standard Fonts
  addObj(
    '3 0 obj\n<< /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> /F2 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> >>\nendobj',
  );

  // Object 4: the logo, or nothing
  offsets.push(curOffset);
  if (logo) {
    appendStr(
      `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /ColorSpace ${logo.grey ? '/DeviceGray' : '/DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${logo.bytes.length} >>\nstream\n`,
    );
    appendBytes(logo.bytes);
    appendStr('\nendstream\nendobj\n');
  } else appendStr('4 0 obj\nnull\nendobj\n');

  // Page Objects and Content Streams
  pages.forEach((streamData, idx) => {
    const pageId = 5 + idx * 2;
    const streamId = 6 + idx * 2;
    const streamEncoded = new TextEncoder().encode(streamData);

    addObj(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [ 0 0 595.28 841.89 ] /Resources << /Font 3 0 R${logo ? ' /XObject << /Logo 4 0 R >>' : ''} >> /Contents ${streamId} 0 R >>\nendobj`,
    );

    offsets.push(curOffset);
    appendStr(`${streamId} 0 obj\n<< /Length ${streamEncoded.length} >>\nstream\n`);
    appendBytes(streamEncoded);
    appendStr('\nendstream\nendobj\n');
  });

  // Cross-reference Table
  const startxref = curOffset;
  appendStr(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
  offsets.forEach((off) => {
    appendStr(String(off).padStart(10, '0') + ' 00000 n \n');
  });
  appendStr(
    `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${startxref}\n%%EOF\n`,
  );

  return new Blob(parts, { type: 'application/pdf' });
}

export async function loadLogo(patience = 5000): Promise<ReportLogo | null> {
  try {
    const response = await fetch('/brand/report.jpg', {
      signal: AbortSignal.timeout(patience),
    });
    return response.ok ? readLogo(new Uint8Array(await response.arrayBuffer())) : null;
  } catch {
    return null; // The report matters more than its logo.
  }
}

export async function downloadPdfReport(data: PdfReportData, filename?: string): Promise<void> {
  const blob = generatePdfBlob(data, await loadLogo());
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || `${company.key}-attendance-summary-${data.from}-${data.to}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
