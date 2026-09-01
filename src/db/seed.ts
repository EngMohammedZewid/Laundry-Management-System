import 'dotenv/config';
import { db } from './index';
import * as schema from './schema';
import { hashPassword } from '@/lib/auth';

export async function seedDatabase() {
  console.log('🌱 Seeding database...');

  try {
    // Create admin user
    const [adminUser] = await db.insert(schema.users).values({
      username: 'admin',
      password: await hashPassword('admin123'),
      fullName: 'System Administrator',
      role: 'admin',
      isActive: true,
    }).returning();
    console.log('✓ Created admin user');

    // Create manager user
    const [managerUser] = await db.insert(schema.users).values({
      username: 'manager',
      password: await hashPassword('manager123'),
      fullName: 'Shop Manager',
      role: 'manager',
      isActive: true,
    }).returning();
    console.log('✓ Created manager user');

    // Create cashier user
    const [cashierUser] = await db.insert(schema.users).values({
      username: 'cashier',
      password: await hashPassword('cashier123'),
      fullName: 'Front Desk Cashier',
      role: 'cashier',
      isActive: true,
    }).returning();
    console.log('✓ Created cashier user');

    // Create sample customers
    const customers = await db.insert(schema.customers).values([
      {
        name: 'Mohammed Ahmed',
        phone: '+966501234567',
        address: 'Riyadh, Al Malaz District',
        notes: 'Regular customer, prefers delivery',
      },
      {
        name: 'Sarah Hassan',
        phone: '+966507654321',
        address: 'Jeddah, Al Hamra District',
        notes: 'VIP customer',
      },
      {
        name: 'Ali Abdullah',
        phone: '+966509876543',
        address: 'Dammam, Al Faisaliyah',
      },
    ]).returning();
    console.log('✓ Created sample customers');

    // Create services
    const servicesList = await db.insert(schema.services).values([
      {
        nameEn: 'Washing',
        nameAr: 'غسيل',
        descriptionEn: 'Standard washing service',
        descriptionAr: 'خدمة الغسيل القياسية',
        isActive: true,
      },
      {
        nameEn: 'Dry Cleaning',
        nameAr: 'تنظيف جاف',
        descriptionEn: 'Professional dry cleaning',
        descriptionAr: 'تنظيف جاف احترافي',
        isActive: true,
      },
      {
        nameEn: 'Ironing',
        nameAr: 'كي',
        descriptionEn: 'Pressing and ironing service',
        descriptionAr: 'خدمة الكي والمكواة',
        isActive: true,
      },
      {
        nameEn: 'Wash & Iron',
        nameAr: 'غسيل وكي',
        descriptionEn: 'Combined washing and ironing',
        descriptionAr: 'غسيل وكي معاً',
        isActive: true,
      },
    ]).returning();
    console.log('✓ Created services');

    // Create items
    const itemsList = await db.insert(schema.items).values([
      {
        nameEn: 'Shirt',
        nameAr: 'قميص',
        categoryEn: 'Clothing',
        categoryAr: 'ملابس',
        isActive: true,
      },
      {
        nameEn: 'Pants',
        nameAr: 'بنطلون',
        categoryEn: 'Clothing',
        categoryAr: 'ملابس',
        isActive: true,
      },
      {
        nameEn: 'Dress',
        nameAr: 'فستان',
        categoryEn: 'Clothing',
        categoryAr: 'ملابس',
        isActive: true,
      },
      {
        nameEn: 'Suit',
        nameAr: 'بدلة',
        categoryEn: 'Clothing',
        categoryAr: 'ملابس',
        isActive: true,
      },
      {
        nameEn: 'Thobe',
        nameAr: 'ثوب',
        categoryEn: 'Traditional',
        categoryAr: 'تقليدي',
        isActive: true,
      },
      {
        nameEn: 'Abaya',
        nameAr: 'عباءة',
        categoryEn: 'Traditional',
        categoryAr: 'تقليدي',
        isActive: true,
      },
      {
        nameEn: 'Curtain',
        nameAr: 'ستارة',
        categoryEn: 'Home',
        categoryAr: 'منزلي',
        isActive: true,
      },
      {
        nameEn: 'Blanket',
        nameAr: 'بطانية',
        categoryEn: 'Home',
        categoryAr: 'منزلي',
        isActive: true,
      },
    ]).returning();
    console.log('✓ Created items');

    // Create pricing matrix
    const pricingData = [];
    for (const service of servicesList) {
      for (const item of itemsList) {
        let basePrice = 10;
        
        // Adjust prices based on service type
        if (service.nameEn === 'Dry Cleaning') basePrice *= 1.5;
        if (service.nameEn === 'Wash & Iron') basePrice *= 1.3;
        if (service.nameEn === 'Ironing') basePrice *= 0.7;
        
        // Adjust prices based on item type
        if (item.nameEn === 'Suit') basePrice *= 2;
        if (item.nameEn === 'Dress') basePrice *= 1.5;
        if (item.nameEn === 'Thobe' || item.nameEn === 'Abaya') basePrice *= 1.2;
        if (item.nameEn === 'Curtain' || item.nameEn === 'Blanket') basePrice *= 2.5;
        
        pricingData.push({
          serviceId: service.id,
          itemId: item.id,
          price: basePrice.toFixed(2),
        });
      }
    }
    await db.insert(schema.servicePricing).values(pricingData);
    console.log('✓ Created pricing matrix');

    // Create workers
    const workersList = await db.insert(schema.workers).values([
      {
        name: 'Hassan Ali',
        phone: '+966502345678',
        role: 'Washer',
        hourlyRate: '15.00',
        monthlyWage: '2500.00',
        isActive: true,
      },
      {
        name: 'Ahmed Mohammed',
        phone: '+966503456789',
        role: 'Ironer',
        hourlyRate: '12.00',
        monthlyWage: '2000.00',
        isActive: true,
      },
      {
        name: 'Khalid Ibrahim',
        phone: '+966504567890',
        role: 'Driver',
        hourlyRate: '10.00',
        monthlyWage: '1800.00',
        isActive: true,
      },
    ]).returning();
    console.log('✓ Created workers');

    console.log('✅ Database seeded successfully!');
    console.log('\nTest credentials:');
    console.log('Admin: username=admin, password=admin123');
    console.log('Manager: username=manager, password=manager123');
    console.log('Cashier: username=cashier, password=cashier123');
  } catch (error) {
    console.error('❌ Error seeding database:', error);
    throw error;
  }
}

// Run seed if called directly
if (require.main === module) {
  seedDatabase()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
