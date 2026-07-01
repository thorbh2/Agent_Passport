import "dotenv/config";
import fs from "node:fs/promises";
import { ethers } from "ethers";

const rpcUrl = process.env.RITUAL_RPC_URL;
const privateKey = process.env.DEPLOYER_PRIVATE_KEY;

if (!rpcUrl) throw new Error("Missing RITUAL_RPC_URL in .env");
if (!privateKey || !/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
  throw new Error("Missing DEPLOYER_PRIVATE_KEY in .env. It must be 0x + 64 hex chars.");
}

const artifact = JSON.parse(await fs.readFile("artifacts/AgentPassport.json", "utf8"));
const provider = new ethers.JsonRpcProvider(rpcUrl, Number(process.env.RITUAL_CHAIN_ID || 1979));
const wallet = new ethers.Wallet(privateKey, provider);
const balance = await provider.getBalance(wallet.address);

console.log(`Deployer: ${wallet.address}`);
console.log(`Balance: ${ethers.formatEther(balance)} RITUAL`);

const owner = process.env.REGISTRY_OWNER || wallet.address;
const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);
const contract = await factory.deploy(owner);
const deploymentTx = contract.deploymentTransaction();
console.log(`Deploy tx: ${deploymentTx?.hash}`);
await contract.waitForDeployment();
const address = await contract.getAddress();
const receipt = deploymentTx ? await provider.getTransactionReceipt(deploymentTx.hash) : null;

console.log(`AgentPassport: ${address}`);
console.log(`Gas used: ${receipt?.gasUsed?.toString() ?? "unknown"}`);

await fs.writeFile(
  "deploy-agent-passport.json",
  JSON.stringify(
    {
      contract: "AgentPassport",
      address,
      deployTx: deploymentTx?.hash,
      deployer: wallet.address,
      gasUsed: receipt?.gasUsed?.toString(),
      chainId: Number(process.env.RITUAL_CHAIN_ID || 1979)
    },
    null,
    2
  )
);
