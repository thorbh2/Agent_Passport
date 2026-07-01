import { BrowserProvider, Contract, getAddress, JsonRpcProvider, keccak256, toUtf8Bytes, ZeroAddress } from "ethers";
import "./styles.css";

type EthereumProvider = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  on?(event: "accountsChanged" | "chainChanged", handler: (...args: unknown[]) => void): void;
};

declare global {
  interface Window {
    ethereum?: EthereumProvider;
  }

  interface ImportMetaEnv {
    readonly VITE_RITUAL_RPC_URL?: string;
    readonly VITE_RITUAL_CHAIN_ID?: string;
    readonly VITE_AGENT_PASSPORT_ADDRESS?: string;
  }

  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }
}

type AgentRecord = {
  id: number;
  owner: string;
  operator: string;
  handle: string;
  metadataUri: string;
  score: number;
  lastHeartbeat: number;
  active: boolean;
  capabilities: CapabilityRecord[];
  attestations: AttestationRecord[];
};

type CapabilityRecord = {
  capabilityHash: string;
  capabilityUri: string;
  active: boolean;
};

type AttestationRecord = {
  attester: string;
  capabilityHash: string;
  score: number;
  evidenceUri: string;
  createdAt: number;
};

type ExplorerTransaction = {
  hash: string;
  blockNumber: number;
  timestamp: number;
  from: string;
  to: string;
  value: string;
  gasUsed: number;
  status: number;
  methodSelector: string;
};

type ExplorerNativeAgent = {
  address: string;
  owner: string;
  state: string;
  isAlive: boolean;
  lastExecutor: string;
  lastHeartbeatBlock: number;
  latestManifestCID: string;
};

type ExplorerWalletProfile = {
  address: string;
  explorerUrl: string;
  balance: string;
  transactionCount: number;
  explorerTransactionCount: number;
  hasMoreTransactions: boolean;
  nativeAgents: ExplorerNativeAgent[];
  transactions: ExplorerTransaction[];
  agentCache: {
    currentBlock: number;
    lastUpdated: number;
    isReady: boolean;
  };
  source: {
    transactions: string;
    agents: string;
    rpc: string;
  };
};

const deployedAgentPassportAddress = "0x39Ad7F4990f7C4C595cDEC3c8A783875802A2Dd9";
const contractAddress = import.meta.env.VITE_AGENT_PASSPORT_ADDRESS || deployedAgentPassportAddress;
const rpcUrl = import.meta.env.VITE_RITUAL_RPC_URL || "https://rpc.ritualfoundation.org";
const chainId = Number(import.meta.env.VITE_RITUAL_CHAIN_ID || 1979);
const chainHex = `0x${chainId.toString(16)}`;

const agentPassportAbi = [
  "function nextAgentId() view returns (uint256)",
  "function getAgent(uint256 agentId) view returns (tuple(address owner,address operator,string handle,string metadataUri,uint8 score,uint64 lastHeartbeat,bool active))",
  "function getCapabilities(uint256 agentId) view returns (tuple(bytes32 capabilityHash,string capabilityUri,bool active)[])",
  "function getAttestations(uint256 agentId) view returns (tuple(address attester,bytes32 capabilityHash,uint8 score,string evidenceUri,uint64 createdAt)[])",
  "function registerAgent(string handle,string metadataUri,address operator) returns (uint256 agentId)",
  "function addCapability(uint256 agentId,bytes32 capabilityHash,string capabilityUri)",
  "function heartbeat(uint256 agentId,bytes32 statusHash)",
  "function attest(uint256 agentId,bytes32 capabilityHash,uint8 score,string evidenceUri)",
  "function rotateOperator(uint256 agentId,address newOperator)",
  "function deactivateAgent(uint256 agentId,string reasonUri)"
];

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("Missing app root");

