'use client';

import { useMemo, useState } from 'react';
import { usePlannerStore } from '@/store/plannerStore';
import { buildPartsList } from '@/lib/partsList';
import {
  NO_SUPPLIER,
  buildOrder,
  emptyOrderDetails,
  orderFileName,
  orderToCsv,
  readOrderDetails,
  writeOrderDetails,
  type OrderDetails,
  type OrderHead,
} from '@/lib/order';
import { activePriceList, eur, usePriceList } from '@/lib/prices';
import { activeVariantName } from '@/lib/variants';
import { approvedWhen } from '@/lib/approvalStatus';
import { downloadText } from '@/lib/io';
import { CONTACT, today } from '@/lib/pdf/style';
import { useApprovalStatus } from '../cloud/Approval';
import { Dialog, ErrorText, FieldLabel } from '../ui/Dialog';
import { Button } from '../ui/Button';

const input = 'w-full border border-wall-300 bg-white/60 px-2 py-1.5 text-[13px] text-ink-900 outline-none focus:border-ink-900';

/**
 * The order for a supplier, from the parts list as it stands: who it goes
 * to, where and when the goods are wanted, and the lines — as a sheet (PDF)
 * to send and as a spreadsheet (CSV) to work on.
 */
export function OrderDialog({ onClose }: { onClose: () => void }) {
  const project = usePlannerStore((s) => s.project);
  const priceVersion = usePriceList((s) => s.version);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const order = useMemo(() => buildOrder(buildPartsList(project.inventory)), [project.inventory, priceVersion]);
  const [supplier, setSupplier] = useState(order.suppliers[0]?.supplier ?? NO_SUPPLIER);
  const current = order.suppliers.find((s) => s.supplier === supplier) ?? order.suppliers[0] ?? null;
  const named = (s: string) => (s === NO_SUPPLIER ? '' : s);

  const [details, setDetails] = useState<OrderDetails>(() =>
    readOrderDetails(project.id, { ...emptyOrderDetails(CONTACT), to: named(supplier) }),
  );
  const [prices, setPrices] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<OrderDetails>) => setDetails((d) => ({ ...d, ...patch }));

  // The order follows the plan as it is now; it says how that plan stands.
  const status = useApprovalStatus();
  const approval =
    status?.approval && status.status === 'approved'
      ? `Approved by ${status.approval.approved_by}, ${approvedWhen(status.approval.approved_at)} (version ${status.approval.version})`
      : status?.approval
        ? `Changed since it was approved by ${status.approval.approved_by}, ${approvedWhen(status.approval.approved_at)}`
        : status
          ? 'Not approved'
          : '';

  const variant = activeVariantName(project);
  const priceList = activePriceList();
  const head = (): OrderHead => ({
    plan: `${project.name || 'Plan'}${variant ? ` · ${variant}` : ''}`,
    date: today(),
    approval,
    priceList: `${priceList.name} (${priceList.date})`,
    details,
  });
  const keep = () => writeOrderDetails(project.id, details);
  const close = () => {
    keep();
    onClose();
  };

  const pdf = async () => {
    if (!current) return;
    setError(null);
    setBusy(true);
    keep();
    try {
      const { downloadOrderPdf } = await import('@/lib/pdf/orderPdf');
      await downloadOrderPdf(current, head(), { prices, leftOut: order.leftOut });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The order could not be made.');
    }
    setBusy(false);
  };
  const csv = () => {
    if (!current) return;
    keep();
    const h = head();
    downloadText(orderFileName(h.plan, current.supplier, 'csv'), orderToCsv(current, h, { prices }), 'text/csv;charset=utf-8');
  };

  if (!current) {
    return (
      <Dialog title="Order for the supplier" onClose={onClose} width={520}>
        <p className="text-[13px] leading-relaxed text-ink-700">
          There is nothing to order yet: place fixtures from the library first.
        </p>
      </Dialog>
    );
  }

  return (
    <Dialog title="Order for the supplier" onClose={close} width={560}>
      <div className="flex flex-col gap-4" data-testid="order-dialog">
        <p className="text-[12px] leading-relaxed text-ink-700">
          The order follows the parts list as it stands now: every catalogue item with its item number, SKU, size and
          quantity. What you fill in here is remembered for this plan in this browser; it is not part of the plan.
        </p>

        {approval && (
          <p
            className={`rounded-[2px] border px-3 py-2 text-[12px] leading-relaxed ${
              status?.status === 'approved' ? 'border-wall-200 bg-wall-100 text-ink-700' : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
            data-testid="order-approval"
          >
            {status?.status === 'approved'
              ? `${approval}. The order says so.`
              : status?.approval
                ? `${approval}. The order follows the plan as it is now, and says that it has changed.`
                : 'This plan is not approved yet. The order says so.'}
          </p>
        )}

        {order.suppliers.length > 1 && (
          <label className="flex flex-col gap-1">
            <FieldLabel>Lines from</FieldLabel>
            <select
              aria-label="Lines from"
              value={current.supplier}
              onChange={(e) => {
                const next = e.target.value;
                // The name follows, unless another was typed in.
                if (details.to === named(current.supplier)) set({ to: named(next) });
                setSupplier(next);
              }}
              className={input}
            >
              {order.suppliers.map((s) => (
                <option key={s.supplier} value={s.supplier}>
                  {s.supplier} · {s.lines.length} line{s.lines.length === 1 ? '' : 's'}, {s.units} unit{s.units === 1 ? '' : 's'}
                </option>
              ))}
            </select>
            <span className="text-[11px] text-ink-500">One order per supplier: the price list says who delivers what.</span>
          </label>
        )}

        <div className="grid grid-cols-2 gap-3 max-[560px]:grid-cols-1">
          <label className="flex flex-col gap-1">
            <FieldLabel>To</FieldLabel>
            <input aria-label="To" className={input} value={details.to} placeholder="The supplier" onChange={(e) => set({ to: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            <FieldLabel>Order reference</FieldLabel>
            <input aria-label="Order reference" className={input} value={details.reference} placeholder="E.g. your order number" onChange={(e) => set({ reference: e.target.value })} />
          </label>
          <label className="col-span-2 flex flex-col gap-1 max-[560px]:col-span-1">
            <FieldLabel>Deliver to</FieldLabel>
            <textarea aria-label="Deliver to" rows={3} className={`${input} resize-y`} value={details.deliverTo} placeholder={'Shop name\nStreet and number\nPostcode, town, country'} onChange={(e) => set({ deliverTo: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            <FieldLabel>Wanted</FieldLabel>
            <input aria-label="Wanted" className={input} value={details.wanted} placeholder="A date or a week" onChange={(e) => set({ wanted: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            <FieldLabel>Contact</FieldLabel>
            <input aria-label="Contact" className={input} value={details.contact} placeholder="Who the supplier can ask" onChange={(e) => set({ contact: e.target.value })} />
          </label>
          <label className="col-span-2 flex flex-col gap-1 max-[560px]:col-span-1">
            <FieldLabel>Note</FieldLabel>
            <textarea aria-label="Note" rows={2} className={`${input} resize-y`} value={details.note} onChange={(e) => set({ note: e.target.value })} />
          </label>
        </div>

        <label className="flex items-start gap-2 text-[13px] text-ink-900">
          <input type="checkbox" className="mt-[3px]" checked={prices} onChange={(e) => setPrices(e.target.checked)} />
          <span>
            With prices
            <span className="block text-[11px] text-ink-500">
              From the {priceList.name} ({priceList.date}), in euro.
            </span>
          </span>
        </label>

        <div className="rounded-[2px] border border-wall-200 bg-wall-100 px-3 py-2 text-[12px] leading-relaxed text-ink-700" data-testid="order-summary">
          <b className="font-medium text-ink-900">
            {current.lines.length} line{current.lines.length === 1 ? '' : 's'} · {current.units} unit{current.units === 1 ? '' : 's'}
            {prices && ` · ${eur(Math.round(current.priceEur * 100) / 100)}`}
          </b>
          {prices && current.unitsWithoutPrice > 0 && (
            <span className="block">
              {current.unitsWithoutPrice} unit{current.unitsWithoutPrice === 1 ? ' has' : 's have'} no price in the price list and{' '}
              {current.unitsWithoutPrice === 1 ? 'is' : 'are'} not in the total.
            </span>
          )}
          {order.leftOut.length > 0 && (
            <span className="block" data-testid="order-left-out">
              Not in the order, as {order.leftOut.length === 1 ? 'it is' : 'they are'} not in the catalogue:{' '}
              {order.leftOut.map((x) => `${x.quantity} × ${x.name}`).join(', ')}.
            </span>
          )}
        </div>

        {error && <ErrorText>{error}</ErrorText>}

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="subtle" onClick={csv} disabled={busy}>
            Spreadsheet (CSV)
          </Button>
          <Button variant="primary" onClick={pdf} disabled={busy}>
            {busy ? 'Making the order…' : 'Order sheet (PDF)'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
