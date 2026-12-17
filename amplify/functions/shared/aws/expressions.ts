import type { Cond, Update } from '../ports';

export interface ExprBuilder {
  names: Record<string, string>;
  values: Record<string, unknown>;
}

export function newBuilder(): ExprBuilder & { n: number } {
  return { names: {}, values: {}, n: 0 };
}

export function nameOf(b: ExprBuilder & { n: number }, attr: string): string {
  const existing = Object.entries(b.names).find(([, v]) => v === attr);
  if (existing) return existing[0];
  const ph = `#a${b.n++}`;
  b.names[ph] = attr;
  return ph;
}

export function valueOf(b: ExprBuilder & { n: number }, value: unknown): string {
  const ph = `:v${b.n++}`;
  b.values[ph] = value;
  return ph;
}

/** Translates the small condition language to a DynamoDB ConditionExpression. */
export function conditionExpression(b: ExprBuilder & { n: number }, c: Cond): string {
  switch (c.t) {
    case 'itemAbsent':
      return `attribute_not_exists(${nameOf(b, 'PK')})`;
    case 'itemExists':
      return `attribute_exists(${nameOf(b, 'PK')})`;
    case 'attrAbsent':
      return `attribute_not_exists(${nameOf(b, c.attr)})`;
    case 'eq':
      return `${nameOf(b, c.attr)} = ${valueOf(b, c.value)}`;
    case 'ne':
      // "not equal" is also true when the attribute is missing.
      return `(attribute_not_exists(${nameOf(b, c.attr)}) OR ${nameOf(b, c.attr)} <> ${valueOf(b, c.value)})`;
    case 'lt':
      return `${nameOf(b, c.attr)} < ${valueOf(b, c.value)}`;
    case 'and':
      return `(${c.all.map((x) => conditionExpression(b, x)).join(' AND ')})`;
    case 'or':
      return `(${c.any.map((x) => conditionExpression(b, x)).join(' OR ')})`;
  }
}

export function updateExpression(b: ExprBuilder & { n: number }, u: Update): string {
  const parts: string[] = [];
  const set = Object.entries(u.set ?? {}).filter(([, v]) => v !== undefined);
  if (set.length) parts.push(`SET ${set.map(([k, v]) => `${nameOf(b, k)} = ${valueOf(b, v)}`).join(', ')}`);
  const remove = (u.remove ?? []).filter((k) => !(k in (u.set ?? {})));
  if (remove.length) parts.push(`REMOVE ${remove.map((k) => nameOf(b, k)).join(', ')}`);
  const add = Object.entries(u.add ?? {});
  if (add.length) parts.push(`ADD ${add.map(([k, v]) => `${nameOf(b, k)} ${valueOf(b, v)}`).join(', ')}`);
  return parts.join(' ');
}

export function toAttrs(b: ExprBuilder): { ExpressionAttributeNames?: Record<string, string>; ExpressionAttributeValues?: Record<string, unknown> } {
  return {
    ...(Object.keys(b.names).length ? { ExpressionAttributeNames: b.names } : {}),
    ...(Object.keys(b.values).length ? { ExpressionAttributeValues: b.values } : {}),
  };
}
