/**
 * Swap module for Rujira DEX
 * @module modules/swap
 */

import { Coin } from '@cosmjs/proto-signing';
import type { RujiraClient } from '../client';
import { RujiraError, RujiraErrorCode } from '../errors';
import { getAssetInfo } from '../config';
import { calculateMinReturn, generateQuoteId } from '../utils/format';
import type {
  QuoteParams,
  SwapQuote,
  SwapOptions,
  SwapResult,
  FinExecuteMsg,
} from '../types';

/**
 * Swap module for executing market swaps on Rujira DEX
 * 
 * @example
 * ```typescript
 * const client = new RujiraClient({ network: 'mainnet', signer });
 * await client.connect();
 * 
 * // Get a quote
 * const quote = await client.swap.getQuote({
 *   fromAsset: 'THOR.RUNE',
 *   toAsset: 'BTC.BTC',
 *   amount: '100000000', // 1 RUNE (8 decimals)
 * });
 * 
 * console.log(`Expected output: ${quote.expectedOutput}`);
 * console.log(`Price impact: ${quote.priceImpact}%`);
 * 
 * // Execute the swap
 * const result = await client.swap.execute(quote);
 * console.log(`TX Hash: ${result.txHash}`);
 * ```
 */
export class RujiraSwap {
  constructor(private readonly client: RujiraClient) {}

  /**
   * Get a swap quote
   * 
   * @param params - Quote parameters
   * @returns Swap quote with expected output and fees
   */
  async getQuote(params: QuoteParams): Promise<SwapQuote> {
    // Validate params
    this.validateQuoteParams(params);

    // Get asset info
    const fromAssetInfo = getAssetInfo(params.fromAsset);
    const toAssetInfo = getAssetInfo(params.toAsset);

    if (!fromAssetInfo) {
      throw new RujiraError(
        RujiraErrorCode.INVALID_ASSET,
        `Unknown asset: ${params.fromAsset}`
      );
    }

    if (!toAssetInfo) {
      throw new RujiraError(
        RujiraErrorCode.INVALID_ASSET,
        `Unknown asset: ${params.toAsset}`
      );
    }

    // Find the FIN contract for this pair
    const contractAddress = await this.findContract(params.fromAsset, params.toAsset);

    // Simulate the swap
    const simulation = await this.client.simulateSwap(
      contractAddress,
      fromAssetInfo.denom,
      params.amount
    );

    // Calculate slippage
    const slippageBps = params.slippageBps ?? this.client.config.defaultSlippageBps;
    const minimumOutput = calculateMinReturn(simulation.returned, slippageBps);

    // Calculate exchange rate
    const inputAmount = BigInt(params.amount);
    const outputAmount = BigInt(simulation.returned);
    const rate = outputAmount > 0n
      ? (inputAmount * BigInt(1e8) / outputAmount).toString()
      : '0';

    // Estimate price impact (simplified - real implementation would use order book)
    const priceImpact = this.estimatePriceImpact(params.amount, simulation.returned);

    // Build quote
    const quote: SwapQuote = {
      params,
      expectedOutput: simulation.returned,
      minimumOutput,
      rate,
      priceImpact,
      fees: {
        network: '0', // Gas estimated at execution
        protocol: simulation.fee,
        affiliate: '0',
        total: simulation.fee,
      },
      contractAddress,
      expiresAt: Date.now() + 30000, // 30 second expiry
      quoteId: generateQuoteId(),
    };

    return quote;
  }

  /**
   * Execute a swap using a quote
   * 
   * @param quote - Quote from getQuote()
   * @param options - Execution options
   * @returns Swap result with transaction hash
   */
  async execute(quote: SwapQuote, options: SwapOptions = {}): Promise<SwapResult> {
    // Check quote expiry
    if (Date.now() > quote.expiresAt) {
      throw new RujiraError(
        RujiraErrorCode.QUOTE_EXPIRED,
        'Quote has expired. Please get a new quote.'
      );
    }

    // Get asset info for denom
    const fromAssetInfo = getAssetInfo(quote.params.fromAsset);
    if (!fromAssetInfo) {
      throw new RujiraError(
        RujiraErrorCode.INVALID_ASSET,
        `Unknown asset: ${quote.params.fromAsset}`
      );
    }

    // Calculate min return with optional slippage override
    const slippageBps = options.slippageBps ?? quote.params.slippageBps ?? this.client.config.defaultSlippageBps;
    const minReturn = calculateMinReturn(quote.expectedOutput, slippageBps);

    // Build the swap message
    const swapMsg: FinExecuteMsg = {
      swap: {
        min: {
          min_return: minReturn,
          to: quote.params.destination,
        }
      }
    };

    // Build funds to send
    const funds: Coin[] = [{
      denom: fromAssetInfo.denom,
      amount: quote.params.amount,
    }];

    // Execute the contract
    const result = await this.client.executeContract(
      quote.contractAddress,
      swapMsg,
      funds,
      options.memo
    );

    return {
      txHash: result.transactionHash,
      status: 'pending',
      fromAmount: quote.params.amount,
      fee: quote.fees.total,
      timestamp: Date.now(),
    };
  }

