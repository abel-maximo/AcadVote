const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const { ethers, network } = hre;
  if (network.name === "mainnet") throw new Error("Deploy em mainnet não permitido.");

  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("PRIVATE_KEY ausente ou inválida no .env.");

  const conselho = process.env.CONSELHO_ADDRESS || deployer.address;
  const comissao = process.env.COMISSAO_ADDRESS || deployer.address;

  console.log(`Rede: ${network.name} | Deployer: ${deployer.address}`);
  console.log(`Saldo: ${ethers.formatEther(await ethers.provider.getBalance(deployer.address))} ETH`);

  const votacao = await (await ethers.getContractFactory("VotacaoDAO")).deploy(conselho, comissao);
  const tx = votacao.deploymentTransaction();
  console.log(`Tx de deploy: ${tx.hash}`);
  await votacao.waitForDeployment();
  const address = await votacao.getAddress();

  const receipt = await tx.wait(network.name === "sepolia" ? 5 : 1);
  const price = receipt.gasPrice ?? tx.gasPrice;
  console.log(`VotacaoDAO: ${address}`);
  console.log(`Gas usado: ${receipt.gasUsed} | custo: ${ethers.formatEther(receipt.gasUsed * price)} ETH`);

  const dir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${network.name}.json`),
    JSON.stringify(
      {
        network: network.name,
        chainId: Number((await ethers.provider.getNetwork()).chainId),
        address,
        deployTx: tx.hash,
        block: receipt.blockNumber,
        gasUsed: receipt.gasUsed.toString(),
        gasPriceGwei: ethers.formatUnits(price, "gwei"),
        constructorArgs: [conselho, comissao],
        timestamp: new Date().toISOString(),
      },
      null,
      2
    )
  );

  if (network.name === "sepolia" && process.env.ETHERSCAN_API_KEY) {
    try {
      await hre.run("verify:verify", { address, constructorArguments: [conselho, comissao] });
    } catch (e) {
      console.warn(`Verificação falhou: ${e.message}`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
