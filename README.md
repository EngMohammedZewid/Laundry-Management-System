# Laundry Management System

A modern, bilingual (English/Arabic) web-based laundry management system built with Next.js, TypeScript, PostgreSQL, and Drizzle ORM.

## 🌟 Features

### Core Functionality

- **Multi-User Authentication & RBAC**
  - JWT-based authentication with secure bcrypt password hashing
  - Four role levels: Admin, Manager, Cashier, Worker
  - Role-based access control for sensitive operations

- **Customer Management**
  - Full CRUD operations for customer records
  - Fast search/autocomplete for quick customer lookup
  - Track customer history and notes

- **Order Lifecycle Management**
  - Create orders with multiple line items (service + item + quantity)
  - Status pipeline: Pending → Processing → Ready → Completed/Cancelled
  - Delivery method tracking (pickup/delivery)
  - Real-time order status updates

- **Service & Item Catalog**
  - Bilingual service definitions (Washing, Dry Cleaning, Ironing, etc.)
  - Bilingual item catalog (Shirt, Pants, Thobe, Abaya, etc.)
  - Category-based organization

- **Dynamic Pricing Matrix**
  - Flexible pricing based on service × item combinations
  - Easy inline editing for price updates
  - Admin/Manager controlled pricing changes

- **POS & Cash Operations** (Foundation)
  - Session-based cash management
  - Transaction tracking (sales, cash in/out)
  - Session reconciliation support

- **Worker Management**
  - Worker profiles with role and wage information
  - Hourly and monthly wage tracking
  - Worker assignment to orders (foundation)

- **Invoicing & Payments** (Foundation)
  - Invoice generation from orders
  - Payment tracking and status management
  - Multiple payment methods support

- **Admin Panel**
  - User management (add, edit, deactivate users)
  - Activity logs for audit trail
  - System information dashboard

### Bilingual Support (English/Arabic)

- **First-Class RTL Support**
  - Proper Arabic RTL rendering across all screens
  - Automatic text direction switching
  - Locale-aware number and currency formatting
  - Locale-aware date formatting

- **Language Switcher**
  - One-click language toggle in navigation
  - Persistent language preference (localStorage)
  - Complete UI translation coverage

## 🏗️ Architecture

### Tech Stack

- **Frontend**: Next.js 16 (App Router), React 19, TypeScript
- **Backend**: Next.js API Routes (server-side)
- **Database**: PostgreSQL with Drizzle ORM
- **Authentication**: JWT with jose, bcrypt for password hashing
- **Styling**: Tailwind CSS 4 with RTL support
- **Forms**: React Hook Form with Zod validation
- **Date Handling**: date-fns

### Database Schema

The system uses a comprehensive relational schema:

- **Users** - Authentication and RBAC
- **Customers** - Customer records
- **Services** - Laundry services (bilingual)
- **Items** - Clothing items (bilingual)
- **Service Pricing** - Dynamic pricing matrix
- **Orders** - Customer orders
- **Order Items** - Order line items
- **Workers** - Staff management
- **Order Workers** - Worker assignments
- **Worker Attendance** - Time tracking
- **Worker Transactions** - Payroll and advances
- **POS Sessions** - Cash register sessions
- **POS Transactions** - Cash transactions
- **Invoices** - Billing
- **Invoice Items** - Invoice line items
- **Invoice Payments** - Payment tracking
- **Activity Logs** - Audit trail

## 🚀 Getting Started

### Prerequisites

- Node.js 18+ 
- PostgreSQL 12+
- npm or yarn

### Installation

1. Clone the repository
2. Install dependencies:
   ```bash
   npm install
   ```

3. Set up environment variables:
   ```bash
   # .env
   DATABASE_URL=postgresql://user:password@localhost:5432/laundry_db
   JWT_SECRET=your-secret-key-change-in-production
   ```

4. Push database schema:
   ```bash
   npx drizzle-kit push
   ```

5. Seed the database:
   ```bash
   npx tsx src/db/seed.ts
   ```

6. Run development server:
   ```bash
   npm run dev
   ```

7. Open http://localhost:3000

### Default Credentials

After seeding, you can log in with:

- **Admin**: `admin` / `admin123`
- **Manager**: `manager` / `manager123`
- **Cashier**: `cashier` / `cashier123`

## 📋 Usage Guide

### Customer Management

1. Navigate to **Customers** from the sidebar
2. Click **+ Add Customer** to create a new customer
3. Fill in customer details (name, phone, address, notes)
4. Use the search bar to quickly find customers
5. Edit or delete customers as needed (deletion requires Manager+ role)

