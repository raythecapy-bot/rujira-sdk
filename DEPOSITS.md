# Depositing Assets to Rujira

To trade on Rujira DEX, you need **secured assets** on the THORChain App Layer.

## What are Secured Assets?

Secured assets are L1 tokens (BTC, ETH, USDC, etc.) that have been deposited into THORChain. They're represented as denoms:

| L1 Asset | Secured Denom | Example |
|----------|---------------|---------|
| Bitcoin | `btc-btc` | 1 BTC = 1 btc-btc |
| Ethereum | `eth-eth` | 1 ETH = 1 eth-eth |
| USDC (ETH) | `eth-usdc-0xa0b86991...` | 1 USDC = 1 secured USDC |
| RUNE | `rune` | Native, no deposit needed |

## How to Deposit

### Method 1: Using Vultisig App

1. Open Vultisig app
2. Select your L1 asset (BTC, ETH, etc.)
3. Choose "Deposit to THORChain"
4. The app handles the memo automatically

### Method 2: Manual L1 Transaction

Send your L1 asset to the THORChain inbound vault with a memo:

```
MEMO: =:THOR.{ASSET}:{your_thor_address}
```

**Example for BTC:**
```
To: <THORChain BTC inbound vault>
Amount: 0.01 BTC
Memo: =:BTC.BTC:thor1w6arcj6dxhz588gex3efwh96ne0x27p49mee5c
```

### Method 3: Deposit + Swap (One Transaction)

The SDK's `buildL1Memo()` creates a memo that deposits AND swaps in one tx:

```typescript
const memo = await client.swap.buildL1Memo({
  fromAsset: 'BTC.BTC',
  toAsset: 'THOR.RUNE',
  amount: '1000000',  // 0.01 BTC
  destination: 'thor1...'
});

// Returns: "x:thor1fin...:eyJzd2FwIjp7...}}"
// Send BTC to THORChain inbound with this memo
```

## Getting Inbound Addresses

Query THORNode for current inbound addresses:

```bash
curl https://thornode.ninerealms.com/thorchain/inbound_addresses | jq '.[] | select(.chain=="BTC")'
```

## Checking Your Secured Balances

```bash
curl "https://thornode.ninerealms.com/cosmos/bank/v1beta1/balances/{your_thor_address}" | jq '.balances'
```

## Trading Flow

```
1. Deposit L1 assets → Get secured assets
2. Use RujiraClient to trade secured assets
3. Withdraw secured assets → Get L1 assets back
```

## Notes

- Deposits take ~10-30 minutes (depends on L1 confirmation times)
- Minimum deposit amounts apply (check THORNode)
- Gas fees apply on both L1 and THORChain
- RUNE is native - no deposit needed, just send to your thor address
