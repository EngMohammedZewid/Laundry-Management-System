# Quick Start Guide

Get the Laundry Management System up and running in 5 minutes!

## Prerequisites

- Node.js 18+ installed
- PostgreSQL 12+ running
- Terminal/Command line access

## Step 1: Clone & Install

```bash
# Navigate to project directory
cd /path/to/project

# Install dependencies
npm install
```

## Step 2: Configure Environment

Create a `.env` file in the project root:

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/laundry_db
JWT_SECRET=your-secret-key-change-this-in-production
```

## Step 3: Initialize Database

```bash
# Create database schema
npx drizzle-kit push

# Seed with sample data
npx tsx src/db/seed.ts
```

## Step 4: Start Development Server

```bash
npm run dev
```

Open http://localhost:3000 in your browser.

## Step 5: Login

Use one of the seeded accounts:

| Username | Password | Role |
|----------|----------|------|
| admin | admin123 | Admin |
| manager | manager123 | Manager |
| cashier | cashier123 | Cashier |

## What's Included Out of the Box

✅ **3 Pre-configured Users** (admin, manager, cashier)  
✅ **3 Sample Customers** with contact details  
✅ **4 Services** (Washing, Dry Cleaning, Ironing, Wash & Iron)  
✅ **8 Items** (Shirt, Pants, Dress, Suit, Thobe, Abaya, Curtain, Blanket)  
✅ **Complete Pricing Matrix** (32 service×item combinations)  
✅ **3 Workers** (Washer, Ironer, Driver)  
✅ **Bilingual Support** (English & Arabic)

## Quick Tour

### 1. Dashboard
- View system overview
- Quick action buttons for common tasks
- Statistics at a glance

### 2. Customers
- Add/edit/delete customers
- Search customers by name or phone
- View customer history

### 3. Orders
- Create new orders
- Track order status (Pending → Processing → Ready → Completed)
- Add multiple service items per order
- Automatic pricing from matrix

### 4. Services & Items
- Manage laundry services (bilingual names)
- Manage clothing items (bilingual names)
- Activate/deactivate items

### 5. Pricing
- Interactive pricing matrix
- Click any price to edit inline
- Auto-saved on change

### 6. Language Switching
- Click **عربي/English** in top navigation
- Instant RTL/LTR layout switch
- All text translated

## Common Tasks

### Create a New Customer

1. Go to **Customers**
2. Click **+ Add Customer**
3. Fill in name (required) and optional details
4. Click **Save**

### Create a New Order

1. Go to **Orders** → **+ New Order**
2. Select a customer from dropdown
3. Choose service and item
4. Enter quantity
5. Click **+ Add** to add line item
6. Repeat for multiple items
7. Set delivery method
8. Click **Submit**

### Update Order Status

1. Go to **Orders**
2. Click on an order
3. Change status dropdown
4. Order progresses through workflow

### Adjust Pricing

1. Go to **Pricing**
2. Click on any price in the matrix
3. Enter new value
4. Press Enter or click outside to save

### Switch Language

1. Click **عربي** or **English** button
2. Entire UI switches instantly
3. Preference saved for next visit

## Project Structure

```
src/
├── app/
│   ├── api/              # API routes (backend)
│   ├── dashboard/        # Dashboard pages
│   └── login/            # Login page
├── components/           # React components
├── contexts/             # Auth & Locale contexts
├── db/                   # Database schema & client
└── lib/                  # Utilities & helpers
```

## Key Files

- `src/db/schema.ts` - Database schema definitions
- `src/lib/i18n.ts` - Translation strings
- `src/lib/auth.ts` - Authentication utilities
- `src/app/api/*/route.ts` - API endpoint handlers

## Customization Tips

### Add a New Translation

Edit `src/lib/i18n.ts`:

```typescript
export const translations = {
  en: {
    mySection: {
      myKey: 'My English Text'
    }
  },
  ar: {
    mySection: {
      myKey: 'النص العربي الخاص بي'
    }
  }
};
```

Use in components:
```typescript
const { t } = useLocale();
<p>{t('mySection.myKey')}</p>
```

### Add a New Service

1. Navigate to **Services**
2. Click **+ Add Service**
3. Enter English name
4. Enter Arabic name
5. Optionally add descriptions
6. Click **Save**

### Modify Pricing Formula

Edit `src/db/seed.ts` to change the initial pricing logic:

```typescript
let basePrice = 10;
if (service.nameEn === 'Dry Cleaning') basePrice *= 1.5;
// Add your pricing rules here
```

## Troubleshooting

### "DATABASE_URL is required" error
- Ensure `.env` file exists in project root
- Check `DATABASE_URL` is correctly formatted
- Verify PostgreSQL is running

### "Port 3000 already in use"
```bash
# Kill existing process
lsof -ti:3000 | xargs kill
# Or use different port
PORT=3001 npm run dev
```

### Login not working
- Verify database was seeded (`npx tsx src/db/seed.ts`)
- Check browser console for errors
- Clear browser cookies and try again

### Arabic text not displaying correctly
- Ensure browser supports RTL
- Check font includes Arabic Unicode range
- Verify `dir="rtl"` is set in HTML

## Next Steps

- [ ] Review [README.md](README.md) for detailed features
- [ ] Check [TECHNICAL_SPECS.md](TECHNICAL_SPECS.md) for architecture
- [ ] Read [DEPLOYMENT.md](DEPLOYMENT.md) before going live
- [ ] Customize branding and logo
- [ ] Add your own services and items
- [ ] Configure pricing for your business
- [ ] Create user accounts for your team

## Production Checklist

Before deploying to production:

- [ ] Change JWT_SECRET to a strong random value
- [ ] Update database to production instance
- [ ] Enable HTTPS/SSL
- [ ] Set up automated backups
- [ ] Configure monitoring
- [ ] Change default admin password
- [ ] Review user roles and permissions
- [ ] Test with real data

## Support

- **Documentation**: See README.md
- **Technical Specs**: See TECHNICAL_SPECS.md
- **Deployment**: See DEPLOYMENT.md
- **Issues**: Check application logs

## Screenshots

### Login Screen
- Bilingual login page
- Language toggle
- Demo credentials displayed

### Dashboard
- Statistics overview
- Quick actions
- Recent orders

### Customer Management
- Searchable customer list
- Add/Edit modal forms
- Phone and address tracking

### Order Creation
- Multi-item order form
- Service/item selection
- Automatic price calculation
- Real-time totals

### Pricing Matrix
- Interactive table
- Inline editing
- Service × Item grid
- Visual feedback

---

**You're all set!** 🎉

Start by logging in as **admin/admin123** and exploring the system.
