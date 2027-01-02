-- ChacalPay schema. Compatível com SQLite (local) e Cloudflare D1 (produção).
-- Valores monetários são sempre inteiros em centavos.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'merchant' CHECK (role IN ('merchant', 'admin')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS merchants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  brand_name TEXT NOT NULL,
  legal_name TEXT,
  document TEXT,
  website TEXT,
  phone TEXT,
  withdrawal_pix_key TEXT,
  status TEXT NOT NULL DEFAULT 'incomplete' CHECK (status IN ('incomplete', 'under_review', 'approved', 'rejected', 'suspended')),
  status_reason TEXT,
  fee_bps INTEGER NOT NULL DEFAULT 777,
  fixed_fee_cents INTEGER NOT NULL DEFAULT 380,
  brand_color TEXT NOT NULL DEFAULT '#ff7a00',
  brand_logo_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_email ON login_attempts(email, created_at);

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  label TEXT NOT NULL,
  prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_api_keys_merchant ON api_keys(merchant_id);

CREATE TABLE IF NOT EXISTS payment_links (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  name TEXT NOT NULL,
  description TEXT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_links_merchant ON payment_links(merchant_id);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  payment_link_id TEXT REFERENCES payment_links(id),
  status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'expired', 'refunded')),
  method TEXT NOT NULL DEFAULT 'pix',
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  fee_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'BRL',
  description TEXT,
  customer_name TEXT NOT NULL,
  customer_email TEXT,
  customer_document TEXT,
  metadata TEXT,
  pix_txid TEXT NOT NULL,
  pix_code TEXT NOT NULL,
  idempotency_key TEXT,
  expires_at TEXT NOT NULL,
  paid_at TEXT,
  refunded_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_idempotency ON payments(merchant_id, idempotency_key);
