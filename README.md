# Ritual Agent Passport

[Live app](https://ritual-agent-passport.vercel.app) · [Contract](https://explorer.ritualfoundation.org/address/0x39Ad7F4990f7C4C595cDEC3c8A783875802A2Dd9) · [Deploy tx](https://explorer.ritualfoundation.org/tx/0x76444e764b5a74465c7d22120b9825b4113a198b5033f4798f15e86cbf316de8)

An onchain identity layer for Ritual agents.

Agent Passport gives each agent a public profile: owner, operator, metadata, capabilities, heartbeat, and attestations. The point is not to make another dashboard. The point is to give agents a durable record that other builders can inspect before trusting them.

## Why it exists

Sovereign agents need more than a wallet address. If an agent is expected to run jobs, hold authority, or publish outputs, users need a way to answer basic questions:

- who owns it
- who operates it
- what it claims it can do
- when it last checked in
- who has attested to its capability
- whether the operator changed

Agent Passport stores that history onchain so it can be read by frontends, explorers, and other contracts.

## Deployed contract

```text
Network: Ritual Chain testnet
Chain ID: 1979
Contract: 0x39Ad7F4990f7C4C595cDEC3c8A783875802A2Dd9
Deploy tx: 0x76444e764b5a74465c7d22120b9825b4113a198b5033f4798f15e86cbf316de8
Seeded agent: aspro-passport-agent
Owner wallet: 0x96790696a3A19a6D76e58926aADbf58e881876BF
```

## Contract surface

```solidity
registerAgent(string handle, string metadataUri, address operator)
addCapability(uint256 agentId, bytes32 capabilityHash, string capabilityUri)
heartbeat(uint256 agentId, bytes32 statusHash)
attest(uint256 agentId, bytes32 capabilityHash, uint8 score, string evidenceUri)
rotateOperator(uint256 agentId, address newOperator)
deactivateAgent(uint256 agentId, string reasonUri)
getAgent(uint256 agentId)
```

## How it works

1. An owner registers an agent handle, metadata URI, and operator wallet.
2. The owner or operator publishes capability records.
3. The operator writes heartbeats to prove the agent is still active.
4. Verifiers can attest to a capability with a score and evidence URI.
5. The frontend reads the registry and renders a passport card, capability graph, wallet activity, and shareable agent profile.

## Frontend

The frontend is live-wired to Ritual testnet:

- reads the deployed AgentPassport contract
- filters agents by connected wallet
- fetches wallet activity from Ritual Explorer through the `/api/explorer-wallet` endpoint
- lets a connected wallet register agents, add capabilities, write heartbeats, and submit attestations
- generates a shareable passport card for the selected agent

## Local setup

```bash
npm install
npm run build
npm run dev
```

To deploy your own registry:

```bash
cp .env.example .env
npm run deploy
```

To seed an agent after deployment:

```bash
npm run seed
```

## Notes

This project treats agent identity as an operational primitive. The contract does not try to decide whether an agent is good. It records evidence that other people and systems can evaluate: capabilities, heartbeats, operator changes, and attestations.
