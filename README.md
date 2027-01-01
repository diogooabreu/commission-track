# CommissionTrack

Sistema full-stack para gerenciamento de comissões artísticas, desenvolvido com **NestJS + Prisma + PostgreSQL (Neon)** no backend e **React + Vite** no frontend, seguindo **Spec-Driven Development (SDD)** e **TDD assistido por IA**.

Projeto acadêmico para a disciplina **Tópicos Especiais em Engenharia de Software com IA — UTFPR**.

---

## Autor

- Diogo Nery de Abreu

---

## Links em Produção

- **Frontend (Vercel):** https://commission-track.vercel.app
- **Backend (Render):** https://commission-track.onrender.com
- **Base da API:** https://commission-track.onrender.com/api/v1

> A rota raiz (`/`) da API não possui controller: as rotas da aplicação usam o prefixo global `/api/v1`. Acessar apenas `https://commission-track.onrender.com/` retorna 404 mesmo com a API no ar.
>
> **Swagger:** em correção. Em produção, o Swagger também é desabilitado pela aplicação quando `NODE_ENV=production` (`apps/backend/src/main.ts`).

---

## Stack

### Backend e Banco de Dados

- NestJS 11 (TypeScript)
- Prisma ORM 7 (`PrismaNeon` / driver adapter do Neon)
- PostgreSQL serverless no Neon
- Autenticação JWT (`@nestjs/jwt` + Passport) e `RolesGuard`
- `ValidationPipe` global (`whitelist`, `forbidNonWhitelisted`, `transform`)
- `ResponseInterceptor` e `HttpExceptionFilter` globais
- Swagger (`@nestjs/swagger`)
- Testes unitários com Jest

### Frontend

- React 19 + Vite 8 + TypeScript
- Tailwind CSS 4
- React Router 7 (`ProtectedRoute` com controle de role)
- Axios (interceptors de token JWT e de extração do payload `data` do envelope da API)
- Testes com Vitest + Testing Library

### Qualidade, Testes e Automação

- **ESLint:** análise estática de código nos dois workspaces (`lint` somente verifica; `lint:fix` aplica correções voluntariamente)
- **Prettier:** padronização de formatação (`format` e `format:check`; integrado ao ESLint no backend e com `.prettierrc` dedicado no frontend)
- **TypeScript (`typecheck`):** checagem de tipos completa, incluindo arquivos de teste (`tsconfig.typecheck.json`)
- **Jest e Vitest + Testing Library:** suítes automatizadas de backend e frontend
- **Lefthook:** gerenciador de Git hooks com validação automática no `pre-push` local antes de cada `git push` (Prettier, ESLint, typecheck, testes e build)
- **GitHub Actions:** integração contínua remota em Pull Requests, pushes em `develop`/`main` e execução manual

---

## Arquitetura do Projeto

Monorepo com **npm workspaces**:

```text
commission-track/
├── apps/
│   ├── backend/          # API REST NestJS (porta 3000) + Prisma
│   │   ├── prisma/       # schema.prisma e migrations
│   │   └── .env.example  # modelo das variáveis de ambiente (a ser criado)
│   └── frontend/         # SPA React + Vite (porta 5173)
├── docs/
│   ├── prd.md            # Product Requirements Document
│   ├── sdd.md            # Software Design Document e contrato da API
│   └── checklist.md      # Acompanhamento dos IDs de avaliação
├── .github/workflows/    # Pipeline de CI (GitHub Actions)
├── lefthook.yml          # Configuração do hook local pre-push (Lefthook)
└── package.json          # Scripts raiz do monorepo
```

---

## Funcionalidades e Regras de Negócio Principais

### Todos os usuários autenticados

- Cadastrar conta (`ARTIST` ou `CLIENT`) e autenticar via JWT
- Encerrar sessão (logout local no frontend, removendo token e usuário do `localStorage`)
- Visualizar e atualizar o próprio perfil

### Regra central de comissões

- **Tanto `ARTIST` quanto `CLIENT` podem fazer pedidos de comissão.**
- **Somente `ARTIST` pode executar/receber pedidos:** o campo `artistId` da comissão é sempre de um usuário `ARTIST`.
- **`clientId` representa o solicitante (quem encomenda):**
  - Pode ser `CLIENT` (cliente encomendando de um artista).
  - Pode ser `ARTIST` (artista encomendando de outro artista).
- Um artista também pode criar/registrar uma comissão para um cliente, sendo ele o executor (`artistId`) e informando o `clientId` do cliente.

### Artistas

- Criar comissões para clientes e encomendar trabalhos de outros artistas
- Executar as comissões pelas quais são responsáveis: atualizar dados e status e registrar entregas (URL do arquivo)
- Excluir comissões sob sua responsabilidade
- Consultar os clientes que já possuem comissões com eles

