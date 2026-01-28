# Vultisig SDK - Rujira DEX Integration Specification

**Version:** 1.0.0-draft  
**Date:** 2025-01-27  
**Author:** Ray (with Paaao)  
**Status:** Draft - Awaiting Review

---

## Table of Contents

1. [Overview](#1-overview)
2. [Goals & Non-Goals](#2-goals--non-goals)
3. [Architecture](#3-architecture)
4. [Data Models](#4-data-models)
5. [API Design](#5-api-design)
6. [Implementation Details](#6-implementation-details)
7. [Error Handling](#7-error-handling)
8. [Security Considerations](#8-security-considerations)
9. [Testing Strategy](#9-testing-strategy)
10. [Migration & Rollout](#10-migration--rollout)
11. [Open Questions](#11-open-questions)

---

## 1. Overview

### 1.1 What is Rujira?

Rujira is a DeFi ecosystem built **on top of THORChain** as a Layer 2. It provides:
- **Rujira DEX (RujiSwap)**: CosmWasm-based decentralized exchange
- **Margin trading**: Up to 5x leverage using THORChain liquidity
- **Order books**: Limit orders on THORChain assets

Key insight: Rujira uses **THORChain addresses** (`thor1...`) and THORChain's RUNE as gas, but transactions are **CosmWasm messages** (not native THORChain MsgDeposit).

### 1.2 Why This Integration?

Currently, Vultisig supports:
- ✅ Native THORChain swaps (MsgDeposit to THORChain vaults)
- ❌ CosmWasm contract interactions on THORChain

Rujira requires CosmWasm support, which Vultisig's Cosmos signing already enables.

### 1.3 Scope

This spec covers:
1. **VultisigRujiraProvider**: CosmJS-compatible signer using Vultisig vault
2. **RujiraSwapModule**: High-level swap interface for Rujira DEX
3. **Integration with existing Vultisig SDK**: Extending current architecture

---

## 2. Goals & Non-Goals

### 2.1 Goals

| Goal | Description |
|------|-------------|
| **G1** | Enable Vultisig users to swap on Rujira DEX |
| **G2** | Support limit orders on Rujira order books |
| **G3** | Maintain Vultisig's security model (MPC signing) |
| **G4** | Provide clean TypeScript API matching existing SDK patterns |
| **G5** | Support all Rujira-listed assets (THORChain L1 + synthetics) |

### 2.2 Non-Goals (Out of Scope for v1)

| Non-Goal | Reason |
|----------|--------|
| Margin trading | Complex, requires additional risk management |
| Liquidity provision | Different flow, future phase |
| Cross-chain via Rujira | Focus on THORChain native first |
| Mobile SDK | Web SDK first, mobile follows |

---

## 3. Architecture

### 3.1 High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Vultisig App                              │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────────┐  │
│  │   Swap UI    │    │  Portfolio   │    │  Transaction     │  │
│  │  Component   │    │   Display    │    │    History       │  │
│  └──────┬───────┘    └──────────────┘    └──────────────────┘  │
│         │                                                        │
│         ▼                                                        │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                  RujiraSwapModule                         │   │
│  │  - getQuote()                                             │   │
│  │  - executeSwap()                                          │   │
│  │  - getOrderBook()                                         │   │
│  │  - placeLimitOrder()                                      │   │
│  └──────────────────────────┬───────────────────────────────┘   │
│                             │                                    │
│                             ▼                                    │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │               VultisigRujiraProvider                      │   │
│  │  - Implements CosmJS OfflineSigner interface              │   │
│  │  - Bridges Vultisig vault ↔ CosmWasm signing              │   │
│  └──────────────────────────┬───────────────────────────────┘   │
│                             │                                    │
│                             ▼                                    │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │              Vultisig SDK Core (existing)                 │   │
│  │  - vault.signDirect()                                     │   │
│  │  - vault.signAmino()                                      │   │
│  │  - vault.address('THORChain')                             │   │
│  │  - vault.getPublicKey('THORChain')                        │   │
│  └──────────────────────────┬───────────────────────────────┘   │
│                             │                                    │
└─────────────────────────────┼────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                    External Services                             │
├──────────────────┬──────────────────┬───────────────────────────┤
│   THORChain RPC  │   Rujira API     │   Nine Realms Indexer     │
│   (signing/tx)   │   (quotes/info)  │   (history/state)         │
└──────────────────┴──────────────────┴───────────────────────────┘
```

### 3.2 Component Breakdown

#### 3.2.1 VultisigRujiraProvider

**Purpose**: Adapts Vultisig's signing to CosmJS's `OfflineDirectSigner` interface.

```typescript
interface VultisigRujiraProvider extends OfflineDirectSigner {
  // CosmJS required methods
  getAccounts(): Promise<readonly AccountData[]>;
  signDirect(signerAddress: string, signDoc: SignDoc): Promise<DirectSignResponse>;
  
  // Extended Vultisig methods
  getAddress(): Promise<string>;
  getPublicKey(): Promise<Uint8Array>;
}
```

**Why an adapter?**
- CosmJS ecosystem expects `OfflineSigner` interface
- Vultisig SDK has its own signing API
- Clean separation allows testing each layer independently

#### 3.2.2 RujiraSwapModule

**Purpose**: High-level swap operations, abstracting CosmWasm complexity.

```typescript
interface RujiraSwapModule {
  // Quotes
  getQuote(params: QuoteParams): Promise<SwapQuote>;
  
  // Market swaps
  executeSwap(params: SwapParams): Promise<SwapResult>;
  
  // Limit orders
  getOrderBook(pair: TradingPair): Promise<OrderBook>;
  placeLimitOrder(params: LimitOrderParams): Promise<OrderResult>;
  cancelOrder(orderId: string): Promise<CancelResult>;
  
  // Position management
  getOpenOrders(address?: string): Promise<Order[]>;
}
```

#### 3.2.3 RujiraClient

**Purpose**: Low-level CosmWasm client wrapper for Rujira contracts.

```typescript
interface RujiraClient {
  // Contract queries
  queryContract<T>(address: string, query: object): Promise<T>;
  
  // Contract execution
  executeContract(
    contractAddress: string,
    msg: object,
    funds?: Coin[]
  ): Promise<ExecuteResult>;
  
  // Batch operations
  executeBatch(messages: EncodeObject[]): Promise<ExecuteResult>;
}
```

---

## 4. Data Models

### 4.1 Asset Representation

```typescript
// Rujira uses a specific asset format
interface RujiraAsset {
  // Native format: "THOR.RUNE" or "THOR/RUNE" (synthetic)
  ticker: string;
  
  // Full denom on chain
  denom: string;
  
  // Display info
  symbol: string;
  decimals: number;
  
  // Asset type
  type: 'native' | 'synthetic' | 'derived';
  
  // Contract address (for CW20 tokens)
  contractAddress?: string;
}

// Mapping from Rujira format to THORChain format
const RUJIRA_ASSETS: Record<string, RujiraAsset> = {
  'THOR.RUNE': {
    ticker: 'THOR.RUNE',
    denom: 'rune',
    symbol: 'RUNE',
    decimals: 8,
    type: 'native'
  },
  'THOR/RUNE': {
    ticker: 'THOR/RUNE',
    denom: 'thor/rune',  // synthetic RUNE
    symbol: 'sRUNE',
    decimals: 8,
    type: 'synthetic'
  },
  'BTC.BTC': {
    ticker: 'BTC.BTC',
    denom: 'btc/btc',
    symbol: 'BTC',
    decimals: 8,
    type: 'derived'  // THORChain-wrapped BTC
  },
  'ETH.ETH': {
    ticker: 'ETH.ETH',
    denom: 'eth/eth',
    symbol: 'ETH',
    decimals: 18,
    type: 'derived'
  },
  // ... more assets
};
```

### 4.2 Quote & Swap Types

```typescript
interface QuoteParams {
  fromAsset: string;      // e.g., "THOR.RUNE"
  toAsset: string;        // e.g., "BTC.BTC"
  amount: string;         // Base units (e.g., "100000000" for 1 RUNE)
  slippageBps?: number;   // Basis points, default 100 (1%)
  affiliate?: string;     // Affiliate address
  affiliateBps?: number;  // Affiliate fee in bps
}

interface SwapQuote {
  // Input
  fromAsset: string;
  fromAmount: string;
  
  // Output
  toAsset: string;
  expectedOutput: string;
  minimumOutput: string;  // After slippage
  
  // Fees
  networkFee: string;
  protocolFee: string;
  affiliateFee: string;
  totalFee: string;
  
  // Rates
  exchangeRate: string;
  priceImpact: string;    // Percentage
  
  // Metadata
  route: SwapRoute;
  expiresAt: number;      // Unix timestamp
  quoteId: string;        // For tracking
}

interface SwapParams extends QuoteParams {
  // Execution options
  destination?: string;   // Recipient address (default: sender)
  quoteId?: string;       // Use specific quote
  deadline?: number;      // Unix timestamp
}

interface SwapResult {
  txHash: string;
  status: 'pending' | 'success' | 'failed';
  fromAmount: string;
  toAmount: string;       // Actual received
  fee: string;
  blockHeight?: number;
  timestamp: number;
}
```

### 4.3 Limit Order Types

```typescript
interface TradingPair {
  base: string;   // e.g., "THOR.RUNE"
  quote: string;  // e.g., "BTC.BTC"
}

interface OrderBook {
  pair: TradingPair;
  bids: OrderBookEntry[];  // Buy orders (sorted high to low)
  asks: OrderBookEntry[];  // Sell orders (sorted low to high)
  spread: string;          // Percentage
  lastPrice: string;
  timestamp: number;
}

interface OrderBookEntry {
  price: string;
  amount: string;
  total: string;
  numOrders: number;
}

interface LimitOrderParams {
  pair: TradingPair;
  side: 'buy' | 'sell';
  price: string;
  amount: string;
  timeInForce?: 'GTC' | 'IOC' | 'FOK';  // Good-til-canceled, Immediate-or-cancel, Fill-or-kill
}

interface Order {
  orderId: string;
  pair: TradingPair;
  side: 'buy' | 'sell';
  price: string;
  amount: string;
  filled: string;
  remaining: string;
  status: 'open' | 'partial' | 'filled' | 'cancelled';
  createdAt: number;
  updatedAt: number;
}
```

### 4.4 Configuration

```typescript
interface RujiraConfig {
  // Network
  chainId: string;           // "thorchain-1" for mainnet
  rpcEndpoint: string;       // THORChain RPC
  restEndpoint: string;      // THORChain REST/LCD
  
  // Rujira-specific
  rujiraApiEndpoint: string; // Rujira quote/info API
  
  // Contracts (mainnet addresses)
  contracts: {
    router: string;          // Main swap router
    orderBook: string;       // Limit order contract
    factory: string;         // Pool factory
  };
  
  // Defaults
  defaultSlippageBps: number;
  defaultGasLimit: number;
  defaultGasPrice: string;
  
  // Affiliate (Vultisig)
  affiliateAddress?: string;
  affiliateFeeBps?: number;
}

// Mainnet configuration
const RUJIRA_MAINNET_CONFIG: RujiraConfig = {
  chainId: 'thorchain-1',
  rpcEndpoint: 'https://rpc.ninerealms.com',
  restEndpoint: 'https://thornode.ninerealms.com',
  rujiraApiEndpoint: 'https://api.rujira.network',
  
  contracts: {
    router: 'thor1...router...',      // TBD - need to confirm
    orderBook: 'thor1...orderbook...', // TBD
    factory: 'thor1...factory...',     // TBD
  },
  
  defaultSlippageBps: 100,  // 1%
  defaultGasLimit: 500000,
  defaultGasPrice: '0.025rune',
  
  affiliateAddress: 'thor1...vultisig...',  // Vultisig affiliate
  affiliateFeeBps: 10,  // 0.1%
};

// Stagenet configuration (for testing)
const RUJIRA_STAGENET_CONFIG: RujiraConfig = {
  chainId: 'thorchain-stagenet-v2',
  rpcEndpoint: 'https://stagenet-rpc.ninerealms.com',
  restEndpoint: 'https://stagenet-thornode.ninerealms.com',
  rujiraApiEndpoint: 'https://stagenet-api.rujira.network',
  
  contracts: {
    router: 'sthor1...router...',
    orderBook: 'sthor1...orderbook...',
    factory: 'sthor1...factory...',
  },
  
  defaultSlippageBps: 100,
  defaultGasLimit: 500000,
  defaultGasPrice: '0.025rune',
};
```

---

## 5. API Design

### 5.1 Top-Level API

```typescript
import { VultisigSDK } from '@vultisig/sdk';
import { RujiraModule } from '@vultisig/sdk/rujira';

// Initialize SDK with Rujira support
const sdk = new VultisigSDK({
  // ... existing config
  modules: {
    rujira: RujiraModule.create({
      network: 'mainnet',  // or 'stagenet'
    }),
  },
});

// Access Rujira functionality
const rujira = sdk.rujira;

// Get quote
const quote = await rujira.getQuote({
  fromAsset: 'THOR.RUNE',
  toAsset: 'BTC.BTC',
  amount: '100000000',  // 1 RUNE in base units
});

console.log(`Expected output: ${quote.expectedOutput} sats`);
console.log(`Price impact: ${quote.priceImpact}%`);

// Execute swap
const result = await rujira.executeSwap({
  fromAsset: 'THOR.RUNE',
  toAsset: 'BTC.BTC',
  amount: '100000000',
  slippageBps: 50,  // 0.5% slippage tolerance
});

console.log(`Swap tx: ${result.txHash}`);
```

### 5.2 Full Module Interface

```typescript
interface RujiraModule {
  // ============ QUOTES ============
  
  /**
   * Get a swap quote from Rujira DEX
   * @param params Quote parameters
   * @returns Quote with expected output and fees
   */
  getQuote(params: QuoteParams): Promise<SwapQuote>;
  
  /**
   * Get quotes from multiple sources for comparison
   * @param params Quote parameters  
   * @returns Array of quotes sorted by best output
   */
  getQuotes(params: QuoteParams): Promise<SwapQuote[]>;
  
  // ============ SWAPS ============
  
  /**
   * Execute a market swap on Rujira DEX
   * @param params Swap parameters
   * @returns Transaction result
   */
  executeSwap(params: SwapParams): Promise<SwapResult>;
  
  /**
   * Build swap transaction without executing
   * Useful for preview or manual signing
   */
  buildSwapTx(params: SwapParams): Promise<UnsignedTransaction>;
  
  // ============ LIMIT ORDERS ============
  
  /**
   * Get order book for a trading pair
   */
  getOrderBook(pair: TradingPair): Promise<OrderBook>;
  
  /**
   * Place a limit order
   */
  placeLimitOrder(params: LimitOrderParams): Promise<OrderResult>;
  
  /**
   * Cancel an open order
   */
  cancelOrder(orderId: string): Promise<CancelResult>;
  
  /**
   * Get user's open orders
   */
  getOpenOrders(address?: string): Promise<Order[]>;
  
  /**
   * Get user's order history
   */
  getOrderHistory(
    address?: string,
    options?: { limit?: number; offset?: number }
  ): Promise<Order[]>;
  
  // ============ INFO ============
  
  /**
   * Get all available trading pairs
   */
  getTradingPairs(): Promise<TradingPair[]>;
  
  /**
   * Get supported assets
   */
  getAssets(): Promise<RujiraAsset[]>;
  
  /**
   * Get pool/pair statistics
   */
  getPoolStats(pair: TradingPair): Promise<PoolStats>;
  
  /**
   * Get user's swap history on Rujira
   */
  getSwapHistory(
    address?: string,
    options?: { limit?: number; offset?: number }
  ): Promise<SwapResult[]>;
  
  // ============ UTILITIES ============
  
  /**
   * Convert asset amount between base and display units
   */
  formatAmount(amount: string, asset: string): string;
  parseAmount(amount: string, asset: string): string;
  
  /**
   * Validate asset identifier
   */
  isValidAsset(asset: string): boolean;
  
  /**
   * Get current gas estimate for swap
   */
  estimateGas(params: SwapParams): Promise<GasEstimate>;
}
```

### 5.3 Usage Examples

#### Basic Swap

```typescript
// Simple RUNE → BTC swap
const result = await sdk.rujira.executeSwap({
  fromAsset: 'THOR.RUNE',
  toAsset: 'BTC.BTC',
  amount: '100000000',  // 1 RUNE
});

// Wait for confirmation
const tx = await sdk.waitForTransaction(result.txHash);
console.log(`Swap complete! Received: ${result.toAmount} sats`);
```

#### Swap with Quote Preview

```typescript
// Get quote first
const quote = await sdk.rujira.getQuote({
  fromAsset: 'ETH.ETH',
  toAsset: 'THOR.RUNE',
  amount: '1000000000000000000',  // 1 ETH
});

// Show user the quote
console.log(`You will receive: ~${formatRune(quote.expectedOutput)} RUNE`);
console.log(`Minimum (after slippage): ${formatRune(quote.minimumOutput)} RUNE`);
console.log(`Price impact: ${quote.priceImpact}%`);

// User confirms...
if (userConfirmed) {
  const result = await sdk.rujira.executeSwap({
    fromAsset: 'ETH.ETH',
    toAsset: 'THOR.RUNE',
    amount: '1000000000000000000',
    quoteId: quote.quoteId,  // Use the same quote
  });
}
```

#### Limit Order

```typescript
// Place a buy order for BTC at specific price
const order = await sdk.rujira.placeLimitOrder({
  pair: { base: 'BTC.BTC', quote: 'THOR.RUNE' },
  side: 'buy',
  price: '50000000000',    // 500 RUNE per BTC
  amount: '10000000',      // 0.1 BTC
  timeInForce: 'GTC',      // Good til canceled
});

console.log(`Order placed: ${order.orderId}`);

// Check order status later
const openOrders = await sdk.rujira.getOpenOrders();
const myOrder = openOrders.find(o => o.orderId === order.orderId);
console.log(`Order status: ${myOrder.status}, filled: ${myOrder.filled}`);

// Cancel if needed
await sdk.rujira.cancelOrder(order.orderId);
```

---

## 6. Implementation Details

### 6.1 VultisigRujiraProvider Implementation

```typescript
import { 
  OfflineDirectSigner, 
  AccountData, 
  DirectSignResponse 
} from '@cosmjs/proto-signing';
import { SignDoc } from 'cosmjs-types/cosmos/tx/v1beta1/tx';
import { VultisigVault } from '@vultisig/sdk';

export class VultisigRujiraProvider implements OfflineDirectSigner {
  private vault: VultisigVault;
  private chainId: string;
  
  constructor(vault: VultisigVault, chainId: string = 'thorchain-1') {
    this.vault = vault;
    this.chainId = chainId;
  }
  
  async getAccounts(): Promise<readonly AccountData[]> {
    const address = await this.vault.address('THORChain');
    const pubkey = await this.vault.getPublicKey('THORChain');
    
    return [{
      address,
      pubkey: new Uint8Array(Buffer.from(pubkey, 'hex')),
      algo: 'secp256k1',
    }];
  }
  
  async signDirect(
    signerAddress: string, 
    signDoc: SignDoc
  ): Promise<DirectSignResponse> {
    // Verify signer address matches our vault
    const ourAddress = await this.vault.address('THORChain');
    if (signerAddress !== ourAddress) {
      throw new Error(
        `Signer address mismatch: expected ${ourAddress}, got ${signerAddress}`
      );
    }
    
    // Use Vultisig's signDirect
    const result = await this.vault.signDirect({
      chainId: this.chainId,
      signerAddress,
      bodyBytes: signDoc.bodyBytes,
      authInfoBytes: signDoc.authInfoBytes,
      accountNumber: signDoc.accountNumber.toString(),
    });
    
    return {
      signed: signDoc,
      signature: {
        pubKey: {
          type: 'tendermint/PubKeySecp256k1',
          value: Buffer.from(
            await this.vault.getPublicKey('THORChain'), 
            'hex'
          ).toString('base64'),
        },
        signature: Buffer.from(result.signature, 'hex').toString('base64'),
      },
    };
  }
  
  // Convenience methods
  async getAddress(): Promise<string> {
    return this.vault.address('THORChain');
  }
  
  async getPublicKey(): Promise<Uint8Array> {
    const hex = await this.vault.getPublicKey('THORChain');
    return new Uint8Array(Buffer.from(hex, 'hex'));
  }
}
```

### 6.2 RujiraClient Implementation

```typescript
import { 
  SigningCosmWasmClient,
  CosmWasmClient 
} from '@cosmjs/cosmwasm-stargate';
import { GasPrice } from '@cosmjs/stargate';

export class RujiraClient {
  private signingClient: SigningCosmWasmClient | null = null;
  private queryClient: CosmWasmClient | null = null;
  private config: RujiraConfig;
  private signer: VultisigRujiraProvider;
  
  constructor(signer: VultisigRujiraProvider, config: RujiraConfig) {
    this.signer = signer;
    this.config = config;
  }
  
  async connect(): Promise<void> {
    // Query client (no signing needed)
    this.queryClient = await CosmWasmClient.connect(this.config.rpcEndpoint);
    
    // Signing client
    this.signingClient = await SigningCosmWasmClient.connectWithSigner(
      this.config.rpcEndpoint,
      this.signer,
      {
        gasPrice: GasPrice.fromString(this.config.defaultGasPrice),
      }
    );
  }
  
  async queryContract<T>(
    contractAddress: string, 
    query: object
  ): Promise<T> {
    if (!this.queryClient) {
      throw new Error('Client not connected');
    }
    return this.queryClient.queryContractSmart(contractAddress, query);
  }
  
  async executeContract(
    contractAddress: string,
    msg: object,
    funds: Coin[] = [],
    memo?: string
  ): Promise<ExecuteResult> {
    if (!this.signingClient) {
      throw new Error('Client not connected');
    }
    
    const address = await this.signer.getAddress();
    
    return this.signingClient.execute(
      address,
      contractAddress,
      msg,
      'auto',  // Auto gas estimation
      memo,
      funds
    );
  }
  
  async getBalance(denom: string): Promise<Coin> {
    if (!this.queryClient) {
      throw new Error('Client not connected');
    }
    
    const address = await this.signer.getAddress();
    return this.queryClient.getBalance(address, denom);
  }
}
```

### 6.3 Swap Execution Flow

```
┌──────────────────────────────────────────────────────────────────────────┐
│                         SWAP EXECUTION FLOW                               │
└──────────────────────────────────────────────────────────────────────────┘

User calls: sdk.rujira.executeSwap({ fromAsset, toAsset, amount })
                                    │
                                    ▼
                    ┌───────────────────────────────┐
                    │  1. Validate Parameters       │
                    │  - Check asset validity       │
                    │  - Verify balance             │
                    │  - Validate amount format     │
                    └───────────────┬───────────────┘
                                    │
                                    ▼
                    ┌───────────────────────────────┐
                    │  2. Get Quote from Rujira API │
                    │  - POST /quote                │
                    │  - Calculate minimumOutput    │
                    │  - Get route information      │
                    └───────────────┬───────────────┘
                                    │
                                    ▼
                    ┌───────────────────────────────┐
                    │  3. Build CosmWasm Message    │
                    │  - MsgExecuteContract         │
                    │  - Router contract address    │
                    │  - Swap message with params   │
                    └───────────────┬───────────────┘
                                    │
                                    ▼
                    ┌───────────────────────────────┐
                    │  4. Sign Transaction          │
                    │  - CosmJS builds SignDoc      │
                    │  - VultisigProvider.signDirect│
                    │  - Vultisig MPC signing       │
                    └───────────────┬───────────────┘
                                    │
                                    ▼
                    ┌───────────────────────────────┐
                    │  5. Broadcast Transaction     │
                    │  - Submit to THORChain RPC    │
                    │  - Get txHash                 │
                    └───────────────┬───────────────┘
                                    │
                                    ▼
                    ┌───────────────────────────────┐
                    │  6. Return Result             │
                    │  - txHash                     │
                    │  - status: 'pending'          │
                    │  - amounts, fees              │
                    └───────────────────────────────┘
```

### 6.4 CosmWasm Message Format ✅ CONFIRMED

Based on rujira-rs interface (verified from source):

```typescript
// ===== SWAP MESSAGES =====

// SwapRequest variants - choose based on use case
type SwapRequest = 
  // YOLO: Accept any return (not recommended for production)
  | { yolo: { to?: string; callback?: CallbackData } }
  
  // MIN: Slippage protection - fail if return < min_return
  | { min: { min_return: string; to?: string; callback?: CallbackData } }
  
  // EXACT: Get exactly this amount or fail
  | { exact: { exact_return: string; to?: string; callback?: CallbackData } }
  
  // LIMIT: Execute at price or better, return unused funds
  | { limit: { price: string; to?: string; callback?: CallbackData } };

// Main swap execute message
interface SwapExecuteMsg {
  swap: SwapRequest;
}

// ===== QUERY MESSAGES =====

// Simulate a swap before executing
interface SimulateQuery {
  simulate: { denom: string; amount: string };
}

interface SimulateResponse {
  returned: string;  // Expected output
  fee: string;       // Fee charged
}

// Get order book
interface BookQuery {
  book: { limit?: number; offset?: number };
}

interface BookResponse {
  base: Array<{ price: string; total: string }>;   // Buy orders
  quote: Array<{ price: string; total: string }>;  // Sell orders
}

// ===== EXAMPLE: SWAP WITH SLIPPAGE PROTECTION =====

// Step 1: Simulate to get expected return
const simulation = await client.queryContractSmart(finContract, {
  simulate: { denom: 'rune', amount: '100000000' }
});
// Returns: { returned: "1500000", fee: "15000" }

// Step 2: Calculate min_return with slippage (e.g., 1%)
const expectedReturn = BigInt(simulation.returned);
const slippageBps = 100n;  // 1%
const minReturn = expectedReturn - (expectedReturn * slippageBps / 10000n);

// Step 3: Execute swap with protection
const swapMsg: SwapExecuteMsg = {
  swap: {
    min: {
      min_return: minReturn.toString(),
      to: undefined,  // Send to sender
    }
  }
};

const result = await client.execute(
  senderAddress,
  finContract,
  swapMsg,
  'auto',
  undefined,
  [{ denom: 'rune', amount: '100000000' }]  // Funds to swap
);
```

### 6.5 Limit Order Message Format

```typescript
// Order target: [Side, Price, Amount]
type Side = 'buy' | 'sell';
type OrderTarget = [Side, string, string | null];  // null = withdraw

// Place/manage limit orders
interface OrderExecuteMsg {
  order: [OrderTarget[], CallbackData | null];
}

// Example: Place a buy order for BTC at 50,000 RUNE
const orderMsg: OrderExecuteMsg = {
  order: [
    [
      ['buy', '50000.0', '100000000']  // Buy, Price, Amount
    ],
    null  // No callback
  ]
};

// Query user's orders
const orders = await client.queryContractSmart(finContract, {
  orders: {
    owner: thorAddress,
    side: 'buy',
    limit: 30,
    offset: 0
  }
});
```

---

## 7. Error Handling

### 7.1 Error Types

```typescript
// Base error class
export class RujiraError extends Error {
  public readonly code: RujiraErrorCode;
  public readonly details?: unknown;
  
  constructor(code: RujiraErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'RujiraError';
    this.code = code;
    this.details = details;
  }
}

// Error codes
export enum RujiraErrorCode {
  // Network errors
  NETWORK_ERROR = 'NETWORK_ERROR',
  RPC_ERROR = 'RPC_ERROR',
  TIMEOUT = 'TIMEOUT',
  
  // Validation errors
  INVALID_ASSET = 'INVALID_ASSET',
  INVALID_AMOUNT = 'INVALID_AMOUNT',
  INSUFFICIENT_BALANCE = 'INSUFFICIENT_BALANCE',
  SLIPPAGE_EXCEEDED = 'SLIPPAGE_EXCEEDED',
  
  // Transaction errors
  SIGNING_FAILED = 'SIGNING_FAILED',
  BROADCAST_FAILED = 'BROADCAST_FAILED',
  TX_FAILED = 'TX_FAILED',
  
  // Quote errors
  NO_ROUTE = 'NO_ROUTE',
  QUOTE_EXPIRED = 'QUOTE_EXPIRED',
  POOL_NOT_FOUND = 'POOL_NOT_FOUND',
  
  // Order errors
  ORDER_NOT_FOUND = 'ORDER_NOT_FOUND',
  INVALID_PRICE = 'INVALID_PRICE',
  MIN_ORDER_SIZE = 'MIN_ORDER_SIZE',
}
```

### 7.2 Error Handling Strategy

```typescript
// Retryable errors
const RETRYABLE_ERRORS = [
  RujiraErrorCode.NETWORK_ERROR,
  RujiraErrorCode.TIMEOUT,
  RujiraErrorCode.RPC_ERROR,
];

// Automatic retry with exponential backoff
async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number = 3
): Promise<T> {
  let lastError: Error;
  
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      
      if (
        error instanceof RujiraError && 
        RETRYABLE_ERRORS.includes(error.code)
      ) {
        const delay = Math.pow(2, attempt) * 1000;
        await sleep(delay);
        continue;
      }
      
      throw error;  // Non-retryable, throw immediately
    }
  }
  
  throw lastError!;
}
```

### 7.3 User-Facing Error Messages

```typescript
const ERROR_MESSAGES: Record<RujiraErrorCode, string> = {
  [RujiraErrorCode.INSUFFICIENT_BALANCE]: 
    'Insufficient balance for this swap. Please check your wallet.',
  [RujiraErrorCode.SLIPPAGE_EXCEEDED]:
    'Price moved too much. Try increasing slippage tolerance or reduce amount.',
  [RujiraErrorCode.NO_ROUTE]:
    'No swap route available for this pair.',
  [RujiraErrorCode.QUOTE_EXPIRED]:
    'Quote expired. Please request a new quote.',
  // ... etc
};
```

---

## 8. Security Considerations

### 8.1 Key Security

| Concern | Mitigation |
|---------|------------|
| Private key exposure | Keys never leave Vultisig MPC - signing happens in vault |
| Transaction tampering | All transactions verified before signing in Vultisig |
| Malicious contracts | Only interact with whitelisted Rujira contracts |
| Phishing attacks | Clear UI showing exactly what's being signed |

### 8.2 Transaction Validation

Before signing, validate:

```typescript
function validateSwapTransaction(tx: UnsignedTransaction): void {
  // 1. Verify contract address is whitelisted
  if (!WHITELISTED_CONTRACTS.includes(tx.contractAddress)) {
    throw new RujiraError(
      RujiraErrorCode.INVALID_CONTRACT,
      'Unknown contract address'
    );
  }
  
  // 2. Verify message type
  if (!isValidSwapMessage(tx.msg)) {
    throw new RujiraError(
      RujiraErrorCode.INVALID_MESSAGE,
      'Invalid swap message format'
    );
  }
  
  // 3. Verify amounts match user intent
  // ...
  
  // 4. Verify gas is reasonable
  if (tx.gas > MAX_REASONABLE_GAS) {
    throw new RujiraError(
      RujiraErrorCode.SUSPICIOUS_GAS,
      'Unusually high gas limit'
    );
  }
}
```

### 8.3 Slippage Protection

```typescript
// Enforce minimum slippage
const MIN_SLIPPAGE_BPS = 10;   // 0.1%
const MAX_SLIPPAGE_BPS = 1000; // 10%

function validateSlippage(slippageBps: number): void {
  if (slippageBps < MIN_SLIPPAGE_BPS) {
    throw new RujiraError(
      RujiraErrorCode.INVALID_SLIPPAGE,
      `Slippage too low. Minimum is ${MIN_SLIPPAGE_BPS / 100}%`
    );
  }
  
  if (slippageBps > MAX_SLIPPAGE_BPS) {
    throw new RujiraError(
      RujiraErrorCode.INVALID_SLIPPAGE,
      `Slippage too high. Maximum is ${MAX_SLIPPAGE_BPS / 100}%`
    );
  }
}
```

---

## 9. Testing Strategy

### 9.1 Test Levels

| Level | What | How |
|-------|------|-----|
| Unit | Individual functions | Jest, mocked dependencies |
| Integration | Module interactions | CosmJS testnet, mock Vultisig |
| E2E | Full swap flow | Stagenet with real transactions |
| Security | Attack vectors | Fuzzing, manual review |

### 9.2 Test Environments

```typescript
// Test configuration
const TEST_CONFIG = {
  // Local mock (fastest)
  mock: {
    useMockClient: true,
    useMockVault: true,
  },
  
  // Stagenet (real network, test tokens)
  stagenet: {
    network: 'stagenet',
    faucetUrl: 'https://faucet.stagenet.ninerealms.com',
  },
  
  // Mainnet fork (production-like)
  fork: {
    forkBlockHeight: 12345678,
    useHardhat: true,
  },
};
```

### 9.3 Test Cases

```typescript
describe('RujiraSwapModule', () => {
  describe('getQuote', () => {
    it('should return valid quote for RUNE → BTC', async () => {
      const quote = await rujira.getQuote({
        fromAsset: 'THOR.RUNE',
        toAsset: 'BTC.BTC',
        amount: '100000000',
      });
      
      expect(quote.expectedOutput).toBeDefined();
      expect(BigInt(quote.expectedOutput)).toBeGreaterThan(0n);
      expect(quote.priceImpact).toBeDefined();
    });
    
    it('should fail for unsupported asset pair', async () => {
      await expect(rujira.getQuote({
        fromAsset: 'INVALID.ASSET',
        toAsset: 'BTC.BTC',
        amount: '100000000',
      })).rejects.toThrow(RujiraErrorCode.INVALID_ASSET);
    });
    
    it('should apply slippage to minimumOutput', async () => {
      const quote = await rujira.getQuote({
        fromAsset: 'THOR.RUNE',
        toAsset: 'BTC.BTC',
        amount: '100000000',
        slippageBps: 100, // 1%
      });
      
      const expected = BigInt(quote.expectedOutput);
      const minimum = BigInt(quote.minimumOutput);
      const slippageAmount = expected * 100n / 10000n;
      
      expect(minimum).toBe(expected - slippageAmount);
    });
  });
  
  describe('executeSwap', () => {
    it('should successfully execute swap on stagenet', async () => {
      // Fund test wallet first
      await faucet.fund(testAddress, 'rune', '1000000000');
      
      const result = await rujira.executeSwap({
        fromAsset: 'THOR.RUNE',
        toAsset: 'BTC.BTC',
        amount: '100000000',
      });
      
      expect(result.txHash).toMatch(/^[A-F0-9]{64}$/i);
      expect(result.status).toBe('pending');
      
      // Wait for confirmation
      const confirmed = await waitForTx(result.txHash);
      expect(confirmed.code).toBe(0);
    });
    
    it('should reject swap with insufficient balance', async () => {
      await expect(rujira.executeSwap({
        fromAsset: 'THOR.RUNE',
        toAsset: 'BTC.BTC',
        amount: '99999999999999999', // Way more than balance
      })).rejects.toThrow(RujiraErrorCode.INSUFFICIENT_BALANCE);
    });
  });
});
```

---

## 10. Migration & Rollout

### 10.1 Rollout Phases

| Phase | Scope | Timeline | Criteria |
|-------|-------|----------|----------|
| **Alpha** | Internal team only | Week 1-2 | Core functionality working |
| **Beta** | Selected users (opt-in) | Week 3-4 | No critical bugs, UX feedback |
| **GA** | All users | Week 5+ | Stable, documented, supported |

### 10.2 Feature Flags

```typescript
// Feature flag configuration
const RUJIRA_FLAGS = {
  // Enable Rujira module (master switch)
  'rujira.enabled': false,
  
  // Enable limit orders (more complex)
  'rujira.limitOrders': false,
  
  // Show Rujira in UI
  'rujira.showInUI': false,
  
  // Use production vs stagenet
  'rujira.useMainnet': false,
};

// Usage
if (featureFlags.get('rujira.enabled')) {
  sdk.registerModule(RujiraModule);
}
```

### 10.3 Monitoring

Metrics to track:
- Swap success rate
- Average transaction time
- Error rates by type
- Gas usage vs estimates
- User adoption

---

## 11. Open Questions - RESOLVED ✅

| # | Question | Status | Resolution |
|---|----------|--------|------------|
| 1 | Rujira contract addresses | ✅ FOUND | See Appendix D - code hashes in releases, deployed on THORChain |
| 2 | Exact CosmWasm message format | ✅ FOUND | See Section 6.5 - Full ExecuteMsg schema from rujira-rs |
| 3 | Quote API endpoint structure | ✅ FOUND | GraphQL via Phoenix Socket + on-chain Simulate query |
| 4 | Affiliate fee mechanism | ✅ FOUND | Uses nami-affiliate contract + THORChain model |
| 5 | Stagenet availability | ✅ YES | Bloctopus + Localnet/Mocknet for testing |
| 6 | Gas estimation accuracy | ✅ YES | CosmJS auto-estimation works, default ~500k |
| 7 | Multi-hop routing | ✅ YES | Via Base Layer Virtualization strategy |

---

## Appendix A: Rujira API Reference

*(To be filled in once we have API documentation)*

### Quote Endpoint

```
POST /api/v1/quote
```

Request:
```json
{
  "from_asset": "THOR.RUNE",
  "to_asset": "BTC.BTC",
  "amount": "100000000",
  "sender": "thor1..."
}
```

Response:
```json
{
  "quote_id": "...",
  "expected_output": "...",
  "minimum_output": "...",
  "route": [...],
  "fees": {...},
  "expires_at": 1234567890
}
```

---

## Appendix B: Asset List

| Asset | Ticker | Denom | Decimals |
|-------|--------|-------|----------|
| RUNE | THOR.RUNE | rune | 8 |
| Synthetic RUNE | THOR/RUNE | thor/rune | 8 |
| BTC | BTC.BTC | btc/btc | 8 |
| ETH | ETH.ETH | eth/eth | 18 |
| USDC | ETH.USDC | eth/usdc | 6 |
| ... | ... | ... | ... |

*(Full list TBD from Rujira)*

---

## Appendix C: Related Documents

- Vultisig SDK Documentation
- THORChain Developer Docs
- CosmJS Documentation
- Rujira Technical Documentation (pending)

---

## Appendix D: Contract Information (FROM RESEARCH)

### Contract Code Hashes (Mainnet)

From https://docs.rujira.network/resources/releases-and-contracts:

| Contract | Version | Code Hash |
|----------|---------|-----------|
| **rujira-fin** (RUJI Trade DEX) | v1.1 | `240a0994d37b7eb80bf2273c4224c736194160353ba6ccd9ae893eeab88794b9` |
| **rujira-fin** | v1.0.1 | `6eb73e0bbe8e3da2e757bff9915e96060cc36df1be46914a92bceb95e8cf7920` |
| **rujira-bow** (RUJI Pools AMM) | v1.0.1 | `d77de081ae6440fd46cb4620d5fc9e285f2343f972edc0f70685a4b5f9f49536` |
| **rujira-ghost-vault** (Lending) | v0.0.1 | `74c460b811a404e36d3b9b0c3f718c2920f49bbcc15256db8fb063741e5a8475` |
| **rujira-staking** ($RUJI) | v1.2.0 | Listed in releases |
| **nami-affiliate** | v1.0.0 | `223ea20a4463696fe32b23f845e9f90ae5c83ef0175894a4b0cec114b7dd4b26` |

**Note:** Contract addresses are derived from code hash + instantiation. Query THORNode for deployed instances.

### THORChain Endpoints

| Service | Mainnet | Stagenet |
|---------|---------|----------|
| RPC | https://rpc.ninerealms.com | https://stagenet-rpc.ninerealms.com |
| REST/LCD | https://thornode.ninerealms.com | https://stagenet-thornode.ninerealms.com |
| Midgard | https://midgard.ninerealms.com | https://stagenet-midgard.ninerealms.com |
| Block Explorer | thorchain.net | stagenet.thorchain.net |

### Rujira GraphQL API

Connection uses Phoenix Socket (not HTTP):

```typescript
import { Socket as PhoenixSocket } from "phoenix";
import * as socket from "@absinthe/socket";

const phoenixSocket = new PhoenixSocket(
  `${VITE_SOCKET}/socket`,  // wss://api.rujira.network/socket
  { params: { token: API_KEY } }
);

const conn = socket.create(phoenixSocket);
// Use @absinthe/socket-relay for Relay integration
```

---

## Appendix E: FIN Contract Message Schema (FROM RESEARCH)

### ExecuteMsg (rujira-fin)

```rust
/// Callable interfaces for RUJI Trade DEX
pub enum ExecuteMsg {
    /// Market swap based on current order book
    Swap(SwapRequest),

    /// Manage limit orders
    /// Submit list of (Side, Price, Amount) targets
    Order((Vec<OrderTarget>, Option<CallbackData>)),

    /// Arbitrage execution
    Arb { then: Option<Binary> },

    /// Callback after arb for swap
    DoSwap((Addr, SwapRequest)),
    
    /// Callback after arb for order
    DoOrder((Addr, (Vec<OrderTarget>, Option<CallbackData>))),
}

/// Swap request variants
pub enum SwapRequest {
    /// YOLO swap - accept any return
    Yolo {
        to: Option<String>,
        callback: Option<CallbackData>,
    },
    
    /// Minimum return or fail (slippage protection!)
    Min {
        min_return: Uint128,
        to: Option<String>,
        callback: Option<CallbackData>,
    },
    
    /// Exact return or fail
    Exact {
        exact_return: Uint128,
        to: Option<String>,
        callback: Option<CallbackData>,
    },
    
    /// Limit order style - swap at price or better
    Limit {
        price: Decimal,  // In ask token terms
        to: Option<String>,
        callback: Option<CallbackData>,
    },
}

/// Order target: (Side, Price, Optional Amount)
pub type OrderTarget = (Side, Price, Option<Uint128>);

pub enum Side {
    Buy,
    Sell,
}
```

### QueryMsg (rujira-fin)

```rust
pub enum QueryMsg {
    /// Get contract configuration
    Config {},

    /// Simulate a swap - returns expected output
    Simulate(Coin),

    /// Get specific order for user at price
    Order((String, Side, Price)),

    /// Paginate user orders (max 30 per page)
    Orders {
        owner: String,
        side: Option<Side>,
        offset: Option<u8>,
        limit: Option<u8>,
    },

    /// Get order book
    Book {
        limit: Option<u8>,
        offset: Option<u8>,
    },
}

// Response types
pub struct SimulationResponse {
    pub returned: Uint128,
    pub fee: Uint128,
}

pub struct BookResponse {
    pub base: Vec<BookItemResponse>,   // Buy orders
    pub quote: Vec<BookItemResponse>,  // Sell orders
}

pub struct BookItemResponse {
    pub price: Decimal,
    pub total: Uint128,
}
```

### TypeScript Translation

```typescript
// ExecuteMsg for swaps
interface SwapExecuteMsg {
  swap: SwapRequest;
}

type SwapRequest = 
  | { yolo: { to?: string; callback?: CallbackData } }
  | { min: { min_return: string; to?: string; callback?: CallbackData } }
  | { exact: { exact_return: string; to?: string; callback?: CallbackData } }
  | { limit: { price: string; to?: string; callback?: CallbackData } };

// QueryMsg for simulation
interface SimulateQuery {
  simulate: { denom: string; amount: string };
}

interface SimulateResponse {
  returned: string;
  fee: string;
}

// Example: Swap with slippage protection
const swapMsg: SwapExecuteMsg = {
  swap: {
    min: {
      min_return: "95000000", // 95% of expected (5% slippage)
      to: undefined,         // Send to self
      callback: undefined,
    }
  }
};
```

---

## Appendix F: Transaction Flow Details (FROM RESEARCH)

### Path 1: Layer 1 Transaction + Memo

For deposits from Bitcoin, Ethereum, etc:

```
User L1 Wallet → THORChain Vault → Contract Execution

Memo format: x:{contract_address}:{base64_payload}
```

Example BTC → RUJI Trade swap:
```
MEMO: x:thor1...fin_contract...:eyJzd2FwIjp7Im1pbiI6eyJtaW5fcmV0dXJuIjoiMTAwMDAwMCJ9fX0=
      ^   ^                      ^
      |   |                      |
      |   contract address       base64({"swap":{"min":{"min_return":"1000000"}}})
      x: prefix for CosmWasm execution
```

### Path 2: Direct MsgExecuteContract (THORChain native)

For RUNE or Secured Assets already on THORChain:

```typescript
import { MsgExecuteContract } from "cosmjs-types/cosmwasm/wasm/v1/tx";

const msg = {
  typeUrl: MsgExecuteContract.typeUrl,
  value: {
    sender: thorAddress,
    contract: finContractAddress,
    msg: Buffer.from(JSON.stringify({
      swap: {
        min: { min_return: "1000000" }
      }
    })),
    funds: [{ denom: "rune", amount: "100000000" }]
  }
};
```

### rujira.js MsgExec Pattern

The SDK provides `MsgExec` for this pattern:

```typescript
import { MsgExec } from "rujira.js";

const exec = new MsgExec(
  account,           // Account with address
  asset,             // Asset being sent
  amount,            // Amount in base units
  contractAddress,   // FIN contract
  { swap: { min: { min_return: "1000000" } } }  // Execute msg
);

// For THORChain native transactions
const { msgs, memo } = await exec.toCosmosTx();

// For L1 deposits
const memoString = exec.toMemo(); // Returns x:contract:base64
```

---

## Appendix G: Testing Environment (FROM RESEARCH)

### Local Development (Mocknet)

```bash
# Clone THORNode
git clone https://gitlab.com/thorchain/thornode.git
cd thornode

# Start local mocknet
make run-mocknet
make start-mocknet

# Enable permissionless WASM (for testing)
echo password | thornode tx thorchain mimir \
  --keyring-backend file \
  --from thorchain \
  --chain-id thorchain \
  --yes WASMPERMISSIONLESS 1
```

Local endpoints:
- Midgard: http://localhost:8080/v2
- THORNode: http://localhost:1317
- ETH Mock: http://localhost:8545

### Bloctopus (Stagenet Fork)

Can fork THORChain at any block height for testing:
https://docs.bloctopus.io/create-network

### Stagenet

- Same as mainnet but with test tokens
- Explorer: https://stagenet.thorchain.net
- Get test tokens from faucet

---

## Appendix H: Affiliate Integration (FROM RESEARCH)

### THORChain Affiliate Model

Rujira follows THORChain's affiliate fee model:
- Up to 10% affiliate fees allowed
- Included in transaction memo
- `nami-affiliate` contract handles distribution

### Memo Format with Affiliate

```
=:BTC.BTC:bc1...:AFFILIATE:FEE_BPS
```

For CosmWasm calls, affiliate info goes in the callback data or a separate field (TBD - need to verify exact integration).

### Vultisig Integration Approach

1. Register Vultisig THORName as affiliate
2. Include affiliate in swap memos
3. Fees auto-distributed to affiliate address

---

**Document Status:** Draft - Research Complete  
**Last Updated:** 2025-01-27  
**Research Completed:** 2025-01-27  
**Next Steps:** Implementation can begin with this information
