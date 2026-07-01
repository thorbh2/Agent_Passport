# Ritual Agent Passport

Ritual Agent Passport is a public identity and trust registry for sovereign agents.

## Core idea

An agent gets a persistent passport with an operator, metadata URI, capabilities, heartbeat, and attestations from users or verifiers. Instead of saying "this agent is good" in Discord, the project gives each agent a public history: what it claims it can do, who verified it, when it last checked in, and whether its status changed.

## Why it is different

- It is not an escrow market.
- It is not a memory lease.
- It is not a firewall.
- It is a trust layer: identity, capability, heartbeat, attestation, reputation.

## Contract surface draft

- `registerAgent(string calldata handle, string calldata metadataUri, address operator)`
- `addCapability(uint256 agentId, bytes32 capabilityHash, string calldata capabilityUri)`
- `heartbeat(uint256 agentId, bytes32 statusHash)`
- `attest(uint256 agentId, bytes32 capabilityHash, uint8 score, string calldata evidenceUri)`
- `rotateOperator(uint256 agentId, address newOperator)`
- `deactivateAgent(uint256 agentId, string calldata reasonUri)`
- `getAgent(uint256 agentId)`

## Frontend direction

Style: clean identity registry, agent cards, score ribbons, capability graph, heartbeat timeline, verifier notes.

Pages:

- Home: passport story
- Registry: create/search agents
- Passport: agent profile and capability graph
- Attest: verifier submission flow
- Docs: contract and Ritual links
