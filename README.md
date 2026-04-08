# Demo Bempaggo — Ticket (voucher) + captura

Aplicação frontend de exemplo para integradores que precisam do fluxo **bandeira Ticket** (voucher): obter URL de login OAuth, recuperar o token devolvido no JSON como **`cardToken`** e efetuar a cobrança com **captura automática** via `POST /api/v2/sellers/{sellerId}/vouchers/payments`.

> Use a documentação oficial de integração Bempaggo como referência canônica e mantenha este README alinhado a ela.

## Por que não usar `orders/credit-card/authorize`?

O fluxo genérico de cartão (`POST .../orders/credit-card/authorize`) espera o token produzido pelo fluxo de **tokenização de cartão** (`/api/v2/cards/tokens`). O login Ticket gera um token usado **apenas** nos endpoints de **voucher** (`.../vouchers/...`). Enviar esse token no fluxo de cartão comum costuma resultar em **422 — Card token not recognized**.

## Pré-requisitos

- Node.js 20+ (recomendado)
- Conta/credenciais de **sandbox** Bempaggo: token **Bearer** (OAuth2) e **seller ID** habilitado para voucher Ticket

## Como executar

```bash
cd demo-voucher-ticket-app
npm install
npm run dev
```

Abra o endereço indicado no terminal (por padrão `http://localhost:5173`).

### Ambiente (Sandbox x Produção)

Na **Configuração** da UI, escolha **Sandbox** ou **Produção**. As URLs públicas usadas são:

| Ambiente   | URL base                         |
|-----------|-----------------------------------|
| Sandbox   | `https://api-sandbox.bempaggo.io` |
| Produção  | `https://api.bempaggo.io`         |

No **modo direto** (padrão na UI), as requisições usam essa URL pública diretamente no navegador. As APIs da Bempaggo estão configuradas para **não bloquear CORS** nesse cenário típico de integração.

No **modo proxy**, o Vite encaminha `/api-sandbox` ou `/api-production` para o host correspondente — útil se você precisar apontar o dev server para outro host (variáveis em `.env`, espelho interno, etc.).

Opcional: copie `.env.example` para `.env` e defina `VITE_API_PROXY_SANDBOX_TARGET` ou `VITE_API_PROXY_PRODUCTION_TARGET` quando usar o proxy.

## Fluxo demonstrado

1. **Configuração** — Ambiente (sandbox ou produção), URL direta (padrão) ou proxy opcional no Vite, Bearer token e **seller** escolhido em um select preenchido por `GET /api/v2/sellers` (ID + nome).
2. **Login Ticket** — `POST /api/v2/sellers/{sellerId}/vouchers/ticket/tokens` com `cardType` (`MEAL` ou `FOOD`) e `cardReference` (UUID recomendado). A resposta traz `authUrl`; o portador conclui o login no Ticket.
3. **Token para cobrança** — `GET /api/v2/sellers/{sellerId}/vouchers/cards/{cardReference}` retorna o campo JSON `cardToken`. Alternativa: webhook `TICKET_TOKEN`.
4. **Cobrança** — `POST /api/v2/sellers/{sellerId}/vouchers/payments` com `referenceId` (≤ 32 caracteres), `amount` em centavos (**mínimo 100**), `customer` (nome e documento) e `card`: `token` (o mesmo valor de `cardToken` do passo anterior), `cardType` igual ao do login e `cardBrand`: `TICKET`.

Em caso de sucesso (HTTP 201), a API devolve o identificador da cobrança no header **`Content-Id`**.

## Build de produção

```bash
npm run build
npm run preview
```

O build gera apenas arquivos estáticos. **Não há proxy em `preview`**: o app usa URL direta ao host do ambiente escolhido (comportamento alinhado ao padrão da UI).

## Outros fluxos

Para cartão de crédito tradicional (não voucher), o fluxo `orders/credit-card/authorize` com `AUTHORIZE_AND_CAPTURE` ou autorização + `POST /api/v2/charges/{id}/capture` continua válido — usando o token do fluxo `/api/v2/cards/tokens`, não o token obtido via voucher Ticket.

## Segurança

- Use **somente tokens e dados de sandbox** neste demo.
- Não commite `.env` com segredos (o `.gitignore` ignora `.env` e variantes; `.env.example` permanece versionado como modelo).
