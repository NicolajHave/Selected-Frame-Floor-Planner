import type { PartsList, PartsListRow } from './partsList';

/**
 * An order for a supplier, made from the plan's parts list: the catalogue
 * items one supplier delivers, with item numbers, SKUs, quantities and —
 * when wanted — the prices of the price list in use.
 *
 * What the planner fills in for it (the reference, where it goes, when) is
 * kept in this browser beside the plan, not in the plan: filling in an
 * order must not count as a change to a plan that has just been approved.
 */
export interface OrderDetails {
  /** Who the order goes to; starts as the supplier named in the price list. */
  to: string;
  /** The order's own number or reference. */
  reference: string;
  /** The address the goods go to, as written (lines kept). */
  deliverTo: string;
  /** When they are wanted: a date or a week, as written. */
  wanted: string;
  /** Who the supplier can ask. */
  contact: string;
  note: string;
}

export const emptyOrderDetails = (contact = ''): OrderDetails => ({ to: '', reference: '', deliverTo: '', wanted: '', contact, note: '' });

/**
 * What an order is called when the price list names no supplier for anything
 * on it. Where it names one for the rest, what it names none for (the
 * mannequins, anything without a price yet) is ordered with the rest.
 */
export const NO_SUPPLIER = 'No supplier named';

export interface OrderLine {
  pos: number;
  itemNumber: string;
  /** SKU with revision, as the supplier's price list has it. */
  sku: string;
  name: string;
  quantity: number;
  /** Size of one unit, mm. */
  width: number;
  depth: number;
  height: number;
  unitWeightKg?: number;
  unitPriceEur?: number;
  totalPriceEur?: number;
}

export interface SupplierOrder {
  supplier: string;
  lines: OrderLine[];
  units: number;
  /** Sum over the lines with a known weight. */
  weightKg: number;
  unitsWithoutWeight: number;
  /** Sum over the lines with a price. */
  priceEur: number;
  unitsWithoutPrice: number;
}

export interface Order {
  /**
   * One order per supplier the price list names, the one with most units
   * first. What it names no supplier for goes on that first, main order: the
   * mannequins are ordered with the fixtures.
   */
  suppliers: SupplierOrder[];
  /** What is on the plan but cannot be ordered: placeholders that are not in the catalogue. */
  leftOut: { name: string; quantity: number }[];
}

function line(r: PartsListRow, pos: number): OrderLine {
  return {
    pos,
    itemNumber: r.itemNumber,
    sku: r.sku ?? r.itemNumber,
    name: r.name,
    quantity: r.quantity,
    width: r.width,
    depth: r.depth,
    height: r.height,
    unitWeightKg: r.unitWeightKg,
    unitPriceEur: r.unitPriceEur,
    totalPriceEur: r.totalPriceEur,
  };
}

/** Splits the parts list into one order per supplier; what has no supplier named goes with the main one. */
export function buildOrder(parts: PartsList): Order {
  const leftOut: Order['leftOut'] = [];
  const ordered = parts.rows.filter((r) => {
    if (!r.catalog) leftOut.push({ name: r.name, quantity: r.quantity });
    return r.catalog;
  });
  // The main order: the named supplier with most units (the first named on a tie).
  const units = new Map<string, number>();
  for (const r of ordered) {
    const named = r.supplier?.trim();
    if (named) units.set(named, (units.get(named) ?? 0) + r.quantity);
  }
  const main = [...units].sort((a, b) => b[1] - a[1])[0]?.[0] ?? NO_SUPPLIER;
  const bySupplier = new Map<string, PartsListRow[]>();
  for (const r of ordered) {
    const key = r.supplier?.trim() || main;
    const rows = bySupplier.get(key);
    if (rows) rows.push(r);
    else bySupplier.set(key, [r]);
  }
  const suppliers = [...bySupplier].map(([supplier, rows]): SupplierOrder => {
    const lines = rows.map((r, i) => line(r, i + 1));
    return {
      supplier,
      lines,
      units: lines.reduce((n, l) => n + l.quantity, 0),
      weightKg: lines.reduce((n, l) => n + (l.unitWeightKg ?? 0) * l.quantity, 0),
      unitsWithoutWeight: lines.reduce((n, l) => n + (l.unitWeightKg === undefined ? l.quantity : 0), 0),
      priceEur: lines.reduce((n, l) => n + (l.totalPriceEur ?? 0), 0),
      unitsWithoutPrice: lines.reduce((n, l) => n + (l.unitPriceEur === undefined ? l.quantity : 0), 0),
    };
  });
  suppliers.sort(
    (a, b) => Number(a.supplier === NO_SUPPLIER) - Number(b.supplier === NO_SUPPLIER) || b.units - a.units || a.supplier.localeCompare(b.supplier),
  );
  return { suppliers, leftOut };
}