app.innerHTML = `
  <header class="top">
    <nav class="nav">
      <a class="seal" href="#home" aria-label="Ritual Agent Passport home">
        <img src="/assets/ritual-logo.jpg" alt="Ritual logo" />
        <span>
          <strong>Ritual</strong>
          <small>Agent Passport</small>
        </span>
      </a>
      <div class="nav-links">
        <a href="#registry">Registry</a>
        <a href="#wallet">Wallet</a>
        <a href="#passport">Passport</a>
        <a href="#actions">Actions</a>
        <a href="#attest">Attest</a>
        <a href="#docs">Docs</a>
      </div>
      <button class="connect" data-connect type="button">Connect Wallet</button>
    </nav>

    <section class="hero" id="home">
      <div class="copy">
        <p class="kicker">Live Ritual testnet registry</p>
        <h1>A passport for agents that keep running.</h1>
        <p>
          Read agent identities, operators, capabilities, heartbeats, and attestations
          directly from the deployed Ritual testnet contract.
        </p>
        <div class="hero-actions">
          <a href="#registry">Browse onchain registry</a>
          <button data-refresh type="button">Refresh onchain</button>
        </div>
        <div class="status-strip">
          <span class="chain-pill">Chain ${chainId}</span>
          <a class="contract-badge" href="https://explorer.ritualfoundation.org/address/${contractAddress}" target="_blank" rel="noreferrer">${shortAddress(contractAddress)}</a>
          <span data-status>Loading onchain state...</span>
        </div>
      </div>
      <figure class="hero-frame">
        <img src="/assets/passport-hero.png" alt="Sovereign agent passport registry concept art" />
      </figure>
    </section>
  </header>

  <main>
    <section class="registry" id="registry">
      <div class="section-head">
        <p>Registry</p>
        <h2>Agents loaded from the contract.</h2>
      </div>
      <div class="filter-bar">
        <button class="active" data-filter="all" type="button">All</button>
        <button data-filter="active" type="button">Active</button>
        <button data-filter="capability" type="button">Capabilities</button>
        <button data-filter="attested" type="button">Attested</button>
      </div>
      <div class="agent-grid" data-agent-grid></div>
    </section>

    <section class="wallet-sync" id="wallet" data-wallet-panel></section>

    <section class="passport-layout" id="passport">
      <article class="passport-card" data-passport></article>
      <aside class="capability-map" data-capability-map aria-label="Live capability graph"></aside>
    </section>

    <section class="onchain-actions" id="actions">
      <div>
        <p class="kicker">Owner lane</p>
        <h2>Register and update real agents.</h2>
        <p>
          These actions require a connected wallet and write to the deployed AgentPassport contract.
        </p>
      </div>
      <form class="action-panel" data-register-form>
        <h3>Register agent</h3>
        <label>
          Agent handle
          <input name="handle" autocomplete="off" required />
        </label>
        <label>
          Metadata URI
          <input name="metadataUri" autocomplete="off" required />
        </label>
        <label>
          Operator wallet
          <input name="operator" autocomplete="off" required />
        </label>
        <button type="submit">Register onchain</button>
      </form>

      <form class="action-panel" data-capability-form>
        <h3>Add capability</h3>
        <div class="form-grid">
          <label>
            Agent ID
            <input name="agentId" inputmode="numeric" required />
          </label>
          <label>
            Capability name
            <input name="capabilityName" autocomplete="off" required />
          </label>
        </div>
        <label>
          Capability URI
          <input name="capabilityUri" autocomplete="off" required />
        </label>
        <button type="submit">Add capability onchain</button>
      </form>

      <form class="action-panel" data-heartbeat-form>
        <h3>Write heartbeat</h3>
        <div class="form-grid">
          <label>
            Agent ID
            <input name="agentId" inputmode="numeric" required />
          </label>
          <label>
            Status text
            <input name="statusText" autocomplete="off" required />
          </label>
        </div>
        <button type="submit">Heartbeat onchain</button>
      </form>
    </section>

    <section class="attest" id="attest">
      <div>
        <p class="kicker">Verifier lane</p>
        <h2>Attestations turn agent claims into reviewable history.</h2>
      </div>
      <form class="attest-form" data-attest-form>
        <div class="form-grid">
          <label>
            Agent ID
            <input name="agentId" inputmode="numeric" required />
          </label>
          <label>
            Score
            <input name="score" type="number" min="0" max="100" required />
          </label>
        </div>
        <label>
          Capability name or hash
          <input name="capability" autocomplete="off" required />
        </label>
        <label>
          Evidence URI
          <input name="evidenceUri" autocomplete="off" required />
        </label>
        <button type="submit">Attest onchain</button>
      </form>
    </section>

    <section class="docs" id="docs">
      <a href="https://ritual.net/" target="_blank" rel="noreferrer">Ritual</a>
      <a href="https://docs.ritualfoundation.org/" target="_blank" rel="noreferrer">Docs</a>
      <a href="https://explorer.ritualfoundation.org/" target="_blank" rel="noreferrer">Explorer</a>
      <a href="https://skills.ritualfoundation.org/" target="_blank" rel="noreferrer">Skills</a>
    </section>
  </main>
`;

const readProvider = new JsonRpcProvider(rpcUrl, chainId);
const readContract = new Contract(contractAddress, agentPassportAbi, readProvider);
const connectButton = document.querySelector<HTMLButtonElement>("[data-connect]");
const statusNode = document.querySelector<HTMLElement>("[data-status]");
const grid = document.querySelector<HTMLDivElement>("[data-agent-grid]");
const walletPanel = document.querySelector<HTMLElement>("[data-wallet-panel]");
const passport = document.querySelector<HTMLElement>("[data-passport]");
const capabilityMap = document.querySelector<HTMLElement>("[data-capability-map]");
const registerForm = document.querySelector<HTMLFormElement>("[data-register-form]");
const capabilityForm = document.querySelector<HTMLFormElement>("[data-capability-form]");
const heartbeatForm = document.querySelector<HTMLFormElement>("[data-heartbeat-form]");
const attestForm = document.querySelector<HTMLFormElement>("[data-attest-form]");
const filterButtons = document.querySelectorAll<HTMLButtonElement>("[data-filter]");

let walletAddress = "";
let writeContract: Contract | null = null;
let agents: AgentRecord[] = [];
let activeAgentId = 0;
let activeFilter = "all";
let walletProfile: ExplorerWalletProfile | null = null;
let walletStatus = "Connect a wallet to load its Ritual Explorer data.";

