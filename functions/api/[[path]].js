// ============================================================
// CRM Luca Ternes — API (Cloudflare Pages Functions + D1)
// Binding D1 obrigatório no Pages: nome "DB"
// ============================================================

const dataBR_ = (d) => String(d || '').slice(0, 10).split('-').reverse().join('/');
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
const bad = (msg, status = 400) => json({ error: msg }, status);

// ---------- senha (pbkdf2) ----------
const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));

async function hashSenha(senha, saltHex) {
  const salt = saltHex || [...crypto.getRandomValues(new Uint8Array(16))]
    .map((b) => b.toString(16).padStart(2, '0')).join('');
  const key = await crypto.subtle.importKey('raw', enc.encode(senha), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(salt), iterations: 100000, hash: 'SHA-256' }, key, 256);
  return `${salt}:${b64(bits)}`;
}
async function confereSenha(senha, guardado) {
  if (!guardado || !guardado.includes(':')) return false;
  const [salt] = guardado.split(':');
  return (await hashSenha(senha, salt)) === guardado;
}

// ---------- sessão ----------
async function usuarioDaSessao(env, req) {
  const auth = req.headers.get('authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  const row = await env.DB.prepare(
    `SELECT u.id,u.nome,u.email,u.papel FROM sessoes s
     JOIN usuarios u ON u.id = s.usuario_id
     WHERE s.token = ? AND s.expira_em > datetime('now') AND u.ativo = 1`
  ).bind(token).first();
  return row || null;
}

// ---------- helpers ----------
const hoje = () => new Date().toISOString().slice(0, 10);

function addDias(dataISO, dias) {
  const d = new Date(dataISO + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + Number(dias || 0));
  return d.toISOString().slice(0, 10);
}
function diffDias(a, b) {
  const d1 = new Date(a + 'T12:00:00Z'), d2 = new Date(b + 'T12:00:00Z');
  return Math.round((d1 - d2) / 86400000);
}
/* Número que chega de três jeitos: já numérico (JSON), em pt-BR ("1.234,56")
   ou em en-US ("1,234.56"). Número nunca é reinterpretado — era o que
   transformava a cotação 5.199 em 5199. */