/** What stands at the top of an order, apart from what the planner filled in. */
export interface OrderHead {
  /** The plan's name, and the layout's where the plan has several. */
  plan: string;
  /** The day the order is made, as shown. */
  date: string;
  /** "Approved by …" for the plan as it stands, or how it stands instead. Empty when that is not known. */
  approval: string;
  /** The price list the prices are from: its name and date. */
  priceList: string;
  details: OrderDetails;
}

/** Danish-locale number: decimal comma, no thousands separator. */
const num = (n: number | undefined, digits = 1) =>
  n === undefined ? '' : String(Math.round(n * 10 ** digits) / 10 ** digits).replace('.', ',');
const money = (n: number | undefined) => (n === undefined ? '' : n.toFixed(2).replace('.', ','));
const cell = (value: string) => (/[;"\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/**
 * The order as a spreadsheet: semicolon-separated with decimal commas and a
 * UTF-8 BOM, so it opens straight into columns in Excel with Danish
 * regional settings. The head first, then one row per line.
 */
export function orderToCsv(order: SupplierOrder, head: OrderHead, opts: { prices: boolean }): string {
  const d = head.details;
  const top: string[][] = [
    ['Order', d.reference],
    ['To', d.to || (order.supplier === NO_SUPPLIER ? '' : order.supplier)],
    ['Date', head.date],
    ['Plan', head.plan],
    ...(head.approval ? [['Approval', head.approval]] : []),
    ['Deliver to', d.deliverTo],
    ['Wanted', d.wanted],
    ['Contact', d.contact],
    ...(d.note ? [['Note', d.note]] : []),
    ...(opts.prices ? [['Prices', `EUR, ${head.priceList}`]] : []),
  ];
  const header = [
    'Pos', 'Item number', 'SKU', 'Name', 'Qty', 'Width (mm)', 'Depth (mm)', 'Height (mm)', 'Unit weight (kg)',
    ...(opts.prices ? ['Unit price (EUR)', 'Total (EUR)'] : []),
  ];
  const rows = order.lines.map((l) => [
    String(l.pos), l.itemNumber, l.sku, l.name, String(l.quantity), num(l.width, 0), num(l.depth, 0), num(l.height, 0), num(l.unitWeightKg),
    ...(opts.prices ? [money(l.unitPriceEur), money(l.totalPriceEur)] : []),
  ]);
  const total = ['', '', '', 'Total', String(order.units), '', '', '', num(order.weightKg), ...(opts.prices ? ['', money(order.priceEur)] : [])];
  const lines = [...top, [], header, ...rows, [], total];
  return '﻿' + lines.map((l) => l.map(cell).join(';')).join('\r\n') + '\r\n';
}

/** A file name for the order: the plan, "order", and who it is for. */
export function orderFileName(plan: string, supplier: string, ext: 'pdf' | 'csv'): string {
  const slug = (s: string) => s.trim().toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9æøå]+/g, '-').replace(/^-+|-+$/g, '');
  const to = supplier === NO_SUPPLIER ? '' : slug(supplier);
  return `${slug(plan) || 'plan'}-order${to ? `-${to}` : ''}.${ext}`;
}

const KEY = 'sf-planner:order:';

/** What was filled in for this plan's order last time, in this browser. */
export function readOrderDetails(planId: string, fallback: OrderDetails): OrderDetails {
  try {
    const raw = localStorage.getItem(KEY + planId);
    const saved = raw ? (JSON.parse(raw) as Partial<OrderDetails>) : null;
    if (!saved || typeof saved !== 'object') return fallback;
    const text = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
    return {
      to: text(saved.to, fallback.to),
      reference: text(saved.reference, fallback.reference),
      deliverTo: text(saved.deliverTo, fallback.deliverTo),
      wanted: text(saved.wanted, fallback.wanted),
      contact: text(saved.contact, fallback.contact),
      note: text(saved.note, fallback.note),
    };
  } catch {
    return fallback;
  }
}

export function writeOrderDetails(planId: string, details: OrderDetails): void {
  try {
    localStorage.setItem(KEY + planId, JSON.stringify(details));
  } catch {
    // Not kept, then: the order is still made.
  }
}
