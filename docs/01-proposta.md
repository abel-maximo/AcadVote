# Proposta e Concepção — AcadVote

Implantação de Tecnologia Blockchain, UniSales

## 1. Caso de uso

*Tema.* Sistema de votação para eleições acadêmicas (ex.: Centro Acadêmico), mantido pela associação fictícia AcadVote.

*Descrição.* O ciclo completo da eleição é registrado em um contrato inteligente: criação da eleição, cadastro dos eleitores, registro dos votos e apuração. Todas as operações ficam disponíveis para consulta pública em bloco explorer.

*Público-alvo.*

| Ator | Papel no sistema |
| Eleitores | Estudantes habilitados; votam uma vez por eleição |
| Comissão Eleitoral | Cria eleições e cadastra eleitores |
| Conselho Diretor | Administra permissões do contrato |
| Observadores | Qualquer pessoa; consulta e audita os registros |

*Justificativa.* A eleição envolve partes com interesses distintos (chapas, comissão e eleitores). O uso de blockchain garante que votos registrados não sejam alterados, que as regras permaneçam fixas durante o pleito e que a apuração seja reproduzível por qualquer participante.

*Limitações assumidas.* O voto é pseudônimo, não secreto: a escolha de cada endereço é pública. A correspondência entre endereço e estudante é validada fora da blockchain pela Comissão.

## 2. Comparação entre plataformas

| Critério | Ethereum | Polygon PoS |
| Consenso | Proof of Stake | Proof of Stake |
| Tempo de bloco | 12 s | ~2 s |
| Finalidade | ~13 min | 2–5 s |
| Custo por transação | Maior | Menor |
| Descentralização | Maior | Menor |
| Testnet | Sepolia | Amoy |
| Explorer | Etherscan | Polygonscan |
| Compatibilidade EVM | Nativa | Sim |

*Plataforma escolhida: Ethereum (testnet Sepolia).* Ethereum oferece maior descentralização e o ecossistema de auditoria mais consolidado.

## 3. Modelo de dados

```
VotacaoDAO
 ├── totalEleicoes : uint256
 ├── _eleicoes[eleicaoId] → Eleicao
 │     inicio, fim : uint64
 │     totalVotos  : uint32
 │     numCandidatos, vencedor : uint8
 │     status : Criada | Encerrada | Cancelada
 │     empate : bool
 │     titulo : string
 ├── _candidatos[eleicaoId][candidatoId] → Candidato
 │     nome  : string
 │     votos : uint32
 ├── eleitorHabilitado[eleicaoId][endereco] : bool
 └── jaVotou[eleicaoId][endereco]          : bool
```

```solidity
enum Status { Criada, Encerrada, Cancelada }

struct Eleicao {
    uint64 inicio;
    uint64 fim;
    uint32 totalVotos;
    uint8 numCandidatos;
    Status status;
    uint8 vencedor;
    bool empate;
    string titulo;
}

struct Candidato {
    string nome;
    uint32 votos;
}
```

*Ciclo de vida.* `Criada` → (cadastro de eleitores antes do início) → votação entre `inicio` e `fim` → `Encerrada` após a apuração. A eleição pode ir para `Cancelada` somente antes do início.

*Eventos.* `EleicaoCriada`, `EleitoresCadastrados`, `EleitorRemovido`, `VotoRegistrado`, `EleicaoEncerrada`, `EleicaoCancelada`.
