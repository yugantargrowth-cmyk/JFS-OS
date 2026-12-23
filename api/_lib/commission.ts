import { roundCurrency } from './accounting.js';
import { sanitizeText, toFiniteNumber } from './http.js';

export type CommissionBasis = 'fixed' | 'percent_sale' | 'percent_profit';

export interface CostBreakdownItem {
  category: string;
  amount: number;
}

export interface CommissionCalculationInput {
  commission_type: CommissionBasis;
  commission_value: number;
  sale_value: number;
  eligible_cost_breakdown?: CostBreakdownItem[];
  eligible_cost?: number;
  manual_adjustment?: number;
}

export interface CommissionCalculationResult {
  commission_type: CommissionBasis;
  commission_rate_or_fixed: number;
  sale_value: number;
  eligible_cost: number;
  eligible_cost_breakdown: CostBreakdownItem[];
  eligible_profit: number;
  calculated_amount: number;
  manual_adjustment: number;
  final_amount: number;
}

export function calculateCommission(
  input: CommissionCalculationInput
): { ok: true; result: CommissionCalculationResult } | { ok: false; error: string } {
  const type = input.commission_type;
  if (type !== 'fixed' && type !== 'percent_sale' && type !== 'percent_profit') {
    return { ok: false, error: `Invalid commission_type: ${type}` };
  }

  const value = roundCurrency(toFiniteNumber(input.commission_value, -1));
  if (value < 0) {
    return { ok: false, error: 'Commission rate/amount cannot be negative.' };
  }
  if ((type === 'percent_sale' || type === 'percent_profit') && value > 100) {
    return { ok: false, error: 'Commission percentage cannot exceed 100%.' };
  }

  const saleValue = roundCurrency(toFiniteNumber(input.sale_value, -1));
  if (saleValue < 0) {
    return { ok: false, error: 'Sale value cannot be negative.' };
  }

  const breakdown: CostBreakdownItem[] = [];
  let eligibleCost = 0;

  if (Array.isArray(input.eligible_cost_breakdown) && input.eligible_cost_breakdown.length > 0) {
    for (const item of input.eligible_cost_breakdown) {
      const cat = sanitizeText(item?.category, 100);
      const amt = roundCurrency(toFiniteNumber(item?.amount, -1));
      if (!cat) {
        return { ok: false, error: 'Cost breakdown item is missing category.' };
      }
      if (amt < 0) {
        return { ok: false, error: `Cost for "${cat}" cannot be negative.` };
      }
      breakdown.push({ category: cat, amount: amt });
      eligibleCost = roundCurrency(eligibleCost + amt);
    }
  } else if (input.eligible_cost !== undefined) {
    eligibleCost = roundCurrency(toFiniteNumber(input.eligible_cost, -1));
    if (eligibleCost < 0) {
      return { ok: false, error: 'Eligible cost cannot be negative.' };
    }
  }

  const eligibleProfit = roundCurrency(Math.max(0, saleValue - eligibleCost));

  let calculatedAmount = 0;
  if (type === 'fixed') {
    calculatedAmount = value;
  } else if (type === 'percent_sale') {
    calculatedAmount = roundCurrency((saleValue * value) / 100);
  } else if (type === 'percent_profit') {
    calculatedAmount = roundCurrency((eligibleProfit * value) / 100);
  }

  const manualAdjustment = roundCurrency(toFiniteNumber(input.manual_adjustment ?? 0, 0));
  const finalAmount = roundCurrency(Math.max(0, calculatedAmount + manualAdjustment));

  return {
    ok: true,
    result: {
      commission_type: type,
      commission_rate_or_fixed: value,
      sale_value: saleValue,
      eligible_cost: eligibleCost,
      eligible_cost_breakdown: breakdown,
      eligible_profit: eligibleProfit,
      calculated_amount: calculatedAmount,
      manual_adjustment: manualAdjustment,
      final_amount: finalAmount
    }
  };
}
