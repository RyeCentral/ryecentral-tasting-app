/**
 * Shopify Customer Service
 *
 * Creates/finds customers in Shopify when they log in via the tasting app.
 *
 * IMPORTANT: Uses the Admin API (not Storefront API) to create customers
 * with send_email_invite: false — this prevents Shopify from sending
 * "Activate your account" emails on every login.
 *
 * If neither SHOPIFY_CLIENT_SECRET nor SHOPIFY_ADMIN_API_TOKEN is configured,
 * customer creation is skipped entirely to avoid triggering unwanted activation emails.
 */

const env = require('../config/env');

const STORE_DOMAIN = env.SHOPIFY_STORE_DOMAIN;
const CONFIGURED = Boolean(env.SHOPIFY_CLIENT_SECRET || env.SHOPIFY_ADMIN_API_TOKEN);
const ADMIN_API_URL = `https://${STORE_DOMAIN}/admin/api/2024-01`;

// Tokens from the client credentials grant last 24 hours; ask again an hour early.
let token = { value: '', until: 0 };

async function adminToken() {
  if (!env.SHOPIFY_CLIENT_SECRET) return env.SHOPIFY_ADMIN_API_TOKEN;
  if (Date.now() < token.until) return token.value;

  const response = await fetch(`https://${STORE_DOMAIN}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: env.SHOPIFY_CLIENT_ID,
      client_secret: env.SHOPIFY_CLIENT_SECRET,
    }).toString(),
  });
  if (!response.ok) throw new Error(`Shopify refused the tasting app's sign-in: ${response.status}`);

  const data = await response.json();
  token = { value: data.access_token, until: Date.now() + (data.expires_in - 3600) * 1000 };
  return token.value;
}

/**
 * In-memory set of emails we've already processed this deploy.
 * Prevents redundant API calls within the same server lifetime.
 */
const knownEmails = new Set();

/**
 * Check if a customer exists via Admin API customer search.
 * Returns the customer object if found, null otherwise.
 */
async function findCustomerByEmail(email) {
  if (!CONFIGURED) return null;

  try {
    const response = await fetch(
      `${ADMIN_API_URL}/customers/search.json?query=email:${encodeURIComponent(email)}&fields=id,email,state`,
      {
        headers: {
          'X-Shopify-Access-Token': await adminToken(),
          'Content-Type': 'application/json',
        },
      }
    );

    if (!response.ok) {
      console.error('Admin API customer search failed:', response.status);
      return null;
    }

    const data = await response.json();
    const customers = data.customers || [];

    // Find exact email match (search can return partial matches)
    return customers.find(c => c.email.toLowerCase() === email.toLowerCase()) || null;
  } catch (err) {
    console.error('Admin API customer search error:', err.message);
    return null;
  }
}

/**
 * Create a customer via Admin API with send_email_invite: false.
 * This creates the customer without triggering any activation emails.
 */
async function createCustomerAdmin(email, name) {
  if (!CONFIGURED) return null;

  try {
    const response = await fetch(`${ADMIN_API_URL}/customers.json`, {
      method: 'POST',
      headers: {
        'X-Shopify-Access-Token': await adminToken(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        customer: {
          email: email,
          // No name given: leave it blank, so emails say "Welcome, friend"
          // and not the first part of the email address.
          ...(name && { first_name: name.first, last_name: name.last }),
          verified_email: true,
          send_email_invite: false,
          email_marketing_consent: {
            state: 'subscribed',
            opt_in_level: 'single_opt_in', // Shopify refuses the customer without it
            consent_updated_at: new Date().toISOString(),
          },
        },
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      // 422 with "has already been taken" means customer exists — that's fine
      const errors = data.errors;
      if (errors?.email && errors.email.some(e => e.includes('taken'))) {
        console.log(`Admin API: customer already exists: ${email}`);
        return { created: false, alreadyExists: true };
      }
      console.error('Admin API customer create failed:', response.status, JSON.stringify(data));
      return { created: false, error: JSON.stringify(data) };
    }

    console.log(`Admin API: customer created (no activation email): ${email}`);
    return { created: true, customer: data.customer };
  } catch (err) {
    console.error('Admin API customer create error:', err.message);
    return { created: false, error: err.message };
  }
}

/**
 * Find or create a Shopify customer for a tasting app user.
 *
 * Uses the Admin API to avoid triggering activation emails.
 * If no Admin API access is configured, silently skips — the tasting app
 * works fine without Shopify customer records.
 *
 * @param {string} email
 * @param {{first: string, last: string}} [name] - Only used for a new customer;
 *   an existing customer's name is never changed.
 */
async function findOrCreateShopifyCustomer(email, name) {
  const cleanEmail = email.toLowerCase().trim();

  // Fast path: in-memory cache
  if (knownEmails.has(cleanEmail)) {
    return { created: false, alreadyKnown: true };
  }

  // If Admin API is not configured, skip customer creation entirely.
  // The Storefront API customerCreate always sends activation emails,
  // so we don't use it.
  if (!CONFIGURED) {
    console.log(`Shopify customer sync skipped (no Admin API access): ${cleanEmail}`);
    knownEmails.add(cleanEmail); // Don't log this message repeatedly
    return { created: false, skipped: true };
  }

  // Check if customer already exists via Admin API
  const existing = await findCustomerByEmail(cleanEmail);
  if (existing) {
    console.log(`Shopify customer already exists: ${cleanEmail} (state: ${existing.state})`);
    knownEmails.add(cleanEmail);
    return { created: false, alreadyExists: true };
  }

  // Customer doesn't exist — create via Admin API (no activation email)
  console.log(`Creating new Shopify customer (Admin API): ${cleanEmail}`);
  const result = await createCustomerAdmin(cleanEmail, name);

  // A failed try isn't remembered, so the next sign-in tries again.
  if (result?.created || result?.alreadyExists) {
    knownEmails.add(cleanEmail);
  }

  return result || { created: false, error: 'Unknown' };
}

/**
 * Check if a customer exists in Shopify.
 * Uses Admin API for reliable detection.
 */
async function customerExists(email) {
  const cleanEmail = email.toLowerCase().trim();

  if (knownEmails.has(cleanEmail)) return true;

  if (!CONFIGURED) {
    // Without Admin API, assume customer exists to prevent
    // any Storefront API calls that could trigger emails
    return true;
  }

  const existing = await findCustomerByEmail(cleanEmail);
  if (existing) {
    knownEmails.add(cleanEmail);
    return true;
  }

  return false;
}

module.exports = { findOrCreateShopifyCustomer, customerExists };
