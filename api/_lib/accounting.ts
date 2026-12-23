import { sanitizeText, isValidDateString, toFiniteNumber } from './http.js';

export type GstTreatment = 'none' | 'intra_state_cgst_sgst' | 'inter_state_igst';
export type InvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'overdue' | 'cancelled';

export interface InvoiceLineItemInput {
  id?: string;
  description: string;
  quantity: number;
  unit_price: number;
}

export interface CalculatedLineItem {
  id: string;
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface InvoiceTotals {
  items: CalculatedLineItem[];
  subtotal: number;
  discount_amount: number;
  taxable_value: number;
  gst_treatment: GstTreatment;
  tax_rate: number;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  tax_amount: number;
  total_amount: number;
}

export function roundCurrency(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function calculateInvoiceTotals(params: {
  items: InvoiceLineItemInput[];
  discount_amount?: number;
  gst_treatment?: GstTreatment;
  tax_rate?: number;
}): { ok: true; totals: InvoiceTotals } | { ok: false; error: string } {
  if (!Array.isArray(params.items) || params.items.length === 0) {
    return { ok: false, error: 'At least one invoice line item is required.' };
  }

  const calculatedItems: CalculatedLineItem[] = [];
  let subtotal = 0;

  for (let i = 0; i < params.items.length; i++) {
    const raw = params.items[i];
    const description = sanitizeText(raw?.description, 300);
    const quantity = toFiniteNumber(raw?.quantity, -1);
    const unitPrice = toFiniteNumber(raw?.unit_price, -1);

    if (!description) {
      return { ok: false, error: `Line item ${i + 1} is missing a description.` };
    }
    if (quantity <= 0) {
      return { ok: false, error: `Line item "${description}" must have quantity > 0.` };
    }
    if (unitPrice < 0) {
      return { ok: false, error: `Line item "${description}" cannot have a negative unit price.` };
    }

    const lineTotal = roundCurrency(quantity * unitPrice);
    subtotal = roundCurrency(subtotal + lineTotal);

    calculatedItems.push({
      id: sanitizeText(raw?.id, 60) || `item_${i + 1}`,
      description,
      quantity,
      unit_price: roundCurrency(unitPrice),
      line_total: lineTotal
    });
  }

  const discount = roundCurrency(toFiniteNumber(params.discount_amount ?? 0, -1));
  if (discount < 0) {
    return { ok: false, error: 'Discount amount cannot be negative.' };
  }
  if (discount > subtotal) {
    return { ok: false, error: 'Discount amount cannot exceed subtotal.' };
  }

  const taxableValue = roundCurrency(subtotal - discount);
  const gstTreatment: GstTreatment =
    params.gst_treatment === 'intra_state_cgst_sgst' || params.gst_treatment === 'inter_state_igst'
      ? params.gst_treatment
      : 'none';

  const taxRate = gstTreatment === 'none' ? 0 : roundCurrency(toFiniteNumber(params.tax_rate ?? 0, -1));
  if (taxRate < 0 || taxRate > 28) {
    return { ok: false, error: 'Tax rate must be between 0% and 28%.' };
  }

  let cgst = 0;
  let sgst = 0;
  let igst = 0;

  if (gstTreatment === 'intra_state_cgst_sgst' && taxRate > 0) {
    const totalTax = roundCurrency((taxableValue * taxRate) / 100);
    cgst = roundCurrency(totalTax / 2);
    sgst = roundCurrency(totalTax - cgst);
  } else if (gstTreatment === 'inter_state_igst' && taxRate > 0) {
    igst = roundCurrency((taxableValue * taxRate) / 100);
  }

  const taxAmount = roundCurrency(cgst + sgst + igst);
  const totalAmount = roundCurrency(taxableValue + taxAmount);

  return {
    ok: true,
    totals: {
      items: calculatedItems,
      subtotal,
      discount_amount: discount,
      taxable_value: taxableValue,
      gst_treatment: gstTreatment,
      tax_rate: taxRate,
      cgst_amount: cgst,
      sgst_amount: sgst,
      igst_amount: igst,
      tax_amount: taxAmount,
      total_amount: totalAmount
    }
  };
}

export function deriveInvoiceStatus(params: {
  total_amount: number;
  paid_amount: number;
  due_date: string;
  current_status?: InvoiceStatus;
  todayStr?: string;
}): InvoiceStatus {
  if (params.current_status === 'cancelled') return 'cancelled';

  const total = roundCurrency(params.total_amount);
  const paid = roundCurrency(params.paid_amount);
  const balance = roundCurrency(total - paid);

  if (balance <= 0 && total > 0) return 'paid';
  if (total === 0 && paid === 0) return 'paid';

  const today = params.todayStr || new Date().toISOString().slice(0, 10);
  if (isValidDateString(params.due_date) && params.due_date < today && balance > 0) {
    return 'overdue';
  }
  if (paid > 0 && balance > 0) return 'partial';
  return 'unpaid';
}
