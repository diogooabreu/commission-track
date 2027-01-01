# SDD — Software Design Document (CommissionTrack)

Documento de design de software da plataforma **CommissionTrack**. Descreve a arquitetura, o modelo de dados, as decisões técnicas e o contrato da API (regra de negócio alvo), indicando explicitamente os pontos em que o código atual ainda diverge da regra alvo.

---

## 1. Visão de Arquitetura

### 1.1 Stack e componentes

- **Backend:** NestJS 11 (Node.js, TypeScript), Prisma ORM 7 com `PrismaClient` e adapter `PrismaNeon`, autenticação JWT com Passport (`@nestjs/passport` + `passport-jwt`).
- **Banco de dados:** PostgreSQL serverless no **Neon**, acessado pela aplicação por meio do driver adapter `@prisma/adapter-neon` (protocolo serverless/WebSocket do Neon).
- **Frontend:** React 19, Vite 8, TypeScript, Tailwind CSS 4, React Router 7 e Axios.
- **Qualidade e automação:** ESLint, Prettier, checagem de tipos TypeScript completa (incluindo testes), Jest (backend), Vitest + Testing Library (frontend), Lefthook (Git hook local `pre-push`) e GitHub Actions (CI remota).
- **Deploy:**
  - Banco: Neon (cloud);
  - Backend: Render — `https://commission-track.onrender.com` (base `/api/v1`);
  - Frontend: Vercel — `https://commission-track.vercel.app` (rewrite `/api/*` para o backend no Render).

```mermaid
flowchart LR
    U["Usuário (ARTIST ou CLIENT)"] --> FE["SPA React + Vite<br/>(React Router / Axios)"]
    FE -->|"/api/v1 (dev: proxy Vite)"| API["API NestJS<br/>Prefixo global /api/v1"]
    FE -->|"/api/* (prod: rewrite Vercel)"| API
    API --> G["Guards: JwtAuthGuard + RolesGuard<br/>+ ValidationPipe"]
    G --> S["Services de domínio<br/>(regras e ownership)"]
    S --> P["PrismaClient 7<br/>com adapter PrismaNeon"]
    P --> DB[("PostgreSQL Neon")]
```

### 1.2 Comunicação Frontend ↔ Backend

- **Base URL da API local:** `http://localhost:3000/api/v1`.
- **Base URL da API em produção:** `https://commission-track.onrender.com/api/v1`.
- No código do frontend (`apps/frontend/src/services/api.ts:4`), o Axios usa `baseURL: '/api/v1'` (caminho relativo):
  - **Local:** o servidor de desenvolvimento do Vite redireciona `/api` para `http://localhost:3000` (`apps/frontend/vite.config.ts:7-13`), sem necessidade de `.env` no frontend.
  - **Produção (Vercel):** os rewrites em `apps/frontend/vercel.json` (e `vercel.json` na raiz) redirecionam `/api/(.*)` para `https://commission-track.onrender.com/api/$1`.
- O Axios possui dois interceptors em `api.ts`:
  - **Request (`api.ts:8-14`):** injeta `Authorization: Bearer <token>` lido de `localStorage.getItem('token')`.
  - **Response (`api.ts:16-22`):** quando a resposta contém `success === true` e a chave `data`, substitui `response.data` pelo conteúdo de `response.data.data` (entrega diretamente o payload interno para as páginas).

---

## 2. Estrutura Modular e Fluxo de Requisição no Backend

### 2.1 Módulos e camadas (`apps/backend/src`)

| Módulo / Pasta | Responsabilidade | Arquivos principais |
| --- | --- | --- |
| `main.ts` | Bootstrap NestJS, CORS, prefixo global `/api/v1`, Swagger, pipes/interceptors/filters globais e porta | `src/main.ts` |
| `config` | `ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' })` (`config.module.ts:6-9`) | `src/config/config.module.ts` |
| `prisma` | `PrismaService` global herdando de `PrismaClient`, conectado via `PrismaNeon` (`prisma.service.ts:7-16`) | `src/prisma/prisma.module.ts`, `prisma.service.ts` |
| `auth` | Registro, login, assinatura/validação de JWT, `JwtAuthGuard`, `RolesGuard`, decorator `@Roles`, `JwtStrategy` | `src/auth/*` |
| `users` | Perfil autenticado (`/users/me`), listagem, clientes do artista, detalhes, atualização e remoção de usuários | `src/users/*` |
| `commissions` | Criação, listagem filtrada, detalhes, atualização de dados e status, remoção de comissões | `src/commissions/*` |
| `deliveries` | Registro de entregas por URL e listagem de entregas por comissão | `src/deliveries/*` |
| `common` | `ResponseInterceptor`, `HttpExceptionFilter` e decorator customizado `IsFutureDate` | `src/common/*` |

Cada domínio segue a separação: **Module → Controller (HTTP, Guards, extração de `req.user` e params) → Service (regras de negócio, ownership e chamadas Prisma) → PostgreSQL**.

### 2.2 Fluxo de uma requisição autenticada

1. Requisição chega em `/api/v1/<recurso>` (`main.ts:15`).
2. `ValidationPipe` global (`main.ts:29-35`) valida e transforma o body conforme o DTO, com `whitelist: true` (remove propriedades sem decorator), `forbidNonWhitelisted: true` (rejeita com `400` propriedades desconhecidas enviadas no body) e `transform: true`.
3. `JwtAuthGuard` aciona `JwtStrategy` (`auth/strategies/jwt.strategy.ts:16-24`):
   - extrai Bearer token do header `Authorization`;
   - valida assinatura com `JWT_SECRET` e expiração (`ignoreExpiration: false`);
   - **consulta o usuário no banco a cada requisição** via `AuthService.validateUser(payload.sub)` (que chama `UsersService.findOne`); se não existir, lança `401`;
   - remove `password` e anexa o usuário público a `req.user`.
4. Se a rota possuir `RolesGuard` + `@Roles(...)`, verifica se `req.user.role` está entre os papéis permitidos (falha → `403`).
5. Controller chama o Service passando dados do DTO e o `id`/`role` do usuário autenticado (`req.user`), nunca confiando cegamente no identificador de dono enviado pelo cliente.
6. Services aplicam checagens de **ownership** (existência, `404` ou `403` conforme a operação) e executam queries via `PrismaService`.
7. `ResponseInterceptor` (`common/interceptors/response.interceptor.ts:13-16`) envolve o retorno em `{ success: true, data: ... }`.
8. Exceções são capturadas pelo `HttpExceptionFilter` global (`common/filters/http-exception.filter.ts:27-43`).

---

## 3. Modelagem de Dados

Fonte de verdade do schema: `apps/backend/prisma/schema.prisma` e migration `apps/backend/prisma/migrations/20260607205502_init/migration.sql`.

### 3.1 Diagrama ER (Mermaid)

> Nota: no banco PostgreSQL gerado, as colunas `id`, `clientId`, `artistId` e `commissionId` têm tipo físico `TEXT` armazenando strings UUID (geradas com `uuid()` pela aplicação/Prisma). `price` é `DECIMAL(10, 2)`. No diagrama, `uuid` e `Decimal` indicam os tipos lógicos do domínio.

```mermaid
erDiagram
    USER {
        uuid id PK
        string name
        string email UK "UNIQUE"
        string password "Hash bcrypt"
        Role role "ARTIST ou CLIENT"
        datetime createdAt
        datetime updatedAt
    }

    COMMISSION {
        uuid id PK
        string title
        string description
        Decimal price "DECIMAL(10,2), minimo 0.01"
        Status status "default PENDING"
        datetime deadline "nullable (opcional, futuro)"
        uuid clientId FK "solicitante"
        uuid artistId FK "executor (ARTIST)"
        datetime createdAt
        datetime updatedAt
    }

    DELIVERY {
        uuid id PK
        string fileUrl
        string notes "nullable"
        uuid commissionId FK
        datetime createdAt
    }

    USER ||--o{ COMMISSION : "solicitante (clientId)"
    USER ||--o{ COMMISSION : "executor (artistId)"
    COMMISSION ||--o{ DELIVERY : "possui"
```

Enums do Prisma:

```text
Role:   ARTIST | CLIENT
Status: PENDING | IN_PROGRESS | WAITING_PAYMENT | COMPLETED | CANCELLED
```

### 3.2 Dicionário de Entidades

#### USER

Representa usuários autenticados do sistema. Um mesmo modelo atende clientes e artistas, diferenciados pelo campo `role`. O usuário pode ter duas relações distintas com `Commission` (`commissionsAsClient` e `commissionsAsArtist` no schema Prisma).

| Campo | Tipo | Obrigatório | Descrição |
| --- | --- | --- | --- |
| `id` | string (UUID) | sim | Identificador único (`@default(uuid())`) |
| `name` | string | sim | Nome de exibição (regra alvo: máx. 100 caracteres — aplicado em `CreateUserDto`/`UpdateUserDto`; `RegisterDto` ainda não possui `@MaxLength`, ver seção 7) |
| `email` | string | sim | E-mail único (`@unique`), normalizado para lowercase nos fluxos de escrita/login |
| `password` | string | sim | Hash bcrypt da senha (nunca retornado nas respostas públicas; queries usam `omit: { password: true }` ou seleção explícita) |
| `role` | enum `Role` | sim | `ARTIST` ou `CLIENT` |
| `createdAt` | datetime | sim | Data de criação (`@default(now())`) |
| `updatedAt` | datetime | sim | Data da última atualização (`@updatedAt`) |