### Clientes

- Encomendar comissões escolhendo um artista executor
- Visualizar e acompanhar suas próprias comissões e status
- Visualizar as entregas das suas comissões
- Clientes **não** recebem/executam pedidos de terceiros

> Nota de alinhamento: as regras acima descrevem o **domínio pretendido**. Na implementação atual, `ARTIST` encomendando de `ARTIST` ainda não é suportado nem pelo service de criação nem pela interface (as telas de criação/listagem como solicitante em `/cliente/*` são restritas ao papel `CLIENT`). Outras divergências conhecidas — incluindo autorização em `/users/:id` e exclusões com FK — estão resumidas na seção 8 do [PRD](docs/prd.md) e detalhadas com referências de código na seção 7 do [SDD](docs/sdd.md).

---

## Modelo de Dados

Relacionamentos principais (Prisma `schema.prisma`):

```text
USER (solicitante — clientId) 1:N COMMISSION
USER (executor/artista — artistId) 1:N COMMISSION
COMMISSION 1:N DELIVERY
```

Roles disponíveis:

```text
ARTIST
CLIENT
```

Status disponíveis (padrão na criação: `PENDING`):

```text
PENDING
IN_PROGRESS
WAITING_PAYMENT
COMPLETED
CANCELLED
```

---

## Quick Start

### Pré-requisitos

- **Node.js 22 LTS** recomendado (é a versão usada na CI) e npm. As suítes de teste também funcionam em versões mais recentes do Node (ex.: Node 24/26): `apps/frontend/vitest.config.ts` já passa `execArgv: ['--no-experimental-webstorage']` aos workers do Vitest quando o Node suporta a flag (Node >= 22.4), desativando o `localStorage` nativo experimental do Node para que o `jsdom` forneça o seu próprio `localStorage` — não é preciso configurar `--localstorage-file` manualmente
- Um projeto/banco criado no **Neon** (PostgreSQL na nuvem)

### 1 — Clonar o repositório

```bash
git clone https://github.com/diogooabreu/commission-track.git
cd commission-track
```

### 2 — Instalar dependências

Execute na **raiz** do monorepo (o `npm install` instala as dependências de produção e desenvolvimento dos dois workspaces, incluindo Prettier e Lefthook):

```bash
npm install
```

Esse comando também instala automaticamente o **Git hook local `pre-push`** do Lefthook em `.git/hooks/`. Além do `postinstall` do próprio pacote, o `package.json` da raiz possui um script `prepare` que invoca o instalador do Lefthook quando não estamos em CI (`CI` ausente), com `NODE_ENV` diferente de `production` e em um clone com `.git` — isso garante a instalação dos hooks mesmo em versões recentes do npm (como npm 11.21+) configuradas para pular `postinstall` de pacotes de terceiros fora da allowlist (`allowScripts`). O script nunca interrompe o `npm install` se algo falhar e não roda em ambientes de CI/produção.

Se precisar instalar ou reinstalar os hooks manualmente na sua máquina, execute na raiz:

```bash
npx lefthook install
```

### 3 — Criar e obter o banco no Neon

O backend utiliza `PrismaNeon` (`@prisma/adapter-neon`), adapter do driver serverless do Neon. Por isso, o ambiente de desenvolvimento padrão usa **PostgreSQL no Neon**, e não um PostgreSQL local comum:

1. Crie um projeto (ou banco) no Neon.
2. Copie a **connection string** de conexão (de preferência a pooled connection string, contendo `?sslmode=require` ou `sslmode=require` nos parâmetros).
3. Se a senha contiver caracteres especiais (como `@`, `#` ou `%`), faça o URL-encode desses caracteres na URL.

### 4 — Configurar o `.env` do backend

O `.env` do backend fica em **`apps/backend/.env`** (não na raiz do monorepo), pois é de lá que o NestJS e o Prisma CLI leem o arquivo quando executados.

Na **raiz** do repositório, copie o arquivo de exemplo (quando disponível em `apps/backend/.env.example`):

```bash
cp apps/backend/.env.example apps/backend/.env
```

No Windows PowerShell, use `Copy-Item apps/backend/.env.example apps/backend/.env`.

Depois, **edite `apps/backend/.env`** e preencha pelo menos `DATABASE_URL` e `JWT_SECRET`:

```dotenv
DATABASE_URL="postgresql://USUARIO:SENHA@HOST.neon.tech/neondb?sslmode=require"
JWT_SECRET="troque-por-uma-chave-secreta-longa-e-aleatoria"
PORT=3000
FRONTEND_URL="http://localhost:5173"
```

- `DATABASE_URL` (obrigatória): connection string do seu banco no Neon.
- `JWT_SECRET` (obrigatória): chave usada para assinar e validar os tokens JWT.
- `PORT` (opcional): padrão `3000`.
- `FRONTEND_URL` (opcional): origem permitida pelo CORS; padrão `http://localhost:5173`.

