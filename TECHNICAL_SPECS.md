# Technical Specifications

## System Overview

The Laundry Management System is a full-stack web application designed to modernize laundry shop operations with multi-user support, bilingual interface, and comprehensive business management features.

## Architecture

### Technology Stack

| Layer | Technology | Version | Purpose |
|-------|-----------|---------|---------|
| Frontend Framework | Next.js | 16.2.6 | React-based SSR framework |
| UI Library | React | 19.2.6 | Component-based UI |
| Language | TypeScript | 5.9.3 | Type-safe development |
| Styling | Tailwind CSS | 4.1.17 | Utility-first CSS |
| Database | PostgreSQL | 12+ | Relational database |
| ORM | Drizzle ORM | 0.45.2 | Type-safe database queries |
| Authentication | JWT (jose) | Latest | Token-based auth |
| Password Hashing | bcryptjs | Latest | Secure password storage |
| Forms | React Hook Form | Latest | Form state management |
| Validation | Zod | Latest | Schema validation |
| Date Handling | date-fns | Latest | Date manipulation |

### System Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    Client Browser                        │
│  ┌──────────────────────────────────────────────────┐  │
│  │           React Components (Next.js)              │  │
│  │  - Dashboard UI                                   │  │
│  │  - Forms & Tables                                 │  │
│  │  - RTL/LTR Layout Support                        │  │
│  └──────────────────────────────────────────────────┘  │
└─────────────────┬───────────────────────────────────────┘
                  │ HTTPS/JSON
                  ▼
