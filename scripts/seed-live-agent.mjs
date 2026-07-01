import "dotenv/config";
import fs from "node:fs/promises";
import { ethers } from "ethers";

const rpcUrl = process.env.RITUAL_RPC_URL;
const privateKey = process.env.DEPLOYER_PRIVATE_KEY;
const address = process.env.VITE_AGENT_PASSPORT_ADDRESS;

if (!rpcUrl) throw new Error("Missing RITUAL_RPC_URL in .env");
if (!address || !ethers.isAddress(address)) throw new Error("Missing VITE_AGENT_PASSPORT_ADDRESS in .env");
if (!privateKey || !/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
  throw new Error("Missing DEPLOYER_PRIVATE_KEY in .env. It must be 0x + 64 hex chars.");
}

const artifact = JSON.parse(await fs.readFile("artifacts/AgentPassport.json", "utf8"));
const chainId = Number(process.env.RITUAL_CHAIN_ID || 1979);
const provider = new ethers.JsonRpcProvider(rpcUrl, chainId);
const wallet = new ethers.Wallet(privateKey, provider);
const contract = new ethers.Contract(address, artifact.abi, wallet);

const explorer = `https://explorer.ritualfoundation.org/address/${address}`;
const handle = process.env.SEED_AGENT_HANDLE || "aspro-passport-agent";
const metadataUri = process.env.SEED_METADATA_URI || explorer;
const operator = process.env.SEED_OPERATOR_ADDRESS || wallet.address;
const capabilities = [
  ["agent-passport-registry", `${explorer}#registry`],
  ["heartbeat-writer", `${explorer}#heartbeat`],
  ["public-attestation-log", `${explorer}#attestations`]
];

const txs = [];

function hashCapability(name) {
  return ethers.keccak256(ethers.toUtf8Bytes(name));
}

async function wait(label, tx) {
  console.log(`${label}: ${tx.hash}`);
  const receipt = await tx.wait();
  txs.push({ label, hash: tx.hash, gasUsed: receipt.gasUsed.toString() });
  return receipt;
}

async function findAgentId() {
  const nextAgentId = Number(await contract.nextAgentId());
  for (let agentId = 1; agentId < nextAgentId; agentId += 1) {
    const agent = await contract.getAgent(agentId);
    if (agent.handle === handle && agent.owner.toLowerCase() === wallet.address.toLowerCase()) return agentId;
  }
  return 0;
}

async function readAgentRegisteredId(receipt) {
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== address.toLowerCase()) continue;
    try {
      const parsed = contract.interface.parseLog(log);
      if (parsed?.name === "AgentRegistered") return Number(parsed.args.agentId);
    } catch {
      // Ignore logs from a different interface.
    }
  }
  throw new Error("Could not read AgentRegistered event.");
}

let agentId = await findAgentId();
if (!agentId) {
  const receipt = await wait("registerAgent", await contract.registerAgent(handle, metadataUri, operator));
  agentId = await readAgentRegisteredId(receipt);
} else {
  console.log(`Agent already registered: #${agentId}`);
}

const existingCapabilities = await contract.getCapabilities(agentId);
const existingHashes = new Set(existingCapabilities.map((item) => item.capabilityHash.toLowerCase()));
for (const [name, uri] of capabilities) {
  const capabilityHash = hashCapability(name);
  if (existingHashes.has(capabilityHash.toLowerCase())) continue;
  await wait(`addCapability:${name}`, await contract.addCapability(agentId, capabilityHash, uri));
}

await wait("heartbeat", await contract.heartbeat(agentId, hashCapability("agent-passport-live-heartbeat")));

const attestations = await contract.getAttestations(agentId);
const hasSelfAttestation = attestations.some((item) => item.attester.toLowerCase() === wallet.address.toLowerCase());
if (!hasSelfAttestation) {
  await wait(
    "attest",
    await contract.attest(agentId, hashCapability(capabilities[0][0]), 96, `${explorer}#live-seed-attestation`)
  );
}

const agent = await contract.getAgent(agentId);
await fs.writeFile(
  "seed-agent-passport.json",
  JSON.stringify(
    {
      contract: address,
      agentId,
      handle: agent.handle,
      owner: agent.owner,
      operator: agent.operator,
      metadataUri: agent.metadataUri,
      score: Number(agent.score),
      lastHeartbeat: agent.lastHeartbeat.toString(),
      txs
    },
    null,
    2
  )
);

console.log(`Seeded live agent #${agentId}: ${agent.handle}`);