function shortAddress(value: string) {
  if (!value) return "contract missing";
  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

function setStatus(message: string) {
  if (statusNode) statusNode.textContent = message;
}

function escapeHtml(value: string | number | bigint | boolean) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function capabilityHash(value: string) {
  const trimmed = value.trim();
  return /^0x[0-9a-fA-F]{64}$/.test(trimmed) ? trimmed : keccak256(toUtf8Bytes(trimmed));
}

function readFormValue(form: HTMLFormElement, key: string) {
  return String(new FormData(form).get(key) ?? "").trim();
}

function readFormNumber(form: HTMLFormElement, key: string) {
  return Number(readFormValue(form, key));
}

function toNumber(value: unknown) {
  return Number(value?.toString?.() ?? value ?? 0);
}

function formatHeartbeat(timestamp: number) {
  if (!timestamp) return "not written";
  const millis = timestamp > 10_000_000_000 ? timestamp : timestamp * 1000;
  const diff = Math.max(0, Date.now() - millis);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function formatExplorerTimestamp(timestamp: number) {
  if (!timestamp) return "pending time";
  return formatHeartbeat(timestamp > 10_000_000_000 ? timestamp : timestamp * 1000);
}

function formatHexEther(hexValue: string) {
  try {
    const wei = BigInt(hexValue || "0x0");
    const whole = wei / 10n ** 18n;
    const fraction = String((wei % 10n ** 18n) / 10n ** 14n).padStart(4, "0");
    return `${whole}.${fraction}`.replace(/\.?0+$/, "");
  } catch {
    return "0";
  }
}

function metadataLabel(uri: string) {
  if (!uri) return "metadata not set";
  try {
    const parsed = new URL(uri);
    const fragment = parsed.hash.replace("#", "");
    if (fragment) return fragment.replace(/[-_]+/g, " ");

    const pathParts = parsed.pathname.split("/").filter(Boolean);
    const lastPart = pathParts[pathParts.length - 1] || parsed.hostname;
    const host = parsed.hostname.replace("explorer.ritualfoundation.org", "explorer");
    if (/^0x[0-9a-fA-F]{40}$/.test(lastPart)) return `${host} / ${shortAddress(lastPart)}`;
    if (lastPart.length <= 24) return `${host} / ${lastPart}`;
    return `${host} / ${lastPart.slice(0, 14)}...${lastPart.slice(-6)}`;
  } catch {
    if (uri.length <= 34) return uri;
    return `${uri.slice(0, 20)}...${uri.slice(-8)}`;
  }
}

function uriLink(uri: string) {
  const safeUri = escapeHtml(uri);
  const label = escapeHtml(metadataLabel(uri));
  if (/^https?:\/\//i.test(uri)) {
    return `<a class="uri-link" href="${safeUri}" title="${safeUri}" target="_blank" rel="noreferrer">${label}</a>`;
  }
  return `<code title="${safeUri}">${label}</code>`;
}

function graphCapabilityLabel(capability: CapabilityRecord, index: number) {
  const uri = capability.capabilityUri;
  try {
    const parsed = new URL(uri);
    const parts = parsed.pathname.split("/").filter(Boolean);
    const semanticPart = [...parts].reverse().find((part) => !/^0x[0-9a-fA-F]{16,}$/.test(part) && part.toLowerCase() !== "address");
    if (semanticPart) return semanticPart.replace(/[-_]+/g, " ");
    return `capability ${index + 1} ${shortAddress(capability.capabilityHash)}`;
  } catch {
    const label = metadataLabel(uri).replace(/[-_]+/g, " ");
    return label === "metadata not set" ? `capability ${index + 1} ${shortAddress(capability.capabilityHash)}` : label;
  }
}

function shareText(agent: AgentRecord) {
  return `My Ritual Agent Passport: agent #${agent.id} ${agent.handle}, score ${agent.score}, heartbeat ${formatHeartbeat(agent.lastHeartbeat)}. Capabilities: ${agent.capabilities.map((item) => metadataLabel(item.capabilityUri)).join(", ")}. Live on Ritual testnet: ${contractAddress}`;
}

function syncActionDefaults(agent?: AgentRecord) {
  const id = String((agent?.id ?? activeAgentId) || 1);
  [capabilityForm, heartbeatForm, attestForm].forEach((form) => {
    const input = form?.elements.namedItem("agentId") as HTMLInputElement | null;
    if (input && !input.value) input.value = id;
  });
  const operator = registerForm?.elements.namedItem("operator") as HTMLInputElement | null;
  if (operator && walletAddress && !operator.value) operator.value = walletAddress;
}

async function ensureWallet() {
  if (!window.ethereum) throw new Error("Wallet extension not found.");
  await window.ethereum.request({ method: "eth_requestAccounts" });
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainHex }] });
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? Number((error as { code: unknown }).code) : 0;
    if (code !== 4902) throw error;
    await window.ethereum.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: chainHex,
          chainName: "Ritual Testnet",
          nativeCurrency: { name: "RITUAL", symbol: "RITUAL", decimals: 18 },
          rpcUrls: [rpcUrl],
          blockExplorerUrls: ["https://explorer.ritualfoundation.org/"]
        }
      ]
    });
  }

  const browserProvider = new BrowserProvider(window.ethereum);
  const signer = await browserProvider.getSigner();
  walletAddress = await signer.getAddress();
  writeContract = new Contract(contractAddress, agentPassportAbi, signer);
  if (connectButton) connectButton.textContent = shortAddress(walletAddress);
  syncActiveAgentScope();
  syncActionDefaults();
  setStatus(`Wallet connected: ${shortAddress(walletAddress)}`);
  render();
  loadWalletProfile(walletAddress).catch((error) => {
    walletStatus = error instanceof Error ? error.message : "Explorer wallet sync failed.";
    renderWalletProfile();
  });
  return writeContract;
}

