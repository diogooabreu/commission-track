# PRD — CommissionTrack (Product Requirements Document)

Sistema de Gerenciamento de Comissões Artísticas.

---

## 1. Visão do Produto

O **CommissionTrack** é uma aplicação full-stack para gerenciamento de comissões artísticas. Permite que solicitantes (clientes e artistas encomendando de outros artistas) façam pedidos, acompanhem status, valores e prazos, e recebam entregas; e que artistas executores organizem os trabalhos recebidos e registrem entregas.

O sistema é composto por:

- **Backend:** NestJS 11 + Prisma ORM 7 (`PrismaNeon`) + PostgreSQL no Neon
- **Frontend:** React 19 + Vite 8 + TypeScript + Tailwind CSS 4 + React Router
- **Autenticação:** JWT com roles (`ARTIST` e `CLIENT`), Guards de role e validação de ownership
- **Documentação da API:** Swagger (`@nestjs/swagger`)
- **Testes:** Jest (backend, TDD assistido por IA) e Vitest + Testing Library (frontend)
- **Qualidade e CI:** ESLint e Prettier (análise estática e formatação), checagem de tipos TypeScript incluindo testes, Lefthook (Git hook local `pre-push`) e GitHub Actions (CI em Pull Requests e pushes em `develop`/`main`)
- **Deploy em nuvem:** banco no Neon, backend no Render e frontend na Vercel
- **Estrutura:** monorepo com npm workspaces

---

## 2. Problema

Artistas freelancers normalmente controlam comissões manualmente por meio de:

- mensagens privadas;
- planilhas;
- anotações dispersas.

Isso gera:

- perda de prazos;
- confusão sobre pagamentos;
- retrabalho;
- dificuldade de rastrear o histórico de pedidos e entregas.

Além disso, artistas que também encomendam trabalhos de outros artistas precisam alternar entre papéis de solicitante e executor sem uma ferramenta integrada.

---

## 3. Objetivo do Sistema

Permitir que:

- **Artistas** organizem as comissões que executam (status, valores, prazos, entregas), acompanhem seus clientes e também possam encomendar trabalhos de outros artistas;
- **Clientes** solicitem comissões a artistas escolhidos, acompanhem o andamento, valores e prazos, e acessem o histórico de entregas.

---

## 4. Perfis de Usuário

O sistema utiliza um único cadastro de usuário (`User`) com dois papéis possíveis (`role`):

- **`ARTIST`** (Artista)
- **`CLIENT`** (Cliente)

### 4.1 Artista (`ARTIST`)

Pode:

- cadastrar conta, autenticar-se e editar seu perfil;
- criar/registrar comissões para clientes, atuando como executor (`artistId`);
- **encomendar comissões de outros artistas**, atuando como solicitante (`clientId`);
- atualizar dados, status e entregas das comissões das quais é **executor**;
- excluir comissões das quais é executor;
- consultar a lista de clientes que já possuem comissões com ele;
- visualizar os detalhes e entregas das comissões em que participa (como executor ou solicitante, conforme regra de domínio).

### 4.2 Cliente (`CLIENT`)

Pode:

- cadastrar conta, autenticar-se e editar seu perfil;
- **encomendar (criar/solicitar) comissões** escolhendo um artista executor;
- visualizar e acompanhar suas próprias comissões (como solicitante) e seus status, valores e prazos;
- visualizar as entregas das suas comissões.

Restrição fundamental de papel:

- **Clientes podem apenas fazer encomendas; nunca recebem/executam pedidos de outros usuários.** Por isso, um `CLIENT` jamais pode figurar como `artistId` (executor) de uma comissão.

---

## 5. Entidades Principais

### 5.1 `User`

Representa os usuários autenticados do sistema, unificando artistas e clientes em uma única tabela, diferenciados por `role`.

Relacionamentos:

```text
USER (solicitante — via clientId) 1:N COMMISSION
USER (executor/artista — via artistId) 1:N COMMISSION
```

### 5.2 `Commission`

Entidade central do domínio. Representa um pedido de comissão artística.

Possui dois vínculos com `User`:

- `clientId`: **solicitante/comprador** do trabalho (pode ter role `CLIENT` ou `ARTIST`). O nome do campo vem do modelo inicial; semanticamente, é quem encomenda.
- `artistId`: **artista executor** do trabalho (deve ter role `ARTIST`).

Relacionamentos:

```text
COMMISSION N:1 USER (solicitante, via clientId)
COMMISSION N:1 USER (executor/artista, via artistId)
COMMISSION 1:N DELIVERY
```