#### COMMISSION

Representa um pedido de comissão artística. Possui duas FKs para `User`, com nomes históricos cujos papéis de negócio são:

- **`clientId` — Solicitante/comprador:** quem encomenda a comissão. Pode ser usuário `CLIENT` **ou** `ARTIST` (quando um artista encomenda de outro artista).
- **`artistId` — Executor/prestador:** artista responsável por executar o trabalho. **Deve ser sempre** usuário com `role = ARTIST`.

| Campo | Tipo | Obrigatório | Descrição |
| --- | --- | --- | --- |
| `id` | string (UUID) | sim | Identificador único |
| `title` | string | sim | Título da comissão (máx. 200 caracteres) |
| `description` | string | sim | Detalhes/briefing (máx. 2000 caracteres) |
| `price` | `Decimal(10,2)` | sim | Valor (mínimo `0.01` na validação). No JSON de resposta do Prisma, `Decimal` é serializado como **string** (ex.: `"150"`) |
| `status` | enum `Status` | sim | Status atual (default `PENDING` no banco) |
| `deadline` | datetime | não | Prazo de entrega (ISO 8601, futura quando informada; pode ser `null`) |
| `clientId` | string (UUID) | sim | FK do solicitante (`User.id`) |
| `artistId` | string (UUID) | sim | FK do artista executor (`User.id`, role `ARTIST`) |
| `createdAt` | datetime | sim | Data de criação |
| `updatedAt` | datetime | sim | Data de atualização |

Relações de retorno do Prisma:

- `client` (`commissions.service.ts:128`): em `findById` e `findOne` inclui `client { id, name, email }` e `artist { id, name, email }`;
- na listagem `findAll` (`commissions.service.ts:62-64,67,73`), o `include` atual retorna **apenas `client`**, não `artist`.

#### DELIVERY

Representa uma entrega (versão/revisão do trabalho) registrada por URL para uma comissão.

| Campo | Tipo | Obrigatório | Descrição |
| --- | --- | --- | --- |
| `id` | string (UUID) | sim | Identificador único |
| `fileUrl` | string | sim | URL válida do arquivo entregue (`@IsUrl`) |
| `notes` | string | não | Observações sobre a entrega (máx. 500 caracteres; `null` no banco quando omitida) |
| `commissionId` | string (UUID) | sim | FK da comissão à qual pertence |
| `createdAt` | datetime | sim | Data de envio/registro |

### 3.3 Integridade: Constraints no Banco vs. Validações na Aplicação

É importante distinguir o que é garantido pelo banco do que é garantido apenas na camada NestJS.

**Constraints e defaults existentes no banco (migration SQL):**

- Chaves primárias (`id`) nas três tabelas;
- Índice único em `User.email` (`User_email_key`);
- Tipos enum nativos PostgreSQL `Role` e `Status`;
- Default `CURRENT_TIMESTAMP` em `createdAt` e default `'PENDING'` em `Commission.status`;
- Chaves estrangeiras com **`ON DELETE RESTRICT`** e `ON UPDATE CASCADE`:
  - `Commission.clientId → User.id` (`RESTRICT`);
  - `Commission.artistId → User.id` (`RESTRICT`);
  - `Delivery.commissionId → Commission.id` (`RESTRICT`).

**Não existem constraints `CHECK` no banco** para `price > 0` nem para `deadline`. Essas regras são validadas **somente nos DTOs da aplicação**:

| Campo / Regra | Validação na aplicação | Onde |
| --- | --- | --- |
| `email` único e normalizado | `@IsEmail()`, `@MaxLength(255)` em `CreateUserDto`/`UpdateUserDto` (ausente no `RegisterDto`), `trim().toLowerCase()` no service e tratamento de `P2002` → `409` | `UsersService.create/update`, `AuthService.login`, `AuthService.register` |
| Senha forte | `@MinLength(8)`, regex minúscula, regex maiúscula, regex número | `RegisterDto`, `UpdateUserDto` |
| `price >= 0.01` | `@IsNumber()`, `@Min(0.01)` | `CreateCommissionDto`, `UpdateCommissionDto` |
| `deadline` futura | `@IsDateString()`, `@IsOptional()`, `@IsFutureDate()` — compara `new Date(deadline) > new Date()` (horário atual da requisição, e não `createdAt`) | `is-future-date.decorator.ts:10-15` |
| Tamanhos máximos | `title` ≤ 200, `description` ≤ 2000, `notes` ≤ 500, `name` ≤ 100 (apenas em `CreateUserDto`/`UpdateUserDto`) | DTOs de `commissions`, `users`, `deliveries` |
| Formatos de IDs | `@IsUUID('4')` em `clientId`, `artistId` e `commissionId` no body | DTOs de `commissions` e `deliveries` (path params são `string` sem `@IsUUID`) |
| Papel do executor (`artistId` é `ARTIST`) | Regra de domínio (RN02 do PRD) — **ainda incompleta no service atual** (ver seção 7) | `CommissionsService.create` |
| Exclusão sem vínculos (`ON DELETE RESTRICT`) | Hoje a violação de FK não é convertida em exceção HTTP específica: cai no `500` genérico do filtro (ver seção 7) | `UsersService.remove`, `CommissionsService.remove` |

---

## 4. Justificativa Arquitetural

- **User unificado (`role` em vez de tabelas `Artist` e `Client` separadas):** simplifica autenticação JWT, unicidade global de e-mail, perfil e guards; permite modelar tanto usuários `CLIENT` quanto `ARTIST` com o mesmo fluxo de cadastro/login. Como um `ARTIST` também pode encomendar de outro `ARTIST`, a FK `clientId` representa o papel de **solicitante naquela comissão** (e não necessariamente o papel global `CLIENT` do usuário).
- **Role-based access control (Guards NestJS 11):** `RolesGuard` + metadados `@Roles` centralizam restrições grossas por papel (`ARTIST`/`CLIENT`) nas rotas, mantendo o código dos controllers declarativo.
- **Ownership validado na camada de Service:** permissões finas (por exemplo, só o executor daquela comissão pode entregar/editar) dependem do registro do banco e ficam nos Services, junto das queries, em vez de lógica duplicada em controllers.
- **Delivery separado:** permite múltiplas entregas/revisões por comissão (1:N), guardando histórico cronológico por `createdAt` sem sobrescrever a entrega anterior.
- **Commission como entidade central:** concentra os dois vínculos 1:N com `User` (solicitante e executor) e o 1:N com `Delivery`.
- **Prisma 7 com driver adapter (`PrismaNeon`):** o Prisma 7 exige um driver adapter para conexão direta. Como o banco alvo é Neon serverless, o projeto instanciou `new PrismaNeon({ connectionString })` em `PrismaService` (`prisma.service.ts:9-11`, com `import 'dotenv/config'` na linha 1 e `$connect()` em `onModuleInit` nas linhas 14-16). Isso implica que a conexão de runtime da API passa pelo protocolo do driver serverless do Neon (diferente do Prisma CLI, que usa conexão PostgreSQL padrão via `prisma.config.ts` para migrations).

---

## 5. Contrato da API

### 5.1 Convenções gerais

- **Base URL local:** `http://localhost:3000/api/v1`
- **Base URL produção:** `https://commission-track.onrender.com/api/v1`
- **Autenticação:** header `Authorization: Bearer <accessToken>` nas rotas protegidas por `JwtAuthGuard`.
- **Validade do token:** `7d` (hardcoded em `auth/auth.module.ts:18`); payload contém `{ sub: user.id, email: user.email, role: user.role }` (`auth.service.ts:44`).
- **Formato de IDs nas URLs:** parâmetros `:id` e `:commissionId` são recebidos como `string` (sem `ParseUUIDPipe`), sendo validados indiretamente na consulta ao banco.
- **Convenção dos exemplos:** salvo indicação contrária, os JSONs de **Response** apresentados abaixo mostram o conteúdo que vem dentro da chave `data` do envelope padrão.

### 5.2 Padrão de resposta

**Sucesso** — aplicado pelo `ResponseInterceptor` (`common/interceptors/response.interceptor.ts:13-16`):

```json
{
  "success": true,
  "data": {}
}
```

Observação: quando um service retorna `undefined` (ex.: `CommissionsService.remove`), a serialização JSON do Express omite a chave `data` com valor `undefined`, resultando em `{ "success": true }`.

**Erro** — aplicado pelo `HttpExceptionFilter` (`common/filters/http-exception.filter.ts:27-43`):

```json
{
  "success": false,
  "statusCode": 400,
  "message": [
    "O título é obrigatório"
  ],
  "timestamp": "2027-01-01T12:00:00.000Z",
  "path": "/api/v1/commissions"
}
```

- `message` é **sempre um array de strings** (mensagens de `ValidationPipe` vêm como múltiplos itens; mensagens de exceções de negócio vêm em array com 1 item).
- Exceções que não herdam de `HttpException` (erros inesperados, violações de FK do driver, etc.) retornam `500` com `message: ["Internal server error"]`.

### 5.3 Códigos de status HTTP

