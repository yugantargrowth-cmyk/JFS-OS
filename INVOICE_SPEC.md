# JFS-OS — Invoice & Payment Specification

## 1. Data Model (`jfs_workspace_records` · `table_name = 'invoices'`)

- **Identity & Linkage**: `id`, `invoice_number` (unique, e.g. `JFS-2026-0001`), `lead_id`, `partner_id`, `partner_name`.
- **Customer Details**: `customer_name`, `customer_phone`, `customer_email`, `billing_address`, `customer_gstin`.
- **Dates & Terms**: `invoice_date`, `due_date`, `payment_terms` (editable; default JFS terms: 40% advance, 50% factory dispatch, 10% handover), `notes`.
- **Line Items**: `items[]` (`id`, `description`, `quantity`, `unit_price`, `line_total`).
- **Totals (Server-Validated in `api/lib/accounting.ts`)**:
  - `subtotal` = sum of `quantity * unit_price`
  - `discount_amount` (0 <= discount <= subtotal)
  - `taxable_value` = `subtotal - discount_amount`
  - `gst_treatment`: `'none' | 'intra_state_cgst_sgst' | 'inter_state_igst'`
  - `tax_rate`: configurable (0%–28%, never hardcoded)
  - `cgst_amount`, `sgst_amount`, `igst_amount`, `tax_amount`, `total_amount`
- **Payments & Status**:
  - `payments[]` (`id`, `amount`, `payment_date`, `method`, `reference`, `notes`, `recorded_by`, `recorded_at`)
  - `paid_amount`, `outstanding_balance` = `total_amount - paid_amount`
  - `status`: `'unpaid' | 'partial' | 'paid' | 'overdue' | 'cancelled'`

## 2. Accounting Safety Rules
1. All subtotal, discount, GST, and balance calculations are recomputed and validated server-side in `api/invoices.ts`.
2. Duplicate `invoice_number` submissions are rejected with `409 Conflict`.
3. Overpayments (`amount > outstanding_balance`) are rejected with `400 Bad Request`.
4. Issued invoices are never deleted; cancellations require `admin` role, a mandatory `cancellation_reason`, and automatically generate a `credit_note_number` (`CN-<invoice_number>`).
5. All creations, payments, and cancellations are logged to `activity_log`.