### 5.3 `Delivery`

Representa um registro de entrega (arquivo/revisão entregue por URL) associado a uma comissão.

```text
DELIVERY N:1 COMMISSION
```

Uma comissão pode ter várias entregas, permitindo múltiplas versões/revisões ao longo do tempo.

---

## 6. Regras de Negócio

### RN01 — Solicitante e executor por comissão

Cada comissão pertence a exatamente um solicitante (`clientId`) e a exatamente um artista executor (`artistId`). Um mesmo usuário pode participar de várias comissões.

### RN02 — Quem pode executar pedidos

O campo `artistId` (executor) de uma comissão deve referenciar sempre um usuário com `role = ARTIST`. Clientes (`CLIENT`) nunca recebem pedidos.

### RN03 — Quem pode criar (solicitar) comissões

Tanto `ARTIST` quanto `CLIENT` podem criar comissões. A criação pode ocorrer em três situações:

1. **Cliente encomenda de um artista:** criador com role `CLIENT`; o sistema define `clientId = usuário autenticado` e `artistId` é o artista escolhido no pedido.
2. **Artista registra comissão para um cliente:** criador com role `ARTIST` informando o `clientId` do cliente; o sistema define `artistId = usuário autenticado` (ele mesmo executa).
3. **Artista encomenda de outro artista:** criador com role `ARTIST` informando o `artistId` do outro artista; o sistema define `clientId = usuário autenticado` (ele é o solicitante).

Na API (`POST /commissions`), o preenchimento de `clientId` ou `artistId` no corpo da requisição deve refletir essa intenção sem ambiguidade (detalhes de contrato no SDD).

### RN04 — Status da comissão

Toda comissão possui um status obrigatório, inicializado em `PENDING` na criação. Valores permitidos (enum do banco/API):

| Enum (API/banco) | Significado em PT-BR |
| --- | --- |
| `PENDING` | Pendente (pedido criado, aguardando início/aceite) |
| `IN_PROGRESS` | Em andamento |
| `WAITING_PAYMENT` | Aguardando pagamento |
| `COMPLETED` | Concluída |
| `CANCELLED` | Cancelada |

Apenas o artista **executor** da comissão pode alterar seu status. O controle de pagamento nesta versão é representado pelo status `WAITING_PAYMENT` e transições de status — não existe entidade ou fluxo de pagamento financeiro integrado.

### RN05 — Visibilidade e participação

- Um `CLIENT` visualiza apenas as comissões das quais é solicitante (`clientId` igual ao seu `id`).
- Um `ARTIST` pode visualizar as comissões das quais participa: as que executa (`artistId` igual ao seu `id`) e as que encomendou a outro artista (`clientId` igual ao seu `id`), conforme os filtros do fluxo (pedidos recebidos vs. pedidos feitos).
- Terceiros (outro cliente, ou artista que não participa da comissão) não visualizam detalhes nem entregas de comissões alheias.

### RN06 — Gestão de produção e entregas

Apenas o artista **executor** da comissão (`artistId` da comissão igual ao `id` do usuário autenticado) pode:

- atualizar dados gerais da comissão (`title`, `description`, `price`, `deadline`);
- atualizar `status`;
- registrar novas entregas (`Delivery`);
- excluir a comissão.

O solicitante pode consultar os dados da comissão e suas entregas, mas não altera status, dados de produção ou entregas.

### RN07 — Valores

O valor (`price`) da comissão é obrigatório, numérico, positivo (`>= 0.01`) e armazenado com precisão `DECIMAL(10, 2)`.

### RN08 — Prazo (`deadline`)

- O prazo (`deadline`) é **opcional** na criação e na atualização.
- Quando informado, deve ser uma data válida em formato ISO 8601 **futura em relação ao momento da requisição**.

### RN09 — Dados e entregas

- Toda entrega pertence a apenas uma comissão (`commissionId`).
- `fileUrl` é obrigatória e deve ser uma URL válida; `notes` é opcional e aceita até 500 caracteres.

### RN10 — Cadastro, senha e autenticação

- `role` no cadastro deve ser `ARTIST` ou `CLIENT`.
- `name` é obrigatório (até 100 caracteres) e `email` deve ser válido (até 255 caracteres) e único (normalizado para minúsculas e sem espaços nas extremidades).
- `password` deve ter no mínimo 8 caracteres, contendo ao menos uma letra minúscula, uma maiúscula e um número.
- Senhas nunca são retornadas pela API e são armazenadas com hash bcrypt.
- Rotas privadas exigem token JWT válido (`Authorization: Bearer <token>`), verificação de role quando aplicável e validação de ownership nos recursos.

