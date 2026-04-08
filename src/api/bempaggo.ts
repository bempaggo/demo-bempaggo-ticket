export type VoucherCardType = 'MEAL' | 'FOOD'

export type ApiMode = 'proxy' | 'direct'

/** Ambiente público da API REST Bempaggo (mesmos hosts usados pelo backend em `BempaggoConfiguration`). */
export type BempaggoEnvironment = 'sandbox' | 'production'

const API_BASE_BY_ENV: Record<BempaggoEnvironment, string> = {
  sandbox: 'https://api-sandbox.bempaggo.io',
  production: 'https://api.bempaggo.io',
}

export function getApiBaseUrl(environment: BempaggoEnvironment): string {
  return API_BASE_BY_ENV[environment]
}

/** Conexão (host + token) sem seller; usado em `GET /v2/sellers`. */
export type BempaggoConnectionConfig = {
  mode: ApiMode
  environment: BempaggoEnvironment
  bearerToken: string
}

export type BempaggoClientConfig = BempaggoConnectionConfig & {
  sellerId: string
}

function proxyPathPrefix(environment: BempaggoEnvironment): string {
  return environment === 'sandbox' ? '/api-sandbox' : '/api-production'
}

function buildUrl(
  config: BempaggoConnectionConfig,
  apiPath: string,
): string {
  const path = apiPath.startsWith('/') ? apiPath : `/${apiPath}`
  if (config.mode === 'proxy') {
    return `${proxyPathPrefix(config.environment)}${path}`
  }
  const base = getApiBaseUrl(config.environment).replace(/\/$/, '')
  return `${base}/api${path}`
}

async function parseJsonSafe(text: string): Promise<unknown> {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

export class BempaggoRequestError extends Error {
  readonly status: number
  readonly body: unknown

  constructor(message: string, status: number, body: unknown) {
    super(message)
    this.name = 'BempaggoRequestError'
    this.status = status
    this.body = body
  }
}

export type TicketLoginResponse = {
  authUrl: string
}

export type CardTokenAcquirerResponse = {
  cardToken?: string
  cardReference?: string
  brand?: string
  bin?: string
  lastFour?: string
  holderName?: string
  cardType?: string
}

export type VoucherPaymentResult = {
  status: number
  chargeId: string | null
  linkHeaders: string[]
}

function authHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  }
}

const SELLERS_LIST_LIMIT = 200

export type SellerV2Row = {
  id: number
  name?: string | null
}

/**
 * GET /api/v2/sellers — lista vendedores (Affiliate) da empresa do token.
 * Resposta: array de {@link ReceiverResponse} (`id`, `name`, …).
 */
