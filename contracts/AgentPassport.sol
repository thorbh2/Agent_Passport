// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract AgentPassport {
    struct Agent {
        address owner;
        address operator;
        string handle;
        string metadataUri;
        uint8 score;
        uint64 lastHeartbeat;
        bool active;
    }

    struct Capability {
        bytes32 capabilityHash;
        string capabilityUri;
        bool active;
    }

    struct Attestation {
        address attester;
        bytes32 capabilityHash;
        uint8 score;
        string evidenceUri;
        uint64 createdAt;
    }

    address public immutable registryOwner;
    uint256 public nextAgentId = 1;

    mapping(uint256 => Agent) private agents;
    mapping(uint256 => Capability[]) private capabilities;
    mapping(uint256 => Attestation[]) private attestations;

    event AgentRegistered(uint256 indexed agentId, address indexed owner, address indexed operator, string handle, string metadataUri);
    event CapabilityAdded(uint256 indexed agentId, bytes32 indexed capabilityHash, string capabilityUri);
    event Heartbeat(uint256 indexed agentId, address indexed operator, bytes32 statusHash, uint64 timestamp);
    event Attested(uint256 indexed agentId, address indexed attester, bytes32 indexed capabilityHash, uint8 score, string evidenceUri);
    event OperatorRotated(uint256 indexed agentId, address indexed oldOperator, address indexed newOperator);
    event AgentDeactivated(uint256 indexed agentId, string reasonUri);

    error NotAuthorized();
    error InvalidAgent();
    error InvalidInput();

    modifier onlyAgentOwnerOrOperator(uint256 agentId) {
        Agent storage agent = agents[agentId];
        if (agent.owner == address(0)) revert InvalidAgent();
        if (msg.sender != agent.owner && msg.sender != agent.operator) revert NotAuthorized();
        _;
    }

    constructor(address initialRegistryOwner) {
        require(initialRegistryOwner != address(0), "owner=0");
        registryOwner = initialRegistryOwner;
    }

    function registerAgent(
        string calldata handle,
        string calldata metadataUri,
        address operator
    ) external returns (uint256 agentId) {
        if (bytes(handle).length == 0 || bytes(metadataUri).length == 0 || operator == address(0)) revert InvalidInput();

        agentId = nextAgentId++;
        agents[agentId] = Agent({
            owner: msg.sender,
            operator: operator,
            handle: handle,
            metadataUri: metadataUri,
            score: 0,
            lastHeartbeat: uint64(block.timestamp),
            active: true
        });

        emit AgentRegistered(agentId, msg.sender, operator, handle, metadataUri);
    }

    function addCapability(
        uint256 agentId,
        bytes32 capabilityHash,
        string calldata capabilityUri
    ) external onlyAgentOwnerOrOperator(agentId) {
        if (capabilityHash == bytes32(0) || bytes(capabilityUri).length == 0) revert InvalidInput();

        capabilities[agentId].push(Capability({ capabilityHash: capabilityHash, capabilityUri: capabilityUri, active: true }));
        emit CapabilityAdded(agentId, capabilityHash, capabilityUri);
    }

    function heartbeat(uint256 agentId, bytes32 statusHash) external onlyAgentOwnerOrOperator(agentId) {
        if (statusHash == bytes32(0)) revert InvalidInput();
        Agent storage agent = agents[agentId];
        if (!agent.active) revert InvalidAgent();

        agent.lastHeartbeat = uint64(block.timestamp);
        emit Heartbeat(agentId, msg.sender, statusHash, uint64(block.timestamp));
    }

    function attest(
        uint256 agentId,
        bytes32 capabilityHash,
        uint8 score,
        string calldata evidenceUri
    ) external {
        Agent storage agent = agents[agentId];
        if (agent.owner == address(0) || !agent.active) revert InvalidAgent();
        if (capabilityHash == bytes32(0) || score > 100 || bytes(evidenceUri).length == 0) revert InvalidInput();

        uint256 count = attestations[agentId].length;
        agent.score = uint8(((uint256(agent.score) * count) + score) / (count + 1));
        attestations[agentId].push(
            Attestation({
                attester: msg.sender,
                capabilityHash: capabilityHash,
                score: score,
                evidenceUri: evidenceUri,
                createdAt: uint64(block.timestamp)
            })
        );

        emit Attested(agentId, msg.sender, capabilityHash, score, evidenceUri);
    }

    function rotateOperator(uint256 agentId, address newOperator) external {
        Agent storage agent = agents[agentId];
        if (agent.owner == address(0)) revert InvalidAgent();
        if (msg.sender != agent.owner) revert NotAuthorized();
        if (newOperator == address(0)) revert InvalidInput();

        address oldOperator = agent.operator;
        agent.operator = newOperator;
        emit OperatorRotated(agentId, oldOperator, newOperator);
    }

    function deactivateAgent(uint256 agentId, string calldata reasonUri) external {
        Agent storage agent = agents[agentId];
        if (agent.owner == address(0)) revert InvalidAgent();
        if (msg.sender != agent.owner) revert NotAuthorized();

        agent.active = false;
        emit AgentDeactivated(agentId, reasonUri);
    }

    function getAgent(uint256 agentId) external view returns (Agent memory) {
        return agents[agentId];
    }

    function getCapabilities(uint256 agentId) external view returns (Capability[] memory) {
        return capabilities[agentId];
    }

    function getAttestations(uint256 agentId) external view returns (Attestation[] memory) {
        return attestations[agentId];
    }
}
