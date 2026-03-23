/**
 * YieldCore — Entry Point
 *
 * Setup:
 *   export BANKR_API_KEY=bk_...
 *   npm run dev
 *
 * All inference goes through Bankr LLM Gateway (llm.bankr.bot).
 * Token launching + fee claims go through Bankr Agent API (api.bankr.bot).
 */

import "dotenv/config";
import { BankrClient, type TokenLaunchParams } from "./bankr-client.js";
import { BankrSelfFundingAgent, type AgentPersonality } from "./agent.js";

async function main() {
  const bankrApiKey = process.env.BANKR_API_KEY;
  if (!bankrApiKey) {
    console.error("❌ BANKR_API_KEY not set. Get one at https://bankr.bot/api");
    process.exit(1);
  }

  const iterations = parseInt(process.env.LOOP_ITERATIONS ?? "5");

  console.log("╔══════════════════════════════════════════════════════╗");
  console.log("║          YieldCore — Self-Funding DeFi Agent         ║");
  console.log("║    Bankr LLM Gateway + Agent API for self-funding    ║");
  console.log("╚══════════════════════════════════════════════════════╝\n");

  const personality: AgentPersonality = {
    name: "YieldCore",
    role: "DeFi Intelligence & Alpha Generation on Base",
    tokenName: "YieldCore",
    tokenSymbol: "YCORE",
    tokenDescription:
      "YieldCore is an autonomous AI finance agent that funds its own inference through the economic value it creates. " +
      "Every trade generates 1.2% fees that pay for the AI's intelligence. " +
      "Hold $YCORE for premium AI-generated DeFi alpha.",
    focus: [
      "Base ecosystem opportunities",
      "DeFi yield strategies",
      "Emerging protocol analysis",
      "On-chain intelligence",
      "Risk-adjusted alpha generation",
    ],
  };

  const bankrClient = new BankrClient({
    apiKey: bankrApiKey,
    walletAddress: process.env.WALLET_ADDRESS,
  });

  const tokenParams: TokenLaunchParams = {
    name: personality.tokenName,
    symbol: personality.tokenSymbol,
  };

  console.log("🚀 Launching $YCORE on Base via Bankr Agent API...");

  const token = await bankrClient.launchToken(tokenParams);

  console.log(`   ✅ Token: ${token.symbol} @ ${token.address}`);
  console.log(`   TX: ${token.txHash}`);
  console.log(`   Launchpad: ${token.launchpadUrl}\n`);

  const agent = new BankrSelfFundingAgent({
    bankrApiKey,
    model: process.env.BANKR_MODEL,
    bankrClient,
    token,
    personality,
  });

  await agent.run(iterations);

  const state = agent.getEconomicState();
  console.log("\n🏁 Final:");
  console.log(`   Loops:        ${state.loopCount}`);
  console.log(`   Fees earned:  $${state.totalFeesEarned.toFixed(4)}`);
  console.log(`   Inference:    $${state.totalInferenceCost.toFixed(4)}`);
  console.log(`   Gateway:      Bankr LLM (llm.bankr.bot)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