async function getWriteContract() {
  return writeContract ?? ensureWallet();
}

async function readAgent(agentId: number): Promise<AgentRecord | null> {
  const [agent, capabilities, attestations] = await Promise.all([
    readContract.getAgent(agentId),
    readContract.getCapabilities(agentId),
    readContract.getAttestations(agentId)
  ]);

  if (agent.owner === ZeroAddress) return null;

  return {
    id: agentId,
    owner: agent.owner,
    operator: agent.operator,
    handle: agent.handle,
    metadataUri: agent.metadataUri,
    score: Number(agent.score),
    lastHeartbeat: toNumber(agent.lastHeartbeat),
    active: Boolean(agent.active),
    capabilities: capabilities.map((item: { capabilityHash: string; capabilityUri: string; active: boolean }) => ({
      capabilityHash: item.capabilityHash,
      capabilityUri: item.capabilityUri,
      active: Boolean(item.active)
    })),
    attestations: attestations.map((item: { attester: string; capabilityHash: string; score: bigint; evidenceUri: string; createdAt: bigint }) => ({
      attester: item.attester,
      capabilityHash: item.capabilityHash,
      score: Number(item.score),
      evidenceUri: item.evidenceUri,
      createdAt: toNumber(item.createdAt)
    }))
  };
}

async function loadAgents() {
  if (!contractAddress) {
    setStatus("Missing contract address.");
    return;
  }

  setStatus("Reading Ritual testnet...");
  const nextAgentId = Number(await readContract.nextAgentId());
  const ids = Array.from({ length: Math.max(0, nextAgentId - 1) }, (_, index) => index + 1);
  const records = await Promise.all(ids.map((id) => readAgent(id)));
  agents = records.filter((record): record is AgentRecord => Boolean(record));
  syncActiveAgentScope();
  render();
  setStatus(`${agents.length} onchain agent${agents.length === 1 ? "" : "s"} loaded.`);
  if (walletAddress) {
    loadWalletProfile(walletAddress).catch((error) => {
      walletStatus = error instanceof Error ? error.message : "Explorer wallet sync failed.";
      renderWalletProfile();
    });
  }
}