### RN11 — Relação entre artistas e clientes

- Novos usuários entram no sistema por autocadastro (`POST /auth/register`); o artista não cria credenciais para clientes.
- A listagem de "clientes do artista" (`GET /users/clients`) retorna apenas usuários com `role = CLIENT` que possuam ao menos uma comissão na qual o artista autenticado seja o `artistId`.

### RN12 — Exclusões e integridade referencial

As chaves estrangeiras estão configuradas no banco com `ON DELETE RESTRICT`: não se deve excluir um usuário que ainda possui comissões vinculadas, nem uma comissão que possua entregas registradas, sem antes tratar esses vínculos (ou aplicar política explícita de arquivamento/soft delete, caso adotada no futuro). A API deve comunicar bloqueio de exclusão de forma controlada, e não com erro interno genérico.

---

## 7. User Stories (Mapeadas para os IDs da Disciplina)

Os identificadores **ID1 a ID17** correspondem aos indicadores do `docs/checklist.md`.

### RA1 — Arquitetura, Engenharia de Requisitos com IA e Gestão Ágil

### US01 — PRD e SDD com diagrama ER (ID1)

**Como** desenvolvedor/arquiteto  
**Quero** documentar requisitos e design da solução  
**Para** garantir rastreabilidade entre visão do produto, arquitetura e implementação.

Critérios de aceite:

- PRD criado em `docs/prd.md`;
- SDD criado em `docs/sdd.md`;
- diagrama ER em Mermaid incluído no SDD;
- contrato da API documentado no SDD.

---

### US02 — Estruturação do repositório em monorepo (ID2)

**Como** desenvolvedor  
**Quero** organizar o projeto em monorepo  
**Para** manter frontend, backend e documentação versionados juntos.

Critérios de aceite:

- pasta `/apps/frontend`;
- pasta `/apps/backend`;
- pasta `/docs`;
- `README.md` funcional na raiz com instruções de setup.

---

### US03 — Backlog rastreável no GitHub Projects (ID3)

**Como** desenvolvedor  
**Quero** mapear User Stories em Issues e organizá-las no GitHub Projects  
**Para** acompanhar o progresso e prioridades do desenvolvimento.

Critérios de aceite:

- issues criadas a partir das User Stories;
- labels aplicadas às issues;
- quadro Kanban configurado com status atualizados durante o desenvolvimento.

---

### US04 — Fluxo GitFlow com Pull Requests (ID4)

**Como** desenvolvedor  
**Quero** trabalhar com branches de feature, `develop` e `main` integradas por PRs  
**Para** manter histórico limpo, rastreável e revisado.

Critérios de aceite:

- branch `main` protegida;
- branch `develop` criada;
- branches `feature/*` (ou `feat/*`) utilizadas;
- Pull Request antes de merge, com revisão documentada (mesmo individual).

---

### RA2 — Desenvolvimento Backend Assistido por IA

### US05 — Arquitetura modular NestJS (ID5)

**Como** desenvolvedor  
**Quero** separar Modules, Controllers e Services por domínio  
**Para** manter arquitetura limpa, coesa e testável.

Critérios de aceite (módulos reais em `apps/backend/src`):

- `auth` (`auth.module.ts`, `auth.controller.ts`, `auth.service.ts`);
- `users` (`users.module.ts`, `users.controller.ts`, `users.service.ts`) — responsável pelos dados de usuário/perfil (não existe módulo `cliente`);
- `commissions` (`commissions.module.ts`, `commissions.controller.ts`, `commissions.service.ts`);
- `deliveries` (`deliveries.module.ts`, `deliveries.controller.ts`, `deliveries.service.ts`);
- módulos de suporte `prisma` e `config`, e recursos compartilhados em `common`.

---

### US06 — DTOs + ValidationPipe (ID6)

**Como** desenvolvedor  
**Quero** validar todas as entradas da API com DTOs  
**Para** bloquear dados inválidos ou campos não permitidos antes da camada de negócio.

Critérios de aceite:

- DTOs implementados em seus módulos: `RegisterDto`, `LoginDto`, `CreateUserDto`, `UpdateUserDto`, `CreateCommissionDto`, `UpdateCommissionDto`, `UpdateCommissionStatusDto`, `CreateDeliveryDto`;
- validação com `class-validator` (tipos, tamanhos máximos, formatos de email/UUID/URL, enum de role/status, regras de senha, `price >= 0.01` e prazo futuro);
- `ValidationPipe` global configurado com `whitelist: true`, `forbidNonWhitelisted: true` e `transform: true`.

