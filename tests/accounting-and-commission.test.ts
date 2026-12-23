import { describe, it, expect } from 'vitest';
import { calculateInvoiceTotals, deriveInvoiceStatus } from '../api/_lib/accounting';
import { calculateCommission } from '../api/_lib/commission';

describe('Invoice Accounting Engine', () => {
  it('calculates intra-state CGST + SGST accurately with discount', () => {
    const res = calculateInvoiceTotals({
      items: [
        { description: 'Modular Kitchen', quantity: 1, unit_price: 200000 },
        { description: 'Tall Unit', quantity: 2, unit_price: 25000 }
      ],
      discount_amount: 10000,
      gst_treatment: 'intra_state_cgst_sgst',
      tax_rate: 18
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.totals.subtotal).toBe(250000);
      expect(res.totals.taxable_value).toBe(240000);
      expect(res.totals.cgst_amount).toBe(21600);
      expect(res.totals.sgst_amount).toBe(21600);
      expect(res.totals.igst_amount).toBe(0);
      expect(res.totals.tax_amount).toBe(43200);
      expect(res.totals.total_amount).toBe(283200);
    }
  });

  it('calculates inter-state IGST and rejects invalid tax rates or excess discounts', () => {
    const igst = calculateInvoiceTotals({
      items: [{ description: 'Wardrobe', quantity: 1, unit_price: 100000 }],
      gst_treatment: 'inter_state_igst',
      tax_rate: 18
    });
    expect(igst.ok).toBe(true);
    if (igst.ok) {
      expect(igst.totals.igst_amount).toBe(18000);
      expect(igst.totals.total_amount).toBe(118000);
    }

    const badTax = calculateInvoiceTotals({
      items: [{ description: 'Wardrobe', quantity: 1, unit_price: 100000 }],
      gst_treatment: 'inter_state_igst',
      tax_rate: 45
    });
    expect(badTax.ok).toBe(false);

    const badDiscount = calculateInvoiceTotals({
      items: [{ description: 'Wardrobe', quantity: 1, unit_price: 50000 }],
      discount_amount: 60000
    });
    expect(badDiscount.ok).toBe(false);
  });

  it('derives invoice status for unpaid, partial, paid, overdue, and cancelled', () => {
    expect(deriveInvoiceStatus({ total_amount: 100000, paid_amount: 0, due_date: '2099-01-01', todayStr: '2026-12-23' })).toBe('unpaid');
    expect(deriveInvoiceStatus({ total_amount: 100000, paid_amount: 40000, due_date: '2099-01-01', todayStr: '2026-12-23' })).toBe('partial');
    expect(deriveInvoiceStatus({ total_amount: 100000, paid_amount: 100000, due_date: '2026-01-01', todayStr: '2026-12-23' })).toBe('paid');
    expect(deriveInvoiceStatus({ total_amount: 100000, paid_amount: 40000, due_date: '2026-12-01', todayStr: '2026-12-23' })).toBe('overdue');
    expect(deriveInvoiceStatus({ total_amount: 100000, paid_amount: 0, due_date: '2026-12-01', current_status: 'cancelled' })).toBe('cancelled');
  });
});

describe('Commission Engine', () => {
  it('supports fixed, percentage of sale, and percentage of profit rules', () => {
    const fixed = calculateCommission({
      commission_type: 'fixed',
      commission_value: 2000,
      sale_value: 200000
    });
    expect(fixed.ok && fixed.result.final_amount).toBe(2000);

    const pctSale = calculateCommission({
      commission_type: 'percent_sale',
      commission_value: 2,
      sale_value: 200000
    });
    expect(pctSale.ok && pctSale.result.final_amount).toBe(4000);

    const pctProfit = calculateCommission({
      commission_type: 'percent_profit',
      commission_value: 5,
      sale_value: 200000,
      eligible_cost_breakdown: [
        { category: 'Raw Materials', amount: 120000 },
        { category: 'Labour', amount: 40000 }
      ]
    });
    expect(pctProfit.ok).toBe(true);
    if (pctProfit.ok) {
      expect(pctProfit.result.eligible_cost).toBe(160000);
      expect(pctProfit.result.eligible_profit).toBe(40000);
      expect(pctProfit.result.calculated_amount).toBe(2000);
      expect(pctProfit.result.final_amount).toBe(2000);
    }
  });

  it('rejects invalid commission configuration', () => {
    const badPct = calculateCommission({
      commission_type: 'percent_sale',
      commission_value: 120,
      sale_value: 100000
    });
    expect(badPct.ok).toBe(false);

    const negCost = calculateCommission({
      commission_type: 'percent_profit',
      commission_value: 5,
      sale_value: 100000,
      eligible_cost: -500
    });
    expect(negCost.ok).toBe(false);
  });
});
