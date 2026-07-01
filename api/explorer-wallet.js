const EXPLORER_BASE = "https://explorer.ritualfoundation.org";
const RPC_URL = "https://rpc.ritualfoundation.org";

function isAddress(value) {
  return /^0x[0-9a-fA-F]{40}$/.test(String(value || ""));
}

function toDateInput(date) {
  return date.toISOString().slice(0, 10);
}

function formatEtherLike(hexWei) {
  try {
    const wei = BigInt(hexWei || 0);
    const whole = wei / 10n ** 18n;
    const fraction = String((wei % 10n ** 18n) / 10n ** 12n).padStart(6, "0");
    return `${whole}.${fraction}`.replace(/\.?0+$/, "");
  } catch {
    return "0";
  }
}

async function rpc(method, params) {
  const response = await fetch(RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method, params })
  });
  if (!response.ok) throw new Error(`RPC ${method} failed`);
  const payload = await response.json();
  if (payload.error) throw new Error(payload.error.message || `RPC ${method} failed`);
  return payload.result;
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`Explorer request failed: ${response.status}`);
  return response.json();
}

export default async function handler(request, response) {
  response.setHeader("access-control-allow-origin", "*");
  response.setHeader("access-control-allow-methods", "GET, OPTIONS");
  response.setHeader("access-control-allow-headers", "content-type");
  response.setHeader("cache-control", "no-store");

  if (request.method === "OPTIONS") {
    response.status(204).end();
    return;
  }

  if (request.method !== "GET") {
    response.status(405).json({ error: "Method not allowed" });
    return;
  }

  const address = String(request.query?.address || "").trim();
  if (!isAddress(address)) {
    response.status(400).json({ error: "Valid wallet address is required" });
    return;
  }

  const normalized = address.toLowerCase();
  const today = new Date();
  const from = new Date(today);
  from.setUTCDate(from.getUTCDate() - 30);

  const transactionsUrl = `${EXPLORER_BASE}/api/indexer-proxy/api/v1/addresses/${address}/transactions?limit=25&offset=0&from_date=${toDateInput(from)}&to_date=${toDateInput(today)}`;

  const [balanceWei, transactionCountHex, transactionData, agentCache] = await Promise.all([
    rpc("eth_getBalance", [address, "latest"]),
    rpc("eth_getTransactionCount", [address, "latest"]),
    fetchJson(transactionsUrl),
    fetchJson(`${EXPLORER_BASE}/api/agents/cache`)
  ]);

  const persistentAgents = Array.isArray(agentCache?.persistent) ? agentCache.persistent : [];
  const nativeAgents = persistentAgents
    .filter((agent) => {
      const info = agent?.info || {};
      return String(info.owner || "").toLowerCase() === normalized || String(info.agentAddress || agent?.address || "").toLowerCase() === normalized;
    })
    .map((agent) => {
      const info = agent.info || {};
      return {
        address: info.agentAddress || agent.address,
        owner: info.owner || "",
        state: info.state || "",
        isAlive: Boolean(info.isAlive),
        lastExecutor: info.lastExecutor || "",
        lastHeartbeatBlock: Number(info.lastHeartbeatBlock || 0),
        latestManifestCID: info.latestManifestCID || ""
      };
    });

  const transactions = Array.isArray(transactionData?.transactions) ? transactionData.transactions : [];

  response.status(200).json({
    address,
    explorerUrl: `${EXPLORER_BASE}/address/${address}`,
    balanceWei,
    balance: formatEtherLike(balanceWei),
    transactionCount: Number.parseInt(String(transactionCountHex || "0x0"), 16),
    explorerTransactionCount: Number(transactionData?.count || transactions.length || 0),
    hasMoreTransactions: Boolean(transactionData?.hasMore),
    nativeAgents,
    transactions: transactions.map((tx) => ({
      hash: tx.tx_hash,
      blockNumber: Number(tx.block_number || 0),
      timestamp: Number(tx.block_timestamp || 0),
      from: tx.from_address || "",
      to: tx.to_address || "",
      value: tx.value || "0x0",
      gasUsed: Number(tx.gas_used || 0),
      status: Number(tx.status || 0),
      methodSelector: tx.method_selector || ""
    })),
    agentCache: {
      currentBlock: Number(agentCache?.currentBlock || 0),
      lastUpdated: Number(agentCache?.lastUpdated || 0),
      isReady: Boolean(agentCache?.isReady)
    },
    source: {
      transactions: transactionsUrl,
      agents: `${EXPLORER_BASE}/api/agents/cache`,
      rpc: RPC_URL
    }
  });
}