┌─────────────────────────────────────────────────────────┐
│              Next.js Server (Node.js)                    │
│  ┌──────────────────────────────────────────────────┐  │
│  │              API Routes Layer                     │  │
│  │  - Authentication (/api/auth/*)                   │  │
│  │  - Business Logic (/api/customers, /api/orders)  │  │
│  │  - Authorization & RBAC                           │  │
│  └──────────────────────────────────────────────────┘  │
│  ┌──────────────────────────────────────────────────┐  │
│  │            Business Logic Layer                   │  │
│  │  - Order Processing                               │  │
│  │  - Pricing Calculation                            │  │
│  │  - Invoice Generation                             │  │
│  └──────────────────────────────────────────────────┘  │
│  ┌──────────────────────────────────────────────────┐  │
│  │               Data Access Layer                   │  │
│  │  - Drizzle ORM                                    │  │
│  │  - Query Building                                 │  │
│  │  - Transaction Management                         │  │
│  └──────────────────────────────────────────────────┘  │
└─────────────────┬───────────────────────────────────────┘
                  │ TCP/PostgreSQL Protocol
                  ▼
┌─────────────────────────────────────────────────────────┐
│              PostgreSQL Database                         │
│  - User Data                                             │
│  - Business Data (Customers, Orders, etc.)               │
│  - Audit Logs                                            │
└─────────────────────────────────────────────────────────┘
```

## Database Schema

### Core Tables

#### users
Manages system authentication and authorization.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | serial | PK | User identifier |
| username | varchar(100) | UNIQUE, NOT NULL | Login username |
| password | varchar(255) | NOT NULL | Bcrypt hashed password |
| full_name | varchar(255) | NOT NULL | Display name |
| role | enum | NOT NULL | admin/manager/cashier/worker |
| is_active | boolean | NOT NULL, DEFAULT true | Account status |
| created_at | timestamp | NOT NULL, DEFAULT NOW() | Creation timestamp |
| updated_at | timestamp | NOT NULL, DEFAULT NOW() | Last update timestamp |

#### customers
Customer contact and information.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | serial | PK | Customer identifier |
| name | varchar(255) | NOT NULL | Customer name |
| phone | varchar(50) | NULL | Contact number |
| address | text | NULL | Physical address |
| notes | text | NULL | Additional notes |
| created_at | timestamp | NOT NULL, DEFAULT NOW() | Creation timestamp |
| updated_at | timestamp | NOT NULL, DEFAULT NOW() | Last update timestamp |

#### orders
Main order tracking.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | serial | PK | Order identifier |
| order_number | varchar(50) | UNIQUE, NOT NULL | Human-readable order ID |
| customer_id | integer | FK → customers.id | Associated customer |
| status | enum | NOT NULL, DEFAULT 'pending' | Order status |
| delivery_method | enum | NOT NULL, DEFAULT 'pickup' | Pickup or delivery |
| delivery_address | text | NULL | Delivery location |
| notes | text | NULL | Order notes |
| total_amount | decimal(10,2) | NOT NULL, DEFAULT 0.00 | Total order value |
| created_by_id | integer | FK → users.id | User who created order |
| created_at | timestamp | NOT NULL, DEFAULT NOW() | Creation timestamp |
| updated_at | timestamp | NOT NULL, DEFAULT NOW() | Last update timestamp |
| completed_at | timestamp | NULL | Completion timestamp |

#### services
Laundry service definitions (bilingual).

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | serial | PK | Service identifier |
| name_en | varchar(255) | NOT NULL | English name |
| name_ar | varchar(255) | NOT NULL | Arabic name |
| description_en | text | NULL | English description |
| description_ar | text | NULL | Arabic description |
| is_active | boolean | NOT NULL, DEFAULT true | Service availability |

#### items
Clothing/item catalog (bilingual).

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | serial | PK | Item identifier |
| name_en | varchar(255) | NOT NULL | English name |
| name_ar | varchar(255) | NOT NULL | Arabic name |
| category_en | varchar(100) | NULL | English category |
| category_ar | varchar(100) | NULL | Arabic category |
| is_active | boolean | NOT NULL, DEFAULT true | Item availability |

#### service_pricing
Dynamic pricing matrix (service × item).

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | serial | PK | Pricing identifier |
| service_id | integer | FK → services.id | Service reference |
| item_id | integer | FK → items.id | Item reference |
| price | decimal(10,2) | NOT NULL, DEFAULT 0.00 | Unit price |

### Full Schema Tables
- order_items (order line items)
- workers (staff management)
- order_workers (worker assignments)
- worker_attendance (time tracking)
- worker_transactions (payroll)
- pos_sessions (cash register sessions)
- pos_transactions (cash transactions)
- invoices (billing)
- invoice_items (invoice line items)
- invoice_payments (payment tracking)
- activity_logs (audit trail)

## API Endpoints

### Authentication Endpoints

| Endpoint | Method | Auth | Description |
|----------|--------|------|-------------|
| /api/auth/login | POST | Public | User login |
| /api/auth/logout | POST | Required | User logout |
| /api/auth/me | GET | Required | Get current user |

### Customer Endpoints

| Endpoint | Method | Auth | Role | Description |
|----------|--------|------|------|-------------|
| /api/customers | GET | Required | All | List customers (with search) |
| /api/customers | POST | Required | All | Create customer |
| /api/customers/[id] | GET | Required | All | Get customer details |
| /api/customers/[id] | PUT | Required | All | Update customer |
| /api/customers/[id] | DELETE | Required | Manager+ | Delete customer |

### Service & Item Endpoints

| Endpoint | Method | Auth | Role | Description |
|----------|--------|------|------|-------------|
| /api/services | GET | Required | All | List services |
| /api/services | POST | Required | Manager+ | Create service |
| /api/items | GET | Required | All | List items |
| /api/items | POST | Required | Manager+ | Create item |

### Pricing Endpoints

| Endpoint | Method | Auth | Role | Description |
|----------|--------|------|------|-------------|
| /api/pricing | GET | Required | All | Get pricing matrix |
| /api/pricing | POST | Required | Manager+ | Update pricing |

### Order Endpoints

| Endpoint | Method | Auth | Role | Description |
|----------|--------|------|------|-------------|
| /api/orders | GET | Required | All | List orders (with filters) |
| /api/orders | POST | Required | All | Create order |
| /api/orders/[id] | GET | Required | All | Get order details |
| /api/orders/[id] | PUT | Required | All | Update order status |

## Security Specifications

### Authentication Flow

1. User submits credentials to `/api/auth/login`
2. Server validates credentials against hashed password
3. JWT token generated with user payload (id, username, role)
4. Token set in HTTP-only cookie (24-hour expiry)
5. Client redirected to dashboard
6. Subsequent requests include cookie automatically
7. Server validates token on each protected route

### Password Security

- Algorithm: bcrypt
- Salt rounds: 10
- Minimum length: 6 characters (configurable)
- Never stored in plaintext
- Never transmitted in logs

### Role-Based Access Control (RBAC)

| Role | Permissions |
|------|-------------|
| Admin | Full system access, user management, activity logs |
| Manager | Business operations, pricing, service/item management |
| Cashier | Orders, customers, POS operations, invoices |
| Worker | View assigned orders, update work status |

### Security Headers

Recommended headers for production:
```
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
Content-Security-Policy: default-src 'self'
Referrer-Policy: strict-origin-when-cross-origin
```

## Internationalization (i18n)

### Supported Locales

- English (en): LTR layout
- Arabic (ar): RTL layout with proper Unicode rendering

### Implementation

- Translations stored in `src/lib/i18n.ts`
- Context-based locale management
- Automatic layout direction switching
- Locale-aware number, currency, and date formatting
- Persistent locale preference (localStorage)

### Adding New Translations

```typescript
// src/lib/i18n.ts
export const translations: Record<Locale, Translations> = {
  en: {
    newSection: {
      newKey: 'English text',
    }
  },
  ar: {
    newSection: {
      newKey: 'النص العربي',
    }
  }
};
```

## Performance Specifications

### Target Metrics

| Metric | Target | Notes |
|--------|--------|-------|
| Initial Page Load | < 2s | First Contentful Paint |
| API Response Time | < 200ms | Average response time |
| Database Query Time | < 50ms | Average query execution |
| Concurrent Users | 50+ | Recommended server sizing |
| Data Transfer | < 500KB | Initial page load |

### Optimization Strategies

- Server-side rendering (SSR) for initial load
- Static generation for public pages
- Lazy loading for dashboard components
- Database indexes on frequently queried columns
- Connection pooling for database
- Gzip compression for assets
- CDN for static assets (production)

## Browser Compatibility

| Browser | Minimum Version | Notes |
|---------|-----------------|-------|
| Chrome | 90+ | Full support |
| Firefox | 88+ | Full support |
| Safari | 14+ | Full support |
| Edge | 90+ | Full support |
| Mobile Safari | 14+ | RTL support verified |
| Chrome Mobile | 90+ | RTL support verified |

## Scalability Considerations

### Horizontal Scaling

- Stateless API design (JWT in cookies)
- Database connection pooling
- Load balancer support
- Session-less architecture

### Vertical Scaling

Recommended minimum server specs:
- **Development**: 2 CPU, 4GB RAM, 20GB SSD
- **Small business**: 2 CPU, 8GB RAM, 50GB SSD
- **Medium business**: 4 CPU, 16GB RAM, 100GB SSD
- **Enterprise**: 8+ CPU, 32GB+ RAM, 200GB+ SSD

### Database Scaling

- Read replicas for reporting queries
- Partitioning for large tables (orders, activity_logs)
- Archiving old data (> 1 year)
- Regular vacuum and analyze

## Monitoring & Logging

### Application Logs

- User authentication events
- Order creation/updates
- Pricing changes
- Failed API requests
- Critical errors

### Database Logs

- Slow queries (> 1s)
- Failed connections
- Deadlocks
- Schema changes

### Metrics to Monitor

- Active user sessions
- Orders created per day
- Average order value
- System uptime
- Error rate
- API latency

## Backup & Recovery

### Backup Strategy

- **Database**: Daily full backup + hourly incremental
- **Files**: Weekly full backup
- **Retention**: 30 days online, 1 year archive
- **Testing**: Monthly restore test

### Recovery Procedures

1. Identify backup point
2. Stop application
3. Restore database from backup
4. Verify data integrity
5. Restart application
6. Validate system functionality

## Compliance & Data Privacy

### Data Storage

- Customer data encrypted at rest
- SSL/TLS for data in transit
- Secure password storage (bcrypt)
- Activity logs for audit trail

### Data Retention

- Customer records: Indefinite (business requirement)
- Orders: 7 years (tax compliance)
- Activity logs: 1 year
- POS sessions: 5 years (financial compliance)

## Testing Strategy

### Unit Tests (Recommended)
- Business logic functions
- Utility functions
- Validation schemas

### Integration Tests (Recommended)
- API endpoints
- Database queries
- Authentication flow

### E2E Tests (Recommended)
- Critical user flows
- Order creation
- Customer management
- Pricing updates

---

**Version**: 1.0.0  
**Last Updated**: 2026  
**Maintained By**: Development Team