### Service & Item Setup

1. Go to **Services** to add laundry services (e.g., Washing, Dry Cleaning)
2. Go to **Items** to add clothing items (e.g., Shirt, Pants, Thobe)
3. Both require English and Arabic names for bilingual support

### Pricing Configuration

1. Navigate to **Pricing**
2. View the pricing matrix (Services × Items)
3. Click any price to edit inline
4. Press Enter or click outside to save
5. Pricing changes are admin/manager controlled

### Order Creation

1. Click **Orders** → **+ New Order**
2. Select a customer
3. Add line items (service + item + quantity)
4. Prices are auto-populated from the pricing matrix
5. Set delivery method (pickup/delivery)
6. Add notes if needed
7. Submit to create the order

### Order Management

1. View all orders in the **Orders** list
2. Filter by status (Pending, Processing, Ready, Completed)
3. Click an order to view details
4. Update order status as work progresses
5. Mark as completed when delivered

### Language Switching

- Click the **عربي/English** button in the top navigation
- The entire interface switches language and text direction
- Language preference is saved for next visit

## 🔒 Security Features

- **Password Security**: All passwords hashed with bcrypt (10 rounds)
- **JWT Authentication**: Secure token-based auth with 24-hour expiry
- **HTTP-Only Cookies**: Auth tokens stored in secure HTTP-only cookies
- **Role-Based Access Control**: Endpoints protected by role requirements
- **Activity Logging**: Critical actions logged with user, timestamp, and IP
- **Input Validation**: All API inputs validated before processing

## 🌍 Internationalization

The system supports two locales:

- **English (en)**: LTR layout
- **Arabic (ar)**: RTL layout with proper Unicode support

Translations are stored in `src/lib/i18n.ts` with structured keys for easy expansion.

## 📊 API Endpoints

### Authentication
- `POST /api/auth/login` - User login
- `POST /api/auth/logout` - User logout
- `GET /api/auth/me` - Get current user

### Customers
- `GET /api/customers` - List customers (with search)
- `POST /api/customers` - Create customer
- `GET /api/customers/[id]` - Get customer details
- `PUT /api/customers/[id]` - Update customer
- `DELETE /api/customers/[id]` - Delete customer (Manager+)

### Services & Items
- `GET /api/services` - List services
- `POST /api/services` - Create service (Manager+)
- `GET /api/items` - List items
- `POST /api/items` - Create item (Manager+)

### Pricing
- `GET /api/pricing` - Get pricing matrix
- `POST /api/pricing` - Create/update pricing (Manager+)

### Orders
- `GET /api/orders` - List orders (with filters)
- `POST /api/orders` - Create order
- `GET /api/orders/[id]` - Get order details
- `PUT /api/orders/[id]` - Update order status

## 🎨 UI Components

The system uses a consistent design language:

- **Color Scheme**: Blue primary, gray neutrals
- **Typography**: System fonts with proper Arabic support
- **Icons**: Unicode emoji for lightweight icons
- **Responsive**: Mobile-friendly, tablet-optimized for POS
- **Accessibility**: Semantic HTML, ARIA labels where needed

## 📈 Future Enhancements

Planned features for future releases:

- [ ] Complete POS session management with cash reconciliation
- [ ] Worker attendance tracking and payroll calculation
- [ ] Invoice PDF generation and printing
- [ ] SMS/Email notifications for order status
- [ ] Real-time dashboard with WebSocket updates
- [ ] Advanced reporting and analytics
- [ ] Barcode/QR code scanning for order tracking
- [ ] Multi-branch support
- [ ] Mobile app (React Native)
- [ ] Delivery route optimization

## 🛠️ Development

### Project Structure

```
src/
├── app/                    # Next.js app router
│   ├── api/               # API routes
│   ├── dashboard/         # Dashboard pages
│   └── login/             # Login page
├── components/            # React components
├── contexts/              # React contexts (Auth, Locale)
├── db/                    # Database (schema, client, seed)
├── lib/                   # Utilities (auth, i18n, utils)
└── ...
```

### Commands

- `npm run dev` - Start development server
- `npm run build` - Build for production
- `npm run start` - Start production server
- `npm run typecheck` - Run TypeScript type checking
- `npx drizzle-kit push` - Push schema changes to database
- `npx tsx src/db/seed.ts` - Seed database

## 📝 License

This project is proprietary software developed for laundry management operations.

## 🤝 Support

For support, feature requests, or bug reports, please contact the development team.

---

**Built with ❤️ for modern laundry operations**
"# full-stack-laundry-management-system" 
