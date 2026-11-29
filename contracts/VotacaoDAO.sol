// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/**
 * @title  VotacaoDAO — Sistema de votação on-chain "AcadVote"
 * @author Projeto Final — Implantação de Tecnologia Blockchain (UniSales)
 * @notice Permite criar eleições com janela de tempo, cadastrar eleitores (whitelist por
 *         endereço, sem dados pessoais on-chain), registrar votos únicos e apurar o resultado
 *         de forma pública e auditável.
 * @dev    Papéis (AccessControl):
 *         - DEFAULT_ADMIN_ROLE: Conselho (multisig Safe). Concede/revoga papéis e pausa o contrato.
 *         - ORGANIZER_ROLE:     Comissão Eleitoral. Cria eleições, cadastra eleitores, cancela.
 *         - PAUSER_ROLE:        Pausa/despausa em emergência (também do Conselho).
 *         Não há chamadas externas a outros contratos nem transferência de ETH: o vetor de
 *         reentrancy não existe; ainda assim o padrão Checks-Effects-Interactions é seguido.
 *         O contrato NÃO é upgradeable de propósito: regras de uma eleição não podem mudar
 *         depois de publicadas (imutabilidade = confiança no resultado).
 */
contract VotacaoDAO is AccessControl, Pausable {
    // ─────────────────────────────── Papéis ───────────────────────────────
    bytes32 public constant ORGANIZER_ROLE = keccak256("ORGANIZER_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    // ─────────────────────────────── Limites ──────────────────────────────
    /// @notice Máximo de candidatos por eleição (limita o custo do loop de apuração).
    uint8 public constant MAX_CANDIDATES = 20;
    /// @notice Máximo de eleitores cadastrados por chamada (evita estourar o block gas limit).
    uint16 public constant MAX_BATCH = 200;

    // ─────────────────────────────── Tipos ────────────────────────────────
    enum Status {
        Criada,     // 0 — criada; votos só dentro de [inicio, fim]
        Encerrada,  // 1 — apurada; resultado imutável
        Cancelada   // 2 — cancelada pela comissão antes do início
    }

    /**
     * @dev Struct empacotado: inicio(8) + fim(8) + totalVotos(4) + numCandidatos(1) + status(1)
     *      + vencedor(1) + empate(1) = 24 bytes → 1 slot de storage. `titulo` ocupa slot próprio.
     */
    struct Eleicao {
        uint64 inicio;         // timestamp de abertura
        uint64 fim;            // timestamp de encerramento
        uint32 totalVotos;     // votos computados
        uint8 numCandidatos;   // quantidade de candidatos
        Status status;         // estado do ciclo de vida
        uint8 vencedor;        // id do candidato vencedor (válido após apuração)
        bool empate;           // true se houve empate no 1º lugar
        string titulo;         // título público da eleição
    }

    struct Candidato {
        string nome;           // nome público do candidato/chapa (dado tornado público por escolha do titular)
        uint32 votos;          // contagem de votos
    }

    // ─────────────────────────────── Storage ──────────────────────────────
    /// @notice Total de eleições criadas (o id da próxima eleição é `totalEleicoes`).
    uint256 public totalEleicoes;

    mapping(uint256 => Eleicao) private _eleicoes;
    mapping(uint256 => mapping(uint8 => Candidato)) private _candidatos;
    /// @notice eleicaoId => eleitor => está habilitado?
    mapping(uint256 => mapping(address => bool)) public eleitorHabilitado;
    /// @notice eleicaoId => eleitor => já votou?
    mapping(uint256 => mapping(address => bool)) public jaVotou;

    // ─────────────────────────────── Eventos ──────────────────────────────
    event EleicaoCriada(uint256 indexed eleicaoId, string titulo, uint64 inicio, uint64 fim, uint8 numCandidatos);
    event EleitoresCadastrados(uint256 indexed eleicaoId, uint256 quantidade);
    event EleitorRemovido(uint256 indexed eleicaoId, address indexed eleitor);
    event VotoRegistrado(uint256 indexed eleicaoId, address indexed eleitor, uint8 indexed candidatoId);
    event EleicaoEncerrada(uint256 indexed eleicaoId, uint8 vencedor, uint32 votosVencedor, uint32 totalVotos, bool empate);
    event EleicaoCancelada(uint256 indexed eleicaoId, string motivo);

    // ─────────────────────────────── Erros ────────────────────────────────
    error EleicaoInexistente(uint256 eleicaoId);
    error JanelaInvalida(uint64 inicio, uint64 fim);
    error QuantidadeCandidatosInvalida(uint256 quantidade);
    error LoteInvalido(uint256 quantidade);
    error EnderecoZero();
    error StatusInvalido(Status atual);
    error ForaDaJanelaDeVotacao(uint64 agora, uint64 inicio, uint64 fim);
    error EleicaoJaIniciada();
    error VotacaoAindaAberta(uint64 fim);
    error EleitorNaoHabilitado(address eleitor);
    error VotoDuplicado(address eleitor);
    error CandidatoInvalido(uint8 candidatoId);
    error TituloVazio();

    // ─────────────────────────────── Modifiers ────────────────────────────
    /// @dev Reverte se a eleição não existir.
    modifier eleicaoExiste(uint256 eleicaoId) {
        if (eleicaoId >= totalEleicoes) revert EleicaoInexistente(eleicaoId);
        _;
    }

    /**
     * @param conselho Endereço que receberá DEFAULT_ADMIN_ROLE e PAUSER_ROLE.
     *                 Em produção/demonstração de governança: endereço de um Safe multisig.
     * @param comissao Endereço inicial com ORGANIZER_ROLE (Comissão Eleitoral).
     */
    constructor(address conselho, address comissao) {
        if (conselho == address(0) || comissao == address(0)) revert EnderecoZero();
        _grantRole(DEFAULT_ADMIN_ROLE, conselho);
        _grantRole(PAUSER_ROLE, conselho);
        _grantRole(ORGANIZER_ROLE, comissao);
    }

    // ═══════════════════════ FUNÇÃO CENTRAL 1 — criarEleicao ═══════════════════════
    /**
     * @notice Cria uma nova eleição com janela de votação e lista de candidatos.
     * @dev    Apenas ORGANIZER_ROLE. `inicio` deve ser >= agora e `fim` > `inicio`.
     * @param titulo      Título público da eleição.
     * @param inicio      Timestamp (s) de abertura.
     * @param fim         Timestamp (s) de encerramento.
     * @param candidatos  Nomes dos candidatos/chapas (2..MAX_CANDIDATES).
     * @return eleicaoId  Identificador sequencial da eleição criada.
     */
    function criarEleicao(
        string calldata titulo,
        uint64 inicio,
        uint64 fim,
        string[] calldata candidatos
    ) external onlyRole(ORGANIZER_ROLE) whenNotPaused returns (uint256 eleicaoId) {
        // Checks
        if (bytes(titulo).length == 0) revert TituloVazio();
        if (inicio < block.timestamp || fim <= inicio) revert JanelaInvalida(inicio, fim);
        uint256 n = candidatos.length;
        if (n < 2 || n > MAX_CANDIDATES) revert QuantidadeCandidatosInvalida(n);

        // Effects
        eleicaoId = totalEleicoes++;
        Eleicao storage e = _eleicoes[eleicaoId];
        e.titulo = titulo;
        e.inicio = inicio;
        e.fim = fim;
        e.numCandidatos = uint8(n);
        // status = Criada (valor default 0)

        for (uint8 i = 0; i < n; ) {
            if (bytes(candidatos[i]).length == 0) revert CandidatoInvalido(i);
            _candidatos[eleicaoId][i].nome = candidatos[i];
            unchecked { ++i; } // seguro: i < n <= 20
        }

        emit EleicaoCriada(eleicaoId, titulo, inicio, fim, uint8(n));
    }

    /**
     * @notice Cadastra eleitores aptos (whitelist) para uma eleição.
     * @dev    Apenas ORGANIZER_ROLE e somente antes do início da votação (regras não mudam
     *         durante o pleito). Endereços já habilitados são ignorados (idempotente).
     *         Nenhum dado pessoal vai on-chain: o vínculo endereço↔pessoa fica off-chain
     *         sob controle da Comissão (LGPD).
     * @param eleicaoId Id da eleição.
     * @param eleitores Lista de endereços (1..MAX_BATCH).
     */
    function cadastrarEleitores(uint256 eleicaoId, address[] calldata eleitores)
        external
        onlyRole(ORGANIZER_ROLE)
        whenNotPaused
        eleicaoExiste(eleicaoId)
    {
        Eleicao storage e = _eleicoes[eleicaoId];
        if (e.status != Status.Criada) revert StatusInvalido(e.status);
        if (block.timestamp >= e.inicio) revert EleicaoJaIniciada();
        uint256 n = eleitores.length;
        if (n == 0 || n > MAX_BATCH) revert LoteInvalido(n);

        uint256 novos;
        for (uint256 i = 0; i < n; ) {
            address eleitor = eleitores[i];
            if (eleitor == address(0)) revert EnderecoZero();
            if (!eleitorHabilitado[eleicaoId][eleitor]) {
                eleitorHabilitado[eleicaoId][eleitor] = true;
                unchecked { ++novos; }
            }
            unchecked { ++i; }
        }
        emit EleitoresCadastrados(eleicaoId, novos);
    }

    /**
     * @notice Remove um eleitor da whitelist (ex.: matrícula trancada), antes do início.
     * @param eleicaoId Id da eleição.
     * @param eleitor   Endereço a remover.
     */
    function removerEleitor(uint256 eleicaoId, address eleitor)
        external
        onlyRole(ORGANIZER_ROLE)
        whenNotPaused
        eleicaoExiste(eleicaoId)
    {
        Eleicao storage e = _eleicoes[eleicaoId];
        if (e.status != Status.Criada) revert StatusInvalido(e.status);
        if (block.timestamp >= e.inicio) revert EleicaoJaIniciada();
        if (!eleitorHabilitado[eleicaoId][eleitor]) revert EleitorNaoHabilitado(eleitor);
        eleitorHabilitado[eleicaoId][eleitor] = false;
        emit EleitorRemovido(eleicaoId, eleitor);
    }

    // ═══════════════════════ FUNÇÃO CENTRAL 2 — votar ═══════════════════════
    /**
     * @notice Registra o voto do remetente em um candidato.
     * @dev    Regras: eleição em status Criada, dentro da janela, eleitor habilitado,
     *         1 voto por endereço. Checks → Effects; não há Interactions externas.
     * @param eleicaoId   Id da eleição.
     * @param candidatoId Id do candidato (0..numCandidatos-1).
     */
    function votar(uint256 eleicaoId, uint8 candidatoId) external whenNotPaused eleicaoExiste(eleicaoId) {
        Eleicao storage e = _eleicoes[eleicaoId];

        // Checks
        if (e.status != Status.Criada) revert StatusInvalido(e.status);
        uint64 agora = uint64(block.timestamp);
        if (agora < e.inicio || agora > e.fim) revert ForaDaJanelaDeVotacao(agora, e.inicio, e.fim);
        if (!eleitorHabilitado[eleicaoId][msg.sender]) revert EleitorNaoHabilitado(msg.sender);
        if (jaVotou[eleicaoId][msg.sender]) revert VotoDuplicado(msg.sender);
        if (candidatoId >= e.numCandidatos) revert CandidatoInvalido(candidatoId);

        // Effects
        jaVotou[eleicaoId][msg.sender] = true;
        unchecked {
            // seguro: limitado pelo número de eleitores (<< 2^32)
            _candidatos[eleicaoId][candidatoId].votos += 1;
            e.totalVotos += 1;
        }

        emit VotoRegistrado(eleicaoId, msg.sender, candidatoId);
    }

    // ═══════════════════════ FUNÇÃO CENTRAL 3 — encerrarEleicao ═══════════════════════
    /**
     * @notice Apura e encerra a eleição após o fim da janela.
     * @dev    Permissionless de propósito: qualquer pessoa pode disparar a apuração depois de
     *         `fim`, eliminando dependência (e poder de veto) da comissão. Loop limitado a
     *         MAX_CANDIDATES. Em empate no 1º lugar, `empate = true` e `vencedor` = menor id
     *         empatado — a regra de desempate é definida off-chain no regimento.
     * @param eleicaoId Id da eleição.
     */
    function encerrarEleicao(uint256 eleicaoId) external whenNotPaused eleicaoExiste(eleicaoId) {
        Eleicao storage e = _eleicoes[eleicaoId];
        if (e.status != Status.Criada) revert StatusInvalido(e.status);
        if (block.timestamp <= e.fim) revert VotacaoAindaAberta(e.fim);

        uint8 vencedor;
        uint32 maior;
        bool empate;
        uint8 n = e.numCandidatos;
        for (uint8 i = 0; i < n; ) {
            uint32 v = _candidatos[eleicaoId][i].votos;
            if (v > maior) {
                maior = v;
                vencedor = i;
                empate = false;
            } else if (v == maior && i != 0) {
                empate = true;
            }
            unchecked { ++i; }
        }

        e.status = Status.Encerrada;
        e.vencedor = vencedor;
        e.empate = empate;

        emit EleicaoEncerrada(eleicaoId, vencedor, maior, e.totalVotos, empate);
    }

    /**
     * @notice Cancela uma eleição antes do início (ex.: erro de cadastro).
     * @param eleicaoId Id da eleição.
     * @param motivo    Justificativa pública (fica no log do evento).
     */
    function cancelarEleicao(uint256 eleicaoId, string calldata motivo)
        external
        onlyRole(ORGANIZER_ROLE)
        eleicaoExiste(eleicaoId)
    {
        Eleicao storage e = _eleicoes[eleicaoId];
        if (e.status != Status.Criada) revert StatusInvalido(e.status);
        if (block.timestamp >= e.inicio) revert EleicaoJaIniciada();
        e.status = Status.Cancelada;
        emit EleicaoCancelada(eleicaoId, motivo);
    }

    // ─────────────────────────────── Emergência ───────────────────────────
    /// @notice Pausa votos, criação e apuração (circuit breaker). Apenas PAUSER_ROLE.
    function pausar() external onlyRole(PAUSER_ROLE) { _pause(); }

    /// @notice Retoma a operação. Apenas PAUSER_ROLE.
    function despausar() external onlyRole(PAUSER_ROLE) { _unpause(); }

    // ─────────────────────────────── Consultas ────────────────────────────
    /**
     * @notice Retorna os metadados de uma eleição.
     */
    function obterEleicao(uint256 eleicaoId)
        external
        view
        eleicaoExiste(eleicaoId)
        returns (
            string memory titulo,
            uint64 inicio,
            uint64 fim,
            uint32 totalVotos,
            uint8 numCandidatos,
            Status status,
            uint8 vencedor,
            bool empate
        )
    {
        Eleicao storage e = _eleicoes[eleicaoId];
        return (e.titulo, e.inicio, e.fim, e.totalVotos, e.numCandidatos, e.status, e.vencedor, e.empate);
    }

    /**
     * @notice Retorna nome e votos de um candidato.
     */
    function obterCandidato(uint256 eleicaoId, uint8 candidatoId)
        external
        view
        eleicaoExiste(eleicaoId)
        returns (string memory nome, uint32 votos)
    {
        if (candidatoId >= _eleicoes[eleicaoId].numCandidatos) revert CandidatoInvalido(candidatoId);
        Candidato storage c = _candidatos[eleicaoId][candidatoId];
        return (c.nome, c.votos);
    }

    /**
     * @notice Retorna o placar completo (nomes e votos) — útil para o front-end.
     */
    function obterResultado(uint256 eleicaoId)
        external
        view
        eleicaoExiste(eleicaoId)
        returns (string[] memory nomes, uint32[] memory votos)
    {
        uint8 n = _eleicoes[eleicaoId].numCandidatos;
        nomes = new string[](n);
        votos = new uint32[](n);
        for (uint8 i = 0; i < n; ) {
            Candidato storage c = _candidatos[eleicaoId][i];
            nomes[i] = c.nome;
            votos[i] = c.votos;
            unchecked { ++i; }
        }
    }
}