async function loadWalletProfile(address: string) {
  walletStatus = `Syncing ${shortAddress(address)} from Ritual Explorer...`;
  walletProfile = null;
  renderWalletProfile();

  const response = await fetch(`/api/explorer-wallet?address=${encodeURIComponent(address)}`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Explorer sync unavailable (${response.status}).`);
  }
  walletProfile = (await response.json()) as ExplorerWalletProfile;
  walletStatus = "Ritual Explorer data loaded.";
  renderWalletProfile();
}

function ownedPassportAgents() {
  if (!walletAddress) return [];
  return agents.filter(isWalletScopedAgent);
}

function isWalletScopedAgent(agent: AgentRecord) {
  if (!walletAddress) return true;
  const normalized = walletAddress.toLowerCase();
  return agent.owner.toLowerCase() === normalized || agent.operator.toLowerCase() === normalized;
}

function scopedAgents() {
  return walletAddress ? agents.filter(isWalletScopedAgent) : agents;
}

function syncActiveAgentScope() {
  const scoped = scopedAgents();
  if (!scoped.some((agent) => agent.id === activeAgentId)) {
    activeAgentId = scoped[0]?.id ?? 0;
  }
}

function renderWalletProfile() {
  if (!walletPanel) return;
  const passportAgents = ownedPassportAgents();

  if (!walletAddress) {
    walletPanel.innerHTML = `
      <div class="section-head compact">
        <p>Wallet explorer sync</p>
        <h2>Connect wallet to load live owner data.</h2>
      </div>
      <div class="explorer-empty">
        <strong>No wallet connected.</strong>
        <span>Wallet-owned agents, native Ritual agents, and recent explorer transactions appear here after connection.</span>
      </div>
    `;
    return;
  }

  if (!walletProfile) {
    walletPanel.innerHTML = `
      <div class="section-head compact">
        <p>Wallet explorer sync</p>
        <h2>${escapeHtml(shortAddress(walletAddress))}</h2>
      </div>
      <div class="explorer-empty">
        <strong>${escapeHtml(walletStatus)}</strong>
        <span>Reading the same explorer/indexer surface used by Ritual Explorer.</span>
      </div>
    `;
    return;
  }

  walletPanel.innerHTML = `
    <div class="section-head compact">
      <p>Wallet explorer sync</p>
      <h2>${escapeHtml(shortAddress(walletProfile.address))}</h2>
    </div>
    <div class="explorer-grid">
      <article>
        <span>Balance</span>
        <strong>${escapeHtml(walletProfile.balance)} RITUAL</strong>
      </article>
      <article>
        <span>Explorer txs</span>
        <strong>${escapeHtml(walletProfile.explorerTransactionCount)}${walletProfile.hasMoreTransactions ? "+" : ""}</strong>
      </article>
      <article>
        <span>Native agents</span>
        <strong>${escapeHtml(walletProfile.nativeAgents.length)}</strong>
      </article>
      <article>
        <span>Passport agents</span>
        <strong>${escapeHtml(passportAgents.length)}</strong>
      </article>
    </div>
    <div class="explorer-columns">
      <article class="explorer-list">
        <div class="list-head">
          <span>Wallet-owned passport agents</span>
          <a href="${escapeHtml(walletProfile.explorerUrl)}" target="_blank" rel="noreferrer">Explorer</a>
        </div>
        ${
          passportAgents.length
            ? passportAgents
                .map(
                  (agent) => `
                    <button type="button" data-wallet-agent="${escapeHtml(agent.id)}">
                      <strong>#${escapeHtml(agent.id)} ${escapeHtml(agent.handle)}</strong>
                      <span>${escapeHtml(agent.capabilities.length)} capabilities / ${escapeHtml(agent.attestations.length)} attestations</span>
                    </button>
                  `
                )
                .join("")
            : "<p>No AgentPassport records owned by this wallet yet.</p>"
        }
      </article>
      <article class="explorer-list">
        <div class="list-head">
          <span>Native Ritual agents</span>
          <a href="https://explorer.ritualfoundation.org/agents" target="_blank" rel="noreferrer">Agents</a>
        </div>
        ${
          walletProfile.nativeAgents.length
            ? walletProfile.nativeAgents
                .slice(0, 5)
                .map(
                  (agent) => `
                    <a href="https://explorer.ritualfoundation.org/address/${escapeHtml(agent.address)}" target="_blank" rel="noreferrer">
                      <strong>${escapeHtml(shortAddress(agent.address))}</strong>
                      <span>${escapeHtml(agent.state || "state unavailable")} / heartbeat block ${escapeHtml(agent.lastHeartbeatBlock)}</span>
                    </a>
                  `
                )
                .join("")
            : "<p>No native Ritual agents found for this wallet in Explorer cache.</p>"
        }
      </article>
    </div>
    <article class="tx-feed">
      <div class="list-head">
        <span>Recent wallet transactions</span>
        <a href="${escapeHtml(walletProfile.source.transactions)}" target="_blank" rel="noreferrer">Indexer source</a>
      </div>
      ${
        walletProfile.transactions.length
          ? walletProfile.transactions
              .slice(0, 8)
              .map(
                (tx) => `
                  <a href="https://explorer.ritualfoundation.org/tx/${escapeHtml(tx.hash)}" target="_blank" rel="noreferrer">
                    <strong>${escapeHtml(shortAddress(tx.hash))}</strong>
                    <span>${escapeHtml(tx.methodSelector || "0x")} / block ${escapeHtml(tx.blockNumber)} / ${escapeHtml(formatExplorerTimestamp(tx.timestamp))}</span>
                    <em>${escapeHtml(formatHexEther(tx.value))} RITUAL / ${tx.status ? "success" : "failed"}</em>
                  </a>
                `
              )
              .join("")
          : "<p>No recent transactions returned by the explorer indexer.</p>"
      }
    </article>
  `;

  document.querySelectorAll<HTMLButtonElement>("[data-wallet-agent]").forEach((button) => {
    button.addEventListener("click", () => {
      activeAgentId = Number(button.dataset.walletAgent || 0);
      syncActionDefaults(agents.find((agent) => agent.id === activeAgentId));
      render();
      document.querySelector("#passport")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
}

function matchesFilter(agent: AgentRecord) {
  if (activeFilter === "active") return agent.active;
  if (activeFilter === "capability") return agent.capabilities.length > 0;
  if (activeFilter === "attested") return agent.attestations.length > 0;
  return true;
}

function renderRegistry() {
  if (!grid) return;
  const scoped = scopedAgents();
  const visibleAgents = scoped.filter(matchesFilter);
  if (!visibleAgents.length) {
    const title = walletAddress ? "No AgentPassport records for this wallet." : "No onchain agents found.";
    const subtitle = walletAddress
      ? "This connected wallet does not own or operate any AgentPassport record yet."
      : "Connect a wallet and register the first agent from the Actions panel.";
    grid.innerHTML = `
      <div class="empty-state">
        <strong>${escapeHtml(title)}</strong>
        <span>${escapeHtml(subtitle)}</span>
      </div>
    `;
    return;
  }

  grid.innerHTML = visibleAgents
    .map(
      (agent) => `
        <button class="agent-card ${agent.id === activeAgentId ? "active" : ""}" type="button" data-agent="${agent.id}">
          <span>Agent #${escapeHtml(agent.id)} ${agent.active ? "active" : "inactive"}</span>
          <strong>${escapeHtml(agent.handle)}</strong>
          <small>${escapeHtml(agent.score)} trust / heartbeat ${escapeHtml(formatHeartbeat(agent.lastHeartbeat))}</small>
          <small>${escapeHtml(agent.capabilities.length)} capabilities / ${escapeHtml(agent.attestations.length)} attestations</small>
        </button>
      `
    )
    .join("");

  document.querySelectorAll<HTMLButtonElement>("[data-agent]").forEach((button) => {
    button.addEventListener("click", () => {
      activeAgentId = Number(button.dataset.agent || 0);
      syncActionDefaults(agents.find((agent) => agent.id === activeAgentId));
      render();
    });
  });
}

function renderPassport() {
  if (!passport) return;
  const activeAgent = scopedAgents().find((agent) => agent.id === activeAgentId);
  renderCapabilityMap(activeAgent);
  if (!activeAgent) {
    const title = walletAddress ? "No passport for connected wallet." : "Passport waiting for live data.";
    const subtitle = walletAddress
      ? "Register an AgentPassport with this wallet, or switch to the wallet that owns the record."
      : "Once an agent is registered onchain, its passport appears here.";
    passport.innerHTML = `
      <div class="empty-state">
        <strong>${escapeHtml(title)}</strong>
        <span>${escapeHtml(subtitle)}</span>
      </div>
    `;
    return;
  }

  passport.innerHTML = `
    <section class="share-passport-card" aria-label="Shareable passport card">
      <div class="card-header">
        <img src="/assets/ritual-logo.jpg" alt="Ritual logo" />
        <span>Ritual Agent Passport</span>
      </div>
      <div class="agent-portrait" aria-hidden="true">
        <i></i><i></i><i></i>
        <strong>#${escapeHtml(activeAgent.id)}</strong>
      </div>
      <div class="share-card-copy">
        <span>${escapeHtml(activeAgent.active ? "live onchain agent" : "inactive onchain agent")}</span>
        <strong>${escapeHtml(activeAgent.handle)}</strong>
        <p>${escapeHtml(activeAgent.score)} trust / heartbeat ${escapeHtml(formatHeartbeat(activeAgent.lastHeartbeat))}</p>
      </div>
      <div class="share-card-chips">
        ${activeAgent.capabilities.slice(0, 3).map((capability) => `<em title="${escapeHtml(capability.capabilityUri)}">${escapeHtml(metadataLabel(capability.capabilityUri))}</em>`).join("")}
      </div>
    </section>
    <div class="passport-actions">
      <button type="button" data-download-passport>Download card PNG</button>
      <button type="button" data-share-x>Share on X</button>
      <a href="https://explorer.ritualfoundation.org/address/${contractAddress}" target="_blank" rel="noreferrer">Contract</a>
    </div>
    <div class="passport-topline">
      <span>Passport #${escapeHtml(activeAgent.id)}</span>
      <strong>${escapeHtml(activeAgent.score)}</strong>
    </div>
    <h3>${escapeHtml(activeAgent.handle)}</h3>
    <p>Owner ${escapeHtml(shortAddress(activeAgent.owner))}. Operator ${escapeHtml(shortAddress(activeAgent.operator))}. Metadata ${escapeHtml(metadataLabel(activeAgent.metadataUri))}.</p>
    <div class="field-row">
      <span>Owner</span><code title="${escapeHtml(activeAgent.owner)}">${escapeHtml(shortAddress(activeAgent.owner))}</code>
      <span>Operator</span><code title="${escapeHtml(activeAgent.operator)}">${escapeHtml(shortAddress(activeAgent.operator))}</code>
      <span>Metadata URI</span>${uriLink(activeAgent.metadataUri)}
    </div>
    <div class="chips">
      ${activeAgent.capabilities.length ? activeAgent.capabilities.map((capability) => `<a class="uri-link" href="${escapeHtml(capability.capabilityUri)}" title="${escapeHtml(capability.capabilityUri)} / ${escapeHtml(capability.capabilityHash)}" target="_blank" rel="noreferrer">${escapeHtml(metadataLabel(capability.capabilityUri))}</a>`).join("") : "<span class=\"muted\">No capabilities written yet.</span>"}
    </div>
    <div class="attestation-list">
      ${activeAgent.attestations.length
        ? activeAgent.attestations
            .map(
              (attestation) => `
                <article>
                  <span>${escapeHtml(shortAddress(attestation.attester))} scored ${escapeHtml(attestation.score)}</span>
                  <p>${escapeHtml(metadataLabel(attestation.evidenceUri))}</p>
                </article>
              `
            )
            .join("")
        : "<article><span>No attestations</span><p>This agent can receive verifier attestations from any connected wallet.</p></article>"}
    </div>
  `;

  document.querySelector<HTMLButtonElement>("[data-download-passport]")?.addEventListener("click", () => {
    downloadPassportCard(activeAgent);
  });

  document.querySelector<HTMLButtonElement>("[data-share-x]")?.addEventListener("click", () => {
    const url = `https://x.com/intent/tweet?text=${encodeURIComponent(shareText(activeAgent))}`;
    window.open(url, "_blank", "noopener,noreferrer");
  });
}

