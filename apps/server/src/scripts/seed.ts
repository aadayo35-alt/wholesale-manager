/**
 * Seed for a fresh installation.
 *
 * Creates the shop profile, the owner account and the starter list of
 * business categories. Everything is idempotent, so the script can be re-run
 * safely after an update or a restore.
 *
 * The admin password is read from `SEED_ADMIN_PASSWORD`. Change it immediately
 * after the first sign-in.
 *
 * This file is compiled together with the API, so the customer machine does
 * not need a TypeScript loader to create the first owner account.
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { config as loadEnv } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUSINESS_CATEGORIES } from '@wholesale/constants';

// The seed may run on a developer machine (where the configuration lives in
// the repository root) or on a customer machine (where the installer passes
// DATABASE_URL in the environment). Both are supported.
const here = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(here, '../../../..', '.env') });

const prisma = new PrismaClient();

function shopDefaults() {
  return {
    name: process.env.SEED_SHOP_NAME ?? 'Wholesale Manager',
    legalName: process.env.SEED_SHOP_NAME ?? 'Wholesale Manager',
    ownerName: process.env.SEED_ADMIN_NAME ?? 'Owner',
    phone: process.env.SEED_SHOP_PHONE ?? '',
    secondaryPhone: null,
    email: process.env.SEED_SHOP_EMAIL ?? null,
    address: process.env.SEED_SHOP_ADDRESS ?? '',
    city: process.env.SEED_SHOP_CITY ?? '',
    province: null,
    country: process.env.SEED_SHOP_COUNTRY ?? 'Pakistan',
    currency: process.env.SEED_SHOP_CURRENCY ?? 'PKR',
    categories: [...BUSINESS_CATEGORIES],
    taxIdentifier: null,
    invoicePrefix: process.env.SEED_INVOICE_PREFIX ?? 'INV',
    fiscalYearStartMonth: 1,
  };
}

export async function runSeed(): Promise<void> {
  const shop = shopDefaults();
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@wholesale.local').toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'ChangeMe123!';
  const adminName = process.env.SEED_ADMIN_NAME ?? 'Owner';

  const existingShop = await prisma.shop.findFirst({ orderBy: { createdAt: 'asc' } });

  if (!existingShop) {
    await prisma.shop.create({ data: shop });
    console.log(`Created shop profile: ${shop.name}`);
  } else {
    // The shop profile belongs to the customer. The seed never overwrites a
    // value the shop has already filled in - it only fills the empty fields.
    const fill = {
      legalName: existingShop.legalName ?? shop.legalName,
      ownerName: existingShop.ownerName || shop.ownerName,
      phone: existingShop.phone || shop.phone,
      email: existingShop.email ?? shop.email,
      address: existingShop.address || shop.address,
      city: existingShop.city || shop.city,
      invoicePrefix: existingShop.invoicePrefix || shop.invoicePrefix,
    };
    await prisma.shop.update({ where: { id: existingShop.id }, data: fill });
    console.log(`Shop profile is up to date: ${existingShop.name}`);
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
        phone: shop.phone || null,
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

/** Runs the seed and closes the database connection. */
export async function main(): Promise<void> {
  try {
    await runSeed();
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

// The script is started directly on the customer machine, so it runs the seed
// on its own. When it is imported, the caller decides when to run it.
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('/scripts/seed.js')) {
  void main();
}
