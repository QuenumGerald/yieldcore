/**
 * Bankr API Client
 *
 * Integrates with the real Bankr platform:
 * - Agent API (https://api.bankr.bot) — prompts, balances, token launch
 * - LLM Gateway (https://llm.bankr.bot) — OpenAI-compatible multi-model inference
 *
 * Docs: https://docs.bankr.bot
 */

export interface BankrConfig {
  apiKey: string;
  agentApiUrl?: string;
  walletAddress?: string;
}

export interface TokenLaunchParams {
  name: string;
  symbol?: string;
  imageUrl?: string;
  tweetUrl?: string;
  websiteUrl?: string;
}

export interface LaunchedToken {
  address: string;
  name: string;
  symbol: string;
  chain: string;
  txHash: string;
  launchpadUrl: string;
  createdAt: string;
}

export interface AgentJob {
  success: boolean;
  jobId: string;
  threadId?: string;
  status: "pending" | "processing" | "completed" | "failed" | "cancelled";
  prompt?: string;
  response?: string;
  createdAt?: string;
  completedAt?: string;
  processingTime?: number;
}

// ─── Bankr Agent API Client ──────────────────────────────────────────────────

export class BankrClient {
  private config: BankrConfig;
  private agentApiUrl: string;

  constructor(config: BankrConfig) {
    this.config = config;
    this.agentApiUrl = config.agentApiUrl ?? "https://api.bankr.bot";
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown
  ): Promise<T> {
    const url = `${this.agentApiUrl}${path}`;
    const headers: HeadersInit = {
      "Content-Type": "application/json",
      "X-API-Key": this.config.apiKey,
    };

    const response = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Bankr Agent API error ${response.status}: ${text}`);
    }

    return response.json() as Promise<T>;
  }

  /**
   * Submit a prompt to the Bankr Agent API and poll until completion.
   * This is the core method — token launch, fee claims, etc. all go through prompts.
   */
  async submitPrompt(prompt: string, timeoutMs: number = 120_000): Promise<AgentJob> {
    const job = await this.request<AgentJob>("POST", "/agent/prompt", { prompt });
    if (!job.jobId) throw new Error(`Bankr prompt failed: ${JSON.stringify(job)}`);

    // Poll for completion
    const start = Date.now();
    const pollInterval = 3000;
    while (Date.now() - start < timeoutMs) {
      const status = await this.request<AgentJob>("GET", `/agent/job/${job.jobId}`);
      if (status.status === "completed") return status;
      if (status.status === "failed") throw new Error(`Bankr job failed: ${status.response ?? "unknown error"}`);
      if (status.status === "cancelled") throw new Error("Bankr job was cancelled.");
      await new Promise((r) => setTimeout(r, pollInterval));
    }
    throw new Error(`Bankr job ${job.jobId} timed out after ${timeoutMs}ms`);
  }

  /**
   * Launch a token via the Bankr Agent API.
   * Uses natural language prompt — Bankr handles the on-chain deployment.
   */
  async launchToken(params: TokenLaunchParams): Promise<LaunchedToken> {
    let prompt = `deploy a token called ${params.name}`;
    if (params.symbol) prompt += ` with symbol ${params.symbol}`;

    const job = await this.submitPrompt(prompt);
    const response = job.response ?? "";

    // Parse token address and tx hash from the agent's response
    const addressMatch = response.match(/0x[a-fA-F0-9]{40}/);
    const txMatch = response.match(/0x[a-fA-F0-9]{64}/);

    return {
      address: addressMatch?.[0] ?? "pending",
      name: params.name,
      symbol: params.symbol ?? params.name.toUpperCase().substring(0, 5),
      chain: "base",
      txHash: txMatch?.[0] ?? "pending",
      launchpadUrl: addressMatch ? `https://bankr.bot/token/${addressMatch[0]}` : "https://bankr.bot",
      createdAt: new Date().toISOString(),
    };
  }

  /**
   * Get wallet balances across all chains via Agent API.
   */
  async getBalances(): Promise<unknown> {
    return this.request("GET", "/agent/balances");
  }

  /**
   * Claim accumulated token trading fees via Agent prompt.
   */
  async claimFees(): Promise<AgentJob> {
    return this.submitPrompt("claim my token fees");
  }

  /**
   * Post content via Agent prompt (the agent posts to token feed).
   */
  async postTokenUpdate(tokenAddress: string, content: string): Promise<AgentJob> {
    return this.submitPrompt(
      `post this update for token ${tokenAddress}: ${content.substring(0, 400)}`
    );
  }

  /**
   * Get token info via Agent prompt.
   */
  async getTokenInfo(tokenAddress: string): Promise<AgentJob> {
    return this.submitPrompt(`what is the current price and stats for token ${tokenAddress}?`);
  }
}

// ─── Bankr LLM Gateway ──────────────────────────────────────────────────────

/**
 * Bankr LLM Gateway configuration.
 * OpenAI-compatible at https://llm.bankr.bot/v1/chat/completions
 *
 * Supports: Claude, Gemini, GPT, Kimi, Qwen models.
 * Auth: X-API-Key header with bk_... key.
 * Credits: top up at bankr.bot/llm?tab=credits
 */
export const BANKR_LLM_GATEWAY_URL = "https://llm.bankr.bot/v1";

/** Default model for Bankr LLM Gateway (cheapest/fastest) */
export const BANKR_DEFAULT_MODEL = "gemini-2.5-flash";