| Status | Quando ocorre |
| --- | --- |
| `200` | Sucesso em `GET`, `PATCH` e `DELETE` (padrão NestJS quando não configurado `@HttpCode`) |
| `201` | Sucesso em `POST` (padrão NestJS) |
| `400` | Falha de validação de DTO (`ValidationPipe`), campo obrigatório de negócio ausente, data não futura, papel inválido na regra de criação (`BadRequestException`) |
| `401` | Ausência de token, token inválido/expirado, usuário do token não encontrado no banco, ou credenciais inválidas no login |
| `403` | Role não autorizada pelo `RolesGuard` ou usuário autenticado tentando ação de propriedade alheia (`ForbiddenException`) |
| `404` | Recurso inexistente — ou acesso de leitura negado por ownership em rotas que ocultam existência (`NotFoundException`, usado para anti-enumeração em detalhes/entregas de comissão) |
| `409` | E-mail já cadastrado (`P2002` convertido em `ConflictException` em `create`/`update` de usuário) |
| `500` | Erro interno não mapeado — hoje inclui violação de FK `ON DELETE RESTRICT` em exclusões bloqueadas |

### 5.4 Autorização por rota — visão consolidada

| Método e rota (sob `/api/v1`) | Guards / Role na rota | Checagem adicional de ownership |
| --- | --- | --- |
| `POST /auth/register` | Pública | — |
| `POST /auth/login` | Pública | — |
| `GET /users/me` | `JwtAuthGuard` | Retorna `req.user` do token |
| `GET /users` | `JwtAuthGuard` (qualquer role autenticada) | — |
| `GET /users/clients` | `JwtAuthGuard` + `RolesGuard` (`ARTIST`) | Filtra pelo `id` do artista logado |
| `GET /users/:id` | `JwtAuthGuard` | `ARTIST` (qualquer id) ou dono (`user.id === :id`), senão `403` |
| `PATCH /users/:id` | `JwtAuthGuard` | `ARTIST` (qualquer id) ou dono (`user.id === :id`), senão `403` |
| `DELETE /users/:id` | `JwtAuthGuard` + `RolesGuard` (`ARTIST`) | Não restringe o alvo a `CLIENT` na implementação atual |
| `POST /commissions` | `JwtAuthGuard` + `RolesGuard` (`ARTIST`, `CLIENT`) | Deriva participantes da regra de criação (ver divergência na seção do endpoint) |
| `GET /commissions` | `JwtAuthGuard` | Filtra conforme `role` (ver endpoint) |
| `GET /commissions/:id` | `JwtAuthGuard` | Conforme `role` (ver divergência no endpoint) |
| `PATCH /commissions/:id` | `JwtAuthGuard` + `RolesGuard` (`ARTIST`) | Deve ser o executor (`commission.artistId === user.id`), senão `403` |
| `PATCH /commissions/:id/status` | `JwtAuthGuard` + `RolesGuard` (`ARTIST`) | Deve ser o executor (`commission.artistId === user.id`), senão `403` |
| `DELETE /commissions/:id` | `JwtAuthGuard` + `RolesGuard` (`ARTIST`) | Deve ser o executor (`commission.artistId === user.id`), senão `403` |
| `POST /deliveries` | `JwtAuthGuard` + `RolesGuard` (`ARTIST`) | Deve ser o executor da comissão (`commission.artistId === user.id`), senão `403` |
| `GET /deliveries/:commissionId` | `JwtAuthGuard` | Conforme `role` (ver divergência no endpoint) |

---

### 5.5 Auth Module

#### POST /auth/register

Cria um novo usuário no sistema.

- **Permissão:** pública
- **Status de sucesso:** `201`

**Request:**

```json
{
  "name": "Ana Souza",
  "email": "ana@example.com",
  "password": "SenhaForte123",
  "role": "ARTIST"
}
```

Validações implementadas hoje no `RegisterDto` (`auth/dto/register.dto.ts:11-35`):

- `name`: string obrigatória e não vazia (`@IsString`, `@IsNotEmpty`) — **não possui `@MaxLength` hoje** (regra alvo da RN10: máx. 100 caracteres);
- `email`: e-mail válido (`@IsEmail`) — **não possui `@MaxLength` hoje** (regra alvo da RN10: máx. 255 caracteres), único (`409` `"Email já cadastrado"` se duplicado; convertido para minúsculas e sem espaços externos em `UsersService.create` e na busca do login);
- `password`: mínimo 8 caracteres (`@MinLength(8)`), contendo letra minúscula, letra maiúscula e número (`@Matches`);
- `role`: enum `ARTIST` ou `CLIENT` (`@IsEnum`).

**Response (`data`):**

```json
{
  "id": "7f8c2e10-1234-4abc-9def-1234567890ab",
  "name": "Ana Souza",
  "email": "ana@example.com",
  "role": "ARTIST",
  "createdAt": "2027-01-01T12:00:00.000Z",
  "updatedAt": "2027-01-01T12:00:00.000Z"
}
```

**Erros possíveis:** `400` (validação), `409` (`"Email já cadastrado"`).

> Nota: não existe endpoint `POST /users` público para criar usuário (`CreateUserDto` existe em `users/dto` e exporta o enum `Role`, mas a rota de criação de contas é `/auth/register`). Também não existe endpoint de logout no backend: o logout é feito no frontend limpando `localStorage`.

#### POST /auth/login

Autentica o usuário e retorna o token JWT (`auth.service.ts:31-47`).

- **Permissão:** pública
- **Status de sucesso:** `200`

**Request:**

```json
{
  "email": "ana@example.com",
  "password": "SenhaForte123"
}
```

**Response (`data`):**

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

**Erros possíveis:** `400` (email/senha em branco ou inválidos no `LoginDto`), `401` (`"Invalid credentials"` para e-mail inexistente ou senha incorreta). O e-mail é normalizado com `.toLowerCase().trim()` antes da busca.

---

### 5.6 User Module

#### GET /users/me

Retorna os dados do usuário autenticado (`users.controller.ts:27-31`). O objeto é o resultado de `UsersService.findOne` (`omit: { password: true }`) anexado a `req.user` pela `JwtStrategy`.

- **Permissão:** `AUTHENTICATED` (`JwtAuthGuard`)
- **Status de sucesso:** `200`

**Response (`data`):**

```json
{
  "id": "7f8c2e10-1234-4abc-9def-1234567890ab",
  "name": "Ana Souza",
  "email": "ana@example.com",
  "role": "ARTIST",
  "createdAt": "2027-01-01T12:00:00.000Z",
  "updatedAt": "2027-01-01T12:00:00.000Z"
}
```

#### GET /users

Lista todos os usuários cadastrados, sem o campo `password` (`users.service.ts:30-32`).

- **Permissão implementada:** `AUTHENTICATED` (qualquer usuário autenticado, inclusive `CLIENT`)
- **Uso atual no frontend:** `ClienteNovaComissao.tsx:29-30` consome `GET /users` e filtra no cliente (`u.role === 'ARTIST'`) para montar o seletor de artistas ao criar comissão.
- **Observação de segurança/privacidade:** a rota expõe nome e e-mail de **todos** os usuários para qualquer autenticado. Restringir escopo/exposição é um ponto de melhoria registrado na seção 7.

**Response (`data`):**

```json
[
  {
    "id": "7f8c2e10-1234-4abc-9def-1234567890ab",
    "name": "Ana Souza",
    "email": "ana@example.com",
    "role": "ARTIST",
    "createdAt": "2027-01-01T12:00:00.000Z",
    "updatedAt": "2027-01-01T12:00:00.000Z"
  }
]
```

#### GET /users/clients

Retorna os usuários com `role = CLIENT` que possuem ao menos uma comissão em que `artistId` seja o artista autenticado (`users.service.ts:34-42` — `commissionsAsClient: { some: { artistId } }`). Clientes que se cadastraram mas nunca encomendaram daquele artista **não** aparecem.

- **Permissão:** `ARTIST` (`JwtAuthGuard` + `RolesGuard`)
- **Status de sucesso:** `200`

**Response (`data`):**

Array de objetos `User` públicos (inclui `id`, `name`, `email`, `role: "CLIENT"`, `createdAt`, `updatedAt`).

#### GET /users/:id

Retorna os dados públicos de um usuário específico.

- **Permissão implementada:** `JwtAuthGuard`, com checagem manual no controller (`users.controller.ts:49-55`): permitido se `req.user.role === 'ARTIST'` **ou** `req.user.id === :id`. Caso contrário, `403` (ou seja, qualquer `ARTIST` pode consultar dados de qualquer outro usuário, inclusive outros artistas).
- **Status de sucesso:** `200`

**Response (`data`):**

Objeto `User` público (`id`, `name`, `email`, `role`, `createdAt`, `updatedAt`).

**Erros possíveis:** `401`, `403` (CLIENT tentando ver outro usuário), `404` (`"User not found"`).

#### PATCH /users/:id

Atualiza dados de perfil. A senha, quando enviada, é re-hasheada com bcrypt antes de salvar (`users.service.ts:70-72`). A resposta omite `password`.

- **Permissão:** `JwtAuthGuard`, com checagem manual: `ARTIST` (qualquer usuário) ou dono (`user.id === id`), senão `403` (`users.controller.ts:64-68`).
- **Status de sucesso:** `200`

**Request — campos aceitos pelo `UpdateUserDto` hoje:**

Todos opcionais, mas sujeitos a validação quando presentes:

```json
{
  "name": "Novo nome",
  "email": "novoemail@example.com",
  "password": "NovaSenha123",
  "role": "CLIENT"
}
```

**Response (`data`):**

Objeto `User` atualizado, sem `password`.

