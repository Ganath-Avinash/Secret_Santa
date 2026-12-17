import {
  BatchWriteCommand, DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { ConditionFailedError } from '../errors';
import type { Cond, Item, Key, QueryOpts, Store, Update, WriteOp } from '../ports';
import { conditionExpression, nameOf, newBuilder, toAttrs, updateExpression, valueOf } from './expressions';

export const GSI1 = 'GSI1';

function isConditionFailure(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  if (e.name === 'ConditionalCheckFailedException') return true;
  if (e.name === 'TransactionCanceledException') {
    const reasons = (e as { CancellationReasons?: Array<{ Code?: string }> }).CancellationReasons ?? [];
    // Conditional failures and write collisions both mean "somebody else got there first".
    return reasons.some((r) => r.Code === 'ConditionalCheckFailed' || r.Code === 'TransactionConflict');
  }
  return e.name === 'TransactionConflictException';
}

/** DynamoDB adapter for the Store port. */
export class DynamoStore implements Store {
  constructor(
    private readonly doc: DynamoDBDocumentClient,
    private readonly table: string,
  ) {}

  async get(key: Key): Promise<Item | undefined> {
    const r = await this.doc.send(new GetCommand({ TableName: this.table, Key: key, ConsistentRead: true }));
    return r.Item as Item | undefined;
  }

  async query(pk: string, opts: QueryOpts = {}): Promise<Item[]> {
    const b = newBuilder();
    let keyCond = `${nameOf(b, 'PK')} = ${valueOf(b, pk)}`;
    if (opts.skPrefix) keyCond += ` AND begins_with(${nameOf(b, 'SK')}, ${valueOf(b, opts.skPrefix)})`;
    let projection: string | undefined;
    if (opts.attrs?.length) {
      const all = new Set(['PK', 'SK', ...opts.attrs]);
      projection = [...all].map((a) => nameOf(b, a)).join(', ');
    }
    const out: Item[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const r = await this.doc.send(
        new QueryCommand({
          TableName: this.table,
          KeyConditionExpression: keyCond,
          ProjectionExpression: projection,
          ExpressionAttributeNames: b.names,
          ExpressionAttributeValues: b.values,
          ScanIndexForward: !opts.reverse,
          ExclusiveStartKey: start,
          ConsistentRead: true,
          Limit: opts.limit ? opts.limit - out.length : undefined,
        }),
      );
      out.push(...((r.Items ?? []) as Item[]));
      start = r.LastEvaluatedKey;
    } while (start && (!opts.limit || out.length < opts.limit));
    return opts.limit ? out.slice(0, opts.limit) : out;
  }

  async queryUserMemberships(userId: string): Promise<Item[]> {
    const out: Item[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const r = await this.doc.send(
        new QueryCommand({
          TableName: this.table,
          IndexName: GSI1,
          KeyConditionExpression: '#p = :p',
          ExpressionAttributeNames: { '#p': 'GSI1PK' },
          ExpressionAttributeValues: { ':p': `USER#${userId}` },
          ExclusiveStartKey: start,
        }),
      );
      out.push(...((r.Items ?? []) as Item[]));
      start = r.LastEvaluatedKey;
    } while (start);
    return out;
  }

  async put(item: Item, c?: Cond): Promise<void> {
    const b = newBuilder();
    const expr = c ? conditionExpression(b, c) : undefined;
    await this.guard(() => this.doc.send(new PutCommand({ TableName: this.table, Item: item, ConditionExpression: expr, ...toAttrs(b) })));
  }

  async update(key: Key, u: Update, c?: Cond): Promise<void> {
    const b = newBuilder();
    const upd = updateExpression(b, u);
    const expr = c ? conditionExpression(b, c) : undefined;
    await this.guard(() =>
      this.doc.send(new UpdateCommand({ TableName: this.table, Key: key, UpdateExpression: upd, ConditionExpression: expr, ...toAttrs(b) })),
    );
  }

  async delete(key: Key, c?: Cond): Promise<void> {
    const b = newBuilder();
    const expr = c ? conditionExpression(b, c) : undefined;
    await this.guard(() => this.doc.send(new DeleteCommand({ TableName: this.table, Key: key, ConditionExpression: expr, ...toAttrs(b) })));
  }

  async transact(ops: WriteOp[]): Promise<void> {
    if (ops.length === 0) return;
    if (ops.length > 100) throw new Error('transaction too large');
    const items = ops.map((op) => {
      const b = newBuilder();
      switch (op.type) {
        case 'put': {
          const expr = op.cond ? conditionExpression(b, op.cond) : undefined;
          return { Put: { TableName: this.table, Item: op.item, ConditionExpression: expr, ...toAttrs(b) } };
        }
        case 'update': {
          const upd = updateExpression(b, op.update);
          const expr = op.cond ? conditionExpression(b, op.cond) : undefined;
          return { Update: { TableName: this.table, Key: op.key, UpdateExpression: upd, ConditionExpression: expr, ...toAttrs(b) } };
        }
        case 'delete': {
          const expr = op.cond ? conditionExpression(b, op.cond) : undefined;
          return { Delete: { TableName: this.table, Key: op.key, ConditionExpression: expr, ...toAttrs(b) } };
        }
        case 'check': {
          const expr = conditionExpression(b, op.cond);
          return { ConditionCheck: { TableName: this.table, Key: op.key, ConditionExpression: expr, ...toAttrs(b) } };
        }
      }
    });
    await this.guard(() => this.doc.send(new TransactWriteCommand({ TransactItems: items })));
  }

  async batchWrite(ops: Array<{ type: 'put'; item: Item } | { type: 'delete'; key: Key }>): Promise<void> {
    for (let i = 0; i < ops.length; i += 25) {
      let pending = ops.slice(i, i + 25).map((o) => (o.type === 'put' ? { PutRequest: { Item: o.item } } : { DeleteRequest: { Key: o.key } }));
      for (let attempt = 0; pending.length > 0 && attempt < 4; attempt++) {
        const r = await this.doc.send(new BatchWriteCommand({ RequestItems: { [this.table]: pending } }));
        pending = (r.UnprocessedItems?.[this.table] ?? []) as typeof pending;
      }
      if (pending.length > 0) throw new Error('batch write left unprocessed items');
    }
  }

  private async guard(fn: () => Promise<unknown>): Promise<void> {
    try {
      await fn();
    } catch (e) {
      if (isConditionFailure(e)) throw new ConditionFailedError();
      throw e;
    }
  }
}
