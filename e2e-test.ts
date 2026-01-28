/**
 * E2E Test: Rujira FIN DEX trading via Vultisig
 * 
 * Flow:
 * 1. Connect to Rujira
 * 2. Do 5 trades on FIN orderbook
 * 3. Show final balances
 */

import { RujiraClient, EASY_ROUTES, listEasyRoutes, ASSETS } from './src';

async function main() {
  console.log('🦫 Rujira E2E Test Starting...\n');

  // 1. Connect (read-only first to check markets)
  const client = new RujiraClient({ 
    network: 'mainnet',
    debug: true 
  });
  await client.connect();
  console.log('✅ Connected to Rujira\n');

  // 2. List available markets
  console.log('📊 Available Markets:');
  const markets = await client.discovery.listMarkets();
  markets.slice(0, 10).forEach(m => {
    console.log(`  ${m.baseAsset}/${m.quoteAsset} @ ${m.contractAddress.slice(0, 20)}...`);
  });
  console.log(`  ... and ${markets.length - 10} more\n`);

  // 3. Show easy routes
  console.log('🛤️ Easy Routes:');
  const routes = listEasyRoutes();
  routes.forEach(r => console.log(`  ${r.name}: ${r.from} → ${r.to}`));
  console.log();

  // 4. Get quotes for test trades
  console.log('💱 Getting Quotes for 5 Trades:\n');

  const testTrades = [
    { route: 'RUNE_TO_USDC', amount: '100000000' },  // 1 RUNE
    { route: 'USDC_TO_RUNE', amount: '1000000' },    // 1 USDC  
    { route: 'RUNE_TO_BTC', amount: '100000000' },   // 1 RUNE
    { route: 'BTC_TO_RUNE', amount: '10000' },       // 0.0001 BTC
    { route: 'RUNE_TO_USDC', amount: '50000000' },   // 0.5 RUNE
  ];

  for (let i = 0; i < testTrades.length; i++) {
    const trade = testTrades[i];
    const route = EASY_ROUTES[trade.route as keyof typeof EASY_ROUTES];
    
    try {
      const quote = await client.swap.getQuote({
        fromAsset: route.from,
        toAsset: route.to,
        amount: trade.amount,
        slippageBps: 100,
      });
      
      console.log(`Trade ${i + 1}: ${trade.route}`);
      console.log(`  Input: ${trade.amount} (${route.from})`);
      console.log(`  Expected: ${quote.expectedOutput} (${route.to})`);
      console.log(`  Price Impact: ${quote.priceImpact}%`);
      console.log();
    } catch (e: any) {
      console.log(`Trade ${i + 1}: ${trade.route} - FAILED: ${e.message}\n`);
    }
  }

  console.log('✅ Quote test complete!');
  console.log('\n⚠️ To execute trades, need to integrate with Vultisig vault signer.');
  console.log('   See VultisigRujiraProvider in src/signer/');
}

main().catch(console.error);