---

### US07 — CRUD relacional com Prisma (ID7)

**Como** desenvolvedor  
**Quero** persistir usuários, comissões e entregas com Prisma  
**Para** manter integridade relacional e dados consistentes.

Critérios de aceite:

- prefixo global `/api/v1`;
- **Users** (criação de usuário ocorre via autenticação):
  - `POST /api/v1/auth/register` (cadastro público);
  - `GET /api/v1/users` (listagem autenticada);
  - `GET /api/v1/users/clients` (clientes do artista autenticado);
  - `GET /api/v1/users/me` (perfil autenticado);
  - `GET /api/v1/users/:id`;
  - `PATCH /api/v1/users/:id`;
  - `DELETE /api/v1/users/:id`;
- **Commissions:**
  - `POST /api/v1/commissions` (observância das RN01–RN03);
  - `GET /api/v1/commissions`;
  - `GET /api/v1/commissions/:id`;
  - `PATCH /api/v1/commissions/:id`;
  - `PATCH /api/v1/commissions/:id/status`;
  - `DELETE /api/v1/commissions/:id`;
- **Deliveries:**
  - `POST /api/v1/deliveries`;
  - `GET /api/v1/deliveries/:commissionId`;
- migrations versionadas e relacionamentos Prisma funcionais.

---

### US08 — Autenticação JWT + Roles (ID8)

**Como** desenvolvedor  
**Quero** proteger os endpoints com JWT e controle de roles  
**Para** garantir que cada usuário acesse somente os dados e operações permitidos ao seu perfil.

Critérios de aceite:

- endpoint de registro (`POST /auth/register`) e login (`POST /auth/login`) retornando `accessToken`;
- `JwtAuthGuard` protegendo rotas privadas com token Bearer válido;
- `RolesGuard` e decorator `@Roles` aplicados às rotas restritas por perfil;
- validação de ownership nos acessos, atualizações, status, exclusões e entregas;
- clientes acessam apenas suas próprias comissões.

---

### US09 — Interceptors + Exception Filters (ID9)

**Como** desenvolvedor  
**Quero** padronizar as respostas de sucesso e erro da API  
**Para** facilitar o consumo pelo frontend e tornar erros previsíveis.

Critérios de aceite:

- interceptor global `ResponseInterceptor` retornando `{ "success": true, "data": ... }`;
- filtro global `HttpExceptionFilter` retornando `{ "success": false, "statusCode": number, "message": string[], "timestamp": string, "path": string }`.

---

### RA3 — Qualidade de Software e TDD Guiado por IA

### US10 — Testes guiando a implementação (TDD) (ID10)

**Como** desenvolvedor  
**Quero** escrever testes orientando o comportamento antes ou junto à implementação  
**Para** reduzir regressões e validar regras de negócio.

Critérios de aceite:

- fluxo TDD documentado e rastreável no histórico de commits/Pull Requests;
- testes unitários para Services e Controllers;
- testes para `RolesGuard`, strategy JWT e fluxos de auth;
- testes isolados de banco de dados real por meio de mocks do `PrismaService`.

---

### US11 — Execução dos testes e cobertura (ID11)

**Como** desenvolvedor  
**Quero** executar as suítes de testes de forma padronizada  
**Para** garantir estabilidade antes de integrar mudanças.

Critérios de aceite (executados na raiz do monorepo):

```bash
npm run test -w apps/backend
npm run test -w apps/frontend
```

- ambas as suítes retornam código de saída de sucesso tanto em Node 22 LTS (usado na CI) quanto em versões recentes do Node (ex.: Node 26), sem configuração manual de variáveis de ambiente (`NODE_OPTIONS`), bastando o Prisma Client previamente gerado por `npx prisma generate` para o backend;
- cobertura de cenários de sucesso, erros de domínio (`401`, `403`, `404`, `409`) e validação/entradas inválidas;
- testes automatizados executados tanto na pipeline CI do GitHub Actions quanto localmente antes de cada `git push` pelo hook `pre-push` do Lefthook.

