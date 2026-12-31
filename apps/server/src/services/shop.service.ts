/**
 * Shop configuration service.
 *
 * The shop row is the single source of truth for branding and contact details
 * of an installation. The client never hardcodes these values - it fetches
 * them from the API at boot.
 */
import { prisma } from '../lib/prisma.js';
import { cached, invalidate } from '../lib/cache.js';
import { AppError } from '../lib/errors.js';
import type { BusinessCategory } from '@wholesale/constants';
import type { PublicShopConfig, ShopProfile } from '@wholesale/types';
import { APP_NAME } from '@wholesale/constants';

/** How long the shop profile stays cached. Branding changes very rarely. */
const SHOP_CACHE_TTL_MS = 30_000;
const SHOP_CACHE_KEY = 'shop:profile';

function toShopProfile(shop: {
  id: string;
  name: string;
  legalName: string | null;
  ownerName: string;
  phone: string;
  secondaryPhone: string | null;
  email: string | null;
  address: string;
  city: string;
  province: string | null;
  country: string;
  currency: string;
  categories: string[];
  taxIdentifier: string | null;
  logoUrl: string | null;
  invoicePrefix: string;
  fiscalYearStartMonth: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}): ShopProfile {
  return {
    id: shop.id,
    name: shop.name,
    legalName: shop.legalName,
    ownerName: shop.ownerName,
    phone: shop.phone,
    secondaryPhone: shop.secondaryPhone,
    email: shop.email,
    address: shop.address,
    city: shop.city,
    province: shop.province,
    country: shop.country,
    currency: shop.currency,
    categories: shop.categories as BusinessCategory[],
    taxIdentifier: shop.taxIdentifier,
    logoUrl: shop.logoUrl,
    invoicePrefix: shop.invoicePrefix,
    fiscalYearStartMonth: shop.fiscalYearStartMonth,
    isActive: shop.isActive,
    createdAt: shop.createdAt.toISOString(),
    updatedAt: shop.updatedAt.toISOString(),
  };
}

/**
 * Returns the shop profile. If the installation has not been seeded yet, a
 * default profile is synthesised so the UI can still render.
 */
export async function getShopProfile(): Promise<ShopProfile> {
  return cached(SHOP_CACHE_KEY, SHOP_CACHE_TTL_MS, loadShopProfile);
}

async function loadShopProfile(): Promise<ShopProfile> {
  const shop = await prisma.shop.findFirst({ orderBy: { createdAt: 'asc' } });

  if (!shop) {
    const now = new Date();
    return {
      id: 'unconfigured',
      name: 'Wholesale Manager',
      legalName: null,
      ownerName: '',
      phone: '',
      secondaryPhone: null,
      email: null,
      address: '',
      city: '',
      province: null,
      country: 'Pakistan',
      currency: 'PKR',
      categories: [],
      taxIdentifier: null,
      logoUrl: null,
      invoicePrefix: 'INV',
      fiscalYearStartMonth: 1,
      isActive: true,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
  }

  return toShopProfile(shop);
}

export async function updateShopProfile(input: {
  name: string;
  legalName?: string | null;
  ownerName: string;
  phone: string;
  secondaryPhone?: string | null;
  email?: string | null;
  address: string;
  city: string;
  province?: string | null;
  country: string;
  currency: string;
  categories: string[];
  taxIdentifier?: string | null;
  invoicePrefix: string;
  fiscalYearStartMonth: number;
}): Promise<ShopProfile> {
  const existing = await prisma.shop.findFirst({ orderBy: { createdAt: 'asc' } });

  if (!existing) {
    throw AppError.notFound('This installation has no shop profile to update');
  }

  const shop = await prisma.shop.update({
    where: { id: existing.id },
    data: {
      name: input.name,
      legalName: input.legalName ?? null,
      ownerName: input.ownerName,
      phone: input.phone,
      secondaryPhone: input.secondaryPhone ?? null,
      email: input.email ?? null,
      address: input.address,
      city: input.city,
      province: input.province ?? null,
      country: input.country,
      currency: input.currency.toUpperCase(),
      categories: input.categories,
      taxIdentifier: input.taxIdentifier ?? null,
      invoicePrefix: input.invoicePrefix.toUpperCase(),
      fiscalYearStartMonth: input.fiscalYearStartMonth,
    },
  });

  // The cached profile is stale now, so it is dropped immediately. The next
  // read reloads it from the database.
  invalidate(SHOP_CACHE_KEY);

  return toShopProfile(shop);
}

/** Configuration the client may read before signing in. */
export async function getPublicConfig(): Promise<PublicShopConfig> {
  const shop = await getShopProfile();
  return {
    productName: APP_NAME,
    shop,
    features: {
      products: true,
      sales: true,
      purchases: true,
      inventory: true,
      customers: true,
      suppliers: true,
      reports: true,
      settings: true,
    },
  };
}
