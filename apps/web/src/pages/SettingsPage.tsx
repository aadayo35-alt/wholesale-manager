/**
 * Settings page - shop profile configuration and account details.
 *
 * The shop profile drives all branding in the app, so it is editable by the
 * owner without touching the code.
 */
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Check, MapPin, Phone, Save, Store, User } from 'lucide-react';
import { BUSINESS_CATEGORIES } from '@wholesale/constants';
import { shopProfileSchema, type ShopProfileInput } from '@wholesale/validation';
import { ApiError, apiRequest } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { cn } from '@/lib/cn';

export function SettingsPage() {
  const { shop, user, setShop } = useAuth();
  const [saved, setSaved] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const canEdit = user?.role === 'OWNER' || user?.role === 'MANAGER';

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ShopProfileInput>();

  // Populate the form once the shop profile has been loaded from the API.
  useEffect(() => {
    if (!shop) return;
    reset({
      name: shop.name,
      legalName: shop.legalName ?? '',
      ownerName: shop.ownerName,
      phone: shop.phone,
      secondaryPhone: shop.secondaryPhone ?? '',
      email: shop.email ?? '',
      address: shop.address,
      city: shop.city,
      province: shop.province ?? '',
      country: shop.country,
      currency: shop.currency,
      categories: shop.categories,
      taxIdentifier: shop.taxIdentifier ?? '',
      invoicePrefix: shop.invoicePrefix,
      fiscalYearStartMonth: shop.fiscalYearStartMonth,
    });
  }, [shop, reset]);

  const selectedCategories = watch('categories') ?? [];

  const toggleCategory = (category: string): void => {
    const next = selectedCategories.includes(category)
      ? selectedCategories.filter((item) => item !== category)
      : [...selectedCategories, category];
    setValue('categories', next, { shouldDirty: true });
  };

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    setSaved(false);

    const parsed = shopProfileSchema.safeParse(values);
    if (!parsed.success) return;

    try {
      const response = await apiRequest<{ data: typeof shop }>('/shop', {
        method: 'PUT',
        body: parsed.data,
      });
      setShop(response.data!);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 3000);
    } catch (caught) {
      setServerError(
        caught instanceof ApiError ? caught.message : 'Unable to save the shop profile',
      );
    }
  });

  if (!shop) {
    return (
      <Card>
        <CardBody>
          <p className="text-sm text-slate-500">Loading shop profile...</p>
        </CardBody>
      </Card>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Current profile summary */}
      <Card>
        <CardHeader
          title="Shop profile"
          description="This information appears on invoices and throughout the application."
          actions={
            <Badge tone="info">
              <Store className="mr-1 h-3.5 w-3.5" />
              {shop.currency}
            </Badge>
          }
        />
        <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="flex items-start gap-3">
            <Store className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-wide text-slate-500">Shop</p>
              <p className="truncate text-sm font-medium text-navy-900">{shop.name}</p>
              <p className="truncate text-xs text-slate-500">Owner: {shop.ownerName}</p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Phone className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-wide text-slate-500">Contact</p>
              <p className="truncate text-sm font-medium text-navy-900">{shop.phone}</p>
              {shop.secondaryPhone ? (
                <p className="truncate text-xs text-slate-500">{shop.secondaryPhone}</p>
              ) : null}
            </div>
          </div>
          <div className="flex items-start gap-3">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-wide text-slate-500">Address</p>
              <p className="truncate text-sm font-medium text-navy-900">{shop.address}</p>
              <p className="truncate text-xs text-slate-500">
                {shop.city}
                {shop.province ? `, ${shop.province}` : ''}
              </p>
            </div>
          </div>
        </CardBody>
      </Card>

      {/* Editable form */}
      {canEdit ? (
        <Card>
          <CardHeader title="Edit shop details" description="Saved to the installation database." />
          <CardBody>
            <form onSubmit={onSubmit} className="space-y-6" noValidate>
              <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <legend className="sr-only">Shop details</legend>

                <div className="sm:col-span-2">
                  <label htmlFor="name" className="label">
                    Shop name
                  </label>
                  <input id="name" className="input" {...register('name')} />
                  {errors.name ? <p className="mt-1 text-xs text-red-600">{errors.name.message}</p> : null}
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="address" className="label">
                    Address
                  </label>
                  <input id="address" className="input" {...register('address')} />
                  {errors.address ? (
                    <p className="mt-1 text-xs text-red-600">{errors.address.message}</p>
                  ) : null}
                </div>

                <div>
                  <label htmlFor="city" className="label">
                    City
                  </label>
                  <input id="city" className="input" {...register('city')} />
                  {errors.city ? <p className="mt-1 text-xs text-red-600">{errors.city.message}</p> : null}
                </div>

                <div>
                  <label htmlFor="province" className="label">
                    Province / State
                  </label>
                  <input id="province" className="input" {...register('province')} />
                </div>

                <div>
                  <label htmlFor="ownerName" className="label">
                    Owner name
                  </label>
                  <input id="ownerName" className="input" {...register('ownerName')} />
                  {errors.ownerName ? (
                    <p className="mt-1 text-xs text-red-600">{errors.ownerName.message}</p>
                  ) : null}
                </div>

                <div>
                  <label htmlFor="phone" className="label">
                    Primary phone
                  </label>
                  <input id="phone" className="input" {...register('phone')} />
                  {errors.phone ? <p className="mt-1 text-xs text-red-600">{errors.phone.message}</p> : null}
                </div>

                <div>
                  <label htmlFor="secondaryPhone" className="label">
                    Second contact
                  </label>
                  <input id="secondaryPhone" className="input" {...register('secondaryPhone')} />
                  {errors.secondaryPhone ? (
                    <p className="mt-1 text-xs text-red-600">{errors.secondaryPhone.message}</p>
                  ) : null}
                </div>

                <div>
                  <label htmlFor="email" className="label">
                    Email (optional)
                  </label>
                  <input id="email" type="email" className="input" {...register('email')} />
                  {errors.email ? <p className="mt-1 text-xs text-red-600">{errors.email.message}</p> : null}
                </div>

                <div>
                  <label htmlFor="currency" className="label">
                    Currency code
                  </label>
                  <input id="currency" className="input uppercase" {...register('currency')} />
                  {errors.currency ? (
                    <p className="mt-1 text-xs text-red-600">{errors.currency.message}</p>
                  ) : null}
                </div>

                <div>
                  <label htmlFor="invoicePrefix" className="label">
                    Invoice prefix
                  </label>
                  <input id="invoicePrefix" className="input uppercase" {...register('invoicePrefix')} />
                </div>

                <div className="sm:col-span-2">
                  <span className="label">Business categories</span>
                  <div className="flex flex-wrap gap-2">
                    {BUSINESS_CATEGORIES.map((category) => {
                      const active = selectedCategories.includes(category);
                      return (
                        <button
                          key={category}
                          type="button"
                          onClick={() => toggleCategory(category)}
                          className={cn(
                            'rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                            active
                              ? 'border-navy-900 bg-navy-900 text-white'
                              : 'border-slate-300 bg-white text-slate-600 hover:border-navy-400',
                          )}
                        >
                          {category}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </fieldset>

              {serverError ? (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {serverError}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="submit"
                  loading={isSubmitting}
                  leftIcon={<Save className="h-4 w-4" />}
                >
                  Save changes
                </Button>
                {saved ? (
                  <span className="inline-flex items-center gap-1.5 text-sm text-green-700">
                    <Check className="h-4 w-4" /> Saved
                  </span>
                ) : null}
              </div>
            </form>
          </CardBody>
        </Card>
      ) : (
        <Card>
          <CardBody>
            <p className="text-sm text-slate-500">
              Only the owner or a manager can change the shop profile.
            </p>
          </CardBody>
        </Card>
      )}

      {/* Signed-in account */}
      <Card>
        <CardHeader title="Signed-in account" />
        <CardBody className="flex items-center gap-4">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-navy-900 text-sm font-semibold text-white">
            <User className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-navy-900">{user?.name}</p>
            <p className="truncate text-xs text-slate-500">{user?.email}</p>
          </div>
          <Badge tone="info" className="ml-auto">
            {user?.role}
          </Badge>
        </CardBody>
      </Card>
    </div>
  );
}