> Status verificado: o backend possui 10 suítes / 77 testes Jest (passam integralmente após `npx prisma generate`, sem banco real) e o frontend possui 21 arquivos / 110 testes Vitest. Para permitir execução direta em versões recentes do Node que expõem `localStorage` nativo global, `apps/frontend/vitest.config.ts` configura `execArgv` com `--no-experimental-webstorage` nos workers quando o Node suporta a flag (>= 22.4), fazendo o `jsdom` fornecer seu próprio `localStorage` — a suíte completa passa no Node 26 local sem `NODE_OPTIONS` e no Node 22 da CI. Além dos testes, os scripts `lint` (ESLint sem `--fix`), `format:check` (Prettier) e `typecheck` (TypeScript incluindo arquivos `*.spec.ts` / `*.test.ts(x)`) padronizam a verificação local e remota (ver US16).

---

### US12 — Swagger documentado (ID12)

**Como** desenvolvedor/integrador  
**Quero** documentação interativa OpenAPI da API  
**Para** consultar rotas e testar endpoints facilmente.

Critérios de aceite:

- Swagger configurado via `@nestjs/swagger` com documento OpenAPI gerado a partir dos controllers e DTOs;
- endereço local configurado: `http://localhost:3000/api/docs` (em ambiente diferente de `production`);
- autenticação Bearer configurável no Swagger (`addBearerAuth()`);
- tags de endpoints cobrindo `Auth`, `Users`, `Commissions` e `Deliveries`.

> Status atual: o Swagger está **em correção** e a inicialização está condicionada a `NODE_ENV !== 'production'` em `apps/backend/src/main.ts`. O critério permanece documentado como requisito da solução até a correção.

---

### RA4 — Prototipagem e Integração Frontend

### US13 — Interface baseada no PRD (ID13)

**Como** usuário (`ARTIST` ou `CLIENT`)  
**Quero** uma interface web com telas dedicadas aos meus fluxos  
**Para** usar o sistema sem acessar a API manualmente.

Critérios de aceite — rotas implementadas em `apps/frontend/src/App.tsx`:

- Públicas:
  - Landing Page (`/`);
  - Login (`/login`);
  - Cadastro (`/cadastro`);
  - Não autorizado (`/unauthorized`) e rota inexistente (`*` — NotFound).
- Compartilhadas (`ARTIST` e `CLIENT` autenticados):
  - Perfil (`/perfil`).
- Restritas a `ARTIST`:
  - Painel do Artista (`/artista/painel`);
  - Gerenciar Clientes (`/artista/clientes`);
  - Detalhes da Comissão — Artista (`/artista/comissoes/:id`).
- Restritas a `CLIENT`:
  - Minhas Comissões (`/cliente/comissoes`);
  - Nova Comissão / Encomendar (`/cliente/nova`);
  - Detalhes da Comissão — Cliente (`/cliente/comissoes/:id`).
- Estados de carregamento, erro de API e estados vazios nas telas de listagem; botão de tentar novamente presente em Painel do Artista, Gerenciar Clientes, Nova Comissão e Perfil (na lista `Minhas Comissões` do cliente há um link de retorno à própria rota em vez de botão de recarga — ver seção 8).

---

### US14 — Integração frontend com API real (ID14)

**Como** desenvolvedor  
**Quero** integrar o frontend à API real com autenticação  
**Para** consumir e persistir dados verdadeiros com controle de sessão.

Critérios de aceite:

- cliente HTTP Axios com `baseURL: '/api/v1'` (`apps/frontend/src/services/api.ts`);
- token JWT armazenado em `localStorage` e enviado automaticamente via interceptor `Authorization: Bearer <token>`;
- interceptor de resposta extraindo `data` do envelope `{ success, data }` da API;
- `AuthContext` gerenciando usuário, token, login, cadastro e logout local;
- `ProtectedRoute` protegendo rotas por autenticação e `allowedRoles` (redirecionando para `/login` ou `/unauthorized`);
- proxy de desenvolvimento do Vite (`/api` → `http://localhost:3000`) e rewrite de produção na Vercel (`/api/*` → backend Render).

---

### RA5 — Pipeline CI/CD, Segurança de Variáveis e Deploy

### US15 — Variáveis de ambiente seguras (ID15)

**Como** responsável pelo projeto  
**Quero** manter segredos fora do repositório  
**Para** proteger banco de dados e chaves de autenticação.

Critérios de aceite:

- `.env` listado no `.gitignore` e não versionado;
- `DATABASE_URL` e `JWT_SECRET` lidas de variáveis de ambiente;
- `ConfigModule` global carregando `.env` no backend;
- `prisma.config.ts` carregando `.env` (`dotenv/config`) e declarando `datasource.url` via `env('DATABASE_URL')`;
- `FRONTEND_URL` utilizada para configurar o CORS (com padrão local `http://localhost:5173`).

