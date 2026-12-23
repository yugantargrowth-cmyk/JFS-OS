export type LeadStage =
  | 'Lead'
  | 'Contact'
  | 'Qualify'
  | 'Site Visit'
  | 'Requirement'
  | 'Quotation'
  | 'Follow-up'
  | 'Negotiation'
  | 'WON'
  | 'Installation'
  | 'Referral'
  | 'Lost';

export const LEAD_STAGES: LeadStage[] = [
  'Lead',
  'Contact',
  'Qualify',
  'Site Visit',
  'Requirement',
  'Quotation',
  'Follow-up',
  'Negotiation',
  'WON',
  'Installation',
  'Referral',
  'Lost'
];

export interface Lead {
  id: string;
  customer_name: string;
  phone: string;
  email?: string;
  city_area: string;
  service: string;
  budget?: string;
  source: string;
  stage: LeadStage;
  next_action: string;
  next_follow_up_date: string; // YYYY-MM-DD
  quote_amount?: number;
  site_visit_date?: string;
  notes?: string;
  assigned_to?: string;
  partner_id?: string;
  partner_name?: string;
  billing_address?: string;
  gstin?: string;
  created_by?: string;
  updated_by?: string;
  created_at: string;
  updated_at: string;
}

export interface HubSettings {
  businessName: string;
  ownerPhone: string;
  businessAddress?: string;
  businessEmail?: string;
  gstin?: string;
  defaultGstRate?: number;
  lastSyncedAt?: string;
  pushNotificationsEnabled?: boolean;
  juneVoiceEnabled?: boolean;
  juneProactiveEnabled?: boolean;
}

export type PartnerType =
  | 'Builder'
  | 'Real Estate Agent'
  | 'Property Consultant'
  | 'Interior Designer / Architect'
  | 'Contractor'
  | 'Other';

export type CommissionBasis = 'fixed' | 'percent_sale' | 'percent_profit';

export interface Partner {
  id: string;
  name: string;
  phone: string;
  email?: string;
  company?: string;
  partner_type: PartnerType;
  city_area?: string;
  agreement_notes?: string;
  commission_type: CommissionBasis;
  commission_value: number; // INR if fixed, percentage if percent_*
  status: 'active' | 'inactive';
  referral_code?: string;
  created_at: string;
  updated_at: string;
}

export interface InvoiceLineItem {
  id: string;
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export type InvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'overdue' | 'cancelled';

export type GstTreatment = 'none' | 'intra_state_cgst_sgst' | 'inter_state_igst';

export interface InvoicePayment {
  id: string;
  amount: number;
  payment_date: string; // YYYY-MM-DD
  method: 'UPI' | 'Bank Transfer' | 'Cash' | 'Cheque' | 'Card' | 'Other';
  reference?: string;
  notes?: string;
  recorded_by: string;
  recorded_at: string;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  lead_id: string;
  customer_name: string;
  customer_phone: string;
  customer_email?: string;
  billing_address: string;
  customer_gstin?: string;
  invoice_date: string; // YYYY-MM-DD
  due_date: string; // YYYY-MM-DD
  items: InvoiceLineItem[];
  subtotal: number;
  discount_amount: number;
  taxable_value: number;
  gst_treatment: GstTreatment;
  tax_rate: number; // e.g., 0 or 18
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  tax_amount: number;
  total_amount: number;
  paid_amount: number;
  outstanding_balance: number;
  status: InvoiceStatus;
  payments: InvoicePayment[];
  notes?: string;
  payment_terms?: string;
  cancellation_reason?: string;
  credit_note_number?: string;
  partner_id?: string;
  partner_name?: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface CommissionRule {
  id: string;
  name: string;
  partner_id?: string; // empty = global/default rule
  partner_name?: string;
  commission_type: CommissionBasis;
  commission_value: number;
  eligible_cost_categories: string[];
  effective_date: string; // YYYY-MM-DD
  requires_full_payment: boolean;
  requires_admin_approval: boolean;
  active: boolean;
  notes?: string;
  created_at: string;
  updated_at: string;
}

export type CommissionStatus = 'pending' | 'approved' | 'paid' | 'disputed' | 'cancelled';

export interface CommissionRecord {
  id: string;
  partner_id: string;
  partner_name: string;
  lead_id: string;
  customer_name: string;
  invoice_id?: string;
  invoice_number?: string;
  rule_id?: string;
  rule_name?: string;
  commission_type: CommissionBasis;
  commission_rate_or_fixed: number;
  sale_value: number;
  eligible_cost: number;
  eligible_cost_breakdown?: Array<{ category: string; amount: number }>;
  eligible_profit: number;
  calculated_amount: number;
  manual_adjustment?: number;
  adjustment_reason?: string;
  final_amount: number;
  status: CommissionStatus;
  approved_by?: string;
  approved_at?: string;
  paid_amount?: number;
  paid_date?: string;
  payment_reference?: string;
  paid_by?: string;
  dispute_reason?: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export type ContactCategory =
  | 'customer'
  | 'referral_partner'
  | 'builder_designer'
  | 'business_contact';

export interface BusinessContact {
  id: string;
  category: ContactCategory;
  name: string;
  phone: string;
  email?: string;
  company?: string;
  city_area?: string;
  designation?: string;
  notes?: string;
  tags?: string[];
  created_by?: string;
  created_at: string;
  updated_at: string;
}

export type ProductionStage =
  | 'Design'
  | 'Sourcing'
  | 'Manufacturing'
  | 'Finishing'
  | 'Dispatch'
  | 'Installation';

export const PRODUCTION_STAGES: ProductionStage[] = [
  'Design',
  'Sourcing',
  'Manufacturing',
  'Finishing',
  'Dispatch',
  'Installation'
];

export interface StudioTask {
  id: string;
  title: string;
  description?: string;
  assigned_to: string;
  due_date: string; // YYYY-MM-DD
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'todo' | 'in_progress' | 'done';
  lead_id?: string;
  customer_name?: string;
  project_id?: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface QualityChecklistItem {
  id: string;
  label: string;
  checked: boolean;
}

export interface ProductionProject {
  id: string;
  project_name: string;
  lead_id?: string;
  customer_name: string;
  customer_phone?: string;
  service: string;
  stage: ProductionStage;
  assigned_to?: string;
  target_handover_date?: string; // YYYY-MM-DD
  dispatch_ready: boolean;
  checklist: QualityChecklistItem[];
  notes?: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export type OutreachAudience =
  | 'customer_leads'
  | 'referral_partners'
  | 'builders_designers'
  | 'business_contacts';

export interface CampaignRecipient {
  id: string;
  name: string;
  phone: string;
  service?: string;
  city_area?: string;
  status: 'pending' | 'opened' | 'contacted' | 'completed';
  last_action_at?: string;
}

export interface OutreachCampaign {
  id: string;
  name: string;
  audience: OutreachAudience;
  template_body: string;
  attachment_note?: string;
  recipients: CampaignRecipient[];
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ExpenseRecord {
  id: string;
  title: string;
  category: 'Material' | 'Labor' | 'Transport' | 'Marketing' | 'Rent & Utilities' | 'Other';
  amount: number;
  expense_date: string; // YYYY-MM-DD
  vendor_name?: string;
  lead_id?: string;
  notes?: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export type IntegrationConnectionState = 'connected' | 'not_configured' | 'error' | 'coming_soon';

export interface IntegrationStateSummary {
  id: string;
  name: string;
  enabled: boolean;
  status: IntegrationConnectionState;
  lastTestedAt?: string;
  lastError?: string;
  config: Record<string, any>;
}

