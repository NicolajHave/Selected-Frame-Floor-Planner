import { test, expect } from '@playwright/test';
import { NO_SUPPLIER, buildOrder, emptyOrderDetails, orderFileName, orderToCsv, type OrderHead } from '@/lib/order';
import { buildPartsList } from '@/lib/partsList';
import type { InventoryItem } from '@/model/objects';
import type { Mm, Radians } from '@/model/units';

const item = (id: string, assetRef: string | undefined, name = id): InventoryItem => ({
  id,
  type: 'inventory',
  name,
  assetRef,
  position: { x: 0 as Mm, y: 0 as Mm },
  size: { width: 1000 as Mm, depth: 500 as Mm, height: 1500 as Mm },
  rotation: 0 as Radians,
});

const plan = [
  item('t', '105-17-007'), // Iconic Table
  item('r1', '105-06-001'),
  item('r2', '105-06-001'),
  item('f', '112-18-001'), // a mannequin: the price list names no supplier
  item('box', undefined, 'Cash desk'), // a placeholder, not in the catalogue
];

test('one order per supplier, from the parts list; what is not in the catalogue is left out and named', () => {
  const order = buildOrder(buildPartsList(plan));
  expect(order.suppliers.map((s) => s.supplier)).toEqual(['&elements', NO_SUPPLIER]);
  const main = order.suppliers[0]!;
  expect(main.lines.map((l) => [l.pos, l.itemNumber, l.quantity])).toEqual([
    [1, '105-06-001', 2],
    [2, '105-17-007', 1],
  ]);
  expect(main.units).toBe(3);
  // Every line has its price, and the total is their sum.
  expect(main.unitsWithoutPrice).toBe(0);
  expect(main.priceEur).toBeCloseTo(main.lines.reduce((n, l) => n + l.unitPriceEur! * l.quantity, 0), 6);
  expect(main.priceEur).toBeGreaterThan(0);
  // The SKU is the price list's, with its revision.
  expect(main.lines[0]!.sku).toMatch(/^105-06-001/);

  const mannequins = order.suppliers[1]!;
  expect(mannequins.lines.map((l) => l.name)).toEqual(['Long Torso Female']);
  expect(mannequins.lines[0]!.sku).toBe('112_99_040');
  expect(order.leftOut).toEqual([{ name: 'Cash desk', quantity: 1 }]);

  expect(buildOrder(buildPartsList([]))).toEqual({ suppliers: [], leftOut: [] });
});

test('the order as a spreadsheet: the head, then a row a line, in Excel\'s Danish form', () => {
  const order = buildOrder(buildPartsList(plan)).suppliers[0]!;
  const head: OrderHead = {
    plan: 'Shop Aarhus · Layout B',
    date: '1.12.2026',
    approval: 'Approved by Anna Berg, 27 Nov 2026, 09:20 (version 4)',
    priceList: 'Test list (2026-02-16)',
    details: { ...emptyOrderDetails('sis@example.com'), reference: 'PO 4711', deliverTo: 'Shop Aarhus\nStrøget 1; 2. sal\n8000 Aarhus C', wanted: 'Week 6' },
  };
  const csv = orderToCsv(order, head, { prices: true });
  expect(csv.startsWith('﻿')).toBe(true);
  const rows = csv.slice(1).split('\r\n');
  expect(rows[0]).toBe('Order;PO 4711');
  // No name typed in: the supplier's own.
  expect(rows[1]).toBe('To;&elements');
  expect(csv).toContain('Approval;Approved by Anna Berg, 27 Nov 2026, 09:20 (version 4)');
  // An address of several lines, with a semicolon in it, stays one cell.
  expect(csv).toContain('Deliver to;"Shop Aarhus\nStrøget 1; 2. sal\n8000 Aarhus C"');
  expect(csv).toContain('Prices;EUR, Test list (2026-02-16)');
  const table = rows.slice(rows.indexOf('') + 1);
  expect(table[0]).toBe('Pos;Item number;SKU;Name;Qty;Width (mm);Depth (mm);Height (mm);Unit weight (kg);Unit price (EUR);Total (EUR)');
  expect(table[1]!.split(';').slice(0, 5)).toEqual(['1', '105-06-001', order.lines[0]!.sku, order.lines[0]!.name, '2']);
  // Money with a decimal comma and two decimals.
  expect(table[1]!.split(';').at(-1)).toMatch(/^\d+,\d\d$/);
  expect(rows.at(-2)!.split(';')[3]).toBe('Total');
  expect(rows.at(-2)!.split(';').at(-1)).toBe(order.priceEur.toFixed(2).replace('.', ','));

  // Without prices there are no price columns and no word of the price list.
  const bare = orderToCsv(order, { ...head, approval: '' }, { prices: false });
  expect(bare).not.toContain('EUR');
  expect(bare).not.toContain('Approval');
  expect(bare).toContain('Pos;Item number;SKU;Name;Qty;Width (mm);Depth (mm);Height (mm);Unit weight (kg)\r\n');
});

test('an order\'s file is named after the plan and who it is for', () => {
  expect(orderFileName('Shop Aarhus · Layout B', '&elements', 'pdf')).toBe('shop-aarhus-layout-b-order-andelements.pdf');
  expect(orderFileName('  ', NO_SUPPLIER, 'csv')).toBe('plan-order.csv');
});
