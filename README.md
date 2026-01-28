# @vultisig/rujira

TypeScript SDK for integrating Vultisig with [Rujira DEX](https://rujira.network) - the THORChain App Layer orderbook exchange.

> ⚠️ **Alpha** - API may change. Not yet published to npm.

## Features

- 🔍 **Auto-discovery** - Finds all FIN contracts automatically (no manual config)
- 💱 **Swap module** - Quote and execute market swaps
- 📊 **Orderbook access** - Query live order books
- 🔐 **Vultisig integration** - MPC signing via VultisigRujiraProvider
- 🌐 **Cross-chain** - Build L1 deposit memos for BTC/ETH/etc

## Installation

```bash
npm install @vultisig/rujira
# or
yarn add @vultisig/rujira
```

## Quick Start

### Read-Only (Quotes & Discovery)

```typescript
import { RujiraClient } from '@vultisig/rujira';

const client = new RujiraClient({ network: 'mainnet' });
await client.connect();

// Discover all available markets
const markets = await client.discovery.listMarkets();
console.log(`Found ${markets.length} trading pairs`);

// Get a swap quote
const quote = await client.swap.getQuote({
  fromAsset: 'BTC.BTC',
  toAsset: 'THOR.RUNE',
  amount: '10000000', // 0.1 BTC (8 decimals)
  slippageBps: 100    // 1% max slippage
});

console.log({
  expectedOutput: quote.expectedOutput,
  minimumOutput: quote.minimumOutput,
  priceImpact: quote.priceImpact,
  fees: quote.fees
});
```

### With Vultisig Signer (Execute Trades)

```typescript
import { RujiraClient } from '@vultisig/rujira';
import { VultisigRujiraProvider } from '@vultisig/rujira/signer';

// Create signer from Vultisig vault
const signer = new VultisigRujiraProvider(vault, {
  chainId: 'thorchain-1',
  addressPrefix: 'thor'
});

const client = new RujiraClient({ 
  network: 'mainnet',
  signer 
});
await client.connect();

// Execute a swap
const result = await client.swap.executeSwap({
  fromAsset: 'BTC.BTC',
  toAsset: 'THOR.RUNE',
  amount: '10000000'
});

console.log(`TX Hash: ${result.txHash}`);

// Wait for confirmation
const confirmed = await client.waitForTransaction(result.txHash);
```

### Cross-Chain (L1 Deposits)

For swapping from external chains like Bitcoin or Ethereum:

```typescript
// Build memo for L1 deposit
const memo = await client.swap.buildL1Memo({
  fromAsset: 'BTC.BTC',
  toAsset: 'THOR.RUNE',
  amount: '10000000',
  destination: 'thor1abc...'
});

// Returns: "x:thor1fin...:eyJzd2FwIjp7...}}"
// Send BTC to THORChain vault with this memo
```

## API Reference

### RujiraClient

Main client for interacting with Rujira DEX.

```typescript
const client = new RujiraClient({
  network: 'mainnet' | 'stagenet',  // Default: 'mainnet'
  signer?: RujiraSigner,            // Optional, for transactions
  rpcEndpoint?: string,             // Custom RPC override
  debug?: boolean                   // Enable logging
});
```

### Discovery Module

Auto-discovers FIN contracts from the chain.

```typescript
// Discover all markets (cached for 5 min)
const contracts = await client.discovery.discoverContracts();
// { fin: { "BTC.BTC/THOR.RUNE": "thor1...", ... } }

// Find a specific market
const market = await client.discovery.findMarket('BTC.BTC', 'THOR.RUNE');
console.log(market.address);

// List all markets with details
const markets = await client.discovery.listMarkets();
```

### Swap Module

Quote and execute market swaps.

```typescript
// Get a quote (read-only, no signer needed)
const quote = await client.swap.getQuote({
  fromAsset: string,    // e.g., "BTC.BTC"
  toAsset: string,      // e.g., "THOR.RUNE"
  amount: string,       // In base units (satoshis, wei, etc.)
  slippageBps?: number, // Default: 100 (1%)
  destination?: string  // Recipient address (optional)
});

// Execute a quote (requires signer)
const result = await client.swap.execute(quote);

// One-shot: quote + execute
const result = await client.swap.executeSwap(params);

// Build transaction without executing
const tx = await client.swap.buildTransaction(params);
```

### Orderbook Module

Query order books directly.

```typescript
const book = await client.orderbook.getBook('BTC.BTC', 'THOR.RUNE');
console.log(book.bids, book.asks);
```

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        RujiraClient                              │
├─────────────────────────────────────────────────────────────────┤
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐  │
│  │   Swap       │  │  Orderbook   │  │     Discovery        │  │
│  │   Module     │  │   Module     │  │      Module          │  │
│  └──────┬───────┘  └──────────────┘  └──────────┬───────────┘  │
│         │                                        │              │
│         ▼                                        ▼              │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │              Contract Discovery                          │   │
│  │   Primary: GraphQL API (api.rujira.network)             │   │
│  │   Fallback: Chain Query (thornode.ninerealms.com)       │   │
│  └─────────────────────────────────────────────────────────┘   │
│                             │                                   │
│                             ▼                                   │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │              VultisigRujiraProvider                      │   │
│  │              (CosmJS-compatible signer)                  │   │
│  └─────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

## Supported Markets

The SDK auto-discovers all FIN markets. As of Jan 2025:

| Pair | Type |
|------|------|
| BTC.BTC / ETH.USDC | Major |
| ETH.ETH / ETH.USDC | Major |
| ETH.ETH / BTC.BTC | Major |
| THOR.RUNE / ETH.USDC | Native |
| THOR.TCY / BTC.BTC | Native |
| AVAX.AVAX / ETH.USDC | Alt |
| DOGE.DOGE / ETH.USDC | Alt |
| ... and 20+ more | |

## Development

```bash
# Install dependencies
npm install

# Build
npm run build

# Run tests
npm test

# Lint
npm run lint
```

## License

MIT

## Links

- [Rujira Docs](https://docs.rujira.network)
- [Vultisig](https://vultisig.com)
- [THORChain](https://thorchain.org)