O arquivo `.env` já está listado no `.gitignore` e não deve ser commitado. **O frontend não precisa de `.env` local**: o Vite já faz proxy de `/api` para `http://localhost:3000`.

### 5 — Gerar o Prisma Client e aplicar migrations

Execute dentro de **`apps/backend`** (onde está o `prisma.config.ts` e o `.env`):

```bash
cd apps/backend
npx prisma generate
npx prisma migrate deploy
cd ../..
```

- `npx prisma generate`: gera o `@prisma/client` usado pela API.
- `npx prisma migrate deploy`: aplica as migrations já versionadas no banco do Neon sem prompts interativos.

### 6 — Executar a aplicação (dois terminais na raiz)

Abra **dois terminais** na **raiz** do repositório:

Terminal 1 — API backend:

```bash
npm run dev:api
```

- API local: `http://localhost:3000/api/v1`
- Endereço configurado do Swagger local: `http://localhost:3000/api/docs` (**atualmente em correção**; só é registrado quando `NODE_ENV` não é `production`).

Terminal 2 — Frontend web:

```bash
npm run dev:web
```

- Frontend local: `http://localhost:5173`
- As chamadas para `/api/...` feitas pelo Axios são redirecionadas pelo proxy do Vite para `http://localhost:3000`.

---

## Testes e Qualidade de Software

A validação de qualidade usa as mesmas ferramentas nos dois ambientes: **Prettier** (formatação), **ESLint** (análise estática), **TypeScript** (`typecheck` completo), **Jest/Vitest** (testes) e **build de produção** — executadas localmente pelo **Lefthook** (`pre-push`) e remotamente pelo **GitHub Actions** (CI).

### Comandos por workspace

Como o `package.json` da raiz não possui script `test` ou `build` genérico, execute indicando o workspace (`-w apps/...`). Para o backend, rode `npx prisma generate` previamente em `apps/backend` (passo 5 do Quick Start) — sem o Prisma Client gerado, Jest, ESLint type-aware e `tsc` falham ao resolver tipos de `@prisma/client` mesmo com mocks:

```bash
# Testes (Jest no backend — não exigem banco real — e Vitest no frontend)
npm run test -w apps/backend
npm run test -w apps/frontend

# ESLint — SOMENTE verifica, não altera arquivos
npm run lint -w apps/backend
npm run lint -w apps/frontend

# ESLint — corrige problemas automaticamente quando você quiser (uso manual)
npm run lint:fix -w apps/backend
npm run lint:fix -w apps/frontend

# Prettier — verifica formatação (sem modificar) e aplica formatação
npm run format:check -w apps/backend
npm run format:check -w apps/frontend
npm run format -w apps/backend
npm run format -w apps/frontend

# Checagem de tipos TypeScript incluindo arquivos de teste (sem emitir arquivos)
npm run typecheck -w apps/backend
npm run typecheck -w apps/frontend

# Build de produção
npm run build -w apps/backend
npm run build -w apps/frontend
```

Observações:
- O script `lint` do backend **não usa mais `--fix`**: ele falha em qualquer violação de ESLint/Prettier em vez de corrigir silenciosamente. Para corrigir automaticamente, use `lint:fix` ou `format` de propósito. No backend, o ESLint já verifica Prettier via `eslint-plugin-prettier`; no frontend, Prettier roda separadamente com as regras de `apps/frontend/.prettierrc` (`singleQuote`, sem `semi`).
- `typecheck` usa `tsconfig.typecheck.json` em cada workspace (com `noEmit` e `incremental` desativados): no backend inclui os `*.spec.ts` que o build exclui; no frontend inclui também os `*.test.ts`/`*.test.tsx` (com tipos de `vitest/globals` e `@testing-library/jest-dom`), além de `vite.config.ts` via `tsconfig.node.json`.

### Cobertura dos testes

- **Backend (Jest):** 10 suítes e **77 testes** cobrindo controllers, services, guards (`RolesGuard`), strategy JWT, fluxos de auth e validação de permissões — com `PrismaService` mockado (não acessam banco real).
- **Frontend (Vitest + Testing Library):** 21 arquivos e **110 testes** cobrindo páginas, componentes de UI, layout, proteção de rotas por role e interceptors do Axios (`axios-mock-adapter`).

### Git Hooks locais (Lefthook)

O arquivo **`lefthook.yml`** na raiz configura o hook **`pre-push`** (único hook ativo). Antes de qualquer `git push`, ele executa os dois blocos **em paralelo** (`parallel: true`), cada um com etapas **sequenciais** que param no primeiro erro daquele grupo (`group` com `piped: true`):

