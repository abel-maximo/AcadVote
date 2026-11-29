const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

describe("VotacaoDAO", function () {
  const HORA = 3600;

  async function deployFixture() {
    const [conselho, comissao, e1, e2, e3, intruso] = await ethers.getSigners();
    const Votacao = await ethers.getContractFactory("VotacaoDAO");
    const votacao = await Votacao.deploy(conselho.address, comissao.address);

    const agora = await time.latest();
    const inicio = agora + HORA;
    const fim = inicio + 24 * HORA;

    await votacao
      .connect(comissao)
      .criarEleicao("Eleicao CA 2026", inicio, fim, ["Chapa Azul", "Chapa Verde", "Chapa Branca"]);
    await votacao.connect(comissao).cadastrarEleitores(0, [e1.address, e2.address, e3.address]);

    return { votacao, conselho, comissao, e1, e2, e3, intruso, inicio, fim };
  }

  describe("Implantação e papéis", function () {
    it("atribui os papéis ao conselho e à comissão", async function () {
      const { votacao, conselho, comissao } = await loadFixture(deployFixture);
      expect(await votacao.hasRole(await votacao.DEFAULT_ADMIN_ROLE(), conselho.address)).to.be.true;
      expect(await votacao.hasRole(await votacao.PAUSER_ROLE(), conselho.address)).to.be.true;
      expect(await votacao.hasRole(await votacao.ORGANIZER_ROLE(), comissao.address)).to.be.true;
    });

    it("rejeita endereço zero no construtor", async function () {
      const Votacao = await ethers.getContractFactory("VotacaoDAO");
      const [a] = await ethers.getSigners();
      await expect(Votacao.deploy(ethers.ZeroAddress, a.address)).to.be.revertedWithCustomError(
        Votacao,
        "EnderecoZero"
      );
    });
  });

  describe("criarEleicao (função central 1)", function () {
    it("cria eleição e emite EleicaoCriada", async function () {
      const { votacao, comissao } = await loadFixture(deployFixture);
      const inicio = (await time.latest()) + HORA;
      await expect(votacao.connect(comissao).criarEleicao("Outra", inicio, inicio + HORA, ["A", "B"]))
        .to.emit(votacao, "EleicaoCriada")
        .withArgs(1, "Outra", inicio, inicio + HORA, 2);
      expect(await votacao.totalEleicoes()).to.equal(2);
      const [nome] = await votacao.obterCandidato(1, 1);
      expect(nome).to.equal("B");
    });

    it("bloqueia quem não tem ORGANIZER_ROLE", async function () {
      const { votacao, intruso } = await loadFixture(deployFixture);
      const inicio = (await time.latest()) + HORA;
      await expect(votacao.connect(intruso).criarEleicao("X", inicio, inicio + HORA, ["A", "B"]))
        .to.be.revertedWithCustomError(votacao, "AccessControlUnauthorizedAccount")
        .withArgs(intruso.address, await votacao.ORGANIZER_ROLE());
    });

    it("valida janela, título e número de candidatos", async function () {
      const { votacao, comissao } = await loadFixture(deployFixture);
      const agora = await time.latest();
      const c = votacao.connect(comissao);
      await expect(c.criarEleicao("X", agora - 10, agora + HORA, ["A", "B"])).to.be.revertedWithCustomError(
        votacao,
        "JanelaInvalida"
      );
      await expect(c.criarEleicao("X", agora + HORA, agora + HORA, ["A", "B"])).to.be.revertedWithCustomError(
        votacao,
        "JanelaInvalida"
      );
      await expect(c.criarEleicao("", agora + HORA, agora + 2 * HORA, ["A", "B"])).to.be.revertedWithCustomError(
        votacao,
        "TituloVazio"
      );
      await expect(c.criarEleicao("X", agora + HORA, agora + 2 * HORA, ["A"])).to.be.revertedWithCustomError(
        votacao,
        "QuantidadeCandidatosInvalida"
      );
      const muitos = Array.from({ length: 21 }, (_, i) => `C${i}`);
      await expect(c.criarEleicao("X", agora + HORA, agora + 2 * HORA, muitos)).to.be.revertedWithCustomError(
        votacao,
        "QuantidadeCandidatosInvalida"
      );
      await expect(c.criarEleicao("X", agora + HORA, agora + 2 * HORA, ["A", ""])).to.be.revertedWithCustomError(
        votacao,
        "CandidatoInvalido"
      );
    });
  });

  describe("cadastrarEleitores / removerEleitor", function () {
    it("é idempotente e emite a quantidade de novos eleitores", async function () {
      const { votacao, comissao, e1, intruso } = await loadFixture(deployFixture);
      await expect(votacao.connect(comissao).cadastrarEleitores(0, [e1.address, intruso.address]))
        .to.emit(votacao, "EleitoresCadastrados")
        .withArgs(0, 1);
    });

    it("rejeita lote vazio, endereço zero e cadastro após o início", async function () {
      const { votacao, comissao, e1, inicio } = await loadFixture(deployFixture);
      const c = votacao.connect(comissao);
      await expect(c.cadastrarEleitores(0, [])).to.be.revertedWithCustomError(votacao, "LoteInvalido");
      await expect(c.cadastrarEleitores(0, [ethers.ZeroAddress])).to.be.revertedWithCustomError(
        votacao,
        "EnderecoZero"
      );
      await expect(c.cadastrarEleitores(9, [e1.address])).to.be.revertedWithCustomError(
        votacao,
        "EleicaoInexistente"
      );
      await time.increaseTo(inicio);
      await expect(c.cadastrarEleitores(0, [e1.address])).to.be.revertedWithCustomError(
        votacao,
        "EleicaoJaIniciada"
      );
    });

    it("remove eleitor antes do início", async function () {
      const { votacao, comissao, e3, intruso } = await loadFixture(deployFixture);
      await expect(votacao.connect(comissao).removerEleitor(0, e3.address))
        .to.emit(votacao, "EleitorRemovido")
        .withArgs(0, e3.address);
      expect(await votacao.eleitorHabilitado(0, e3.address)).to.be.false;
      await expect(votacao.connect(comissao).removerEleitor(0, intruso.address)).to.be.revertedWithCustomError(
        votacao,
        "EleitorNaoHabilitado"
      );
    });
  });

  describe("votar (função central 2)", function () {
    it("registra voto, atualiza contagem e emite VotoRegistrado", async function () {
      const { votacao, e1, inicio } = await loadFixture(deployFixture);
      await time.increaseTo(inicio);
      await expect(votacao.connect(e1).votar(0, 1))
        .to.emit(votacao, "VotoRegistrado")
        .withArgs(0, e1.address, 1);
      expect(await votacao.jaVotou(0, e1.address)).to.be.true;
      const [, votos] = await votacao.obterCandidato(0, 1);
      expect(votos).to.equal(1);
    });

    it("impede voto duplicado", async function () {
      const { votacao, e1, inicio } = await loadFixture(deployFixture);
      await time.increaseTo(inicio);
      await votacao.connect(e1).votar(0, 0);
      await expect(votacao.connect(e1).votar(0, 1))
        .to.be.revertedWithCustomError(votacao, "VotoDuplicado")
        .withArgs(e1.address);
    });

    it("impede eleitor não habilitado", async function () {
      const { votacao, intruso, inicio } = await loadFixture(deployFixture);
      await time.increaseTo(inicio);
      await expect(votacao.connect(intruso).votar(0, 0))
        .to.be.revertedWithCustomError(votacao, "EleitorNaoHabilitado")
        .withArgs(intruso.address);
    });

    it("impede voto fora da janela", async function () {
      const { votacao, e1, fim } = await loadFixture(deployFixture);
      await expect(votacao.connect(e1).votar(0, 0)).to.be.revertedWithCustomError(
        votacao,
        "ForaDaJanelaDeVotacao"
      );
      await time.increaseTo(fim + 1);
      await expect(votacao.connect(e1).votar(0, 0)).to.be.revertedWithCustomError(
        votacao,
        "ForaDaJanelaDeVotacao"
      );
    });

    it("impede candidato inexistente", async function () {
      const { votacao, e1, inicio } = await loadFixture(deployFixture);
      await time.increaseTo(inicio);
      await expect(votacao.connect(e1).votar(0, 3)).to.be.revertedWithCustomError(votacao, "CandidatoInvalido");
    });

    it("bloqueia votos quando pausado e retoma após despausar", async function () {
      const { votacao, conselho, e1, intruso, inicio } = await loadFixture(deployFixture);
      await expect(votacao.connect(intruso).pausar()).to.be.revertedWithCustomError(
        votacao,
        "AccessControlUnauthorizedAccount"
      );
      await votacao.connect(conselho).pausar();
      await time.increaseTo(inicio);
      await expect(votacao.connect(e1).votar(0, 0)).to.be.revertedWithCustomError(votacao, "EnforcedPause");
      await votacao.connect(conselho).despausar();
      await expect(votacao.connect(e1).votar(0, 0)).to.emit(votacao, "VotoRegistrado");
    });
  });

  describe("encerrarEleicao (função central 3) e consultas", function () {
    it("não permite encerrar antes do fim", async function () {
      const { votacao, inicio } = await loadFixture(deployFixture);
      await time.increaseTo(inicio);
      await expect(votacao.encerrarEleicao(0)).to.be.revertedWithCustomError(votacao, "VotacaoAindaAberta");
    });

    it("apura vencedor (qualquer conta pode encerrar) e congela o resultado", async function () {
      const { votacao, e1, e2, e3, intruso, inicio, fim } = await loadFixture(deployFixture);
      await time.increaseTo(inicio);
      await votacao.connect(e1).votar(0, 2);
      await votacao.connect(e2).votar(0, 2);
      await votacao.connect(e3).votar(0, 0);
      await time.increaseTo(fim + 1);

      await expect(votacao.connect(intruso).encerrarEleicao(0))
        .to.emit(votacao, "EleicaoEncerrada")
        .withArgs(0, 2, 2, 3, false);

      const info = await votacao.obterEleicao(0);
      expect(info.status).to.equal(1);
      expect(info.vencedor).to.equal(2);
      expect(info.totalVotos).to.equal(3);

      const [nomes, votos] = await votacao.obterResultado(0);
      expect(nomes).to.deep.equal(["Chapa Azul", "Chapa Verde", "Chapa Branca"]);
      expect(votos.map(Number)).to.deep.equal([1, 0, 2]);

      await expect(votacao.encerrarEleicao(0)).to.be.revertedWithCustomError(votacao, "StatusInvalido");
    });

    it("sinaliza empate no primeiro lugar", async function () {
      const { votacao, e1, e2, inicio, fim } = await loadFixture(deployFixture);
      await time.increaseTo(inicio);
      await votacao.connect(e1).votar(0, 0);
      await votacao.connect(e2).votar(0, 1);
      await time.increaseTo(fim + 1);
      await expect(votacao.encerrarEleicao(0)).to.emit(votacao, "EleicaoEncerrada").withArgs(0, 0, 1, 2, true);
    });
  });

  describe("cancelarEleicao", function () {
    it("cancela antes do início e bloqueia operações posteriores", async function () {
      const { votacao, comissao, e1, inicio } = await loadFixture(deployFixture);
      await expect(votacao.connect(comissao).cancelarEleicao(0, "Erro no edital"))
        .to.emit(votacao, "EleicaoCancelada")
        .withArgs(0, "Erro no edital");
      await time.increaseTo(inicio);
      await expect(votacao.connect(e1).votar(0, 0)).to.be.revertedWithCustomError(votacao, "StatusInvalido");
    });

    it("não cancela após o início", async function () {
      const { votacao, comissao, inicio } = await loadFixture(deployFixture);
      await time.increaseTo(inicio);
      await expect(votacao.connect(comissao).cancelarEleicao(0, "x")).to.be.revertedWithCustomError(
        votacao,
        "EleicaoJaIniciada"
      );
    });
  });
});
