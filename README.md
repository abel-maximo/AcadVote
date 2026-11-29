# AcadVote — Sistema de Votação em Blockchain

Projeto Final da disciplina Implantação de Tecnologia Blockchain.
Autor: Abel Maximo da Silva

Aplicação descentralizada para eleições acadêmicas. O contrato `VotacaoDAO` permite criar eleições, cadastrar eleitores, registrar votos e apurar resultados na testnet Sepolia.

## Entrega

| Item | Link |
|---|---|
| Contrato verificado | https://sepolia.etherscan.io/address/0xaaEBF4596803dD656137B48B426899f7761521D5#code |
| Endereço | `0xaaEBF4596803dD656137B48B426899f7761521D5` |
| Transação de deploy | https://sepolia.etherscan.io/tx/0x7d1e529ebf55ea24ea998c550323b9a464ed6a22d5ca577a40b40a0e11e9ff80 |
| Proposta | [docs/01-proposta.md](docs/01-proposta.md) |
| Relatório técnico | [docs/02-relatorio-tecnico.md](docs/02-relatorio-tecnico.md) |

## Estrutura

```
contracts/VotacaoDAO.sol   Contrato inteligente
test/VotacaoDAO.test.js    Testes unitários
scripts/deploy.js          Implantação e verificação
scripts/interagir.js       Interação com o contrato
frontend/index.html        Interface web (MetaMask)
deployments/sepolia.json   Dados da implantação
```

## Funções principais

| Função | Permissão | Descrição |
|---|---|---|
| `criarEleicao` | Comissão | Cria eleição com candidatos e período de votação |
| `cadastrarEleitores` | Comissão | Habilita endereços antes do início |
| `votar` | Eleitor habilitado | Registra um voto por endereço dentro do período |
| `encerrarEleicao` | Qualquer conta | Apura o resultado após o término |

## Requisitos

- Node.js 22 ou superior
- Carteira MetaMask na rede Sepolia
- URL RPC da Sepolia e chave de API do Etherscan

## Instalação e testes

```bash
npm install
npx hardhat compile
npx hardhat test
npm run test:gas
```

## Implantação na Sepolia

1. Copiar `.env.example` para `.env` e preencher as variáveis.
2. Executar:

```bash
npm run deploy:sepolia
```

Verificação manual, se necessária:

```bash
npx hardhat verify --network sepolia <ENDERECO> <CONSELHO_ADDRESS> <COMISSAO_ADDRESS>
```

## Interação

Variáveis: `ACAO` (criar, cadastrar, votar, encerrar, status), `ELEICAO_ID`, `ELEITORES`, `CANDIDATO`, `INICIO_EM_MIN`, `DURACAO_MIN`.

```powershell
$env:ACAO="criar"; $env:INICIO_EM_MIN="5"; $env:DURACAO_MIN="30"; npm run interagir
$env:ACAO="cadastrar"; $env:ELEICAO_ID="0"; $env:ELEITORES="0x...,0x..."; npm run interagir
$env:ACAO="votar"; $env:CANDIDATO="1"; npm run interagir
$env:ACAO="encerrar"; npm run interagir
```

Interface web:

```bash
npm run frontend
```

Acessar `http://localhost:5173`, conectar a MetaMask e informar o endereço do contrato.

## Governança

| Papel | Detentor | Atribuições |
|---|---|---|
| Administrador | Conselho Diretor (multisig) | Gerenciar papéis |
| Pausa | Conselho Diretor | Interromper o sistema em emergência |
| Organizador | Comissão Eleitoral | Criar eleições e cadastrar eleitores |

Detalhes no [relatório técnico](docs/02-relatorio-tecnico.md).

## Segurança

- Chaves privadas mantidas apenas no arquivo `.env`, excluído do repositório.
- Implantação restrita a testnet.
- Código-fonte verificado no Etherscan.

## Licença

MIT