**Erros possíveis:** `400` (campos inválidos), `401`, `403`, `404`, `409` (`"Update failed"` em conflito de e-mail).

> **Alertas de segurança — divergências graves da regra esperada:**
> 1. **Auto-escalação de papel:** o DTO aceita `role` e o dono pode alterar o próprio papel (`CLIENT` → `ARTIST`) (`update-user.dto.ts:40-42`, `users.controller.ts:64-68`, `users.service.ts:76`). Como a `JwtStrategy` relê o banco a cada request, o novo papel vale imediatamente na API (no frontend, `AuthContext` só atualiza `role` no próximo login, pois lê `user` do `localStorage` — `AuthContext.tsx:37`).
> 2. **Edição horizontal por qualquer `ARTIST`:** a checagem `user.role !== Role.ARTIST && user.id !== id` (`users.controller.ts:65`) deixa **qualquer usuário com papel `ARTIST` editar qualquer outro usuário** — incluindo `email` e `password` de outro artista (`UpdateUserDto` aceita `password` e `users.service.ts:70-72` faz o hash). Isso permite sequestro de conta de terceiros.
>
> Regra esperada: perfil só pode ser editado pelo **dono** (`user.id === id`); `role` não deve ser aceito neste DTO (com `forbidNonWhitelisted: true`, remover `role` do DTO faz envios com `role` falharem com `400`). Ver seção 7.

#### DELETE /users/:id

Remove um usuário do banco.

- **Permissão implementada:** `ARTIST` (`RolesGuard`), sem restrição de alvo: **qualquer `ARTIST` pode excluir a conta de outro `ARTIST` ou de qualquer `CLIENT`** (`users.controller.ts:71-75`), bastando que não haja vínculos de FK bloqueando.
- **Status de sucesso:** `200`

**Response real hoje (`data`)** — retorna os dados do usuário deletado (`users.service.ts:89-92`), e não uma mensagem textual:

```json
{
  "id": "uuid",
  "name": "string",
  "email": "string",
  "role": "CLIENT",
  "createdAt": "datetime",
  "updatedAt": "datetime"
}
```

> **Limitação atual:** se o usuário possuir comissões (como `clientId` ou `artistId`), a FK `ON DELETE RESTRICT` bloqueia a exclusão e o endpoint responde **`500`** (em vez de `409`).

---

### 5.7 Commission Module

#### Modelo de participantes na criação (contrato de negócio alvo)

Regra de domínio definida no PRD (RN01–RN03):

- `clientId` é o **solicitante** (`CLIENT` ou `ARTIST`);
- `artistId` é o **executor** (obrigatoriamente `role = ARTIST`);
- ambos os perfis (`ARTIST` e `CLIENT`) podem criar comissões (`POST /commissions` aceita `@Roles(Role.ARTIST, Role.CLIENT)`).

Para que a intenção de criação não seja ambígua quando o autor é `ARTIST` (que pode ser executor ou solicitante), a **regra de contrato alvo** é:

1. **`artistId` informado no body** (e `clientId` omitido):
   - Significa: "o autor autenticado está encomendando de um artista".
   - `clientId` gravado = `id` do usuário autenticado (seja ele `CLIENT` ou `ARTIST`).
   - `artistId` gravado = `artistId` informado (que **deve** existir e ter `role = ARTIST`).
2. **`clientId` informado no body** (e `artistId` omitido) **por um autor `ARTIST`:**
   - Significa: "o artista autenticado está criando/registrando uma comissão para este cliente, sendo ele mesmo o executor".
   - `clientId` gravado = `clientId` informado (que deve existir e ter `role = CLIENT`).
   - `artistId` gravado = `id` do usuário autenticado.
   - Se um autor com `role = CLIENT` enviar `clientId` (em vez de `artistId`), a requisição deve ser rejeitada (`400`).
3. **Nenhum dos dois, ou ambos simultaneamente:** rejeitar com `400` para evitar ambiguidade.

#### POST /commissions

- **Permissão:** `ARTIST` ou `CLIENT` (`commissions.controller.ts:30-35`)
- **Status de sucesso:** `201`

**Request (exemplos):**

Cenário A — Cliente ou artista encomendando de Ana (artista executor):

```json
{
  "title": "Portrait",
  "description": "Half body portrait",
  "price": 150.00,
  "deadline": "2028-06-30T23:59:59.000Z",
  "artistId": "f47ac10b-58cc-4372-a567-0e02b2c3d479"
}
```

Cenário B — Artista logado criando comissão para um cliente João:

```json
{
  "title": "Character sheet",
  "description": "Full body + expressions",
  "price": 250.00,
  "deadline": "2028-07-15T23:59:59.000Z",
  "clientId": "550e8400-e29b-41d4-a716-446655440000"
}
```

Campos do DTO (`CreateCommissionDto`):

- `title`: string obrigatória não vazia (`@IsNotEmpty`), máx. 200 caracteres (`@MaxLength(200)`);
- `description`: string obrigatória não vazia (`@IsNotEmpty`), máx. 2000 caracteres (`@MaxLength(2000)`);
- `price`: número obrigatório, mínimo `0.01`;
- `deadline`: string ISO 8601 opcional; se informada, precisa ser futura;
- `clientId`: UUID v4 opcional no schema do DTO, obrigatório condicionalmente conforme a regra acima;
- `artistId`: UUID v4 opcional no schema do DTO, obrigatório condicionalmente conforme a regra acima.

**Response (`data`)** — objeto `Commission` persistido (no retorno de `prisma.commission.create`, sem relações `client`/`artist` embutidas, e `price` serializado como string):

```json
{
  "id": "uuid",
  "title": "Portrait",
  "description": "Half body portrait",
  "price": "150",
  "status": "PENDING",
  "deadline": "2028-06-30T23:59:59.000Z",
  "clientId": "uuid-do-solicitante",
  "artistId": "uuid-do-artista-executor",
  "createdAt": "2027-01-01T12:00:00.000Z",
  "updatedAt": "2027-01-01T12:00:00.000Z"
}
```

> **Divergência da implementação atual (`commissions.service.ts:29-47`):** o service atual **não** segue a lógica por campo informado acima. Ele decide apenas pelo `role` do criador:
> - Se `role === 'CLIENT'`: força `clientId = userId` e usa `dto.artistId`, verificando **apenas se o usuário existe** (`:33-36`) — **não valida se `artist.role === 'ARTIST'`** (falha na RN02) e lança `400` (`"Artist ID is required"`) se `artistId` faltar.
> - Se `role === 'ARTIST'`: força `artistId = userId` e `clientId = dto.clientId`, e **exige que `client.role === 'CLIENT'`** (`:45-46`), lançando `400` `"Client must have CLIENT role"` caso contrário.
>
> Consequências: **um `ARTIST` não consegue encomendar de outro `ARTIST` hoje** (viola RN03), e um `CLIENT` consegue atribuir `artistId` a outro `CLIENT` (viola RN02).

#### GET /commissions

Lista comissões do usuário autenticado, incluindo o objeto resumido `client { id, name, email }` em cada item.

- **Permissão:** `AUTHENTICATED` (`JwtAuthGuard`)
- **Status de sucesso:** `200`

**Regra alvo (participação do usuário):**

- `CLIENT` vê as comissões em que é solicitante (`clientId === user.id`).
- `ARTIST` consulta comissões em que participa — como executor (`artistId === user.id`) nos fluxos de "pedidos recebidos/trabalhos" e como solicitante (`clientId === user.id`) quando consulta seus pedidos feitos a outro artista. O filtro precisa distinguir ou combinar participação (`clientId`/`artistId`) para suportar ARTIST → ARTIST.

**Comportamento atual (`commissions.service.ts:61-75`):**

- `role === 'CLIENT'`: filtra `where: { clientId: userId }`.
- `role === 'ARTIST'`: filtra **apenas** `where: { artistId: userId }` (trabalhos que executa; não inclui comissões em que seria solicitante).

**Response (`data`):**

Array de comissões. Observação: o `include` atual retorna `client { id, name, email }` e **não** retorna a relação `artist` (`commissions.service.ts:62-64`).

```json
[
  {
    "id": "uuid",
    "title": "Portrait",
    "description": "Half body portrait",
    "price": "150",
    "status": "IN_PROGRESS",
    "deadline": "2028-06-30T23:59:59.000Z",
    "clientId": "uuid",
    "artistId": "uuid",
    "createdAt": "datetime",
    "updatedAt": "datetime",
    "client": {
      "id": "uuid",
      "name": "Cliente Exemplo",
      "email": "cliente@example.com"
    }
  }
]
```

> **Impacto conhecido no frontend:** a tela `ClienteComissoes.tsx:109` renderiza `commission.artist?.name ?? '---'`, mas `artist` não vem nesse `include` — por isso exibe sempre `Artista: ---`.

#### GET /commissions/:id

Retorna uma comissão com `client { id, name, email }` e `artist { id, name, email }` (`findById` em `commissions.service.ts:124-134`).

- **Permissão alvo:** somente **participantes da comissão** — o solicitante (`clientId === user.id`) ou o artista executor (`artistId === user.id`). Não basta ter `role = ARTIST` para ver comissão alheia; apenas o artista responsável por `artistId` (ou solicitante de `clientId`) tem acesso.
- **Status de sucesso:** `200`