function renderCapabilityMap(activeAgent?: AgentRecord) {
  if (!capabilityMap) return;

  if (!activeAgent) {
    capabilityMap.innerHTML = `
      <div class="map-head">
        <span>Capability graph</span>
        <strong>Waiting</strong>
      </div>
      <div class="capability-board empty">
        <div class="route-core">
          <span>Agent core</span>
          <strong>No live agent selected</strong>
          <code>waiting for contract data</code>
        </div>
        <div class="route-stack">
          <article class="route-empty">
            <span>Capability lane</span>
            <p>Register or select a live agent to draw its capability routes.</p>
          </article>
        </div>
      </div>
    `;
    return;
  }

  const visibleCapabilities = activeAgent.capabilities.slice(0, 4);
  const extraCapabilities = Math.max(0, activeAgent.capabilities.length - visibleCapabilities.length);
  capabilityMap.innerHTML = `
    <div class="map-head">
      <span>Capability graph</span>
      <strong>${escapeHtml(activeAgent.active ? "Live" : "Inactive")}</strong>
    </div>
    <div class="capability-board ${visibleCapabilities.length ? "" : "empty"}">
      <div class="route-core">
        <span>Agent core</span>
        <strong>${escapeHtml(activeAgent.handle)}</strong>
        <code>#${escapeHtml(activeAgent.id)} / ${escapeHtml(shortAddress(activeAgent.owner))}</code>
        <small>operator ${escapeHtml(shortAddress(activeAgent.operator))}</small>
      </div>
      <div class="route-stack">
        ${
          visibleCapabilities.length
            ? visibleCapabilities
                .map(
                  (capability, index) => `
                    <article class="route-card route-${index + 1}">
                      <div>
                        <span>CAP-${String(index + 1).padStart(2, "0")}</span>
                        <strong>${escapeHtml(graphCapabilityLabel(capability, index))}</strong>
                      </div>
                      <code>${escapeHtml(shortAddress(capability.capabilityHash))}</code>
                      <small>${escapeHtml(capability.active ? "active route" : "inactive route")}</small>
                    </article>
                  `
                )
                .join("")
            : `<article class="route-empty">
                <span>No capability routes</span>
                <p>This live agent has not written any capabilities yet.</p>
              </article>`
        }
        ${extraCapabilities ? `<article class="route-more">+${escapeHtml(extraCapabilities)} more onchain capabilities</article>` : ""}
      </div>
    </div>
    <div class="map-stats">
      <span>${escapeHtml(activeAgent.capabilities.length)} capabilities</span>
      <span>${escapeHtml(activeAgent.attestations.length)} attestations</span>
      <span>${escapeHtml(formatHeartbeat(activeAgent.lastHeartbeat))}</span>
    </div>
  `;
}