- **Grupo `backend`:** `prisma generate` (via `npm exec -w apps/backend -- prisma generate`, com `DATABASE_URL` fictícia apenas para gerar o client, sem conectar no banco) → `format:check` → `lint` → `typecheck` → `test` (com `JWT_SECRET` de teste) → `build`.
- **Grupo `frontend`:** `format:check` → `lint` → `typecheck` → `test` → `build`.

Pontos importantes:

- **Suíte completa, não só arquivos do push:** como uma alteração em um módulo compartilhado pode quebrar testes ou tipos de arquivos não modificados, o hook valida o projeto inteiro (normalmente ~25 segundos na máquina local).
- **Variáveis isoladas:** `DATABASE_URL` e `JWT_SECRET` definidos em `env` de um job do Lefthook valem apenas para aquela etapa e não alteram seu `.env` nem vazam para os demais passos.
- **Como testar sem dar push:**
  ```bash
  npx lefthook run pre-push
  ```
- **Como reinstalar/validar a configuração:**
  ```bash
  npx lefthook install
  npx lefthook validate
  ```
- **Como pular o hook em uma emergência:** `git push --no-verify` (ou `LEFTHOOK=0 git push`). Hooks locais ficam em `.git/hooks` (não versionados) e são uma conveniência de desenvolvimento — a CI remota no GitHub continua validando o código independentemente deles.

### Integração Contínua (GitHub Actions)

O workflow **`.github/workflows/ci.yml`** é disparado em:

- **`pull_request`:** em qualquer Pull Request aberto ou atualizado (independentemente da branch de destino);
- **`push`:** apenas para as branches `develop` e `main`;
- **`workflow_dispatch`:** disparo manual pela interface do GitHub Actions.

Restringir `push` a `develop`/`main` evita executar dois pipelines idênticos para o mesmo commit quando ele é enviado para uma branch que já possui Pull Request aberto — os pushes em branches de trabalho já são verificados localmente pelo Lefthook e remotamente pelo gatilho de `pull_request`.

O workflow roda com `env: LEFTHOOK: 0` (garantindo que hooks locais nunca sejam executados nos runners, além do `CI=true` nativo do GitHub Actions) e tem **dois jobs em paralelo** (`backend` e `frontend`), ambos em `ubuntu-latest` com Node **22** e **`cache: 'npm'`** no `actions/setup-node@v4` (acelera `npm ci`):

1. **`backend`:** `npm ci` → `prisma generate` em `apps/backend` (`DATABASE_URL` dummy) → `format:check` → `lint` → `typecheck` → `test` (`JWT_SECRET` dummy) → `build`.
2. **`frontend`:** `npm ci` → `format:check` → `lint` → `typecheck` → `test` (Vitest) → `build`.

Qualquer falha em Prettier, ESLint, `typecheck`, testes ou build reprova o job e marca o workflow com status vermelho no Pull Request.

> **Para bloquear o merge no GitHub quando a CI falhar (recomendado):** além do status vermelho do PR, é preciso exigir os status checks nas configurações do repositório. Após a primeira execução deste workflow no GitHub (para que os checks apareçam na lista), acesse **Settings → Rules (Rulesets)** ou **Settings → Branches**, crie/edite uma regra para `develop` (e outra para `main`), marque **Require status checks to pass before merging** e adicione os checks **`backend`** e **`frontend`**. Opcionalmente, marque *Require branches to be up to date before merging*.

---

## Segurança

- Autenticação JWT via header `Authorization: Bearer <token>` (expiração configurada de `7d`)
- Senhas armazenadas com hash bcrypt (no fluxo de registro e atualização de senha)
- `RolesGuard` + decorator `@Roles` para controle de acesso por perfil
- Validação de ownership nos controllers/services (distinção entre solicitante e artista executor, com pontos de alinhamento de autorização documentados na seção 7 do [SDD](docs/sdd.md))
- `ValidationPipe` global com `whitelist: true`, `forbidNonWhitelisted: true` e `transform: true`
- `HttpExceptionFilter` global padronizando erros
- Variáveis sensíveis em `.env`, ignorado pelo Git

---

## Documentação Técnica (Docs as Code)

- [PRD](docs/prd.md): visão do produto, perfis, regras de negócio, histórias de usuário e escopo.
- [SDD](docs/sdd.md): arquitetura, modelo de dados (ER em Mermaid), decisões técnicas, contrato da API e divergências conhecidas da implementação atual.
- [Checklist](docs/checklist.md): acompanhamento dos IDs de avaliação da disciplina e evidências.

---

## Status do Projeto

O projeto está em fase de correção de bugs, alinhamento fino das regras de negócio entre documentação e implementação, e estabilização do deploy (backend no Render, frontend na Vercel e banco no Neon). O Swagger está temporariamente fora do ar/em correção.

---

## Licença

Projeto acadêmico.