> **Divergência da implementação atual (`commissions.service.ts:77-85`):** a checagem ramifica pelo `role` global do usuário, não pela participação:
> - `role === 'CLIENT'` exige `commission.clientId === userId` (senão `404`);
> - `role === 'ARTIST'` exige `commission.artistId === userId` (senão `404`).
>
> Isso atende corretamente o cenário CLIENT → ARTIST (inclusive bloqueando artistas terceiros com `404` anti-enumeração), mas **bloquearia um `ARTIST` que fosse solicitante (`clientId`) de ver os detalhes do pedido que fez para outro artista**.

**Response (`data`):**

Objeto `Commission` completo com `client` e `artist` resumidos:

```json
{
  "id": "uuid",
  "title": "Portrait",
  "description": "Half body portrait",
  "price": "150",
  "status": "IN_PROGRESS",
  "deadline": "2028-06-30T23:59:59.000Z",
  "clientId": "uuid",
  "artistId": "uuid",
  "createdAt": "datetime",
  "updatedAt": "datetime",
  "client": {
    "id": "uuid",
    "name": "Cliente Exemplo",
    "email": "cliente@example.com"
  },
  "artist": {
    "id": "uuid",
    "name": "Ana Souza",
    "email": "ana@example.com"
  }
}
```

#### PATCH /commissions/:id/status

Atualiza o status da comissão. Usa o modelo completo retornado por `prisma.commission.update` (não apenas `{ id, status }`).

- **Permissão:** `ARTIST` **executor da comissão** (`RolesGuard` `ARTIST` + `commission.artistId === user.id`, senão `403`).
- **Status de sucesso:** `200`

**Request (`UpdateCommissionStatusDto`):**

```json
{
  "status": "IN_PROGRESS"
}
```

Status possíveis (`@IsEnum`):

```text
PENDING
IN_PROGRESS
WAITING_PAYMENT
COMPLETED
CANCELLED
```

**Response (`data`):**

Objeto `Commission` completo atualizado (campos escalares, com `price` como string e `status` novo; sem relações embutidas, pois o `update` não usa `include`).

**Erros possíveis:** `400` (status fora do enum), `401`, `403` (`"You can only update your own commissions"`), `404` (`"Commission not found"`).

#### PATCH /commissions/:id

Atualiza dados cadastrais da comissão (todos os campos opcionais no `UpdateCommissionDto`).

- **Permissão:** `ARTIST` **executor da comissão** (`commission.artistId === user.id`, senão `403`).
- **Status de sucesso:** `200`

**Request:**

```json
{
  "title": "Updated title",
  "description": "Updated description",
  "price": 200.00,
  "deadline": "2028-07-01T23:59:59.000Z"
}
```

Validações quando os campos são enviados: `title` (máx. 200), `description` (máx. 2000), `price` (`>= 0.01`), `deadline` (ISO 8601 futura). `status` e `clientId`/`artistId` **não** são aceitos neste DTO (rejeitados com `400` pelo `forbidNonWhitelisted: true` se enviados).

**Response (`data`):**

Objeto `Commission` completo atualizado.

**Erros possíveis:** `400`, `401`, `403` (`"You can only update your own commissions"`), `404`.

#### DELETE /commissions/:id

Remove uma comissão do banco.

- **Permissão:** `ARTIST` **executor da comissão** (`commission.artistId === user.id`, senão `403`).
- **Status de sucesso:** `200`

**Response real hoje (envelope completo):**

O service executa `await this.prisma.commission.delete(...)` sem `return` (`commissions.service.ts:121`), então a resposta é:

```json
{
  "success": true
}
```

**Erros e limitações:**

- `400`/`401`/`403` (`"You can only delete your own commissions"`)/`404`;
- **Restrição de FK:** se a comissão possuir entregas (`Delivery`), `ON DELETE RESTRICT` faz o `delete` falhar com **`500`**.

> Padronização recomendada (evolução futura): definir uma resposta única para `DELETE` (ex.: `204 No Content` ou `200` com `{ message }` em `data`) e tratar bloqueios de FK com `409`.

---

### 5.8 Delivery Module

#### POST /deliveries

Adiciona uma entrega a uma comissão existente (`deliveries.service.ts:12-26`).

- **Permissão:** `ARTIST` **executor da comissão** (`RolesGuard` `ARTIST` + `commission.artistId === user.id`, senão `403` `"You can only deliver to your own commissions"`).
- **Status de sucesso:** `201`

**Request (`CreateDeliveryDto`):**

```json
{
  "fileUrl": "https://cdn.example.com/arte-final.png",
  "notes": "Final version",
  "commissionId": "f47ac10b-58cc-4372-a567-0e02b2c3d479"
}
```

Validações:

- `fileUrl`: string obrigatória e URL válida (`@IsUrl`);
- `notes`: string opcional, máx. 500 caracteres;
- `commissionId`: obrigatório, UUID v4.

**Response (`data`)** — objeto `Delivery` persistido (inclui `notes` e `createdAt`):

```json
{
  "id": "uuid",
  "fileUrl": "https://cdn.example.com/arte-final.png",
  "notes": "Final version",
  "commissionId": "uuid-da-comissao",
  "createdAt": "2027-01-01T12:30:00.000Z"
}
```

**Erros possíveis:** `400` (URL inválida/UUID inválido), `401`, `403` (outro artista tentando entregar), `404` (`"Commission not found"` se a comissão não existe). Não altera automaticamente o `status` da comissão.

#### GET /deliveries/:commissionId

Lista as entregas de uma comissão (`prisma.delivery.findMany({ where: { commissionId } })` — `deliveries.service.ts:41`), sem ordenação explícita. Recomendação de evolução: `orderBy: { createdAt: 'asc' }` para garantir ordem cronológica determinística.

- **Permissão alvo:** apenas os participantes da comissão — solicitante (`clientId`) ou executor (`artistId`).
- **Permissão implementada (`deliveries.service.ts:28-40`):**
  - `role === 'CLIENT'`: exige `commission.clientId === userId`, senão `404`;
  - `role === 'ARTIST'`: exige `commission.artistId === userId`, senão `404`.
  - Assim como em `GET /commissions/:id`, a lógica atual está correta para CLIENT → ARTIST, mas bloquearia com `404` um `ARTIST` que fosse **solicitante** (`clientId`) da comissão (cenário ARTIST → ARTIST).
- **Parâmetro de rota:** `:commissionId` é o **ID da comissão** (não o ID da entrega).
- **Status de sucesso:** `200`

**Response (`data`):**

Array de objetos `Delivery` completos (incluem `commissionId`):

```json
[
  {
    "id": "uuid",
    "fileUrl": "https://cdn.example.com/arte-final.png",
    "notes": "Final version",
    "commissionId": "uuid-da-comissao",
    "createdAt": "2027-01-01T12:30:00.000Z"
  }
]
```

**Erros possíveis:** `401`, `404` (comissão inexistente ou usuário não autorizado a visualizá-la).

---

## 6. Segurança e Configuração

### 6.1 Proteções implementadas

- **Autenticação JWT:** `JwtAuthGuard` (Passport) com verificação de expiração e consulta ao banco no `validate` (`auth/strategies/jwt.strategy.ts:16-20`).
- **Autorização por papel:** `RolesGuard` + decorator `@Roles` nas rotas de criação por papel, clientes do artista, exclusões e alterações de comissões/entregas.
- **Ownership:** checagens manuais em controller (`users`) e services (`commissions`, `deliveries`); anti-enumeração com `404` em leituras de comissões/entregas alheias.
- **Senhas:** bcrypt com custo `10` no cadastro (`auth.service.ts:16`) e na atualização de senha (`users.service.ts:71`); queries de leitura usam `omit: { password: true }` e login usa `findByEmail` sem retornar o hash no corpo da resposta (`AuthService.login` retorna apenas `{ accessToken }`). Na `JwtStrategy`, `password` também é explicitamente deletado por segurança extra (`auth/strategies/jwt.strategy.ts:22`).
- **Validação global:** `ValidationPipe` com `whitelist: true`, `forbidNonWhitelisted: true` e `transform: true` (`main.ts:29-35`).
- **CORS:** habilitado em `main.ts:11-14` com `origin: process.env.FRONTEND_URL || 'http://localhost:5173'` e `credentials: true`. Para produção, `FRONTEND_URL` no Render precisa conter `https://commission-track.vercel.app` (sem barra final) para o navegador permitir chamadas diretas cross-origin, quando aplicável (quando a chamada passa pelo rewrite da Vercel `/api`, o navegador fala com a própria origem da Vercel).
- **Segredos fora do Git:** `.env` no `.gitignore`; CI e hook local `pre-push` usam apenas valores fictícios para etapas que não acessam serviços reais (`DATABASE_URL` dummy somente para `prisma generate` e `JWT_SECRET` de teste para o Jest; os testes do backend mockam `PrismaService` e não acessam o banco).

### 6.2 Variáveis de ambiente

O `.env` do backend fica em `apps/backend/.env` (ignorado pelo Git). O `prisma.config.ts` também carrega `.env` por meio de `import "dotenv/config"` (`prisma.config.ts:1`).

