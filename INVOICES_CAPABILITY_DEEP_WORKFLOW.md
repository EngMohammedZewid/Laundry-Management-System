# Invoices Capability: Deep Technical Workflow (Current State)

Short answer: your codebase has a strong invoice data model, but the execution workflow is only partially implemented right now.
The schema and relations are ready, UI route exists, but invoice APIs and orchestration logic are not yet wired.

## 1. Capability Layers

1. Presentation layer:
- Invoices page exists at [src/app/dashboard/invoices/page.tsx](src/app/dashboard/invoices/page.tsx#L6)
- It currently renders only title + empty state message at [src/app/dashboard/invoices/page.tsx](src/app/dashboard/invoices/page.tsx#L13) and [src/app/dashboard/invoices/page.tsx](src/app/dashboard/invoices/page.tsx#L18)

2. Localization layer:
- Invoice labels, payment statuses, and payment methods are defined in both EN/AR at [src/lib/i18n.ts](src/lib/i18n.ts#L175) and [src/lib/i18n.ts](src/lib/i18n.ts#L379)
- This indicates intended UI completeness even though runtime workflow is not fully wired yet.

3. Domain/data layer:
- Core invoice header table at [src/db/schema.ts](src/db/schema.ts#L185)
- Invoice line items table at [src/db/schema.ts](src/db/schema.ts#L202)
- Invoice payments table at [src/db/schema.ts](src/db/schema.ts#L215)
- Financial enums at [src/db/schema.ts](src/db/schema.ts#L8), [src/db/schema.ts](src/db/schema.ts#L9), [src/db/schema.ts](src/db/schema.ts#L10)

## 2. Data Model Semantics (What the System Is Designed To Support)

1. Invoice header:
- Unique invoice number: [src/db/schema.ts](src/db/schema.ts#L187)
- Links to order and customer: [src/db/schema.ts](src/db/schema.ts#L188), [src/db/schema.ts](src/db/schema.ts#L189)
- Financial fields: totalAmount, paidAmount, balanceDue: [src/db/schema.ts](src/db/schema.ts#L190), [src/db/schema.ts](src/db/schema.ts#L191), [src/db/schema.ts](src/db/schema.ts#L192)
- Payment lifecycle status: unpaid / partial / paid via enum-backed field: [src/db/schema.ts](src/db/schema.ts#L9), [src/db/schema.ts](src/db/schema.ts#L193)

2. Invoice line items:
- Multilingual descriptions + quantity/pricing fields: [src/db/schema.ts](src/db/schema.ts#L205), [src/db/schema.ts](src/db/schema.ts#L206), [src/db/schema.ts](src/db/schema.ts#L207), [src/db/schema.ts](src/db/schema.ts#L208), [src/db/schema.ts](src/db/schema.ts#L209)
- Optional traceability back to order_item: [src/db/schema.ts](src/db/schema.ts#L210)

3. Invoice payments:
- Payment records linked to invoice: [src/db/schema.ts](src/db/schema.ts#L217)
- Method and date: [src/db/schema.ts](src/db/schema.ts#L219), [src/db/schema.ts](src/db/schema.ts#L220)
- Optional linkage to POS transaction for ledger consistency: [src/db/schema.ts](src/db/schema.ts#L222)

## 3. Relationship Graph (Join Strategy)

The relations are fully declared, enabling rich joined reads:

1. Invoice -> order/customer/creator/items/payments:
- [src/db/schema.ts](src/db/schema.ts#L349)
- [src/db/schema.ts](src/db/schema.ts#L362)
- [src/db/schema.ts](src/db/schema.ts#L363)

2. Invoice item -> invoice + source order item:
- [src/db/schema.ts](src/db/schema.ts#L366)

3. Invoice payment -> invoice + pos transaction + creator:
- [src/db/schema.ts](src/db/schema.ts#L377)

4. Order side already includes invoices relation:
- [src/db/schema.ts](src/db/schema.ts#L301)

This is a normalized, auditable design for financial workflows.

## 4. Current Runtime Workflow (As Implemented Today)

1. Orders are created with payment metadata (method, subtype, status, downpayment, remaining):
- [src/app/api/orders/route.ts](src/app/api/orders/route.ts#L108)
- [src/app/api/orders/route.ts](src/app/api/orders/route.ts#L110)
- [src/app/api/orders/route.ts](src/app/api/orders/route.ts#L142)
- [src/app/api/orders/route.ts](src/app/api/orders/route.ts#L143)
- [src/app/api/orders/route.ts](src/app/api/orders/route.ts#L144)

2. POS session route writes transactions, but invoice linkage is currently unused there (invoiceId null during opening):
- [src/app/api/pos/sessions/route.ts](src/app/api/pos/sessions/route.ts#L74)
- [src/app/api/pos/sessions/route.ts](src/app/api/pos/sessions/route.ts#L80)

3. Invoices page has no fetching logic yet, and there are no invoice API endpoints in src/app/api currently.

Result: invoice capability is modeled but not operationally orchestrated.

## 5. Intended End-to-End Workflow (What the Existing Design Naturally Supports)

```mermaid
flowchart TD
A[Order Created] --> B[Generate Invoice Header]
B --> C[Generate Invoice Items from Order Items]
C --> D[Set totalAmount/paidAmount/balanceDue/paymentStatus]
D --> E[Show in Invoices UI]
E --> F[Record Payment]
F --> G[Insert invoice_payments row]
G --> H[Insert POS transaction with invoiceId]
H --> I[Recalculate paidAmount and balanceDue]
I --> J[Transition paymentStatus: unpaid -> partial -> paid]
```

Financial consistency rule implied by model:
- balanceDue = totalAmount - paidAmount
- paymentStatus:
1. unpaid if paidAmount = 0
2. partial if 0 < paidAmount < totalAmount
3. paid if paidAmount >= totalAmount

## 6. Missing Execution Pieces (Critical Gap List)

1. No invoice CRUD/query API routes yet.
2. No invoice creation orchestration from order completion/order creation.
3. No payment posting API that updates both invoice_payments and pos_transactions atomically.
4. No invoice list/detail loading logic in invoices dashboard page.
5. No transaction-safe recalculation logic for paidAmount/balanceDue/paymentStatus.

## 7. Practical takeaway

Your invoice module is currently in schema-first phase: data architecture is solid and extensible, but service layer and UI integration are still pending.
If you want, I can implement the full operational workflow next in this sequence:

1. Invoice APIs (list, detail, create from order, add payment).
2. Atomic payment posting transaction (invoice + POS + status recalculation).
3. Replace placeholder invoices UI with real listing and payment actions.
