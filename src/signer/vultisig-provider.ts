/**
 * Vultisig signer adapter for Rujira SDK
 * @module signer/vultisig-provider
 */

import type { 
  AccountData, 
  DirectSignResponse,
  OfflineDirectSigner
} from '@cosmjs/proto-signing';
import type { RujiraSigner, VultisigVault } from './types';

// SignDoc type from proto-signing
type SignDoc = Parameters<OfflineDirectSigner['signDirect']>[1];

/**
 * Adapts Vultisig vault signing to CosmJS OfflineDirectSigner interface
 * 
 * This allows using a Vultisig vault as a signer for CosmWasm transactions
 * on THORChain/Rujira.
 * 
 * @example
 * ```typescript
 * import { VultisigSDK } from '@vultisig/sdk';
 * import { VultisigRujiraProvider, RujiraClient } from '@vultisig/rujira';
 * 
 * // Initialize Vultisig SDK and get vault
 * const sdk = new VultisigSDK({ ... });
 * const vault = await sdk.getVault();
 * 
 * // Create provider
 * const signer = new VultisigRujiraProvider(vault);
 * 
 * // Use with Rujira client
 * const client = new RujiraClient({
 *   network: 'mainnet',
 *   signer,
 * });
 * ```
 */
export class VultisigRujiraProvider implements RujiraSigner {
  private readonly vault: VultisigVault;
  private readonly chainId: string;
  private cachedAddress: string | null = null;
  private cachedPubKey: Uint8Array | null = null;

  /**
   * Create a new Vultisig Rujira provider
   * 
   * @param vault - Vultisig vault instance
   * @param chainId - THORChain chain ID (default: mainnet)
   */
  constructor(
    vault: VultisigVault,
    chainId = 'thorchain-1'
  ) {
    this.vault = vault;
    this.chainId = chainId;
  }

  /**
   * Get accounts that this signer can sign for
   * 
   * Returns the THORChain account derived from the Vultisig vault.
   */
  async getAccounts(): Promise<readonly AccountData[]> {
    const address = await this.getAddress();
    const pubkey = await this.getPublicKey();

    return [{
      address,
      pubkey,
      algo: 'secp256k1',
    }];
  }

  /**
   * Sign a transaction using signDirect (Protobuf encoding)
   * 
   * This method is called by CosmJS when building and signing transactions.
   * It delegates to the Vultisig vault's signDirect method.
   * 
   * @param signerAddress - Address that should sign
   * @param signDoc - Transaction document to sign
   */
  async signDirect(
    signerAddress: string,
    signDoc: SignDoc
  ): Promise<DirectSignResponse> {
    // Verify the signer address matches our vault
    const ourAddress = await this.getAddress();
    if (signerAddress !== ourAddress) {
      throw new Error(
        `Signer address mismatch: expected ${ourAddress}, got ${signerAddress}`
      );
    }

    // Verify chain ID
    if (signDoc.chainId !== this.chainId) {
      throw new Error(
        `Chain ID mismatch: expected ${this.chainId}, got ${signDoc.chainId}`
      );
    }

    // Call Vultisig signing
    const result = await this.vault.signDirect({
      chainId: this.chainId,
      signerAddress,
      bodyBytes: signDoc.bodyBytes,
      authInfoBytes: signDoc.authInfoBytes,
      accountNumber: signDoc.accountNumber.toString(),
    });

    // Get public key for response
    const pubKey = await this.getPublicKey();

    // Build the response in the format CosmJS expects
    const response: DirectSignResponse = {
      signed: signDoc,
      signature: {
        pub_key: {
          type: 'tendermint/PubKeySecp256k1',
          value: Buffer.from(pubKey).toString('base64'),
        },
        signature: this.hexToBase64(result.signature),
      },
    };
    return response;
  }

  /**
   * Get the THORChain address for this vault
   */
  async getAddress(): Promise<string> {
    if (this.cachedAddress === null) {
      this.cachedAddress = await this.vault.address('THORChain');
    }
    return this.cachedAddress;
  }

  /**
   * Get the public key bytes
   */
  async getPublicKey(): Promise<Uint8Array> {
    if (!this.cachedPubKey) {
      const hexPubKey = await this.vault.getPublicKey('THORChain');
      this.cachedPubKey = this.hexToBytes(hexPubKey);
    }
    return this.cachedPubKey;
  }

  /**
   * Get the public key as hex string
   */
  async getPublicKeyHex(): Promise<string> {
    return this.vault.getPublicKey('THORChain');
  }

  /**
   * Get the chain ID this provider is configured for
   */
  getChainId(): string {
    return this.chainId;
  }

  /**
   * Clear cached values (call if vault changes)
   */
  clearCache(): void {
    this.cachedAddress = null;
    this.cachedPubKey = null;
  }

  // ============================================================================
  // UTILITIES
  // ============================================================================

  /**
   * Convert hex string to Uint8Array
   */
  private hexToBytes(hex: string): Uint8Array {
    const cleanHex = hex.startsWith('0x') ? hex.slice(2) : hex;
    const bytes = new Uint8Array(cleanHex.length / 2);
    for (let i = 0; i < cleanHex.length; i += 2) {
      bytes[i / 2] = parseInt(cleanHex.slice(i, i + 2), 16);
    }
    return bytes;
  }

  /**
   * Convert hex string to base64
   */
  private hexToBase64(hex: string): string {
    const bytes = this.hexToBytes(hex);
    return Buffer.from(bytes).toString('base64');
  }

}

/**
 * Create a mock signer for testing (read-only, cannot sign)
 * 
 * @param address - Address to use
 * @param pubKeyHex - Public key in hex (optional)
 */
export function createMockSigner(
  address: string,
  pubKeyHex?: string
): RujiraSigner {
  const pubKey = pubKeyHex 
    ? new Uint8Array(Buffer.from(pubKeyHex, 'hex'))
    : new Uint8Array(33); // Empty compressed pubkey

  return {
    async getAccounts() {
      return [{
        address,
        pubkey: pubKey,
        algo: 'secp256k1' as const,
      }];
    },
    async signDirect() {
      throw new Error('Mock signer cannot sign transactions');
    },
  };
}
