import type {
  AccountData,
  DirectSignResponse,
  OfflineDirectSigner
} from '@cosmjs/proto-signing';
import type { RujiraSigner, VultisigVault, KeysignPayload, VultisigSignature } from './types';

type SignDoc = Parameters<OfflineDirectSigner['signDirect']>[1];

const THORCHAIN_CONFIG = {
  chain: 'THORChain' as const,
  ticker: 'RUNE',
  decimals: 8,
};

export class VultisigRujiraProvider implements RujiraSigner {
  private readonly vault: VultisigVault;
  private readonly chainId: string;
  private cachedAddress: string | null = null;

  constructor(vault: VultisigVault, chainId = 'thorchain-1') {
    this.vault = vault;
    this.chainId = chainId;
  }

  async getAccounts(): Promise<readonly AccountData[]> {
    const address = await this.getAddress();
    const pubkey = this.getPublicKeyBytes();
    return [{ address, pubkey, algo: 'secp256k1' }];
  }

  async signDirect(signerAddress: string, signDoc: SignDoc): Promise<DirectSignResponse> {
    const ourAddress = await this.getAddress();
    if (signerAddress !== ourAddress) {
      throw new Error(`Signer address mismatch: expected ${ourAddress}, got ${signerAddress}`);
    }
    if (signDoc.chainId !== this.chainId) {
      throw new Error(`Chain ID mismatch: expected ${this.chainId}, got ${signDoc.chainId}`);
    }

    const keysignPayload = await this.vault.prepareSignDirectTx({
      chain: THORCHAIN_CONFIG.chain,
      coin: {
        chain: THORCHAIN_CONFIG.chain,
        address: ourAddress,
        decimals: THORCHAIN_CONFIG.decimals,
        ticker: THORCHAIN_CONFIG.ticker,
      },
      bodyBytes: this.uint8ArrayToBase64(signDoc.bodyBytes),
      authInfoBytes: this.uint8ArrayToBase64(signDoc.authInfoBytes),
      chainId: signDoc.chainId,
      accountNumber: signDoc.accountNumber.toString(),
    });

    const messageHashes = await this.vault.extractMessageHashes(keysignPayload);
    const signature = await this.vault.sign({
      transaction: keysignPayload,
      chain: THORCHAIN_CONFIG.chain,
      messageHashes,
    });

    // Validate signature format before using
    this.validateSignature(signature);

    const pubKey = this.getPublicKeyBytes();
    return {
      signed: signDoc,
      signature: {
        pub_key: {
          type: 'tendermint/PubKeySecp256k1',
          value: Buffer.from(pubKey).toString('base64'),
        },
        signature: this.hexToBase64(signature.signature),
      },
    };
  }

  /**
   * Validate signature format and length
   * @throws Error if signature is malformed
   */
  private validateSignature(signature: VultisigSignature): void {
    if (!signature || typeof signature !== 'object') {
      throw new Error('Invalid signature: expected object, got ' + typeof signature);
    }

    if (!signature.signature || typeof signature.signature !== 'string') {
      throw new Error('Invalid signature: missing or invalid signature field');
    }

    const sig = signature.signature;
    
    // Check hex format (with optional 0x prefix)
    const hexRegex = /^(0x)?[0-9a-fA-F]+$/;
    if (!hexRegex.test(sig)) {
      throw new Error('Invalid signature format: expected hex string');
    }

    // Remove 0x prefix for length check
    const cleanSig = sig.startsWith('0x') ? sig.slice(2) : sig;
    
    // ECDSA secp256k1 signatures are 64 bytes (128 hex chars) for r+s
    // or 65 bytes (130 hex chars) if v (recovery id) is included
    if (cleanSig.length !== 128 && cleanSig.length !== 130) {
      throw new Error(
        `Invalid signature length: expected 128 or 130 hex chars (64-65 bytes), got ${cleanSig.length} chars`
      );
    }
  }

  async getAddress(): Promise<string> {
    if (this.cachedAddress === null) {
      this.cachedAddress = await this.vault.address(THORCHAIN_CONFIG.chain);
    }
    return this.cachedAddress;
  }

  getPublicKeyBytes(): Uint8Array {
    return this.hexToBytes(this.vault.publicKeys.ecdsa);
  }

  getPublicKeyHex(): string {
    return this.vault.publicKeys.ecdsa;
  }

  getChainId(): string {
    return this.chainId;
  }

  clearCache(): void {
    this.cachedAddress = null;
  }

  async signAndBroadcast(signDoc: SignDoc): Promise<string> {
    const address = await this.getAddress();
    const keysignPayload = await this.vault.prepareSignDirectTx({
      chain: THORCHAIN_CONFIG.chain,
      coin: {
        chain: THORCHAIN_CONFIG.chain,
        address,
        decimals: THORCHAIN_CONFIG.decimals,
        ticker: THORCHAIN_CONFIG.ticker,
      },
      bodyBytes: this.uint8ArrayToBase64(signDoc.bodyBytes),
      authInfoBytes: this.uint8ArrayToBase64(signDoc.authInfoBytes),
      chainId: signDoc.chainId,
      accountNumber: signDoc.accountNumber.toString(),
    });

    const messageHashes = await this.vault.extractMessageHashes(keysignPayload);
    const signature = await this.vault.sign({
      transaction: keysignPayload,
      chain: THORCHAIN_CONFIG.chain,
      messageHashes,
    });

    return this.vault.broadcastTx({
      chain: THORCHAIN_CONFIG.chain,
      keysignPayload,
      signature,
    });
  }

  private hexToBytes(hex: string): Uint8Array {
    const cleanHex = hex.startsWith('0x') ? hex.slice(2) : hex;
    const bytes = new Uint8Array(cleanHex.length / 2);
    for (let i = 0; i < cleanHex.length; i += 2) {
      bytes[i / 2] = parseInt(cleanHex.slice(i, i + 2), 16);
    }
    return bytes;
  }

  private hexToBase64(hex: string): string {
    return Buffer.from(this.hexToBytes(hex)).toString('base64');
  }

  private uint8ArrayToBase64(bytes: Uint8Array): string {
    return Buffer.from(bytes).toString('base64');
  }
}

export function createMockSigner(address: string, pubKeyHex?: string): RujiraSigner {
  const pubKey = pubKeyHex
    ? new Uint8Array(Buffer.from(pubKeyHex.replace('0x', ''), 'hex'))
    : new Uint8Array(33);

  return {
    async getAccounts() {
      return [{ address, pubkey: pubKey, algo: 'secp256k1' as const }];
    },
    async signDirect() {
      throw new Error('Mock signer cannot sign transactions');
    },
  };
}

export function isVultisigVault(vault: unknown): vault is VultisigVault {
  if (!vault || typeof vault !== 'object') return false;
  const v = vault as Record<string, unknown>;
  return (
    typeof v.address === 'function' &&
    typeof v.publicKeys === 'object' &&
    v.publicKeys !== null &&
    typeof (v.publicKeys as Record<string, unknown>).ecdsa === 'string' &&
    typeof v.prepareSignDirectTx === 'function' &&
    typeof v.extractMessageHashes === 'function' &&
    typeof v.sign === 'function'
  );
}
