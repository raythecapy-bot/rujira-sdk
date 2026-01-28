# Vultisig Integration Guide

This document explains how the Rujira SDK integrates with Vultisig for signing THORChain transactions.

## Architecture Overview

```
┌─────────────────────┐      ┌─────────────────────┐      ┌──────────────┐
│    RujiraClient     │ ──── │ VultisigRujiraProvider │ ──── │ Vultisig SDK │
│    (swap/execute)   │      │  (CosmJS signer)     │      │ (MPC signing)│
└─────────────────────┘      └─────────────────────┘      └──────────────┘
```

## Key Concepts

### 1. BIP32 Key Derivation

Vultisig uses HD (Hierarchical Deterministic) wallets:

- **Master Key**: Stored in `vault.publicKeys.ecdsa`
- **Chain-Derived Keys**: Created using derivation paths (e.g., `m/44'/931'/0'/0/0` for THORChain)

**Important**: The master key and chain-derived key produce *different addresses*. Always use the chain-derived key for THORChain transactions.

```typescript
// ❌ Wrong - master key doesn't match THORChain address
const pubKey = vault.publicKeys.ecdsa;

// ✅ Correct - get derived key from keysign payload
const keysignPayload = await vault.prepareSignDirectTx({...});
const pubKey = keysignPayload.coin.hexPublicKey;
```

### 2. Signature Formats

Vultisig SDK returns **DER-encoded** signatures, but THORChain/CosmJS expects **raw r+s** format:

| Format | Length | Structure |
|--------|--------|-----------|
| DER | ~70-72 bytes | `0x30 [len] 0x02 [r-len] [r] 0x02 [s-len] [s]` |
| Raw r+s | 64 bytes | `[r: 32 bytes] [s: 32 bytes]` |

The SDK automatically converts DER to raw format.

### 3. Decimal Precision

**Critical**: Different parts of the system use different decimal precision:

| Component | Decimals | Example (0.005 ETH) |
|-----------|----------|---------------------|
| Cosmos Bank (storage) | 8 | `500000` |
| FIN Contracts (trading) | 6 | `5000` |

When querying balances vs executing trades, account for this 100x difference.

## Usage

### Basic Setup

```typescript
import { Vultisig, FileStorage } from '@vultisig/sdk';
import { RujiraClient } from '@vultisig/rujira';
import { VultisigRujiraProvider } from '@vultisig/rujira/signer';

// Initialize Vultisig
const sdk = new Vultisig({
  storage: new FileStorage({ basePath: '~/.vultisig' }),
  onPasswordRequired: async () => 'your-password'
});
await sdk.initialize();
const vault = await sdk.getActiveVault();

// Create Rujira client with signer
const signer = new VultisigRujiraProvider(vault, 'thorchain-1');
const client = new RujiraClient({
  network: 'mainnet',
  signer
});
await client.connect();
```

### Execute a Swap

```typescript
// Get quote (amounts in FIN contract decimals - 6 for most assets)
const quote = await client.swap.getQuote({
  fromAsset: 'ETH.ETH',
  toAsset: 'ETH.USDC-0XA0B86991C6218B36C1D19D4A2E9EB0CE3606EB48',
  amount: '2500', // 0.0025 ETH in 6 decimals
  slippageBps: 100
});

// Execute (signs with Vultisig MPC)
const result = await client.swap.execute(quote);
console.log('TX Hash:', result.txHash);
```

## Troubleshooting

### "pubKey does not match signer address"

The wrong public key is being used. Ensure you're getting the chain-derived key from `keysignPayload.coin.hexPublicKey`, not `vault.publicKeys.ecdsa`.

### "Invalid signature length"

Signature format mismatch. The SDK should auto-convert DER to raw, but if you see this error, check that `normalizeSignature()` is being called.

### Amounts seem wrong (100x off)

You're mixing cosmos bank decimals (8) with FIN contract decimals (6). Divide cosmos bank amounts by 100 when sending to FIN contracts.

## Security Notes

1. Never expose vault passwords in logs or error messages
2. The provider caches the derived public key after first use
3. MPC signing requires network connectivity to Vultisig relay servers
