/**
 * E2E Test: Full Rujira trading flow with Vultisig signing
 * 
 * This script:
 * 1. Loads the Vultisig vault from vsig CLI storage
 * 2. Connects to Rujira with the vault as signer
 * 3. Executes 5 trades on FIN orderbook
 * 4. Reports final results
 */

import { RujiraClient, EASY_ROUTES } from './src';
import { VultisigRujiraProvider } from './src/signer';
import { Vultisig, MemoryStorage, Chain } from '@vultisig/sdk';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

// Load vault from vsig CLI storage
async function loadVaultFromVsig(): Promise<any> {
  const storageDir = path.join(os.homedir(), '.vsig', 'storage');
  const vaultsFile = path.join(storageDir, 'vaults.json');
  
  if (!fs.existsSync(vaultsFile)) {
    throw new Error('No vaults found. Run vsig first.');
  }
  
  const vaults = JSON.parse(fs.readFileSync(vaultsFile, 'utf8'));
  const activeVaultId = vaults.activeVault;
  const vaultData = vaults.vaults[activeVaultId];
  
  if (!vaultData) {
    throw new Error('No active vault found');
  }
  
  console.log(`📦 Loaded vault: ${vaultData.name}`);
  return vaultData;
}

// Create SDK vault instance
async function createVaultInstance(vaultData: any, password: string) {
  const sdk = new Vultisig({
    storage: new MemoryStorage(),
    onPasswordRequired: async () => password,
  });
  await sdk.initialize();
  
  // Import the vault
  const vault = await sdk.importVault(vaultData.vultFileContent, password);
  return vault;
}

async function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  console.log('🦫 Rujira E2E Test with Vultisig\n');
  
  // Get password from env or file
  const password = fs.readFileSync(path.join(os.homedir(), '.vultisig-env'), 'utf8').trim();
  
  // Load and create vault
  const vaultData = await loadVaultFromVsig();
  const vault = await createVaultInstance(vaultData, password);
  
  // Create Rujira signer
  const signer = new VultisigRujiraProvider(vault);
  const thorAddress = await signer.getAddress();
  console.log(`🔑 THORChain address: ${thorAddress}\n`);
  
  // Connect to Rujira with signer
  const client = new RujiraClient({ 
    network: 'mainnet',
    signer,
    debug: false 
  });
  await client.connect();
  console.log('✅ Connected to Rujira with signer\n');

  // Check RUNE balance
  const balance = await client.getBalance('rune');
  console.log(`💰 RUNE Balance: ${Number(balance.amount) / 1e8} RUNE\n`);

  // Execute 5 trades
  const trades = [
    { route: 'RUNE_TO_USDC', amount: '50000000', desc: '0.5 RUNE → USDC' },
    { route: 'USDC_TO_RUNE', amount: '500000', desc: '0.5 USDC → RUNE' },
    { route: 'RUNE_TO_USDC', amount: '30000000', desc: '0.3 RUNE → USDC' },
    { route: 'USDC_TO_RUNE', amount: '300000', desc: '0.3 USDC → RUNE' },
    { route: 'RUNE_TO_USDC', amount: '20000000', desc: '0.2 RUNE → USDC' },
  ];

  console.log('📊 Executing 5 Trades:\n');
  
  const results: any[] = [];
  
  for (let i = 0; i < trades.length; i++) {
    const trade = trades[i];
    console.log(`Trade ${i + 1}/5: ${trade.desc}`);
    
    try {
      // Add delay to avoid rate limits
      if (i > 0) await sleep(2000);
      
      const result = await client.swap.easySwap({
        route: trade.route as any,
        amount: trade.amount,
      });
      
      console.log(`  ✅ TX: ${result.txHash}`);
      results.push({ ...trade, status: 'success', txHash: result.txHash });
    } catch (e: any) {
      console.log(`  ❌ Failed: ${e.message}`);
      results.push({ ...trade, status: 'failed', error: e.message });
    }
    console.log();
  }

  // Final balance
  const finalBalance = await client.getBalance('rune');
  console.log(`\n💰 Final RUNE Balance: ${Number(finalBalance.amount) / 1e8} RUNE`);
  
  // Summary
  console.log('\n📋 Summary:');
  console.log('─'.repeat(50));
  results.forEach((r, i) => {
    const icon = r.status === 'success' ? '✅' : '❌';
    console.log(`${icon} Trade ${i + 1}: ${r.desc} - ${r.status}`);
    if (r.txHash) console.log(`   TX: ${r.txHash}`);
  });
  
  const successCount = results.filter(r => r.status === 'success').length;
  console.log(`\n🎯 ${successCount}/5 trades successful`);
}

main().catch(console.error);