| Variável | Obrigatória | Padrão se ausente | Descrição |
| --- | --- | --- | --- |
| `DATABASE_URL` | sim | — | Connection string PostgreSQL (Neon) usada tanto pelo `PrismaNeon` no runtime quanto pelo Prisma CLI nas migrations |
| `JWT_SECRET` | sim | — | Segredo HMAC usado pelo `JwtModule` (`auth.module.ts:17`) e `JwtStrategy` (`auth/strategies/jwt.strategy.ts:12`) |
| `PORT` | não | `3000` | Porta HTTP da API (`main.ts:40`) |
| `FRONTEND_URL` | não | `http://localhost:5173` | Origem permitida pelo CORS (`main.ts:12`) |
| `NODE_ENV` | não | — | Quando diferente de `production`, habilita o Swagger (`main.ts:25`); o Render define `NODE_ENV=production` em produção |

### 6.3 Limitações conhecidas de segurança/sessão (design atual)

- **Sessão sem estado/revogação:** JWT tem validade fixa `7d` definida no código (`auth.module.ts:18`) e não há refresh token, blacklist ou endpoint de logout/revogação no servidor. Como a `JwtStrategy.validate` relê o usuário no banco a cada requisição, excluir a conta invalida o token imediatamente e mudanças de `role` no banco passam a valer em `req.user` na requisição seguinte; porém trocar a senha **não** revoga tokens já emitidos antes de expirarem.
- **Armazenamento do token no navegador:** o frontend guarda `token` e `user` em `localStorage` (`AuthContext.tsx:46-49`), padrão simples para SPA acadêmica, porém suscetível a leitura por scripts em caso de XSS.
- **Hash centralizado fora do Service de criação:** `AuthService.register` faz o hash antes de chamar `UsersService.create` (`auth.service.ts:16-19`), enquanto `UsersService.create` (`users.service.ts:21`) grava o `dto` recebido diretamente. Hoje só o fluxo de registro chama esse método, mas a encapsulação é frágil caso novos chamadores surjam.

---

## 7. Resumo de Divergências Conhecidas (Regra Alvo vs. Implementação Atual)

As seções acima descrevem o contrato e a regra de domínio pretendidos. A tabela abaixo consolida, de forma autocontida, os pontos em que o **código atual** ainda não cumpre integralmente essas regras (para correção em tarefas futuras, sem alteração de código nesta etapa):

| # | Tema | Comportamento atual no código | Regra alvo / esperado | Referências |
| --- | --- | --- | --- | --- |
| 1 | ARTIST encomendando de ARTIST na criação | `POST /commissions` ramifica pelo `role`: criador `ARTIST` sempre vira `artistId` e só pode passar `clientId` de role `CLIENT` | Criador `ARTIST` também pode informar `artistId` de outro artista e assumir `clientId` (solicitante) | `commissions.service.ts:29-47` |
| 2 | Executor com role incorreta | Quando criador é `CLIENT`, verifica só existência do `artistId`, sem exigir `role = 'ARTIST'` | `artistId` deve sempre referenciar usuário com `role = 'ARTIST'` (`CLIENT` nunca recebe pedidos) | `commissions.service.ts:33-36` |
| 3 | Listagem de participação (ARTIST solicitante) | `GET /commissions` para `ARTIST` filtra só `artistId` | Considerar participação como solicitante (`clientId`) quando aplicável (ex.: filtro ou `OR`) | `commissions.service.ts:65-74` |
| 4 | Detalhes de comissão para ARTIST solicitante | `GET /commissions/:id` checa só `artistId` para quem tem `role = 'ARTIST'` | Permitir se `user.id === clientId` (solicitante) **ou** `user.id === artistId` (executor) | `commissions.service.ts:79-84` |
| 5 | Listar entregas para ARTIST solicitante | `GET /deliveries/:commissionId` checa só `artistId` para `role = 'ARTIST'` | Permitir participação em `clientId` ou `artistId` | `deliveries.service.ts:34-39` |
| 6 | Relação `artist` ausente na listagem | `GET /commissions` inclui apenas `client` no `include`; frontend do cliente exibe `Artista: ---` | Incluir `artist` (ou ajustar tela/contrato) | `commissions.service.ts:62-64`; `ClienteComissoes.tsx:109` |
| 7 | Autorização em `/users/:id` e `role` editável | `UpdateUserDto` aceita `role` (dono promove a si mesmo `CLIENT` → `ARTIST`); além disso, qualquer `ARTIST` pode **editar** (`PATCH`), **ler** (`GET /:id`) e **excluir** (`DELETE`) usuários arbitrários — inclusive alterando `password` de outro artista | Edição/leitura/exclusão de perfil restritas ao dono (`user.id === :id`); `role` fora de `UpdateUserDto`; nenhum `ARTIST` altera dados/senha de terceiros | `update-user.dto.ts:40-42`, `users.controller.ts:49-75`, `users.service.ts:70-92` |
| 8 | Exposição de todos os usuários | `GET /users` retorna nome, e-mail e datas de todos os usuários para qualquer autenticado | Endpoint dedicado de artistas (`GET /users/artists`) com campos mínimos e/ou restrição adequada de `GET /users` | `users.controller.ts:33-37`, `users.service.ts:30-32`, `ClienteNovaComissao.tsx:29-30` |
| 9 | Exclusões com FK `RESTRICT` e botões de exclusão na UI | Exclusões com vínculos (`ON DELETE RESTRICT`) retornam `500` genérico. Na UI: "Excluir" em `ArtistaClientes` lista clientes que **todos** têm comissão (`/users/clients`) e sempre falha (`500`); "Excluir Conta" no `Perfil` para `CLIENT` recebe sempre `403` (rota exige `ARTIST`) e para `ARTIST` com comissões falha (`500`) | Converter bloqueio de FK em `409 Conflict` com mensagem clara e definir política explícita de exclusão de conta; alinhar permissões de auto-exclusão e remover/adequar botão "Excluir" de `ArtistaClientes` | `migration.sql:51-57`, `users.service.ts:89`, `commissions.service.ts:121`, `http-exception.filter.ts:37-43`, `users.controller.ts:71-75`, `Perfil.tsx:44-55`, `ArtistaClientes.tsx:12,27-35` |
| 10 | Retornos inconsistentes em `DELETE` | `DELETE /users/:id` devolve o objeto deletado; `DELETE /commissions/:id` devolve `{ "success": true }` sem `data` (o interceptor Axios só desembrulha se a chave `data` existir) | Padronizar contrato de remoção (ex.: `200` com `data` consistente, ou `204` tratado no interceptor/tipo) e manter alinhado no SDD e frontend | `users.service.ts:89-92`, `commissions.service.ts:121`, `response.interceptor.ts:13-16`, `api.ts:18`, `types/api.ts:18-21` |
| 11 | Tipo de `price` no JSON | `Decimal` do Prisma serializa como string (ex.: `"150"`), enquanto `Commission.price` no TS do frontend é `number` (a UI escapa com `Number(...)` na exibição, mas `price + 10` concatenaria string) | Alinhar contrato: serializar `number` ou tipar `string` e centralizar formatação/conversão | `schema.prisma:39`, `apps/frontend/src/types/api.ts:60`, páginas de comissão |
| 12 | Swagger | Swagger em correção (relato do autor); código desabilita Swagger quando `NODE_ENV === 'production'` (logo `404` em produção é o comportamento atual do código) | Investigar causa local, definir URL única e política explícita de exposição em produção (`ENABLE_SWAGGER` ou documentado como desabilitado) | `main.ts:15,17-27`, `nest-cli.json` |
| 13 | Fluxo de `ARTIST` solicitante no frontend | Rotas `/cliente/comissoes`, `/cliente/nova` e `/cliente/comissoes/:id` aceitam só `Role.CLIENT`; menu de `ARTIST` não tem "Minhas Comissões"; única tela de detalhe do artista (`ArtistaComissaoDetalhes`) mostra só ações de **executor** (status, entrega) e campo "Cliente" | Rotas/telas de solicitante acessíveis também a `ARTIST` (ou rotas neutras de participante) e tela de detalhes condicionada a `artistId === user.id` (executor) vs. `clientId === user.id` (solicitante) | `App.tsx:35-45`, `Header.tsx:41-64`, `ArtistaComissaoDetalhes.tsx:105-244`, `ClienteNovaComissao.tsx:64` |
| 14 | `RegisterDto` sem tamanho máximo | `RegisterDto` não aplica `@MaxLength` em `name` (100) e `email` (255), ao contrário de `CreateUserDto`/`UpdateUserDto` (colunas no Postgres são `TEXT`) | Aplicar `@MaxLength(100)` em `name` e `@MaxLength(255)` em `email` também no cadastro | `register.dto.ts:11-34` vs. `create-user.dto.ts:17-24` |

### 7.1 Swagger — configuração no código

Em `apps/backend/src/main.ts`:

- `app.setGlobalPrefix('api/v1', { exclude: ['api/docs'] })` (`:15`);
- `SwaggerModule.setup('api/docs', app, document)` dentro de `if (process.env.NODE_ENV !== 'production')` (`:25-27`);
- `DocumentBuilder` configurado com `addBearerAuth()` e controllers anotados com `@ApiTags` (e `@ApiBearerAuth` em Users/Commissions/Deliveries; `Auth` usa `@ApiOperation`/`@ApiResponse`); `nest-cli.json` possui `compilerOptions.plugins: ["@nestjs/swagger"]` para geração de metadados de DTOs.

Endereço local configurado quando o Swagger está ativo: `http://localhost:3000/api/docs`. Em produção no Render (`NODE_ENV=production`), o middleware do Swagger não é registrado. A investigação/correção do Swagger está planejada.

