# Relatório Técnico de Implantação — AcadVote

## 1. Implantação

| Item | Valor |
| Rede | Ethereum Sepolia (chainId 11155111) |
| Contrato | `VotacaoDAO` |
| Endereço | `0xaaEBF4596803dD656137B48B426899f7761521D5` |
| Explorer | https://sepolia.etherscan.io/address/0xaaEBF4596803dD656137B48B426899f7761521D5#code |
| Transação de deploy | `0x7d1e529ebf55ea24ea998c550323b9a464ed6a22d5ca577a40b40a0e11e9ff80` |
| Bloco | 12238190 |
| Código verificado | Sim (Etherscan) |
| Compilador | solc 0.8.28, otimizador ativo (200 runs), EVM cancun |
| Bibliotecas | OpenZeppelin Contracts 5.6.1 (`AccessControl`, `Pausable`) |

## 2. Decisões de arquitetura

| Decisão | Justificativa |
| Um contrato para várias eleições | Endereço único para auditoria; deploy realizado uma vez |
| Controle de acesso por papéis (`AccessControl`) | Separa administração do contrato e organização das eleições |
| Lista de eleitores por endereço | Garante um voto por endereço e evita votos transferíveis |
| Regras fixas após o início da votação | Impede alterações durante o pleito |
| Apuração aberta a qualquer conta após o prazo | Elimina dependência da Comissão para divulgar o resultado |
| Contrato não atualizável | Impede a troca da lógica após a publicação |
| Pausa de emergência (`Pausable`) | Permite interromper o sistema em caso de incidente |
| Erros customizados e eventos | Reduzem custo de gas e formam a trilha de auditoria |

*Segurança.* O contrato não realiza chamadas externas nem transfere ETH, eliminando o risco de reentrância. Os laços são limitados (20 candidatos; 200 endereços por cadastro). Todas as funções administrativas exigem papel específico. A verificação de overflow é nativa do Solidity 0.8.

*Testes.* 19 testes unitários (Hardhat e Chai), cobrindo fluxos válidos e todos os erros previstos. Cobertura de 100% das linhas e funções.

## 3. Custos de gas

| Operação | Gas (Hardhat local) | Gas (Sepolia) |
| Deploy | 1.778.912 | 12.308.330 |
| `criarEleicao` | ~142.000 | — |
| `cadastrarEleitores` (por eleitor) | ~23.200 | — |
| `votar` | ~79.000 | — |
| `encerrarEleicao` | ~41.000 | — |

Os valores na Sepolia podem ser consultados nas transações do contrato no Etherscan.

O custo em ETH é dado por `gas utilizado × preço do gas`.

## 4. Modelo de governança

O modelo adotado é híbrido: as decisões são tomadas fora da blockchain, pelos órgãos da associação, e executadas no contrato por meio de papéis.

| Papel | Detentor | Atribuições |
| `DEFAULT_ADMIN_ROLE` | Conselho Diretor (carteira multisig 3 de 5) | Conceder e revogar papéis |
| `PAUSER_ROLE` | Conselho Diretor | Pausar e retomar o sistema |
| `ORGANIZER_ROLE` | Comissão Eleitoral | Criar eleições e cadastrar eleitores antes do início |
| — | Qualquer conta | Apurar a eleição após o prazo |

- *Alteração do contrato:* não prevista. Uma nova versão exige novo deploy aprovado pela associação, mantendo o contrato anterior para auditoria.
- *Tokens de governança:* não utilizados, para preservar a regra de um estudante, um voto.
- *Ponto de atenção:* a pausa pode interromper uma eleição em andamento; por isso exige aprovação do multisig e justificativa pública.
- *Situação da implantação:* os papéis foram atribuídos à carteira do autor para fins de demonstração. Em uso real, seriam transferidos para o multisig do Conselho.

## 5. Aspectos legais e regulatórios

- *Proteção de dados (LGPD):* nenhum dado pessoal é armazenado no contrato. A associação entre endereço e usuário fica sob responsabilidade da Comissão, fora da blockchain, e pode ser eliminada.
- *Criptoativos:* o sistema não emite tokens nem custodia ou negocia ativos, não se enquadrando como prestador de serviços de ativos virtuais.
- *Validade da eleição:* depende de o estatuto da associação reconhecer a votação eletrônica e o registro em blockchain como apuração oficial.