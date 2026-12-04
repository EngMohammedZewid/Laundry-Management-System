import { pgTable, serial, varchar, text, timestamp, boolean, integer, decimal, pgEnum, json, jsonb, date, uniqueIndex, index, AnyPgColumn } from 'drizzle-orm/pg-core';
import { relations, sql } from 'drizzle-orm';

// Enums
export const userRoleEnum = pgEnum('user_role', ['admin', 'manager', 'cashier', 'worker']);
export const orderStatusEnum = pgEnum('order_status', ['pending', 'processing', 'ready', 'completed', 'delivered', 'cancelled']);
export const orderWorkerStatusEnum = pgEnum('order_worker_status', ['assigned', 'completed']);
export const deliveryMethodEnum = pgEnum('delivery_method', ['pickup', 'delivery']);
export const paymentMethodEnum = pgEnum('payment_method', ['cash', 'card', 'transfer', 'other']);
export const paymentStatusEnum = pgEnum('payment_status', ['unpaid', 'partial', 'paid']);
export const transactionTypeEnum = pgEnum('transaction_type', ['sale', 'cash_in', 'cash_out', 'opening', 'closing', 'refund']);
export const workerTransactionTypeEnum = pgEnum('worker_transaction_type', ['wage', 'advance', 'deduction', 'bonus']);

