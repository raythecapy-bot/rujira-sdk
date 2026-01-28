/**
 * Signer types for Rujira SDK
 * @module signer/types
 */

import type { 
  OfflineDirectSigner, 
  AccountData,
  DirectSignResponse 
} from '@cosmjs/proto-signing';

// SignDoc type derived from OfflineDirectSigner
type SignDoc = Parameters<OfflineDirectSigner['signDirect']>[1];

/**
 * Rujira-compatible signer interface
 * Extends CosmJS OfflineDirectSigner with convenience methods
 */
export interface RujiraSigner extends OfflineDirectSigner {
  /**
   * Get accounts that this signer can sign for
   */
  getAccounts(): Promise<readonly AccountData[]>;

  /**
   * Sign a transaction using signDirect (Protobuf encoding)
   */
  signDirect(
    signerAddress: string,
    signDoc: SignDoc
  ): Promise<DirectSignResponse>;
}

/**
 * Vultisig vault interface (minimal required methods)
 */
export interface VultisigVault {
  /**
   * Get the THORChain address for this vault
   */
  address(chain: 'THORChain'): Promise<string>;

  /**
   * Get the public key for THORChain
   */
  getPublicKey(chain: 'THORChain'): Promise<string>;

  /**
   * Sign using signDirect (Protobuf)
   */
  signDirect(params: {
    chainId: string;
    signerAddress: string;
    bodyBytes: Uint8Array;
    authInfoBytes: Uint8Array;
    accountNumber: string;
  }): Promise<{ signature: string }>;

  /**
   * Sign using signAmino (legacy JSON)
   */
  signAmino?(params: {
    chainId: string;
    signerAddress: string;
    signDoc: object;
  }): Promise<{ signature: string }>;
}

/**
 * Account data with extended info
 */
export interface ExtendedAccountData extends AccountData {
  /** Account number on chain */
  accountNumber?: number;
  /** Current sequence number */
  sequence?: number;
}

/**
 * Signing result
 */
export interface SigningResult {
  /** Signed transaction bytes */
  signedTxBytes: Uint8Array;
  /** Signature */
  signature: Uint8Array;
  /** Public key */
  pubKey: Uint8Array;
}