---

## 8. Infraestrutura, Ambiente, Testes, Git Hooks e CI

### 8.1 Execução local (monorepo npm workspaces)

Scripts disponíveis no `package.json` da raiz:

| Comando (raiz) | O que executa |
| --- | --- |
| `npm run dev:api` | `npm run start:dev -w apps/backend` → NestJS em modo watch (`nest start --watch`) em `http://localhost:3000/api/v1` |
| `npm run dev:web` | `npm run start:dev -w apps/frontend` → script `start:dev` do frontend (`vite`) em `http://localhost:5173` |
| `npm run prepare` | Lifecycle do npm executado após `npm install`/`npm ci` (e disponível manualmente): instala o hook `pre-push` do Lefthook em `.git/hooks` quando fora de CI e fora de `production` (detalhes na seção 8.5) |

Scripts de qualidade por workspace (`package.json` de `apps/backend` e `apps/frontend`) — **a CI e o Lefthook chamam exatamente estes mesmos scripts**, sem duplicar configurações de ferramentas:

| Verificação | Comando a partir da raiz | Backend | Frontend |
| --- | --- | --- | --- |
| Testes | `npm run test -w apps/<workspace>` | `jest` (Jest + ts-jest) | `vitest run` (Vitest + jsdom) |
| Lint (só verifica) | `npm run lint -w apps/<workspace>` | `eslint "{src,apps,libs}/**/*.ts"` (sem `--fix`) | `eslint .` (sem `--fix`) |
| Lint (correção manual) | `npm run lint:fix -w apps/<workspace>` | `eslint ... --fix` (voluntário) | `eslint . --fix` (voluntário) |
| Formatação (aplica) | `npm run format -w apps/<workspace>` | `prettier --write "src/**/*.ts"` | `prettier --write "src/**/*.{ts,tsx}"` |
| Formatação (só verifica) | `npm run format:check -w apps/<workspace>` | `prettier --check "src/**/*.ts"` | `prettier --check "src/**/*.{ts,tsx}"` |
| Checagem de tipos completa | `npm run typecheck -w apps/<workspace>` | `tsc -p tsconfig.typecheck.json` (inclui `*.spec.ts`) | `tsc -p tsconfig.typecheck.json && tsc -p tsconfig.node.json` (inclui `*.test.ts(x)` e `vite.config.ts`) |
| Build de produção | `npm run build -w apps/<workspace>` | `nest build` (usa `tsconfig.build.json`, sem `*.spec.ts`) | `tsc -b && vite build` (usa `tsconfig.app.json` sem `*.test.*` e `tsconfig.node.json`) |

Não há script `test` nem `build` genérico no `package.json` da raiz: os builds continuam sendo acionados por workspace para não alterar o comportamento de deploy da Vercel.

Prisma (executado a partir de `apps/backend`, onde está `prisma.config.ts`):

- `npx prisma generate` — gera `@prisma/client` com provider `prisma-client-js` (`schema.prisma`);
- `npx prisma migrate deploy` — aplica migrations versionadas sem prompts (ambiente de teste/CI/produção);
- `npx prisma migrate dev` — cria/aplica migrations em desenvolvimento interativo.

Por que `.env` em `apps/backend/.env`: `npm run ... -w apps/backend` executa os scripts com diretório de trabalho em `apps/backend`, e tanto `ConfigModule` (`envFilePath: '.env'`) quanto `dotenv/config` resolvem `.env` a partir do diretório de trabalho do processo.

### 8.2 Produção e variáveis

- **Neon:** banco PostgreSQL; `DATABASE_URL` configurada no Render.
- **Render (backend):**
  - start em produção: `npm run start:prod` (script `node dist/main` após `npm run build` / `nest build`);
  - precisa receber `DATABASE_URL`, `JWT_SECRET`, `FRONTEND_URL=https://commission-track.vercel.app` e `NODE_ENV=production` (conforme configuração do serviço);
  - URLs: host `https://commission-track.onrender.com`, API `https://commission-track.onrender.com/api/v1`.
- **Vercel (frontend):**
  - build do workspace `apps/frontend` (`tsc -b && vite build`);
  - rewrites de `/api/(.*)` para `https://commission-track.onrender.com/api/$1` e fallback SPA para `/index.html` (`apps/frontend/vercel.json`);
  - existe também um `vercel.json` na raiz com `buildCommand: "npm run build"` e `outputDirectory: "dist"` (enquanto `npm run build` só existe dentro de `apps/frontend` e gera `apps/frontend/dist`). Se o projeto na Vercel estiver configurado com `Root Directory` apontando para a raiz do repositório, esses comandos podem falhar; se o `Root Directory` for `apps/frontend`, vale em `apps/frontend/vercel.json`. Consolidar e revisar conforme o `Root Directory` configurado na Vercel.

### 8.3 Testes e verificações estáticas

**Backend — Jest + ts-jest e ESLint/Prettier/TypeScript:**

- Configurado em `apps/backend/package.json` (`rootDir: src`, `testRegex: .*\.spec\.ts$`).
- Testes unitários de `users`, `commissions`, `deliveries`, `auth` (controllers, services), `RolesGuard` e `JwtStrategy` (10 suítes, **77 testes**).
- `PrismaService` é mockado nos testes: **não acessam o banco real** nem exigem Neon disponível.
- Pré-requisito local: o Prisma Client precisa ter sido gerado (`npx prisma generate` em `apps/backend`) — sem isso o Jest falha ao carregar `@prisma/client` (`Cannot find module '.prisma/client/default'`), mesmo com mocks. A CI e o hook `pre-push` executam esse passo explicitamente (também porque scripts `postinstall` de pacotes de terceiros podem não rodar em ambientes com `allowScripts` restrito).
- Comando na raiz: `npm run test -w apps/backend` (`npm run test` na raiz **não existe**).
- **Typecheck incluindo testes (`tsconfig.typecheck.json`):** estende `tsconfig.build.json` sobrescrevendo `exclude` para `["node_modules", "test", "dist", "prisma.config.ts"]` (removendo a exclusão `"**/*spec.ts"`) e definindo `noEmit: true` e `incremental: false`. O build normal (`tsconfig.build.json` via `nest build`) permanece intocado e continua sem compilar specs para `dist/`. O `tsc -p tsconfig.typecheck.json` também exige a Prisma Client previamente gerada.
- **Lint e formatação:** `npm run lint` executa ESLint **sem `--fix`** (o ESLint do backend inclui `eslint-plugin-prettier/recommended`, então violações de Prettier também falham o lint, e `format:check` faz a checagem explícita via Prettier CLI). `lint:fix` e `format` ficam para correção voluntária local. Como os testes entram no `typecheck`, um erro de tipagem num `*.spec.ts` falha o pipeline/hook mesmo que o teste em si passe em runtime com `ts-jest`.

**Frontend — Vitest + Testing Library, Prettier e TypeScript:**

- Configurado com `vitest.config.ts` (`environment: 'jsdom'`, `setupFiles: './src/test/setup.ts'`, `globals: true`, `css: false`) e Testing Library.
- Cobre `services/api` (interceptors), componentes de UI/layout (`Button`, `Card`, `Input`, `Loading`, `StatusBadge`, `AppLayout`, `Header`, `ProtectedRoute`) e páginas (21 arquivos de teste, **110 testes**).
- Requisições HTTP nos testes são simuladas com `axios-mock-adapter`.
- Comando na raiz: `npm run test -w apps/frontend`.
- **Compatibilidade com Node recente (`localStorage` nativo vs `jsdom`):** versões recentes do Node expõem um `localStorage` global nativo que, sem `--localstorage-file`, entra em conflito com o `jsdom` (`TypeError: Cannot read properties of undefined (reading 'getItem')`) e impede que o `jsdom` injete o seu storage. Isso foi resolvido em `apps/frontend/vitest.config.ts` por meio da opção `test.execArgv`: o arquivo calcula `major`/`minor` de `process.versions.node` e passa `execArgv: ['--no-experimental-webstorage']` aos processos worker do Vitest quando a flag é suportada (Node > 22, ou Node 22 com minor >= 4), retornando `[]` em versões mais antigas. Com a global nativa desativada nos workers, o `jsdom` disponibiliza normalmente seu próprio `localStorage`. Verificado localmente em Node `v26.14.0` (110/110 passando com `npm run test -w apps/frontend` puro, **sem** `NODE_OPTIONS` nem `--localstorage-file` manual) e mantido compatível com Node 22 na CI.
- **Typecheck incluindo testes (`tsconfig.typecheck.json`):** estende `tsconfig.app.json` com `exclude: []` (reinclui `src/**/*.test.ts` e `*.test.tsx`, que `tsconfig.app.json` exclui do build), `types: ["vite/client", "vitest/globals", "@testing-library/jest-dom"]`, `noEmit: true` e `incremental: false`. O script `typecheck` roda `tsc -p tsconfig.typecheck.json && tsc -p tsconfig.node.json` (este último checando `vite.config.ts` com `"types": ["node"]`). O `tsconfig.app.json` e o `tsconfig.json` de build permanecem intocados.
- **Prettier e ESLint independentes:** `apps/frontend/.prettierrc` define `{ "singleQuote": true, "semi": false, "endOfLine": "auto" }` e os scripts `format`/`format:check` rodam `prettier` sobre `"src/**/*.{ts,tsx}"`. O `eslint.config.js` do frontend não possui regras estilísticas conflitantes nem `eslint-plugin-prettier`, então Prettier (`format:check`) e ESLint (`lint`, sem `--fix`) executam como etapas separadas e complementares.