// Users table (authentication + RBAC)
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  username: varchar('username', { length: 100 }).notNull().unique(),
  password: varchar('password', { length: 255 }).notNull(), // bcrypt hashed
  fullName: varchar('full_name', { length: 255 }).notNull(),
  role: userRoleEnum('role').notNull().default('cashier'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Customers table
export const customers = pgTable('customers', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  phone: varchar('phone', { length: 50 }),
  address: text('address'),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Services table (washing, dry cleaning, ironing, etc.)
export const services = pgTable('services', {
  id: serial('id').primaryKey(),
  nameEn: varchar('name_en', { length: 255 }).notNull(),
  nameAr: varchar('name_ar', { length: 255 }).notNull(),
  descriptionEn: text('description_en'),
  descriptionAr: text('description_ar'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Item categories (men, women, kids, household...), managed from the items page.
// Names are unique case-insensitively (indexes in migrations/0008).
export const itemCategories = pgTable('item_categories', {
  id: serial('id').primaryKey(),
  nameAr: varchar('name_ar', { length: 100 }).notNull(),
  nameEn: varchar('name_en', { length: 100 }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Items (shirt, pants, dress, etc.)
export const items = pgTable('items', {
  id: serial('id').primaryKey(),
  nameEn: varchar('name_en', { length: 255 }).notNull(),
  nameAr: varchar('name_ar', { length: 255 }).notNull(),
  categoryId: integer('category_id').references(() => itemCategories.id),
  // Copies of the category's names, kept in step with categoryId by the items API.
  categoryEn: varchar('category_en', { length: 100 }),
  categoryAr: varchar('category_ar', { length: 100 }),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Pricing matrix: service x item = price
export const servicePricing = pgTable('service_pricing', {
  id: serial('id').primaryKey(),
  serviceId: integer('service_id').notNull().references(() => services.id),
  itemId: integer('item_id').notNull().references(() => items.id),
  price: decimal('price', { precision: 10, scale: 2 }).notNull().default('0.00'),
  // False when the shop deliberately doesn't offer this service for this item.
  isOffered: boolean('is_offered').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  servicePerItem: uniqueIndex('service_pricing_service_item_idx').on(table.serviceId, table.itemId),
}));

// Orders table
export const orders = pgTable('orders', {
  id: serial('id').primaryKey(),
  orderNumber: varchar('order_number', { length: 50 }).notNull().unique(),
  customerId: integer('customer_id').notNull().references(() => customers.id),
  status: orderStatusEnum('status').notNull().default('pending'),
  deliveryMethod: deliveryMethodEnum('delivery_method').notNull().default('pickup'),
  deliveryAddress: text('delivery_address'),
  notes: text('notes'),
  totalAmount: decimal('total_amount', { precision: 10, scale: 2 }).notNull().default('0.00'),
  discountAmount: decimal('discount_amount', { precision: 10, scale: 2 }).notNull().default('0.00'),
  deliveryFee: decimal('delivery_fee', { precision: 10, scale: 2 }).notNull().default('0.00'),
  predictedDeliveryDate: date('predicted_delivery_date'),
  paymentMethod: varchar('payment_method', { length: 50 }).notNull().default('cash'),
  paymentSubType: varchar('payment_sub_type', { length: 50 }),
  paymentStatus: varchar('payment_status', { length: 50 }).notNull().default('unpaid'),
  downPaymentAmount: decimal('down_payment_amount', { precision: 10, scale: 2 }).default('0.00'),
  remainingBalance: decimal('remaining_balance', { precision: 10, scale: 2 }).default('0.00'),
  createdById: integer('created_by_id').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  deliveredById: integer('delivered_by_id').references(() => users.id),
  receivedByName: varchar('received_by_name', { length: 150 }),
  deliveryNotes: text('delivery_notes'),
});

// Order items (line items)
export const orderItems = pgTable('order_items', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id').notNull().references(() => orders.id, { onDelete: 'cascade' }),
  serviceId: integer('service_id').notNull().references(() => services.id),
  itemId: integer('item_id').notNull().references(() => items.id),
  quantity: integer('quantity').notNull().default(1),
  unitPrice: decimal('unit_price', { precision: 10, scale: 2 }).notNull(),
  totalPrice: decimal('total_price', { precision: 10, scale: 2 }).notNull(),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Workers table
export const workers = pgTable('workers', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  phone: varchar('phone', { length: 50 }),
  role: varchar('role', { length: 100 }), // e.g., washer, ironer, driver
  hourlyRate: decimal('hourly_rate', { precision: 10, scale: 2 }),
  monthlyWage: decimal('monthly_wage', { precision: 10, scale: 2 }),
  notes: text('notes'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Worker assignment to orders
export const orderWorkers = pgTable('order_workers', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id').notNull().references(() => orders.id, { onDelete: 'cascade' }),
  workerId: integer('worker_id').notNull().references(() => workers.id),
  stage: varchar('stage', { length: 100 }).notNull().default('general'),
  status: orderWorkerStatusEnum('status').notNull().default('assigned'),
  assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  assignedById: integer('assigned_by_id').notNull().references(() => users.id),
}, (table) => ({
  activeAssignmentUnique: uniqueIndex('order_workers_active_assignment_unique_idx')
    .on(table.orderId, table.workerId, table.stage)
    .where(sql`${table.status} = 'assigned'`),
}));

// Worker attendance tracking
export const workerAttendance = pgTable('worker_attendance', {
  id: serial('id').primaryKey(),
  workerId: integer('worker_id').notNull().references(() => workers.id),
  date: timestamp('date', { withTimezone: true }).notNull(),
  checkIn: timestamp('check_in', { withTimezone: true }),
  checkOut: timestamp('check_out', { withTimezone: true }),
  hoursWorked: decimal('hours_worked', { precision: 5, scale: 2 }),
  notes: text('notes'),
  createdById: integer('created_by_id').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Worker financial transactions (wages, advances, deductions)
export const workerTransactions = pgTable('worker_transactions', {
  id: serial('id').primaryKey(),
  workerId: integer('worker_id').notNull().references(() => workers.id),
  transactionType: workerTransactionTypeEnum('transaction_type').notNull(),
  amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
  description: text('description'),
  transactionDate: timestamp('transaction_date', { withTimezone: true }).notNull().defaultNow(),
  createdById: integer('created_by_id').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// POS sessions (cash register open/close)
export const posSessions = pgTable('pos_sessions', {
  id: serial('id').primaryKey(),
  sessionNumber: varchar('session_number', { length: 50 }).notNull().unique(),
  userId: integer('user_id').notNull().references(() => users.id),
  openingBalance: decimal('opening_balance', { precision: 10, scale: 2 }).notNull().default('0.00'),
  closingBalance: decimal('closing_balance', { precision: 10, scale: 2 }),
  expectedBalance: decimal('expected_balance', { precision: 10, scale: 2 }),
  variance: decimal('variance', { precision: 10, scale: 2 }),
  isOpen: boolean('is_open').notNull().default(true),
  openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  notes: text('notes'),
  // Notes and coins counted at closing, e.g. {"200": 3, "50": 2}.
  cashCount: jsonb('cash_count').$type<Record<string, number>>(),
  // Why the counted cash differs from the expected cash, required above the threshold.
  varianceReason: text('variance_reason'),
}, (table) => ({
  singleOpenSession: uniqueIndex('pos_sessions_single_open_idx').on(table.isOpen).where(sql`${table.isOpen} = true`),
  openedAtIdx: index('pos_sessions_opened_at_idx').on(table.openedAt),
}));

// POS transactions
export const posTransactions = pgTable('pos_transactions', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id').notNull().references(() => posSessions.id),
  transactionType: transactionTypeEnum('transaction_type').notNull(),
  amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
  description: text('description'),
  reference: varchar('reference', { length: 255 }),
  idempotencyKey: varchar('idempotency_key', { length: 100 }),
  orderId: integer('order_id').references(() => orders.id),
  invoiceId: integer('invoice_id'),
  createdById: integer('created_by_id').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  idempotencyUnique: uniqueIndex('pos_transactions_idempotency_key_idx').on(table.idempotencyKey),
  sessionCreatedAtIdx: index('pos_transactions_session_created_at_idx').on(table.sessionId, table.createdAt),
  invoiceIdx: index('pos_transactions_invoice_idx').on(table.invoiceId),
  orderIdx: index('pos_transactions_order_idx').on(table.orderId),
}));

// Invoices
export const invoices = pgTable('invoices', {
  id: serial('id').primaryKey(),
  invoiceNumber: varchar('invoice_number', { length: 50 }).notNull().unique(),
  orderId: integer('order_id').notNull().references(() => orders.id),
  customerId: integer('customer_id').notNull().references(() => customers.id),
  totalAmount: decimal('total_amount', { precision: 10, scale: 2 }).notNull(),
  paidAmount: decimal('paid_amount', { precision: 10, scale: 2 }).notNull().default('0.00'),
  balanceDue: decimal('balance_due', { precision: 10, scale: 2 }).notNull(),
  paymentStatus: paymentStatusEnum('payment_status').notNull().default('unpaid'),
  issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
  dueDate: timestamp('due_date', { withTimezone: true }),
  createdById: integer('created_by_id').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Invoice line items
export const invoiceItems = pgTable('invoice_items', {
  id: serial('id').primaryKey(),
  invoiceId: integer('invoice_id').notNull().references(() => invoices.id, { onDelete: 'cascade' }),
  descriptionEn: varchar('description_en', { length: 255 }).notNull(),
  descriptionAr: varchar('description_ar', { length: 255 }).notNull(),
  quantity: integer('quantity').notNull().default(1),
  unitPrice: decimal('unit_price', { precision: 10, scale: 2 }).notNull(),
  totalPrice: decimal('total_price', { precision: 10, scale: 2 }).notNull(),
  orderItemId: integer('order_item_id').references(() => orderItems.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Invoice payments
export const invoicePayments = pgTable('invoice_payments', {
  id: serial('id').primaryKey(),
  invoiceId: integer('invoice_id').notNull().references(() => invoices.id, { onDelete: 'cascade' }),
  amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
  paymentMethod: paymentMethodEnum('payment_method').notNull().default('cash'),
  paymentDate: timestamp('payment_date', { withTimezone: true }).notNull().defaultNow(),
  isRefund: boolean('is_refund').notNull().default(false),
  refundedPaymentId: integer('refunded_payment_id').references((): AnyPgColumn => invoicePayments.id),
  idempotencyKey: varchar('idempotency_key', { length: 100 }),
  notes: text('notes'),
  posTransactionId: integer('pos_transaction_id').references(() => posTransactions.id),
  createdById: integer('created_by_id').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  refundedPaymentRef: index('invoice_payments_refunded_payment_idx').on(table.refundedPaymentId),
  invoiceCreatedAtIdx: index('invoice_payments_invoice_created_at_idx').on(table.invoiceId, table.createdAt),
  idempotencyUnique: uniqueIndex('invoice_payments_idempotency_key_idx').on(table.idempotencyKey),
}));

// Manual operating expenses
export const operatingExpenses = pgTable('operating_expenses', {
  id: serial('id').primaryKey(),
  amount: decimal('amount', { precision: 10, scale: 2 }).notNull(),
  paymentMethod: varchar('payment_method', { length: 50 }).notNull(),
  description: text('description').notNull(),
  expenseDate: timestamp('expense_date', { withTimezone: true }).notNull().defaultNow(),
  posTransactionId: integer('pos_transaction_id').references(() => posTransactions.id),
  createdById: integer('created_by_id').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  expenseDateIdx: index('operating_expenses_expense_date_idx').on(table.expenseDate),
  paymentMethodIdx: index('operating_expenses_payment_method_idx').on(table.paymentMethod),
  posTransactionIdx: index('operating_expenses_pos_transaction_idx').on(table.posTransactionId),
}));

// Activity/Audit logs
export const activityLogs = pgTable('activity_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id),
  action: varchar('action', { length: 100 }).notNull(),
  entityType: varchar('entity_type', { length: 100 }),
  entityId: integer('entity_id'),
  details: json('details'),
  ipAddress: varchar('ip_address', { length: 50 }),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  orders: many(orders),
  posSessions: many(posSessions),
  activityLogs: many(activityLogs),
}));

export const customersRelations = relations(customers, ({ many }) => ({
  orders: many(orders),
  invoices: many(invoices),
}));

export const servicesRelations = relations(services, ({ many }) => ({
  pricing: many(servicePricing),
  orderItems: many(orderItems),
}));

export const itemsRelations = relations(items, ({ many }) => ({
  pricing: many(servicePricing),
  orderItems: many(orderItems),
}));

export const servicePricingRelations = relations(servicePricing, ({ one }) => ({
  service: one(services, {
    fields: [servicePricing.serviceId],
    references: [services.id],
  }),
  item: one(items, {
    fields: [servicePricing.itemId],
    references: [items.id],
  }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  customer: one(customers, {
    fields: [orders.customerId],
    references: [customers.id],
  }),
  createdBy: one(users, {
    fields: [orders.createdById],
    references: [users.id],
  }),
  orderItems: many(orderItems),
  orderWorkers: many(orderWorkers),
  invoices: many(invoices),
  posTransactions: many(posTransactions),
}));

export const orderItemsRelations = relations(orderItems, ({ one, many }) => ({
  order: one(orders, {
    fields: [orderItems.orderId],
    references: [orders.id],
  }),
  service: one(services, {
    fields: [orderItems.serviceId],
    references: [services.id],
  }),
  item: one(items, {
    fields: [orderItems.itemId],
    references: [items.id],
  }),
  invoiceItems: many(invoiceItems),
}));

export const workersRelations = relations(workers, ({ many }) => ({
  orderWorkers: many(orderWorkers),
  attendance: many(workerAttendance),
  transactions: many(workerTransactions),
}));

export const orderWorkersRelations = relations(orderWorkers, ({ one }) => ({
  order: one(orders, {
    fields: [orderWorkers.orderId],
    references: [orders.id],
  }),
  worker: one(workers, {
    fields: [orderWorkers.workerId],
    references: [workers.id],
  }),
  assignedBy: one(users, {
    fields: [orderWorkers.assignedById],
    references: [users.id],
  }),
}));

export const posSessionsRelations = relations(posSessions, ({ one, many }) => ({
  user: one(users, {
    fields: [posSessions.userId],
    references: [users.id],
  }),
  transactions: many(posTransactions),
}));

export const posTransactionsRelations = relations(posTransactions, ({ one, many }) => ({
  session: one(posSessions, {
    fields: [posTransactions.sessionId],
    references: [posSessions.id],
  }),
  order: one(orders, {
    fields: [posTransactions.orderId],
    references: [orders.id],
  }),
  createdBy: one(users, {
    fields: [posTransactions.createdById],
    references: [users.id],
  }),
  invoicePayments: many(invoicePayments),
}));

export const invoicesRelations = relations(invoices, ({ one, many }) => ({
  order: one(orders, {
    fields: [invoices.orderId],
    references: [orders.id],
  }),
  customer: one(customers, {
    fields: [invoices.customerId],
    references: [customers.id],
  }),
  createdBy: one(users, {
    fields: [invoices.createdById],
    references: [users.id],
  }),
  invoiceItems: many(invoiceItems),
  payments: many(invoicePayments),
}));

export const invoiceItemsRelations = relations(invoiceItems, ({ one }) => ({
  invoice: one(invoices, {
    fields: [invoiceItems.invoiceId],
    references: [invoices.id],
  }),
  orderItem: one(orderItems, {
    fields: [invoiceItems.orderItemId],
    references: [orderItems.id],
  }),
}));

export const invoicePaymentsRelations = relations(invoicePayments, ({ one }) => ({
  invoice: one(invoices, {
    fields: [invoicePayments.invoiceId],
    references: [invoices.id],
  }),
  posTransaction: one(posTransactions, {
    fields: [invoicePayments.posTransactionId],
    references: [posTransactions.id],
  }),
  createdBy: one(users, {
    fields: [invoicePayments.createdById],
    references: [users.id],
  }),
  refundedPayment: one(invoicePayments, {
    fields: [invoicePayments.refundedPaymentId],
    references: [invoicePayments.id],
    relationName: 'invoice_payment_refund_chain',
  }),
}));

export const activityLogsRelations = relations(activityLogs, ({ one }) => ({
  user: one(users, {
    fields: [activityLogs.userId],
    references: [users.id],
  }),
}));
