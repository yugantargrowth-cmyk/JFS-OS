# JFS-OS Daily Operations Guide

## 1. Lead & Sales Pipeline (12 Stages)
1. **New Enquiries**: Website leads (`POST /api/leads`) trigger Web Push notifications and appear in `New Leads`.
2. **Today's Action**: Default CRM view filters active leads whose `next_follow_up_date <= today` (highlighting overdue leads in red).
3. **Updating & Moving Leads**: Click `Update / Move` on any lead card to change stage, set quick follow-up dates (`Today`, `Tomorrow`, `+3 Days`, `+1 Week`), assign staff, or attribute a referral partner.
4. **Bulk Import / Export**: Use `Import / Export` to upload CSV/TSV/JSON files with interactive field mapping, Indian phone validation, duplicate handling (`skip` / `update` / `create_new`), and error report downloads.

## 2. Contacts Directory (Separated Categories)
- **Customer Leads**: Managed in CRM Pipeline.
- **Referral Partners**, **Builders & Interior Designers**, and **Other Business Contacts**: Managed in the `Contacts` tab (`api/contacts.ts`) so non-customer contacts never pollute lead metrics.

## 3. Studio Operations & Production
- **Tasks**: Create daily studio tasks with priority, due date, and assignee workload summary.
- **Production Work Orders**: Track furniture jobs across `Design` → `Sourcing` → `Manufacturing` → `Finishing` → `Dispatch` → `Installation` with a 4-point Quality & Dispatch Readiness Checklist.

## 4. WhatsApp Outreach (Level 1 Click-to-Chat)
- Create campaigns for any separated audience, personalize with `{{name}}`, `{{service}}`, `{{city}}`, open pre-filled `wa.me/91...` chats per contact, and mark manual status (`opened`, `contacted`, `completed`).

## 5. Invoicing, Expenses & Partner Commissions
- Create GST-compliant invoices (`none`, `CGST+SGST`, `IGST`), record partial/full payments, log studio expenses, and calculate/approve/pay partner commissions (`fixed`, `percent_sale`, `percent_profit`).
