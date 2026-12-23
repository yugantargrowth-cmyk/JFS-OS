# JFS-OS — Partner & Commission Engine Specification

## 1. Partner Profiles (`jfs_workspace_records` · `table_name = 'partners'`)
- Supported `partner_type`s: `Builder`, `Real Estate Agent`, `Property Consultant`, `Interior Designer / Architect`, `Contractor`, `Other`.
- Fields: `id`, `name`, `phone` (unique 10-digit Indian mobile), `email`, `company`, `city_area`, `agreement_notes`, `commission_type`, `commission_value`, `status` (`active` | `inactive`), `referral_code`.
- Enriched stats returned by `GET /api/partners`: `referred_count`, `converted_count`, `total_sales_value`, `total_commission`, `paid_commission`.

## 2. Referral Attribution (`PATCH /api/partners` · `action: 'assign_referral'`)
- Only `active` partners can receive new referrals.
- If a lead is already attributed to another partner, reassignment is blocked with `409 Conflict` unless `force_override: true` is passed by an `admin` user.

## 3. Configurable Commission Rules (`commission_rules`)
- Admins can create rules scoped to a specific partner or globally (`partner_id = ''`) with:
  - `commission_type`: `'fixed' | 'percent_sale' | 'percent_profit'`
  - `commission_value`: INR amount (for `fixed`) or percentage 0–100 (for `percent_sale` / `percent_profit`)
  - `eligible_cost_categories[]`: explicit cost categories for profit-based commissions
  - `effective_date`, `requires_full_payment`, `requires_admin_approval`, `active`.

## 4. Deterministic Commission Calculation (`api/lib/commission.ts`)
- **Fixed**: `calculated_amount = commission_value`
- **% of Sale Value**: `calculated_amount = round2(sale_value * (rate / 100))`
- **% of Profit**:
  - `eligible_cost` = sum of explicit `eligible_cost_breakdown` items (never invented by AI)
  - `eligible_profit = max(0, sale_value - eligible_cost)`
  - `calculated_amount = round2(eligible_profit * (rate / 100))`
- **Qualifying Deal Guard**: Lead must be in `WON`, `Installation`, or `Referral` stage (unless explicitly overridden).
- **Duplicate & Double-Payment Prevention**:
  - Duplicate commission records for the same `(partner_id, lead_id, invoice_id)` are rejected with `409 Conflict`.
  - Approval (`pending -> approved`), payout (`approved -> paid`), and manual adjustments require `admin` role.
  - Attempting to pay an already `paid` commission returns `409 Conflict`.
