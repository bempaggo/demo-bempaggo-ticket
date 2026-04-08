import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  BempaggoRequestError,
  createVoucherTicketPayment,
  getApiBaseUrl,
  getVoucherCardByReference,
  listSellers,
  ticketLogin,
  type ApiMode,
  type BempaggoEnvironment,
  type VoucherCardType,
} from './api/bempaggo'
import './App.css'

const POLL_MS = 2500
const POLL_MAX_MS = 120_000

function formatJson(value: unknown): string {
  if (value === null || value === undefined) {
    return ''
  }
  if (typeof value === 'string') {
    return value
  }
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

export default function App() {
  const [mode, setMode] = useState<ApiMode>('direct')
  const [environment, setEnvironment] =
    useState<BempaggoEnvironment>('sandbox')
  const [bearerToken, setBearerToken] = useState('')
  const [sellerId, setSellerId] = useState('')
  const [sellers, setSellers] = useState<
    { id: number; name?: string | null }[]
  >([])
  const [sellersLoading, setSellersLoading] = useState(false)
  const [sellersLoadError, setSellersLoadError] = useState<string | null>(null)

  const [cardType, setCardType] = useState<VoucherCardType>('MEAL')
  const [cardReference, setCardReference] = useState<string>(() =>
    crypto.randomUUID(),
  )
  const [authUrl, setAuthUrl] = useState<string | null>(null)
  const [ticketModalOpen, setTicketModalOpen] = useState(false)
  const [ticketError, setTicketError] = useState<string | null>(null)
  const [ticketLoading, setTicketLoading] = useState(false)

  const [resolvedCardToken, setResolvedCardToken] = useState('')
  const [manualCardToken, setManualCardToken] = useState('')
  const [cardLookupError, setCardLookupError] = useState<string | null>(null)
  const [cardLookupLoading, setCardLookupLoading] = useState(false)
  const [polling, setPolling] = useState(false)
  const pollCancelRef = useRef(false)

  const [referenceId, setReferenceId] = useState(
    () => `demo-${Date.now()}`,
  )
  const [amountCents, setAmountCents] = useState('100')
  const [customerName, setCustomerName] = useState('Cliente Demo')
  const [customerDocument, setCustomerDocument] = useState('')
  const [captureResult, setCaptureResult] = useState<string | null>(null)
  const [captureError, setCaptureError] = useState<string | null>(null)
  const [captureLoading, setCaptureLoading] = useState(false)

  const clientConfig = {
    mode,
    environment,
    bearerToken: bearerToken.trim(),
    sellerId: sellerId.trim(),
  }

  const resolvedApiBase = getApiBaseUrl(environment)

  const effectiveCardToken =
    manualCardToken.trim() || resolvedCardToken.trim()

  const stopPolling = useCallback(() => {
    pollCancelRef.current = true
    setPolling(false)
  }, [])

  useEffect(() => {
    return () => {
      pollCancelRef.current = true
    }
  }, [])

  const fetchSellerList = useCallback(
    async (signal: AbortSignal) => {
      const token = bearerToken.trim()
      if (!token) {
        setSellers([])
        setSellerId('')
        setSellersLoadError(null)
        setSellersLoading(false)
        return
      }
      setSellersLoading(true)
      setSellersLoadError(null)
      try {
        const rows = await listSellers(
          { mode, environment, bearerToken: token },
          signal,
        )
        if (signal.aborted) {
          return
        }
        setSellers(rows)
        setSellerId((prev) =>
          prev && rows.some((r) => String(r.id) === prev) ? prev : '',
        )
      } catch (e) {
        if (signal.aborted) {
          return
        }
        setSellers([])
        if (e instanceof BempaggoRequestError) {
          setSellersLoadError(`${e.message}\n${formatJson(e.body)}`)
        } else {
          setSellersLoadError(e instanceof Error ? e.message : String(e))
        }
      } finally {
        if (!signal.aborted) {
          setSellersLoading(false)
        }
      }
    },
    [bearerToken, mode, environment],
  )

  useEffect(() => {
    const token = bearerToken.trim()
    if (!token) {
      setSellers([])
      setSellerId('')
      setSellersLoadError(null)
      setSellersLoading(false)
      return
    }
    const ac = new AbortController()
    const tid = window.setTimeout(() => {
      void fetchSellerList(ac.signal)
    }, 450)
    return () => {
      window.clearTimeout(tid)
      ac.abort()
    }
  }, [bearerToken, mode, environment, fetchSellerList])

  const openTicketWindow = useCallback((url: string) => {
    if (!url) {
      return
    }
    const w = 520
    const h = 720
    const sw =
      window.screenLeft !== undefined
        ? window.screenLeft
        : window.screenX
    const st =
      window.screenTop !== undefined ? window.screenTop : window.screenY
    const vw =
      window.innerWidth ||
      document.documentElement.clientWidth ||
      window.screen.width
    const vh =
      window.innerHeight ||
      document.documentElement.clientHeight ||
      window.screen.height
    const left = Math.round(sw + (vw - w) / 2)
    const top = Math.round(st + (vh - h) / 2)
    const features = [
      `width=${w}`,
      `height=${h}`,
      `left=${left}`,
      `top=${top}`,
      'scrollbars=yes',
      'resizable=yes',
    ].join(',')
    const win = window.open(url, 'bempaggo_ticket_oauth', features)
    if (win) {
      win.opener = null
      win.focus()
    }
  }, [])

  useEffect(() => {
    if (!ticketModalOpen) {
      return
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setTicketModalOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ticketModalOpen])

  const handleTicketLogin = async () => {
    setTicketError(null)
    setAuthUrl(null)
    if (!clientConfig.bearerToken || !clientConfig.sellerId) {
      setTicketError('Preencha token Bearer e seller ID.')
      return
    }
    setTicketLoading(true)
    try {
      const res = await ticketLogin(clientConfig, {
        cardType,
        cardReference: cardReference.trim() || undefined,
      })
      setAuthUrl(res.authUrl)
    } catch (e) {
      if (e instanceof BempaggoRequestError) {
        setTicketError(`${e.message}\n${formatJson(e.body)}`)
      } else {
        setTicketError(e instanceof Error ? e.message : String(e))
      }
    } finally {
      setTicketLoading(false)
    }
  }

  const handleLookupCard = async () => {
    setCardLookupError(null)
    if (!clientConfig.bearerToken || !clientConfig.sellerId) {
      setCardLookupError('Preencha token Bearer e seller ID.')
      return
    }
    const ref = cardReference.trim()
    if (!ref) {
      setCardLookupError('Informe o cardReference usado no login Ticket.')
      return
    }
    setCardLookupLoading(true)
    try {
      const card = await getVoucherCardByReference(clientConfig, ref)
      if (card.cardToken) {
        setResolvedCardToken(card.cardToken)
      } else {
        setCardLookupError('Resposta sem cardToken.')
      }
    } catch (e) {
      if (e instanceof BempaggoRequestError) {
        setCardLookupError(`${e.message}\n${formatJson(e.body)}`)
      } else {
        setCardLookupError(e instanceof Error ? e.message : String(e))
      }
    } finally {
      setCardLookupLoading(false)
    }
  }

  const startPolling = async () => {
    setCardLookupError(null)
    if (!clientConfig.bearerToken || !clientConfig.sellerId) {
      setCardLookupError('Preencha token Bearer e seller ID.')
      return
    }
    const ref = cardReference.trim()
    if (!ref) {
      setCardLookupError('Informe o cardReference.')
      return
    }
    pollCancelRef.current = false
    setPolling(true)
    setResolvedCardToken('')
    const started = Date.now()
    while (!pollCancelRef.current && Date.now() - started < POLL_MAX_MS) {
      try {
        const card = await getVoucherCardByReference(clientConfig, ref)
        if (card.cardToken) {
          setResolvedCardToken(card.cardToken)
          setPolling(false)
          return
        }
      } catch (e) {
        if (
          e instanceof BempaggoRequestError &&
          e.status === 404
        ) {
          await new Promise((r) => setTimeout(r, POLL_MS))
          continue
        }
        if (e instanceof BempaggoRequestError) {
          setCardLookupError(`${e.message}\n${formatJson(e.body)}`)
        } else {
          setCardLookupError(e instanceof Error ? e.message : String(e))
        }
        setPolling(false)
        return
      }
      await new Promise((r) => setTimeout(r, POLL_MS))
    }
    if (!pollCancelRef.current) {
      setCardLookupError('Tempo esgotado: cartão ainda não disponível.')
    }
    setPolling(false)
  }

  const handleCapture = async () => {
    setCaptureError(null)
    setCaptureResult(null)
    if (!clientConfig.bearerToken || !clientConfig.sellerId) {
      setCaptureError('Preencha token Bearer e seller ID.')
      return
    }
    const amount = Number.parseInt(amountCents, 10)
    if (!Number.isFinite(amount) || amount < 100) {
      setCaptureError(
        'Valor (centavos) deve ser inteiro ≥ 100 (mínimo exigido pela API de voucher).',
      )
      return
    }
    if (!effectiveCardToken) {
      setCaptureError('Obtenha ou cole o cardToken (tokenGateway) antes de cobrar.')
      return
    }
    if (!referenceId.trim()) {
      setCaptureError('Informe referenceId.')
      return
    }
    if (!customerName.trim() || !customerDocument.trim()) {
      setCaptureError('Informe nome e documento do cliente (CPF/CNPJ válido).')
      return
    }
    setCaptureLoading(true)
    try {
      const result = await createVoucherTicketPayment(clientConfig, {
        referenceId: referenceId.trim(),
        amountCents: amount,
        customerName: customerName.trim(),
        customerDocument: customerDocument.trim(),
        gatewayCardToken: effectiveCardToken,
        cardType,
      })
      setCaptureResult(
        [
          `HTTP ${result.status}`,
          result.chargeId ? `Content-Id (charge): ${result.chargeId}` : null,
          result.linkHeaders.length
            ? `Link: ${result.linkHeaders.join(' | ')}`
            : null,
        ]
          .filter(Boolean)
          .join('\n'),
      )
    } catch (e) {
      if (e instanceof BempaggoRequestError) {
        setCaptureError(`${e.message}\n${formatJson(e.body)}`)
      } else {
        setCaptureError(e instanceof Error ? e.message : String(e))
      }
    } finally {
      setCaptureLoading(false)
    }
  }

  return (
    <div className="app">
      <header className="header">
        <h1>Demo Bempaggo — Ticket (voucher) + captura</h1>
        <p className="lede">
          Exemplo para integradores: login OAuth Ticket, obtenção do{' '}
          <code>cardToken</code> e cobrança com{' '}
          <code>/vouchers/payments</code>. Em produção use credenciais e
          seller reais; em sandbox, dados de teste.
        </p>
      </header>

      <section className="panel">
        <h2>Configuração</h2>
        <div className="field-row">
          <label className="label">Ambiente Bempaggo</label>
          <select
            className="input"
            value={environment}
            onChange={(e) =>
              setEnvironment(e.target.value as BempaggoEnvironment)
            }
          >
            <option value="sandbox">Sandbox — {getApiBaseUrl('sandbox')}</option>
            <option value="production">
              Produção — {getApiBaseUrl('production')}
            </option>
          </select>
        </div>
        <p className="hint">
          {mode === 'proxy' ? (
            <>
              Proxy: requisições vão para{' '}
              <code>
                {environment === 'sandbox' ? '/api-sandbox' : '/api-production'}
              </code>{' '}
              (dev server encaminha para a URL do ambiente escolhido).
            </>
          ) : (
            <>
              URL direta: chamadas para <code>{resolvedApiBase}</code>. As APIs
              públicas da Bempaggo permitem CORS a partir do navegador; use
              proxy apenas se precisar de host alternativo no desenvolvimento.
            </>
          )}
        </p>
        <div className="field-row">
          <label className="label">Modo de chamada</label>
          <select
            className="input"
            value={mode}
            onChange={(e) => setMode(e.target.value as ApiMode)}
          >
            <option value="direct">
              URL direta (padrão — CORS permitido pela Bempaggo)
            </option>
            <option value="proxy">
              Proxy local (Vite — hosts opcionais via .env)
            </option>
          </select>
        </div>
        <div className="field-row">
          <label className="label" htmlFor="token">
            Bearer token
          </label>
          <input
            id="token"
            className="input mono"
            type="password"
            autoComplete="off"
            value={bearerToken}
            onChange={(e) => setBearerToken(e.target.value)}
            placeholder="Token OAuth2 Bempaggo"
          />
        </div>
        <div className="field-row">
          <label className="label" htmlFor="seller">
            Seller
          </label>
          <div className="inline seller-select-row">
            <select
              id="seller"
              className="input grow"
              value={sellerId}
              onChange={(e) => setSellerId(e.target.value)}
              disabled={!bearerToken.trim() || sellersLoading}
            >
              <option value="">
                {!bearerToken.trim()
                  ? 'Informe o token para carregar os vendedores…'
                  : sellersLoading
                    ? 'Carregando GET /v2/sellers…'
                    : sellers.length === 0
                      ? 'Nenhum seller na lista (ou erro ao carregar)'
                      : 'Selecione ID — nome'}
              </option>
              {sellers.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.id}
                  {s.name != null && s.name !== ''
                    ? ` — ${s.name}`
                    : ' — (sem nome)'}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn secondary"
              disabled={!bearerToken.trim() || sellersLoading}
              onClick={() => {
                const ac = new AbortController()
                void fetchSellerList(ac.signal)
              }}
            >
              Atualizar
            </button>
          </div>
          {sellersLoadError && (
            <pre className="error sellers-error">{sellersLoadError}</pre>
          )}
          <p className="hint">
            Lista via <code>GET /api/v2/sellers?limit=200&amp;offset=0</code>{' '}
            (primeira página). Use <strong>Atualizar</strong> após trocar o
            token ou o ambiente.
          </p>
        </div>
      </section>

      <section className="panel">
        <h2>1. Login Ticket (tokenização)</h2>
        <p className="hint">
          POST{' '}
          <code>
            /api/v2/sellers/&#123;sellerId&#125;/vouchers/ticket/tokens
          </code>
          . O assistente roda <strong>no modal</strong>: após a URL, o login
          Ticket carrega <strong>no iframe</strong> do próprio modal (com opções
          de popup/aba se o provedor bloquear).
        </p>
        <div className="actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setTicketError(null)
              setTicketModalOpen(true)
            }}
          >
            Abrir assistente no modal
          </button>
        </div>
        {authUrl && !ticketModalOpen && (
          <div className="result-block ticket-login-banner">
            <p className="hint">
              URL de login já obtida. Reabra o modal para novo popup, nova aba ou
              revisar a URL.
            </p>
            <div className="actions">
              <button
                type="button"
                className="btn secondary"
                onClick={() => setTicketModalOpen(true)}
              >
                Reabrir modal
              </button>
            </div>
          </div>
        )}
        {ticketError && !ticketModalOpen && (
          <pre className="error">{ticketError}</pre>
        )}
        {ticketModalOpen &&
          createPortal(
            <div
              className="modal-backdrop"
              onClick={() => setTicketModalOpen(false)}
              role="presentation"
            >
              <div
                className={`modal-dialog ${authUrl ? 'modal-dialog-ticket-sso' : 'modal-dialog-wide'}`}
                role="dialog"
                aria-modal="true"
                aria-labelledby="ticket-modal-title"
                onClick={(e) => e.stopPropagation()}
              >
                <h2 id="ticket-modal-title" className="modal-title">
                  {authUrl
                    ? 'Login Ticket (Edenred SSO)'
                    : 'Tokenização Ticket'}
                </h2>
                {!authUrl ? (
                  <>
                    <p className="modal-body">
                      Preencha e solicite a URL. O login Ticket abrirá{' '}
                      <strong>no iframe</strong> na próxima etapa deste modal.
                    </p>
                    <div className="field-row">
                      <label className="label">cardType</label>
                      <select
                        className="input narrow"
                        value={cardType}
                        onChange={(e) =>
                          setCardType(e.target.value as VoucherCardType)
                        }
                      >
                        <option value="MEAL">MEAL</option>
                        <option value="FOOD">FOOD</option>
                      </select>
                    </div>
                    <div className="field-row">
                      <label className="label" htmlFor="cardRefModal">
                        cardReference
                      </label>
                      <div className="inline">
                        <input
                          id="cardRefModal"
                          className="input mono grow"
                          value={cardReference}
                          onChange={(e) => setCardReference(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn secondary"
                          onClick={() => setCardReference(crypto.randomUUID())}
                        >
                          Novo UUID
                        </button>
                      </div>
                    </div>
                    {ticketError && (
                      <pre className="error modal-error">{ticketError}</pre>
                    )}
                    <div className="modal-actions">
                      <button
                        type="button"
                        className="btn"
                        disabled={ticketLoading}
                        onClick={handleTicketLogin}
                      >
                        {ticketLoading ? 'Solicitando…' : 'Obter URL de login'}
                      </button>
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={() => setTicketModalOpen(false)}
                      >
                        Fechar
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="modal-body">
                      Faça o login na área abaixo. Se a página não carregar (política
                      do Edenred contra iframe), use <strong>nova aba</strong> ou{' '}
                      <strong>popup</strong>. O retorno segue para o{' '}
                      <code>redirect_uri</code> da Bempaggo.
                    </p>
                    <div className="ticket-modal-iframe-wrap">
                      <iframe
                        title="Login Ticket — Edenred OAuth"
                        className="ticket-modal-iframe"
                        src={authUrl}
                        referrerPolicy="no-referrer-when-downgrade"
                      />
                    </div>
                    <div className="modal-actions modal-actions-compact">
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={() => openTicketWindow(authUrl)}
                      >
                        Abrir em janela popup
                      </button>
                      <a
                        className="btn secondary modal-btn-full"
                        href={authUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Abrir em nova aba
                      </a>
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={() => {
                          setAuthUrl(null)
                          setTicketError(null)
                        }}
                      >
                        Nova tokenização
                      </button>
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={() => setTicketModalOpen(false)}
                      >
                        Fechar
                      </button>
                    </div>
                    <details className="modal-details">
                      <summary className="modal-details-summary">
                        authUrl (referência para integradores)
                      </summary>
                      <textarea
                        className="input mono block modal-url"
                        readOnly
                        rows={3}
                        value={authUrl}
                      />
                    </details>
                    <p className="hint modal-footer-hint">
                      Depois do login, use o mesmo <code>cardReference</code> no
                      passo 2.
                    </p>
                  </>
                )}
              </div>
            </div>,
            document.body,
          )}
      </section>

      <section className="panel">
        <h2>2. Obter cardToken</h2>
        <p className="hint">
          GET{' '}
          <code>
            /api/v2/sellers/&#123;sellerId&#125;/vouchers/cards/&#123;cardReference&#125;
          </code>{' '}
          — ou use o webhook <code>TICKET_TOKEN</code> e cole o token abaixo.
        </p>
        <div className="actions wrap">
          <button
            type="button"
            className="btn"
            disabled={cardLookupLoading || polling}
            onClick={handleLookupCard}
          >
            {cardLookupLoading ? 'Consultando…' : 'Consultar agora'}
          </button>
          {!polling ? (
            <button type="button" className="btn secondary" onClick={startPolling}>
              Polling (~2,5s, até 2 min)
            </button>
          ) : (
            <button
              type="button"
              className="btn secondary"
              onClick={stopPolling}
            >
              Parar polling
            </button>
          )}
        </div>
        {cardLookupError && <pre className="error">{cardLookupError}</pre>}
        {resolvedCardToken && (
          <div className="result-block">
            <p className="label">cardToken (via API)</p>
            <code className="token-preview mono">{resolvedCardToken}</code>
          </div>
        )}
        <div className="field-row">
          <label className="label" htmlFor="manualToken">
            Ou cole o cardToken manualmente
          </label>
          <input
            id="manualToken"
            className="input mono"
            value={manualCardToken}
            onChange={(e) => setManualCardToken(e.target.value)}
            placeholder="UUID retornado no webhook"
          />
        </div>
      </section>

      <section className="panel">
        <h2>3. Cobrança Ticket (captura automática)</h2>
        <p className="hint">
          POST{' '}
          <code>
            /api/v2/sellers/&#123;sellerId&#125;/vouchers/payments
          </code>{' '}
          — usa o <code>tokenGateway</code> do passo 2 (<code>cardBrand: TICKET</code>
          , mesmo <code>cardType</code> do passo 1). Não use{' '}
          <code>orders/credit-card/authorize</code>: esse fluxo espera{' '}
          <code>CardToken</code> de <code>/cards/tokens</code>, não voucher Ticket.
        </p>
        <div className="field-row">
          <label className="label" htmlFor="refId">
            referenceId
          </label>
          <input
            id="refId"
            className="input mono"
            value={referenceId}
            onChange={(e) => setReferenceId(e.target.value)}
            maxLength={32}
          />
        </div>
        <div className="field-row">
          <label className="label" htmlFor="amount">
            Valor (centavos, mín. 100)
          </label>
          <input
            id="amount"
            className="input narrow"
            inputMode="numeric"
            value={amountCents}
            onChange={(e) => setAmountCents(e.target.value)}
          />
        </div>
        <div className="field-row">
          <label className="label" htmlFor="custName">
            Nome do cliente
          </label>
          <input
            id="custName"
            className="input"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
          />
        </div>
        <div className="field-row">
          <label className="label" htmlFor="doc">
            Documento (CPF/CNPJ, só dígitos)
          </label>
          <input
            id="doc"
            className="input mono"
            inputMode="numeric"
            value={customerDocument}
            onChange={(e) => setCustomerDocument(e.target.value)}
            placeholder="ex.: 12345678909"
          />
        </div>
        <p className="hint">
          Token efetivo (tokenGateway):{' '}
          {effectiveCardToken ? (
            <span className="ok">definido</span>
          ) : (
            <span className="warn">pendente</span>
          )}
        </p>
        <div className="actions">
          <button
            type="button"
            className="btn"
            disabled={captureLoading}
            onClick={handleCapture}
          >
            {captureLoading ? 'Processando…' : 'Cobrar (voucher Ticket)'}
          </button>
        </div>
        {captureResult && <pre className="success">{captureResult}</pre>}
        {captureError && <pre className="error">{captureError}</pre>}
      </section>

      <footer className="footer">
        <p>
          Documentação interna: quando existir{' '}
          <code>docs/integracao-voucher-ticket.html</code> no repositório da
          API, alinhe os textos deste demo a esse guia.
        </p>
      </footer>
    </div>
  )
}
