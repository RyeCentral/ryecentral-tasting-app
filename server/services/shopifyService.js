/**
 * Shopify Product Service
 * Pulls rye whiskey review products from RyeCentral's Shopify store.
 *
 * Uses the public Online Store REST endpoints to fetch products from the
 * "Rye Whiskey Reviews" collection. This ensures ALL products published to the
 * Online Store are visible, regardless of custom app channel publishing.
 *
 * Review products contain all tasting data (flavor profile, nose/palate notes,
 * community score, quick facts) embedded in the product body_html/descriptionHtml.
 *
 * This service parses that HTML to extract structured tasting data.
 */

const config = require('../config/env');
const { familiesIn, hintsIn, namedIn } = require('./fairNotes');

const STOREFRONT_API_URL = `https://${config.SHOPIFY_STORE_DOMAIN}/api/2025-01/graphql.json`;
const PUBLIC_STORE_URL = `https://${config.SHOPIFY_PUBLIC_DOMAIN}`;
const COLLECTION_HANDLE = 'rye-whiskey-reviews';

// ── Storefront API Query ─────────────────────────────────

/**
 * Execute a Storefront API GraphQL query
 */
async function storefrontQuery(query, variables = {}) {
  const response = await fetch(STOREFRONT_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Storefront-Access-Token': config.SHOPIFY_STOREFRONT_TOKEN,
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    console.error('Shopify API error:', response.status, response.statusText, errBody);
    throw new Error(`Shopify API error: ${response.status} ${response.statusText}`);
  }

  const json = await response.json();
  if (json.errors) {
    throw new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`);
  }

  return json.data;
}

// ── Product Queries ──────────────────────────────────────

// handle -> { score, tags, at }. Read from live product pages.
const pageDataCache = new Map();
const PAGE_DATA_TTL = 6 * 60 * 60 * 1000; // 6 hours

/**
 * Read what a live review page shows from its metafields:
 *  - the community (consensus) score, e.g. aria-label "RyeCentral Consensus Score 3.7 out of 5"
 *  - the top flavor tags (rc-strip-tag), which come from profile_flavor_notes
 */
async function fetchPageCommunityData(handle) {
  const cached = pageDataCache.get(handle);
  if (cached && Date.now() - cached.at < PAGE_DATA_TTL) return cached;
  let score = null;
  let tags = [];
  try {
    const res = await fetch(`${PUBLIC_STORE_URL}/products/${handle}`);
    if (res.ok) {
      const html = await res.text();
      const m = html.match(/Consensus Score\s+(\d(?:\.\d{1,2})?)\s*(?:out of|\/)\s*5/i)
        || html.match(/rc-comm-big-score[^>]*>\s*(\d(?:\.\d{1,2})?)\s*</i);
      if (m) score = parseFloat(m[1]);
      const strip = html.match(/class="rc-strip-tags">([\s\S]*?)<\/div>/i);
      if (strip) {
        tags = [...strip[1].matchAll(/rc-strip-tag">([^<]+)</g)]
          .map((t) => t[1].trim().toLowerCase())
          .filter(Boolean);
      }
    }
  } catch (err) {
    console.warn('Community data page read failed for', handle, err.message);
  }
  const entry = { score, tags, at: Date.now() };
  pageDataCache.set(handle, entry);
  return entry;
}

/**
 * Products missing from the Storefront channel come from REST, which has no
 * metafields: their score was 0 and their palate notes were guessed from the
 * prose (e.g. "creamy"). Use what the live page shows instead.
 */
async function fillFromLivePages(products) {
  const todo = products.filter((p) => p?.community && p.handle && (!p.community.score || !p.community.palateFromMetafield));
  let i = 0;
  let filledScore = 0;
  let filledTags = 0;
  const worker = async () => {
    while (i < todo.length) {
      const p = todo[i++];
      const d = await fetchPageCommunityData(p.handle);
      if (d.score != null && !p.community.score) { p.community.score = d.score; filledScore++; }
      // The page's top-flavor tags are rendered from profile_flavor_notes
      if (d.tags.length) { p.community.palateNotes = d.tags; p.community.palateFromMetafield = true; filledTags++; }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  console.log(`Live pages: score for ${filledScore}, flavor tags for ${filledTags} of ${todo.length} REST products`);
}

/**
 * Fetch all review products (rye whiskey reviews on RyeCentral)
 */
async function getReviewProducts(first = 50, cursor = null) {
  const query = `
    query GetReviewProducts($first: Int!, $after: String) {
      products(first: $first, after: $after, query: "product_type:'Rye Whiskey Review' OR tag:'Rye Whiskey Reviews'") {
        edges {
          cursor
          node {
            id
            title
            handle
            description
            descriptionHtml
          metafield(namespace: "ryecentral", key: "profile_flavor_notes") {
            references(first: 50) {
              edges {
                node {
                  ... on Metaobject {
                    fields {
                      key
                      value
                    }
                  }
                }
              }
            }
          }
            noseProfile: metafield(namespace: "ryecentral", key: "profile_nose_notes") {
              references(first: 50) {
                edges {
                  node {
                    ... on Metaobject {
                      fields {
                        key
                        value
                      }
                    }
                  }
                }
              }
            }
            mfSweetness: metafield(namespace: "ryecentral", key: "profile_sweetness") { value }
            mfRyeSpice: metafield(namespace: "ryecentral", key: "profile_rye_spice") { value }
            mfHerbalMint: metafield(namespace: "ryecentral", key: "profile_herbal_mint") { value }
            mfFruit: metafield(namespace: "ryecentral", key: "profile_fruit") { value }
            mfOakVanilla: metafield(namespace: "ryecentral", key: "profile_oak_vanilla") { value }
            mfBody: metafield(namespace: "ryecentral", key: "profile_body") { value }
            mfHeat: metafield(namespace: "ryecentral", key: "profile_heat") { value }
            mfFinishLength: metafield(namespace: "ryecentral", key: "profile_finish_length") { value }
            mfCommunityScore: metafield(namespace: "ryecentral", key: "community_score") { value }
            mfCommunityRatingCount: metafield(namespace: "ryecentral", key: "community_rating_count") { value }
            productType
            tags
            vendor
            images(first: 1) {
              edges {
                node {
                  url
                  altText
                }
              }
            }
            priceRange {
              minVariantPrice {
                amount
                currencyCode
              }
            }
          }
        }
        pageInfo {
          hasNextPage
          endCursor
        }
      }
    }
  `;

  const data = await storefrontQuery(query, { first, after: cursor });
  return data.products;
}

/**
 * Fetch all products from a collection via the public Online Store REST endpoint.
 * This works for ANY product published to the Online Store — no custom app
 * channel publishing required. Supports pagination via page param (max 250/page).
 */
async function getCollectionProductsREST(collectionHandle = COLLECTION_HANDLE) {
  const allProducts = [];
  let page = 1;
  let hasMore = true;

  while (hasMore) {
    const url = `${PUBLIC_STORE_URL}/collections/${collectionHandle}/products.json?limit=250&page=${page}`;
    const response = await fetch(url);

    if (!response.ok) {
      console.error('REST API error:', response.status, response.statusText, url);
      throw new Error(`REST API error: ${response.status} ${response.statusText}`);
    }

    const json = await response.json();
    const products = json.products || [];
    allProducts.push(...products);

    // If we got fewer than 250, we've reached the end
    hasMore = products.length === 250;
    page++;
  }

  console.log(`Fetched ${allProducts.length} products from collection "${collectionHandle}" via REST`);
  return allProducts;
}

/**
 * Fetch a single review product by handle (URL slug)
 */
async function getProductByHandle(handle) {
  const query = `
    query GetProduct($handle: String!) {
      productByHandle(handle: $handle) {
        id
        title
        handle
        description
        descriptionHtml
          metafield(namespace: "ryecentral", key: "profile_flavor_notes") {
            references(first: 50) {
              edges {
                node {
                  ... on Metaobject {
                    fields {
                      key
                      value
                    }
                  }
                }
              }
            }
          }
        noseProfile: metafield(namespace: "ryecentral", key: "profile_nose_notes") {
          references(first: 50) {
            edges {
              node {
                ... on Metaobject {
                  fields {
                    key
                    value
                  }
                }
              }
            }
          }
        }
        mfCommunityScore: metafield(namespace: "ryecentral", key: "community_score") { value }
        mfCommunityRatingCount: metafield(namespace: "ryecentral", key: "community_rating_count") { value }
        productType
        tags
        vendor
        images(first: 3) {
          edges {
            node {
              url
              altText
            }
          }
        }
        priceRange {
          minVariantPrice {
            amount
            currencyCode
          }
        }
      }
    }
  `;

  const data = await storefrontQuery(query, { handle });
  return data.productByHandle;
}

// ── HTML Parsing Utilities ───────────────────────────────

/**
 * Strip HTML tags from a string
 */
function stripHtml(html) {
  return html.replace(/<[^>]*>/g, '').trim();
}

/**
 * Extract text content after a bold label like "<strong>Label:</strong> value"
 * or "<b>Label:</b> value"
 * Returns just the value part.
 */
function extractAfterLabel(html, label) {
  // Match both <strong> and <b> tags, with or without colon (inside or outside tag)
  const patterns = [
    new RegExp(`<(?:strong|b)>${label}:?</(?:strong|b)>\\s*(.+?)(?=</li>|$)`, 'is'),
    new RegExp(`<(?:strong|b)>${label}:?\\s*</(?:strong|b)>\\s*(.+?)(?=</li>|$)`, 'is'),
    // V3: colon outside the tag: <b>Label</b>: value
    new RegExp(`<(?:strong|b)>${label}</(?:strong|b)>:?\\s*(.+?)(?=</li>|$)`, 'is'),
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) {
      return stripHtml(match[1]).trim();
    }
  }
  return null;
}

/** The words of a review page: no styles, scripts, tags or alt text. */
function readReviewText(html) {
  return String(html || '')
    .replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&(?:rsquo|#39|#8217);/g, "'")
    .replace(/\s+/g, ' ');
}

/**
 * Parse the "Flavor Profile at a Glance" section from descriptionHtml.
 *
 * Expected format (V1 uses <b>, V2 uses <strong>):
 *   <h2>Flavor Profile at a Glance</h2>
 *   <ul>
 *     <li><strong>Sweetness:</strong> 5/10</li>
 *     <li><strong>Rye spice (pepper/baking spice):</strong> 8/10</li>
 *     ...
 *   </ul>
 *
 * Returns an object like: { sweetness: 5, ryeSpice: 8, herbalMint: 7, ... }
 */
function parseFlavorProfile(html) {
  const profile = {
    sweetness: null,
    ryeSpice: null,
    herbalMint: null,
    fruit: null,
    oakVanilla: null,
    body: null,
    heat: null,
    finishLength: null,
  };

  // ── V2 format: .rc-flavor-row > .rc-flavor-label + .rc-flavor-val ──
  if (html.includes('rc-flavor-row')) {
    // Match each flavor row: label text and value text
    const rowPattern = /rc-flavor-label[^>]*>([^<]+)<\/div>[\s\S]*?rc-flavor-val[^>]*>(\d+(?:\.\d+)?)<\/div>/gi;
    let match;
    while ((match = rowPattern.exec(html)) !== null) {
      const label = match[1].trim().toLowerCase();
      const value = parseFloat(match[2]);
      if (label.includes('sweetness')) profile.sweetness = value;
      else if (label.includes('rye') || label.includes('spice')) profile.ryeSpice = value;
      else if (label.includes('herbal') || label.includes('mint')) profile.herbalMint = value;
      else if (label.includes('fruit')) profile.fruit = value;
      else if (label.includes('oak') || label.includes('vanilla')) profile.oakVanilla = value;
      else if (label.includes('body')) profile.body = value;
      else if (label.includes('heat')) profile.heat = value;
      else if (label.includes('finish')) profile.finishLength = value;
    }
    if (Object.values(profile).some((v) => v !== null)) return profile;
  }

  // ── V1 format: <ul> with <strong>Label:</strong> N/10 ──
  const flavorIdx = html.indexOf('Flavor Profile');
  if (flavorIdx === -1) return profile;

  // Get the <ul> block after the heading
  const sectionEnd = html.indexOf('</ul>', flavorIdx);
  if (sectionEnd === -1) return profile;

  const section = html.substring(flavorIdx, sectionEnd + 5);

  // Extract each score — match pattern "Label: N/10" with various label formats
  const scorePatterns = [
    { key: 'sweetness', pattern: /Sweetness[^:]*:\s*<\/(?:strong|b)>\s*(\d+(?:\.\d+)?)\s*\/\s*10/i },
    { key: 'ryeSpice', pattern: /(?:Rye\s*[Ss]pice|Spice)[^:]*:\s*<\/(?:strong|b)>\s*(\d+(?:\.\d+)?)\s*\/\s*10/i },
    { key: 'herbalMint', pattern: /Herbal[^:]*:\s*<\/(?:strong|b)>\s*(\d+(?:\.\d+)?)\s*\/\s*10/i },
    { key: 'fruit', pattern: /Fruit[^:]*:\s*<\/(?:strong|b)>\s*(\d+(?:\.\d+)?)\s*\/\s*10/i },
    { key: 'oakVanilla', pattern: /Oak[^:]*:\s*<\/(?:strong|b)>\s*(\d+(?:\.\d+)?)\s*\/\s*10/i },
    { key: 'body', pattern: /Body[^:]*:\s*<\/(?:strong|b)>\s*(\d+(?:\.\d+)?)\s*\/\s*10/i },
    { key: 'heat', pattern: /Heat[^:]*:\s*<\/(?:strong|b)>\s*(\d+(?:\.\d+)?)\s*\/\s*10/i },
    { key: 'finishLength', pattern: /Finish[^:]*:\s*<\/(?:strong|b)>\s*(\d+(?:\.\d+)?)\s*\/\s*10/i },
  ];

  for (const { key, pattern } of scorePatterns) {
    const match = section.match(pattern);
    if (match) {
      profile[key] = parseFloat(match[1]);
    }
  }

  // Fallback: try matching without the closing tag (plain text format)
  if (Object.values(profile).every((v) => v === null)) {
    const plainPatterns = [
      { key: 'sweetness', pattern: /Sweetness[^0-9]*(\d+(?:\.\d+)?)\s*\/\s*10/i },
      { key: 'ryeSpice', pattern: /(?:Rye\s*)?[Ss]pice[^0-9]*(\d+(?:\.\d+)?)\s*\/\s*10/i },
      { key: 'herbalMint', pattern: /Herbal[^0-9]*(\d+(?:\.\d+)?)\s*\/\s*10/i },
      { key: 'fruit', pattern: /Fruit[^0-9]*(\d+(?:\.\d+)?)\s*\/\s*10/i },
      { key: 'oakVanilla', pattern: /Oak[^0-9]*(\d+(?:\.\d+)?)\s*\/\s*10/i },
      { key: 'body', pattern: /Body[^0-9]*(\d+(?:\.\d+)?)\s*\/\s*10/i },
      { key: 'heat', pattern: /Heat[^0-9]*(\d+(?:\.\d+)?)\s*\/\s*10/i },
      { key: 'finishLength', pattern: /Finish[^0-9]*(\d+(?:\.\d+)?)\s*\/\s*10/i },
    ];

    for (const { key, pattern } of plainPatterns) {
      const match = section.match(pattern);
      if (match) {
        profile[key] = parseFloat(match[1]);
      }
    }
  }

  return profile;
}

/**
 * Parse nose, palate, and finish tasting notes from descriptionHtml.
 *
 * V1 format (short):
 *   <b>Nose:</b> Honey, vanilla, clover, earthiness.
 *
 * V2 format (paragraph):
 *   <strong>Nose:</strong> Intensely aromatic with layers of grassy rye...
 *
 * Returns { nose: "...", palate: "...", finish: "..." }
 */
function parseTastingNotes(html) {
  const notes = {
    nose: null,
    palate: null,
    finish: null,
  };

  // ── V2 format: .rc-tasting-card > h4 (Nose/Palate/Finish) + p (notes text) ──
  if (html.includes('rc-tasting-card')) {
    const cardPattern = /rc-tasting-card[^>]*>[\s\S]*?<h4[^>]*>([^<]+)<\/h4>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/gi;
    let match;
    while ((match = cardPattern.exec(html)) !== null) {
      const label = match[1].trim().toLowerCase();
      const text = stripHtml(match[2]).trim();
      if (label.includes('nose')) notes.nose = text;
      else if (label.includes('palate')) notes.palate = text;
      else if (label.includes('finish')) notes.finish = text;
    }
    if (notes.nose || notes.palate || notes.finish) return notes;
  }

  // ── V3 format: <p><b>Nose:</b></p><ul><li>item</li>...</ul> ──
  // (notes as list items rather than prose)
  const tastesLikeIdx = html.indexOf('Tastes Like');
  if (tastesLikeIdx > -1) {
    const searchSection = html.substring(tastesLikeIdx, tastesLikeIdx + 5000);
    for (const key of ['nose', 'palate', 'finish']) {
      const label = key.charAt(0).toUpperCase() + key.slice(1);
      // Match: <b>Nose:</b></p> followed by <ul>...<li>items</li>...</ul>
      const listPattern = new RegExp(
        `<(?:b|strong)>${label}:?</(?:b|strong)>[\\s\\S]*?<ul>([\\s\\S]*?)</ul>`,
        'i'
      );
      const listMatch = searchSection.match(listPattern);
      if (listMatch) {
        // Extract all <li> contents and join them
        const liPattern = /<li>([\s\S]*?)<\/li>/gi;
        const items = [];
        let liMatch;
        while ((liMatch = liPattern.exec(listMatch[1])) !== null) {
          const text = stripHtml(liMatch[1]).trim();
          if (text) items.push(text);
        }
        if (items.length > 0) {
          notes[key] = items.join(', ');
        }
      }
    }
    if (notes.nose || notes.palate || notes.finish) return notes;
  }

  // ── V1 format: <strong>Nose:</strong> text ──
  let searchHtml = html;
  if (tastesLikeIdx > -1) {
    searchHtml = html.substring(tastesLikeIdx, tastesLikeIdx + 5000);
  }

  for (const key of ['nose', 'palate', 'finish']) {
    const label = key.charAt(0).toUpperCase() + key.slice(1);
    const value = extractAfterLabel(searchHtml, label);
    if (value) {
      notes[key] = value;
    }
  }

  return notes;
}

/**
 * Extract individual tasting note keywords from prose tasting notes.
 * Parses phrases like "honey, vanilla, clover" or detects note words
 * in longer paragraphs.
 *
 * Returns an array of note strings.
 */
function extractNoteKeywords(noteText) {
  if (!noteText) return [];

  // Common rye whiskey tasting note vocabulary
  const knownNotes = [
    'caramel', 'vanilla', 'cinnamon', 'black pepper', 'clove', 'nutmeg',
    'oak', 'honey', 'maple', 'brown sugar', 'toffee', 'butterscotch',
    'cherry', 'apple', 'pear', 'dried fruit', 'raisin', 'citrus',
    'orange peel', 'dark chocolate', 'chocolate', 'cocoa', 'leather', 'tobacco',
    'smoke', 'char', 'mint', 'herbal', 'dill', 'anise', 'licorice',
    'baking spice', 'allspice', 'ginger', 'floral', 'rose', 'grass',
    'grain', 'bread', 'corn', 'rye spice', 'white pepper', 'molasses',
    'walnut', 'almond', 'pecan', 'coconut', 'banana', 'tropical fruit',
    'stone fruit', 'peach', 'apricot', 'plum', 'fig', 'date',
    'pepper', 'spice', 'earthy', 'earthiness', 'clover', 'toasted oak',
    'barrel char', 'charred oak', 'grassy', 'pine', 'sassafras',
    'gentian', 'menthol', 'cream', 'creamy', 'butter', 'nuts', 'spiced nuts',
    'dark cherries', 'cherries', 'cocoa powder', 'vanilla extract',
  ];

  const lowerText = noteText.toLowerCase();
  const found = [];

  // Sort by length descending so longer phrases match first (e.g., "dark chocolate" before "chocolate")
  const sortedNotes = [...knownNotes].sort((a, b) => b.length - a.length);

  for (const note of sortedNotes) {
    // Use word boundary matching to avoid partial matches (e.g., "clove" in "clover")
    const regex = new RegExp(`\\b${note.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (regex.test(lowerText)) {
      // Avoid duplicates from overlapping terms
      if (!found.some((f) => f.includes(note) || note.includes(f))) {
        found.push(note);
      }
    }
  }

  return found;
}

/**
 * Extract "Top Reported Flavors" pill text from the community section HTML.
 * These are <span class="rc-flavor-tag"> elements in the product description.
 */
function extractTopReportedFlavors(html) {
  if (!html) return [];
  const regex = /<span[^>]*class="[^"]*rc-flavor-tag[^"]*"[^>]*>(.*?)<\/span>/gi;
  const flavors = [];
  let m;
  while ((m = regex.exec(html)) !== null) {
    const text = m[1].replace(/<[^>]*>/g, '').trim();
    if (text) flavors.push(text);
  }
  return flavors;
}


/**
 * Parse the Community Score from descriptionHtml.
 *
 * Expected format:
 *   <h3>Community Score: 3.7 (based on aggregated reviewer ratings)</h3>
 *   or
 *   <h3><strong>Community Score: 4.3 based on 150 ratings</strong></h3>
 *
 * Returns a number (e.g., 3.7) or null.
 */
function parseCommunityScore(html) {
  // V2 format: <div class="rc-comm-big-score">3.9</div>
  const v2Match = html.match(/rc-comm-big-score[^>]*>(\d+(?:\.\d+)?)\s*<\/div>/i);
  if (v2Match) return parseFloat(v2Match[1]);

  // V1 format: "Community Score: 3.7"
  const v1Match = html.match(/Community Score:\s*(\d+(?:\.\d+)?)/i);
  if (v1Match) return parseFloat(v1Match[1]);

  // V3 format: "<b>Score:</b> 4.5 (based on N ratings)" under Community Score heading
  const commIdx = html.indexOf('Community Score');
  if (commIdx > -1) {
    const section = html.substring(commIdx, commIdx + 500);
    const scoreMatch = section.match(/Score:?\s*<\/(?:b|strong)>\s*(\d+(?:\.\d+)?)/i);
    if (scoreMatch) return parseFloat(scoreMatch[1]);
  }

  return null;
}

/**
 * Parse Quick Facts (proof, age, mash bill, price) from descriptionHtml.
 *
 * Expected format:
 *   <h2>Quick Facts</h2>
 *   <ul>
 *     <li><strong>Proof/ABV:</strong> 100 Proof (50% ABV)</li>
 *     <li><strong>Age:</strong> 10 Years</li>
 *     <li><strong>Mash bill:</strong> 100% Rye</li>
 *     <li><strong>Typical price:</strong> $79.99 SRP</li>
 *   </ul>
 */
function parseQuickFacts(html) {
  const facts = {
    proof: null,
    age: null,
    mashBill: null,
    typicalPrice: null,
    whatItIs: null,
  };

  // ── V2 format: .rc-fact-item > .rc-fact-label + .rc-fact-value ──
  if (html.includes('rc-fact-item')) {
    const factPattern = /rc-fact-label[^>]*>([^<]+)<\/div>[\s\S]*?rc-fact-value[^>]*>([\s\S]*?)<\/div>/gi;
    let match;
    while ((match = factPattern.exec(html)) !== null) {
      const label = match[1].trim().toLowerCase();
      const value = stripHtml(match[2]).trim();
      if (label.includes('proof') || label.includes('abv')) facts.proof = value;
      else if (label === 'age') facts.age = value;
      else if (label.includes('mash')) facts.mashBill = value;
      else if (label.includes('price')) {
        facts.typicalPrice = value;
        const priceMatch = value.match(/\$(\d+(?:\.\d+)?)/);
        if (priceMatch) facts.retailPriceNum = parseFloat(priceMatch[1]);
      }
      else if (label.includes('type') || label.includes('what')) facts.whatItIs = value;
    }
    if (facts.proof || facts.age || facts.mashBill) return facts;
  }

  // ── V1/V3 format: <strong>Label:</strong> or <b>Label</b>: value in <ul>/<li> ──
  // V1 uses "Quick Facts", V3 uses "At-a-glance"
  let factsIdx = html.indexOf('Quick Facts');
  if (factsIdx === -1) factsIdx = html.indexOf('At-a-glance');
  if (factsIdx === -1) return facts;

  const sectionEnd = html.indexOf('</ul>', factsIdx);
  if (sectionEnd === -1) return facts;

  const section = html.substring(factsIdx, sectionEnd + 5);

  facts.whatItIs = extractAfterLabel(section, 'What it is');
  facts.proof = extractAfterLabel(section, 'Proof/ABV') || extractAfterLabel(section, 'Proof');
  facts.age = extractAfterLabel(section, 'Age');
  facts.mashBill = extractAfterLabel(section, 'Mash bill') || extractAfterLabel(section, 'Mashbill');

  const priceText = extractAfterLabel(section, 'Typical price') || extractAfterLabel(section, 'Price');
  if (priceText) {
    facts.typicalPrice = priceText;
    const priceMatch = priceText.match(/\$(\d+(?:\.\d+)?)/);
    if (priceMatch) {
      facts.retailPriceNum = parseFloat(priceMatch[1]);
    }
  }

  return facts;
}

// ── Transform Product ────────────────────────────────────

/**
 * Transform raw Shopify product into our tasting app format.
 * Supports both REST API format (body_html, images array) and
 * GraphQL Storefront API format (descriptionHtml, images.edges).
 */
function transformToTastingProduct(shopifyProduct) {
  if (!shopifyProduct) return null;

  // Handle both REST (body_html) and GraphQL (descriptionHtml) formats
  const html = shopifyProduct.descriptionHtml || shopifyProduct.body_html || '';

  // Handle both REST (images array) and GraphQL (images.edges) formats
  let image = null;
  if (shopifyProduct.images?.edges?.[0]?.node) {
    // GraphQL format
    const node = shopifyProduct.images.edges[0].node;
    image = { url: node.url, alt: node.altText };
  } else if (shopifyProduct.images?.[0]) {
    // REST format
    const img = shopifyProduct.images[0];
    image = { url: img.src, alt: img.alt || shopifyProduct.title };
  }

  // Handle price from REST (variants[0].price) or GraphQL (priceRange)
  const restPrice = shopifyProduct.variants?.[0]?.price
    ? parseFloat(shopifyProduct.variants[0].price)
    : null;
  const graphqlPrice = shopifyProduct.priceRange?.minVariantPrice?.amount
    ? parseFloat(shopifyProduct.priceRange.minVariantPrice.amount)
    : null;

  // Handle tags — REST returns array of strings, GraphQL also returns array
  const tags = shopifyProduct.tags || [];

  // Handle ID — REST returns numeric, GraphQL returns gid://shopify/Product/xxx
  // Normalize to gid format for consistency
  const id = typeof shopifyProduct.id === 'number'
    ? `gid://shopify/Product/${shopifyProduct.id}`
    : shopifyProduct.id;

  // Parse flavor profile from metafields (source of truth), fall back to HTML
  const metafieldFlavorProfile = {
    sweetness: shopifyProduct.mfSweetness ? parseFloat(shopifyProduct.mfSweetness.value) : null,
    ryeSpice: shopifyProduct.mfRyeSpice ? parseFloat(shopifyProduct.mfRyeSpice.value) : null,
    herbalMint: shopifyProduct.mfHerbalMint ? parseFloat(shopifyProduct.mfHerbalMint.value) : null,
    fruit: shopifyProduct.mfFruit ? parseFloat(shopifyProduct.mfFruit.value) : null,
    oakVanilla: shopifyProduct.mfOakVanilla ? parseFloat(shopifyProduct.mfOakVanilla.value) : null,
    body: shopifyProduct.mfBody ? parseFloat(shopifyProduct.mfBody.value) : null,
    heat: shopifyProduct.mfHeat ? parseFloat(shopifyProduct.mfHeat.value) : null,
    finishLength: shopifyProduct.mfFinishLength ? parseFloat(shopifyProduct.mfFinishLength.value) : null,
  };
  const hasMetafieldProfile = Object.values(metafieldFlavorProfile).some(v => v !== null);
  const htmlFlavorProfile = parseFlavorProfile(html);
  const flavorProfile = hasMetafieldProfile ? metafieldFlavorProfile : htmlFlavorProfile;
  const tastingNotes = parseTastingNotes(html);

  // Community score: metafield is source of truth, fall back to HTML parsing
  const metafieldCommunityScore = shopifyProduct.mfCommunityScore
    ? parseFloat(shopifyProduct.mfCommunityScore.value)
    : null;
  const communityScore = metafieldCommunityScore !== null ? metafieldCommunityScore : parseCommunityScore(html);

  // Community rating count: metafield is source of truth
  const communityRatingCount = shopifyProduct.mfCommunityRatingCount
    ? parseInt(shopifyProduct.mfCommunityRatingCount.value, 10)
    : null;

  const quickFacts = parseQuickFacts(html);

  // Flavour families the review itself mentions, so the pill boxes never offer
  // one of them as a wrong note
  const reviewText = readReviewText(html);

  // Extract individual note keywords for the pill-box game

    // Extract flavor notes from profile_flavor_notes metafield (priority source for palate pills)
    let metafieldFlavorNotes = [];
    const flavorMeta = shopifyProduct.metafield;
    if (flavorMeta && flavorMeta.references && flavorMeta.references.edges) {
      metafieldFlavorNotes = flavorMeta.references.edges
        .map(edge => {
          const fields = edge.node && edge.node.fields;
          if (!fields) return null;
          const nameField = fields.find(f => f.key === 'display_name' || f.key === 'title' || f.key === 'name');
          return nameField ? nameField.value : null;
        })
        .filter(Boolean);
    }

    // Extract nose notes from profile_nose_notes metafield (priority source for nose pills)
    let metafieldNoseNotes = [];
    const noseMeta = shopifyProduct.noseProfile;
    if (noseMeta && noseMeta.references && noseMeta.references.edges) {
      metafieldNoseNotes = noseMeta.references.edges
        .map(edge => {
          const fields = edge.node && edge.node.fields;
          if (!fields) return null;
          const nameField = fields.find(f => f.key === 'display_name' || f.key === 'title' || f.key === 'name');
          return nameField ? nameField.value : null;
        })
        .filter(Boolean);
    }

    // Fallback: extract "Top Reported Flavors" pills from community section HTML
    const topReportedFlavors = extractTopReportedFlavors(html);

  const noseNotes = metafieldNoseNotes.length > 0 ? metafieldNoseNotes : extractNoteKeywords(tastingNotes.nose)
    const palateNotes = metafieldFlavorNotes.length > 0 ? metafieldFlavorNotes : (topReportedFlavors.length > 0 ? topReportedFlavors : extractNoteKeywords(tastingNotes.palate));

  return {
    id,
    title: shopifyProduct.title,
    handle: shopifyProduct.handle,
    url: `https://ryecentral.com/products/${shopifyProduct.handle}`,
    image,
    vendor: shopifyProduct.vendor || null,
    tags,

    // Community review data (what the admin sees, used for scoring)
    community: {
      score: communityScore,
      ratingCount: communityRatingCount,
      noseNotes,       // Array of keyword strings for pill-box game
      palateNotes,     // Array of keyword strings for pill-box game
      palateFromMetafield: metafieldFlavorNotes.length > 0,
      noseFromMetafield: metafieldNoseNotes.length > 0,
      noseProse: tastingNotes.nose,     // Full prose description
      palateProse: tastingNotes.palate, // Full prose description
      finishProse: tastingNotes.finish, // Full prose description
      flavorProfile,
      reviewFamilies: familiesIn(reviewText),
      reviewHints: hintsIn(reviewText),
      reviewNamed: namedIn(reviewText),
    },

    // Product details
    details: {
      proof: quickFacts.proof,
      age: quickFacts.age,
      mashBill: quickFacts.mashBill,
      typicalPrice: quickFacts.typicalPrice,
      // Variant price (Shopify admin) is the source of truth for scoring.
      // Quick Facts HTML often has a range like "$70–$95" and the parser
      // grabs the low end, which is wrong for scoring.
      retailPrice: restPrice || graphqlPrice || quickFacts.retailPriceNum || null,
      distillery: shopifyProduct.vendor || null,
      whatItIs: quickFacts.whatItIs,
    },
  };
}

// ── Public API ───────────────────────────────────────────

/**
 * Get all review products, transformed for the tasting app.
 * Uses the Storefront GraphQL API as primary (includes metafield data for nose/palate notes).
 * Falls back to the public REST collection endpoint if GraphQL fails.
 */
async function getAllTastingProducts() {
  try {
    // Primary: use Storefront GraphQL API (includes metafield data for accurate pill notes)
    let allProducts = [];
    let cursor = null;
    let hasMore = true;

    while (hasMore) {
      const result = await getReviewProducts(50, cursor);
      const products = result.edges.map((edge) => transformToTastingProduct(edge.node));
      allProducts = allProducts.concat(products.filter(Boolean));

      hasMore = result.pageInfo.hasNextPage;
      cursor = result.pageInfo.endCursor;
    }

    console.log(`Fetched ${allProducts.length} products via Storefront GraphQL (with metafields)`);
    // Some products can come back without their metafields (seen on the live
    // server: 63 newer reviews). Fill those from the live page further down.
    const missingMeta = allProducts.filter((p) => p?.community && (!p.community.score || !p.community.palateFromMetafield));

    // The Storefront API only returns products published to its own channel,
    // so newer reviews can be missing from it (Sep 2026: 136 of 185). Top the
    // list up from the public collection feed so every live review is
    // available for tasting; those extras fall back to prose extraction.
    try {
      const seen = new Set(allProducts.map((p) => p.handle));
      const restProducts = await getCollectionProductsREST();
      const extras = restProducts
        .filter((p) => p.handle && !seen.has(p.handle))
        .map(transformToTastingProduct)
        .filter(Boolean);
      if (missingMeta.length) await fillFromLivePages(missingMeta);
      if (extras.length) {
        console.log(`Added ${extras.length} products missing from Storefront GraphQL via REST`);
        // REST has no metafields, and newer V2 pages render the community
        // score and top flavors from metafields, so they aren't in body_html.
        // Read them from the live product page instead (cached for hours).
        await fillFromLivePages(extras);
        allProducts = allProducts.concat(extras);
      }
    } catch (restErr) {
      console.warn('REST top-up skipped:', restErr.message);
    }

    return allProducts;
  } catch (err) {
    console.warn('Storefront GraphQL fetch failed, falling back to REST:', err.message);

    // Fallback: REST endpoint (no metafield data — nose notes will use prose extraction)
    const restProducts = await getCollectionProductsREST();
    const products = restProducts.map(transformToTastingProduct).filter(Boolean);
    await fillFromLivePages(products);
    return products;
  }
}

module.exports = {
  storefrontQuery,
  getReviewProducts,
  getCollectionProductsREST,
  getProductByHandle,
  transformToTastingProduct,
  getAllTastingProducts,
  // Export parsers for testing
  parseFlavorProfile,
  parseTastingNotes,
  parseCommunityScore,
  parseQuickFacts,
  extractNoteKeywords,
  readReviewText,
};