export async function listSellers(
  conn: BempaggoConnectionConfig,
  signal?: AbortSignal,
): Promise<SellerV2Row[]> {
  const qs = new URLSearchParams({
    limit: String(SELLERS_LIST_LIMIT),
    offset: '0',
  })
  const url = buildUrl(conn, `/v2/sellers?${qs.toString()}`)
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${conn.bearerToken.trim()}`,
      Accept: 'application/json',
    },
    signal,
  })
  const text = await res.text()
  const data = text ? await parseJsonSafe(text) : null
  if (!res.ok) {
    throw new BempaggoRequestError(
      `Falha ao listar sellers (${res.status})`,
      res.status,
      data,
    )
  }
  if (!Array.isArray(data)) {
    throw new BempaggoRequestError(
      'Resposta inválida: esperado array de sellers',
      res.status,
      data,
    )
  }
  return data
    .map((row): SellerV2Row | null => {
      if (!row || typeof row !== 'object' || !('id' in row)) {
        return null
      }
      const id = (row as { id: unknown }).id
      const name = (row as { name?: unknown }).name
      const idNum = typeof id === 'number' ? id : Number(id)
      if (!Number.isFinite(idNum)) {
        return null
      }
      return {
        id: idNum,
        name: typeof name === 'string' ? name : null,
      }
    })
    .filter((x): x is SellerV2Row => x !== null)
}

export async function ticketLogin(
  config: BempaggoClientConfig,
  body: { cardType: VoucherCardType; cardReference?: string },
): Promise<TicketLoginResponse> {
  const url = buildUrl(
    config,
    `/v2/sellers/${encodeURIComponent(config.sellerId)}/vouchers/ticket/tokens`,
  )
  const res = await fetch(url, {
    method: 'POST',
    headers: authHeaders(config.bearerToken),
    body: JSON.stringify({
      cardType: body.cardType,
      ...(body.cardReference ? { cardReference: body.cardReference } : {}),
    }),
  })
  const text = await res.text()
  const data = text ? await parseJsonSafe(text) : null
  if (!res.ok) {
    throw new BempaggoRequestError(
      `Falha ao obter URL Ticket (${res.status})`,
      res.status,
      data,
    )
  }
  if (!data || typeof data !== 'object' || !('authUrl' in data)) {
    throw new BempaggoRequestError('Resposta inválida: falta authUrl', res.status, data)
  }
  return data as TicketLoginResponse
}

export async function getVoucherCardByReference(
  config: BempaggoClientConfig,
  cardReference: string,
): Promise<CardTokenAcquirerResponse> {
  const url = buildUrl(
    config,
    `/v2/sellers/${encodeURIComponent(config.sellerId)}/vouchers/cards/${encodeURIComponent(cardReference)}`,
  )
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${config.bearerToken}`,
      Accept: 'application/json',
    },
  })
  const text = await res.text()
  const data = text ? await parseJsonSafe(text) : null
  if (res.status === 404) {
    throw new BempaggoRequestError('Cartão ainda não encontrado', 404, data)
  }
  if (!res.ok) {
    throw new BempaggoRequestError(
      `Falha ao consultar cartão (${res.status})`,
      res.status,
      data,
    )
  }
  return (data || {}) as CardTokenAcquirerResponse
}

export type VoucherTicketPaymentBody = {
  referenceId: string
  amountCents: number
  customerName: string
  customerDocument: string
  /** tokenGateway retornado em GET .../vouchers/cards/{cardReference} (campo cardToken no JSON). */
  gatewayCardToken: string
  cardType: VoucherCardType
}

/**
 * Cobrança com captura automática para voucher Ticket.
 * Usa `POST .../vouchers/payments`, que resolve `CardTokenAcquirer` por `tokenGateway`.
 * O endpoint `orders/credit-card/authorize` espera `CardToken.token` (fluxo /cards/tokens), não este token.
 */
export async function createVoucherTicketPayment(
  config: BempaggoClientConfig,
  input: VoucherTicketPaymentBody,
): Promise<VoucherPaymentResult> {
  const url = buildUrl(
    config,
    `/v2/sellers/${encodeURIComponent(config.sellerId)}/vouchers/payments`,
  )
  const body = {
    referenceId: input.referenceId,
    amount: input.amountCents,
    customer: {
      name: input.customerName,
      document: input.customerDocument.replace(/\D/g, ''),
    },
    card: {
      token: input.gatewayCardToken,
      cardType: input.cardType,
      cardBrand: 'TICKET',
    },
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: authHeaders(config.bearerToken),
    body: JSON.stringify(body),
  })
  const chargeId =
    res.headers.get('content-id') ?? res.headers.get('Content-Id')
  const linkHeaders: string[] = []
  res.headers.forEach((v, k) => {
    if (k.toLowerCase() === 'link') {
      linkHeaders.push(v)
    }
  })
  const text = await res.text()
  const parsed = text ? await parseJsonSafe(text) : null
  if (!res.ok) {
    throw new BempaggoRequestError(
      `Falha na cobrança voucher (${res.status})`,
      res.status,
      parsed,
    )
  }
  return {
    status: res.status,
    chargeId: chargeId?.trim() ?? null,
    linkHeaders,
  }
}