function render() {
  renderRegistry();
  renderWalletProfile();
  renderPassport();
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${src}`));
    image.src = src;
  });
}

function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number) {
  const words = text.split(" ");
  let line = "";
  let currentY = y;
  words.forEach((word) => {
    const testLine = `${line}${word} `;
    if (ctx.measureText(testLine).width > maxWidth && line) {
      ctx.fillText(line.trim(), x, currentY);
      line = `${word} `;
      currentY += lineHeight;
    } else {
      line = testLine;
    }
  });
  if (line) ctx.fillText(line.trim(), x, currentY);
}

async function downloadPassportCard(agent: AgentRecord) {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 675;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const gradient = ctx.createLinearGradient(0, 0, 1200, 675);
  gradient.addColorStop(0, "#eefaff");
  gradient.addColorStop(0.48, "#f8f6ff");
  gradient.addColorStop(1, "#11131d");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(8, 184, 216, 0.14)";
  ctx.beginPath();
  ctx.arc(230, 170, 220, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(125, 109, 242, 0.16)";
  ctx.beginPath();
  ctx.arc(980, 120, 260, 0, Math.PI * 2);
  ctx.fill();

  roundedRect(ctx, 58, 54, 1084, 567, 34);
  ctx.fillStyle = "rgba(255, 255, 255, 0.74)";
  ctx.fill();
  ctx.strokeStyle = "rgba(16, 19, 28, 0.16)";
  ctx.lineWidth = 2;
  ctx.stroke();

  const logo = await loadImage("/assets/ritual-logo.jpg");
  roundedRect(ctx, 100, 96, 86, 86, 18);
  ctx.save();
  ctx.clip();
  ctx.drawImage(logo, 100, 96, 86, 86);
  ctx.restore();

  ctx.fillStyle = "#7d6df2";
  ctx.font = "700 22px Segoe UI, Arial";
  ctx.fillText("RITUAL AGENT PASSPORT", 210, 122);
  ctx.fillStyle = "#10131c";
  ctx.font = "900 70px Segoe UI, Arial";
  ctx.fillText(`#${agent.id} ${agent.handle}`, 96, 250);
  ctx.fillStyle = "#667082";
  ctx.font = "500 30px Segoe UI, Arial";
  drawText(ctx, `Owner ${shortAddress(agent.owner)}. Operator ${shortAddress(agent.operator)}. Heartbeat ${formatHeartbeat(agent.lastHeartbeat)}.`, 100, 305, 610, 42);

  ctx.fillStyle = "#08b8d8";
  ctx.font = "900 92px Segoe UI, Arial";
  ctx.fillText(String(agent.score), 880, 160);
  ctx.fillStyle = "#10131c";
  ctx.font = "800 24px Segoe UI, Arial";
  ctx.fillText("trust score", 888, 198);

  ctx.strokeStyle = "rgba(8, 184, 216, 0.35)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(914, 370, 128, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(914, 370, 72, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#10131c";
  ctx.beginPath();
  ctx.arc(914, 370, 38, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = "900 18px Segoe UI, Arial";
  ctx.textAlign = "center";
  ctx.fillText("agent", 914, 377);
  ctx.textAlign = "left";

  const dots = [
    [914, 238, "#08b8d8"],
    [1032, 360, "#7d6df2"],
    [812, 428, "#c99a3e"],
    [806, 318, "#08b8d8"]
  ] as const;
  dots.forEach(([x, y, color]) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, 13, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = "#10131c";
  ctx.font = "800 24px Segoe UI, Arial";
  ctx.fillText("Capabilities", 100, 430);
  let chipX = 100;
  let chipY = 462;
  agent.capabilities.slice(0, 5).forEach((capability) => {
    const label = metadataLabel(capability.capabilityUri);
    const width = Math.min(280, ctx.measureText(label).width + 34);
    if (chipX + width > 710) {
      chipX = 100;
      chipY += 54;
    }
    roundedRect(ctx, chipX, chipY, width, 38, 19);
    ctx.fillStyle = "rgba(125, 109, 242, 0.1)";
    ctx.fill();
    ctx.strokeStyle = "rgba(125, 109, 242, 0.25)";
    ctx.stroke();
    ctx.fillStyle = "#342d78";
    ctx.font = "700 18px Cascadia Mono, Consolas, monospace";
    ctx.fillText(label, chipX + 17, chipY + 25);
    chipX += width + 12;
  });

  ctx.fillStyle = "#667082";
  ctx.font = "700 18px Segoe UI, Arial";
  ctx.fillText(`Live contract ${shortAddress(contractAddress)} on Ritual testnet`, 100, 588);

  const link = document.createElement("a");
  link.download = `ritual-agent-passport-${agent.id}-${agent.handle}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}

async function submitTx(form: HTMLFormElement, action: () => Promise<{ hash: string; wait: () => Promise<unknown> }>) {
  const button = form.querySelector<HTMLButtonElement>("button[type='submit']");
  const previous = button?.textContent ?? "";
  try {
    if (button) {
      button.disabled = true;
      button.textContent = "Waiting for wallet...";
    }
    const tx = await action();
    setStatus(`Transaction sent: ${shortAddress(tx.hash)}`);
    if (button) button.textContent = "Confirming onchain...";
    await tx.wait();
    setStatus(`Confirmed: ${shortAddress(tx.hash)}`);
    await loadAgents();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Transaction failed.";
    setStatus(message.slice(0, 160));
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = previous;
    }
  }
}

connectButton?.addEventListener("click", () => {
  ensureWallet().catch((error) => setStatus(error instanceof Error ? error.message : "Wallet connection failed."));
});

document.querySelector<HTMLButtonElement>("[data-refresh]")?.addEventListener("click", () => {
  loadAgents().catch((error) => setStatus(error instanceof Error ? error.message : "Refresh failed."));
});

registerForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const handle = readFormValue(registerForm, "handle");
  const metadataUri = readFormValue(registerForm, "metadataUri");
  const operator = getAddress(readFormValue(registerForm, "operator"));
  submitTx(registerForm, async () => (await getWriteContract()).registerAgent(handle, metadataUri, operator));
});

capabilityForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const agentId = readFormNumber(capabilityForm, "agentId");
  const name = readFormValue(capabilityForm, "capabilityName");
  const uri = readFormValue(capabilityForm, "capabilityUri");
  submitTx(capabilityForm, async () => (await getWriteContract()).addCapability(agentId, capabilityHash(name), uri));
});

heartbeatForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const agentId = readFormNumber(heartbeatForm, "agentId");
  const statusText = readFormValue(heartbeatForm, "statusText");
  submitTx(heartbeatForm, async () => (await getWriteContract()).heartbeat(agentId, capabilityHash(statusText)));
});

attestForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const agentId = readFormNumber(attestForm, "agentId");
  const capability = readFormValue(attestForm, "capability");
  const score = Math.max(0, Math.min(100, readFormNumber(attestForm, "score")));
  const evidenceUri = readFormValue(attestForm, "evidenceUri");
  submitTx(attestForm, async () => (await getWriteContract()).attest(agentId, capabilityHash(capability), score, evidenceUri));
});

filterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    activeFilter = button.dataset.filter ?? "all";
    filterButtons.forEach((item) => item.classList.toggle("active", item === button));
    const firstVisible = scopedAgents().find(matchesFilter);
    if (firstVisible) activeAgentId = firstVisible.id;
    else activeAgentId = 0;
    render();
  });
});

window.ethereum?.on?.("accountsChanged", () => {
  walletAddress = "";
  writeContract = null;
  walletProfile = null;
  walletStatus = "Connect a wallet to load its Ritual Explorer data.";
  syncActiveAgentScope();
  if (connectButton) connectButton.textContent = "Connect Wallet";
  setStatus("Wallet account changed.");
  render();
});

window.ethereum?.on?.("chainChanged", () => {
  window.location.reload();
});

loadAgents().catch((error) => {
  setStatus(error instanceof Error ? error.message : "Could not read onchain state.");
  render();
});