---

### US16 — CI com GitHub Actions e hooks locais (ID16)

**Como** desenvolvedor  
**Quero** validação automática antes do push e antes do merge  
**Para** detectar erros de formatação, lint, tipos, testes e build antes de integrar mudanças.

Critérios de aceite:

- workflow `.github/workflows/ci.yml` configurado no GitHub Actions, disparado em `pull_request` (qualquer alvo de PR), em `push` nas branches `develop` e `main` e manualmente (`workflow_dispatch`);
- instalação reproduzível com `npm ci` em Node 22 (`ubuntu-latest`) com cache de dependências habilitado (`cache: 'npm'` no `actions/setup-node@v4`) e geração do Prisma Client com `DATABASE_URL` fictícia antes das checagens do backend;
- dois jobs em paralelo (`backend` e `frontend`) executando Prettier (`format:check`), ESLint sem `--fix` (`lint`), checagem de tipos (`typecheck`, cobrindo também arquivos de teste), testes automatizados (`test`: Jest no backend e Vitest no frontend) e build de produção (`build`);
- validação local complementar configurada via Lefthook (`lefthook.yml`) no hook `pre-push`, executando o mesmo conjunto de scripts por workspace antes de cada `git push`, com instalação automática dos hooks via script `prepare` da raiz;
- pipeline falhando (status vermelho) quando qualquer etapa de qualquer job falha.

> Notas de operação: os scripts `lint` não modificam arquivos (`--fix` ficou restrito ao script voluntário `lint:fix`), evitando que a CI ou o hook passem silenciosamente por correção automática. O Lefthook roda apenas na máquina local e pode ser contornado manualmente (`git push --no-verify` ou `LEFTHOOK=0 git push`); por isso a CI remota permanece obrigatória como rede de segurança. Para que o GitHub bloqueie também o botão de merge de um Pull Request reprovado, é preciso marcar os status checks `backend` e `frontend` como obrigatórios (*Require status checks to pass before merging*) nas regras de branch (`Settings → Rules` ou `Branches`) de `develop` e `main`.

---

### US17 — Deploy em produção (ID17)

**Como** usuário ou avaliador  
**Quero** acessar a aplicação publicada na nuvem  
**Para** testar o sistema de forma pública e integrada.

Critérios de aceite:

- banco PostgreSQL serverless ativo no Neon;
- backend publicado no Render: `https://commission-track.onrender.com` (base da API em `https://commission-track.onrender.com/api/v1`);
- frontend publicado na Vercel: `https://commission-track.vercel.app`;
- variáveis de ambiente configuradas nos serviços de nuvem (incluindo `DATABASE_URL`, `JWT_SECRET` e `FRONTEND_URL` apontando para o domínio da Vercel no backend);
- frontend acessível online e consumindo a API de produção por meio do rewrite `/api/*`.

> Status conhecido: o Swagger de produção permanece em correção (e desabilitado por configuração quando `NODE_ENV=production`).

---

## 8. Divergências Conhecidas entre Regras de Negócio e Código Atual

As regras deste PRD descrevem o **comportamento de negócio pretendido (alvo)**. Abaixo estão, de forma autocontida (sem depender de arquivos locais não versionados), as divergências identificadas entre essas regras e o código atual, previstas para correção em tarefas futuras:

