import type { Product } from '../../../../src/domain/types';
import { groupPk, keyOf, SK } from '../keys';
import { asItem, type MetaItem } from '../model';
import type { Deps, Request } from '../ports';
import { invalid } from '../errors';
import * as v from '../validate';
import { requireMember } from './common';

/** FR-3.8: provider interface. R2 ships the sample catalog; an Amazon provider can replace it later (R4). */
export interface ProductProvider {
  search(query: string, minPrice: number, maxPrice: number): Promise<Product[]>;
}

const SAMPLE: Array<[string, number]> = [
  ['Ceramic coffee mug', 399], ['Scented soy candle', 549], ['Paperback notebook set', 299], ['Wireless earbuds', 2499],
  ['Insulated steel bottle', 799], ['Board game: word party', 1199], ['Cotton tote bag', 349], ['Desk plant in pot', 449],
  ['Bluetooth speaker', 1899], ['Dark chocolate gift box', 699], ['Fleece blanket', 1299], ['Gel pen collection', 249],
  ['Phone stand', 399], ['Jigsaw puzzle 1000 pieces', 899], ['Herbal tea sampler', 499], ['Leather card holder', 999],
  ['Wooden chess set', 1599], ['Photo frame', 599], ['LED desk lamp', 1399], ['Cookbook', 749],
];

export class SampleProvider implements ProductProvider {
  async search(query: string, minPrice: number, maxPrice: number): Promise<Product[]> {
    const q = query.toLowerCase();
    return SAMPLE.map(([title, price], i): Product => ({
      id: `sample-${i + 1}`, title, price, currency: 'INR', sample: true,
    }))
      .filter((p) => (q === '' || p.title.toLowerCase().includes(q)) && p.price >= minPrice && p.price <= maxPrice)
      .slice(0, 20);
  }
}

const provider: ProductProvider = new SampleProvider();

async function run(query: string, min: number, max: number, currencyOverride?: string) {
  const found = await provider.search(query, min, max);
  return currencyOverride ? found.map((p) => ({ ...p, currency: currencyOverride })) : found;
}

function readQuery(req: Request) {
  const query = (req.query.query ?? req.query.q ?? '').trim().slice(0, 80);
  const maxRaw = req.query.max ?? req.query.maxPrice;
  const max = maxRaw === undefined || maxRaw === '' ? Number.POSITIVE_INFINITY : Number(maxRaw);
  if (Number.isNaN(max) || max < 0) throw invalid('max must be a positive number.');
  return { query, max };
}

/** GET /products: the caller's own search. Nothing is stored or logged about it. */
export async function searchProducts(deps: Deps, req: Request) {
  void deps;
  const { query, max } = readQuery(req);
  return { body: await run(query, 0, max) };
}

/** GET /groups/{id}/products: the budget range comes from the group, not from the request (SDD 14a). */
export async function searchGroupProducts(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  await requireMember(deps, groupId, req.userId);
  const meta = asItem<MetaItem>((await deps.store.get(keyOf(groupPk(groupId), SK.meta)))!);
  const { query, max } = readQuery(req);
  return { body: await run(query, meta.budgetMin, Math.min(max, meta.budgetMax), meta.currency) };
}
