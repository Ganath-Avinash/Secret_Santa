import { DecryptCommand, EncryptCommand, type KMSClient } from '@aws-sdk/client-kms';
import type { Crypto, EncCtx } from '../ports';

/**
 * KMS adapter. Every call carries the encryption context { groupId, userId }, so a ciphertext cannot be moved to another
 * group or owner. The key id is passed on decrypt too, so only our key can be used. Ciphertexts are base64 strings.
 */
export class KmsCrypto implements Crypto {
  constructor(
    private readonly kms: KMSClient,
    private readonly keyId: string,
  ) {}

  async encrypt(plain: string, ctx: EncCtx): Promise<string> {
    const r = await this.kms.send(
      new EncryptCommand({
        KeyId: this.keyId,
        Plaintext: Buffer.from(plain, 'utf8'),
        EncryptionContext: { groupId: ctx.groupId, userId: ctx.userId },
      }),
    );
    if (!r.CiphertextBlob) throw new Error('KMS returned no ciphertext');
    return Buffer.from(r.CiphertextBlob).toString('base64');
  }

  async decrypt(cipher: string, ctx: EncCtx): Promise<string> {
    const r = await this.kms.send(
      new DecryptCommand({
        KeyId: this.keyId,
        CiphertextBlob: Buffer.from(cipher, 'base64'),
        EncryptionContext: { groupId: ctx.groupId, userId: ctx.userId },
      }),
    );
    if (!r.Plaintext) throw new Error('KMS returned no plaintext');
    return Buffer.from(r.Plaintext).toString('utf8');
  }
}