1. **Criação de comissões e papel do executor (RN01–RN03):** `CommissionsService.create` (`apps/backend/src/commissions/commissions.service.ts:29-47`) decide apenas pelo `role` do autor em vez da intenção expressa no body. Assim, um `ARTIST` sempre vira `artistId` e precisa passar `clientId` de um usuário com `role = CLIENT` (`:45-46`) — **não consegue encomendar de outro `ARTIST`**. No ramo de `CLIENT`, verifica apenas se `artistId` existe (`:33-36`), **sem exigir `role = ARTIST`** (um `CLIENT` pode ser colocado como executor, violando RN02), e ignora `dto.clientId` silenciosamente se enviado junto (em vez de rejeitar ambiguidade com `400`).
2. **Visibilidade por participação (RN05):** `GET /commissions`, `GET /commissions/:id` e `GET /deliveries/:commissionId` ramificam por `role` (`commissions.service.ts:61-85`, `deliveries.service.ts:34-39`): para `role === 'ARTIST'`, filtram/exigem somente `artistId`. Isso atende `CLIENT → ARTIST`, mas impediria um `ARTIST` **solicitante** (`clientId`) de listar, abrir detalhes ou ver entregas do que encomendou. Alvo: autorização de leitura por participação (`clientId === user.id || artistId === user.id`), mantendo `404` para não participantes e gestão (edição, status, entregas, exclusão) restrita ao `artistId`.
3. **Interface para `ARTIST` como solicitante (RN03, RN05):** no frontend, `/cliente/comissoes`, `/cliente/nova` e `/cliente/comissoes/:id` são restritas a `Role.CLIENT` (`App.tsx:41-45`); o menu de `ARTIST` só tem Painel e Clientes (`Header.tsx:41-64`); a única rota de detalhe acessível ao artista (`ArtistaComissaoDetalhes.tsx`) renderiza controles de **executor** (status, formulário de entrega) e campo "Cliente". Além disso, `ClienteNovaComissao.tsx:64` redireciona para `/cliente/comissoes` após criar (rota bloqueada para `ARTIST`).
4. **Autorização em usuários e `role` editável (RN10 — segurança):** `PATCH /users/:id` aceita `role` no `UpdateUserDto` (`update-user.dto.ts:40-42`) e permite ao dono promover a si mesmo (`CLIENT` → `ARTIST`). Mais grave: o controller autoriza qualquer `ARTIST` a operar sobre qualquer `:id` (`users.controller.ts:51,65,72`), permitindo a um artista **ler dados, alterar e-mail/senha/role (`PATCH`) ou excluir (`DELETE`) a conta de outro usuário**, inclusive outro artista. Regra esperada: dono edita apenas o próprio perfil (`name`, `email`, `password`), sem alterar `role`; `ARTIST` não administra terceiros. (Na tela `Perfil.tsx`, o formulário de UI só envia `name` hoje, e o botão "Trocar Senha" está desabilitado.)
5. **Exclusões, integridade referencial e botões de exclusão na UI (RN12):**
   - O banco usa `ON DELETE RESTRICT` nas três FKs (`migration.sql:51-57`), mas `UsersService.remove` e `CommissionsService.remove` não capturam o erro de FK do Prisma (`P2003`), que cai no `HttpExceptionFilter` como **`500` genérico** em vez de `409 Conflict` controlado.
   - Em Gerenciar Clientes (`ArtistaClientes.tsx`), a lista vem de `GET /users/clients` — que retorna **somente clientes que já têm comissão** com o artista (`users.service.ts:34-42`) — e oferece botão **Excluir** que chama `DELETE /users/:id` para apagar a conta global do usuário: na prática **sempre falha (`500`)** por FK e ainda mistura "desvincular cliente" com "excluir conta do sistema".
   - Em Perfil (`Perfil.tsx:44-55`), o botão **Excluir Conta** chama `DELETE /users/:id`, que exige role `ARTIST` (`users.controller.ts:71-73`): para `CLIENT` falha sempre com **`403`**; para `ARTIST` com comissões falha com `500`. Após editar o nome no Perfil (`:35-36`), apenas o estado local da página muda — `user` do `AuthContext` e o nome no `Header` permanecem antigos até novo login/releitura do storage.
6. **Exposição de dados de usuários:** `GET /users` (`users.controller.ts:33-37`) é acessível a qualquer usuário autenticado e retorna nome, e-mail, papel e datas de **todos** os usuários; a tela `ClienteNovaComissao` o consome e filtra `role === 'ARTIST'` no navegador (`ClienteNovaComissao.tsx:29-30`). Alvo: endpoint dedicado de listagem de artistas com campos mínimos (ou restrição adequada de `GET /users`).
7. **Contrato de dados e serialização:**
   - `GET /commissions` inclui apenas a relação `client` no `include` (`commissions.service.ts:62-64`), sem `artist`, fazendo a lista `ClienteComissoes.tsx:109` exibir sempre `Artista: ---` (o detalhe em `GET /commissions/:id` inclui `artist` e mostra o nome corretamente). Os testes unitários do frontend mascaram isso ao mockar `artist` na listagem.
   - `DELETE` retorna formatos diferentes: `DELETE /users/:id` devolve o usuário removido (`data` presente), enquanto `DELETE /commissions/:id` retorna `{ "success": true }` sem chave `data` (`commissions.service.ts:121` não faz `return`).
   - `price` (`Decimal(10,2)`) é serializado como **string** no JSON (ex.: `"150"`), enquanto o tipo `Commission.price` do frontend é `number` (`types/api.ts:60`). A exibição funciona porque usa `Number(commission.price)`, mas operações diretas como `price + 10` concatenariam strings.
