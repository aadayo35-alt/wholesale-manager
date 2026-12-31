/**
 * Database seed for the first installation.
 *
 * Creates the shop profile, the owner account and a starter catalogue of
 * categories. Everything is idempotent so the seed can be re-run safely.
 *
 * The admin password is read from `SEED_ADMIN_PASSWORD`. Change it immediately
 * after the first login.
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { BUSINESS_CATEGORIES } from '@wholesale/constants';

const prisma = new PrismaClient();

const SHOP = {
  name: 'Muzamil Wholesale Shop',
  legalName: 'Muzamil Wholesale Shop',
  ownerName: 'Muzamil Shaikh',
  phone: '03123256980',
  secondaryPhone: '03327935485',
  email: 'info@muzamilwholesale.local',
  address: 'Near Salam Medical Center, Bakrani Road, Larkana',
  city: 'Larkana',
  province: 'Sindh',
  country: 'Pakistan',
  currency: 'PKR',
  categories: [...BUSINESS_CATEGORIES],
  taxIdentifier: null,
  invoicePrefix: 'MWS',
  fiscalYearStartMonth: 1,
};

async function main(): Promise<void> {
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@muzamilwholesale.local').toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'ChangeMe123!';
  const adminName = process.env.SEED_ADMIN_NAME ?? 'Muzamil Shaikh';

  let shop = await prisma.shop.findFirst({ orderBy: { createdAt: 'asc' } });

  if (!shop) {
    shop = await prisma.shop.create({ data: SHOP });
    console.log(`Created shop profile: ${shop.name}`);
  } else {
    shop = await prisma.shop.update({ where: { id: shop.id }, data: SHOP });
    console.log(`Updated shop profile: ${shop.name}`);
  }

  for (const category of BUSINESS_CATEGORIES) {
    await prisma.category.upsert({
      where: { name: category },
      update: {},
      create: { name: category, description: `${category} products` },
    });
  }
  console.log(`Ensured ${BUSINESS_CATEGORIES.length} categories`);

  const existingAdmin = await prisma.user.findUnique({ where: { email: adminEmail } });
  if (!existingAdmin) {
    const passwordHash = await bcrypt.hash(adminPassword, 12);
    await prisma.user.create({
      data: {
        name: adminName,
        email: adminEmail,
        phone: SHOP.phone,
        passwordHash,
        role: 'OWNER',
        isActive: true,
      },
    });
    console.log(`Created owner account: ${adminEmail}`);
    console.log('Change the default password immediately after the first sign-in.');
  } else {
    console.log(`Owner account already exists: ${adminEmail}`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