const num = (v) => {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  let s = String(v).trim().replace(/[^\d.,-]/g, '');
  if (!s || s === '-') return 0;
  const virgula = s.includes(','), ponto = s.includes('.');
  if (virgula && ponto) {
    // vale o separador que aparece por último
    s = s.lastIndexOf(',') > s.lastIndexOf('.')
      ? s.replace(/\./g, '').replace(',', '.')
      : s.replace(/,/g, '');
  } else if (virgula) {
    s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (ponto && /^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');   // "1.234.567" é milhar, não decimal
  }
  const n = Number(s);
  return isNaN(n) ? 0 : n;
};
// medição em branco é "não medi", não zero: zero afundaria o gráfico
const numOuNulo = (v) => (v === null || v === undefined || v === '' ? null : num(v));
const SIMBOLO = { BRL: 'R$', USD: 'US$', GBP: '£', EUR: '€' };
const dataBR = (d) => (!d ? '' : String(d).slice(0, 10).split('-').reverse().join('/'));
const MOEDA_POR_FORMA = { pix: 'BRL', asaas: 'BRL', infinity: 'BRL', zelle: 'USD', paypal: 'USD' };

/* ---------- alertas do paciente ----------
   O que não pode passar batido na consulta: alergia, intolerância, alimento
   que ele não come. Vem de duas fontes — as perguntas que o Luca marcou como
   alerta no formulário e o campo que ele mesmo escreve na ficha.

   As respostas antigas foram gravadas com o texto da pergunta como chave, e
   esse texto mudou de redação ao longo do tempo. Por isso casa tanto pelo
   rótulo atual das perguntas marcadas quanto por um padrão de palavras. */
const PADRAO_ALERTA = /restri|alerg|intoler|evitar|n[ãa]o\s*(come|gosta|pode)|lactose|gl[úu]ten/i;
/* "Não", "Nenhum", "Não tenho", "Nenhuma restrição ou alergia", "Sem
   restrições" — tudo isso é a pessoa dizendo que NÃO tem restrição, e virava
   alerta vermelho na ficha como se fosse alergia. Testar texto exato não
   resolvia: cada um escreve de um jeito.

   Então o teste é outro: tira as palavras de negação e as do próprio enunciado
   da pergunta; se não sobrar nada, não há informação nenhuma ali. "Não gosto de
   ervilha" sobra "gosto ervilha" e continua sendo alerta, que é o certo. */
const PALAVRAS_VAZIAS = new Set(('nao|nenhum|nenhuma|nenhuns|nenhumas|nada|sem|no|none|na|n|'
  + 'tem|tenho|ter|possuo|possui|há|ha|sei|saiba|conheco|conheço|existe|'
  + 'restricao|restricoes|restrita|restrito|alergia|alergias|alergico|alergica|'
  + 'intolerancia|intolerancias|intolerante|tolerancia|tolerancias|'
  + 'alimentar|alimentares|alimento|alimentos|'
  + 'comida|comidas|evitar|evito|nenhumtipo|tipo|algum|alguma|'
  + 'a|o|as|os|de|do|da|dos|das|e|ou|que|eu|me|um|uma|por|ate|momento|enquanto|'
  + 'gracas|deus|ainda|nunca|nem|so|apenas').split('|'));

function respostaVazia(txt) {
  const limpo = String(txt || '').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ');
  const sobra = limpo.split(/\s+/).filter((w) => w && !PALAVRAS_VAZIAS.has(w));
  return sobra.length === 0;
}

const NAO_E_RESPOSTA = /^(n[ãa]o|nao|nenhum[ao]?|nada|no|none|n\/?a|-+|\.+|0|sem)$/i;

// a mesma normalização que acha repetição serve para reconhecer o dispensado
const chaveAlerta = (t) => String(t || '').toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();

async function alertasDoPaciente(env, pid) {
  const fora = [];
  const p = await talvez(() => env.DB.prepare(
    'SELECT alertas, alertas_ocultos FROM pacientes WHERE id=?').bind(pid).first(), null)
    || await talvez(() => env.DB.prepare(
      'SELECT alertas FROM pacientes WHERE id=?').bind(pid).first(), null);

  /* O alerta que nasce do formulário se refaz a cada abertura da ficha, então
     apagar o texto não resolvia: ele voltava. O que ele dispensa fica guardado
     aqui, e some da ficha sem mexer na resposta que o paciente deu. */
  let ocultos = new Set();
  try { ocultos = new Set(JSON.parse((p && p.alertas_ocultos) || '[]')); } catch { ocultos = new Set(); }
  /* Os que o Luca digitou à mão vêm primeiro: são os que ele ouviu na consulta.
     A importação despejou a resposta do formulário neste mesmo campo, então
     "Não" e "Nenhuma" entraram como alerta em centenas de fichas — passam pelo
     mesmo filtro das respostas do formulário. */
  String((p && p.alertas) || '').split('\n').map((x) => x.trim()).filter(Boolean)
    .filter((t) => !NAO_E_RESPOSTA.test(t) && !respostaVazia(t))
    .forEach((texto) => fora.push({ texto, de: 'luca' }));

  const ana = await talvez(() => env.DB.prepare(
    'SELECT dados FROM anamneses WHERE paciente_id=? ORDER BY id DESC LIMIT 1')
    .bind(pid).first(), null);
  if (!ana) return fora;
  let dados = {};
  try { dados = JSON.parse(ana.dados || '{}'); } catch { dados = {}; }

  const marcadas = await talvez(() => env.DB.prepare(
    'SELECT rot_pt, rot_en, rot_es FROM form_campos WHERE alerta=1').all(), { results: [] });
  const rotulos = (marcadas.results || [])
    .flatMap((c) => [c.rot_pt, c.rot_en, c.rot_es])
    .filter(Boolean)
    .map((r) => String(r).trim().toLowerCase());

  for (const [pergunta, resposta] of Object.entries(dados)) {
    const txt = String(resposta == null ? '' : resposta).trim();
    if (!txt || NAO_E_RESPOSTA.test(txt) || txt === 'nan' || respostaVazia(txt)) continue;
    const q = String(pergunta).trim().toLowerCase();
    if (!rotulos.includes(q) && !PADRAO_ALERTA.test(q)) continue;
    fora.push({ texto: txt.slice(0, 220), de: 'formulario', pergunta: String(pergunta) });
  }

  /* A mesma alergia costuma estar nos dois lugares: a importação copiou a
     resposta do formulário para o campo da ficha. Aí a tela mostrava duas
     vezes. Fica a primeira — a do Luca, que é a que ele consegue editar. */
  const vistos = new Set();
  return fora.filter((a) => {
    const chave = chaveAlerta(a.texto);   // acento não cria duplicata
    if (!chave || vistos.has(chave) || ocultos.has(chave)) return false;
    vistos.add(chave);
    return true;
  });
}

/* ---------- de onde vem a cotação ----------
   A AwesomeAPI passou a limitar por cota e responde 429; quando isso
   acontece o painel não pode ficar sem câmbio, então são várias fontes na
   fila e vale a primeira que responder. Todas são públicas e sem chave. */
/* O Banco Central vem primeiro: é a fonte oficial em reais, sem cota e sem
   chave. Publica em dia útil, em boletins ao longo do dia — a janela de 8
   dias garante achar o último boletim mesmo em feriado ou fim de semana. */
const ptaxData = (d) => `${d.slice(5, 7)}-${d.slice(8, 10)}-${d.slice(0, 4)}`;

const FONTES_COTACAO = [
  { nome: 'Banco Central (PTAX)',
    url: (m, h) => 'https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/'
      + 'CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)'
      + `?@moeda='${m}'&@dataInicial='${ptaxData(addDias(h, -8))}'`
      + `&@dataFinalCotacao='${ptaxData(h)}'&$format=json`
      + '&$orderby=dataHoraCotacao%20desc&$top=1',
    ler: (j) => { const it = (j && j.value && j.value[0]) || {};
      // venda é o que o cliente paga para comprar dólar
      return { taxa: Number(it.cotacaoVenda || it.cotacaoCompra),
        quando: String(it.dataHoraCotacao || '') }; } },
  { nome: 'AwesomeAPI',
    url: (m) => `https://economia.awesomeapi.com.br/json/last/${m}-BRL`,
    ler: (j) => { const it = j[Object.keys(j)[0]] || {};
      return { taxa: Number(it.bid || it.ask), quando: String(it.create_date || '') }; } },
  { nome: 'Frankfurter (BCE)',
    url: (m) => `https://api.frankfurter.dev/v1/latest?base=${m}&symbols=BRL`,
    ler: (j) => ({ taxa: Number(j && j.rates && j.rates.BRL), quando: String(j.date || '') }) },
  { nome: 'ExchangeRate-API',
    url: (m) => `https://open.er-api.com/v6/latest/${m}`,
    ler: (j) => ({ taxa: Number(j && j.rates && j.rates.BRL),
      quando: String(j.time_last_update_utc || '') }) },
  { nome: 'currency-api',
    url: (m) => `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${m.toLowerCase()}.json`,
    ler: (j, m) => { const o = j[m.toLowerCase()] || {};
      return { taxa: Number(o.brl), quando: String(j.date || '') }; } },
];

// ---------- cotação ----------
const semTraco = (d) => String(d).slice(0, 10).replace(/-/g, '');

/* Série diária de um intervalo inteiro, num pedido só — a importação não faz
   uma chamada por data. Mesma história da cotação de agora: a AwesomeAPI
   limita por cota, então o Frankfurter entra quando ela não responde. */
async function sincronizarCotacoes(env, moeda, de, ate) {
  if (!moeda || moeda === 'BRL') return 0;
  let gravadas = 0;
  let inicio = de;
  while (inicio <= ate) {
    // a AwesomeAPI devolve no máximo ~360 registros por pedido
    const fim = addDias(inicio, 330) > ate ? ate : addDias(inicio, 330);
    let linhas = await serieAwesome(moeda, inicio, fim);
    if (!linhas.length) linhas = await serieFrankfurter(moeda, inicio, fim);
    if (linhas.length) {
      const st = linhas.map(([dia, taxa, fonte]) => env.DB.prepare(
        'INSERT OR REPLACE INTO cotacoes (dia,moeda,taxa,fonte) VALUES (?,?,?,?)')
        .bind(dia, moeda, taxa, fonte));
      await env.DB.batch(st);
      gravadas += st.length;
    }
    inicio = addDias(fim, 1);
  }
  return gravadas;
}

async function serieAwesome(moeda, de, ate) {
  const u = `https://economia.awesomeapi.com.br/json/daily/${moeda}-BRL/360`
    + `?start_date=${semTraco(de)}&end_date=${semTraco(ate)}`;
  try {
    const r = await fetch(u);
    if (!r.ok) return [];
    const lista = await r.json();
    if (!Array.isArray(lista)) return [];
    const out = [];
    for (const it of lista) {
      const taxa = Number(it.bid || it.ask);
      const ts = Number(it.timestamp);
      if (!(taxa > 0) || !ts) continue;
      out.push([new Date(ts * 1000).toISOString().slice(0, 10), taxa, 'awesomeapi/daily']);
    }
    return out;
  } catch (e) { return []; }
}

// O BCE não publica fim de semana nem feriado; quem preenche esses buracos é
// o cotacaoDoDia, que anda para trás até achar o pregão anterior.
async function serieFrankfurter(moeda, de, ate) {
  try {
    const r = await fetch(
      `https://api.frankfurter.dev/v1/${de}..${ate}?base=${moeda}&symbols=BRL`,
      { headers: { accept: 'application/json' } });
    if (!r.ok) return [];
    const j = await r.json();
    const out = [];
    for (const [dia, v] of Object.entries((j && j.rates) || {})) {
      const taxa = Number(v && v.BRL);
      if (taxa > 0) out.push([dia, taxa, 'frankfurter/bce']);
    }
    return out;
  } catch (e) { return []; }
}

// Taxa de uma data. Usa o dia exato; se não houver (fim de semana, feriado),
// pega o pregão anterior mais próximo. Só busca na rede se o banco não souber.
async function cotacaoDoDia(env, moeda, dia) {
  if (!moeda || moeda === 'BRL') return 1;
  const d = (dia || hoje()).slice(0, 10);

  const exata = await env.DB.prepare('SELECT taxa FROM cotacoes WHERE dia=? AND moeda=?')
    .bind(d, moeda).first();
  if (exata) return exata.taxa;

  const anterior = await env.DB.prepare(
    'SELECT taxa FROM cotacoes WHERE moeda=? AND dia<=? AND dia>=? ORDER BY dia DESC LIMIT 1')
    .bind(moeda, d, addDias(d, -7)).first();
  if (anterior) return anterior.taxa;

  // não tem no banco: puxa uma janela de 10 dias terminando na data pedida
  await sincronizarCotacoes(env, moeda, addDias(d, -9), d);
  const depois = await env.DB.prepare(
    'SELECT taxa FROM cotacoes WHERE moeda=? AND dia<=? ORDER BY dia DESC LIMIT 1')
    .bind(moeda, d).first();
  if (depois) return depois.taxa;

  // data futura ou série indisponível: usa a mais recente conhecida
  const ultima = await env.DB.prepare(
    'SELECT taxa FROM cotacoes WHERE moeda=? ORDER BY dia DESC LIMIT 1').bind(moeda).first();
  return ultima ? ultima.taxa : 0;
}

/* Cotação de agora, não a do fechamento de ontem. O conversor é usado na
   call com o paciente dos EUA, então o número tem que ser o do momento.
   Sem rede, cai para o que o banco já sabe e diz que é de outro dia. */
async function cotacaoAgora(env, moeda) {
  if (!moeda || moeda === 'BRL') {
    return { moeda: 'BRL', taxa: 1, dia: hoje(), ao_vivo: true, fonte: 'fixo' };
  }
  const tentadas = [];
  for (const f of FONTES_COTACAO) {
    try {
      const r = await fetch(f.url(moeda, hoje()), { headers: { accept: 'application/json' } });
      if (!r.ok) { tentadas.push(`${f.nome}: HTTP ${r.status}`); continue; }
      const { taxa, quando } = f.ler(await r.json(), moeda);
      if (!(taxa > 0)) { tentadas.push(`${f.nome}: não cobre ${moeda}`); continue; }
      const d = String(quando).match(/\d{4}-\d{2}-\d{2}/);
      const hm = String(quando).match(/\d{2}:\d{2}/);
      const dia = d ? d[0] : hoje();
      await env.DB.prepare(
        'INSERT OR REPLACE INTO cotacoes (dia,moeda,taxa,fonte) VALUES (?,?,?,?)')
        .bind(dia, moeda, taxa, f.nome).run();
      return { moeda, taxa, dia, hora: hm ? hm[0] : null, ao_vivo: true, fonte: f.nome, tentadas };
    } catch (e) {
      tentadas.push(`${f.nome}: ${String((e && e.message) || e).slice(0, 60)}`);
    }
  }
  // nenhuma fonte respondeu: o que o banco souber, dizendo de quando é.
  // taxa 0 significa "não sei" — nunca pode chegar na tela como cotação.
  const taxa = await cotacaoDoDia(env, moeda, hoje());
  const ult = await env.DB.prepare(
    'SELECT dia, fonte FROM cotacoes WHERE moeda=? ORDER BY dia DESC LIMIT 1').bind(moeda).first();
  return { moeda, taxa, dia: (ult && ult.dia) || null, ao_vivo: false,
    fonte: (ult && ult.fonte) || null, tentadas };
}

// ---------- gerar parcelas de um contrato ----------
async function gerarParcelas(env, contrato) {
  await env.DB.prepare('DELETE FROM parcelas WHERE contrato_id=? AND status<>\'paga\'')
    .bind(contrato.id).run();
  const qtd = Math.max(1, Number(contrato.qtd_parcelas || 1));
  /* O app fica com um pedaço da venda. O contrato guarda o que foi cobrado do
     paciente; a parcela é o que de fato entra, já sem o desconto. */
  const liquido = Math.max(0,
    Number(contrato.valor_cobrado || 0) - Number(contrato.desconto || 0));
  const valorParcela = Math.round((liquido / qtd) * 100) / 100;
  // parceria e cortesia não têm o que cobrar: sem parcela, sem aviso na home
  if (!(valorParcela > 0)) return;
  const base = contrato.data_inicial || hoje();
  for (let i = 1; i <= qtd; i++) {
    const venc = addDias(base, 30 * (i - 1));
    await env.DB.prepare(
      `INSERT INTO parcelas (contrato_id,paciente_id,numero,total,valor,moeda,vencimento,status)
       VALUES (?,?,?,?,?,?,?,'aberta')`
    ).bind(contrato.id, contrato.paciente_id, i, qtd, valorParcela, contrato.moeda || 'BRL', venc).run();
  }
}

// ============================================================
// WHATSAPP — Evolution API
// ============================================================
// Converte "hora local naquele fuso" no instante UTC correspondente.
// Usa o próprio Intl para respeitar horário de verão de cada país.
function offsetMin(fuso, quando) {
  try {
    const f = new Intl.DateTimeFormat('en-US', {
      timeZone: fuso, hour12: false,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    const p = {};
    for (const x of f.formatToParts(quando)) p[x.type] = x.value;
    const comoUtc = Date.UTC(+p.year, +p.month - 1, +p.day,
      +p.hour % 24, +p.minute, +p.second);
    return (comoUtc - Math.floor(quando.getTime() / 1000) * 1000) / 60000;
  } catch { return 0; }
}

function localParaUtc(dia, hora, fuso) {
  const [hh, mm] = String(hora || '09:00').split(':').map(Number);
  const palpite = new Date(`${dia}T${String(hh).padStart(2, '0')}:${String(mm || 0).padStart(2, '0')}:00Z`);
  let off = offsetMin(fuso, palpite);
  let r = new Date(palpite.getTime() - off * 60000);
  // uma segunda passada resolve a virada de horário de verão
  const off2 = offsetMin(fuso, r);
  if (off2 !== off) r = new Date(palpite.getTime() - off2 * 60000);
  return r.toISOString().slice(0, 19).replace('T', ' ');
}

async function mapaFusos(env) {
  const v = (await env.DB.prepare("SELECT value FROM settings WHERE key='fusos_pais'").first())?.value || '';
  const o = {};
  v.split('|').forEach((p) => { const [k, f] = p.split(':'); if (k && f) o[k.trim()] = f.trim(); });
  return o;
}
const fusoDe = (pac, mapa) => pac.fuso || mapa[pac.pais] || 'America/Sao_Paulo';

// Cidade vira fuso: é o que conserta o paciente da Califórnia receber às 6h.
// Acentos e hífens saem da conta, "São Paulo - SP" acha "sao paulo".
function chaveLugar(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[-.,/]/g, ' ').replace(/\s+/g, ' ').trim();
}
async function fusoDoLugar(env, cidade, pais) {
  const k = chaveLugar(cidade);
  if (!k) return null;
  const tenta = async (chave) => (await env.DB.prepare(
    'SELECT fuso FROM fusos_lugar WHERE chave=? LIMIT 1').bind(chave).first())?.fuso || null;
  let f = await tenta(k);
  if (f) return f;
  // "Austin, TX" ou "Miami FL": tenta cada pedaço, do mais específico ao estado
  const partes = k.split(' ').filter(Boolean);
  for (let n = partes.length; n >= 1 && !f; n--) {
    for (let i = 0; i + n <= partes.length && !f; i++) {
      const t = partes.slice(i, i + n).join(' ');
      if (t !== k) f = await tenta(t);
    }
  }
  if (f) return f;
  if (pais) {
    const mapa = await mapaFusos(env);
    if (mapa[pais]) return mapa[pais];
  }
  return null;
}

// token do link de anamnese: só o Luca gera, e vale para um paciente só
const novoToken = () => crypto.randomUUID().replace(/-/g, '').slice(0, 24);

/* ==========================================================
   UNIFICAR CADASTROS REPETIDOS
   A base veio de três fontes e a mesma pessoa aparece várias vezes — cada
   renovação virou cadastro novo. Unir move tudo para um cadastro só e apaga
   os outros, então nada acontece sem o Luca marcar: a tela sugere, ele
   decide. Cada absorção vai para uniao_log, com quem absorveu quem.
   ========================================================== */
const TABELAS_DO_PACIENTE = ['contratos', 'parcelas', 'pagamentos', 'consultas',
  'anamneses', 'anexos', 'compromissos', 'negociacoes', 'interacoes', 'inbody', 'wa_fila'];

function codNumero(v) {
  const m = String(v == null ? '' : v).trim().match(/^(\d+)/);
  return m ? Number(m[1]) : Infinity;
}
// fica o mais antigo: menor COD e, empatando, o id menor
function escolherMantido(lista) {
  return [...lista].sort((a, b) =>
    codNumero(a.cod) - codNumero(b.cod)
    || String(a.cod || '').localeCompare(String(b.cod || ''))
    || a.id - b.id)[0];
}
const CAMPOS_COMPARADOS = ['nome', 'apelido', 'email', 'telefone', 'instagram', 'nascimento',
  'cpf', 'profissao', 'endereco', 'cidade', 'pais', 'objetivo', 'sexo', 'altura_cm',
  'indicacao', 'status', 'obs', 'alertas'];

function divergenciasDe(lista, mantido) {
  const fora = [];
  for (const campo of CAMPOS_COMPARADOS) {
    const vistos = [];
    for (const p of lista) {
      const v = p[campo];
      if (v === null || v === undefined || String(v).trim() === '') continue;
      const txt = String(v).trim();
      if (!vistos.some((x) => x.valor.toLowerCase() === txt.toLowerCase())) {
        vistos.push({ valor: txt, de_id: p.id, de_nome: p.nome, de_cod: p.cod });
      }
    }
    if (vistos.length > 1) {
      fora.push({ campo, atual: mantido[campo] == null ? '' : String(mantido[campo]), opcoes: vistos });
    }
  }
  return fora;
}

/* Guarda a memória do que foi unido: o COD e o nome antigos ficam no cadastro
   que sobrou, e é por eles que a busca continua achando a pessoa. */
async function aplicarEscolhas(env, mantido, absorvidos, escolhas) {
  const campos = Object.entries(escolhas || {})
    .filter(([c, v]) => CAMPOS_COMPARADOS.includes(c) && v !== undefined && v !== null);
  for (const [campo, valor] of campos) {
    await talvez(() => env.DB.prepare(`UPDATE pacientes SET ${campo}=? WHERE id=?`)
      .bind(valor === '' ? null : valor, mantido.id).run(), null);
  }
  const juntar = (atual, novos) => {
    const l = String(atual || '').split('|').map((x) => x.trim()).filter(Boolean);
    novos.filter(Boolean).map((x) => String(x).trim()).forEach((x) => {
      if (x && !l.some((y) => y.toLowerCase() === x.toLowerCase())) l.push(x);
    });
    return l.join(' | ') || null;
  };
  const atual = await env.DB.prepare(
    'SELECT cod, nome, cods_antigos, nomes_antigos FROM pacientes WHERE id=?')
    .bind(mantido.id).first().catch(() => null);
  await talvez(() => env.DB.prepare(
    "UPDATE pacientes SET cods_antigos=?, nomes_antigos=?, updated_at=datetime('now') WHERE id=?")
    .bind(
      juntar(atual && atual.cods_antigos, absorvidos.map((x) => x.cod)),
      juntar(atual && atual.nomes_antigos, absorvidos.map((x) => x.nome)),
      mantido.id).run(), null);
}

// o formulário tem domínio próprio; sem ele configurado, usa o do CRM
async function baseFormulario(env, url) {
  const v = (await env.DB.prepare("SELECT value FROM settings WHERE key='form_dominio'").first())?.value;
  const base = String(v || '').trim().replace(/\/+$/, '');
  if (base) return /^https?:\/\//.test(base) ? base : 'https://' + base;
  return url.origin + '/form';
}

// Uma migração que não rodou não pode derrubar a ficha inteira do paciente.
// O que é acessório volta vazio e a tela avisa, em vez de dar 500.
/* O formulário sabe coisas que a planilha não tem (altura, nascimento, CPF,
   Instagram). Preenche só o que estiver em branco na ficha — o que o Luca
   digitou à mão vale mais que o que o paciente respondeu. E o peso informado
   vira a primeira consulta de quem ainda não tem nenhuma. */
async function aproveitarAnamnese(env, pid, a) {
  const CAMPOS = ['email', 'telefone', 'instagram', 'nascimento', 'cpf',
    'profissao', 'endereco', 'objetivo', 'altura_cm', 'indicacao'];
  const antes = await env.DB.prepare(
    `SELECT ${CAMPOS.join(',')} FROM pacientes WHERE id=?`).bind(pid).first();
  if (!antes) return { completou: false, ficha: false };
  await env.DB.prepare(
    `UPDATE pacientes SET
        email=COALESCE(NULLIF(email,''),NULLIF(?,'')),
        telefone=COALESCE(NULLIF(telefone,''),NULLIF(?,'')),
        instagram=COALESCE(NULLIF(instagram,''),NULLIF(?,'')),
        nascimento=COALESCE(NULLIF(nascimento,''),NULLIF(?,'')),
        cpf=COALESCE(NULLIF(cpf,''),NULLIF(?,'')),
        profissao=COALESCE(NULLIF(profissao,''),NULLIF(?,'')),
        endereco=COALESCE(NULLIF(endereco,''),NULLIF(?,'')),
        objetivo=COALESCE(NULLIF(objetivo,''),NULLIF(?,'')),
        altura_cm=COALESCE(altura_cm,?),
        indicacao=COALESCE(NULLIF(indicacao,''),NULLIF(?,'')),
        updated_at=datetime('now')
      WHERE id=?`
  ).bind(a.email || '', a.telefone || '', a.instagram || '', a.nascimento || '',
    a.cpf || '', a.profissao || '', a.endereco || '', a.objetivo || '',
    a.altura_cm ? num(a.altura_cm) : null, a.indicacao || '', pid).run();
  const dep = await env.DB.prepare(
    `SELECT ${CAMPOS.join(',')} FROM pacientes WHERE id=?`).bind(pid).first();
  const completou = Object.values(dep).join('|') !== Object.values(antes).join('|');

  let ficha = false;
  const kg = a.peso_kg ? num(a.peso_kg) : 0;

  /* O peso da anamnese é o ponto zero do processo, e a data da resposta é
     quando ele começou. Só preenche o que está vazio: se o Luca já digitou,
     o que ele digitou vale mais. */
  if (kg > 0 || a.respondido_em) await talvez(() => env.DB.prepare(
    `UPDATE pacientes SET
        peso_inicial_kg=COALESCE(peso_inicial_kg,?),
        inicio_em=COALESCE(NULLIF(inicio_em,''),NULLIF(?,''))
      WHERE id=?`).bind(kg > 0 ? kg : null, a.respondido_em || '', pid).run(), null);

  if (kg > 0) {
    const tem = await env.DB.prepare(
      'SELECT id FROM consultas WHERE paciente_id=? LIMIT 1').bind(pid).first();
    if (!tem) {
      await env.DB.prepare(
        `INSERT INTO consultas (paciente_id,data,peso_kg,peso_lbs,observacoes)
         VALUES (?,?,?,?,?)`
      ).bind(pid, a.respondido_em || hoje(), kg, Math.round(kg * 2.20462 * 10) / 10,
        'peso informado no formulário de anamnese').run();
      ficha = true;
    }
  }
  return { completou, ficha };
}

async function talvez(consulta, padrao) {
  try { return await consulta(); } catch (e) {
    // o SQLite escreve a falta de três jeitos diferentes conforme o comando
    if (/no such table|no such column|has no column named/i.test(String(e && e.message))) return padrao;
    throw e;
  }
}

async function idiomasForm(env) {
  const v = (await env.DB.prepare("SELECT value FROM settings WHERE key='form_idiomas'").first())?.value;
  const l = String(v || 'pt,en,es').split(',').map((s) => s.trim()).filter(Boolean);
  return l.length ? l : ['pt'];
}

// Credencial mora nas variáveis de ambiente do Pages, não no banco: um dump
// do D1 não vaza a chave. O que estiver no banco só vale se a variável faltar.
async function waConfig(env) {
  const r = await env.DB.prepare(
    "SELECT key,value FROM settings WHERE key LIKE 'wa_%'").all();
  const o = {}; (r.results || []).forEach((x) => { o[x.key] = x.value; });

  const fonte = {};
  const daVar = (chave, variavel) => {
    const v = (env[variavel] || '').trim();
    if (v) { o[chave] = v; fonte[chave] = variavel; }
    else if (o[chave]) fonte[chave] = 'banco';
    else fonte[chave] = 'vazio';
  };
  daVar('wa_url', 'EVOLUTION_URL');
  daVar('wa_apikey', 'EVOLUTION_APIKEY');
  daVar('wa_instancia', 'EVOLUTION_INSTANCIA');
  daVar('wa_token_cron', 'CRON_TOKEN');
  if (o.wa_url) o.wa_url = o.wa_url.replace(/\/+$/, '');
  o._fonte = fonte;
  return o;
}

const soDigitos = (t) => String(t || '').replace(/\D/g, '');

// Preenche as variáveis do modelo com o que o CRM já sabe
function montarTexto(corpo, ctx) {
  const v = {
    nome: ctx.nome || '',
    primeiro_nome: (ctx.nome || '').trim().split(/\s+/)[0] || '',
    apelido: ctx.apelido || '',
    cod: ctx.cod || '',
    plano: ctx.plano || '',
    valor: ctx.valor || '',
    parcela: ctx.parcela || '',
    vencimento: ctx.vencimento || '',
    data_call: ctx.data_call || '',
    hora_call: ctx.hora_call || '',
    data_fim: ctx.data_fim || '',
    dias: ctx.dias != null ? String(ctx.dias) : '',
    link_anamnese: ctx.link_anamnese || '',
  };
  return String(corpo || '').replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
}

async function enviarWhats(env, telefone, mensagem) {
  const c = await waConfig(env);
  if (!c.wa_url || !c.wa_apikey || !c.wa_instancia)
    return { ok: false, erro: 'WhatsApp não configurado.' };
  const base = c.wa_url.replace(/\/+$/, '');
  try {
    const r = await fetch(`${base}/message/sendText/${encodeURIComponent(c.wa_instancia)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', apikey: c.wa_apikey },
      body: JSON.stringify({ number: soDigitos(telefone), text: mensagem }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, erro: j.message || j.error || `HTTP ${r.status}` };
    return { ok: true, resposta: j };
  } catch (e) {
    return { ok: false, erro: String(e && e.message || e) };
  }
}

// ---------- monta a fila do que está por vir ----------
async function agendarAutomaticas(env) {
  const cfg = await waConfig(env);
  if (cfg.wa_ativo !== '1') return { criadas: 0, motivo: 'automações desligadas' };
  const mapa = await mapaFusos(env);
  const ts = await env.DB.prepare("SELECT * FROM wa_templates WHERE ativo=1 AND modo='auto'").all();
  const porEvento = {};
  (ts.results || []).forEach((t) => { porEvento[t.evento] = t; });
  const h = hoje();
  const agoraUtc = new Date().toISOString().slice(0, 19).replace('T', ' ');
  let criadas = 0;

  const janIni = cfg.wa_janela_ini || '08:00';
  const janFim = cfg.wa_janela_fim || '20:00';

  // Respeita a janela de horário do paciente e não dispara mensagem velha:
  // atrasou até 3h, sai no próximo ciclo; mais que isso, o evento perdeu a hora.
  const ajustarHorario = (quandoUtc, fuso, dia) => {
    const iniUtc = localParaUtc(dia, janIni, fuso);
    const fimUtc = localParaUtc(dia, janFim, fuso);
    let q = quandoUtc;
    if (q < iniUtc) q = iniUtc;
    if (q > fimUtc) return null;
    if (q < agoraUtc) {
      const atrasoH = (new Date(agoraUtc.replace(' ', 'T') + 'Z') - new Date(q.replace(' ', 'T') + 'Z')) / 3600000;
      if (atrasoH > 3) return null;
      q = agoraUtc;
    }
    return q;
  };

  const enfileirar = async (chaveUnica, pac, tpl, quandoUtc, texto, refTipo, refId) => {
    if (!pac || !pac.telefone || !quandoUtc) return;
    try {
      await env.DB.prepare(
        `INSERT INTO wa_fila (chave_unica,paciente_id,template_chave,telefone,mensagem,
             agendado_para,status,modo,ref_tipo,ref_id)
         VALUES (?,?,?,?,?,?, 'agendado','auto',?,?)`
      ).bind(chaveUnica, pac.id, tpl.chave, pac.telefone, texto, quandoUtc, refTipo, refId).run();
      criadas++;
    } catch { /* chave_unica repetida: já estava na fila */ }
  };

  // 1) lembrete de call
  if (porEvento.call) {
    const t = porEvento.call;
    const alvo = await env.DB.prepare(
      `SELECT n.id, n.call_em, pa.* FROM negociacoes n JOIN pacientes pa ON pa.id=n.paciente_id
        WHERE n.etapa='call_agendada' AND substr(n.call_em,1,10) BETWEEN ? AND ?`)
      .bind(h, addDias(h, 3)).all();
    for (const x of (alvo.results || [])) {
      const quando = new Date(new Date(x.call_em + ':00Z').getTime() - t.antecedencia_h * 3600000);
      let utc = quando.toISOString().slice(0, 19).replace('T', ' ');
      if (utc < agoraUtc) utc = null;
      const texto = montarTexto(t.corpo, { ...x,
        data_call: dataBR(x.call_em), hora_call: (x.call_em || '').slice(11, 16) });
      await enfileirar(`call:${x.id}`, x, t, utc, texto, 'negociacao', x.id);
    }
  }

  // 2) parcelas: antes, no dia e em atraso
  const eventosParcela = [
    ['parcela_previa', (t) => addDias(h, Math.round(t.antecedencia_h / 24))],
    ['parcela_hoje', () => h],
    ['parcela_atraso', (t) => addDias(h, -Math.round(t.antecedencia_h / 24))],
  ];
  for (const [ev, calcVenc] of eventosParcela) {
    const t = porEvento[ev];
    if (!t) continue;
    const venc = calcVenc(t);
    const alvo = await env.DB.prepare(
      `SELECT p.id, p.numero, p.total, p.valor, p.pago, p.moeda, p.vencimento,
              c.codigo_plano, pa.*
         FROM parcelas p
         JOIN contratos c ON c.id=p.contrato_id
         JOIN pacientes pa ON pa.id=p.paciente_id
        WHERE p.status IN ('aberta','parcial') AND p.vencimento=?
          AND c.status='ativo' AND pa.status NOT IN ('encerrado','parceria')`).bind(venc).all();
    for (const x of (alvo.results || [])) {
      const fu = fusoDe(x, mapa);
      const utc = ajustarHorario(localParaUtc(h, t.hora_envio || '09:00', fu), fu, h);
      const texto = montarTexto(t.corpo, { ...x,
        parcela: `${x.numero}/${x.total}`,
        valor: (SIMBOLO[x.moeda] || x.moeda) + ' ' + Number(x.valor - x.pago).toFixed(2),
        vencimento: dataBR(x.vencimento), plano: x.codigo_plano });
      await enfileirar(`${ev}:${x.id}`, x, t, utc, texto, 'parcela', x.id);
    }
  }

  // 3) renovação
  if (porEvento.renovacao) {
    const t = porEvento.renovacao;
    const diasAntes = Math.round(t.antecedencia_h / 24);
    const alvo = await env.DB.prepare(
      `SELECT c.id, c.data_final, c.codigo_plano, pa.*
         FROM contratos c JOIN pacientes pa ON pa.id=c.paciente_id
        WHERE c.status='ativo' AND c.data_final=?
          AND pa.status NOT IN ('encerrado','parceria')`).bind(addDias(h, diasAntes)).all();
    for (const x of (alvo.results || [])) {
      const fu = fusoDe(x, mapa);
      const utc = ajustarHorario(localParaUtc(h, t.hora_envio || '10:00', fu), fu, h);
      const texto = montarTexto(t.corpo, { ...x,
        plano: x.codigo_plano, data_fim: dataBR(x.data_final), dias: diasAntes });
      await enfileirar(`renov:${x.id}:${h}`, x, t, utc, texto, 'contrato', x.id);
    }
  }

  // 4) check-in diário de quem está ativo
  if (porEvento.checkin) {
    const t = porEvento.checkin;
    const alvo = await env.DB.prepare(
      `SELECT DISTINCT pa.* FROM pacientes pa
         JOIN contratos c ON c.paciente_id=pa.id AND c.status='ativo'
        WHERE pa.status='ativo' AND pa.telefone IS NOT NULL AND pa.telefone<>''`).all();
    for (const x of (alvo.results || [])) {
      const fu = fusoDe(x, mapa);
      const utc = ajustarHorario(localParaUtc(h, t.hora_envio || '08:00', fu), fu, h);
      await enfileirar(`checkin:${x.id}:${h}`, x, t, utc,
        montarTexto(t.corpo, x), 'paciente', x.id);
    }
  }

  return { criadas };
}

// ============================================================
// ROTEADOR
// ============================================================
export async function onRequest(context) {
  const { request, env, params } = context;
  const url = new URL(request.url);
  const seg = (params.path || []);
  const rota = '/' + seg.join('/');
  const metodo = request.method.toUpperCase();

  if (metodo === 'OPTIONS') return new Response(null, { status: 204 });
  if (!env.DB) return bad('Banco D1 não conectado (binding "DB").', 500);

  // upload de arquivo chega como multipart: o corpo é lido na própria rota
  const ehUpload = (request.headers.get('content-type') || '').includes('multipart/form-data');
  let body = {};
  // DELETE entra na lista porque apagar paciente exige o nome digitado no corpo
  if (!ehUpload && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(metodo)) {
    try { body = await request.json(); } catch { body = {}; }
  }

  try {
    // ---------- setup inicial (cria o primeiro admin) ----------
    if (rota === '/setup' && metodo === 'POST') {
      const n = await env.DB.prepare('SELECT COUNT(*) c FROM usuarios').first();
      if (n.c > 0) return bad('Já existe usuário cadastrado.', 409);
      const { nome, email, senha } = body;
      if (!email || !senha) return bad('Informe e-mail e senha.');
      await env.DB.prepare('INSERT INTO usuarios (nome,email,senha,papel) VALUES (?,?,?,?)')
        .bind(nome || 'Luca Ternes', String(email).toLowerCase(), await hashSenha(senha), 'admin').run();
      return json({ ok: true });
    }

    if (rota === '/setup' && metodo === 'GET') {
      const n = await env.DB.prepare('SELECT COUNT(*) c FROM usuarios').first();
      return json({ precisa_setup: n.c === 0 });
    }

    // ---------- login ----------
    if (rota === '/login' && metodo === 'POST') {
      const email = String(body.email || '').toLowerCase().trim();
      const u = await env.DB.prepare('SELECT * FROM usuarios WHERE email=? AND ativo=1')
        .bind(email).first();
      if (!u || !(await confereSenha(body.senha || '', u.senha)))
        return bad('E-mail ou senha incorretos.', 401);
      const token = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, '');
      const expira = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 19).replace('T', ' ');
      await env.DB.prepare('INSERT INTO sessoes (token,usuario_id,expira_em) VALUES (?,?,?)')
        .bind(token, u.id, expira).run();
      return json({ token, usuario: { id: u.id, nome: u.nome, email: u.email, papel: u.papel } });
    }

    // ==========================================================
    // PÚBLICO — formulário de anamnese (sem login, é o paciente)
    // ==========================================================
    if (rota === '/publico/config' && metodo === 'GET') {
      /* Preço não sai daqui. O paciente escolhe o plano pelo nome; o valor é
         combinado na call, e lista pública de preço só cria comparação. */
      const r = await env.DB.prepare(
        `SELECT codigo, nome, dias FROM planos
          WHERE ativo=1 ORDER BY posicao, codigo`).all();
      const st = await env.DB.prepare(
        "SELECT key,value FROM settings WHERE key LIKE 'form_%'").all();
      const o = {}; (st.results || []).forEach((x) => { o[x.key] = x.value; });
      const blocos = await env.DB.prepare(
        'SELECT * FROM form_blocos WHERE ativo=1 ORDER BY posicao, id').all();
      const campos = await env.DB.prepare(
        'SELECT * FROM form_campos WHERE ativo=1 ORDER BY posicao, id').all();
      const objs = await env.DB.prepare(
        'SELECT nome, nome_en, nome_es FROM objetivos WHERE ativo=1 ORDER BY posicao, id').all();

      // link com token: já sei quem é, o formulário cumprimenta pelo nome
      let convidado = null;
      const t = (url.searchParams.get('t') || '').trim();
      if (t) {
        const p = await env.DB.prepare(
          'SELECT nome, email, telefone, pais, cidade FROM pacientes WHERE form_token=? LIMIT 1')
          .bind(t).first();
        if (p) convidado = p;
      }
      return json({
        planos: r.results || [], textos: o,
        idiomas: await idiomasForm(env),
        blocos: blocos.results || [], campos: campos.results || [],
        objetivos: objs.results || [], convidado,
      });
    }

    if (rota === '/publico/anamnese' && metodo === 'POST') {
      const b = body || {};
      // campo-isca: robô preenche, gente não vê
      if (b.website) return json({ ok: true });

      const nome = String(b.nome || '').trim();
      const email = String(b.email || '').trim();
      const telefone = String(b.telefone || '').trim();
      if (!nome || nome.length < 3) return bad('Informe seu nome completo.');
      if (!email || !email.includes('@')) return bad('Informe um e-mail válido.');
      if (!telefone || telefone.replace(/\D/g, '').length < 8) return bad('Informe um telefone válido.');

      const respostas = (b.respostas && typeof b.respostas === 'object') ? b.respostas : {};
      const IDI = { pt: 'BR', en: 'US', es: 'ES' };
      const idioma = IDI[b.idioma] || 'BR';
      const pais = String(b.pais || (idioma === 'US' ? 'US' : 'Brasil')).trim();
      const cidade = String(b.cidade || '').trim();
      const fuso = await fusoDoLugar(env, cidade, pais);
      const sexo = b.sexo === 'M' || /^m/i.test(b.sexo || '') ? 'M'
        : b.sexo === 'F' || /^(f|mu)/i.test(b.sexo || '') ? 'F' : null;

      // link com token manda direto para a ficha certa, sem adivinhar quem é;
      // sem token, reaproveita por e-mail ou nome e só então cria ficha nova
      let pac = null;
      const tok = String(b.token || '').trim();
      if (tok) pac = await env.DB.prepare(
        'SELECT * FROM pacientes WHERE form_token=? LIMIT 1').bind(tok).first();
      if (!pac) pac = await env.DB.prepare(
        'SELECT * FROM pacientes WHERE lower(trim(email))=lower(trim(?)) LIMIT 1').bind(email).first();
      if (!pac) pac = await env.DB.prepare(
        'SELECT * FROM pacientes WHERE lower(trim(nome))=lower(trim(?)) LIMIT 1').bind(nome).first();

      let pid, cod;
      if (pac) {
        pid = pac.id; cod = pac.cod;
        /* Quem responde pelo link do próprio paciente é a própria pessoa, então
           o nome que ela escreve vale mais que o rótulo da call ("Vanessa EUA",
           "Keke - Amiga Gessy"). O rótulo antigo desce para Apelido, que é como
           o Luca reconhece a pessoa na lista — ninguém perde a referência. */
        const nomeVelho = String(pac.nome || '').trim();
        const provisorio = /^sem nome/i.test(nomeVelho) || !nomeVelho;
        if (nome && (provisorio || tok)) {
          const viraApelido = (!provisorio && !String(pac.apelido || '').trim()
            && nomeVelho.toLowerCase() !== nome.toLowerCase()) ? nomeVelho : null;
          await env.DB.prepare(
            `UPDATE pacientes SET nome=?, apelido=COALESCE(NULLIF(?,''),apelido) WHERE id=?`)
            .bind(nome, viraApelido || '', pid).run();
        }
        /* Peso inicial e começo do processo: é o ponto zero da evolução e
           vinha ficando de fora quando o cadastro nascia do formulário. Só
           preenche o que está vazio — o que o Luca digitou vale mais. */
        await talvez(() => env.DB.prepare(
          `UPDATE pacientes SET
              peso_inicial_kg=COALESCE(peso_inicial_kg,?),
              inicio_em=COALESCE(NULLIF(inicio_em,''),?)
            WHERE id=?`)
          .bind(b.peso_kg && num(b.peso_kg) > 0 ? num(b.peso_kg) : null, hoje(), pid).run(), null);

        await env.DB.prepare(
          `UPDATE pacientes SET email=COALESCE(NULLIF(?,''),email),
               telefone=COALESCE(NULLIF(?,''),telefone), pais=COALESCE(NULLIF(?,''),pais),
               cidade=COALESCE(NULLIF(?,''),cidade), fuso=COALESCE(NULLIF(?,''),fuso),
               instagram=COALESCE(NULLIF(?,''),instagram), nascimento=COALESCE(NULLIF(?,''),nascimento),
               objetivo=COALESCE(NULLIF(?,''),objetivo), altura_cm=COALESCE(?,altura_cm),
               sexo=COALESCE(NULLIF(?,''),sexo), profissao=COALESCE(NULLIF(?,''),profissao),
               updated_at=datetime('now') WHERE id=?`
        ).bind(email, telefone, pais, cidade, fuso || '', b.instagram || '', b.nascimento || '',
          b.objetivo || '', b.altura_cm ? num(b.altura_cm) : null, sexo || '', b.profissao || '', pid).run();
      } else {
        const maior = await env.DB.prepare(
          "SELECT MAX(CAST(cod AS INTEGER)) m FROM pacientes WHERE cod GLOB '[0-9]*'").first();
        cod = String((Number(maior && maior.m) || 0) + 1);
        const kgIni = b.peso_kg && num(b.peso_kg) > 0 ? num(b.peso_kg) : null;
        /* O cadastro nasce completo aqui: é o paciente que preenche, então
           peso inicial e data de início já entram com ele. Banco sem essas
           colunas cai no insert antigo e nada trava.

           Nasce ATIVO, não lead: quem chega pelo link único já é paciente do
           Luca — ele manda o link depois de fechar. Entrando como lead, sumia
           da lista de ativos e ele tinha de ir lá mudar um por um. */
        const r = await talvez(() => env.DB.prepare(
          `INSERT INTO pacientes (cod,nome,pais,cidade,fuso,email,telefone,instagram,nascimento,objetivo,
               altura_cm,sexo,profissao,status,indicacao,peso_inicial_kg,inicio_em)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'ativo', ?,?,?)`
        ).bind(cod, nome, pais, cidade || null, fuso, email, telefone, b.instagram || null,
          b.nascimento || null, b.objetivo || null, b.altura_cm ? num(b.altura_cm) : null,
          sexo, b.profissao || null, b.indicacao || null, kgIni, hoje()).run(), null);
        const rr = r || await env.DB.prepare(
          `INSERT INTO pacientes (cod,nome,pais,cidade,fuso,email,telefone,instagram,nascimento,objetivo,
               altura_cm,sexo,profissao,status,indicacao)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'ativo', ?)`
        ).bind(cod, nome, pais, cidade || null, fuso, email, telefone, b.instagram || null,
          b.nascimento || null, b.objetivo || null, b.altura_cm ? num(b.altura_cm) : null,
          sexo, b.profissao || null, b.indicacao || null).run();
        pid = rr.meta.last_row_id;
      }
      // token é de uso único: respondeu, queima
      if (tok) await env.DB.prepare(
        'UPDATE pacientes SET form_token=NULL WHERE form_token=?').bind(tok).run();

      /* Chega como "esperando o ok": o Luca confere antes de a ficha entrar no
         fluxo. Banco sem a coluna grava do jeito antigo e nada trava. */
      const anaFeita = await talvez(() => env.DB.prepare(
        `INSERT INTO anamneses (paciente_id,cod,nome,email,telefone,respondido_em,origem,dados,liberada)
         VALUES (?,?,?,?,?,?,?,?,0)`
      ).bind(pid, cod, nome, email, telefone, hoje(), idioma, JSON.stringify(respostas)).run(), null);
      if (!anaFeita) await env.DB.prepare(
        `INSERT INTO anamneses (paciente_id,cod,nome,email,telefone,respondido_em,origem,dados)
         VALUES (?,?,?,?,?,?,?,?)`
      ).bind(pid, cod, nome, email, telefone, hoje(), idioma, JSON.stringify(respostas)).run();

      // primeiro peso vira ficha de consulta, para a evolução começar do dia zero
      if (b.peso_kg && num(b.peso_kg) > 0) {
        const kg = num(b.peso_kg);
        await env.DB.prepare(
          `INSERT INTO consultas (paciente_id,data,peso_kg,peso_lbs,observacoes)
           VALUES (?,?,?,?,?)`
        ).bind(pid, hoje(), kg, Math.round(kg * 2.20462 * 10) / 10,
          'peso informado no formulário de anamnese').run();
      }

      // quem já é cliente só está preenchendo a anamnese: não vira lead de novo
      const jaCliente = await env.DB.prepare(
        `SELECT id FROM contratos WHERE paciente_id=? AND status='ativo' LIMIT 1`).bind(pid).first();
      // entra no funil se ainda não houver negociação aberta
      const aberta = jaCliente || await env.DB.prepare(
        `SELECT id FROM negociacoes WHERE paciente_id=? AND tipo='novo'
            AND etapa NOT IN ('fechou','perdido') LIMIT 1`).bind(pid).first();
      if (!aberta) {
        const plano = b.plano_codigo
          ? await env.DB.prepare('SELECT * FROM planos WHERE codigo=?').bind(b.plano_codigo).first() : null;
        await env.DB.prepare(
          `INSERT INTO negociacoes (paciente_id,tipo,etapa,origem,plano_id,valor_previsto,moeda,obs)
           VALUES (?,'novo','novo',?,?,?,?,?)`
        ).bind(pid, b.origem || 'Formulário', plano ? plano.id : null,
          plano ? (pais === 'US' ? plano.preco_usd : plano.preco_brl) : 0,
          pais === 'US' ? 'USD' : 'BRL',
          b.plano_codigo ? `Pediu o plano ${b.plano_codigo} no formulário` : null).run();
      }

      return json({ ok: true, cod });
    }

    // ---------- fila do WhatsApp: chamado pelo Worker de cron ----------
    // Não usa sessão: autentica pelo token gerado na tela de WhatsApp.
    if (rota === '/whatsapp/processar' && metodo === 'POST') {
      const c = await waConfig(env);
      const token = (request.headers.get('x-cron-token') || body.token || '').trim();
      if (!c.wa_token_cron || token !== c.wa_token_cron) return bad('Token inválido.', 401);
      if (c.wa_ativo !== '1') return json({ ok: true, enviadas: 0, motivo: 'automações desligadas' });
      if (!c.wa_url || !c.wa_apikey || !c.wa_instancia)
        return json({ ok: true, enviadas: 0, motivo: 'WhatsApp não configurado' });

      // monta a fila do que precisa sair e só depois envia o que já venceu
      const agendou = await agendarAutomaticas(env);

      const agora = new Date().toISOString().slice(0, 19).replace('T', ' ');
      const pend = await env.DB.prepare(
        `SELECT * FROM wa_fila WHERE status='agendado' AND agendado_para <= ?
          ORDER BY agendado_para ASC LIMIT 40`).bind(agora).all();

      const base = c.wa_url.replace(/\/+$/, '');
      let enviadas = 0, falhas = 0;
      for (const m of (pend.results || [])) {
        let ok = false, erro = null;
        try {
          const r = await fetch(`${base}/message/sendText/${encodeURIComponent(c.wa_instancia)}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', apikey: c.wa_apikey },
            body: JSON.stringify({ number: String(m.telefone).replace(/\D/g, ''), text: m.mensagem }),
          });
          const j = await r.json().catch(() => ({}));
          ok = r.ok;
          if (!ok) erro = j.message || j.error || `HTTP ${r.status}`;
        } catch (e) { erro = String(e && e.message || e); }
        await env.DB.prepare(
          'UPDATE wa_fila SET status=?, erro=?, enviado_em=? WHERE id=?')
          .bind(ok ? 'enviado' : 'erro', erro,
            ok ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null, m.id).run();
        ok ? enviadas++ : falhas++;
      }
      return json({ ok: true, agendadas: agendou.criadas || 0, enviadas, falhas,
        pendentes: (pend.results || []).length });
    }

    // ---------- daqui pra baixo exige login ----------
    const me = await usuarioDaSessao(env, request);
    if (!me) return bad('Sessão expirada. Faça login novamente.', 401);

    if (rota === '/logout' && metodo === 'POST') {
      const t = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
      await env.DB.prepare('DELETE FROM sessoes WHERE token=?').bind(t).run();
      return json({ ok: true });
    }

    if (rota === '/me') return json({ usuario: me });

    // ==========================================================
    // HOME — cobranças, agenda e follow-ups
    // ==========================================================
    if (rota === '/home' && metodo === 'GET') {
      const h = hoje();
      const em7 = addDias(h, 7);
      const em30 = addDias(h, 30);

      const cobrancas = await env.DB.prepare(
        `SELECT p.id,p.numero,p.total,p.valor,p.moeda,p.vencimento,p.pago,
                pa.id paciente_id, pa.nome, pa.apelido, pa.cod, pa.telefone
           FROM parcelas p
           JOIN pacientes pa ON pa.id=p.paciente_id
           JOIN contratos c  ON c.id=p.contrato_id
          WHERE p.status IN ('aberta','parcial') AND p.vencimento <= ?
            AND c.status='ativo' AND pa.status NOT IN ('encerrado','parceria')
          ORDER BY p.vencimento ASC LIMIT 100`).bind(em7).all();

      const listaCob = (cobrancas.results || []).map((r) => ({
        ...r,
        situacao: r.vencimento < h ? 'atrasada' : (r.vencimento === h ? 'hoje' : 'proxima'),
        dias: diffDias(r.vencimento, h),
      }));

      // o instagram vem junto: no Início ele quer lembrar quem é a pessoa
      const agenda = await talvez(() => env.DB.prepare(
        `SELECT c.*, pa.nome paciente_nome, pa.apelido paciente_apelido, pa.cod paciente_cod,
                pa.instagram paciente_instagram
           FROM compromissos c LEFT JOIN pacientes pa ON pa.id=c.paciente_id
          WHERE c.status='marcado' AND substr(c.inicio,1,10) BETWEEN ? AND ?
          ORDER BY c.inicio ASC LIMIT 50`).bind(h, em7).all(), null)
        || await env.DB.prepare(
        `SELECT c.*, pa.nome paciente_nome, pa.apelido paciente_apelido, pa.cod paciente_cod
           FROM compromissos c LEFT JOIN pacientes pa ON pa.id=c.paciente_id
          WHERE c.status='marcado' AND substr(c.inicio,1,10) BETWEEN ? AND ?
          ORDER BY c.inicio ASC LIMIT 50`).bind(h, em7).all();

      const diasFollow = Number((await env.DB.prepare(
        "SELECT value v FROM settings WHERE key='followup_dias_alerta'").first())?.v || 10);

      // Follow-up é quem JÁ foi atendido e sumiu. Quem nunca teve ficha não é
      // atraso de acompanhamento — seria a base inteira no primeiro dia de uso.
      const semRegistro = await env.DB.prepare(
        `SELECT pa.id,pa.nome,pa.apelido,pa.cod,pa.telefone, uc.ultima
           FROM pacientes pa
           JOIN (SELECT paciente_id, MAX(data) AS ultima FROM consultas GROUP BY paciente_id) uc
             ON uc.paciente_id = pa.id
          WHERE pa.status='ativo' AND uc.ultima <= ?
          ORDER BY uc.ultima ASC LIMIT 50`).bind(addDias(h, -diasFollow)).all();

      const vencendo = await env.DB.prepare(
        `SELECT c.id contrato_id,c.data_final,c.codigo_plano,
                pa.id paciente_id,pa.nome,pa.apelido,pa.cod,pa.telefone
           FROM contratos c JOIN pacientes pa ON pa.id=c.paciente_id
          WHERE c.status='ativo' AND c.data_final BETWEEN ? AND ?
          ORDER BY c.data_final ASC LIMIT 50`).bind(h, em30).all();

      const st = await env.DB.prepare(
        `SELECT status, COUNT(*) c FROM pacientes GROUP BY status`).all();

      const aReceber = await env.DB.prepare(
        `SELECT p.moeda, SUM(p.valor - p.pago) total, COUNT(*) qtd
           FROM parcelas p
           JOIN contratos c ON c.id=p.contrato_id
           JOIN pacientes pa ON pa.id=p.paciente_id
          WHERE p.status IN ('aberta','parcial') AND c.status='ativo'
            AND pa.status NOT IN ('encerrado','parceria')
          GROUP BY p.moeda`).all();

      const mesAtual = h.slice(0, 7);
      const mesAnterior = h.slice(0, 8) === h.slice(0, 8)
        ? addDias(h.slice(0, 8) + '01', -1).slice(0, 7) : mesAtual;
      const recebido = await env.DB.prepare(
        `SELECT moeda, SUM(valor) total, SUM(valor_brl) total_brl
           FROM pagamentos WHERE substr(data,1,7)=? GROUP BY moeda`).bind(mesAtual).all();
      const recebidoAnt = await env.DB.prepare(
        `SELECT SUM(valor_brl) total_brl FROM pagamentos WHERE substr(data,1,7)=?`)
        .bind(mesAnterior).first();

      // --- venda: o dia do Luca ---
      const calls = await env.DB.prepare(
        `SELECT n.id, n.call_em, n.tipo, n.origem, n.valor_previsto, n.moeda,
                pa.id paciente_id, pa.nome, pa.apelido, pa.cod, pa.telefone, pa.objetivo
           FROM negociacoes n JOIN pacientes pa ON pa.id=n.paciente_id
          WHERE n.etapa='call_agendada' AND substr(n.call_em,1,10) <= ?
          ORDER BY n.call_em ASC LIMIT 50`).bind(em7).all();

      const followVenda = await env.DB.prepare(
        `SELECT n.id, n.tipo, n.proximo_contato, n.motivo, n.obs, n.valor_previsto, n.moeda,
                pa.id paciente_id, pa.nome, pa.apelido, pa.cod, pa.telefone
           FROM negociacoes n JOIN pacientes pa ON pa.id=n.paciente_id
          WHERE n.etapa='follow_up' AND n.proximo_contato <= ?
          ORDER BY n.proximo_contato ASC LIMIT 50`).bind(h).all();

      const renovar = await env.DB.prepare(
        `SELECT n.id, n.etapa, n.proximo_contato, n.valor_previsto, n.moeda,
                c.data_final, c.codigo_plano, c.valor_cobrado, c.moeda moeda_contrato,
                pa.id paciente_id, pa.nome, pa.apelido, pa.cod, pa.telefone
           FROM negociacoes n
           JOIN pacientes pa ON pa.id=n.paciente_id
           LEFT JOIN contratos c ON c.id=n.contrato_origem
          WHERE n.tipo='renovacao' AND n.etapa IN ('a_abordar','abordado','follow_up')
          ORDER BY c.data_final ASC LIMIT 50`).all();

      const mesIni = mesAtual + '-01';
      /* Quem já pagou e ainda não preencheu a anamnese. O link existe e não foi
         usado: é exatamente a fila de quem ele precisa cobrar a ficha. */
      const esperandoFicha = await talvez(() => env.DB.prepare(
        `SELECT pa.id paciente_id, pa.nome, pa.apelido, pa.cod, pa.telefone, pa.form_token,
                c.codigo_plano, c.data_inicial
           FROM pacientes pa
           JOIN contratos c ON c.paciente_id=pa.id AND c.status='ativo'
          WHERE pa.form_token IS NOT NULL AND pa.form_token<>''
            AND NOT EXISTS (SELECT 1 FROM anamneses a WHERE a.paciente_id=pa.id)
          GROUP BY pa.id
          ORDER BY c.data_inicial DESC LIMIT 30`).all(), { results: [] });

      const funilMes = await env.DB.prepare(
        `SELECT
           SUM(CASE WHEN substr(call_em,1,10) BETWEEN ? AND ? THEN 1 ELSE 0 END) calls,
           SUM(CASE WHEN etapa='fechou'  AND substr(fechado_em,1,7)=? THEN 1 ELSE 0 END) fechou,
           SUM(CASE WHEN etapa='perdido' AND substr(fechado_em,1,7)=? THEN 1 ELSE 0 END) perdeu
         FROM negociacoes WHERE tipo='novo'`).bind(mesIni, h, mesAtual, mesAtual).first();

      /* Aniversariantes dos próximos 7 dias. Compara só dia e mês, porque o
         ano do nascimento não tem nada a ver com isso, e cuida da virada de
         ano: 28/12 enxerga até 03/01. A mensagem sai por clique, no WhatsApp,
         nunca sozinha — parabéns automático se reconhece de longe. */
      const aniver = await talvez(() => env.DB.prepare(
        `SELECT id, nome, apelido, cod, telefone, pais, nascimento,
                substr(nascimento,6,5) AS diames
           FROM pacientes
          WHERE COALESCE(nascimento,'') <> ''
            AND status <> 'encerrado'
          ORDER BY diames`).all(), null);
      const aniversarios = [];
      if (aniver) {
        const base = new Date(h + 'T12:00:00Z');
        const proximos = [];
        for (let i = 0; i < 7; i++) {
          const dd = new Date(base.getTime() + i * 86400000);
          proximos.push({ dm: dd.toISOString().slice(5, 10), data: dd.toISOString().slice(0, 10), em: i });
        }
        const porDm = new Map(proximos.map((x) => [x.dm, x]));
        for (const r of (aniver.results || [])) {
          const achou = porDm.get(r.diames);
          if (!achou) continue;
          const ano = Number(String(r.nascimento).slice(0, 4));
          const faz = ano > 1900 ? Number(achou.data.slice(0, 4)) - ano : null;
          aniversarios.push({ ...r, quando: achou.data, em: achou.em, faz });
        }
        aniversarios.sort((a, b) => a.em - b.em);
      }

      return json({
        hoje: h,
        cobrancas: listaCob,
        aniversarios,
        agenda: agenda.results || [],
        calls: (calls.results || []).map((r) => ({
          ...r, dias: diffDias((r.call_em || '').slice(0, 10), h) })),
        follow_venda: (followVenda.results || []).map((r) => ({
          ...r, dias: diffDias(r.proximo_contato, h) })),
        renovacoes: (renovar.results || []).map((r) => ({
          ...r, dias: r.data_final ? diffDias(r.data_final, h) : null })),
        followups: (semRegistro.results || []).map((r) => ({
          ...r, dias_sem_registro: r.ultima ? diffDias(h, r.ultima) : null,
        })),
        vencendo: (vencendo.results || []).map((r) => ({ ...r, dias: diffDias(r.data_final, h) })),
        status: st.results || [],
        a_receber: aReceber.results || [],
        recebido_mes: recebido.results || [],
        recebido_mes_anterior: (recebidoAnt && recebidoAnt.total_brl) || 0,
        funil_mes: funilMes || { calls: 0, fechou: 0, perdeu: 0 },
        esperando_ficha: (esperandoFicha.results || []).map((r) => ({
          ...r, dias: diffDias(h, r.data_inicial) })),
      });
    }

    // ==========================================================
    // FUNIL — leads novos e renovações
    // ==========================================================
    const ETAPAS_NOVO = ['novo', 'call_agendada', 'follow_up', 'fechou', 'perdido'];
    const ETAPAS_RENOV = ['a_abordar', 'abordado', 'follow_up', 'renovou', 'saiu'];

    // cria a negociação de renovação dos contratos que estão terminando
    if (rota === '/funil/sincronizar' && metodo === 'POST') {
      const dias = Number((await env.DB.prepare(
        "SELECT value v FROM settings WHERE key='renovacao_antecedencia'").first())?.v || 30);
      const limite = addDias(hoje(), dias);
      const alvos = await env.DB.prepare(
        `SELECT c.id, c.paciente_id, c.valor_cobrado, c.moeda, c.plano_id
           FROM contratos c
           JOIN pacientes pa ON pa.id=c.paciente_id
          WHERE c.status='ativo' AND c.data_final BETWEEN ? AND ?
            AND pa.status NOT IN ('encerrado','parceria')
            AND NOT EXISTS (SELECT 1 FROM negociacoes n WHERE n.contrato_origem=c.id)
          LIMIT 200`).bind(hoje(), limite).all();
      let criadas = 0;
      for (const c of (alvos.results || [])) {
        await env.DB.prepare(
          `INSERT INTO negociacoes (paciente_id,tipo,etapa,contrato_origem,plano_id,valor_previsto,moeda)
           VALUES (?,'renovacao','a_abordar',?,?,?,?)`
        ).bind(c.paciente_id, c.id, c.plano_id || null, c.valor_cobrado || 0, c.moeda || 'BRL').run();
        criadas++;
      }
      return json({ ok: true, criadas });
    }

    if (rota === '/funil' && metodo === 'GET') {
      const tipo = url.searchParams.get('tipo') || 'novo';
      const h = hoje();
      const r = await env.DB.prepare(
        `SELECT n.*, pa.nome, pa.apelido, pa.cod, pa.telefone, pa.pais, pa.objetivo, pa.instagram,
                c.data_final, c.codigo_plano AS plano_anterior
           FROM negociacoes n
           JOIN pacientes pa ON pa.id=n.paciente_id
           LEFT JOIN contratos c ON c.id=n.contrato_origem
          WHERE n.tipo=?
          ORDER BY COALESCE(n.proximo_contato, substr(n.call_em,1,10), c.data_final, n.created_at) ASC
          LIMIT 500`).bind(tipo).all();
      const motivos = await env.DB.prepare(
        `SELECT * FROM motivos_perda WHERE ativo=1 AND aplica IN ('ambos',?) ORDER BY posicao`)
        .bind(tipo).all();
      return json({
        negociacoes: (r.results || []).map((x) => ({
          ...x,
          atrasado: !!(x.proximo_contato && x.proximo_contato < h),
          dias_contato: x.proximo_contato ? diffDias(x.proximo_contato, h) : null,
        })),
        etapas: tipo === 'renovacao' ? ETAPAS_RENOV : ETAPAS_NOVO,
        motivos: motivos.results || [],
      });
    }

    // novo lead: cria a pessoa e a negociação juntas
    if (rota === '/funil' && metodo === 'POST') {
      const b = body;
      if (!b.nome) return bad('Informe o nome.');
      let pid = b.paciente_id;
      if (!pid) {
        const r = await env.DB.prepare(
          `INSERT INTO pacientes (nome,apelido,pais,telefone,email,instagram,objetivo,status,indicacao)
           VALUES (?,?,?,?,?,?,?, 'lead', ?)`
        ).bind(b.nome.trim(), b.apelido || null, b.pais || 'Brasil', b.telefone || null,
          b.email || null, b.instagram || null, b.objetivo || null, b.indicacao || null).run();
        pid = r.meta.last_row_id;
      }
      const res = await env.DB.prepare(
        `INSERT INTO negociacoes (paciente_id,tipo,etapa,origem,call_em,proximo_contato,
             plano_id,valor_previsto,moeda,obs)
         VALUES (?,?,?,?,?,?,?,?,?,?)`
      ).bind(pid, b.tipo || 'novo', b.etapa || (b.call_em ? 'call_agendada' : 'novo'),
        b.origem || 'Direct', b.call_em || null, b.proximo_contato || null,
        b.plano_id || null, num(b.valor_previsto), b.moeda || 'BRL', b.obs || null).run();
      return json({ ok: true, id: res.meta.last_row_id, paciente_id: pid });
    }

    if (rota.startsWith('/funil/') && seg.length === 2 && metodo === 'PUT') {
      const id = seg[1]; const b = body;
      const n = await env.DB.prepare('SELECT * FROM negociacoes WHERE id=?').bind(id).first();
      if (!n) return bad('Negociação não encontrada.', 404);

      const etapa = b.etapa || n.etapa;
      const terminal = ['fechou', 'perdido', 'renovou', 'saiu'].includes(etapa);
      const fechadoEm = terminal ? (b.fechado_em || hoje()) : null;

      await env.DB.prepare(
        `UPDATE negociacoes SET etapa=?, origem=?, call_em=?, proximo_contato=?, motivo=?,
             plano_id=?, valor_previsto=?, moeda=?, obs=?, fechado_em=?, updated_at=datetime('now')
         WHERE id=?`
      ).bind(etapa, b.origem ?? n.origem, b.call_em ?? n.call_em,
        etapa === 'follow_up' ? (b.proximo_contato ?? n.proximo_contato) : null,
        terminal ? (b.motivo ?? n.motivo) : null,
        b.plano_id ?? n.plano_id, b.valor_previsto != null ? num(b.valor_previsto) : n.valor_previsto,
        b.moeda ?? n.moeda, b.obs ?? n.obs, fechadoEm, id).run();

      // registra o toque no histórico
      if (b.interacao) {
        await env.DB.prepare(
          `INSERT INTO interacoes (negociacao_id,paciente_id,tipo,data,resultado,obs)
           VALUES (?,?,?,?,?,?)`
        ).bind(id, n.paciente_id, b.interacao.tipo || 'nota', b.interacao.data || hoje(),
          b.interacao.resultado || etapa, b.interacao.obs || null).run();
      }

      // perdeu / não renovou: a pessoa sai de ativo
      if (etapa === 'perdido') {
        await env.DB.prepare(
          "UPDATE pacientes SET status='encerrado', updated_at=datetime('now') WHERE id=? AND status='lead'")
          .bind(n.paciente_id).run();
      }
      if (etapa === 'saiu' && n.contrato_origem) {
        await env.DB.prepare("UPDATE contratos SET status='encerrado' WHERE id=?")
          .bind(n.contrato_origem).run();
      }
      return json({ ok: true });
    }

    // fechar a venda: vira contrato de verdade
    if (rota.startsWith('/funil/') && seg.length === 3 && seg[2] === 'fechar' && metodo === 'POST') {
      const id = seg[1]; const b = body;
      const n = await env.DB.prepare('SELECT * FROM negociacoes WHERE id=?').bind(id).first();
      if (!n) return bad('Negociação não encontrada.', 404);

      const plano = b.plano_id
        ? await env.DB.prepare('SELECT * FROM planos WHERE id=?').bind(b.plano_id).first() : null;
      const ini = b.data_inicial || hoje();
      const fim = b.data_final || (plano ? addDias(ini, plano.dias) : addDias(ini, 30));
      const moeda = b.moeda || MOEDA_POR_FORMA[(b.forma || '').toLowerCase()] || n.moeda || 'BRL';
      const valor = b.valor_cobrado != null && b.valor_cobrado !== ''
        ? num(b.valor_cobrado)
        : (plano ? (moeda === 'USD' ? plano.preco_usd : plano.preco_brl) : num(n.valor_previsto));

      const cr = await env.DB.prepare(
        `INSERT INTO contratos (paciente_id,plano_id,codigo_plano,data_inicial,data_final,
            valor_cobrado,moeda,forma,qtd_parcelas,status,obs)
         VALUES (?,?,?,?,?,?,?,?,?, 'ativo', ?)`
      ).bind(n.paciente_id, b.plano_id || null, plano ? plano.codigo : (b.codigo_plano || null),
        ini, fim, valor, moeda, b.forma || null, Number(b.qtd_parcelas || 1), b.obs || null).run();

      const contrato = await env.DB.prepare('SELECT * FROM contratos WHERE id=?')
        .bind(cr.meta.last_row_id).first();
      await gerarParcelas(env, contrato);

      const etapa = n.tipo === 'renovacao' ? 'renovou' : 'fechou';
      await env.DB.prepare(
        `UPDATE negociacoes SET etapa=?, contrato_id=?, fechado_em=?, proximo_contato=NULL,
             valor_previsto=?, moeda=?, updated_at=datetime('now') WHERE id=?`
      ).bind(etapa, contrato.id, hoje(), valor, moeda, id).run();

      await env.DB.prepare(
        "UPDATE pacientes SET status='ativo', updated_at=datetime('now') WHERE id=?")
        .bind(n.paciente_id).run();

      // renovação fechada encerra o contrato anterior
      if (n.contrato_origem) {
        await env.DB.prepare("UPDATE contratos SET status='encerrado' WHERE id=?")
          .bind(n.contrato_origem).run();
      }

      await env.DB.prepare(
        `INSERT INTO interacoes (negociacao_id,paciente_id,tipo,data,resultado,obs)
         VALUES (?,?,'call',?,?,?)`
      ).bind(id, n.paciente_id, hoje(), etapa, b.obs || null).run();

      return json({ ok: true, contrato_id: contrato.id, paciente_id: n.paciente_id });
    }

    if (rota.startsWith('/funil/') && seg.length === 2 && metodo === 'DELETE') {
      const id = seg[1];
      await env.DB.batch([
        env.DB.prepare('DELETE FROM interacoes WHERE negociacao_id=?').bind(id),
        env.DB.prepare('DELETE FROM negociacoes WHERE id=?').bind(id),
      ]);
      return json({ ok: true });
    }

    if (rota === '/motivos' && metodo === 'GET') {
      const r = await env.DB.prepare('SELECT * FROM motivos_perda ORDER BY posicao, nome').all();
      return json({ motivos: r.results || [] });
    }
    if (rota === '/motivos' && metodo === 'POST') {
      await env.DB.prepare('INSERT OR IGNORE INTO motivos_perda (nome,aplica,posicao) VALUES (?,?,?)')
        .bind(body.nome, body.aplica || 'ambos', Number(body.posicao || 99)).run();
      return json({ ok: true });
    }
    if (rota.startsWith('/motivos/') && metodo === 'DELETE') {
      await env.DB.prepare('DELETE FROM motivos_perda WHERE id=?').bind(seg[1]).run();
      return json({ ok: true });
    }

    // relatório: por que perde
    if (rota === '/funil/relatorio' && metodo === 'GET') {
      const de = url.searchParams.get('de') || addDias(hoje(), -180);
      const porMotivo = await env.DB.prepare(
        `SELECT tipo, motivo, COUNT(*) qtd, SUM(valor_previsto) valor
           FROM negociacoes
          WHERE etapa IN ('perdido','saiu') AND fechado_em >= ?
          GROUP BY tipo, motivo ORDER BY qtd DESC`).bind(de).all();
      const conversao = await env.DB.prepare(
        `SELECT tipo,
                SUM(CASE WHEN etapa IN ('fechou','renovou') THEN 1 ELSE 0 END) ganhou,
                SUM(CASE WHEN etapa IN ('perdido','saiu')   THEN 1 ELSE 0 END) perdeu,
                SUM(CASE WHEN etapa IN ('fechou','renovou') THEN valor_previsto ELSE 0 END) valor_ganho
           FROM negociacoes WHERE fechado_em >= ? GROUP BY tipo`).bind(de).all();
      const porOrigem = await env.DB.prepare(
        `SELECT origem, COUNT(*) qtd,
                SUM(CASE WHEN etapa='fechou' THEN 1 ELSE 0 END) fechou
           FROM negociacoes WHERE tipo='novo' AND created_at >= ?
          GROUP BY origem ORDER BY qtd DESC`).bind(de).all();
      return json({
        de,
        por_motivo: porMotivo.results || [],
        conversao: conversao.results || [],
        por_origem: porOrigem.results || [],
      });
    }

    // ==========================================================
    // DIAGNÓSTICO — o que o banco ainda não tem
    // Sem CLI, é assim que ele descobre qual migração falta rodar.
    // ==========================================================
    /* ---------- quem parece ser a mesma pessoa ----------
       O COD do mini CRM é o número da resposta no formulário, e existem dois
       formulários, BR e US — por isso o mesmo COD aparece em pessoas
       diferentes. Só conta como repetição quando o país também bate. */
    if (rota === '/unificar/sugestoes' && metodo === 'GET') {
      const r = await env.DB.prepare('SELECT * FROM pacientes').all();
      const todos = r.results || [];
      const grupos = new Map();
      const guardar = (chave, tipo, p) => {
        if (!grupos.has(chave)) grupos.set(chave, { provas: new Set(), pacientes: new Map() });
        const g = grupos.get(chave);
        g.provas.add(tipo);
        g.pacientes.set(p.id, p);
      };
      const soDigitos = (v) => String(v || '').replace(/\D/g, '');
      for (const p of todos) {
        const cpf = soDigitos(p.cpf);
        if (cpf.length === 11) guardar('cpf:' + cpf, 'cpf', p);
        const mail = String(p.email || '').trim().toLowerCase();
        if (mail.includes('@')) guardar('mail:' + mail, 'email', p);
        const tel = soDigitos(p.telefone);
        if (tel.length >= 8) guardar('tel:' + tel.slice(-8), 'telefone', p);
        const cod = String(p.cod || '').trim();
        if (cod && !['x', '?', '0', ''].includes(cod.toLowerCase())) {
          guardar(`cod:${cod}|${p.pais || ''}`, 'cod_pais', p);
        }
      }
      const primeiroNome = (n) => String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase().replace(/[^a-z ]/g, ' ').trim().split(/\s+/)[0] || '';
      const fora = [];
      const jaVisto = new Set();
      for (const g of grupos.values()) {
        const lista = [...g.pacientes.values()];
        if (lista.length < 2) continue;
        const assinatura = lista.map((x) => x.id).sort((a, b) => a - b).join(',');
        if (jaVisto.has(assinatura)) continue;
        jaVisto.add(assinatura);
        const mantido = escolherMantido(lista);
        const primeiros = [...new Set(lista.map((x) => primeiroNome(x.nome)).filter(Boolean))];
        const atencao = primeiros.length > 1;
        fora.push({
          provas: [...g.provas].map((tipo) => ({ tipo })),
          mantido_id: mantido.id,
          atencao,
          motivo_atencao: atencao
            ? `Os nomes são de pessoas diferentes (${primeiros.join(', ')}).`
              + ' Pode ser parente usando o mesmo CPF, telefone ou e-mail — ou o mesmo'
              + ' número em formulários diferentes.'
            : '',
          pacientes: lista.map((x) => ({ id: x.id, cod: x.cod, nome: x.nome, apelido: x.apelido,
            email: x.email, telefone: x.telefone, pais: x.pais, status: x.status })),
        });
      }
      fora.sort((a, b) => (b.atencao - a.atencao) || (b.pacientes.length - a.pacientes.length));
      return json({ grupos: fora, total_pacientes: todos.length,
        cadastros_envolvidos: fora.reduce((t, g) => t + g.pacientes.length, 0),
        com_atencao: fora.filter((g) => g.atencao).length });
    }

    if (rota === '/unificar/previa' && metodo === 'POST') {
      const fora = [];
      for (const g of (body.grupos || [])) {
        const ids = (g.ids || []).map(Number).filter(Boolean);
        if (ids.length < 2) continue;
        const marca = ids.map(() => '?').join(',');
        const ps = await env.DB.prepare(
          `SELECT * FROM pacientes WHERE id IN (${marca})`).bind(...ids).all();
        const achados = ps.results || [];
        if (achados.length < 2) continue;
        const mantido = g.mantido_id
          ? achados.find((x) => x.id === Number(g.mantido_id)) || escolherMantido(achados)
          : escolherMantido(achados);
        const outros = achados.filter((x) => x.id !== mantido.id).map((x) => x.id);
        const contagem = {};
        for (const tb of TABELAS_DO_PACIENTE) {
          const marca2 = outros.map(() => '?').join(',');
          const q = await talvez(() => env.DB.prepare(
            `SELECT COUNT(*) c FROM ${tb} WHERE paciente_id IN (${marca2})`).bind(...outros).first(), null);
          if (q && q.c) contagem[tb] = q.c;
        }
        fora.push({ mantido_id: mantido.id, move: contagem,
          divergencias: divergenciasDe(achados, mantido) });
      }
      return json({ grupos: fora });
    }

    if (rota === '/unificar' && metodo === 'POST') {
      const grupos = Array.isArray(body.grupos) ? body.grupos : [];
      if (!grupos.length) return bad('Nenhum grupo para unir.');
      const temLog = await talvez(() => env.DB.prepare('SELECT id FROM uniao_log LIMIT 1').first(), false);
      if (temLog === false) return bad('Falta rodar a migração 11 no banco.', 409);

      const lote = `${hoje()}-${novoToken().slice(0, 8)}`;
      let unidos = 0; let movidosTotal = 0;
      const detalhe = [];
      for (const g of grupos) {
        const ids = (g.ids || []).map(Number).filter(Boolean);
        if (ids.length < 2) continue;
        const marca = ids.map(() => '?').join(',');
        const ps = await env.DB.prepare(
          `SELECT * FROM pacientes WHERE id IN (${marca})`).bind(...ids).all();
        const achados = ps.results || [];
        if (achados.length < 2) continue;
        const mantido = g.mantido_id
          ? achados.find((x) => x.id === Number(g.mantido_id)) || escolherMantido(achados)
          : escolherMantido(achados);
        const outros = achados.filter((x) => x.id !== mantido.id);

        for (const o of outros) {
          const movidos = {};
          for (const tb of TABELAS_DO_PACIENTE) {
            const antes = await talvez(() => env.DB.prepare(
              `SELECT COUNT(*) c FROM ${tb} WHERE paciente_id=?`).bind(o.id).first(), null);
            if (!antes) continue;
            if (antes.c) {
              await env.DB.prepare(`UPDATE ${tb} SET paciente_id=? WHERE paciente_id=?`)
                .bind(mantido.id, o.id).run();
              movidos[tb] = antes.c;
              movidosTotal += antes.c;
            }
          }
          await env.DB.prepare(
            `INSERT INTO uniao_log (lote,mantido_id,mantido_nome,absorvido_id,absorvido_nome,
                absorvido_cod,movidos) VALUES (?,?,?,?,?,?,?)`)
            .bind(lote, mantido.id, mantido.nome, o.id, o.nome, o.cod || null,
              JSON.stringify(movidos)).run();
          await env.DB.prepare('DELETE FROM pacientes WHERE id=?').bind(o.id).run();
        }
        await aplicarEscolhas(env, mantido, outros, g.escolhas || {});
        unidos += outros.length;
        detalhe.push({ mantido_id: mantido.id, nome: mantido.nome,
          absorvidos: outros.map((x) => x.nome) });
      }
      return json({ ok: true, lote, grupos: detalhe.length, cadastros_absorvidos: unidos,
        registros_movidos: movidosTotal, detalhe });
    }

    /* ---------- exportar o banco inteiro ----------
       Backup antes de qualquer operação grande, e o jeito de tirar os dados
       daqui para conferir fora. Fusos e cotações ficam de fora: são tabelas
       de referência, iguais em qualquer instalação, e só inchariam o arquivo. */
    if (rota === '/exportar' && metodo === 'GET') {
      const TABELAS = ['settings', 'usuarios', 'planos', 'parceiros', 'pacientes', 'contratos',
        'parcelas', 'pagamentos', 'anamneses', 'consultas', 'compromissos', 'lista_espera',
        'negociacoes', 'interacoes', 'motivos_perda', 'wa_templates', 'wa_fila', 'anexos',
        'objetivos', 'form_blocos', 'form_campos', 'inbody', 'tarefas', 'uniao_log'];
      const dados = {}; const faltando = [];
      for (const tb of TABELAS) {
        const r = await talvez(() => env.DB.prepare(`SELECT * FROM ${tb}`).all(), null);
        if (!r) { faltando.push(tb); continue; }
        // senha e token de sessão não saem daqui nem em backup
        dados[tb] = (r.results || []).map((linha) => {
          if (tb !== 'usuarios') return linha;
          const { senha_hash, ...resto } = linha;
          return resto;
        });
      }
      const contagem = {};
      Object.entries(dados).forEach(([tb, l]) => { contagem[tb] = l.length; });
      return json({ gerado_em: new Date().toISOString(), versao: 1,
        tabelas_faltando: faltando, contagem, dados });
    }

    if (rota === '/diagnostico' && metodo === 'GET') {
      const EXIGE = [
        { migracao: 'migrate-01.sql', o_que: 'funil de vendas',
          tabelas: ['negociacoes', 'interacoes', 'motivos_perda'], colunas: [] },
        { migracao: 'migrate-02.sql', o_que: 'sexo e altura do paciente',
          tabelas: [], colunas: [['pacientes', 'sexo'], ['pacientes', 'altura_cm']] },
        { migracao: 'migrate-03.sql', o_que: 'WhatsApp',
          tabelas: ['wa_templates', 'wa_fila'], colunas: [['pacientes', 'fuso']] },
        { migracao: 'migrate-04.sql', o_que: 'textos do formulário',
          tabelas: [], colunas: [] },
        { migracao: 'migrate-05.sql', o_que: 'planos e anexos na ficha',
          tabelas: ['anexos'], colunas: [] },
        { migracao: 'migrate-06.sql',
          o_que: 'objetivos, perguntas do formulário, cidade/fuso, refeições, TMB e InBody',
          tabelas: ['objetivos', 'form_blocos', 'form_campos', 'fusos_lugar', 'inbody'],
          colunas: [['pacientes', 'cidade'], ['pacientes', 'form_token'],
            ['pacientes', 'inbody_ativo'], ['consultas', 'refeicoes'], ['consultas', 'tmb']] },
        { migracao: 'migrate-07.sql', o_que: 'lista de tarefas e fichas sem dono',
          tabelas: ['tarefas'], colunas: [['anamneses', 'extra']] },
        { migracao: 'migrate-09.sql', o_que: 'calorias da dieta e saldo calórico',
          tabelas: [], colunas: [['consultas', 'dieta_kcal'], ['pacientes', 'dieta_kcal']] },
        { migracao: 'migrate-10.sql', o_que: 'alertas alimentares e plano favorito',
          tabelas: [],
          colunas: [['pacientes', 'alertas'], ['planos', 'favorito'], ['form_campos', 'alerta']] },
        { migracao: 'migrate-11.sql',
          o_que: 'unificar cadastros, peso inicial, desconto do app e liberação do formulário',
          tabelas: ['uniao_log'],
          colunas: [['pacientes', 'cods_antigos'], ['pacientes', 'nomes_antigos'],
            ['pacientes', 'peso_inicial_kg'], ['pacientes', 'inicio_em'],
            ['contratos', 'desconto'], ['anamneses', 'liberada']] },
        { migracao: 'migrate-12.sql',
          o_que: 'desconto do app no pagamento',
          tabelas: [],
          colunas: [['pagamentos', 'desconto']] },
        { migracao: 'migrate-13.sql',
          o_que: 'dispensar alerta alimentar que veio do formulário',
          tabelas: [],
          colunas: [['pacientes', 'alertas_ocultos']] },
        { migracao: 'migrate-14.sql',
          o_que: 'guardar a tradução da anamnese em português',
          tabelas: [],
          colunas: [['anamneses', 'traducao']] },
      ];
      const existe = await env.DB.prepare(
        "SELECT name FROM sqlite_master WHERE type='table'").all();
      const tabelas = new Set((existe.results || []).map((x) => x.name));
      const colunasDe = {};
      for (const t of ['pacientes', 'consultas', 'anamneses', 'planos', 'form_campos', 'contratos', 'pagamentos']) {
        if (!tabelas.has(t)) { colunasDe[t] = new Set(); continue; }
        const c = await env.DB.prepare(`PRAGMA table_info(${t})`).all();
        colunasDe[t] = new Set((c.results || []).map((x) => x.name));
      }
      const pendentes = [];
      for (const m of EXIGE) {
        const faltamTabelas = m.tabelas.filter((t) => !tabelas.has(t));
        const faltamColunas = m.colunas.filter(([t, c]) => !(colunasDe[t] || new Set()).has(c));
        if (faltamTabelas.length || faltamColunas.length) {
          pendentes.push({ migracao: m.migracao, o_que: m.o_que,
            tabelas: faltamTabelas, colunas: faltamColunas.map(([t, c]) => `${t}.${c}`) });
        }
      }
      return json({
        ok: pendentes.length === 0,
        pendentes,
        r2: !!env.ARQUIVOS,
        tabelas: [...tabelas].sort(),
      });
    }

    // ==========================================================
    // INBODY — a planilha de medições e a tela de apresentação
    // ==========================================================
    if (rota === '/inbody' && metodo === 'GET') {
      const pid = url.searchParams.get('paciente_id');
      if (!pid) return bad('Informe o paciente.');
      const p = await env.DB.prepare('SELECT * FROM pacientes WHERE id=?').bind(pid).first();
      if (!p) return bad('Paciente não encontrado.', 404);
      const r = await env.DB.prepare(
        'SELECT * FROM inbody WHERE paciente_id=? ORDER BY data ASC, hora ASC, id ASC').bind(pid).all();
      const medicoes = r.results || [];
      const st = await env.DB.prepare(
        "SELECT key,value FROM settings WHERE key LIKE 'inbody_%'").all();
      const cfg = {}; (st.results || []).forEach((x) => { cfg[x.key] = x.value; });
      // o cabeçalho da planilha: peso e data iniciais são a primeira medição
      const contrato = await env.DB.prepare(
        `SELECT c.codigo_plano, pl.nome plano_nome FROM contratos c
            LEFT JOIN planos pl ON pl.codigo=c.codigo_plano
          WHERE c.paciente_id=? AND c.status='ativo' ORDER BY c.id DESC LIMIT 1`).bind(pid).first();
      return json({
        paciente: p, medicoes, config: cfg,
        cabecalho: {
          id_nome: `${p.cod || ''}${p.cod ? '- ' : ''}${p.nome}`,
          altura_cm: p.altura_cm, sexo: p.sexo, nascimento: p.nascimento,
          peso_inicial: medicoes.length ? medicoes[0].peso : null,
          data_inicial: medicoes.length ? medicoes[0].data : null,
          data_ultima: medicoes.length ? medicoes[medicoes.length - 1].data : null,
          plano: p.inbody_plano || (contrato ? (contrato.plano_nome || contrato.codigo_plano) : ''),
          modelo: p.inbody_modelo || cfg.inbody_modelo || 'H30',
        },
      });
    }
    if (rota === '/inbody' && metodo === 'POST') {
      const b = body;
      if (!b.paciente_id) return bad('Informe o paciente.');
      if (!b.data) return bad('Informe a data da medição.');
      const r = await env.DB.prepare(
        `INSERT INTO inbody (paciente_id,data,hora,peso,massa_muscular,gordura_kg,
             gordura_pct,gordura_visceral,obs)
         VALUES (?,?,?,?,?,?,?,?,?)`
      ).bind(b.paciente_id, b.data, b.hora || null, numOuNulo(b.peso), numOuNulo(b.massa_muscular),
        numOuNulo(b.gordura_kg), numOuNulo(b.gordura_pct), numOuNulo(b.gordura_visceral),
        b.obs || null).run();
      // primeira medição liga o InBody na ficha sozinha
      await env.DB.prepare('UPDATE pacientes SET inbody_ativo=1 WHERE id=?').bind(b.paciente_id).run();
      return json({ ok: true, id: r.meta.last_row_id });
    }
    if (rota.startsWith('/inbody/') && seg.length === 2 && seg[1] !== 'config' && metodo === 'PUT') {
      const b = body;
      await env.DB.prepare(
        `UPDATE inbody SET data=?,hora=?,peso=?,massa_muscular=?,gordura_kg=?,
            gordura_pct=?,gordura_visceral=?,obs=? WHERE id=?`
      ).bind(b.data, b.hora || null, numOuNulo(b.peso), numOuNulo(b.massa_muscular),
        numOuNulo(b.gordura_kg), numOuNulo(b.gordura_pct), numOuNulo(b.gordura_visceral),
        b.obs || null, seg[1]).run();
      return json({ ok: true });
    }
    if (rota.startsWith('/inbody/') && seg.length === 2 && seg[1] !== 'config' && metodo === 'DELETE') {
      await env.DB.prepare('DELETE FROM inbody WHERE id=?').bind(seg[1]).run();
      return json({ ok: true });
    }
    // liga/desliga o InBody e ajusta modelo e plano do cabeçalho
    if (rota === '/inbody/config' && metodo === 'PUT') {
      const b = body;
      if (!b.paciente_id) return bad('Informe o paciente.');
      await env.DB.prepare(
        'UPDATE pacientes SET inbody_ativo=?, inbody_modelo=?, inbody_plano=? WHERE id=?')
        .bind(b.inbody_ativo ? 1 : 0, b.inbody_modelo || null, b.inbody_plano || null, b.paciente_id).run();
      return json({ ok: true });
    }

    // ==========================================================
    // OBJETIVOS — a lista que alimenta cadastro, ficha e formulário
    // ==========================================================
    if (rota === '/objetivos' && metodo === 'GET') {
      const r = await env.DB.prepare(
        'SELECT * FROM objetivos ORDER BY posicao, id').all();
      return json({ objetivos: r.results || [] });
    }
    if (rota === '/objetivos' && metodo === 'POST') {
      const nome = String(body.nome || '').trim();
      if (!nome) return bad('Informe o nome do objetivo.');
      const existe = await env.DB.prepare(
        'SELECT id FROM objetivos WHERE lower(nome)=lower(?)').bind(nome).first();
      if (existe) return bad('Já existe um objetivo com esse nome.');
      const m = await env.DB.prepare('SELECT MAX(posicao) p FROM objetivos').first();
      const r = await env.DB.prepare(
        'INSERT INTO objetivos (nome,nome_en,nome_es,posicao) VALUES (?,?,?,?)')
        .bind(nome, body.nome_en || null, body.nome_es || null, (Number(m && m.p) || 0) + 1).run();
      return json({ ok: true, id: r.meta.last_row_id });
    }
    if (rota.startsWith('/objetivos/') && metodo === 'PUT') {
      const id = seg[1];
      const atual = await env.DB.prepare('SELECT * FROM objetivos WHERE id=?').bind(id).first();
      if (!atual) return bad('Objetivo não encontrado.', 404);
      const nome = String(body.nome || '').trim();
      if (!nome) return bad('Informe o nome do objetivo.');
      await env.DB.prepare(
        'UPDATE objetivos SET nome=?,nome_en=?,nome_es=?,ativo=?,posicao=? WHERE id=?')
        .bind(nome, body.nome_en || null, body.nome_es || null,
          body.ativo === 0 || body.ativo === false ? 0 : 1,
          body.posicao == null ? atual.posicao : Number(body.posicao), id).run();
      // renomear o objetivo não pode deixar os pacientes apontando para o nome velho
      if (nome !== atual.nome) {
        await env.DB.prepare('UPDATE pacientes SET objetivo=? WHERE objetivo=?').bind(nome, atual.nome).run();
        await env.DB.prepare('UPDATE consultas SET objetivo=? WHERE objetivo=?').bind(nome, atual.nome).run();
      }
      return json({ ok: true });
    }
    if (rota.startsWith('/objetivos/') && metodo === 'DELETE') {
      const alvo = await env.DB.prepare('SELECT * FROM objetivos WHERE id=?').bind(seg[1]).first();
      if (!alvo) return bad('Objetivo não encontrado.', 404);
      const uso = await env.DB.prepare(
        "SELECT COUNT(*) c FROM pacientes WHERE objetivo LIKE '%'||?||'%'").bind(alvo.nome).first();
      // em uso vira inativo: some das listas novas sem sumir das fichas antigas
      if (uso && uso.c > 0) {
        await env.DB.prepare('UPDATE objetivos SET ativo=0 WHERE id=?').bind(seg[1]).run();
        return json({ ok: true, desativado: true, pacientes: uso.c });
      }
      await env.DB.prepare('DELETE FROM objetivos WHERE id=?').bind(seg[1]).run();
      return json({ ok: true });
    }

    // ==========================================================
    // FORMULÁRIO DE ANAMNESE — perguntas editáveis em 3 idiomas
    // ==========================================================
    if (rota === '/form/campos' && metodo === 'GET') {
      const blocos = await env.DB.prepare('SELECT * FROM form_blocos ORDER BY posicao, id').all();
      const campos = await env.DB.prepare('SELECT * FROM form_campos ORDER BY posicao, id').all();
      return json({
        blocos: blocos.results || [], campos: campos.results || [],
        idiomas: await idiomasForm(env),
      });
    }
    if (rota === '/form/campos' && metodo === 'PUT') {
      const campos = Array.isArray(body.campos) ? body.campos : [];
      const blocos = Array.isArray(body.blocos) ? body.blocos : [];
      for (const b of blocos) {
        if (!b.chave) continue;
        await env.DB.prepare(
          `UPDATE form_blocos SET titulo_pt=?,titulo_en=?,titulo_es=?,
             ajuda_pt=?,ajuda_en=?,ajuda_es=?,ativo=?,posicao=? WHERE chave=?`)
          .bind(b.titulo_pt || '', b.titulo_en || '', b.titulo_es || '',
            b.ajuda_pt || '', b.ajuda_en || '', b.ajuda_es || '',
            b.ativo ? 1 : 0, Number(b.posicao) || 0, b.chave).run();
      }
      for (const c of campos) {
        if (!c.chave) continue;
        const vals = [c.rot_pt || '', c.rot_en || '', c.rot_es || '',
          c.dica_pt || '', c.dica_en || '', c.dica_es || '',
          c.opcoes_pt || '', c.opcoes_en || '', c.opcoes_es || '',
          c.obrigatorio ? 1 : 0, c.ativo ? 1 : 0, Number(c.posicao) || 0];
        const BASE = `UPDATE form_campos SET rot_pt=?,rot_en=?,rot_es=?,dica_pt=?,dica_en=?,dica_es=?,
             opcoes_pt=?,opcoes_en=?,opcoes_es=?,obrigatorio=?,ativo=?,posicao=?`;
        const feito = await talvez(() => env.DB.prepare(`${BASE},alerta=? WHERE chave=?`)
          .bind(...vals, c.alerta ? 1 : 0, c.chave).run(), null);
        if (!feito) await env.DB.prepare(`${BASE} WHERE chave=?`).bind(...vals, c.chave).run();
      }
      return json({ ok: true, blocos: blocos.length, campos: campos.length });
    }
    if (rota === '/form/campos' && metodo === 'POST') {
      const chave = String(body.chave || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
      if (!chave) return bad('Informe a chave da pergunta.');
      if (!String(body.rot_pt || '').trim()) return bad('Informe a pergunta em português.');
      const bloco = String(body.bloco_chave || '').trim();
      const temBloco = await env.DB.prepare('SELECT chave FROM form_blocos WHERE chave=?').bind(bloco).first();
      if (!temBloco) return bad('Bloco não encontrado.');
      const existe = await env.DB.prepare('SELECT id FROM form_campos WHERE chave=?').bind(chave).first();
      if (existe) return bad('Já existe uma pergunta com essa chave.');
      const m = await env.DB.prepare('SELECT MAX(posicao) p FROM form_campos').first();
      const r = await env.DB.prepare(
        `INSERT INTO form_campos (bloco_chave,chave,tipo,rot_pt,rot_en,rot_es,
           dica_pt,dica_en,dica_es,opcoes_pt,opcoes_en,opcoes_es,obrigatorio,posicao)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(bloco, chave, body.tipo || 'texto', body.rot_pt, body.rot_en || '', body.rot_es || '',
          body.dica_pt || '', body.dica_en || '', body.dica_es || '',
          body.opcoes_pt || '', body.opcoes_en || '', body.opcoes_es || '',
          body.obrigatorio === 0 || body.obrigatorio === false ? 0 : 1,
          (Number(m && m.p) || 0) + 1).run();
      return json({ ok: true, id: r.meta.last_row_id, chave });
    }
    if (rota.startsWith('/form/campos/') && metodo === 'DELETE') {
      // as perguntas de cadastro sustentam o CRM; essas só podem ser desligadas
      const FIXAS = ['nome', 'email', 'telefone', 'pais'];
      const c = await env.DB.prepare('SELECT * FROM form_campos WHERE id=?').bind(seg[2]).first();
      if (!c) return bad('Pergunta não encontrada.', 404);
      if (FIXAS.includes(c.chave)) return bad('Essa pergunta é obrigatória para o cadastro funcionar.');
      await env.DB.prepare('DELETE FROM form_campos WHERE id=?').bind(seg[2]).run();
      return json({ ok: true });
    }

    // ---------- fuso a partir da cidade ----------
    if (rota === '/fusos' && metodo === 'GET') {
      const lugar = url.searchParams.get('lugar') || '';
      const pais = url.searchParams.get('pais') || '';
      const fuso = await fusoDoLugar(env, lugar, pais);
      /* Manchester é na Inglaterra e em New Hampshire, Córdoba é na Argentina
         e na Espanha. Antes o sistema pegava a primeira que achava e o paciente
         recebia mensagem no fuso errado, calado. Agora devolve todas e quem
         escolhe é o Luca. */
      const k = chaveLugar(lugar);
      let opcoes = [];
      if (k) {
        const r = await talvez(() => env.DB.prepare(
          `SELECT chave, fuso FROM fusos_lugar WHERE chave=? ORDER BY fuso LIMIT 12`)
          .bind(k).all(), null);
        const vistos = new Set();
        opcoes = ((r && r.results) || []).filter((x) => {
          if (vistos.has(x.fuso)) return false;
          vistos.add(x.fuso); return true;
        });
      }
      return json({ fuso, achou: !!fuso, opcoes, ambiguo: opcoes.length > 1 });
    }

    // ---------- tarefas: a listinha que acompanha o Luca em todas as telas ----------
    if (rota === '/tarefas' && metodo === 'GET') {
      // quem já usava o bloco de notas não perde o que escreveu:
      // cada linha vira uma tarefa, uma vez só
      const tem = await env.DB.prepare('SELECT id FROM tarefas LIMIT 1').first();
      if (!tem) {
        const velho = (await env.DB.prepare(
          "SELECT value FROM settings WHERE key='postit'").first())?.value || '';
        const linhas = velho.split('\n').map((l) => l.trim()).filter(Boolean);
        for (let i = 0; i < linhas.length; i++) {
          await env.DB.prepare('INSERT INTO tarefas (texto,posicao) VALUES (?,?)')
            .bind(linhas[i].slice(0, 500), i + 1).run();
        }
        if (linhas.length) await env.DB.prepare(
          "UPDATE settings SET value='' WHERE key='postit'").run();
      }
      /* A ordem é a que ele arrastou. Era por data, mas aí arrastar não
         grudava: a lista voltava sozinha para a ordem do calendário. O botão
         "Por data" renumera tudo quando ele quiser a ordem da agenda de volta. */
      const abertas = await env.DB.prepare(
        'SELECT * FROM tarefas WHERE feita=0 ORDER BY posicao ASC, id ASC').all();
      const feitas = await env.DB.prepare(
        'SELECT * FROM tarefas WHERE feita=1 ORDER BY feita_em DESC, id DESC LIMIT 50').all();
      const quantasFeitas = await env.DB.prepare(
        'SELECT COUNT(*) c FROM tarefas WHERE feita=1').first();
      return json({
        abertas: abertas.results || [],
        feitas: feitas.results || [],
        total_feitas: (quantasFeitas && quantasFeitas.c) || 0,
      });
    }
    if (rota === '/tarefas/ordem' && metodo === 'POST') {
      const ids = Array.isArray(body.ids) ? body.ids : [];
      if (!ids.length) return json({ ok: true, mudadas: 0 });
      const st = ids.map((id, i) => env.DB.prepare(
        'UPDATE tarefas SET posicao=? WHERE id=?').bind(i + 1, Number(id)));
      await env.DB.batch(st);
      return json({ ok: true, mudadas: ids.length });
    }

    /* Renumera pela data: a de hoje sobe, a sem data desce. Volta a ordem do
       calendário sem tirar dele a liberdade de arrastar depois. */
    if (rota === '/tarefas/por-data' && metodo === 'POST') {
      const r = await env.DB.prepare(
        `SELECT id FROM tarefas WHERE feita=0
          ORDER BY CASE WHEN data IS NULL OR data='' THEN 1 ELSE 0 END,
                   data ASC, COALESCE(NULLIF(hora,''),'99:99') ASC, id ASC`).all();
      const ids = (r.results || []).map((x) => x.id);
      if (ids.length) {
        await env.DB.batch(ids.map((id, i) => env.DB.prepare(
          'UPDATE tarefas SET posicao=? WHERE id=?').bind(i + 1, id)));
      }
      return json({ ok: true, ordenadas: ids.length });
    }

    if (rota === '/tarefas' && metodo === 'POST') {
      const texto = String(body.texto || '').trim().slice(0, 500);
      if (!texto) return bad('Escreva a tarefa.');
      const m = await env.DB.prepare('SELECT MAX(posicao) p FROM tarefas').first();
      const r = await env.DB.prepare(
        'INSERT INTO tarefas (texto,data,hora,posicao) VALUES (?,?,?,?)')
        .bind(texto, body.data || null, body.hora || null, (Number(m && m.p) || 0) + 1).run();
      return json({ ok: true, id: r.meta.last_row_id });
    }
    if (rota.startsWith('/tarefas/') && seg[1] !== 'limpar' && metodo === 'PUT') {
      const t = await env.DB.prepare('SELECT * FROM tarefas WHERE id=?').bind(seg[1]).first();
      if (!t) return bad('Tarefa não encontrada.', 404);
      const feita = body.feita === undefined ? t.feita : (body.feita ? 1 : 0);
      const agora = new Date().toISOString().slice(0, 19).replace('T', ' ');
      await env.DB.prepare(
        'UPDATE tarefas SET texto=?,data=?,hora=?,feita=?,feita_em=? WHERE id=?')
        .bind(
          body.texto === undefined ? t.texto : String(body.texto).trim().slice(0, 500) || t.texto,
          body.data === undefined ? t.data : (body.data || null),
          body.hora === undefined ? t.hora : (body.hora || null),
          feita,
          feita ? (t.feita ? t.feita_em : agora) : null,
          seg[1]).run();
      return json({ ok: true });
    }
    if (rota.startsWith('/tarefas/') && seg[1] !== 'limpar' && metodo === 'DELETE') {
      await env.DB.prepare('DELETE FROM tarefas WHERE id=?').bind(seg[1]).run();
      return json({ ok: true });
    }
    if (rota === '/tarefas/limpar' && metodo === 'POST') {
      const q = await env.DB.prepare('SELECT COUNT(*) c FROM tarefas WHERE feita=1').first();
      await env.DB.prepare('DELETE FROM tarefas WHERE feita=1').run();
      return json({ ok: true, apagadas: (q && q.c) || 0 });
    }

    // ==========================================================
    // PLANOS
    // ==========================================================
    // ---------- desempenho dos planos ----------
    if (rota === '/planos/desempenho' && metodo === 'GET') {
      const h = hoje();
      const ativos = await env.DB.prepare(
        `SELECT c.codigo_plano plano, COUNT(*) qtd
           FROM contratos c JOIN pacientes pa ON pa.id=c.paciente_id
          WHERE c.status='ativo' AND pa.status NOT IN ('encerrado','parceria')
          GROUP BY plano`).all();
      const vendas = await env.DB.prepare(
        `SELECT codigo_plano plano, moeda, COUNT(*) qtd, SUM(valor_cobrado) total,
                AVG(valor_cobrado) ticket
           FROM contratos WHERE data_inicial >= ?
          GROUP BY plano, moeda`).bind(addDias(h, -365)).all();
      const recebido = await env.DB.prepare(
        `SELECT c.codigo_plano plano, SUM(pg.valor_brl) total_brl
           FROM pagamentos pg
           JOIN parcelas p ON p.id=pg.parcela_id
           JOIN contratos c ON c.id=p.contrato_id
          WHERE pg.data >= ? GROUP BY plano`).bind(addDias(h, -365)).all();
      const renovacao = await env.DB.prepare(
        `SELECT c.codigo_plano plano,
                SUM(CASE WHEN n.etapa='renovou' THEN 1 ELSE 0 END) renovou,
                SUM(CASE WHEN n.etapa='saiu' THEN 1 ELSE 0 END) saiu
           FROM negociacoes n JOIN contratos c ON c.id=n.contrato_origem
          WHERE n.tipo='renovacao' GROUP BY plano`).all();
      return json({
        ativos: ativos.results || [], vendas: vendas.results || [],
        recebido: recebido.results || [], renovacao: renovacao.results || [],
      });
    }

    if (rota === '/planos' && metodo === 'GET') {
      // favorito primeiro: é o que ele vende todo dia e procura antes dos outros
      const r = await talvez(() => env.DB.prepare(
        'SELECT * FROM planos ORDER BY favorito DESC, posicao, codigo').all(), null)
        || await env.DB.prepare('SELECT * FROM planos ORDER BY posicao, codigo').all();
      return json({ planos: r.results || [] });
    }
    /* O catálogo de planos veio da planilha sem preço e com duração chutada em
       30 dias. Enquanto ficar assim, o faturamento previsto e o aviso de
       renovação saem errados — e só o Luca sabe os números certos. Por isso o
       Início cobra ele até os planos estarem preenchidos. */
    if (rota === '/planos/pendencias' && metodo === 'GET') {
      const sem = await talvez(() => env.DB.prepare(
        `SELECT COUNT(*) AS n FROM planos
          WHERE ativo=1 AND COALESCE(preco_brl,0)=0 AND COALESCE(preco_usd,0)=0`).first(), null);
      const trinta = await talvez(() => env.DB.prepare(
        `SELECT COUNT(*) AS n FROM planos WHERE ativo=1 AND COALESCE(dias,0)=30`).first(), null);
      const total = await talvez(() => env.DB.prepare(
        'SELECT COUNT(*) AS n FROM planos WHERE ativo=1').first(), null);
      const contratos = await talvez(() => env.DB.prepare(
        `SELECT COUNT(*) AS n FROM contratos c JOIN planos p ON p.id=c.plano_id
          WHERE COALESCE(p.preco_brl,0)=0 AND COALESCE(p.preco_usd,0)=0`).first(), null);
      const soltos = await talvez(() => env.DB.prepare(
        `SELECT COUNT(*) AS n FROM contratos WHERE plano_id IS NULL`).first(), null);
      return json({
        planos: (total && total.n) || 0,
        sem_preco: (sem && sem.n) || 0,
        duracao_provisoria: (trinta && trinta.n) || 0,
        contratos_afetados: (contratos && contratos.n) || 0,
        contratos_sem_plano: (soltos && soltos.n) || 0,
      });
    }

    if (rota === '/planos' && metodo === 'POST') {
      const b = body;
      if (!b.codigo || !b.nome) return bad('Código e nome são obrigatórios.');
      await env.DB.prepare(
        `INSERT INTO planos (codigo,nome,tipo,dias,preco_brl,preco_usd,consultas,follow_up_dias,renova_auto,regras,ativo,posicao)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(b.codigo.trim(), b.nome.trim(), b.tipo || 'dieta', Number(b.dias || 30),
        num(b.preco_brl), num(b.preco_usd), Number(b.consultas || 0), Number(b.follow_up_dias || 0),
        b.renova_auto ? 1 : 0, b.regras || null, b.ativo === 0 ? 0 : 1, Number(b.posicao || 99)).run();
      return json({ ok: true });
    }
    /* Estrela do plano. Rota própria porque é um clique na lista, e mandar o
       cadastro inteiro só para marcar favorito arriscaria sobrescrever preço. */
    if (rota.startsWith('/planos/') && seg[2] === 'favorito' && metodo === 'POST') {
      const r = await talvez(() => env.DB.prepare(
        'UPDATE planos SET favorito=? WHERE id=?')
        .bind(body.favorito ? 1 : 0, seg[1]).run(), null);
      if (!r) return bad('Falta rodar a migração 10 no banco.', 409);
      return json({ ok: true, favorito: body.favorito ? 1 : 0 });
    }

    if (rota.startsWith('/planos/') && seg.length === 2 && metodo === 'PUT') {
      const id = seg[1];
      const b = body;
      await env.DB.prepare(
        `UPDATE planos SET codigo=?,nome=?,tipo=?,dias=?,preco_brl=?,preco_usd=?,consultas=?,
                follow_up_dias=?,renova_auto=?,regras=?,ativo=?,posicao=? WHERE id=?`
      ).bind(b.codigo, b.nome, b.tipo || 'dieta', Number(b.dias || 30), num(b.preco_brl), num(b.preco_usd),
        Number(b.consultas || 0), Number(b.follow_up_dias || 0), b.renova_auto ? 1 : 0,
        b.regras || null, b.ativo === 0 ? 0 : 1, Number(b.posicao || 99), id).run();
      return json({ ok: true });
    }
    if (rota.startsWith('/planos/') && seg.length === 2 && metodo === 'DELETE') {
      await env.DB.prepare('DELETE FROM planos WHERE id=?').bind(seg[1]).run();
      return json({ ok: true });
    }

    // ==========================================================
    // PACIENTES
    // ==========================================================
    if (rota === '/pacientes' && metodo === 'GET') {
      const q = (url.searchParams.get('q') || '').trim();
      const status = url.searchParams.get('status') || '';
      const objetivo = url.searchParams.get('objetivo') || '';
      const pais = url.searchParams.get('pais') || '';
      const plano = url.searchParams.get('plano') || '';
      // clicar na hora do paciente lista quem mais está naquele fuso
      const fusoFiltro = url.searchParams.get('fuso') || '';
      const limite = Math.min(2000, Number(url.searchParams.get('limite') || 1000));

      // Uma passada por tabela em vez de subconsulta por linha: com algumas
      // centenas de pacientes a diferença é de segundos para milissegundos.
      let sql = `
        SELECT pa.id, pa.cod, pa.nome, pa.apelido, pa.pais, pa.telefone, pa.email,
               pa.objetivo, pa.status, pa.sexo, pa.altura_cm, pa.nascimento, pa.created_at,
               COLUNAS_NOVAS
               COALESCE(prim.entrada, substr(pa.created_at,1,10)) AS entrada,
               c.codigo_plano  AS plano_atual,
               c.data_final    AS data_final,
               uc.ultima_consulta,
               COALESCE(ab.abertas, 0) AS parcelas_abertas
          FROM pacientes pa
          LEFT JOIN (SELECT paciente_id, MAX(id) AS mid FROM contratos GROUP BY paciente_id) lc
                 ON lc.paciente_id = pa.id
          LEFT JOIN contratos c ON c.id = lc.mid
          LEFT JOIN (SELECT paciente_id, MIN(data_inicial) AS entrada
                       FROM contratos GROUP BY paciente_id) prim
                 ON prim.paciente_id = pa.id
          LEFT JOIN (SELECT paciente_id, MAX(data) AS ultima_consulta
                       FROM consultas GROUP BY paciente_id) uc
                 ON uc.paciente_id = pa.id
          LEFT JOIN (SELECT p.paciente_id, COUNT(*) AS abertas
                       FROM parcelas p
                       JOIN contratos c2 ON c2.id = p.contrato_id
                      WHERE p.status IN ('aberta','parcial') AND c2.status='ativo'
                      GROUP BY p.paciente_id) ab
                 ON ab.paciente_id = pa.id
         WHERE 1=1`;
      /* Três versões da mesma consulta, da mais completa para a mais velha. A
         busca pelo nome e pelo COD antigos só existe depois do migrate-11, e
         cidade/fuso só depois do migrate-06 — o banco diz qual roda. */
      const NOVAS = 'pa.cidade, pa.fuso, pa.instagram, pa.inbody_ativo,';
      const UNIAO = 'pa.cods_antigos, pa.nomes_antigos, pa.peso_inicial_kg, pa.inicio_em,';
      const montar = (colunas, buscaAntiga) => {
        const args = [];
        let s = sql.replace('COLUNAS_NOVAS', colunas);
        if (q) {
          /* Só COD, nome e apelido. Antes entravam e-mail e telefone, e aí
             buscar "51" trazia meia base pelo DDD. O COD casa pelo começo e
             não no meio: procurar 27 não pode devolver 127 e 272 junto.

             Busca só com números é busca de COD, e nome fica de fora: "51"
             trazia "Rosana 51 anos" e "Viviane - 51 anos" junto do COD 51. */
          const like = `%${q}%`;
          const comeca = `${q}%`;
          const soNumero = /^\d+$/.test(q);
          if (soNumero) {
            s += ' AND (pa.cod LIKE ?';
            args.push(comeca);
          } else {
            s += ' AND (pa.nome LIKE ? OR pa.apelido LIKE ? OR pa.cod LIKE ?';
            args.push(like, like, comeca);
          }
          /* Quem foi unido continua achável pelo número e pelo nome velhos: é
             assim que o Luca conhece a paciente, não pelo que sobrou da união.
             Com número, só o COD antigo — o nome antigo não tem dígito. */
          if (buscaAntiga) {
            if (soNumero) { s += ' OR pa.cods_antigos LIKE ?'; args.push(like); }
            else {
              s += ' OR pa.cods_antigos LIKE ? OR pa.nomes_antigos LIKE ?';
              args.push(like, like);
            }
          }
          s += ')';
        }
        if (status) { s += ' AND pa.status=?'; args.push(status); }
        if (objetivo) { s += ' AND pa.objetivo LIKE ?'; args.push(`%${objetivo}%`); }
        if (pais) { s += ' AND pa.pais=?'; args.push(pais); }
        if (fusoFiltro) { s += ' AND pa.fuso=?'; args.push(fusoFiltro); }
        if (plano) { s += ' AND c.codigo_plano=?'; args.push(plano); }
        s += ' ORDER BY pa.nome COLLATE NOCASE ASC LIMIT ?'; args.push(limite);
        return { s, args };
      };
      let r = null;
      for (const [colunas, antiga] of [[NOVAS + ' ' + UNIAO, true], [NOVAS, false], ['', false]]) {
        const { s, args } = montar(colunas, antiga);
        r = await talvez(() => env.DB.prepare(s).bind(...args).all(), null);
        if (r) break;
      }
      return json({ pacientes: (r && r.results) || [] });
    }

    if (rota === '/pacientes' && metodo === 'POST') {
      const b = body;
      if (!b.nome) return bad('Nome é obrigatório.');
      // fuso vem da cidade; só respeita o que foi escolhido à mão se veio preenchido
      const fuso = await talvez(() => fusoDoLugar(env, b.cidade, b.pais), null) || b.fuso || null;
      const comuns = [b.cod || null, b.nome.trim(), b.apelido || null, b.pais || 'Brasil',
        b.email || null, b.telefone || null, b.instagram || null, b.nascimento || null, b.cpf || null,
        b.profissao || null, b.endereco || null, b.objetivo || null, b.status || 'ativo',
        b.parceiro_id || null, b.indicacao || null, b.obs || null,
        b.sexo || null, b.altura_cm ? num(b.altura_cm) : null];
      let res = await talvez(() => env.DB.prepare(
        `INSERT INTO pacientes (cod,nome,apelido,pais,email,telefone,instagram,nascimento,cpf,
             profissao,endereco,objetivo,status,parceiro_id,indicacao,obs,sexo,altura_cm,cidade,fuso)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(...comuns, b.cidade || null, fuso).run(), null);
      // banco ainda sem o migrate-06: cadastra sem cidade e fuso
      if (!res) res = await env.DB.prepare(
        `INSERT INTO pacientes (cod,nome,apelido,pais,email,telefone,instagram,nascimento,cpf,
             profissao,endereco,objetivo,status,parceiro_id,indicacao,obs,sexo,altura_cm)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(...comuns).run();
      // alergia, peso inicial e início ficam à parte: o banco pode não ter as colunas
      if (b.alertas) await talvez(() => env.DB.prepare(
        'UPDATE pacientes SET alertas=? WHERE id=?')
        .bind(String(b.alertas).trim().slice(0, 1000) || null, res.meta.last_row_id).run(), null);
      if (b.peso_inicial_kg || b.inicio_em) await talvez(() => env.DB.prepare(
        'UPDATE pacientes SET peso_inicial_kg=?, inicio_em=? WHERE id=?')
        .bind(b.peso_inicial_kg ? num(b.peso_inicial_kg) : null, b.inicio_em || null,
          res.meta.last_row_id).run(), null);
      return json({ ok: true, id: res.meta.last_row_id, fuso });
    }

    /* Apagar um paciente de verdade, com tudo dele. Serve para o duplicado que
       o Unificar não resolve — cadastro de teste, erro de digitação, pessoa que
       nunca existiu. Quando é a mesma pessoa em dois cadastros, unir é melhor:
       o histórico vem junto e a busca continua achando pelo nome velho.

       Exige o nome digitado, porque não tem desfazer. */
    if (rota.startsWith('/pacientes/') && seg.length === 2 && metodo === 'DELETE') {
      const id = seg[1];
      const p = await env.DB.prepare('SELECT * FROM pacientes WHERE id=?').bind(id).first();
      if (!p) return bad('Paciente não encontrado.', 404);
      /* Era o nome completo digitado. Em cadastro dobrado o nome é o mesmo dos
         dois lados e ele apaga vários seguidos: copiar e colar o nome virava a
         parte demorada, e digitar errado o nome certo não protege ninguém.
         "DELETAR" continua sendo um ato deliberado e não se confunde. */
      const dito = String((body && body.confirmar) || '').trim().toUpperCase();
      if (dito !== 'DELETAR') {
        return bad('Para apagar, escreva DELETAR.');
      }
      const apagados = {};
      for (const tb of TABELAS_DO_PACIENTE) {
        const r = await talvez(() => env.DB.prepare(
          `DELETE FROM ${tb} WHERE paciente_id=?`).bind(id).run(), null);
        if (r && r.meta) apagados[tb] = r.meta.changes || 0;
      }
      await env.DB.prepare('DELETE FROM pacientes WHERE id=?').bind(id).run();
      return json({ ok: true, nome: p.nome, apagados });
    }

    if (rota.startsWith('/pacientes/') && seg.length === 2 && metodo === 'GET') {
      const id = seg[1];
      const p = await env.DB.prepare('SELECT * FROM pacientes WHERE id=?').bind(id).first();
      if (!p) return bad('Paciente não encontrado.', 404);
      const contratos = await env.DB.prepare(
        'SELECT * FROM contratos WHERE paciente_id=? ORDER BY id DESC').bind(id).all();
      const parcelas = await env.DB.prepare(
        'SELECT * FROM parcelas WHERE paciente_id=? ORDER BY vencimento ASC').bind(id).all();
      const pagamentos = await env.DB.prepare(
        'SELECT * FROM pagamentos WHERE paciente_id=? ORDER BY data DESC').bind(id).all();
      const consultas = await env.DB.prepare(
        'SELECT * FROM consultas WHERE paciente_id=? ORDER BY data DESC').bind(id).all();
      const anamnese = await env.DB.prepare(
        'SELECT * FROM anamneses WHERE paciente_id=? ORDER BY id DESC LIMIT 1').bind(id).first();
      const anexos = await talvez(() => env.DB.prepare(
        `SELECT id,tipo,titulo,data_ref,obs,arquivo_nome,mime,tamanho,created_at
           FROM anexos WHERE paciente_id=? ORDER BY data_ref DESC, id DESC`).bind(id).all(), null);
      return json({
        paciente: p,
        alertas: await alertasDoPaciente(env, id),
        contratos: contratos.results || [],
        parcelas: parcelas.results || [],
        pagamentos: pagamentos.results || [],
        consultas: consultas.results || [],
        anamnese: anamnese || null,
        anexos: anexos ? (anexos.results || []) : [],
        faltando: anexos ? [] : ['anexos'],
      });
    }

    if (rota.startsWith('/pacientes/') && seg.length === 2 && metodo === 'PUT') {
      const id = seg[1]; const b = body;
      const fuso = await talvez(() => fusoDoLugar(env, b.cidade, b.pais), null) || b.fuso || null;
      const comuns = [b.cod || null, b.nome, b.apelido || null, b.pais || 'Brasil',
        b.email || null, b.telefone || null, b.instagram || null, b.nascimento || null, b.cpf || null,
        b.profissao || null, b.endereco || null, b.objetivo || null, b.status || 'ativo',
        b.parceiro_id || null, b.indicacao || null, b.obs || null,
        b.sexo || null, b.altura_cm ? num(b.altura_cm) : null];
      const BASE = `UPDATE pacientes SET cod=?,nome=?,apelido=?,pais=?,email=?,telefone=?,instagram=?,
            nascimento=?,cpf=?,profissao=?,endereco=?,objetivo=?,status=?,parceiro_id=?,indicacao=?,obs=?,
            sexo=?,altura_cm=?`;
      const feito = await talvez(() => env.DB.prepare(
        `${BASE},cidade=?,fuso=?,updated_at=datetime('now') WHERE id=?`)
        .bind(...comuns, b.cidade || null, fuso, id).run(), null);
      if (!feito) await env.DB.prepare(`${BASE},updated_at=datetime('now') WHERE id=?`)
        .bind(...comuns, id).run();
      // à parte, para o cadastro continuar salvando em banco sem a migração 09
      if (b.dieta_kcal !== undefined) await talvez(() => env.DB.prepare(
        'UPDATE pacientes SET dieta_kcal=? WHERE id=?')
        .bind(b.dieta_kcal === '' || b.dieta_kcal == null ? null : num(b.dieta_kcal), id)
        .run(), null);
      if (b.alertas !== undefined) await talvez(() => env.DB.prepare(
        'UPDATE pacientes SET alertas=? WHERE id=?')
        .bind(String(b.alertas || '').trim().slice(0, 1000) || null, id).run(), null);
      if (b.peso_inicial_kg !== undefined || b.inicio_em !== undefined) {
        await talvez(() => env.DB.prepare(
          `UPDATE pacientes SET peso_inicial_kg=COALESCE(?,peso_inicial_kg),
               inicio_em=COALESCE(NULLIF(?,''),inicio_em) WHERE id=?`)
          .bind(b.peso_inicial_kg ? num(b.peso_inicial_kg) : null,
            b.inicio_em || '', id).run(), null);
      }
      return json({ ok: true, fuso });
    }

    // link de anamnese com token: usado para mandar o formulário a quem já
    // é cliente, sem criar paciente novo nem precisar casar por nome
    /* Dispensar um alerta que veio do formulário. O texto da resposta do
       paciente não é tocado: some só da faixa vermelha da ficha. `voltar`
       desfaz, para quando ele dispensa o errado. */
    if (rota.startsWith('/pacientes/') && seg[2] === 'alerta' && metodo === 'POST') {
      const id = seg[1];
      const chave = chaveAlerta(body.texto);
      if (!chave) return bad('Informe qual alerta.');
      const p = await talvez(() => env.DB.prepare(
        'SELECT alertas, alertas_ocultos FROM pacientes WHERE id=?').bind(id).first(), null);
      if (!p) return bad('Paciente não encontrado.', 404);
      let ocultos = [];
      try { ocultos = JSON.parse(p.alertas_ocultos || '[]'); } catch { ocultos = []; }
      ocultos = ocultos.filter((x) => x !== chave);
      if (!body.voltar) ocultos.push(chave);

      /* O alerta pode estar nos dois lugares: na resposta do formulário e,
         copiado pela importação, no campo que ele edita. Some dos dois. */
      let texto = String(p.alertas || '');
      if (!body.voltar) {
        texto = texto.split('\n').filter((l) => chaveAlerta(l) !== chave).join('\n').trim();
      }
      const r = await talvez(() => env.DB.prepare(
        'UPDATE pacientes SET alertas=?, alertas_ocultos=? WHERE id=?')
        .bind(texto || null, JSON.stringify(ocultos.slice(-200)), id).run(), null);
      if (!r) return bad('Falta rodar o migrate-13.sql no banco.', 409);
      return json({ ok: true, ocultos: ocultos.length });
    }

    /* Mudar só a situação. O PUT de paciente grava a ficha inteira: mandar só
       o status por ele apagaria telefone, objetivo e o resto. Serve para a
       limpeza em lote, onde ele encerra vários seguidos sem abrir ficha. */
    if (rota.startsWith('/pacientes/') && seg[2] === 'status' && metodo === 'POST') {
      const id = seg[1];
      const novo = String(body.status || '').trim().toLowerCase();
      const VALIDOS = ['ativo', 'devendo', 'encerrado', 'parceria', 'lead'];
      if (!VALIDOS.includes(novo)) return bad('Situação inválida.');
      const p = await env.DB.prepare('SELECT status FROM pacientes WHERE id=?').bind(id).first();
      if (!p) return bad('Paciente não encontrado.', 404);
      await env.DB.prepare(
        "UPDATE pacientes SET status=?, updated_at=datetime('now') WHERE id=?")
        .bind(novo, id).run();
      // devolve o anterior para o desfazer do aviso na tela
      return json({ ok: true, de: p.status, para: novo });
    }

    /* Tirar alguém de "vendeu e falta a ficha". A lista é feita de quem tem
       link de formulário aberto e nenhuma anamnese: apagar o link tira da
       lista e invalida o link pendente, que é o que ele quer dizer com "esse
       não vai responder". O cadastro e o contrato não são tocados. */
    if (rota.startsWith('/pacientes/') && seg[2] === 'dispensar-ficha' && metodo === 'POST') {
      const id = seg[1];
      const r = await talvez(() => env.DB.prepare(
        'UPDATE pacientes SET form_token=NULL WHERE id=?').bind(id).run(), null);
      if (!r) return bad('Não consegui dispensar.', 500);
      return json({ ok: true });
    }

    if (rota.startsWith('/pacientes/') && seg[2] === 'anamnese-link' && metodo === 'POST') {
      const p = await env.DB.prepare('SELECT id, form_token FROM pacientes WHERE id=?').bind(seg[1]).first();
      if (!p) return bad('Paciente não encontrado.', 404);
      const token = p.form_token || novoToken();
      if (!p.form_token) await env.DB.prepare(
        'UPDATE pacientes SET form_token=? WHERE id=?').bind(token, p.id).run();
      const base = await baseFormulario(env, url);
      return json({ ok: true, token, caminho: '/form?t=' + token, link: `${base}/?t=${token}` });
    }

    /* Havia aqui uma segunda rota de apagar paciente, mais antiga, que nunca
       era alcançada (a de cima responde primeiro) e que deixava anamnese,
       anexos e compromissos órfãos no banco. Removida. */

    // ==========================================================
    // ANEXOS — planos de dieta e outros arquivos do paciente
    // Arquivo no R2 (binding "ARQUIVOS"), ficha no D1.
    // ==========================================================
    const TIPOS_ANEXO = ['dieta', 'treino', 'exame', 'foto', 'outro'];
    const LIMITE_MB = 25;

    if (rota === '/anexos' && metodo === 'POST') {
      if (!env.ARQUIVOS)
        return bad('Armazenamento de arquivos não conectado (binding R2 "ARQUIVOS").', 500);
      const fd = await request.formData();
      const arquivo = fd.get('arquivo');
      const pacienteId = Number(fd.get('paciente_id'));
      if (!pacienteId) return bad('Informe o paciente.');
      if (!arquivo || typeof arquivo === 'string' || !arquivo.name)
        return bad('Escolha um arquivo.');
      if (arquivo.size > LIMITE_MB * 1024 * 1024)
        return bad(`Arquivo acima de ${LIMITE_MB} MB.`);

      const tipo = TIPOS_ANEXO.includes(fd.get('tipo')) ? fd.get('tipo') : 'dieta';
      const limpo = String(arquivo.name).replace(/[^\w.\-]+/g, '_').slice(-80);
      const chave = `pacientes/${pacienteId}/${crypto.randomUUID()}-${limpo}`;

      await env.ARQUIVOS.put(chave, arquivo.stream(), {
        httpMetadata: { contentType: arquivo.type || 'application/octet-stream' },
      });

      const r = await env.DB.prepare(
        `INSERT INTO anexos (paciente_id,tipo,titulo,data_ref,obs,arquivo_nome,chave,mime,tamanho)
         VALUES (?,?,?,?,?,?,?,?,?)`
      ).bind(pacienteId, tipo, (fd.get('titulo') || '').trim() || null,
        (fd.get('data_ref') || '') || hoje(), (fd.get('obs') || '').trim() || null,
        arquivo.name, chave, arquivo.type || null, arquivo.size).run();
      return json({ ok: true, id: r.meta.last_row_id });
    }

    if (rota === '/anexos' && metodo === 'GET') {
      const pid = url.searchParams.get('paciente_id');
      if (!pid) return bad('Informe o paciente.');
      const r = await env.DB.prepare(
        `SELECT id,paciente_id,tipo,titulo,data_ref,obs,arquivo_nome,mime,tamanho,created_at
           FROM anexos WHERE paciente_id=?
          ORDER BY data_ref DESC, id DESC`).bind(pid).all();
      return json({ anexos: r.results || [] });
    }

    if (rota.startsWith('/anexos/') && seg.length === 3 && seg[2] === 'arquivo' && metodo === 'GET') {
      if (!env.ARQUIVOS) return bad('Armazenamento não conectado.', 500);
      const a = await env.DB.prepare('SELECT * FROM anexos WHERE id=?').bind(seg[1]).first();
      if (!a) return bad('Anexo não encontrado.', 404);
      const obj = await env.ARQUIVOS.get(a.chave);
      if (!obj) return bad('Arquivo não está mais no armazenamento.', 404);
      return new Response(obj.body, {
        headers: {
          'content-type': a.mime || 'application/octet-stream',
          'content-disposition': `inline; filename="${encodeURIComponent(a.arquivo_nome)}"`,
          'cache-control': 'private, no-store',
        },
      });
    }

    if (rota.startsWith('/anexos/') && seg.length === 2 && metodo === 'PUT') {
      const b = body;
      await env.DB.prepare(
        'UPDATE anexos SET tipo=?, titulo=?, data_ref=?, obs=? WHERE id=?')
        .bind(TIPOS_ANEXO.includes(b.tipo) ? b.tipo : 'dieta', b.titulo || null,
          b.data_ref || null, b.obs || null, seg[1]).run();
      return json({ ok: true });
    }

    if (rota.startsWith('/anexos/') && seg.length === 2 && metodo === 'DELETE') {
      const a = await env.DB.prepare('SELECT * FROM anexos WHERE id=?').bind(seg[1]).first();
      if (a && env.ARQUIVOS) { try { await env.ARQUIVOS.delete(a.chave); } catch { /* segue */ } }
      await env.DB.prepare('DELETE FROM anexos WHERE id=?').bind(seg[1]).run();
      return json({ ok: true });
    }

    // ==========================================================
    // CONSULTAS (a ficha do caderno)
    // ==========================================================
    // Refeições deixaram de ser 6 colunas fixas: viram uma lista com nome,
    // horário e texto. As colunas antigas continuam preenchidas para as
    // fichas velhas (e para a impressão) não perderem nada.
    const FIXAS_REF = { 'café da manhã': 'cafe', 'lanche (manhã)': 'lanche_manha',
      'almoço': 'almoco', 'lanche (tarde)': 'lanche_tarde', 'jantar': 'jantar', 'ceia': 'ceia' };
    /* A ficha é uma lista só, na ordem em que o Luca arrastou: treino e
       refeição no mesmo lugar, cada um com hora. O treino continua indo também
       para a coluna `treino`, que é o que impressões e fichas antigas leem. */
    function refeicoesDoCorpo(b) {
      const lista = Array.isArray(b.refeicoes) ? b.refeicoes
        .map((r) => ({
          tipo: r.tipo === 'treino' ? 'treino' : 'refeicao',
          nome: String(r.nome || '').trim(),
          hora: String(r.hora || '').trim().slice(0, 5),
          texto: String(r.texto == null ? '' : r.texto),
          // marcado como já atualizado no WebDiet
          feito: r.feito ? 1 : 0,
        }))
        .filter((r) => r.nome) : null;
      const col = { cafe: null, lanche_manha: null, almoco: null, lanche_tarde: null, jantar: null, ceia: null };
      let treino = b.treino == null ? null : String(b.treino);
      if (lista) {
        lista.forEach((r) => {
          if (r.tipo === 'treino') return;
          const k = FIXAS_REF[r.nome.toLowerCase()];
          if (k && !col[k]) col[k] = r.texto || null;
        });
        const treinos = lista.filter((r) => r.tipo === 'treino' && r.texto.trim());
        if (treinos.length) {
          treino = treinos.map((r) => (r.hora ? `${r.hora} — ${r.texto}` : r.texto)).join('\n\n');
        } else if (lista.some((r) => r.tipo === 'treino')) {
          treino = null;        // ele apagou o texto do treino: a coluna segue junto
        }
      } else {
        Object.keys(col).forEach((k) => { col[k] = b[k] || null; });
      }
      return { json: lista ? JSON.stringify(lista) : null, col, treino };
    }

    if (rota === '/consultas' && metodo === 'POST') {
      const b = body;
      if (!b.paciente_id) return bad('Informe o paciente.');
      let kg = b.peso_kg === '' || b.peso_kg == null ? null : num(b.peso_kg);
      let lbs = b.peso_lbs === '' || b.peso_lbs == null ? null : num(b.peso_lbs);
      if (kg && !lbs) lbs = Math.round(kg * 2.20462 * 10) / 10;
      if (lbs && !kg) kg = Math.round((lbs / 2.20462) * 10) / 10;
      const { json: refJson, col, treino } = refeicoesDoCorpo(b);
      const dieta = b.dieta_kcal === '' || b.dieta_kcal == null ? null : num(b.dieta_kcal);
      const res = await env.DB.prepare(
        `INSERT INTO consultas (paciente_id,data,peso_kg,peso_lbs,treino,cafe,lanche_manha,
             almoco,lanche_tarde,jantar,ceia,observacoes,refeicoes,objetivo,tmb,get_kcal,
             fator_atividade,dieta_kcal)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(b.paciente_id, b.data || hoje(), kg, lbs, treino || null, col.cafe,
        col.lanche_manha, col.almoco, col.lanche_tarde, col.jantar,
        col.ceia, b.observacoes || null, refJson, b.objetivo || null,
        b.tmb ? num(b.tmb) : null, b.get_kcal ? num(b.get_kcal) : null,
        b.fator_atividade ? num(b.fator_atividade) : null, dieta).run();
      // o objetivo escolhido na consulta passa a ser o objetivo do paciente
      if (b.objetivo) await env.DB.prepare(
        "UPDATE pacientes SET objetivo=?, updated_at=datetime('now') WHERE id=?")
        .bind(b.objetivo, b.paciente_id).run();
      // a altura medida na consulta corrige o cadastro: é onde ele mede de fato
      if (b.altura_cm != null && b.altura_cm !== '' && num(b.altura_cm) > 0 && b.paciente_id) {
        await env.DB.prepare(
          "UPDATE pacientes SET altura_cm=?, updated_at=datetime('now') WHERE id=?")
          .bind(num(b.altura_cm), b.paciente_id).run();
      }
      /* A dieta de agora fica também no cadastro, para a ficha do paciente
         mostrar sem ter de abrir a última consulta. Campo em branco apaga: é
         como ele diz "esse paciente não está com dieta prescrita". */
      if (b.dieta_kcal !== undefined && b.paciente_id) {
        await env.DB.prepare(
          "UPDATE pacientes SET dieta_kcal=?, updated_at=datetime('now') WHERE id=?")
          .bind(dieta, b.paciente_id).run();
      }
      return json({ ok: true, id: res.meta.last_row_id });
    }

    if (rota.startsWith('/consultas/') && metodo === 'PUT') {
      const id = seg[1]; const b = body;
      let kg = b.peso_kg === '' || b.peso_kg == null ? null : num(b.peso_kg);
      let lbs = b.peso_lbs === '' || b.peso_lbs == null ? null : num(b.peso_lbs);
      if (kg && !lbs) lbs = Math.round(kg * 2.20462 * 10) / 10;
      if (lbs && !kg) kg = Math.round((lbs / 2.20462) * 10) / 10;
      const { json: refJson, col, treino } = refeicoesDoCorpo(b);
      const dieta = b.dieta_kcal === '' || b.dieta_kcal == null ? null : num(b.dieta_kcal);
      await env.DB.prepare(
        `UPDATE consultas SET data=?,peso_kg=?,peso_lbs=?,treino=?,cafe=?,lanche_manha=?,almoco=?,
            lanche_tarde=?,jantar=?,ceia=?,observacoes=?,refeicoes=?,objetivo=?,tmb=?,get_kcal=?,
            fator_atividade=?,dieta_kcal=?,updated_at=datetime('now') WHERE id=?`
      ).bind(b.data, kg, lbs, treino || null, col.cafe, col.lanche_manha,
        col.almoco, col.lanche_tarde, col.jantar, col.ceia,
        b.observacoes || null, refJson, b.objetivo || null,
        b.tmb ? num(b.tmb) : null, b.get_kcal ? num(b.get_kcal) : null,
        b.fator_atividade ? num(b.fator_atividade) : null, dieta, id).run();
      if (b.objetivo && b.paciente_id) await env.DB.prepare(
        "UPDATE pacientes SET objetivo=?, updated_at=datetime('now') WHERE id=?")
        .bind(b.objetivo, b.paciente_id).run();
      // a altura medida na consulta corrige o cadastro: é onde ele mede de fato
      if (b.altura_cm != null && b.altura_cm !== '' && num(b.altura_cm) > 0 && b.paciente_id) {
        await env.DB.prepare(
          "UPDATE pacientes SET altura_cm=?, updated_at=datetime('now') WHERE id=?")
          .bind(num(b.altura_cm), b.paciente_id).run();
      }
      /* A dieta de agora fica também no cadastro, para a ficha do paciente
         mostrar sem ter de abrir a última consulta. Campo em branco apaga: é
         como ele diz "esse paciente não está com dieta prescrita". */
      if (b.dieta_kcal !== undefined && b.paciente_id) {
        await env.DB.prepare(
          "UPDATE pacientes SET dieta_kcal=?, updated_at=datetime('now') WHERE id=?")
          .bind(dieta, b.paciente_id).run();
      }
      return json({ ok: true });
    }

    if (rota.startsWith('/consultas/') && metodo === 'DELETE') {
      await env.DB.prepare('DELETE FROM consultas WHERE id=?').bind(seg[1]).run();
      return json({ ok: true });
    }

    // ==========================================================
    // CONTRATOS
    // ==========================================================
    if (rota === '/contratos' && metodo === 'POST') {
      const b = body;
      if (!b.paciente_id) return bad('Informe o paciente.');
      const plano = b.plano_id
        ? await env.DB.prepare('SELECT * FROM planos WHERE id=?').bind(b.plano_id).first()
        : null;
      const ini = b.data_inicial || hoje();
      const fim = b.data_final || (plano ? addDias(ini, plano.dias) : addDias(ini, 30));
      const moeda = b.moeda || MOEDA_POR_FORMA[(b.forma || '').toLowerCase()] || 'BRL';
      const valor = b.valor_cobrado != null && b.valor_cobrado !== ''
        ? num(b.valor_cobrado)
        : (plano ? (moeda === 'USD' ? plano.preco_usd : plano.preco_brl) : 0);

      const res = await env.DB.prepare(
        `INSERT INTO contratos (paciente_id,plano_id,codigo_plano,data_inicial,data_final,
            valor_cobrado,moeda,forma,qtd_parcelas,status,obs)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(b.paciente_id, b.plano_id || null, plano ? plano.codigo : (b.codigo_plano || null),
        ini, fim, valor, moeda, b.forma || null, Number(b.qtd_parcelas || 1),
        b.status || 'ativo', b.obs || null).run();
      // desconto fica à parte: banco sem o migrate-11 continua cadastrando
      if (b.desconto) await talvez(() => env.DB.prepare(
        'UPDATE contratos SET desconto=? WHERE id=?')
        .bind(num(b.desconto), res.meta.last_row_id).run(), null);

      const contrato = await env.DB.prepare('SELECT * FROM contratos WHERE id=?')
        .bind(res.meta.last_row_id).first();
      await gerarParcelas(env, contrato);

      /* Lançar histórico: o contrato que já foi pago inteiro entra pago de uma
         vez, em vez de abrir o contrato, abrir cada parcela e registrar o
         recebimento uma por uma. `pago_em` diz o dia; sem ele, cada parcela
         entra paga no próprio vencimento, que é o que mantém o faturamento do
         mês certo quando o contrato foi parcelado. */
      let pagas = 0;
      if (b.ja_pago) {
        const r = await env.DB.prepare(
          'SELECT * FROM parcelas WHERE contrato_id=? ORDER BY numero').bind(contrato.id).all();
        for (const x of (r.results || [])) {
          const quando = b.pago_em || x.vencimento || ini;
          const cot = x.moeda === 'BRL' ? 1 : await cotacaoDoDia(env, x.moeda, quando);
          // sem cotação daquele dia o valor em real sairia 1:1 e sujaria o painel
          if (x.moeda !== 'BRL' && !(cot > 0)) continue;
          const brl = Math.round(Number(x.valor) * (x.moeda === 'BRL' ? 1 : cot) * 100) / 100;
          await env.DB.prepare(
            `INSERT INTO pagamentos (parcela_id,paciente_id,data,valor,moeda,cotacao,valor_brl,forma,obs)
             VALUES (?,?,?,?,?,?,?,?,?)`
          ).bind(x.id, b.paciente_id, quando, x.valor, x.moeda, cot || 1, brl,
            contrato.forma || null, 'lançado junto com o contrato').run();
          await env.DB.prepare("UPDATE parcelas SET pago=?,status='paga' WHERE id=?")
            .bind(x.valor, x.id).run();
          pagas += 1;
        }
      }
      return json({ ok: true, id: contrato.id, parcelas_pagas: pagas });
    }

    if (rota.startsWith('/contratos/') && metodo === 'PUT') {
      const id = seg[1]; const b = body;
      await env.DB.prepare(
        `UPDATE contratos SET plano_id=?,codigo_plano=?,data_inicial=?,data_final=?,valor_cobrado=?,
            moeda=?,forma=?,qtd_parcelas=?,status=?,obs=? WHERE id=?`
      ).bind(b.plano_id || null, b.codigo_plano || null, b.data_inicial, b.data_final,
        num(b.valor_cobrado), b.moeda || 'BRL', b.forma || null, Number(b.qtd_parcelas || 1),
        b.status || 'ativo', b.obs || null, id).run();
      if (b.regerar_parcelas) {
        const c = await env.DB.prepare('SELECT * FROM contratos WHERE id=?').bind(id).first();
        await gerarParcelas(env, c);
      }
      return json({ ok: true });
    }

    if (rota.startsWith('/contratos/') && metodo === 'DELETE') {
      const id = seg[1];
      // os recebimentos ficavam órfãos e continuavam contando no faturamento
      const pcs = await env.DB.prepare('SELECT id FROM parcelas WHERE contrato_id=?')
        .bind(id).all();
      for (const x of (pcs.results || [])) {
        await talvez(() => env.DB.prepare('DELETE FROM pagamentos WHERE parcela_id=?')
          .bind(x.id).run(), null);
      }
      await env.DB.batch([
        env.DB.prepare('DELETE FROM parcelas WHERE contrato_id=?').bind(id),
        env.DB.prepare('DELETE FROM contratos WHERE id=?').bind(id),
      ]);
      return json({ ok: true, parcelas: (pcs.results || []).length });
    }

    /* ---------- editar e apagar parcela ----------
       O paciente troca de plano antes de pagar, ou desiste. A parcela já estava
       lançada e não havia como mexer: sobrava apagar o contrato inteiro e
       refazer, perdendo o histórico. */
    if (rota.startsWith('/parcelas/') && seg.length === 2 && metodo === 'PUT') {
      const id = seg[1]; const b = body;
      const x = await env.DB.prepare('SELECT * FROM parcelas WHERE id=?').bind(id).first();
      if (!x) return bad('Parcela não encontrada.', 404);
      const valor = b.valor != null && b.valor !== '' ? num(b.valor) : Number(x.valor);
      if (!(valor > 0)) return bad('O valor da parcela tem de ser maior que zero.');
      await env.DB.prepare(
        'UPDATE parcelas SET valor=?, vencimento=?, moeda=? WHERE id=?')
        .bind(valor, b.vencimento || x.vencimento, b.moeda || x.moeda, id).run();
      // mudou o valor devido: a situação (aberta/parcial/paga) tem de refazer
      await refazerParcela(id);
      const nova = await env.DB.prepare('SELECT * FROM parcelas WHERE id=?').bind(id).first();
      return json({ ok: true, parcela: nova });
    }

    if (rota.startsWith('/parcelas/') && seg.length === 2 && metodo === 'DELETE') {
      const id = seg[1];
      const x = await env.DB.prepare('SELECT * FROM parcelas WHERE id=?').bind(id).first();
      if (!x) return bad('Parcela não encontrada.', 404);
      const pg = await env.DB.prepare(
        'SELECT COUNT(*) n FROM pagamentos WHERE parcela_id=?').bind(id).first();
      /* Apagar parcela com recebimento lançado some com dinheiro do painel sem
         aviso. Exige dizer que é isso mesmo. */
      if (Number(pg && pg.n) > 0 && !body.apagar_pagamentos) {
        return bad(`Esta parcela tem ${pg.n} recebimento${
          Number(pg.n) === 1 ? '' : 's'} lançado${Number(pg.n) === 1 ? '' : 's'}.`, 409);
      }
      await talvez(() => env.DB.prepare('DELETE FROM pagamentos WHERE parcela_id=?')
        .bind(id).run(), null);
      await env.DB.prepare('DELETE FROM parcelas WHERE id=?').bind(id).run();
      // o total de parcelas do contrato muda: renumera o que sobrou
      const resto = await env.DB.prepare(
        'SELECT id FROM parcelas WHERE contrato_id=? ORDER BY vencimento, id')
        .bind(x.contrato_id).all();
      const n = (resto.results || []).length;
      let i = 0;
      for (const r of (resto.results || [])) {
        i += 1;
        await env.DB.prepare('UPDATE parcelas SET numero=?, total=? WHERE id=?')
          .bind(i, n, r.id).run();
      }
      await talvez(() => env.DB.prepare('UPDATE contratos SET qtd_parcelas=? WHERE id=?')
        .bind(Math.max(1, n), x.contrato_id).run(), null);
      return json({ ok: true, restantes: n });
    }

    // ==========================================================
    // COBRANÇAS / PAGAMENTOS
    // ==========================================================
    if (rota === '/cobrancas' && metodo === 'GET') {
      const filtro = url.searchParams.get('filtro') || 'abertas';
      const h = hoje();
      let sql = `SELECT p.*, pa.nome,pa.apelido,pa.cod,pa.telefone,pa.pais
                   FROM parcelas p
                   JOIN pacientes pa ON pa.id=p.paciente_id
                   JOIN contratos c  ON c.id=p.contrato_id
                  WHERE 1=1`;
      const args = [];
      if (filtro !== 'pagas') sql += " AND c.status='ativo' AND pa.status NOT IN ('encerrado','parceria')";
      if (filtro === 'abertas') sql += " AND p.status IN ('aberta','parcial')";
      if (filtro === 'atrasadas') { sql += " AND p.status IN ('aberta','parcial') AND p.vencimento < ?"; args.push(h); }
      if (filtro === 'pagas') sql += " AND p.status='paga'";
      sql += ' ORDER BY p.vencimento ASC LIMIT 500';
      const r = await env.DB.prepare(sql).bind(...args).all();
      return json({ cobrancas: (r.results || []).map((x) => ({ ...x, dias: diffDias(x.vencimento, h) })) });
    }

    if (rota === '/cotacao' && metodo === 'GET') {
      const moeda = url.searchParams.get('moeda') || 'USD';
      // vivo=1 vai na fonte buscar a cotação de agora; sem ele, usa a do dia pedido
      if (url.searchParams.get('vivo') === '1') return json(await cotacaoAgora(env, moeda));
      const dia = url.searchParams.get('dia') || hoje();
      const taxa = await cotacaoDoDia(env, moeda, dia);
      return json({ moeda, dia, taxa, ao_vivo: false });
    }

    /* Recalcula a parcela a partir dos pagamentos que sobraram nela, em vez de
       somar e subtrair em cima do que já estava gravado. Editar e apagar
       pagamento mexe no meio da conta, e corrigir por diferença acumula erro
       de centavo até a parcela mentir sobre estar quitada.

       O desconto conta para quitar mas não entra como recebido: faturamento é
       o que entrou, e a diferença é desconto do app, não dinheiro. */
    async function refazerParcela(parcelaId) {
      if (!parcelaId) return;
      const p = await env.DB.prepare('SELECT * FROM parcelas WHERE id=?').bind(parcelaId).first();
      if (!p) return;
      const r = await env.DB.prepare(
        'SELECT valor, desconto FROM pagamentos WHERE parcela_id=?').bind(parcelaId).all();
      let pago = 0, abatido = 0;
      for (const x of (r.results || [])) {
        pago += Number(x.valor || 0);
        abatido += Number(x.desconto || 0);
      }
      pago = Math.round(pago * 100) / 100;
      const cobre = pago + Math.round(abatido * 100) / 100;
      const status = pago <= 0 && cobre <= 0 ? 'aberta'
        : cobre + 0.009 >= Number(p.valor) ? 'paga' : 'parcial';
      await env.DB.prepare('UPDATE parcelas SET pago=?,status=? WHERE id=?')
        .bind(pago, status, parcelaId).run();
    }

    if (rota.startsWith('/pagamentos/') && metodo === 'PUT') {
      const id = seg[1];
      const pg = await env.DB.prepare('SELECT * FROM pagamentos WHERE id=?').bind(id).first();
      if (!pg) return bad('Pagamento não encontrado.', 404);
      const b = body;
      const data = b.data || pg.data;
      const moeda = b.moeda || pg.moeda || 'BRL';
      const valor = b.valor != null && b.valor !== '' ? num(b.valor) : Number(pg.valor);
      const cotacao = b.cotacao != null && b.cotacao !== ''
        ? num(b.cotacao)
        : (moeda === (pg.moeda || 'BRL') ? Number(pg.cotacao || 1)
          : await cotacaoDoDia(env, moeda, data));
      if (moeda !== 'BRL' && !(cotacao > 0)) {
        return bad(`Não consegui a cotação de ${moeda} em ${data}. Informe a cotação usada.`);
      }
      const desconto = b.desconto != null && b.desconto !== '' ? num(b.desconto) : null;
      const valorBrl = Math.round(valor * (moeda === 'BRL' ? 1 : cotacao) * 100) / 100;

      await talvez(() => env.DB.prepare(
        `UPDATE pagamentos SET data=?,valor=?,moeda=?,cotacao=?,valor_brl=?,forma=?,obs=?,desconto=?
          WHERE id=?`)
        .bind(data, valor, moeda, cotacao || 1, valorBrl,
          b.forma != null ? b.forma : pg.forma, b.obs != null ? b.obs : pg.obs,
          desconto, id).run(), null)
        || await env.DB.prepare(
          `UPDATE pagamentos SET data=?,valor=?,moeda=?,cotacao=?,valor_brl=?,forma=?,obs=?
            WHERE id=?`)
          .bind(data, valor, moeda, cotacao || 1, valorBrl,
            b.forma != null ? b.forma : pg.forma, b.obs != null ? b.obs : pg.obs, id).run();

      await refazerParcela(pg.parcela_id);
      return json({ ok: true, cotacao: cotacao || 1, valor_brl: valorBrl });
    }

    /* Zerar o financeiro para o Luca lançar tudo na mão. Apaga só dinheiro —
       contratos, parcelas e pagamentos. Paciente, consulta, anamnese, plano e
       agenda ficam: o histórico clínico não tem nada a ver com o acerto de
       caixa, e refazer aquilo seria perda de verdade.

       Pede a palavra digitada no corpo porque não tem desfazer: o backup é
       baixado antes, pela tela de Configurações. */
    if (rota === '/financeiro/zerar' && metodo === 'POST') {
      if (String(body && body.confirmar).trim().toUpperCase() !== 'ZERAR') {
        return bad('Para zerar, mande a palavra ZERAR no campo de confirmação.');
      }
      const conta = async (t) => {
        const r = await talvez(() => env.DB.prepare(`SELECT COUNT(*) n FROM ${t}`).first(), null);
        return r ? Number(r.n || 0) : 0;
      };
      const antes = {
        contratos: await conta('contratos'),
        parcelas: await conta('parcelas'),
        pagamentos: await conta('pagamentos'),
      };
      // ordem de filho para pai: pagamento aponta parcela, parcela aponta contrato
      await env.DB.prepare('DELETE FROM pagamentos').run();
      await env.DB.prepare('DELETE FROM parcelas').run();
      await env.DB.prepare('DELETE FROM contratos').run();
      return json({ ok: true, apagados: antes });
    }

    if (rota === '/pagamentos' && metodo === 'POST') {
      const b = body;
      if (!b.paciente_id || !b.valor) return bad('Informe paciente e valor.');
      const data = b.data || hoje();
      const moeda = b.moeda || 'BRL';
      const cotacao = b.cotacao != null && b.cotacao !== ''
        ? num(b.cotacao) : await cotacaoDoDia(env, moeda, data);
      // sem cotação, converter por 1 registraria US$ 250 como R$ 250: é melhor
      // recusar e pedir a taxa do que gravar faturamento errado
      if (moeda !== 'BRL' && !(cotacao > 0)) {
        return bad(`Não consegui a cotação de ${moeda} em ${data}. Informe a cotação usada.`);
      }
      const valor = num(b.valor);
      const valorBrl = Math.round(valor * (moeda === 'BRL' ? 1 : cotacao) * 100) / 100;

      // desconto do app: abate a parcela sem entrar como dinheiro recebido
      const desconto = b.desconto != null && b.desconto !== '' ? num(b.desconto) : null;

      await talvez(() => env.DB.prepare(
        `INSERT INTO pagamentos (parcela_id,paciente_id,data,valor,moeda,cotacao,valor_brl,forma,obs,desconto)
         VALUES (?,?,?,?,?,?,?,?,?,?)`
      ).bind(b.parcela_id || null, b.paciente_id, data, valor, moeda, cotacao || 1,
        valorBrl, b.forma || null, b.obs || null, desconto).run(), null)
        || await env.DB.prepare(
          `INSERT INTO pagamentos (parcela_id,paciente_id,data,valor,moeda,cotacao,valor_brl,forma,obs)
           VALUES (?,?,?,?,?,?,?,?,?)`
        ).bind(b.parcela_id || null, b.paciente_id, data, valor, moeda, cotacao || 1,
          valorBrl, b.forma || null, b.obs || null).run();

      await refazerParcela(b.parcela_id);
      return json({ ok: true, cotacao: cotacao || 1, valor_brl: valorBrl });
    }

    if (rota.startsWith('/pagamentos/') && metodo === 'DELETE') {
      const id = seg[1];
      const pg = await env.DB.prepare('SELECT * FROM pagamentos WHERE id=?').bind(id).first();
      await env.DB.prepare('DELETE FROM pagamentos WHERE id=?').bind(id).run();
      if (pg) await refazerParcela(pg.parcela_id);
      return json({ ok: true });
    }

    // ==========================================================
    // AGENDA
    // ==========================================================
    if (rota === '/compromissos' && metodo === 'GET') {
      const de = url.searchParams.get('de') || addDias(hoje(), -30);
      const ate = url.searchParams.get('ate') || addDias(hoje(), 90);
      const r = await env.DB.prepare(
        `SELECT c.*, pa.nome paciente_nome, pa.apelido paciente_apelido, pa.cod paciente_cod,
                pa.instagram paciente_instagram, pa.telefone paciente_telefone,
                pa.cidade paciente_cidade, pa.fuso paciente_fuso, pa.pais paciente_pais
           FROM compromissos c LEFT JOIN pacientes pa ON pa.id=c.paciente_id
          WHERE substr(c.inicio,1,10) BETWEEN ? AND ? ORDER BY c.inicio ASC`).bind(de, ate).all();
      return json({ compromissos: r.results || [] });
    }
    if (rota === '/compromissos' && metodo === 'POST') {
      const b = body;
      if (!b.titulo || !b.inicio) return bad('Informe título e data/hora.');
      const res = await env.DB.prepare(
        `INSERT INTO compromissos (titulo,tipo,paciente_id,inicio,fim,dia_todo,local,obs,status)
         VALUES (?,?,?,?,?,?,?,?,?)`
      ).bind(b.titulo, b.tipo || 'consulta', b.paciente_id || null, b.inicio, b.fim || null,
        b.dia_todo ? 1 : 0, b.local || null, b.obs || null, b.status || 'marcado').run();
      return json({ ok: true, id: res.meta.last_row_id });
    }
    if (rota.startsWith('/compromissos/') && metodo === 'PUT') {
      const b = body;
      await env.DB.prepare(
        `UPDATE compromissos SET titulo=?,tipo=?,paciente_id=?,inicio=?,fim=?,dia_todo=?,local=?,obs=?,status=?
         WHERE id=?`
      ).bind(b.titulo, b.tipo || 'consulta', b.paciente_id || null, b.inicio, b.fim || null,
        b.dia_todo ? 1 : 0, b.local || null, b.obs || null, b.status || 'marcado', seg[1]).run();
      return json({ ok: true });
    }
    if (rota.startsWith('/compromissos/') && metodo === 'DELETE') {
      await env.DB.prepare('DELETE FROM compromissos WHERE id=?').bind(seg[1]).run();
      return json({ ok: true });
    }

    // ==========================================================
    // FINANCEIRO (painel)
    // ==========================================================
    /* Quem compõe cada número da tela. O card mostra o total; isso aqui
       mostra as pessoas por trás dele, que é o que ele precisa para agir. */
    if (rota === '/detalhe' && metodo === 'GET') {
      const h = hoje();
      const card = url.searchParams.get('card') || '';
      const de = (url.searchParams.get('de') || h.slice(0, 8) + '01').slice(0, 10);
      const ate = (url.searchParams.get('ate') || h).slice(0, 10);
      const COMO = { // só o que de fato está em aberto e vale cobrar
        abertas: `p.status IN ('aberta','parcial') AND c.status='ativo'
                  AND pa.status NOT IN ('encerrado','parceria')` };
      let r, titulo = '', nota = '';

      if (card === 'recebido') {
        titulo = 'Quem pagou no período';
        nota = `${dataBR_(de)} a ${dataBR_(ate)} · em reais convertidos`;
        r = await env.DB.prepare(
          `SELECT pa.id paciente_id, pa.nome, pa.apelido, pa.cod,
                  COUNT(*) qtd, SUM(pg.valor_brl) valor, 'BRL' moeda,
                  MAX(pg.data) quando,
                  GROUP_CONCAT(DISTINCT pg.moeda) moedas
             FROM pagamentos pg JOIN pacientes pa ON pa.id=pg.paciente_id
            WHERE pg.data BETWEEN ? AND ?
            GROUP BY pa.id ORDER BY valor DESC LIMIT 300`).bind(de, ate).all();

      } else if (card === 'entradas') {
        titulo = 'Cada entrada do período';
        nota = `${dataBR_(de)} a ${dataBR_(ate)}`;
        r = await env.DB.prepare(
          `SELECT pa.id paciente_id, pa.nome, pa.apelido, pa.cod,
                  pg.id pagamento_id, pg.valor, pg.moeda, pg.data quando, pg.forma detalhe
             FROM pagamentos pg JOIN pacientes pa ON pa.id=pg.paciente_id
            WHERE pg.data BETWEEN ? AND ?
            ORDER BY pg.data DESC, pg.id DESC LIMIT 300`).bind(de, ate).all();

      } else if (card === 'a_receber' || card === 'vencido') {
        const soVencido = card === 'vencido';
        titulo = soVencido ? 'Quem está com parcela vencida' : 'Parcelas em aberto';
        nota = soVencido ? 'passou da data e não foi pago' : 'foto de agora, independe do período';
        r = await env.DB.prepare(
          `SELECT pa.id paciente_id, pa.nome, pa.apelido, pa.cod, pa.telefone,
                  p.id parcela_id, (p.valor - p.pago) valor, p.moeda,
                  p.vencimento quando, p.numero || '/' || p.total detalhe
             FROM parcelas p
             JOIN contratos c  ON c.id=p.contrato_id
             JOIN pacientes pa ON pa.id=p.paciente_id
            WHERE ${COMO.abertas} ${soVencido ? 'AND p.vencimento < ?' : ''}
            ORDER BY p.vencimento ASC LIMIT 300`).bind(...(soVencido ? [h] : [])).all();

      } else if (card === 'ativos') {
        titulo = 'Pacientes ativos';
        r = await env.DB.prepare(
          `SELECT pa.id paciente_id, pa.nome, pa.apelido, pa.cod, pa.objetivo detalhe,
                  (SELECT MAX(data) FROM consultas WHERE paciente_id=pa.id) quando
             FROM pacientes pa WHERE pa.status='ativo'
            ORDER BY pa.nome ASC LIMIT 500`).all();

      } else if (card === 'renovacao') {
        titulo = 'Planos terminando em 30 dias';
        r = await env.DB.prepare(
          `SELECT pa.id paciente_id, pa.nome, pa.apelido, pa.cod,
                  c.data_final quando, c.codigo_plano detalhe,
                  c.valor_cobrado valor, c.moeda
             FROM contratos c JOIN pacientes pa ON pa.id=c.paciente_id
            WHERE c.status='ativo' AND c.data_final BETWEEN ? AND ?
            ORDER BY c.data_final ASC LIMIT 300`).bind(h, addDias(h, 30)).all();

      } else if (card === 'fechamento') {
        titulo = 'Calls decididas no mês';
        nota = 'fechou ou perdeu — é o que entra na taxa';
        r = await env.DB.prepare(
          `SELECT pa.id paciente_id, pa.nome, pa.apelido, pa.cod,
                  n.valor_previsto valor, n.moeda, n.etapa detalhe,
                  n.fechado_em quando
             FROM negociacoes n JOIN pacientes pa ON pa.id=n.paciente_id
            WHERE n.tipo='novo' AND n.etapa IN ('fechou','perdido')
              AND substr(n.fechado_em,1,7)=?
            ORDER BY n.fechado_em DESC LIMIT 300`).bind(h.slice(0, 7)).all();

      } else {
        return json({ error: 'Card desconhecido.' }, 400);
      }

      return json({ card, titulo, nota, linhas: r.results || [] });
    }

    /* ---------- faturamento ano a ano, mês a mês ----------
       O painel responde "quanto entrou neste período". Falta a pergunta de
       trás: dezembro deste ano contra dezembro do ano passado, e como está o
       ano contra o anterior. Uma linha por ano, uma coluna por mês. */
    if (rota === '/financeiro/anual' && metodo === 'GET') {
      const r = await env.DB.prepare(
        `SELECT substr(data,1,4) ano, substr(data,6,2) mes,
                COALESCE(SUM(valor_brl),0) total, COUNT(*) qtd,
                COUNT(DISTINCT paciente_id) pessoas
           FROM pagamentos
          WHERE data IS NOT NULL AND length(data)>=7
          GROUP BY ano, mes ORDER BY ano, mes`).all();

      const anos = new Map();
      for (const x of (r.results || [])) {
        if (!anos.has(x.ano)) {
          anos.set(x.ano, { ano: x.ano, meses: Array(12).fill(null), total: 0, qtd: 0 });
        }
        const a = anos.get(x.ano);
        const i = Number(x.mes) - 1;
        if (i < 0 || i > 11) continue;
        a.meses[i] = { total: Number(x.total) || 0, qtd: Number(x.qtd) || 0,
          pessoas: Number(x.pessoas) || 0 };
        a.total += Number(x.total) || 0;
        a.qtd += Number(x.qtd) || 0;
      }

      /* A comparação do ano corrente contra o anterior só é justa até o mês que
         já fechou — comparar o ano inteiro contra 11 meses dá queda que não
         existe. Então vai junto o acumulado até o mesmo mês. */
      const h = hoje();
      const anoAtual = h.slice(0, 4);
      const mesAtual = Number(h.slice(5, 7));
      const lista = [...anos.values()].sort((a, b) => b.ano.localeCompare(a.ano));
      for (const a of lista) {
        a.ate_mes = a.meses.slice(0, mesAtual)
          .reduce((s, m) => s + (m ? m.total : 0), 0);
      }
      for (let i = 0; i < lista.length; i++) {
        const ant = lista[i + 1];
        lista[i].variacao = ant && ant.total > 0
          ? Math.round(((lista[i].total - ant.total) / ant.total) * 1000) / 10 : null;
        lista[i].variacao_ate_mes = ant && ant.ate_mes > 0
          ? Math.round(((lista[i].ate_mes - ant.ate_mes) / ant.ate_mes) * 1000) / 10 : null;
        if (lista[i].ano === anoAtual) lista[i].parcial = true;
      }
      return json({ anos: lista, mes_atual: mesAtual, ano_atual: anoAtual });
    }

    if (rota === '/financeiro' && metodo === 'GET') {
      const h = hoje();
      const de = (url.searchParams.get('de') || addDias(h, -29)).slice(0, 10);
      const ate = (url.searchParams.get('ate') || h).slice(0, 10);
      const dias = Math.max(1, diffDias(ate, de) + 1);

      // período anterior do mesmo tamanho, para comparar
      const antAte = addDias(de, -1);
      const antDe = addDias(antAte, -(dias - 1));

      // dia a dia até ~2 meses; depois mês a mês
      const porDia = dias <= 62;
      const chave = porDia ? 'substr(data,1,10)' : 'substr(data,1,7)';

      const serie = await env.DB.prepare(
        `SELECT ${chave} AS rotulo, SUM(valor_brl) total_brl, COUNT(*) qtd
           FROM pagamentos WHERE data BETWEEN ? AND ?
          GROUP BY rotulo ORDER BY rotulo ASC`).bind(de, ate).all();

      const porMoeda = await env.DB.prepare(
        `SELECT moeda, SUM(valor) total, SUM(valor_brl) total_brl, COUNT(*) qtd
           FROM pagamentos WHERE data BETWEEN ? AND ? GROUP BY moeda
          ORDER BY total_brl DESC`).bind(de, ate).all();

      const totalPeriodo = await env.DB.prepare(
        `SELECT COALESCE(SUM(valor_brl),0) total, COUNT(*) qtd,
                COUNT(DISTINCT paciente_id) pessoas
           FROM pagamentos WHERE data BETWEEN ? AND ?`).bind(de, ate).first();

      const totalAnterior = await env.DB.prepare(
        `SELECT COALESCE(SUM(valor_brl),0) total FROM pagamentos WHERE data BETWEEN ? AND ?`)
        .bind(antDe, antAte).first();

      const porForma = await env.DB.prepare(
        `SELECT COALESCE(NULLIF(forma,''),'não informado') forma,
                SUM(valor_brl) total_brl, COUNT(*) qtd
           FROM pagamentos WHERE data BETWEEN ? AND ?
          GROUP BY forma ORDER BY total_brl DESC`).bind(de, ate).all();

      // plano e país vêm do contrato do pagamento
      const porPlano = await env.DB.prepare(
        `SELECT COALESCE(NULLIF(c.codigo_plano,''),'sem plano') plano,
                SUM(pg.valor_brl) total_brl, COUNT(DISTINCT c.id) contratos
           FROM pagamentos pg
           JOIN parcelas p  ON p.id=pg.parcela_id
           JOIN contratos c ON c.id=p.contrato_id
          WHERE pg.data BETWEEN ? AND ?
          GROUP BY plano ORDER BY total_brl DESC LIMIT 12`).bind(de, ate).all();

      const porPais = await env.DB.prepare(
        `SELECT COALESCE(NULLIF(pa.pais,''),'não informado') pais,
                SUM(pg.valor_brl) total_brl, COUNT(DISTINCT pa.id) pessoas
           FROM pagamentos pg JOIN pacientes pa ON pa.id=pg.paciente_id
          WHERE pg.data BETWEEN ? AND ?
          GROUP BY pais ORDER BY total_brl DESC LIMIT 10`).bind(de, ate).all();

      // contratos fechados no período: ticket médio
      const vendas = await env.DB.prepare(
        `SELECT COUNT(*) qtd, COALESCE(SUM(valor_cobrado),0) total, moeda
           FROM contratos WHERE data_inicial BETWEEN ? AND ? GROUP BY moeda`).bind(de, ate).all();

      // a receber é foto de agora, não depende do período
      const aReceber = await env.DB.prepare(
        `SELECT p.moeda, SUM(p.valor-p.pago) total, COUNT(*) qtd
           FROM parcelas p
           JOIN contratos c ON c.id=p.contrato_id
           JOIN pacientes pa ON pa.id=p.paciente_id
          WHERE p.status IN ('aberta','parcial') AND c.status='ativo'
            AND pa.status NOT IN ('encerrado','parceria')
          GROUP BY p.moeda`).all();

      const atrasado = await env.DB.prepare(
        `SELECT COALESCE(SUM(p.valor-p.pago),0) total, COUNT(*) qtd
           FROM parcelas p
           JOIN contratos c ON c.id=p.contrato_id
           JOIN pacientes pa ON pa.id=p.paciente_id
          WHERE p.status IN ('aberta','parcial') AND p.vencimento < ?
            AND c.status='ativo' AND pa.status NOT IN ('encerrado','parceria')`).bind(h).first();

      // histórico longo para o gráfico de tendência
      const porMes = await env.DB.prepare(
        `SELECT substr(data,1,7) mes, SUM(valor_brl) total_brl
           FROM pagamentos GROUP BY mes ORDER BY mes DESC LIMIT 18`).all();

      return json({
        de, ate, dias, granularidade: porDia ? 'dia' : 'mes',
        anterior: { de: antDe, ate: antAte, total: (totalAnterior && totalAnterior.total) || 0 },
        total: totalPeriodo || { total: 0, qtd: 0, pessoas: 0 },
        serie: serie.results || [],
        por_moeda: porMoeda.results || [],
        por_forma: porForma.results || [],
        por_plano: porPlano.results || [],
        por_pais: porPais.results || [],
        vendas: vendas.results || [],
        a_receber: aReceber.results || [],
        atrasado: atrasado || { total: 0, qtd: 0 },
        por_mes: (porMes.results || []).reverse(),
      });
    }

    // ==========================================================
    // PARCEIROS
    // ==========================================================
    if (rota === '/parceiros' && metodo === 'GET') {
      const r = await env.DB.prepare(
        `SELECT p.*, (SELECT COUNT(*) FROM pacientes WHERE parceiro_id=p.id) indicados
           FROM parceiros p ORDER BY p.nome`).all();
      return json({ parceiros: r.results || [] });
    }
    if (rota === '/parceiros' && metodo === 'POST') {
      const res = await env.DB.prepare('INSERT INTO parceiros (nome,contato,obs) VALUES (?,?,?)')
        .bind(body.nome, body.contato || null, body.obs || null).run();
      return json({ ok: true, id: res.meta.last_row_id });
    }
    if (rota.startsWith('/parceiros/') && metodo === 'DELETE') {
      await env.DB.prepare('DELETE FROM parceiros WHERE id=?').bind(seg[1]).run();
      return json({ ok: true });
    }

    // ==========================================================
    // IMPORTAÇÃO (planilha atual + anamneses)
    // ==========================================================
    if (rota === '/importar/pacientes' && metodo === 'POST') {
      const linhas = Array.isArray(body.linhas) ? body.linhas : [];
      let criados = 0, renovacoes = 0, contratos = 0;
      const planosNovos = [];
      for (const l of linhas) {
        if (!l.nome) continue;
        // Identidade é o NOME. O código da planilha se repete entre pessoas
        // diferentes, então não serve como chave: nome igual = renovação.
        const existente = await env.DB.prepare(
          'SELECT id FROM pacientes WHERE lower(trim(nome))=lower(trim(?))').bind(l.nome).first();

        let pid;
        if (existente) {
          pid = existente.id;
          await env.DB.prepare(
            `UPDATE pacientes SET cod=COALESCE(?,cod), pais=COALESCE(?,pais), status=COALESCE(?,status),
                 apelido=COALESCE(?,apelido), obs=COALESCE(?,obs), updated_at=datetime('now') WHERE id=?`
          ).bind(l.cod ? String(l.cod) : null, l.pais || null, l.status || null,
            l.apelido || null, l.obs || null, pid).run();
          renovacoes++;
        } else {
          const r = await env.DB.prepare(
            `INSERT INTO pacientes (cod,nome,apelido,pais,status,obs,objetivo,telefone,email)
             VALUES (?,?,?,?,?,?,?,?,?)`
          ).bind(l.cod ? String(l.cod) : null, l.nome, l.apelido || null, l.pais || 'Brasil',
            l.status || 'ativo', l.obs || null, l.objetivo || null, l.telefone || null, l.email || null).run();
          pid = r.meta.last_row_id; criados++;
        }

        if (l.data_inicial && l.valor_cobrado != null) {
          const moeda = l.moeda || MOEDA_POR_FORMA[(l.forma || '').toLowerCase()] || 'BRL';
          // plano que só existe na planilha entra no cadastro sem preço,
          // para o contrato não ficar órfão na tela de Planos
          if (l.plano) {
            const tem = await env.DB.prepare('SELECT id FROM planos WHERE codigo=?').bind(l.plano).first();
            if (!tem) {
              const m = await env.DB.prepare('SELECT MAX(posicao) p FROM planos').first();
              await env.DB.prepare(
                `INSERT INTO planos (codigo,nome,tipo,dias,consultas,follow_up_dias,posicao,ativo)
                 VALUES (?,?,?,?,?,?,?,1)`
              ).bind(l.plano, l.plano, 'outro', 30, 0, 7, (Number(m && m.p) || 0) + 1).run();
              planosNovos.push(l.plano);
            }
          }
          const cr = await env.DB.prepare(
            `INSERT INTO contratos (paciente_id,codigo_plano,data_inicial,data_final,valor_cobrado,
                moeda,forma,qtd_parcelas,status,obs)
             VALUES (?,?,?,?,?,?,?,?,?,?)`
          ).bind(pid, l.plano || null, l.data_inicial, l.data_final || null, num(l.valor_cobrado),
            moeda, l.forma || null, Number(l.qtd_parcelas || 1),
            l.status === 'encerrado' ? 'encerrado' : 'ativo', l.obs || null).run();
          const c = await env.DB.prepare('SELECT * FROM contratos WHERE id=?').bind(cr.meta.last_row_id).first();
          await gerarParcelas(env, c);

          if (num(l.valor_recebido) > 0 || num(l.valor_recebido_moeda) > 0) {
            // A coluna "Valor recebido" da planilha está em reais, inclusive nos
            // contratos em dólar. Quando a planilha traz a taxa que o Luca usou
            // (valor_recebido_moeda + cotacao), vale a dela: o total em reais do
            // CRM fica igual ao da planilha. Sem isso, usa o câmbio do dia.
            let taxa, resta;
            // "exato" = o valor já veio na moeda do contrato (com a taxa que o
            // Luca usou) ou o contrato é em real. Só nesse caso o que sobrar
            // depois de quitar as parcelas é dinheiro de verdade que entrou.
            // Quando a conversão foi estimada pelo câmbio do dia, a sobra é
            // ruído da taxa e não pode virar faturamento.
            const exato = num(l.valor_recebido_moeda) > 0 || c.moeda === 'BRL';
            if (num(l.valor_recebido_moeda) > 0) {
              resta = num(l.valor_recebido_moeda);
              taxa = num(l.cotacao) > 0 ? num(l.cotacao)
                : (c.moeda === 'BRL' ? 1 : await cotacaoDoDia(env, c.moeda, l.data_inicial) || 1);
            } else {
              taxa = await cotacaoDoDia(env, c.moeda, l.data_inicial);
              const recebidoBrl = num(l.valor_recebido);
              resta = (c.moeda === 'BRL' || !taxa)
                ? recebidoBrl
                : Math.round((recebidoBrl / taxa) * 100) / 100;
            }

            const ps = (await env.DB.prepare(
              'SELECT * FROM parcelas WHERE contrato_id=? ORDER BY numero ASC').bind(c.id).all()).results || [];
            for (let i = 0; i < ps.length; i++) {
              const p = ps[i];
              if (resta <= 0.01) break;
              const ultima = exato && i === ps.length - 1;
              const aplica = ultima ? resta : Math.min(resta, Number(p.valor));
              const status = aplica + 0.009 >= Number(p.valor) ? 'paga' : 'parcial';
              await env.DB.prepare('UPDATE parcelas SET pago=?,status=? WHERE id=?')
                .bind(Math.round(aplica * 100) / 100, status, p.id).run();
              await env.DB.prepare(
                `INSERT INTO pagamentos (parcela_id,paciente_id,data,valor,moeda,cotacao,valor_brl,forma,obs)
                 VALUES (?,?,?,?,?,?,?,?,?)`
              ).bind(p.id, pid, l.data_inicial, Math.round(aplica * 100) / 100, c.moeda, taxa || 1,
                Math.round(aplica * (taxa || 1) * 100) / 100, l.forma || null,
                'importado da planilha').run();
              resta -= aplica;
            }
          }

          // Contrato que já acabou não gera cobrança. O saldo que sobrou é
          // histórico (desconto, acerto por fora), não dívida a perseguir.
          if (c.status !== 'ativo') {
            await env.DB.prepare(
              `UPDATE parcelas SET status='cancelada'
                WHERE contrato_id=? AND status IN ('aberta','parcial')`).bind(c.id).run();
          }
          contratos++;
        }
      }
      return json({ ok: true, criados, renovacoes, contratos,
        planos_criados: [...new Set(planosNovos)] });
    }

    // sincroniza o histórico de câmbio de uma vez (deixa a importação rápida)
    if (rota === '/cotacoes/sincronizar' && metodo === 'POST') {
      const de = body.de || addDias(hoje(), -730);
      const ate = body.ate || hoje();
      const moedas = body.moedas || ['USD', 'GBP', 'EUR'];
      const res = {};
      for (const m of moedas) res[m] = await sincronizarCotacoes(env, m, de, ate);
      return json({ ok: true, de, ate, gravadas: res });
    }

    if (rota === '/importar/anamneses' && metodo === 'POST') {
      const linhas = Array.isArray(body.linhas) ? body.linhas : [];
      let gravadas = 0, casadas = 0, completados = 0, fichas = 0, repetidas = 0;
      for (const a of linhas) {
        if (!a.nome) continue;
        // paciente_nome vem do cruzamento já resolvido (o COD do Luca é o
        // número da linha do formulário, e essa numeração desloca em alguns
        // trechos). Sem ele, tenta pelo nome de quem respondeu e pelo código.
        let pid = null;
        let p = null;
        /* paciente_id vem do cruzamento já conferido fora do sistema e é o
           caminho mais seguro: nome de paciente muda (apelido de venda vira
           nome real) e o COD se repete entre os dois formulários. */
        if (a.paciente_id) p = await env.DB.prepare(
          'SELECT * FROM pacientes WHERE id=?').bind(Number(a.paciente_id)).first();
        if (!p && a.paciente_nome) p = await env.DB.prepare(
          'SELECT * FROM pacientes WHERE lower(trim(nome))=lower(trim(?)) LIMIT 1')
          .bind(a.paciente_nome).first();
        if (!p) p = await env.DB.prepare(
          `SELECT * FROM pacientes
            WHERE lower(trim(nome))=lower(trim(?)) OR (cod IS NOT NULL AND cod=?)`)
          .bind(a.nome, a.cod ? String(a.cod) : '___').first();
        if (p) { pid = p.id; casadas++; }

        /* Importar duas vezes não pode dobrar a ficha: a mesma resposta é a
           mesma origem na mesma data para o mesmo paciente. */
        if (pid && a.respondido_em) {
          const ja = await env.DB.prepare(
            `SELECT id FROM anamneses
              WHERE paciente_id=? AND origem=? AND respondido_em=? LIMIT 1`)
            .bind(pid, a.origem || 'BR', a.respondido_em).first();
          if (ja) { repetidas++; continue; }
        }
        /* Guarda também os campos já lidos da resposta (altura, nascimento,
           CPF…). Sem eles, uma ficha que só ganha dono depois entraria no
           cadastro vazia: o JSON de `dados` tem as perguntas cruas, não os
           valores limpos. */
        const extra = JSON.stringify({
          instagram: a.instagram || '', nascimento: a.nascimento || '',
          cpf: a.cpf || '', profissao: a.profissao || '', endereco: a.endereco || '',
          objetivo: a.objetivo || '', indicacao: a.indicacao || '',
          altura_cm: a.altura_cm || null, peso_kg: a.peso_kg || null,
        });
        const vals = [pid, a.cod ? String(a.cod) : null, a.nome, a.email || null,
          a.telefone || null, a.respondido_em || null, a.origem || 'BR',
          JSON.stringify(a.dados || {})];
        const gravou = await talvez(() => env.DB.prepare(
          `INSERT INTO anamneses
             (paciente_id,cod,nome,email,telefone,respondido_em,origem,dados,extra)
            VALUES (?,?,?,?,?,?,?,?,?)`).bind(...vals, extra).run(), null);
        if (!gravou) await env.DB.prepare(
          `INSERT INTO anamneses
             (paciente_id,cod,nome,email,telefone,respondido_em,origem,dados)
            VALUES (?,?,?,?,?,?,?,?)`).bind(...vals).run();
        gravadas++;

        if (p) {
          const r = await aproveitarAnamnese(env, pid, a);
          if (r.completou) completados++;
          if (r.ficha) fichas++;
        }
      }
      return json({ ok: true, gravadas, casadas, completados, fichas, repetidas });
    }

    /* O pré-cadastro de venda saiu daqui. A entrada do paciente agora é o
       link único do formulário, que ele mesmo preenche: o cadastro nasce com
       o nome real e sem duplicata. A venda é registrada no contrato, dentro da
       ficha, depois que se sabe com quem se está falando. */

    if (rota === '/anamneses/novas' && metodo === 'GET') {
      const r = await talvez(() => env.DB.prepare(
        `SELECT a.id, a.cod, a.nome, a.email, a.telefone, a.respondido_em, a.origem,
                a.paciente_id, pa.nome AS paciente_nome, pa.apelido AS paciente_apelido
           FROM anamneses a
           LEFT JOIN pacientes pa ON pa.id = a.paciente_id
          WHERE a.liberada = 0
          ORDER BY a.respondido_em DESC, a.id DESC`).all(), null);
      // banco sem a coluna: ninguém fica esperando aprovação
      return json({ linhas: r ? (r.results || []) : [], tem_coluna: !!r });
    }

    /* ---------- anamnese em português ----------
       Metade dos formulários vem em inglês. Ele lê, entende o essencial e
       perde o detalhe — e é no detalhe que mora a alergia. Traduz pergunta e
       resposta uma vez e guarda: a tradução não muda, e refazer a cada
       abertura da ficha custaria caro e demoraria na tela.

       Usa o Workers AI da própria conta Cloudflare (binding "AI"). Sem o
       binding a rota diz o que falta, em vez de quebrar a ficha. */
    if (rota.startsWith('/anamneses/') && seg[2] === 'traduzir' && metodo === 'POST') {
      const id = seg[1];
      const a = await env.DB.prepare('SELECT * FROM anamneses WHERE id=?').bind(id).first();
      if (!a) return bad('Anamnese não encontrada.', 404);
      if (!env.AI) {
        return bad('Tradutor não conectado. No Cloudflare Pages, em Settings → '
          + 'Bindings, inclua um binding do tipo Workers AI com o nome AI.', 503);
      }
      let dados = {};
      try { dados = JSON.parse(a.dados || '{}'); } catch { dados = {}; }

      let feito = {};
      if (!body.refazer) {
        try { feito = JSON.parse(a.traducao || '{}'); } catch { feito = {}; }
      }

      /* Pergunta e resposta vão no mesmo pedaço de texto: o modelo acerta mais
         a resposta curta ("None", "2") quando enxerga o que foi perguntado. */
      const pedacos = [];
      for (const [k, v] of Object.entries(dados)) {
        const txt = String(v == null ? '' : v).trim();
        if (!txt || txt === 'nan' || feito[k]) continue;
        if (/^[\d\s.,:/-]+$/.test(txt)) continue;      // número e data não traduzem
        pedacos.push([k, txt]);
      }
      if (!pedacos.length) return json({ ok: true, traducao: feito, novas: 0 });

      let erro = null, novas = 0;
      for (const [k, txt] of pedacos.slice(0, 60)) {
        try {
          const r = await env.AI.run('@cf/meta/m2m100-1.2b', {
            text: `${k}\n${txt}`, source_lang: 'english', target_lang: 'portuguese' });
          const saiu = String((r && (r.translated_text || r.response)) || '').trim();
          // volta "pergunta\nresposta": interessa a resposta
          const linhas = saiu.split('\n').map((x) => x.trim()).filter(Boolean);
          const pt = (linhas.length > 1 ? linhas.slice(1).join(' ') : linhas[0]) || '';
          if (pt && pt.toLowerCase() !== txt.toLowerCase()) { feito[k] = pt; novas += 1; }
        } catch (e) { erro = String((e && e.message) || e); break; }
      }

      const ok = await talvez(() => env.DB.prepare(
        'UPDATE anamneses SET traducao=? WHERE id=?')
        .bind(JSON.stringify(feito), id).run(), null);
      if (!ok) return bad('Falta rodar o migrate-14.sql no banco.', 409);
      if (erro && !novas) return bad('O tradutor não respondeu: ' + erro, 502);
      return json({ ok: true, traducao: feito, novas, parcial: !!erro,
        faltam: Math.max(0, pedacos.length - 60) });
    }

    if (rota.startsWith('/anamneses/') && seg[2] === 'liberar' && metodo === 'POST') {
      const feito = await talvez(() => env.DB.prepare(
        'UPDATE anamneses SET liberada=1 WHERE id=?').bind(Number(seg[1])).run(), null);
      if (!feito) return bad('Falta rodar a migração 11 no banco.', 409);
      return json({ ok: true });
    }

    if (rota === '/anamneses/sem-dono' && metodo === 'GET') {
      const r = await talvez(() => env.DB.prepare(
        `SELECT id, cod, nome, email, telefone, respondido_em, origem,
                substr(dados,1,1) AS tem_dados
           FROM anamneses WHERE paciente_id IS NULL
          ORDER BY nome`).all(), { results: [] });
      return json({ linhas: r.results || [] });
    }

    if (rota.startsWith('/anamneses/') && seg[2] === 'ligar' && metodo === 'POST') {
      const id = Number(seg[1]);
      const pid = Number(body.paciente_id);
      const a = await env.DB.prepare('SELECT * FROM anamneses WHERE id=?').bind(id).first();
      if (!a) return json({ error: 'Ficha não encontrada.' }, 404);
      if (a.paciente_id) return json({ error: 'Essa ficha já tem dono.' }, 400);
      const p = await env.DB.prepare('SELECT id,nome FROM pacientes WHERE id=?').bind(pid).first();
      if (!p) return json({ error: 'Paciente não encontrado.' }, 404);
      const outra = await env.DB.prepare(
        'SELECT id FROM anamneses WHERE paciente_id=? LIMIT 1').bind(pid).first();
      await env.DB.prepare('UPDATE anamneses SET paciente_id=? WHERE id=?').bind(pid, id).run();
      // os campos ficam no JSON de respostas; o aproveitamento lê de lá
      let d = {}; try { d = JSON.parse(a.extra || '{}'); } catch { d = {}; }
      const r = await aproveitarAnamnese(env, pid, {
        email: a.email, telefone: a.telefone, respondido_em: a.respondido_em, ...d,
      });
      return json({ ok: true, paciente: p.nome, completou: r.completou,
        ficha: r.ficha, ja_tinha: !!outra });
    }

    if (rota.startsWith('/anamneses/') && seg.length === 2 && metodo === 'DELETE') {
      await env.DB.prepare('DELETE FROM anamneses WHERE id=? AND paciente_id IS NULL')
        .bind(Number(seg[1])).run();
      return json({ ok: true });
    }

    // ---------- settings ----------
    if (rota === '/settings' && metodo === 'GET') {
      const r = await env.DB.prepare('SELECT * FROM settings').all();
      const o = {}; (r.results || []).forEach((x) => { o[x.key] = x.value; });
      return json({ settings: o });
    }
    if (rota === '/settings' && metodo === 'PUT') {
      for (const [k, v] of Object.entries(body || {})) {
        await env.DB.prepare('INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)')
          .bind(k, String(v)).run();
      }
      return json({ ok: true });
    }

    // ==========================================================
    // WHATSAPP — Evolution API
    // ==========================================================

    if (rota === '/whatsapp/config' && metodo === 'GET') {
      const c = await waConfig(env);
      const fusos = (await env.DB.prepare("SELECT value FROM settings WHERE key='fusos_pais'").first())?.value || '';
      return json({
        url: c.wa_url || '', instancia: c.wa_instancia || '',
        tem_apikey: !!c.wa_apikey,
        apikey_dica: c.wa_apikey ? '••••' + c.wa_apikey.slice(-4) : '',
        ativo: c.wa_ativo === '1',
        janela_ini: c.wa_janela_ini || '08:00', janela_fim: c.wa_janela_fim || '20:00',
        tem_token_cron: !!c.wa_token_cron, token_cron: c.wa_token_cron || '',
        fusos_pais: fusos,
        fonte: c._fonte,
        nomes_variaveis: { wa_url: 'EVOLUTION_URL', wa_apikey: 'EVOLUTION_APIKEY',
          wa_instancia: 'EVOLUTION_INSTANCIA', wa_token_cron: 'CRON_TOKEN' },
      });
    }

    if (rota === '/whatsapp/config' && metodo === 'PUT') {
      const b = body;
      const atual = await waConfig(env);
      const put = async (k, v) => env.DB.prepare(
        'INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)').bind(k, String(v ?? '')).run();
      // o que vem de variável de ambiente não é gravado no banco
      const daVar = (k) => atual._fonte && atual._fonte[k] && atual._fonte[k] !== 'banco'
        && atual._fonte[k] !== 'vazio';
      if (!daVar('wa_url')) await put('wa_url', (b.url || '').trim().replace(/\/+$/, ''));
      if (!daVar('wa_instancia')) await put('wa_instancia', (b.instancia || '').trim());
      // chave mascarada ou vazia não sobrescreve a guardada
      if (!daVar('wa_apikey') && b.apikey && !b.apikey.startsWith('••••'))
        await put('wa_apikey', b.apikey.trim());
      await put('wa_ativo', b.ativo ? '1' : '0');
      await put('wa_janela_ini', b.janela_ini || '08:00');
      await put('wa_janela_fim', b.janela_fim || '20:00');
      if (b.fusos_pais != null) await put('fusos_pais', b.fusos_pais);
      if (!daVar('wa_token_cron') && !atual.wa_token_cron)
        await put('wa_token_cron', crypto.randomUUID().replace(/-/g, ''));
      return json({ ok: true });
    }

    if (rota === '/whatsapp/status' && metodo === 'GET') {
      const c = await waConfig(env);
      if (!c.wa_url || !c.wa_apikey || !c.wa_instancia)
        return json({ configurado: false, estado: 'sem configuração' });
      try {
        const r = await fetch(
          `${c.wa_url.replace(/\/+$/, '')}/instance/connectionState/${encodeURIComponent(c.wa_instancia)}`,
          { headers: { apikey: c.wa_apikey } });
        const j = await r.json().catch(() => ({}));
        const estado = j?.instance?.state || j?.state || (r.ok ? 'desconhecido' : `HTTP ${r.status}`);
        return json({ configurado: true, conectado: estado === 'open', estado, bruto: j });
      } catch (e) {
        return json({ configurado: true, conectado: false, estado: 'sem resposta do servidor',
          erro: String(e && e.message || e) });
      }
    }

    if (rota === '/whatsapp/conectar' && metodo === 'POST') {
      const c = await waConfig(env);
      if (!c.wa_url || !c.wa_apikey || !c.wa_instancia) return bad('Configure a Evolution primeiro.');
      try {
        const r = await fetch(
          `${c.wa_url.replace(/\/+$/, '')}/instance/connect/${encodeURIComponent(c.wa_instancia)}`,
          { headers: { apikey: c.wa_apikey } });
        const j = await r.json().catch(() => ({}));
        return json({ ok: r.ok, qr: j?.base64 || j?.qrcode?.base64 || null,
          codigo: j?.code || j?.qrcode?.code || null, bruto: j });
      } catch (e) { return bad('Não consegui falar com a Evolution: ' + String(e && e.message || e), 502); }
    }

    // ---------- modelos ----------
    if (rota === '/whatsapp/templates' && metodo === 'GET') {
      const r = await env.DB.prepare('SELECT * FROM wa_templates ORDER BY posicao, nome').all();
      return json({ templates: r.results || [] });
    }
    if (rota === '/whatsapp/templates' && metodo === 'POST') {
      const b = body;
      if (!b.chave || !b.nome || !b.corpo) return bad('Chave, nome e corpo são obrigatórios.');
      await env.DB.prepare(
        `INSERT INTO wa_templates (chave,nome,modo,evento,corpo,antecedencia_h,hora_envio,ativo,posicao)
         VALUES (?,?,?,?,?,?,?,?,?)`
      ).bind(b.chave.trim(), b.nome.trim(), b.modo || 'semi', b.evento || null, b.corpo,
        Number(b.antecedencia_h || 0), b.hora_envio || '', b.ativo === 0 ? 0 : 1,
        Number(b.posicao || 50)).run();
      return json({ ok: true });
    }
    if (rota.startsWith('/whatsapp/templates/') && metodo === 'PUT') {
      const b = body;
      await env.DB.prepare(
        `UPDATE wa_templates SET nome=?,modo=?,evento=?,corpo=?,antecedencia_h=?,hora_envio=?,ativo=?,posicao=?
         WHERE id=?`
      ).bind(b.nome, b.modo || 'semi', b.evento || null, b.corpo, Number(b.antecedencia_h || 0),
        b.hora_envio || '', b.ativo === 0 ? 0 : 1, Number(b.posicao || 50), seg[2]).run();
      return json({ ok: true });
    }
    if (rota.startsWith('/whatsapp/templates/') && metodo === 'DELETE') {
      await env.DB.prepare('DELETE FROM wa_templates WHERE id=?').bind(seg[2]).run();
      return json({ ok: true });
    }

    // ---------- envio com um clique ----------
    if (rota === '/whatsapp/enviar' && metodo === 'POST') {
      const b = body;
      let texto = b.mensagem;
      let pac = null;
      if (b.paciente_id) pac = await env.DB.prepare('SELECT * FROM pacientes WHERE id=?')
        .bind(b.paciente_id).first();
      if (!texto && b.template_chave) {
        const t = await env.DB.prepare('SELECT * FROM wa_templates WHERE chave=?')
          .bind(b.template_chave).first();
        if (!t) return bad('Modelo não encontrado.');
        texto = montarTexto(t.corpo, { ...(pac || {}), ...(b.ctx || {}) });
      }
      const tel = b.telefone || (pac && pac.telefone);
      if (!tel) return bad('Paciente sem telefone cadastrado.');
      if (!texto) return bad('Mensagem vazia.');

      const r = await enviarWhats(env, tel, texto);
      await env.DB.prepare(
        `INSERT INTO wa_fila (paciente_id,template_chave,telefone,mensagem,agendado_para,status,modo,
             ref_tipo,ref_id,erro,enviado_em)
         VALUES (?,?,?,?,?,?,'semi',?,?,?,?)`
      ).bind(b.paciente_id || null, b.template_chave || null, tel, texto,
        new Date().toISOString().slice(0, 19).replace('T', ' '),
        r.ok ? 'enviado' : 'erro', b.ref_tipo || null, b.ref_id || null,
        r.ok ? null : r.erro, r.ok ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null).run();

      if (!r.ok) return bad(r.erro, 502);
      return json({ ok: true, mensagem: texto });
    }

    // ---------- prévia do texto já com as variáveis ----------
    if (rota === '/whatsapp/previa' && metodo === 'POST') {
      const b = body;
      const t = await env.DB.prepare('SELECT * FROM wa_templates WHERE chave=?')
        .bind(b.template_chave).first();
      if (!t) return bad('Modelo não encontrado.');
      const pac = b.paciente_id
        ? await env.DB.prepare('SELECT * FROM pacientes WHERE id=?').bind(b.paciente_id).first() : {};
      // modelo que manda o formulário precisa de um link com token para esse paciente
      const extra = {};
      if (pac && pac.id && /\{link_anamnese\}/.test(t.corpo)) {
        const token = pac.form_token || novoToken();
        if (!pac.form_token) await env.DB.prepare(
          'UPDATE pacientes SET form_token=? WHERE id=?').bind(token, pac.id).run();
        extra.link_anamnese = `${await baseFormulario(env, url)}/?t=${token}`;
      }
      return json({
        mensagem: montarTexto(t.corpo, { ...(pac || {}), ...extra, ...(b.ctx || {}) }),
        template: t,
      });
    }

    if (rota === '/whatsapp/agendar' && metodo === 'POST') {
      return json({ ok: true, ...(await agendarAutomaticas(env)) });
    }

    if (rota === '/whatsapp/fila' && metodo === 'GET') {
      const st = url.searchParams.get('status') || 'agendado';
      const r = await env.DB.prepare(
        `SELECT f.*, pa.nome, pa.apelido, pa.cod, pa.pais
           FROM wa_fila f LEFT JOIN pacientes pa ON pa.id=f.paciente_id
          WHERE (? = 'todos' OR f.status = ?)
          ORDER BY CASE WHEN f.status='agendado' THEN f.agendado_para END ASC,
                   f.id DESC LIMIT 300`).bind(st, st).all();
      const cont = await env.DB.prepare(
        'SELECT status, COUNT(*) c FROM wa_fila GROUP BY status').all();
      return json({ fila: r.results || [], contagem: cont.results || [] });
    }

    if (rota.startsWith('/whatsapp/fila/') && seg.length === 3 && metodo === 'PUT') {
      const b = body;
      await env.DB.prepare(
        'UPDATE wa_fila SET mensagem=COALESCE(?,mensagem), agendado_para=COALESCE(?,agendado_para), status=COALESCE(?,status) WHERE id=?')
        .bind(b.mensagem ?? null, b.agendado_para ?? null, b.status ?? null, seg[2]).run();
      return json({ ok: true });
    }
    if (rota.startsWith('/whatsapp/fila/') && seg.length === 3 && metodo === 'DELETE') {
      await env.DB.prepare("UPDATE wa_fila SET status='cancelado' WHERE id=? AND status='agendado'")
        .bind(seg[2]).run();
      return json({ ok: true });
    }
    if (rota.startsWith('/whatsapp/fila/') && seg.length === 4 && seg[3] === 'enviar' && metodo === 'POST') {
      const f = await env.DB.prepare('SELECT * FROM wa_fila WHERE id=?').bind(seg[2]).first();
      if (!f) return bad('Item não encontrado.', 404);
      const r = await enviarWhats(env, f.telefone, f.mensagem);
      await env.DB.prepare(
        "UPDATE wa_fila SET status=?, erro=?, enviado_em=? WHERE id=?")
        .bind(r.ok ? 'enviado' : 'erro', r.ok ? null : r.erro,
          r.ok ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null, f.id).run();
      if (!r.ok) return bad(r.erro, 502);
      return json({ ok: true });
    }

    return bad('Rota não encontrada: ' + rota, 404);
  } catch (e) {
    return json({ error: String(e && e.message || e) }, 500);
  }
}
