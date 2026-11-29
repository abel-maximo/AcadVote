const { ethers, network } = require("hardhat");

async function main() {
  const addr = process.env.VOTACAO_ADDRESS;
  if (!addr) throw new Error("Defina VOTACAO_ADDRESS no .env");
  const votacao = await ethers.getContractAt("VotacaoDAO", addr);
  const [signer] = await ethers.getSigners();
  const id = BigInt(process.env.ELEICAO_ID || "0");
  const acao = process.env.ACAO || "status";
  const explorer = network.name === "sepolia" ? "https://sepolia.etherscan.io/tx/" : "";

  const enviar = async (txPromise) => {
    const tx = await txPromise;
    console.log(`Tx: ${explorer}${tx.hash}`);
    const r = await tx.wait();
    console.log(`Bloco ${r.blockNumber} | gasUsed ${r.gasUsed}`);
  };

  if (acao === "criar") {
    const bloco = await ethers.provider.getBlock("latest");
    const inicio = bloco.timestamp + 60 * Number(process.env.INICIO_EM_MIN || 5);
    const fim = inicio + 60 * Number(process.env.DURACAO_MIN || 15);
    console.log(`Início: ${new Date(inicio * 1000).toLocaleString()} | Fim: ${new Date(fim * 1000).toLocaleString()}`);
    await enviar(
      votacao.criarEleicao("Eleicao Centro Academico 2026", inicio, fim, ["Chapa Azul", "Chapa Verde", "Chapa Branca"])
    );
    console.log(`Eleição criada com id ${(await votacao.totalEleicoes()) - 1n}`);
    return;
  }
  if (acao === "cadastrar") {
    const lista = (process.env.ELEITORES || signer.address).split(",").map((s) => s.trim());
    await enviar(votacao.cadastrarEleitores(id, lista));
  } else if (acao === "votar") {
    await enviar(votacao.votar(id, Number(process.env.CANDIDATO || "0")));
  } else if (acao === "encerrar") {
    await enviar(votacao.encerrarEleicao(id));
  }

  const e = await votacao.obterEleicao(id);
  const [nomes, votos] = await votacao.obterResultado(id);
  console.log(`\n[${e.titulo}] status=${["Criada", "Encerrada", "Cancelada"][Number(e.status)]} totalVotos=${e.totalVotos}`);
  nomes.forEach((n, i) => console.log(`  #${i} ${n}: ${votos[i]} voto(s)`));
  if (Number(e.status) === 1)
    console.log(`Vencedor: #${e.vencedor} ${nomes[Number(e.vencedor)]}${e.empate ? " (EMPATE)" : ""}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
