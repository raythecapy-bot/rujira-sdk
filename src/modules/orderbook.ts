/**
 * Orderbook module for limit orders on Rujira DEX
 * @module modules/orderbook
 */

import { Coin } from '@cosmjs/proto-signing';
import type { RujiraClient } from '../client';
import { RujiraError, RujiraErrorCode } from '../errors';
import { getAssetInfo } from '../config';
import type {
  TradingPair,
  LimitOrderParams,
  Order,
  OrderResult,
  OrderBook,
  OrderBookEntry,
  OrderSide,
  FinExecuteMsg,
  FinQueryMsg,
} from '../types';

/**
 * Orderbook module for managing limit orders
 * 
 * @example
 * ```typescript
 * const client = new RujiraClient({ network: 'mainnet', signer });
 * await client.connect();
 * 
 * // Get order book
 * const book = await client.orderbook.getOrderBook('RUNE/BTC');
 * console.log('Best bid:', book.bids[0]?.price);
 * console.log('Best ask:', book.asks[0]?.price);
 * 
 * // Place a limit order
 * const order = await client.orderbook.placeOrder({
 *   pair: 'RUNE/BTC',
 *   side: 'buy',
 *   price: '0.000025',
 *   amount: '100000000',
 * });
 * ```
 */
export class RujiraOrderbook {
  constructor(private readonly client: RujiraClient) {}

  /**
   * Get the order book for a trading pair
   * 
   * @param pairOrContract - Trading pair string or contract address
   * @param limit - Maximum entries per side (default: 50)
   */
  async getOrderBook(
    pairOrContract: string,
    limit = 50
  ): Promise<OrderBook> {
    const contractAddress = await this.resolveContract(pairOrContract);
    
    const response = await this.client.getOrderBook(contractAddress, limit);
    
    // Transform response
    const bids = this.transformBookEntries(response.base, 'desc');
    const asks = this.transformBookEntries(response.quote, 'asc');
    
    // Calculate spread
    const bestBid = bids[0]?.price ? parseFloat(bids[0].price) : 0;
    const bestAsk = asks[0]?.price ? parseFloat(asks[0].price) : 0;
    const spread = bestBid > 0 && bestAsk > 0
      ? (((bestAsk - bestBid) / bestAsk) * 100).toFixed(4)
      : '0';

    // Get last price (would come from recent trades)
    const lastPrice = bids[0]?.price || asks[0]?.price || '0';

    return {
      pair: {
        base: '', // Would be filled from contract config
        quote: '',
        contractAddress,
        tick: '0',
        takerFee: '0.0015',
        makerFee: '0.00075',
      },
      bids,
      asks,
      spread,
      lastPrice,
      timestamp: Date.now(),
    };
  }