CREATE INDEX IF NOT EXISTS idx_payments_merchant_created ON payments(merchant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_payments_status_expires ON payments(status, expires_at);

-- Razão financeira. Saldo = SUM(amount_cents). (type, ref_id) é único: toda operação é idempotente.
CREATE TABLE IF NOT EXISTS ledger_entries (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  type TEXT NOT NULL CHECK (type IN ('payment', 'fee', 'refund', 'withdrawal_hold', 'withdrawal_release', 'adjustment')),
  ref_id TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (type, ref_id)
);
CREATE INDEX IF NOT EXISTS idx_ledger_merchant ON ledger_entries(merchant_id, created_at);

CREATE TABLE IF NOT EXISTS withdrawals (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  pix_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('requested', 'approved', 'paid', 'rejected')),
  review_note TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_withdrawals_merchant ON withdrawals(merchant_id, created_at);

CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  url TEXT NOT NULL,
  events TEXT NOT NULL,
  secret TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_endpoints_merchant ON webhook_endpoints(merchant_id);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  endpoint_id TEXT NOT NULL REFERENCES webhook_endpoints(id),
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  payment_id TEXT,
  event TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'delivered', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_status_code INTEGER,
  last_error TEXT,
  next_attempt_at TEXT,
  delivered_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_deliveries_due ON webhook_deliveries(status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_deliveries_merchant ON webhook_deliveries(merchant_id, created_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  merchant_id TEXT,
  actor_type TEXT NOT NULL,
  actor_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  details TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_merchant ON audit_logs(merchant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_target ON audit_logs(target);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Crescimento: cupons, order bump e pixels de conversão.
CREATE TABLE IF NOT EXISTS coupons (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  code TEXT NOT NULL,
  percent_off INTEGER,
  amount_off_cents INTEGER,
  max_uses INTEGER,
  uses INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  UNIQUE (merchant_id, code)
);

CREATE TABLE IF NOT EXISTS order_bumps (
  id TEXT PRIMARY KEY,
  link_id TEXT NOT NULL REFERENCES payment_links(id),
  title TEXT NOT NULL,
  description TEXT,
  amount_cents INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_order_bumps_link ON order_bumps(link_id);

CREATE TABLE IF NOT EXISTS merchant_pixels (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  provider TEXT NOT NULL CHECK (provider IN ('meta', 'google', 'tiktok')),
  pixel_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (merchant_id, provider)
);

CREATE TABLE IF NOT EXISTS checkout_settings (
  link_id TEXT PRIMARY KEY REFERENCES payment_links(id),
  headline TEXT,
  message TEXT,
  accent_color TEXT,
  success_message TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_recoveries (
  original_payment_id TEXT PRIMARY KEY REFERENCES payments(id),
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  new_payment_id TEXT NOT NULL REFERENCES payments(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recoveries_merchant ON payment_recoveries(merchant_id, created_at);

CREATE TABLE IF NOT EXISTS notification_settings (
  merchant_id TEXT PRIMARY KEY REFERENCES merchants(id),
  email_paid INTEGER NOT NULL DEFAULT 1,
  email_expired INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_outbox (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  payment_id TEXT,
  kind TEXT NOT NULL,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_html TEXT NOT NULL,
  body_text TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_outbox_status ON email_outbox(status, created_at);
CREATE INDEX IF NOT EXISTS idx_outbox_merchant ON email_outbox(merchant_id, created_at);

CREATE TABLE IF NOT EXISTS merchant_members (
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('admin', 'finance', 'developer', 'support')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (merchant_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_members_user ON merchant_members(user_id);

CREATE TABLE IF NOT EXISTS merchant_method_terms (
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  method TEXT NOT NULL CHECK (method IN ('pix', 'cartao', 'boleto')),
  fee_bps INTEGER NOT NULL DEFAULT 0,
  fixed_fee_cents INTEGER NOT NULL DEFAULT 0,
  release_days INTEGER NOT NULL DEFAULT 0 CHECK (release_days BETWEEN 0 AND 60),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (merchant_id, method)
);

CREATE TABLE IF NOT EXISTS payment_releases (
  payment_id TEXT PRIMARY KEY REFERENCES payments(id),
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  net_cents INTEGER NOT NULL,
  available_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_releases_merchant ON payment_releases(merchant_id, available_at);

CREATE TABLE IF NOT EXISTS kyc_files (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  kind TEXT NOT NULL CHECK (kind IN ('identidade', 'selfie', 'cartao_cnpj', 'contrato_social', 'comprovante_endereco', 'doc_frente', 'doc_verso', 'selfie_documento')),
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  chunks INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note TEXT,
  uploaded_by TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kyc_merchant ON kyc_files(merchant_id, kind, created_at);

CREATE TABLE IF NOT EXISTS kyc_chunks (
  file_id TEXT NOT NULL REFERENCES kyc_files(id),
  seq INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (file_id, seq)
);

-- Link curto (QR Code) para o seller tirar as fotos dos documentos pelo celular. Só o hash do link é guardado.
CREATE TABLE IF NOT EXISTS kyc_links (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_kyc_links_merchant ON kyc_links(merchant_id, created_at);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);

-- Dados do cadastro além dos campos da loja (CPF ou CNPJ, responsável, endereço).
CREATE TABLE IF NOT EXISTS merchant_profiles (
  merchant_id TEXT PRIMARY KEY REFERENCES merchants(id),
  person_type TEXT NOT NULL CHECK (person_type IN ('pf', 'pj')),
  responsible_name TEXT,
  birth_date TEXT,
  mother_name TEXT,
  zip TEXT,
  street TEXT,
  number TEXT,
  complement TEXT,
  district TEXT,
  city TEXT,
  state TEXT,
  updated_at TEXT NOT NULL
);

-- Parceiro de Pix (ex.: Efí). Uma conta de recebimento por lojista, criada no parceiro após a aprovação.
CREATE TABLE IF NOT EXISTS provider_accounts (
  merchant_id TEXT PRIMARY KEY REFERENCES merchants(id),
  provider TEXT NOT NULL,
  subaccount_ref TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'active', 'blocked')),
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Cobrança criada no parceiro, para conciliação por consulta (não depende só de webhook).
CREATE TABLE IF NOT EXISTS payment_provider_refs (
  payment_id TEXT PRIMARY KEY REFERENCES payments(id),
  provider TEXT NOT NULL,
  provider_charge_id TEXT NOT NULL,
  end_to_end_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_provider_refs_provider ON payment_provider_refs(provider, provider_charge_id);

-- Permissões das contas administrativas. Só o administrador raiz gerencia a equipe.
CREATE TABLE IF NOT EXISTS admin_access (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  is_root INTEGER NOT NULL DEFAULT 0,
  restricted INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  restricted_at TEXT,
  created_at TEXT NOT NULL
);

-- Recuperação de senha: o link leva um token aleatório; aqui fica só o hash.
CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id, created_at);

-- Produtos (físico ou digital). Cada produto tem um link de pagamento próprio: o checkout do Athenys.
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  link_id TEXT NOT NULL UNIQUE REFERENCES payment_links(id),
  kind TEXT NOT NULL CHECK (kind IN ('digital', 'physical')),
  name TEXT NOT NULL,
  description TEXT,
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  image_url TEXT,
  access_url TEXT,
  access_note TEXT,
  sku TEXT,
  stock INTEGER,
  shipping_cents INTEGER NOT NULL DEFAULT 0,
  weight_grams INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_merchant ON products(merchant_id, created_at);

-- Entrega de pedidos de produtos físicos.
CREATE TABLE IF NOT EXISTS order_shipping (
  payment_id TEXT PRIMARY KEY REFERENCES payments(id),
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  phone TEXT,
  zip TEXT NOT NULL,
  street TEXT NOT NULL,
  number TEXT NOT NULL,
  complement TEXT,
  district TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'shipped', 'delivered')),
  tracking_code TEXT,
  shipped_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_order_shipping_merchant ON order_shipping(merchant_id, created_at);

-- Recursos extras do checkout Athenys por link: banner, contador de oferta, garantia, depoimentos e prova social.
CREATE TABLE IF NOT EXISTS checkout_extras (
  link_id TEXT PRIMARY KEY REFERENCES payment_links(id),
  banner_url TEXT,
  timer_minutes INTEGER NOT NULL DEFAULT 0,
  timer_text TEXT,
  guarantee_days INTEGER NOT NULL DEFAULT 0,
  testimonials TEXT,
  show_sales_count INTEGER NOT NULL DEFAULT 0,
  require_phone INTEGER NOT NULL DEFAULT 0,
  require_document INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- Configurações do produto no estilo da página de produto (nome interno, garantia, vídeo, entrega, suporte, upsell, exit popup).
CREATE TABLE IF NOT EXISTS product_settings (
  product_id TEXT PRIMARY KEY REFERENCES products(id),
  internal_name TEXT,
  category TEXT,
  guarantee_days INTEGER NOT NULL DEFAULT 7,
  video_url TEXT,
  delivery TEXT NOT NULL DEFAULT 'email' CHECK (delivery IN ('external', 'email', 'physical')),
  confirm_email INTEGER NOT NULL DEFAULT 0,
  coupon_field INTEGER NOT NULL DEFAULT 1,
  request_address INTEGER NOT NULL DEFAULT 0,
  support_email TEXT,
  support_whatsapp TEXT,
  producer_name TEXT,
  sales_page_url TEXT,
  upsell_link_id TEXT,
  upsell_title TEXT,
  thankyou_url TEXT,
  exit_enabled INTEGER NOT NULL DEFAULT 0,
  exit_title TEXT,
  exit_coupon TEXT,
  updated_at TEXT NOT NULL
);

-- Imagem do produto enviada pelo painel (JPEG reduzido no navegador, em base64).
CREATE TABLE IF NOT EXISTS product_images (
  product_id TEXT PRIMARY KEY REFERENCES products(id),
  mime TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Ofertas extras de um produto: outro preço com checkout e link próprios.
CREATE TABLE IF NOT EXISTS product_offers (
  link_id TEXT PRIMARY KEY REFERENCES payment_links(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_product_offers_product ON product_offers(product_id);

-- Construtor de checkout: blocos (linhas e componentes) e tema de cada checkout, em JSON validado.
CREATE TABLE IF NOT EXISTS checkout_layouts (
  link_id TEXT PRIMARY KEY REFERENCES payment_links(id),
  layout TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Webhooks no formato Cakto: nome, filtro de produtos e tipo de disparo de cada endpoint.
-- Endpoint sem linha aqui usa o formato antigo da API (payment.*).
CREATE TABLE IF NOT EXISTS webhook_settings (
  endpoint_id TEXT PRIMARY KEY REFERENCES webhook_endpoints(id),
  name TEXT NOT NULL,
  product_ids TEXT NOT NULL DEFAULT '[]',
  mode TEXT NOT NULL DEFAULT 'individual' CHECK (mode IN ('individual', 'grouped')),
  created_at TEXT NOT NULL
);

-- Escopos de cada chave de API (leitura/escrita por recurso). Chave sem linha aqui tem acesso total.
CREATE TABLE IF NOT EXISTS api_key_scopes (
  key_id TEXT PRIMARY KEY REFERENCES api_keys(id),
  scopes TEXT NOT NULL
);

-- Rastreamento próprio (no lugar de ferramentas pagas de UTM).
-- Visitas ao checkout com as UTMs de origem (uma por visitante, link e sessão de 30 min).
CREATE TABLE IF NOT EXISTS tracking_visits (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  link_id TEXT NOT NULL REFERENCES payment_links(id),
  visitor_id TEXT NOT NULL,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  utm_content TEXT,
  utm_term TEXT,
  device TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tracking_visits_merchant ON tracking_visits(merchant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_tracking_visits_visitor ON tracking_visits(visitor_id, link_id, created_at);

-- Dados de rastreamento de cada venda (UTMs, ids da Meta, IP e navegador para a API de Conversões).
CREATE TABLE IF NOT EXISTS payment_tracking (
  payment_id TEXT PRIMARY KEY REFERENCES payments(id),
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  visitor_id TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  utm_content TEXT,
  utm_term TEXT,
  src TEXT,
  sck TEXT,
  fbc TEXT,
  fbp TEXT,
  client_ip TEXT,
  user_agent TEXT,
  page_url TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payment_tracking_merchant ON payment_tracking(merchant_id, created_at);

-- Gasto com anúncios lançado pelo lojista, por dia e campanha (para ROAS, CPA e lucro).
CREATE TABLE IF NOT EXISTS ad_spend (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  day TEXT NOT NULL,
  utm_source TEXT,
  utm_campaign TEXT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ad_spend_merchant ON ad_spend(merchant_id, day);

-- API de Conversões da Meta: vendas enviadas pelo servidor ao pixel.
CREATE TABLE IF NOT EXISTS meta_capi (
  merchant_id TEXT PRIMARY KEY REFERENCES merchants(id),
  pixel_id TEXT NOT NULL,
  access_token TEXT NOT NULL,
  test_event_code TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS meta_capi_events (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  payment_id TEXT NOT NULL,
  event_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed')),
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_meta_capi_events_merchant ON meta_capi_events(merchant_id, created_at);

-- Conexão com o Meta Ads (token do próprio lojista) para puxar campanhas, gasto e orçamento.
CREATE TABLE IF NOT EXISTS meta_ads_conn (
  merchant_id TEXT PRIMARY KEY REFERENCES merchants(id),
  access_token TEXT NOT NULL,
  accounts TEXT NOT NULL DEFAULT '[]',
  last_sync_at TEXT,
  last_error TEXT,
  updated_at TEXT NOT NULL
);
-- Objetos do Meta Ads (campanha, conjunto, anúncio) com status e orçamento atuais.
CREATE TABLE IF NOT EXISTS meta_ads_objects (
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  level TEXT NOT NULL CHECK (level IN ('campaign', 'adset', 'ad')),
  object_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  campaign_id TEXT,
  adset_id TEXT,
  name TEXT NOT NULL,
  status TEXT,
  effective_status TEXT,
  daily_budget_cents INTEGER,
  lifetime_budget_cents INTEGER,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (merchant_id, level, object_id)
);
-- Métricas diárias do Meta Ads por objeto (gasto, impressões, cliques).
CREATE TABLE IF NOT EXISTS meta_ads_insights (
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  level TEXT NOT NULL CHECK (level IN ('campaign', 'adset', 'ad')),
  object_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  day TEXT NOT NULL,
  spend_cents INTEGER NOT NULL DEFAULT 0,
  impressions INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (merchant_id, level, object_id, day)
);
CREATE INDEX IF NOT EXISTS idx_meta_ads_insights_day ON meta_ads_insights(merchant_id, day);

-- Ajustes do rastreamento: imposto sobre o faturamento e custo por venda, para o lucro real.
CREATE TABLE IF NOT EXISTS tracking_settings (
  merchant_id TEXT PRIMARY KEY REFERENCES merchants(id),
  tax_bps INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- Apps (Integrações > Apps, como na Cakto). Cada app é um webhook com credenciais do app.
-- Apps com URL recebem o webhook no formato Cakto; UTMify, Memberkit e Cademí são chamados pela API deles.
CREATE TABLE IF NOT EXISTS app_integrations (
  endpoint_id TEXT PRIMARY KEY REFERENCES webhook_endpoints(id),
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  app TEXT NOT NULL,
  credentials TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_app_integrations_merchant ON app_integrations(merchant_id, app);

-- Aviso por cobrança: endereço enviado em postback_url na API (checkouts parceiros, como Zedy e Vega).
CREATE TABLE IF NOT EXISTS payment_postbacks (
  payment_id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  url TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Imagens enviadas pelo editor do checkout (foto, banner e componentes do construtor).
CREATE TABLE IF NOT EXISTS checkout_images (
  id TEXT PRIMARY KEY,
  link_id TEXT NOT NULL REFERENCES payment_links(id),
  mime TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_checkout_images_link ON checkout_images(link_id);

-- Logo enviado pela loja. O endereço dele fica em merchants.brand_logo_url.
CREATE TABLE IF NOT EXISTS brand_logos (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  mime TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_brand_logos_merchant ON brand_logos(merchant_id);

-- Foto do link de pagamento. Sem ela, o checkout usa a imagem do produto, quando houver.
CREATE TABLE IF NOT EXISTS link_photos (
  link_id TEXT PRIMARY KEY REFERENCES payment_links(id),
  url TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Área de membros Athenys. A linha ativa define o canal "Área de membros Athenys" do produto
-- (em product_settings.delivery ele fica gravado como 'email', que é o que o CHECK aceita).
CREATE TABLE IF NOT EXISTS member_areas (
  product_id TEXT PRIMARY KEY REFERENCES products(id),
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  active INTEGER NOT NULL DEFAULT 1,
  title TEXT,
  description TEXT,
  banner_url TEXT,
  accent_color TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_member_areas_merchant ON member_areas(merchant_id);

CREATE TABLE IF NOT EXISTS area_modules (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  title TEXT NOT NULL,
  cover_url TEXT,
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_area_modules_product ON area_modules(product_id, position);

CREATE TABLE IF NOT EXISTS area_lessons (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  module_id TEXT NOT NULL REFERENCES area_modules(id),
  title TEXT NOT NULL,
  video_url TEXT,
  body TEXT,
  published INTEGER NOT NULL DEFAULT 0,
  release_days INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_area_lessons_product ON area_lessons(product_id, position);

-- Material da aula: um link ou um arquivo guardado em partes (area_file_chunks).
CREATE TABLE IF NOT EXISTS area_materials (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  lesson_id TEXT NOT NULL REFERENCES area_lessons(id),
  title TEXT NOT NULL,
  url TEXT,
  filename TEXT,
  mime TEXT,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  chunks INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_area_materials_product ON area_materials(product_id, lesson_id);
CREATE TABLE IF NOT EXISTS area_file_chunks (
  material_id TEXT NOT NULL REFERENCES area_materials(id),
  seq INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (material_id, seq)
);

CREATE TABLE IF NOT EXISTS area_images (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  mime TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_area_images_product ON area_images(product_id);

-- Alunos: compradores com acesso à área de membros. Conta única por e-mail, sem senha.
CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT
);
CREATE TABLE IF NOT EXISTS enrollments (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  student_id TEXT NOT NULL REFERENCES students(id),
  payment_id TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked', 'refunded')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (product_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_enrollments_student ON enrollments(student_id, status);
CREATE INDEX IF NOT EXISTS idx_enrollments_payment ON enrollments(payment_id);
CREATE TABLE IF NOT EXISTS lesson_progress (
  student_id TEXT NOT NULL REFERENCES students(id),
  lesson_id TEXT NOT NULL REFERENCES area_lessons(id),
  product_id TEXT NOT NULL,
  seen_at TEXT NOT NULL,
  done_at TEXT,
  PRIMARY KEY (student_id, lesson_id)
);
CREATE INDEX IF NOT EXISTS idx_progress_product ON lesson_progress(product_id, student_id);

-- Entrada do aluno: link e código por e-mail (guardados só como hash) e sessões.
CREATE TABLE IF NOT EXISTS student_tokens (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id),
  product_id TEXT,
  code_hash TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_student_tokens_student ON student_tokens(student_id, created_at);
-- scope_product_id: sessão aberta pela tela do pedido só enxerga o produto daquele pedido.
CREATE TABLE IF NOT EXISTS student_sessions (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id),
  scope_product_id TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- Quem está enviando cada e-mail da fila e quando ele pode ser tentado de novo.
CREATE TABLE IF NOT EXISTS email_claims (
  email_id TEXT PRIMARY KEY REFERENCES email_outbox(id),
  until TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_outbox_payment ON email_outbox(payment_id);

-- Produto físico: fotos em ordem (a primeira é a capa). Foto antiga do produto entra só com o endereço, sem dados.
CREATE TABLE IF NOT EXISTS product_photos (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  url TEXT NOT NULL,
  mime TEXT,
  data TEXT,
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_product_photos_product ON product_photos(product_id, position);

-- Opções do produto (Cor, Tamanho), em JSON validado. As combinações e o estoque ficam em product_variants.
CREATE TABLE IF NOT EXISTS product_options (
  product_id TEXT PRIMARY KEY REFERENCES products(id),
  options TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_variants (
  product_id TEXT NOT NULL REFERENCES products(id),
  label TEXT NOT NULL,
  stock INTEGER,
  PRIMARY KEY (product_id, label)
);

-- Opções de frete do produto. Sem linha aqui, vale o frete fixo de products.shipping_cents.
-- origin_*: cidade de onde o pedido sai (vazio: a do cadastro da loja).
CREATE TABLE IF NOT EXISTS product_shipping (
  product_id TEXT PRIMARY KEY REFERENCES products(id),
  methods TEXT NOT NULL,
  free_from_cents INTEGER,
  origin_city TEXT,
  origin_state TEXT,
  updated_at TEXT NOT NULL
);

-- O que foi comprado em cada pedido físico: quantidade, variação e frete escolhidos.
CREATE TABLE IF NOT EXISTS order_items (
  payment_id TEXT PRIMARY KEY REFERENCES payments(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL,
  variant TEXT,
  unit_cents INTEGER NOT NULL,
  shipping_method TEXT,
  shipping_deadline TEXT,
  shipping_cents INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bump_photos (
  bump_id TEXT PRIMARY KEY REFERENCES order_bumps(id),
  url TEXT NOT NULL
);

-- Checkout de produto físico: barra de aviso, desconto para pagamento no Pix e brinde a partir de um valor.
CREATE TABLE IF NOT EXISTS checkout_perks (
  link_id TEXT PRIMARY KEY REFERENCES payment_links(id),
  notice TEXT,
  pix_percent INTEGER NOT NULL DEFAULT 0,
  gift_title TEXT,
  gift_photo TEXT,
  gift_from_cents INTEGER,
  updated_at TEXT NOT NULL
);

-- Checkout criado pela API, para lojas com código próprio. ask_*: 1 quando a Athenys pede, 0 quando a loja já pediu.
CREATE TABLE IF NOT EXISTS checkout_api_settings (
  merchant_id TEXT PRIMARY KEY REFERENCES merchants(id),
  ask_customer INTEGER NOT NULL DEFAULT 1,
  ask_document INTEGER NOT NULL DEFAULT 1,
  ask_address INTEGER NOT NULL DEFAULT 1,
  return_url TEXT,
  updated_at TEXT NOT NULL
);

-- Pedido enviado pela loja: produtos, frete, comprador e escolhas, em JSON validado.
CREATE TABLE IF NOT EXISTS checkout_sessions (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  data TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_checkout_sessions_merchant ON checkout_sessions(merchant_id, expires_at);

-- Cobranças de cada checkout, com os dados finais do comprador e o frete escolhido.
CREATE TABLE IF NOT EXISTS checkout_payments (
  payment_id TEXT PRIMARY KEY REFERENCES payments(id),
  checkout_id TEXT NOT NULL REFERENCES checkout_sessions(id),
  buyer TEXT NOT NULL,
  shipping TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_checkout_payments_checkout ON checkout_payments(checkout_id);

-- Lojas conectadas: um vendedor pode ter várias, cada uma com marca, escolhas do checkout e chaves próprias.
-- mode: 'checkout' leva o comprador ao checkout da Athenys; 'pix' mostra o Pix dentro do site da loja.
CREATE TABLE IF NOT EXISTS checkout_stores (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  name TEXT NOT NULL,
  color TEXT,
  logo_url TEXT,
  mode TEXT NOT NULL DEFAULT 'checkout' CHECK (mode IN ('checkout', 'pix')),
  ask_customer INTEGER NOT NULL DEFAULT 1,
  ask_document INTEGER NOT NULL DEFAULT 1,
  ask_address INTEGER NOT NULL DEFAULT 1,
  return_url TEXT,
  postback_url TEXT,
  last_order_at TEXT,
  last_error TEXT,
  last_error_at TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_checkout_stores_merchant ON checkout_stores(merchant_id, created_at);

-- Quem configurou antes de existirem as lojas começa com uma loja igual.
INSERT INTO checkout_stores (id, merchant_id, name, ask_customer, ask_document, ask_address, return_url, created_at, updated_at)
  SELECT 'loja_' || substr(s.merchant_id, instr(s.merchant_id, '_') + 1), s.merchant_id, m.brand_name, s.ask_customer, s.ask_document, s.ask_address, s.return_url, s.updated_at, s.updated_at
    FROM checkout_api_settings s JOIN merchants m ON m.id = s.merchant_id
   WHERE NOT EXISTS (SELECT 1 FROM checkout_stores c WHERE c.merchant_id = s.merchant_id);

CREATE TABLE IF NOT EXISTS checkout_store_logos (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES checkout_stores(id),
  mime TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Chave de uma loja só enxerga os pedidos dela. Chave sem loja vale para a conta inteira.
CREATE TABLE IF NOT EXISTS checkout_store_keys (
  key_id TEXT PRIMARY KEY REFERENCES api_keys(id),
  store_id TEXT NOT NULL REFERENCES checkout_stores(id)
);
CREATE INDEX IF NOT EXISTS idx_checkout_store_keys_store ON checkout_store_keys(store_id);

CREATE TABLE IF NOT EXISTS checkout_store_payments (
  payment_id TEXT PRIMARY KEY REFERENCES payments(id),
  store_id TEXT NOT NULL REFERENCES checkout_stores(id)
);
CREATE INDEX IF NOT EXISTS idx_checkout_store_payments_store ON checkout_store_payments(store_id);

-- Rota do Pix escolhida por cada conta. Sem linha aqui, vale o parceiro padrão da plataforma.
CREATE TABLE IF NOT EXISTS merchant_pix_routes (
  merchant_id TEXT PRIMARY KEY REFERENCES merchants(id),
  provider TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Painel da Athenys (/login/hub): segundo fator, sessões, quem entrou e avisos.
CREATE TABLE IF NOT EXISTS admin_totp (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  totp_secret TEXT NOT NULL,
  confirmed_at TEXT,
  last_step INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_backup_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_backup_user ON admin_backup_codes(user_id);

-- Senha conferida, esperando o código do celular. O id é o hash do token do cookie.
CREATE TABLE IF NOT EXISTS admin_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  session_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  ip TEXT,
  user_agent TEXT,
  place TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_user ON admin_sessions(user_id);

CREATE TABLE IF NOT EXISTS admin_entries (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  email TEXT NOT NULL,
  result TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  place TEXT,
  device TEXT,
  new_device INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_entries_created ON admin_entries(created_at);
CREATE INDEX IF NOT EXISTS idx_admin_entries_email ON admin_entries(email, created_at);

-- Sem uso desde 30/12/2026: a entrada do painel voltou a abrir em qualquer navegador. Fica pelas linhas que já existem em produção.
CREATE TABLE IF NOT EXISTS admin_devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  user_agent TEXT,
  place TEXT,
  created_at TEXT NOT NULL,
  last_used_at TEXT NOT NULL,
  revoked_at TEXT
);

-- Quem entra no painel só com e-mail e senha, sem o código do celular (decisão da conta principal, que nunca fica aqui).
CREATE TABLE IF NOT EXISTS admin_password_only (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

-- A segunda pessoa, seja qual for a conta, entra só com e-mail e senha.
INSERT OR IGNORE INTO admin_password_only (user_id, created_by, created_at)
  SELECT u.id, r.user_id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM users u JOIN admin_access r ON r.is_root = 1
   WHERE u.role = 'admin' AND u.id NOT IN (SELECT user_id FROM admin_access WHERE is_root = 1);

-- Quem abriu a tela de entrada do painel, e quem foi bloqueado. id = hash do cookie do navegador. Lugar aproximado, pelo IP.
CREATE TABLE IF NOT EXISTS admin_visits (
  id TEXT PRIMARY KEY,
  ip TEXT,
  user_agent TEXT,
  model TEXT,
  system TEXT,
  screen TEXT,
  place TEXT,
  lat REAL,
  lon REAL,
  visits INTEGER NOT NULL DEFAULT 1,
  away INTEGER NOT NULL DEFAULT 0,
  here_since TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  blocked_at TEXT,
  blocked_by TEXT,
  block_ip INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_admin_visits_seen ON admin_visits(last_seen_at);

-- Convites do painel, de uso único. Só o hash fica guardado.
CREATE TABLE IF NOT EXISTS admin_links (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('convite', 'aparelho')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

-- Separado das inscrições dos lojistas: o mesmo navegador pode receber os dois tipos de aviso.
CREATE TABLE IF NOT EXISTS admin_push (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL
);

-- Conta bloqueada ou excluída pela Athenys. Vendas e lançamentos continuam guardados.
CREATE TABLE IF NOT EXISTS merchant_controls (
  merchant_id TEXT PRIMARY KEY REFERENCES merchants(id),
  previous_status TEXT,
  closed_at TEXT,
  closed_email TEXT,
  closed_by TEXT,
  updated_at TEXT NOT NULL
);

-- Chamados de suporte abertos pelo painel do lojista.
CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  topic TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_support_status ON support_tickets(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_support_merchant ON support_tickets(merchant_id, updated_at);

CREATE TABLE IF NOT EXISTS support_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id),
  author TEXT NOT NULL,
  author_id TEXT,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_support_messages ON support_messages(ticket_id, created_at);

-- Taxa de saque própria de uma loja. Sem linha, vale a taxa padrão (settings.withdrawal_fee_cents).
CREATE TABLE IF NOT EXISTS merchant_withdrawal_fees (
  merchant_id TEXT PRIMARY KEY REFERENCES merchants(id),
  fee_cents INTEGER NOT NULL CHECK (fee_cents >= 0),
  updated_at TEXT NOT NULL
);

-- Rotas de Pix liberadas pela equipe para cada conta. Conta sem nenhuma não gera Pix.
CREATE TABLE IF NOT EXISTS merchant_pix_grants (
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  provider TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (merchant_id, provider)
);

-- Ordem das adquirentes de cada conta: a primeira recebe as vendas e as outras entram quando ela recusa.
-- auto = 1: a plataforma reordena a cada hora pela conversão.
CREATE TABLE IF NOT EXISTS merchant_pix_order (
  merchant_id TEXT PRIMARY KEY REFERENCES merchants(id),
  providers TEXT NOT NULL,
  auto INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- Cada vez que uma adquirente não gerou o Pix. saved_by: a que gerou no lugar dela (vazio: a venda se perdeu).
CREATE TABLE IF NOT EXISTS pix_route_failures (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  provider TEXT NOT NULL,
  saved_by TEXT,
  -- 1: a venda era dela. 0: ela entrou como reserva.
  first INTEGER NOT NULL DEFAULT 1,
  reason TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pix_route_failures ON pix_route_failures(created_at);

-- Teste A/B de adquirentes: metade das vendas da conta vai para cada uma. Um por vez em cada conta.
CREATE TABLE IF NOT EXISTS pix_ab_tests (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES merchants(id),
  a TEXT NOT NULL,
  b TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  winner TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pix_ab_running ON pix_ab_tests(merchant_id) WHERE ended_at IS NULL;

-- Para qual das duas cada venda foi sorteada, mesmo quando a outra teve de gerar o Pix no lugar.
CREATE TABLE IF NOT EXISTS pix_ab_sales (
  payment_id TEXT PRIMARY KEY REFERENCES payments(id),
  test_id TEXT NOT NULL REFERENCES pix_ab_tests(id),
  provider TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pix_ab_sales ON pix_ab_sales(test_id);

-- Avisos de exemplo que a equipe manda para ver como chegam no celular. Não são vendas: nada entra em payments nem no saldo.
CREATE TABLE IF NOT EXISTS push_previews (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  send_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_previews ON push_previews(send_at);