8. **Validação de cadastro (RN10):** `RegisterDto` (`register.dto.ts:11-34`) exige e-mail válido e senha forte, mas não possui `@MaxLength(100)` em `name` nem `@MaxLength(255)` em `email`, diferentemente de `CreateUserDto` e `UpdateUserDto`.
9. **Estados de carregamento/erro pontuais na UI:** em `ClienteComissoes.tsx:36-47`, a tela de erro da listagem exibe apenas um `<Link to="/cliente/comissoes">` apontando para a própria rota — clicar não remonta o componente nem reexecuta o `useEffect`, então não recarrega os dados (diferente de `ArtistaPainel` e `ArtistaClientes`, que têm `handleRetry` real). Em `ArtistaPainel.tsx:45-53`, falha ao mudar status preenche `apiError` e troca a lista inteira pela tela cheia de erro.
10. **Swagger (`ID12`):** Swagger está **em correção** (relato do autor). Adicionalmente, `main.ts:25-27` só registra o Swagger quando `NODE_ENV !== 'production'`, o que por si só já faz `https://commission-track.onrender.com/api/docs` responder `404` no Render enquanto essa condição permanecer.

---

## 9. Métricas de Sucesso

O sistema é considerado bem-sucedido em sua etapa atual quando, de forma verificável:

- **Build e tipos:** `npm run build -w apps/backend` e `npm run build -w apps/frontend` compilam sem erros, e `npm run typecheck -w apps/backend` e `npm run typecheck -w apps/frontend` validam também os arquivos de teste;
- **Testes:** `npm run test -w apps/backend` e `npm run test -w apps/frontend` passam integralmente (em Node 22 LTS — como na CI — e em versões recentes como Node 26, com `npx prisma generate` executado, conforme nota na US11);
- **Qualidade estática:** `npm run lint` (ESLint sem `--fix`) e `npm run format:check` (Prettier) passam sem erros tanto localmente (via hook `pre-push` do Lefthook) quanto na CI;
- **CI:** workflow do GitHub Actions termina com status de sucesso nos jobs `backend` e `frontend` em Pull Requests e pushes em `develop`/`main`;
- **Persistência e regras:** migrations aplicadas no Neon, endpoints CRUD respondendo sob `/api/v1` com envelope padrão e regras de domínio (RN01–RN12) atendidas após correção das divergências da seção 8;
- **Autenticação:** registro, login, proteção por JWT e por role funcionando nas rotas protegidas e no `ProtectedRoute` do frontend;
- **Frontend integrado:** telas de artista e cliente consumindo a API com tratamento de carregamento e erro;
- **Deploy:** `https://commission-track.vercel.app` carregando e consumindo com sucesso `https://commission-track.onrender.com/api/v1`.

---

## 10. Escopo

### 10.1 Incluído no MVP atual

- Monorepo (`apps/backend`, `apps/frontend`, `docs`), documentação PRD/SDD com diagrama ER e checklist de IDs;
- Backlog rastreável e fluxo GitFlow com Pull Requests;
- Cadastro e login com JWT, hash bcrypt e autorização por roles/ownership;
- Gestão de usuários/perfil, comissões (dados, valores, prazos e status) e entregas via URL;
- Interface web React para visitantes, artistas e clientes integrada à API real;
- Padronização de respostas e tratamento global de exceções;
- Testes automatizados de backend (Jest) e frontend (Vitest), com checagem de tipos completa (incluindo testes) e verificações Prettier/ESLint;
- CI com GitHub Actions cobrindo Prettier, ESLint sem `--fix`, typecheck, testes e builds de backend e frontend, complementada por Git hook local `pre-push` (Lefthook);
- Deploy do frontend na Vercel, backend no Render e banco PostgreSQL no Neon.

### 10.2 Fora de escopo nesta fase / evoluções futuras

- Processamento financeiro real de pagamentos (gateway de pagamento, cobranças, comprovantes): hoje existe apenas o status `WAITING_PAYMENT`;
- Upload direto/armazenamento próprio de arquivos de arte: a entrega registra apenas `fileUrl` informada;
- Refresh tokens, revogação de sessão no servidor e endpoint de logout server-side;
- Soft delete / arquivamento histórico avançado de usuários e comissões;
- Notificações automáticas (e-mail ou em tempo real);
- Swagger público em produção (em correção; hoje desabilitado por configuração quando `NODE_ENV=production`).
