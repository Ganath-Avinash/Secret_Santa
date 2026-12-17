/** Sample product catalog for the wishlist finder (FR-3.7, FR-3.8). Fictional listings, honest INR prices, no images or brands. */
import type { GiftGuide, Product } from '../../domain/types';

interface Entry { id: string; title: string; price: number; tags: string }

const ENTRIES: Entry[] = [
  { id: 'sample-001', title: 'Ceramic coffee mug set (2 mugs)', price: 549, tags: 'kitchen coffee tea mug home cup' },
  { id: 'sample-002', title: 'Insulated steel water bottle, 750 ml', price: 799, tags: 'bottle drinkware travel fitness gym' },
  { id: 'sample-003', title: 'Soy wax scented candle, sandalwood', price: 449, tags: 'candle home decor fragrance relax' },
  { id: 'sample-004', title: 'Hardcover ruled notebook, A5', price: 299, tags: 'stationery notebook journal writing office' },
  { id: 'sample-005', title: 'Gel pen set, 12 colours', price: 249, tags: 'stationery pen art writing office' },
  { id: 'sample-006', title: 'Cotton tote bag, printed', price: 349, tags: 'bag fashion travel shopping' },
  { id: 'sample-007', title: 'Wireless earbuds with charging case', price: 1899, tags: 'audio music earbuds headphones electronics' },
  { id: 'sample-008', title: 'Bluetooth speaker, pocket size', price: 1499, tags: 'audio music speaker electronics party' },
  { id: 'sample-009', title: 'Power bank, 10000 mAh', price: 1199, tags: 'electronics charger travel phone' },
  { id: 'sample-010', title: 'Desk plant: small succulent in clay pot', price: 399, tags: 'plant home decor garden desk' },
  { id: 'sample-011', title: 'Board game: family trivia night', price: 999, tags: 'game family party fun board' },
  { id: 'sample-012', title: 'Jigsaw puzzle, 1000 pieces', price: 699, tags: 'game puzzle relax family' },
  { id: 'sample-013', title: 'Masala chai sampler box', price: 599, tags: 'tea food chai gourmet drink' },
  { id: 'sample-014', title: 'Assorted dark chocolate gift box', price: 849, tags: 'chocolate food sweet gourmet treat' },
  { id: 'sample-015', title: 'Dry fruit and nut hamper', price: 1299, tags: 'food nuts gourmet festive hamper' },
  { id: 'sample-016', title: 'Wool-blend winter scarf', price: 899, tags: 'fashion winter scarf clothing warm' },
  { id: 'sample-017', title: 'Knitted beanie and gloves set', price: 749, tags: 'fashion winter clothing warm' },
  { id: 'sample-018', title: 'Yoga mat, 6 mm, non-slip', price: 1099, tags: 'fitness yoga gym sport wellness' },
  { id: 'sample-019', title: 'Bath bomb gift set (6 pieces)', price: 649, tags: 'bath spa wellness self-care beauty' },
  { id: 'sample-020', title: 'Paperback bestseller fiction pick', price: 399, tags: 'book reading fiction novel' },
  { id: 'sample-021', title: 'Illustrated cookbook, home-style recipes', price: 1199, tags: 'book cooking kitchen food' },
  { id: 'sample-022', title: 'Set of 3 cotton kitchen towels', price: 299, tags: 'kitchen home cooking textile' },
  { id: 'sample-023', title: 'Mini LED desk lamp, USB powered', price: 1349, tags: 'lamp desk electronics office light' },
  { id: 'sample-024', title: 'Leather-look passport holder', price: 1599, tags: 'travel wallet fashion accessory' },
];

/** Case-insensitive match of every query word against title and tags; optional price ceiling. */
export function searchCatalog(query: string, maxPrice?: number): Product[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return ENTRIES.filter((e) => {
    if (typeof maxPrice === 'number' && Number.isFinite(maxPrice) && e.price > maxPrice) return false;
    const hay = `${e.title} ${e.tags}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  }).map((e) => ({ id: e.id, title: e.title, price: e.price, currency: 'INR', sample: true }));
}

const toProduct = (e: Entry): Product => ({ id: e.id, title: e.title, price: e.price, currency: 'INR', sample: true });

const GUIDES: Array<{ id: string; title: string; blurb: string; ids: string[] | { maxPrice: number } }> = [
  { id: 'under-500', title: 'Under 500', blurb: 'Small price, big smile.', ids: { maxPrice: 500 } },
  { id: 'home-cook', title: 'For the home cook', blurb: 'Things that make the kitchen a happier place.', ids: ['sample-001', 'sample-021', 'sample-022', 'sample-013', 'sample-015'] },
  { id: 'desk-study', title: 'Desk and study', blurb: 'For long hours of work and learning.', ids: ['sample-004', 'sample-005', 'sample-023', 'sample-010', 'sample-020'] },
  { id: 'cosy-evenings', title: 'Cosy evenings', blurb: 'Warm, quiet and unhurried.', ids: ['sample-003', 'sample-016', 'sample-017', 'sample-019', 'sample-012', 'sample-014'] },
  { id: 'for-kids', title: 'For kids', blurb: 'Playful picks for young ones.', ids: ['sample-011', 'sample-012', 'sample-005', 'sample-014', 'sample-020', 'sample-006'] },
  { id: 'thoughtful-small', title: 'Thoughtful and small', blurb: 'Little gifts that show you paid attention.', ids: ['sample-010', 'sample-003', 'sample-013', 'sample-004', 'sample-019'] },
];

/** Six labelled sample guides built from the sample catalog; each holds 4 to 6 products. */
export function sampleGuides(): GiftGuide[] {
  return GUIDES.map((g) => {
    const picked = Array.isArray(g.ids)
      ? g.ids.map((id) => ENTRIES.find((e) => e.id === id)).filter((e): e is Entry => !!e)
      : ENTRIES.filter((e) => e.price <= (g.ids as { maxPrice: number }).maxPrice).slice(0, 6);
    return { id: g.id, title: g.title, blurb: g.blurb, products: picked.map(toProduct) };
  });
}
