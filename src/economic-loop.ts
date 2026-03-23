/**
 * Economic Loop Manager
 *
 * Manages the self-sustaining economic loop:
 *   Token Trading Fees → LLM Inference → Value Generation → More Holders → More Fees
 *
 * Uses Bankr Agent API for balance checks and fee claims.
 * Uses Bankr LLM Gateway credits for inference cost tracking.
 */

import type { BankrClient, LaunchedToken } from "./bankr-client.js";

export interface EconomicState {
  tokenAddress: string;
  tokenSymbol: string;
  totalFeesEarned: number;
  totalInferenceCost: number;
  availableBalance: number;
  isViable: boolean;
  burnRate: number;
  loopCount: number;
  lastCheckedAt: string;
}

export interface LoopDecision {
  shouldRun: boolean;
  reasoning: string;
  estimatedCost: number;
  availableFunds: number;
}

// ─── Economic Loop Manager ────────────────────────────────────────────────────

export class EconomicLoopManager {
  private state: EconomicState;
  private bankrClient: BankrClient;
  private inferenceCallLog: Array<{ timestamp: string; cost: number; action: string }> = [];

  /** Estimated cost per inference call via Bankr LLM Gateway */
  static readonly INFERENCE_COST_USD = 0.02;

  /** Minimum credit buffer to keep (safety margin) */
  static readonly MIN_BUFFER_USD = 0.05;

  constructor(bankrClient: BankrClient, token: LaunchedToken) {
    this.bankrClient = bankrClient;
    this.state = {
      tokenAddress: token.address,
      tokenSymbol: token.symbol,
      totalFeesEarned: 0,
      totalInferenceCost: 0,
      availableBalance: 0,
      isViable: false,
      burnRate: EconomicLoopManager.INFERENCE_COST_USD,
      loopCount: 0,
      lastCheckedAt: new Date().toISOString(),
    };
  }

  /**
   * Refresh balance data from Bankr Agent API.
   */
  async refreshBalance(): Promise<EconomicState> {
    try {
      const raw = await this.bankrClient.getBalances();
      // Real Bankr response: { success, evmAddress, balances: { base: { total: "0" }, mainnet: { ... }, ... } }
      const data = raw as { balances?: Record<string, { total?: string; nativeUsd?: string }> };
      let totalUsd = 0;
      if (data.balances) {
        for (const chain of Object.values(data.balances)) {
          totalUsd += parseFloat(chain.total ?? chain.nativeUsd ?? "0") || 0;
        }
      }

      this.state.availableBalance = totalUsd;
      this.state.totalFeesEarned = totalUsd;
      this.state.lastCheckedAt = new Date().toISOString();
    } catch (error) {
      // Non-fatal: balance check may fail if no trades yet
      console.log(`   ⚠️  Balance check: ${String(error).substring(0, 100)}`);
      this.state.lastCheckedAt = new Date().toISOString();
    }

    this.state.isViable =
      this.state.availableBalance >=
      EconomicLoopManager.INFERENCE_COST_USD + EconomicLoopManager.MIN_BUFFER_USD;

    return this.state;
  }

  /**
   * Decide whether to run inference via Bankr LLM Gateway (self-funded)
   * or fall back to external capital.
   */
  async shouldRunInference(estimatedCostUsd?: number): Promise<LoopDecision> {
    await this.refreshBalance();
    const cost = estimatedCostUsd ?? EconomicLoopManager.INFERENCE_COST_USD;

    if (this.state.availableBalance >= cost + EconomicLoopManager.MIN_BUFFER_USD) {
      return {
        shouldRun: true,
        reasoning: `Available: $${this.state.availableBalance.toFixed(4)} ≥ cost ($${cost.toFixed(4)}) + buffer ($${EconomicLoopManager.MIN_BUFFER_USD})`,
        estimatedCost: cost,
        availableFunds: this.state.availableBalance,
      };
    }

    return {
      shouldRun: false,
      reasoning: `Insufficient: $${this.state.availableBalance.toFixed(4)} < $${(cost + EconomicLoopManager.MIN_BUFFER_USD).toFixed(4)} needed. Using LLM credits directly.`,
      estimatedCost: cost,
      availableFunds: this.state.availableBalance,
    };
  }

  /**
   * Record an inference call and deduct from balance.
   */
  recordInferenceCall(action: string, fundedFromFees: boolean, costUsd?: number): void {
    const cost = costUsd ?? EconomicLoopManager.INFERENCE_COST_USD;
    if (fundedFromFees) {
      this.state.availableBalance = Math.max(0, this.state.availableBalance - cost);
    }
    this.state.totalInferenceCost += cost;
    this.state.loopCount++;
    this.inferenceCallLog.push({
      timestamp: new Date().toISOString(),
      cost,
      action,
    });
  }

  /**
   * Attempt to claim token fees via Bankr Agent prompt.
   */
  async claimFees(): Promise<string | null> {
    try {
      const job = await this.bankrClient.claimFees();
      return job.response ?? "fees claimed";
    } catch (error) {
      console.log(`   ⚠️  Fee claim: ${String(error).substring(0, 100)}`);
      return null;
    }
  }

  getState(): EconomicState {
    return { ...this.state };
  }

  getROI(): { roi: number; revenueUsd: number; costUsd: number } {
    const revenue = this.state.totalFeesEarned;
    const cost = this.state.totalInferenceCost;
    const roi = cost > 0 ? ((revenue - cost) / cost) * 100 : 0;
    return { roi, revenueUsd: revenue, costUsd: cost };
  }

  getFullReport(): string {
    const { roi, revenueUsd, costUsd } = this.getROI();
    return `
═══ Economic Loop Report ═══════════════════════════
  Token:           ${this.state.tokenSymbol} (${this.state.tokenAddress.substring(0, 10)}...)
  Loop iterations: ${this.state.loopCount}
  Total fees:      $${revenueUsd.toFixed(4)} USD
  Inference cost:  $${costUsd.toFixed(4)} USD
  Net P&L:         $${(revenueUsd - costUsd).toFixed(4)} USD
  ROI:             ${roi.toFixed(1)}%
  Balance:         $${this.state.availableBalance.toFixed(4)} USD
  Status:          ${this.state.isViable ? "✅ SELF-FUNDING" : "⏳ BUILDING TOWARD SELF-FUNDING"}
  Gateway:         Bankr LLM Gateway (llm.bankr.bot)
════════════════════════════════════════════════════`;
  }
}