### 8.4 Pipeline de CI (`.github/workflows/ci.yml`)

**Gatilhos (`on`):**

- `pull_request` — em qualquer Pull Request (abertura, novos commits ou mudança de base), sem filtro de branch alvo;
- `push` com `branches: [develop, main]` — apenas pushes diretos/merges em `develop` e `main` (evita rodar CI duplicada no mesmo commit que já está com PR aberto);
- `workflow_dispatch` — execução manual pela aba Actions do GitHub.

`env` global do workflow define `LEFTHOOK: 0` para impedir qualquer hook local nos runners (redundância em relação ao `CI=true` nativo do GitHub Actions, que o próprio Lefthook já reconhece).

**Jobs (dois jobs paralelos, sem `name` customizado para que os status checks se chamem exatamente `backend` e `frontend`):**

Ambos usam `runs-on: ubuntu-latest`, `actions/checkout@v4`, `actions/setup-node@v4` com `node-version: 22` e **`cache: 'npm'`** (cache de pacotes do npm entre execuções), e executam `npm ci` na raiz.

1. **`backend`:**
   - `Install dependencies`: `npm ci`;
   - `Generate Prisma Client`: `npx prisma generate` com `working-directory: apps/backend` e `env.DATABASE_URL: postgresql://dummy:placeholder@localhost:5432/ci`;
   - `Check Prettier formatting`: `npm run format:check -w apps/backend`;
   - `Run ESLint`: `npm run lint -w apps/backend` (sem `--fix`);
   - `Run TypeScript typecheck`: `npm run typecheck -w apps/backend` (inclui `*.spec.ts`);
   - `Run Jest tests`: `npm run test -w apps/backend` com `env.JWT_SECRET: ci-secret-for-testing-only` (sem `DATABASE_URL` real e sem acesso ao Neon);
   - `Build backend`: `npm run build -w apps/backend`.
2. **`frontend`:**
   - `Install dependencies`: `npm ci`;
   - `Check Prettier formatting`: `npm run format:check -w apps/frontend`;
   - `Run ESLint`: `npm run lint -w apps/frontend`;
   - `Run TypeScript typecheck`: `npm run typecheck -w apps/frontend`;
   - `Run Vitest tests`: `npm run test -w apps/frontend` (Node 22, com `jsdom`);
   - `Build frontend`: `npm run build -w apps/frontend` (`tsc -b && vite build`).

Qualquer etapa que retorne código diferente de zero falha o respectivo job e deixa o check do commit/PR vermelho. O workflow não instala nem depende de segredos reais de produção.

**Bloqueio de merge no GitHub (*required status checks*):** por padrão do GitHub, um check vermelho sinaliza falha no PR, mas o botão de merge só é bloqueado pela plataforma quando configurado *Require status checks to pass before merging* nas regras de branch (Rulesets ou Branch protection rules de `develop`/`main`) exigindo os checks `backend` e `frontend`. Essa configuração é feita na interface do GitHub (não fica versionada em YAML no repositório) e só oferece `backend` e `frontend` para seleção depois da primeira execução do novo workflow no repositório.

### 8.5 Git Hooks locais com Lefthook (`lefthook.yml`)

O projeto utiliza **Lefthook** (`lefthook` em `devDependencies` da raiz, versão `^2.3.3`) para rodar a mesma bateria de qualidade localmente antes de qualquer `git push`, cobrindo inclusive branches que ainda não têm Pull Request aberto na CI.

**Instalação automática dos hooks (por que existe `prepare` na raiz):**

- Hooks do Git ficam em `.git/hooks/` e não são versionados pelo Git; precisam ser criados em cada clone local.
- O pacote `lefthook` tem um `postinstall` próprio que chama `lefthook install`, mas versões recentes do npm (ex.: npm 11.21+) podem bloquear `preinstall`/`postinstall` de pacotes de dependências por padrão quando não estão listados em `allow-scripts` (configuração verificada neste ambiente: `allow-scripts = [""]` e `ignore-scripts = false`).
- O binário nativo do Lefthook não depende de download em script: ele é distribuído por pacotes `optionalDependencies` por sistema/arquitetura (`lefthook-linux-x64`, `lefthook-darwin-arm64` etc., sem scripts de instalação), e `node_modules/lefthook/get-exe.js` resolve o caminho do executável via `require.resolve`.
- Por isso o `package.json` da raiz define um script **`prepare`** em Node (`node -e ...`) que:
  1. Só executa quando `process.env.CI` **não** está definido, `process.env.NODE_ENV !== 'production'`, existe `.git` no diretório atual e `node_modules/lefthook/get-exe.js` está instalado (não falha se devDependencies forem omitidas);
  2. Importa `getExePath()` de `./node_modules/lefthook/get-exe` e executa `spawnSync(getExePath(), ['install'], { cwd: process.cwd(), stdio: 'inherit' })` — chamando diretamente o binário nativo local com cwd fixo na raiz, sem `npx` (sem risco de baixar pacotes da rede) e sem depender de `INIT_CWD`;
  3. Em caso de erro ou código de retorno diferente de zero, emite apenas `console.warn` orientando `npx lefthook install`, **nunca abortando** `npm install`/`npm ci`.
- Em CI remota, `CI=true` faz tanto o `postinstall` oficial quanto o nosso `prepare` pularem a instalação de hooks. Para instalar ou reinstalar manualmente: `npm run prepare` ou `npx lefthook install`.

**Estrutura do `lefthook.yml`:**

- **`pre-push`** é o único hook configurado (não há `pre-commit`), evitando lentidão a cada commit intermediário durante TDD.
- **`parallel: true`**: os dois jobs de topo (`backend` e `frontend`) rodam **ao mesmo tempo**, limitando o tempo total do hook ao job mais lento (~24s medidos localmente no Node `v26.14.0`, contra soma maior se fossem sequenciais).
- **`group: { piped: true, jobs: [...] }` dentro de cada job:** os passos internos rodam **sequencialmente** e o grupo aborta imediatamente na primeira falha (etapas seguintes do grupo são marcadas como *broken pipe*/ignoradas). Isso evita condição de corrida no backend: `prisma generate` termina antes de ESLint (type-aware), `tsc` e Jest carregarem `@prisma/client`.
- **Jobs do grupo `backend` (todos via `npm ... -w apps/backend` a partir da raiz):**
  1. `prisma generate` — `npm exec -w apps/backend -- prisma generate` (comprovadamente executa com cwd em `apps/backend`, onde está `prisma.config.ts`) com `env.DATABASE_URL: postgresql://dummy:placeholder@localhost:5432/hook`. A variável `env` do job tem prioridade sobre `.env` carregado pelo `dotenv` (`dotenv` não sobrescreve variáveis já definidas no ambiente) e não se propaga para os demais jobs;
  2. `format:check` — `npm run format:check -w apps/backend`;
  3. `lint` — `npm run lint -w apps/backend`;
  4. `typecheck` — `npm run typecheck -w apps/backend`;
  5. `test` — `npm run test -w apps/backend` com `env.JWT_SECRET: lefthook-local-test-secret` (sem sobrescrever `DATABASE_URL` nos testes, que já mockam `PrismaService`);
  6. `build` — `npm run build -w apps/backend` (`nest build`, gera `apps/backend/dist` que está no `.gitignore`).
- **Jobs do grupo `frontend`:**
  1. `format:check` — `npm run format:check -w apps/frontend`;
  2. `lint` — `npm run lint -w apps/frontend`;
  3. `typecheck` — `npm run typecheck -w apps/frontend`;
  4. `test` — `npm run test -w apps/frontend` (roda com o `execArgv` configurado no `vitest.config.ts`, funcionando em Node 22 e Node 26);
  5. `build` — `npm run build -w apps/frontend` (`tsc -b && vite build`, gera `apps/frontend/dist` e arquivos em `node_modules/.tmp/`, todos fora do versionamento).

**Validação real executada na implementação (teste de hook com remote Git local temporário):**

- **Caso de falha:** commit descartável com arquivo TSX/TS fora do padrão e tipo inválido enviado via `git push <remote-local> HEAD:refs/heads/fail-test` → `format:check` do frontend falhou em menos de 1s (pulando lint/typecheck/test/build daquele grupo), backend terminou suas 6 etapas com sucesso, o Lefthook retornou falha, o `git push` terminou com **código de saída `1`** (`error: failed to push some refs`) e **nenhuma referência (`refs/...`) foi criada** no repositório remoto de destino. Branch e remote temporários foram removidos em seguida.
- **Caso de sucesso:** `git push` sem alterações inválidas rodou as 11 etapas dos dois apps e passou (`11 passed`, ~24s), retornando código `0` e criando a branch de destino normalmente.

**Operação e limites conscientes:**

- Testar manualmente sem push: `npx lefthook run pre-push`.
- Validar sintaxe da config: `npx lefthook validate` (`› all good`).
- Pular em emergência: `git push --no-verify` ou `LEFTHOOK=0 git push` (variável `LEFTHOOK` nativa do Lefthook).
- Como hooks locais podem ser pulados e não existem em quem clonar e não rodar `npm install`, a **CI remota do GitHub Actions** (seção 8.4) e os *required status checks* configurados no repositório são a garantia final antes do merge.