  /**
   * Execute a swap in one call (combines getQuote + execute)
   * 
   * @param params - Swap parameters
   * @param options - Execution options
   * @returns Swap result
   */
  async executeSwap(params: QuoteParams, options: SwapOptions = {}): Promise<SwapResult> {
    const quote = await this.getQuote(params);
    return this.execute(quote, options);
  }

  /**
   * Build a swap transaction without executing (for preview/manual signing)
   * 
   * @param params - Swap parameters
   * @returns Transaction details for manual signing
   */
  async buildTransaction(params: QuoteParams): Promise<{
    contractAddress: string;
    msg: FinExecuteMsg;
    funds: Coin[];
  }> {
    const quote = await this.getQuote(params);
    
    const fromAssetInfo = getAssetInfo(params.fromAsset);
    if (!fromAssetInfo) {
      throw new RujiraError(
        RujiraErrorCode.INVALID_ASSET,
        `Unknown asset: ${params.fromAsset}`
      );
    }

    const minReturn = calculateMinReturn(
      quote.expectedOutput,
      params.slippageBps ?? this.client.config.defaultSlippageBps
    );

    const msg: FinExecuteMsg = {
      swap: {
        min: {
          min_return: minReturn,
          to: params.destination,
        }
      }
    };

    const funds: Coin[] = [{
      denom: fromAssetInfo.denom,
      amount: params.amount,
    }];

    return {
      contractAddress: quote.contractAddress,
      msg,
      funds,
    };
  }

  /**
   * Build a Layer 1 deposit memo for swapping from external chains
   * 
   * @param params - Swap parameters
   * @returns Memo string for L1 deposit
   */
  async buildL1Memo(params: QuoteParams): Promise<string> {
    const { contractAddress, msg } = await this.buildTransaction(params);
    
    // Encode message as base64
    const msgBase64 = Buffer.from(JSON.stringify(msg)).toString('base64');
    
    // Format: x:{contract}:{base64_msg}
    return `x:${contractAddress}:${msgBase64}`;
  }

  // ============================================================================
  // INTERNAL
  // ============================================================================

  /**
   * Find the FIN contract for a trading pair
   */
  private async findContract(fromAsset: string, toAsset: string): Promise<string> {
    // Check known contracts first (from config)
    const pairKey = `${fromAsset}/${toAsset}`;
    const reversePairKey = `${toAsset}/${fromAsset}`;
    
    const knownContracts = this.client.config.contracts.finContracts;
    
    if (knownContracts[pairKey]) {
      return knownContracts[pairKey];
    }
    
    if (knownContracts[reversePairKey]) {
      return knownContracts[reversePairKey];
    }

    // Try discovery service
    const address = await this.client.discovery.getContractAddress(fromAsset, toAsset);
    
    if (address) {
      // Cache for future use
      this.client.config.contracts.finContracts[pairKey] = address;
      return address;
    }

    throw new RujiraError(
      RujiraErrorCode.INVALID_PAIR,
      `No FIN contract found for pair: ${fromAsset}/${toAsset}. ` +
      'Market may not exist on Rujira or discovery failed.'
    );
  }

  /**
   * Validate quote parameters
   */
  private validateQuoteParams(params: QuoteParams): void {
    if (!params.fromAsset) {
      throw new RujiraError(
        RujiraErrorCode.INVALID_ASSET,
        'fromAsset is required'
      );
    }

    if (!params.toAsset) {
      throw new RujiraError(
        RujiraErrorCode.INVALID_ASSET,
        'toAsset is required'
      );
    }

    if (params.fromAsset === params.toAsset) {
      throw new RujiraError(
        RujiraErrorCode.INVALID_PAIR,
        'Cannot swap asset to itself'
      );
    }

    if (!params.amount || BigInt(params.amount) <= 0n) {
      throw new RujiraError(
        RujiraErrorCode.INVALID_AMOUNT,
        'amount must be a positive number'
      );
    }

    if (params.slippageBps !== undefined) {
      if (params.slippageBps < 1 || params.slippageBps > 5000) {
        throw new RujiraError(
          RujiraErrorCode.INVALID_SLIPPAGE,
          'slippageBps must be between 1 (0.01%) and 5000 (50%)'
        );
      }
    }
  }

  /**
   * Estimate price impact
   */
  private estimatePriceImpact(_input: string, _output: string): string {
    // Simplified implementation
    // Real implementation would compare against order book depth
    return '0.1'; // Placeholder
  }
}
