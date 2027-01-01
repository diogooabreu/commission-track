# CommissionTrack

Sistema Full-Stack para gerenciamento de comissões artísticas desenvolvido com **NestJS + Prisma + PostgreSQL + Frontend SPA**, seguindo **Spec-Driven Development (SDD)** e **TDD assistido por IA**.

Projeto acadêmico para a disciplina **Tópicos Especiais em Engenharia de Software com IA — UTFPR**.

---

# Autor

* Diogo Nery de Abreu

---

# Link em Produção

Backend:

```
(em breve)
```

Frontend:

```
https://commission-track.vercel.app
```

Swagger:

```
(em ajustes)
```

---

# Stack

## Backend e Banco de Dados

* NestJS
* Prisma ORM
* PostgreSQL
* JWT Authentication
* Role Guards
* ValidationPipe (whitelist)
* Exception Filters
* Interceptors
* Swagger

## Frontend

* React + Vite
* Tailwind

---

# Arquitetura do Projeto

Estrutura baseada em **Monorepo**

```
commission-track/
│
├── apps/
│   ├── backend/
│   └── frontend/
│
├── docs/
│   ├── prd.md
│   ├── sdd.md
│   └── checklist.md
│
└── README.md
```

---

# Funcionalidades

Todos os usuários podem:

* registrar conta
* autenticar via JWT
* fazer logout

Artistas podem:

* criar comissões
* atualizar status
* registrar entregas
* gerenciar clientes

Clientes podem:

* visualizar próprias comissões
* acompanhar progresso
* acessar entregas finais

---

# Modelo de Dados

Relacionamento principal:

```
USER 1:N COMMISSION
COMMISSION 1:N DELIVERY
```

Roles disponíveis:

```
ARTIST
CLIENT
```

Status disponíveis:

```
PENDING
IN_PROGRESS
WAITING_PAYMENT
COMPLETED
CANCELLED
```

---

# Quick Start

## 1 — Clonar repositório

```
git clone https://github.com/diogooabreu/commission-track.git
cd commission-track
```

## 2 — Instalar dependências

```
npm install
```

## 3 — Criar arquivo .env

```
DATABASE_URL="postgresql://user:password@localhost:5432/commissiontrack"
JWT_SECRET="your-secret"
```
## 4 — Rodar migrations

```
npx prisma migrate dev
```

## 5 — Gerar Prisma Client

```
npx prisma generate
```

## 6 — Executar servidor

```
npm run start:dev
```

Swagger disponível em:

```
/api/docs
```

---

# Documentação Técnica (Docs as Code)

- [PRD](docs/prd.md): visao do produto, historias de usuario e regras de negocio.
- [SDD](docs/sdd.md): arquitetura, diagrama ER (Mermaid), contratos e decisoes tecnicas.
- [Checklist](docs/checklist.md): acompanhamento dos IDs e resultados de aprendizagem.```

---

# Qualidade de Software

Pipeline planejado:

* ESLint
* Prettier
* Jest
* GitHub Actions (CI)

Testes cobrem:

```
controllers
services
guards
auth
```

---

# Segurança

* JWT authentication
* Role Guards
* Ownership validation
* ValidationPipe whitelist
* Exception Filter global

---

# Status do Projeto

 No momento o proeto se encontra em um estado de correção de alguns bugs

# Licença

Projeto acadêmico