  /**
   * Place a limit order
   * 
   * @param params - Order parameters
   * @returns Order result
   */
  async placeOrder(params: LimitOrderParams): Promise<OrderResult> {
    this.validateOrderParams(params);

    const contractAddress = await this.resolveContract(
      typeof params.pair === 'string' ? params.pair : params.pair.contractAddress
    );

    // Get asset info for the side we're offering
    // For buy orders, we offer quote asset; for sell orders, we offer base asset
    const assetInfo = this.getOfferAsset(params);
    
    if (!assetInfo) {
      throw new RujiraError(
        RujiraErrorCode.INVALID_ASSET,
        'Could not determine offer asset for order'
      );
    }

    // Build order target
    // Format: [Side, Price, Amount]
    const orderTarget: [OrderSide, string, string | null] = [
      params.side,
      params.price,
      params.amount,
    ];

    // Build execute message
    const msg: FinExecuteMsg = {
      order: [[orderTarget], null]
    };

    // Calculate funds to send
    const funds: Coin[] = [{
      denom: assetInfo.denom,
      amount: this.calculateOfferAmount(params),
    }];

    // Execute
    const result = await this.client.executeContract(
      contractAddress,
      msg,
      funds
    );

    // Build order ID (simplified - would come from events in real impl)
    const orderId = `${result.transactionHash}-0`;

    return {
      orderId,
      txHash: result.transactionHash,
      order: {
        orderId,
        owner: await this.client.getAddress(),
        pair: typeof params.pair === 'string' 
          ? { base: '', quote: '', contractAddress, tick: '0', takerFee: '0', makerFee: '0' }
          : params.pair,
        side: params.side,
        price: params.price,
        amount: params.amount,
        filled: '0',
        remaining: params.amount,
        status: 'open',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    };
  }

  /**
   * Cancel an open order
   * 
   * @param contractAddress - FIN contract address
   * @param side - Order side
   * @param price - Order price
   */
  async cancelOrder(
    contractAddress: string,
    side: OrderSide,
    price: string
  ): Promise<{ txHash: string }> {
    // To cancel, we set the amount to null (withdraw all)
    const orderTarget: [OrderSide, string, string | null] = [
      side,
      price,
      null, // null = withdraw
    ];

    const msg: FinExecuteMsg = {
      order: [[orderTarget], null]
    };

    const result = await this.client.executeContract(
      contractAddress,
      msg,
      [] // No funds for cancel
    );

    return { txHash: result.transactionHash };
  }

  /**
   * Get user's open orders
   * 
   * @param contractAddress - FIN contract address
   * @param owner - Owner address (defaults to connected wallet)
   * @param side - Filter by side (optional)
   */
  async getOrders(
    contractAddress: string,
    owner?: string,
    side?: OrderSide,
    limit = 30,
    offset = 0
  ): Promise<Order[]> {
    const address = owner || await this.client.getAddress();

    const query: FinQueryMsg = {
      orders: {
        owner: address,
        side,
        offset,
        limit,
      }
    };

    const response = await this.client.queryContract<{
      orders: Array<{
        owner: string;
        side: OrderSide;
        price: string;
        rate: string;
        updated_at: string;
        offer: string;
        remaining: string;
        filled: string;
      }>;
    }>(contractAddress, query);

    return response.orders.map((o: {
      owner: string;
      side: OrderSide;
      price: string;
      rate: string;
      updated_at: string;
      offer: string;
      remaining: string;
      filled: string;
    }) => ({
      orderId: `${address}-${o.side}-${o.price}`,
      owner: o.owner,
      pair: {
        base: '',
        quote: '',
        contractAddress,
        tick: '0',
        takerFee: '0',
        makerFee: '0',
      },
      side: o.side,
      price: o.price,
      amount: o.offer,
      filled: o.filled,
      remaining: o.remaining,
      status: BigInt(o.remaining) === 0n ? 'filled' : 
              BigInt(o.filled) > 0n ? 'partial' : 'open',
      createdAt: parseInt(o.updated_at),
      updatedAt: parseInt(o.updated_at),
    }));
  }

  /**
   * Get a specific order
   * 
   * @param contractAddress - FIN contract address
   * @param owner - Owner address
   * @param side - Order side
   * @param price - Order price
   */
  async getOrder(
    contractAddress: string,
    owner: string,
    side: OrderSide,
    price: string
  ): Promise<Order | null> {
    const query: FinQueryMsg = {
      order: [owner, side, price]
    };

    try {
      const response = await this.client.queryContract<{
        owner: string;
        side: OrderSide;
        price: string;
        rate: string;
        updated_at: string;
        offer: string;
        remaining: string;
        filled: string;
      }>(contractAddress, query);

      return {
        orderId: `${owner}-${side}-${price}`,
        owner: response.owner,
        pair: {
          base: '',
          quote: '',
          contractAddress,
          tick: '0',
          takerFee: '0',
          makerFee: '0',
        },
        side: response.side,
        price: response.price,
        amount: response.offer,
        filled: response.filled,
        remaining: response.remaining,
        status: BigInt(response.remaining) === 0n ? 'filled' :
                BigInt(response.filled) > 0n ? 'partial' : 'open',
        createdAt: parseInt(response.updated_at),
        updatedAt: parseInt(response.updated_at),
      };
    } catch {
      return null;
    }
  }

  // ============================================================================
  // INTERNAL
  // ============================================================================

  /**
   * Resolve contract address from pair string or address
   */
  private async resolveContract(pairOrContract: string): Promise<string> {
    // If it looks like an address, return it
    if (pairOrContract.startsWith('thor1') || pairOrContract.startsWith('sthor1')) {
      return pairOrContract;
    }

    // Look up in known contracts
    const knownContracts = this.client.config.contracts.finContracts;
    if (knownContracts[pairOrContract]) {
      return knownContracts[pairOrContract];
    }

    throw new RujiraError(
      RujiraErrorCode.INVALID_PAIR,
      `Unknown trading pair: ${pairOrContract}`
    );
  }

  /**
   * Transform book entries from contract response
   */
  private transformBookEntries(
    entries: Array<{ price: string; total: string }>,
    sortOrder: 'asc' | 'desc'
  ): OrderBookEntry[] {
    const transformed = entries.map(e => ({
      price: e.price,
      amount: e.total,
      total: (BigInt(e.price) * BigInt(e.total) / BigInt(1e8)).toString(),
    }));

    return transformed.sort((a, b) => {
      const diff = parseFloat(a.price) - parseFloat(b.price);
      return sortOrder === 'asc' ? diff : -diff;
    });
  }

  /**
   * Validate order parameters
   */
  private validateOrderParams(params: LimitOrderParams): void {
    if (!params.price || parseFloat(params.price) <= 0) {
      throw new RujiraError(
        RujiraErrorCode.INVALID_PRICE,
        'Order price must be positive'
      );
    }

    if (!params.amount || BigInt(params.amount) <= 0n) {
      throw new RujiraError(
        RujiraErrorCode.INVALID_AMOUNT,
        'Order amount must be positive'
      );
    }

    if (!['buy', 'sell'].includes(params.side)) {
      throw new RujiraError(
        RujiraErrorCode.INVALID_AMOUNT,
        'Order side must be "buy" or "sell"'
      );
    }
  }

  /**
   * Get the asset info for the offer side of an order
   */
  private getOfferAsset(params: LimitOrderParams): { denom: string; decimals: number } | undefined {
    // For limit orders, we need to determine which asset we're offering
    // Buy order = offer quote asset
    // Sell order = offer base asset
    // This is simplified - real impl would get pair info from contract
    
    // For now, assume RUNE for buy, and lookup based on pair for sell
    if (params.side === 'buy') {
      return getAssetInfo('THOR.RUNE');
    }
    
    // For sell, we need the base asset
    // This would need proper pair resolution
    return getAssetInfo('THOR.RUNE'); // Placeholder
  }

  /**
   * Calculate offer amount for order
   */
  private calculateOfferAmount(params: LimitOrderParams): string {
    if (params.side === 'buy') {
      // For buy, offer = amount * price
      const amount = BigInt(params.amount);
      const price = BigInt(Math.floor(parseFloat(params.price) * 1e8));
      return ((amount * price) / BigInt(1e8)).toString();
    }
    // For sell, offer = amount
    return params.amount;
  }
}
