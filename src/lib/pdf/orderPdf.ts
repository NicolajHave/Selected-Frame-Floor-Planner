import type { jsPDF as JsPdf } from 'jspdf';
import { NO_SUPPLIER, orderFileName, type Order, type OrderHead, type SupplierOrder } from '../order';
import { fit, font, INK, MUTED, RULE, num, type Rgb } from './style';

// A4 portrait, mm
const W = 210;
const H = 297;
const M = 14;
const BOTTOM = H - M - 12;
const APPROVED: Rgb = [34, 122, 76];

const money = (n: number | undefined) => (n === undefined ? '–' : num(n, 2, true));

/**
 * The order as a sheet to send: who it is to and from, where and when the
 * goods are wanted, then a line per item with its number, SKU, size and
 * quantity, and the prices where they are wanted.
 */
export async function buildOrderPdf(
  order: SupplierOrder,
  head: OrderHead,
  opts: { prices: boolean; leftOut?: Order['leftOut'] },
): Promise<JsPdf> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const d = head.details;
  const to = d.to.trim() || (order.supplier === NO_SUPPLIER ? '' : order.supplier);

  // ---- head ----
  font(doc, 22);
  doc.text('Order', M, M + 9);
  if (d.reference.trim()) {
    font(doc, 11, 'bold');
    doc.text(fit(doc, d.reference.trim(), 90), M, M + 16);
  }
  font(doc, 13);
  doc.text('Selected Frame', W - M, M + 9, { align: 'right' });
  font(doc, 8.5, 'normal', MUTED);
  doc.text(head.date, W - M, M + 15, { align: 'right' });
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.4);
  doc.line(M, M + 20, W - M, M + 20);

  /** A small label with what belongs under it; returns the y below. */
  const block = (label: string, lines: string[], x: number, y: number, width: number, color: Rgb = INK): number => {
    font(doc, 6.5, 'normal', MUTED);
    doc.text(label.toUpperCase(), x, y, { charSpace: 0.3 });
    font(doc, 9.5, 'normal', color);
    let yy = y + 4.6;
    const wrapped = lines.flatMap((l) => (l.trim() ? (doc.splitTextToSize(l, width) as string[]) : []));
    for (const l of wrapped.length ? wrapped : ['–']) {
      doc.text(l, x, yy);
      yy += 4.4;
    }
    return yy + 2.6;
  };
  const half = (W - 2 * M - 10) / 2;
  const right = M + half + 10;
  let yl = M + 28;
  yl = block('To', [to], M, yl, half);
  yl = block('Contact', [d.contact], M, yl, half);
  yl = block('Plan', [head.plan], M, yl, half);
  if (head.approval) yl = block('Approval', [head.approval], M, yl, half, head.approval.startsWith('Approved') ? APPROVED : INK);
  let yr = M + 28;
  yr = block('Deliver to', d.deliverTo.split(/\r?\n/), right, yr, half);
  yr = block('Wanted', [d.wanted], right, yr, half);
  let y = Math.max(yl, yr) + 2;

  // ---- lines ----
  const cols = [
    { title: 'Pos', w: 9, align: 'left' as const },
    { title: 'Item number', w: 30, align: 'left' as const },
    { title: 'Description', w: 0, align: 'left' as const },
    { title: 'Qty', w: 14, align: 'right' as const },
    ...(opts.prices
      ? [
          { title: 'Unit €', w: 23, align: 'right' as const },
          { title: 'Total €', w: 25, align: 'right' as const },
        ]
      : []),
  ];
  cols[2]!.w = W - 2 * M - cols.reduce((n, c) => n + c.w, 0);
  const xs: number[] = [];
  cols.reduce((x, c) => (xs.push(x), x + c.w), M);
  const put = (i: number, text: string, yy: number) => {
    const c = cols[i]!;
    const t = fit(doc, text, c.w - 2);
    if (c.align === 'right') doc.text(t, xs[i]! + c.w, yy, { align: 'right' });
    else doc.text(t, xs[i]!, yy);
  };
  const rule = (yy: number, strong = false) => {
    doc.setDrawColor(...(strong ? INK : RULE));
    doc.setLineWidth(strong ? 0.3 : 0.15);
    doc.line(M, yy, W - M, yy);
  };
  const tableHead = () => {
    font(doc, 7, 'normal', MUTED);
    cols.forEach((c, i) => put(i, c.title.toUpperCase(), y));
    rule(y + 2, true);
    y += 7;
  };
  const room = (need: number) => {
    if (y + need <= BOTTOM) return;
    doc.addPage('a4', 'portrait');
    y = M + 8;
    tableHead();
  };
  tableHead();
  for (const l of order.lines) {
    room(10.5);
    font(doc, 9);
    put(0, String(l.pos), y);
    put(1, l.itemNumber || '–', y);
    put(2, l.name, y);
    put(3, String(l.quantity), y);
    if (opts.prices) {
      put(4, money(l.unitPriceEur), y);
      put(5, money(l.totalPriceEur), y);
    }
    font(doc, 7, 'normal', MUTED);
    const facts = [
      l.sku && l.sku !== l.itemNumber ? `SKU ${l.sku}` : '',
      `${num(l.width)} × ${num(l.depth)} × ${num(l.height)} mm`,
      l.unitWeightKg !== undefined ? `${num(l.unitWeightKg, 1)} kg` : '',
    ].filter(Boolean);
    put(2, facts.join('  ·  '), y + 3.7);
    rule(y + 5.6);
    y += 9.6;
  }
  room(9);
  font(doc, 9, 'bold');
  put(2, 'Total', y);
  put(3, String(order.units), y);
  if (opts.prices) put(5, money(order.priceEur), y);
  rule(y + 2.2, true);
  y += 8;

  // ---- what goes with the lines ----
  const para = (text: string, color: Rgb = MUTED) => {
    font(doc, 7.5, 'normal', color);
    for (const l of doc.splitTextToSize(text, W - 2 * M) as string[]) {
      room(4.2);
      doc.text(l, M, y);
      y += 3.9;
    }
    y += 1.2;
  };
  if (opts.prices) {
    para(
      `Prices in EUR from the ${head.priceList}.` +
        (order.unitsWithoutPrice ? ` ${order.unitsWithoutPrice} unit${order.unitsWithoutPrice === 1 ? ' has' : 's have'} no price and ${order.unitsWithoutPrice === 1 ? 'is' : 'are'} not in the total.` : ''),
    );
  }
  if (order.weightKg > 0) {
    para(
      `Weight about ${num(order.weightKg, 0)} kg` +
        (order.unitsWithoutWeight ? `, not counting ${order.unitsWithoutWeight} unit${order.unitsWithoutWeight === 1 ? '' : 's'} with no stated weight.` : '.'),
    );
  }
  if (opts.leftOut?.length) {
    para(`On the plan but not in this order (not in the catalogue): ${opts.leftOut.map((x) => `${x.quantity} × ${x.name}`).join(', ')}.`);
  }
  if (d.note.trim()) {
    y += 2;
    room(12);
    font(doc, 6.5, 'normal', MUTED);
    doc.text('NOTE', M, y, { charSpace: 0.3 });
    y += 4.6;
    font(doc, 9.5);
    for (const l of d.note.split(/\r?\n/).flatMap((t) => doc.splitTextToSize(t || ' ', W - 2 * M) as string[])) {
      room(4.6);
      doc.text(l, M, y);
      y += 4.4;
    }
  }

  // ---- foot of every page ----
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    font(doc, 7, 'normal', MUTED);
    doc.text(fit(doc, `From the plan “${head.plan}”, made in the Selected Frame shop planner.`, W - 2 * M - 20), M, H - M);
    doc.text(`${i}/${n}`, W - M, H - M, { align: 'right' });
  }
  return doc;
}

export async function downloadOrderPdf(order: SupplierOrder, head: OrderHead, opts: { prices: boolean; leftOut?: Order['leftOut'] }): Promise<void> {
  const doc = await buildOrderPdf(order, head, opts);
  doc.save(orderFileName(head.plan, order.supplier, 'pdf'));
}
