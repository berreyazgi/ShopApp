import { test, expect } from '@playwright/test';

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD;
const customer = {
  email: `e2e-${Date.now()}@example.invalid`,
  password: `E2e${Math.random().toString(36).slice(2, 10)}A1!`, // register form also requires a special char
};

test.describe.configure({ mode: 'serial' });

// Product cards (<article class="plp-card|plp-featured">) navigate via their "İncele" link.
async function openProduct(page, name) {
  await page.goto('/urunler');
  await page.locator('article').filter({ hasText: name }).first().getByRole('link', { name: 'İncele' }).click();
  await expect(page).toHaveURL(/\/urunler\/[0-9a-f-]{36}/);
}

async function login(page, email, password) {
  await page.goto('/giris');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('#login-form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/giris/);
}

test('product listing and product detail render seeded data', async ({ page }) => {
  await page.goto('/urunler');
  await expect(page.getByText('Rüzgar Koşu Ayakkabısı').first()).toBeVisible();
  await expect(page.getByText('Güneş Eşofman Takımı').first()).toBeVisible();
  await openProduct(page, 'Güneş Eşofman Takımı');
  await expect(page.locator('h1')).toContainText('Güneş Eşofman Takımı');
  await expect(page.locator('#pdp-option-Beden')).toBeVisible();
});

test('refreshing nested routes serves the SPA', async ({ page }) => {
  await openProduct(page, 'Bulut Konfor Ayakkabı');
  await page.reload();
  await expect(page.locator('h1')).toContainText('Bulut Konfor Ayakkabı');
  for (const path of ['/kategoriler', '/hakkimizda', '/giris']) {
    const res = await page.goto(path);
    expect(res.status()).toBe(200);
    await expect(page.locator('#router-outlet')).not.toBeEmpty();
  }
});

test('guests are redirected away from protected pages', async ({ page }) => {
  await page.goto('/sepet');
  await expect(page).toHaveURL(/\/giris/);
  await page.goto('/admin/siparisler');
  await expect(page).toHaveURL(/\/giris/);
});

test('customer can register and log in', async ({ page }) => {
  await page.goto('/kayit');
  await page.locator('input[name="firstName"]').fill('Deneme');
  await page.locator('input[name="lastName"]').fill('Müşteri');
  await page.locator('input[name="email"]').fill(customer.email);
  const pw = page.locator('input[type="password"]');
  for (let i = 0; i < await pw.count(); i++) await pw.nth(i).fill(customer.password);
  const terms = page.locator('input[type="checkbox"]');
  for (let i = 0; i < await terms.count(); i++) await terms.nth(i).check();
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/kayit/);

  await page.context().clearCookies();
  await page.evaluate(() => { sessionStorage.clear(); localStorage.clear(); });
  await login(page, customer.email, customer.password);
});

test('customer adds to basket, creates an address, checks out and sees order history', async ({ page }) => {
  await login(page, customer.email, customer.password);

  await openProduct(page, 'Tempo Antrenman Ayakkabısı');
  await page.locator('#pdp-option-Beden').selectOption('42');
  const renk = page.locator('#pdp-option-Renk');
  if (await renk.count()) await renk.selectOption({ index: 1 }).catch(() => {});
  await page.getByRole('button', { name: 'Sepete Ekle' }).click();
  await expect(page.getByText('Sepete Git')).toBeVisible();

  await page.goto('/sepet');
  await expect(page.getByText('Tempo Antrenman Ayakkabısı').first()).toBeVisible();

  // Checkout without an address must be blocked and point to the address form.
  await page.locator('#btn-checkout').click();
  await expect(page.getByRole('dialog')).toBeVisible();

  await page.goto('/profil');
  await page.getByRole('button', { name: 'Yeni Adres Ekle' }).first().click();
  await page.locator('#profile-address-title').fill('Ev');
  await page.locator('#profile-address-ad').fill('Deneme');
  await page.locator('#profile-address-soyad').fill('Müşteri');
  await expect(page.locator('#citySelect option')).not.toHaveCount(1);
  await page.locator('#citySelect').selectOption({ index: 1 });
  await expect(page.locator('#districtSelect option')).not.toHaveCount(1);
  await page.locator('#districtSelect').selectOption({ index: 1 });
  await expect(page.locator('#neighborhoodSelect option')).not.toHaveCount(1);
  await page.locator('#neighborhoodSelect').selectOption({ index: 1 });
  await page.locator('#profile-address-postal').fill('01000');
  await page.locator('#profile-address-phone').fill('5550000000');
  await page.locator('#profile-address-line').fill('Demo Sokak No:1 Daire:2');
  await page.locator('#profile-address-line').locator('xpath=ancestor::form').locator('button[type="submit"]').click();
  await expect(page.getByText('Demo Sokak No:1 Daire:2')).toBeVisible();

  await page.goto('/sepet');
  await page.locator('#btn-checkout').click();
  await expect(page).toHaveURL(/\/siparis-onay\?orderId=[0-9a-f-]{36}/);
  await page.reload(); // confirmation is reload-safe (id lives in the URL)
  await expect(page.getByText('Tempo Antrenman Ayakkabısı').first()).toBeVisible();

  await page.goto('/siparisler');
  await expect(page.locator('.order-card')).toHaveCount(1);
  await expect(page.locator('.orders-empty')).toHaveCount(0);
});

test('customer cannot open the admin panel', async ({ page }) => {
  await login(page, customer.email, customer.password);
  await page.goto('/admin/siparisler');
  await expect(page).toHaveURL(/\/erisim-engellendi/);
});

test('admin logs in and changes an order status', async ({ page }) => {
  test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, 'E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD not set');
  await login(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  await page.goto('/admin/siparisler');
  const select = page.locator('.admin-order-status-select').first();
  await expect(select).toBeVisible();
  const saved = page.waitForResponse((r) => /\/api\/admin\/siparisler\/.+\/durum/.test(r.url()) && r.request().method() === 'PUT');
  await select.selectOption({ label: 'Kargoda' });
  expect((await saved).status()).toBeLessThan(300);
  await page.reload();
  await expect(page.locator('.admin-order-status-select').first()).toHaveValue(await select.inputValue());
});
