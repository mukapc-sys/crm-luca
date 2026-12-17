/* ==========================================================
   CRM Luca Ternes — painel
   ========================================================== */
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
let TOKEN = localStorage.getItem('crm_token') || '';
let EU = null, PLANOS = [], TELA = 'home', CACHE = {};

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* `opc.acao` põe um "desfazer" no aviso. Serve para o que apaga: dispensar o
   alerta errado não pode exigir ir atrás de onde desfazer. */
function toast(msg, opc) {
  const t = $('#toast');
  t.textContent = msg;
  if (opc && opc.acao) {
    const b = document.createElement('button');
    b.className = 'toast-acao';
    b.textContent = opc.acao;
    b.onclick = () => { t.classList.remove('on'); opc.aoClicar(); };
    t.appendChild(b);
  }
  t.classList.add('on');
  clearTimeout(t._t);
  t._t = setTimeout(() => t.classList.remove('on'), opc && opc.acao ? 7000 : 2600);
}

/* Confirmação que não dá para não ver. O aviso pequeno no rodapé some em dois
   segundos e some junto com a dúvida: já houve ficha de consulta que ele achou
   que tinha salvado e não tinha. Para o que custa uma call inteira, o sistema
   ocupa a tela e diz que gravou. */
function salvou(msg, detalhe = '') {
  const el = document.createElement('div');
  el.className = 'salvou';
  el.innerHTML = `<div class="salvou-cx">
      <div class="salvou-ok" aria-hidden="true">✓</div>
      <b>${esc(msg)}</b>
      ${detalhe ? `<small>${esc(detalhe)}</small>` : ''}
    </div>`;
  document.body.appendChild(el);
  const sai = () => { el.classList.add('fora'); setTimeout(() => el.remove(), 260); };
  el.onclick = sai;
  setTimeout(sai, 2200);
}

async function api(rota, opt = {}) {
  const r = await fetch('/api' + rota, {
    ...opt,
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + TOKEN, ...(opt.headers || {}) },
    body: opt.body ? JSON.stringify(opt.body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && TELA !== 'login') { sair(true); throw new Error('sessão expirada'); }
  if (!r.ok) throw new Error(j.error || 'Erro inesperado');
  return j;
}

/* ---------- formatação ---------- */
const SIMB = { BRL: 'R$', USD: 'US$', GBP: '£', EUR: '€' };
const money = (v, m = 'BRL') =>
  (SIMB[m] || m) + ' ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBR = (d) => (!d ? '—' : String(d).slice(0, 10).split('-').reverse().join('/'));
const hojeISO = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
function horaBR(iso) { return iso && iso.length > 10 ? iso.slice(11, 16) : ''; }
const nomeCompleto = (p) =>
  `${p.cod ? `<span class="cod">${esc(p.cod)}</span> ` : ''}<b>${esc(p.nome)}</b>` +
  (p.apelido ? ` <span class="apelido">“${esc(p.apelido)}”</span>` : '');
const zap = (tel, msg = '') => {
  if (!tel) return toast('Paciente sem telefone cadastrado');
  const n = String(tel).replace(/\D/g, '');
  window.open(`https://wa.me/${n}${msg ? '?text=' + encodeURIComponent(msg) : ''}`, '_blank');
};

// laranja = marcado · verde = realizado · vermelho = cancelado
/* Fundo forte e letra clara. Antes era o contrário — fundo suave com a letra
   colorida — e de longe, batendo o olho no dia, as situações se pareciam. O
   que ele precisa é distinguir sem ler. */
const CORES_COMPROMISSO = {
  marcado:      { bg: '#6B7A86', txt: '#fff', borda: '#4E5A64' },  // cinza
  feito:        { bg: '#1E8E5A', txt: '#fff', borda: '#14653C' },  // verde
  plano:        { bg: '#E07B1F', txt: '#fff', borda: '#B35F10' },  // laranja
  treino:       { bg: '#2C62B6', txt: '#fff', borda: '#1B4079' },  // azul
  plano_treino: { bg: '#7A3FB0', txt: '#fff', borda: '#58287F' },  // roxo
  cancelado:    { bg: '#C0392B', txt: '#fff', borda: '#93261A' },  // vermelho
};

/* Os tipos saem de Configurações para o Luca criar o que precisar — ele tem
   uma segunda empresa (GMN, Google Meu Negócio) e os compromissos dela entram
   na mesma agenda. Formato: chave:Rótulo, um por linha. */
const TIPOS_COMPROMISSO_PADRAO = 'consulta:Consulta|followup:Follow-up|'
  + 'cobranca:Cobrança|gmn:Google Meu Negócio|pessoal:Pessoal';

function tiposCompromisso() {
  const cru = String((CACHE.settings || {}).tipos_compromisso || '').trim()
    || TIPOS_COMPROMISSO_PADRAO;
  const l = cru.split('|').map((x) => {
    const [k, ...r] = String(x).split(':');
    const chave = String(k || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    const rot = r.join(':').trim() || chave;
    return chave ? { chave, rot } : null;
  }).filter(Boolean);
  return l.length ? l : [{ chave: 'consulta', rot: 'Consulta' }];
}

/* "3ª feira" em vez de só a data: ele lê a semana por dia da semana, não por
   número. Domingo e sábado saem por extenso porque ninguém diz "1ª feira". */
const SEMANA_FEIRA = ['domingo', '2ª feira', '3ª feira', '4ª feira',
  '5ª feira', '6ª feira', 'sábado'];

function diaDaSemana(iso) {
  const d = new Date(String(iso).slice(0, 10) + 'T12:00:00');
  return Number.isNaN(d.getTime()) ? '' : SEMANA_FEIRA[d.getDay()];
}

/* Quais blocos do Início ele deixou recolhidos. Fica no navegador porque é
   preferência de tela, não dado do consultório. */
const RECOLHIDOS = new Set((() => {
  try { return JSON.parse(localStorage.getItem('crm_recolhidos') || '[]'); }
  catch { return []; }
})());

function recolherBloco(chave) {
  const el = document.querySelector(`[data-bloco="${chave}"]`);
  if (!el) return;
  const fechando = !el.classList.contains('fechado');
  el.classList.toggle('fechado', fechando);
  if (fechando) RECOLHIDOS.add(chave); else RECOLHIDOS.delete(chave);
  try { localStorage.setItem('crm_recolhidos', JSON.stringify([...RECOLHIDOS])); }
  catch { /* navegador sem storage: recolhe só nesta sessão */ }
}

const rotuloCompromisso = (t) => (tiposCompromisso().find((x) => x.chave === t) || {}).rot || t || '—';
/* O que falta depois da call vira situação do compromisso: é na agenda que
   ele olha o dia, então a pendência mora junto do horário, não numa lista à
   parte. Cada pendência tem a sua cor, e quando faltam as duas a cor é
   própria — antes ele tinha que escolher uma das duas e a outra sumia. */
const ROTULO_COMPROMISSO = {
  marcado: 'Atendimento agendado',
  feito: 'Realizado, sem pendências',
  plano: 'Pendente enviar o plano alimentar',
  treino: 'Pendente enviar o treino',
  plano_treino: 'Pendente enviar o plano e o treino',
  cancelado: 'Cancelado',
};
const STATUS_COMPROMISSO = ['marcado', 'plano', 'treino', 'plano_treino', 'feito', 'cancelado'];

// Objetivos ficam no banco: o Luca cria e renomeia em Configurações.
let OBJETIVOS = ['Emagrecimento', 'Definição muscular', 'Ganho de massa muscular', 'Manutenção do peso'];
let OBJ_LISTA = [];
async function carregarObjetivos(forcar) {
  if (OBJ_LISTA.length && !forcar) return OBJ_LISTA;
  try {
    OBJ_LISTA = (await api('/objetivos')).objetivos || [];
    const ativos = OBJ_LISTA.filter((o) => o.ativo).map((o) => o.nome);
    if (ativos.length) OBJETIVOS = ativos;
  } catch { /* offline: segue com a lista que já estava na tela */ }
  return OBJ_LISTA;
}
// base real do Luca: 8 países. Lista cresce sozinha com o que estiver cadastrado.
const PAISES_BASE = ['Brasil', 'US', 'Portugal', 'Inglaterra', 'Canadá', 'Colômbia', 'Luxemburgo', 'Tchéquia'];
let PAISES = [...PAISES_BASE];
const STATUS = ['ativo', 'devendo', 'encerrado', 'parceria', 'lead'];
/* Zelle na frente: 313 dos 424 contratos são USD por zelle. O pix vinha
   primeiro só por ordem alfabética e acabava marcado sozinho em toda venda. */
const FORMAS = ['zelle', 'pix', 'asaas', 'infinity', 'paypal', 'outro'];
/* Toda venda nova abre em dólar e zelle — é o caso de 3 em cada 4. Quem cobra
   em real troca a moeda, e a forma acompanha sozinha. */
const MOEDA_PADRAO = 'USD';
const formaPadrao = (moeda) => (moeda === 'BRL' ? 'pix' : 'zelle');
const opcoesForma = (moeda) => FORMAS.map((f) =>
  `<option${f === formaPadrao(moeda) ? ' selected' : ''}>${f}</option>`).join('');
const opcoesMoeda = (atual) => MOEDAS.map((m) =>
  `<option${m === (atual || MOEDA_PADRAO) ? ' selected' : ''}>${m}</option>`).join('');
const MOEDAS = ['BRL', 'USD', 'GBP', 'EUR'];

/* ==========================================================
   LOGIN
   ========================================================== */
async function bootLogin() {
  try {
    const s = await fetch('/api/setup').then((r) => r.json());
    if (s.precisa_setup) {
      $('#setupAviso').classList.remove('hide');
      $('#wrapNome').classList.remove('hide');
      $('#btnEntrar').textContent = 'Criar acesso';
      $('#btnEntrar').dataset.setup = '1';
    }
  } catch { /* segue no login normal */ }
}

$('#btnEntrar').onclick = async () => {
  const email = $('#inEmail').value.trim(), senha = $('#inSenha').value;
  const erro = $('#loginErro'); erro.textContent = '';
  if (!email || !senha) { erro.textContent = 'Preencha e-mail e senha.'; return; }
  try {
    if ($('#btnEntrar').dataset.setup) {
      await fetch('/api/setup', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nome: $('#inNome').value, email, senha }),
      }).then(async (r) => { if (!r.ok) throw new Error((await r.json()).error); });
    }
    const r = await fetch('/api/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, senha }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    TOKEN = j.token; EU = j.usuario;
    localStorage.setItem('crm_token', TOKEN);
    entrarApp();
  } catch (e) { erro.textContent = e.message; }
};
$('#inSenha').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btnEntrar').click(); });

function sair(expirou) {
  if (!expirou) api('/logout', { method: 'POST' }).catch(() => {});
  localStorage.removeItem('crm_token'); TOKEN = ''; EU = null;
  // sem sessão não há o que lembrar, e o som não pode ficar tocando na tela de login
  clearInterval(LEMBRETES.timer);
  clearInterval(RELOGIO_TIMER);
  tirarLembreteDaTela();
  $('#app').classList.add('hide'); $('#login').classList.remove('hide');
  if (expirou) $('#loginErro').textContent = 'Sessão expirada. Entre novamente.';
}
$('#btnSair').onclick = () => sair(false);

/* ---------- olho ----------
   Atende presencial: o paciente vê o monitor. Um clique embaça faturamento,
   valores e totais; o que é do próprio paciente continua à mostra. */
function alternarSigilo(ligar) {
  const on = ligar === undefined ? !document.body.classList.contains('sigilo') : ligar;
  document.body.classList.toggle('sigilo', on);
  const b = $('#olho');
  if (b) {
    b.classList.toggle('on', on);
    b.innerHTML = on ? '🙈 Mostrar valores' : '👁 Ocultar valores';
    b.title = on ? 'Mostrar os valores de novo' : 'Ocultar os valores da tela';
  }
  try { localStorage.setItem('crm_sigilo', on ? '1' : '0'); } catch { /* navegador trancado */ }
}
$('#olho').onclick = () => alternarSigilo();

/* ---------- scroll não mexe em data, hora nem número ----------
   Ele preenche a data e rola a página; o cursor estava sobre o campo e o
   navegador trocava o valor sem ele ver. Teclado e setas seguem funcionando. */
addEventListener('wheel', (ev) => {
  const a = document.activeElement;
  if (!a || a !== ev.target) return;
  if (!/^(date|time|datetime-local|month|week|number)$/.test(a.type || '')) return;
  a.blur();                       // tira o foco: sem foco o navegador não altera
}, { passive: true, capture: true });

async function entrarApp() {
  $('#login').classList.add('hide'); $('#app').classList.remove('hide');
  PLANOS = (await api('/planos')).planos;
  await carregarObjetivos(true);
  iniciarTarefas();
  iniciarLembretes();
  iniciarRelogios();
  try { alternarSigilo(localStorage.getItem('crm_sigilo') === '1'); } catch { /* idem */ }
  conferirBanco();
  irPara('home');
}

$$('#nav button').forEach((b) => { b.onclick = () => irPara(b.dataset.tela); });
function irPara(t) {
  TELA = t;
  $$('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.tela === t));
  ({ home: telaHome, funil: telaFunil, pacientes: telaPacientes, agenda: telaAgenda,
     financeiro: telaFinanceiro, whatsapp: telaWhatsapp, planos: telaPlanos,
     conversores: telaConversores, config: telaConfig }[t])();
}

/* ==========================================================
   HOME — o dia do Luca
   ========================================================== */
async function telaHome() {
  $('#tela').innerHTML = '<p class="vazio">Carregando…</p>';
  await api('/funil/sincronizar', { method: 'POST', body: {} }).catch(() => {});
  const d = await api('/home');
  CACHE.home = d;

  const h = d.hoje;
  const atrasadas = d.cobrancas.filter((c) => c.situacao === 'atrasada');
  const deHoje = d.cobrancas.filter((c) => c.situacao === 'hoje');
  const proximas = d.cobrancas.filter((c) => c.situacao === 'proxima');
  const callsHoje = d.calls.filter((c) => c.dias <= 0);
  const compHoje = (d.agenda || []).filter((a) => String(a.inicio || '').slice(0, 10) <= h);

  // o contador do menu é só o que precisa de ação HOJE
  const agir = callsHoje.length + compHoje.length + d.follow_venda.length
    + atrasadas.length + deHoje.length;
  const bd = $('#bdHome');
  if (agir) { bd.textContent = agir; bd.classList.remove('hide'); } else bd.classList.add('hide');
  const bdF = $('#bdFunil');
  const noFunil = d.calls.length + d.follow_venda.length + d.renovacoes.length;
  if (noFunil) { bdF.textContent = noFunil; bdF.classList.remove('hide'); } else bdF.classList.add('hide');

  const cont = (s) => (d.status.find((x) => x.status === s) || {}).c || 0;
  const fm = d.funil_mes || {};
  const decididas = Number(fm.fechou || 0) + Number(fm.perdeu || 0);
  const taxa = decididas ? Math.round((Number(fm.fechou || 0) / decididas) * 100) : null;

  const recMes = d.recebido_mes.reduce((s, r) => s + Number(r.total_brl || 0), 0);
  const recAnt = Number(d.recebido_mes_anterior || 0);
  const varMes = recAnt ? Math.round(((recMes - recAnt) / recAnt) * 100) : null;
  const receberLinhas = d.a_receber.map((r) => `${money(r.total, r.moeda)}`).join(' · ') || '—';

  const prim = (n) => esc((n || '').split(' ')[0]);

  const linhaCall = (c) => `
    <div class="linha-aviso">
      <span class="tag ${c.dias < 0 ? 'atrasada' : c.dias === 0 ? 'hoje' : 'proxima'}">
        ${c.dias < 0 ? 'atrasada' : c.dias === 0 ? horaBR(c.call_em) || 'hoje' : dataBR(c.call_em)}</span>
      <div class="txt"><b><span class="de-onde venda">Call de venda</span> ${nomeCompleto(c)}</b>
        <small>${esc(c.origem || 'Direct')}${c.objetivo ? ' · ' + esc(c.objetivo) : ''}${c.valor_previsto ? ' · ' + money(c.valor_previsto, c.moeda) : ''}</small></div>
      <button class="btn zap mini" onclick="waEnviar(${c.paciente_id},'followup_venda',{data_call:'${dataBR(c.call_em)}',hora_call:'${horaBR(c.call_em)}'},telaHome)">WhatsApp</button>
      <button class="btn mini" onclick="resultadoCall(${c.id})">Resultado</button>
    </div>`;

  const linhaFollow = (f) => `
    <div class="linha-aviso">
      <span class="tag ${f.dias < 0 ? 'atrasada' : 'hoje'}">${f.dias < 0 ? Math.abs(f.dias) + 'd atraso' : 'hoje'}</span>
      <div class="txt"><b>${nomeCompleto(f)}</b>
        <small>${f.tipo === 'renovacao' ? 'Renovação' : 'Não fechou na call'}${f.motivo ? ' · ' + esc(f.motivo) : ''}${f.obs ? ' · ' + esc(f.obs.slice(0, 50)) : ''}</small></div>
      <button class="btn zap mini" onclick="waEnviar(${f.paciente_id},'followup_venda',{},telaHome)">WhatsApp</button>
      <button class="btn mini" onclick="resultadoCall(${f.id})">Resultado</button>
    </div>`;

  const linhaCob = (c) => `
    <div class="linha-aviso">
      <span class="tag ${c.situacao}">${c.situacao === 'atrasada' ? Math.abs(c.dias) + 'd atraso' : c.situacao === 'hoje' ? 'hoje' : 'em ' + c.dias + 'd'}</span>
      <div class="txt"><b>${nomeCompleto(c)}</b>
        <small>Parcela ${c.numero}/${c.total} · ${money(c.valor - c.pago, c.moeda)} · vence ${dataBR(c.vencimento)}</small></div>
      <button class="btn zap mini" onclick="waEnviar(${c.paciente_id},'cobranca_manual',{parcela:'${c.numero}/${c.total}',valor:'${money(c.valor - c.pago, c.moeda)}',vencimento:'${dataBR(c.vencimento)}',ref:{ref_tipo:'parcela',ref_id:${c.id}}},telaHome)">WhatsApp</button>
      <button class="btn mini" onclick="abrirPagamento(${c.paciente_id},${c.id},${c.valor - c.pago},'${c.moeda}',null,'${esc(c.vencimento || '')}')">Receber</button>
    </div>`;

  /* "Renovações em aberto" dizia "12d · a_abordar" — contagem sem unidade e o
     nome interno da etapa. Agora diz em português quando o plano acaba e o que
     fazer: falar, fechar a renovação ou marcar que não vai renovar. */
  const linhaRen = (r) => {
    const d = r.dias;
    const venceu = d != null && d < 0;
    const quando = d == null ? 'sem data'
      : venceu ? `venceu há ${Math.abs(d)} dia${Math.abs(d) === 1 ? '' : 's'}`
        : d === 0 ? 'vence hoje'
          : `vence em ${d} dia${d === 1 ? '' : 's'}`;
    return `
    <div class="linha-aviso">
      <span class="tag ${venceu || (d != null && d <= 7) ? 'atrasada' : 'hoje'}"
        style="white-space:nowrap">${quando}</span>
      <div class="txt"><b>${nomeCompleto(r)}</b>
        <small>${esc(r.codigo_plano || 'Plano')} acaba em ${dataBR(r.data_final)}${
  r.valor_cobrado ? ` · pagava ${money(r.valor_cobrado, r.moeda_contrato || r.moeda || 'BRL')}` : ''}
          ${r.etapa && r.etapa !== 'a_abordar'
    ? ` · <b>${esc(ROTULO_ETAPA[r.etapa] || r.etapa)}</b>` : ' · ainda não falou com ele'}</small></div>
      <button class="btn zap mini" onclick="waEnviar(${r.paciente_id},'followup_venda',{plano:'${esc(r.codigo_plano || '')}',data_fim:'${dataBR(r.data_final)}'},telaHome)">Falar</button>
      <button class="btn mini" title="Lançar o plano novo deste paciente"
        onclick="abrirContrato(${r.paciente_id})">Renovou</button>
      <button class="btn mini ghost" title="Registrar que não vai renovar"
        onclick="resultadoCall(${r.id})">Não vai</button>
    </div>`;
  };

  /* Aniversário é a mensagem mais barata de mandar e a que mais rende: ele
     lembra de quem está pagando. Fica no mesmo formato de "Renovações em
     aberto" porque é a mesma leitura — quem eu falo com hoje. O envio é por
     clique, com o texto aberto antes, nunca automático. */
  const linhaAniv = (a) => `
    <div class="linha-aviso">
      <span class="tag ${a.em === 0 ? 'atrasada' : 'hoje'}">${
        a.em === 0 ? 'hoje' : a.em === 1 ? 'amanhã' : dataBR(a.quando).slice(0, 5)}</span>
      <div class="txt"><b>${nomeCompleto(a)}</b>
        <small>${a.em > 1 ? diaDaSemana(a.quando) + ' · ' : ''}${
          a.faz ? `faz ${a.faz} anos` : 'aniversário'}${
          a.pais ? ' · ' + esc(a.pais) : ''}</small></div>
      <button class="btn zap mini" onclick="felicitar(${a.id})">WhatsApp</button>
      <button class="btn mini ghost" onclick="abrirPaciente(${a.id})">Ficha</button>
    </div>`;

  const linhaAg = (a) => {
    const cor = CORES_COMPROMISSO[a.status] || CORES_COMPROMISSO.marcado;
    const quem = a.paciente_apelido || a.paciente_nome;
    const arroba = perfilInsta(a.paciente_instagram);
    return `<div class="linha-aviso">
      <span class="tag" style="background:${cor.bg};color:${cor.txt}">${horaBR(a.inicio) || 'dia todo'}</span>
      <div class="txt">
        <b><span class="de-onde agenda">${ROTULO_COMP[a.tipo] || 'Agenda'}</span>
          ${esc(a.titulo)}${quem ? ` · ${esc(quem)}` : ''}</b>
        <small>${dataBR(a.inicio)}${a.local ? ' · ' + esc(a.local) : ''}${
          arroba ? ` · <a href="${arroba.url}" target="_blank" rel="noopener">${esc(arroba.arroba)}</a>` : ''}</small></div>
      <button class="btn mini ghost" onclick="abrirCompromisso(${a.id})">Abrir</button>
      ${a.paciente_id ? `<button class="btn mini ghost" onclick="abrirPaciente(${a.paciente_id})">Ficha</button>` : ''}
    </div>`;
  };

  const linhaFicha = (f) => `
    <div class="linha-aviso">
      <span class="tag ${f.dias > 3 ? 'atrasada' : 'hoje'}">${f.dias <= 0 ? 'hoje' : f.dias + 'd'}</span>
      <div class="txt"><b>${nomeCompleto(f)}</b>
        <small>Fechou ${esc(f.codigo_plano || 'o plano')} em ${dataBR(f.data_inicial)} · formulário ainda não respondido</small></div>
      <button class="btn zap mini" onclick="reenviarFicha(${f.paciente_id})">Mandar o link</button>
      <button class="btn mini ghost" onclick="abrirPaciente(${f.paciente_id})">Ficha</button>
      <button class="btn mini ghost" title="Tirar daqui — ele não vai responder"
        onclick="dispensarFicha(${f.paciente_id})"
        style="color:var(--txt-2)">Dispensar</button>
    </div>`;

  /* Call do funil e compromisso da agenda são coisas diferentes no banco, mas
     o dia dele é um só: na tela de início vão juntos, em ordem de hora, com
     uma etiqueta dizendo o que é cada um. */
  const ROTULO_COMP = { consulta: 'Consulta', followup: 'Follow-up',
    cobranca: 'Cobrança', pessoal: 'Pessoal' };

  const doDia = [
    ...d.calls.map((c) => ({
      ord: c.call_em || '', quando: c.call_em, atrasado: c.dias < 0,
      hoje: c.dias <= 0, html: linhaCall(c),
    })),
    ...(d.agenda || []).map((a) => ({
      ord: a.inicio || '', quando: a.inicio, atrasado: false,
      hoje: String(a.inicio || '').slice(0, 10) <= h, html: linhaAg(a),
    })),
  ].sort((x, y) => String(x.ord).localeCompare(String(y.ord)));

  const agendaHoje = doDia.filter((x) => x.hoje);
  const agendaDepois = doDia.filter((x) => !x.hoje);

  /* Cada bloco recolhe pela setinha, e o que ele recolhe fica recolhido na
     próxima vez que abrir o Início. Com cobrança, agenda, follow-up, renovação
     e aniversário na mesma página, o que importa para ele num dia empurra o
     resto para o fim da rolagem. */
  const bloco = (titulo, itens, render, vazio, destaque) => {
    const chave = 'home_' + semAcento(titulo).replace(/[^a-z0-9]+/g, '_');
    const fechado = RECOLHIDOS.has(chave);
    return `
    <div class="card bloco-home${fechado ? ' fechado' : ''}" data-bloco="${chave}"
      ${destaque && itens.length ? 'style="border-color:var(--ouro);border-width:2px"' : ''}>
      <h3 onclick="recolherBloco('${chave}')" title="${fechado ? 'Abrir' : 'Recolher'}">
        <span class="seta" aria-hidden="true">▾</span>
        ${titulo} ${itens.length ? `<span class="tag" style="margin-left:6px">${itens.length}</span>` : ''}
      </h3>
      <div class="bloco-corpo">
        ${itens.length ? itens.map(render).join('') : `<p class="vazio">${vazio}</p>`}
      </div>
    </div>`;
  };

  $('#tela').innerHTML = `
    <div id="formNovos"></div>
    <div class="topo">
      <div><h1>Início</h1><p>${new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' })}</p></div>
      <div class="dir">
        <button class="btn ghost" onclick="irPara('agenda')">Agenda</button>
        <button class="btn ghost" onclick="abrirCalculadora()">Calculadora</button>
        <button class="btn ghost" onclick="abrirCompromisso()">+ Compromisso</button>
        <button class="btn ghost" onclick="novoLead()">+ Lead</button>
        <button class="btn ghost" onclick="abrirPaciente()">+ Paciente</button>
        <button class="btn ouro" onclick="linkFormulario()">Link do formulário</button>
      </div>
    </div>

    <div class="grid g4" style="margin-bottom:16px">
      <div ${verCard('fechamento')}><span>Fechamento do mês</span>
        <b class="sigiloso">${taxa != null ? taxa + '%' : '—'}</b>
        <small style="color:var(--txt-2)">${fm.fechou || 0} de ${decididas || 0} calls decididas</small></div>
      <div ${verCard('recebido')}><span>Recebido no mês</span>
        <b style="font-size:21px" class="sigiloso">${money(recMes, 'BRL')}</b>
        <small class="sigiloso" style="color:${varMes == null ? 'var(--txt-2)' : varMes >= 0 ? 'var(--ok)' : 'var(--erro)'}">
          ${varMes == null ? 'sem base anterior' : `${varMes >= 0 ? '+' : ''}${varMes}% vs mês passado`}</small></div>
      <div ${verCard('a_receber')}><span>A receber</span>
        <b style="font-size:17px;line-height:1.4" class="sigiloso">${receberLinhas}</b>
        <small style="color:var(--txt-2)">${d.a_receber.reduce((s, r) => s + Number(r.qtd || 0), 0)} parcelas</small></div>
      <div ${verCard('ativos')}><span>Pacientes ativos</span>
        <b>${cont('ativo')}</b>
        <small style="color:${d.renovacoes.length ? 'var(--alerta)' : 'var(--txt-2)'}">
          ${d.renovacoes.length} em renovação</small></div>
    </div>

    <div class="blocos-home">
      ${bloco('Hoje — calls e compromissos', agendaHoje, (x) => x.html,
        'Nada marcado para hoje. Hora de prospectar.', true)}
      ${bloco('Follow-ups combinados para hoje', d.follow_venda, linhaFollow,
        'Nenhum follow-up para hoje.', true)}
      ${bloco('Cobranças', [...atrasadas, ...deHoje, ...proximas], linhaCob,
        'Nada a cobrar nos próximos 7 dias.')}
      ${bloco('Renovações em aberto', d.renovacoes, linhaRen,
        'Nenhum plano terminando nos próximos 30 dias.')}
      ${bloco('Aniversários da semana', d.aniversarios || [], linhaAniv,
        'Nenhum aniversário nos próximos 7 dias.')}
      ${bloco('Vendeu e falta a ficha', d.esperando_ficha || [], linhaFicha,
        'Todo mundo que fechou já respondeu o formulário.', true)}
      ${bloco('Próximos 7 dias', agendaDepois, (x) => x.html,
        'Nada marcado para os próximos dias.')}
      ${bloco('Pacientes sem consulta recente', d.followups, (f) => `
        <div class="linha-aviso">
          <span class="tag ${f.dias_sem_registro > 30 ? 'atrasada' : 'hoje'}">${f.dias_sem_registro}d</span>
          <div class="txt"><b>${nomeCompleto(f)}</b>
            <small>Última consulta em ${dataBR(f.ultima)}</small></div>
          <button class="btn mini" onclick="abrirConsulta(${f.id})">Nova ficha</button>
        </div>`, 'Acompanhamento em dia.')}
    </div>`;

  pintarFormulariosNovos();
}

/* ---------- formulário recém-preenchido, esperando o ok ----------
   Quando um paciente responde a anamnese, a ficha não entra no fluxo
   sozinha: fica em destaque no topo do Início até o Luca conferir e
   liberar. É a primeira coisa que ele vê ao abrir o sistema. */
async function pintarFormulariosNovos() {
  const alvo = $('#formNovos');
  if (!alvo) return;
  let d;
  try { d = await api('/anamneses/novas'); } catch { return; }
  const l = d.linhas || [];
  if (!l.length) { alvo.innerHTML = ''; return; }
  alvo.innerHTML = `
    <div class="card novo-form">
      <h3>Formulário novo
        <span class="tag" style="margin-left:6px">${l.length}</span>
        <small style="font-weight:500;color:var(--txt-2);margin-left:8px">
          respondido agora, esperando o seu ok</small></h3>
      ${l.map((a) => `
        <div class="linha-aviso">
          <span class="tag hoje">${a.respondido_em ? dataBR(a.respondido_em) : 'hoje'}</span>
          <div class="txt">
            <b>${esc(a.nome || a.paciente_nome || 'sem nome')}
              ${a.cod ? `<span class="cod">COD ${esc(a.cod)}</span>` : ''}</b>
            <small>${esc(a.email || '')}${a.origem ? ' · formulário ' + esc(a.origem) : ''}</small></div>
          ${a.paciente_id ? `<button class="btn mini ghost"
            onclick="abrirPaciente(${a.paciente_id},'anamnese')">Ver respostas</button>` : ''}
          <button class="btn mini ghost" onclick="liberarAnamnese(${a.id})">Liberar</button>
        </div>`).join('')}
    </div>`;
}

/* "Vendeu e falta a ficha" é quem tem link de formulário aberto e nenhuma
   anamnese. Dispensar apaga o link: sai da lista e o link pendente morre. */
async function dispensarFicha(pacienteId) {
  if (!confirm('Tirar este paciente da lista? O link de formulário que ele '
    + 'recebeu deixa de valer. O cadastro e o contrato continuam.')) return;
  try {
    await api(`/pacientes/${pacienteId}/dispensar-ficha`, { method: 'POST', body: {} });
  } catch (e) { return toast(e.message); }
  toast('Tirado da lista');
  telaHome();
}

async function liberarAnamnese(id, calado) {
  try { await api('/anamneses/' + id + '/liberar', { method: 'POST', body: {} }); }
  catch (e) { toast(e.message); return false; }
  if (!calado) { toast('Formulário liberado'); pintarFormulariosNovos(); }
  return true;
}

/* Liberar e depois ir procurar o paciente para montar o plano eram dois
   caminhos para a mesma intenção. Quem responde o formulário é quem está
   esperando plano, então este botão faz os dois de uma vez. */
async function montarPlano(anamneseId, pacienteId) {
  if (!(await liberarAnamnese(anamneseId, true))) return;
  pintarFormulariosNovos();
  abrirConsulta(pacienteId);
}


/* Qual código esta aba está rodando. O navegador guarda o app.js e continua
   servindo o antigo mesmo depois de publicar: o sistema no ar fica novo e a
   tela, velha — e de fora as duas coisas parecem iguais. Com a versão escrita
   aqui, dá para saber em dois segundos se o que está na tela é o que subiu. */
function versaoDoApp() {
  const s = [...document.querySelectorAll('script')]
    .map((x) => x.getAttribute('src') || '')
    .find((x) => x.includes('app.js'));
  const m = /[?&]v=([^&]+)/.exec(s || '');
  return m ? decodeURIComponent(m[1]) : 'sem versão';
}

/* Apagar paciente. Pede o nome digitado em vez de "tem certeza?": vai embora
   consulta, anamnese, contrato, parcela, pagamento e anexo, e não tem desfazer.
   Para a mesma pessoa em dois cadastros, unir é melhor — e a tela diz isso. */
async function excluirPaciente(id) {
  let d;
  try { d = await api('/pacientes/' + id); } catch (e) { return toast(e.message); }
  const p = d.paciente;
  const quanto = [
    [(d.consultas || []).length, 'consulta', 'consultas'],
    [d.anamnese ? 1 : 0, 'anamnese', 'anamneses'],
    [(d.contratos || []).length, 'contrato', 'contratos'],
    [(d.parcelas || []).length, 'parcela', 'parcelas'],
    [(d.pagamentos || []).length, 'pagamento', 'pagamentos'],
    [(d.anexos || []).length, 'anexo', 'anexos'],
  ].filter(([n]) => n > 0).map(([n, s, pl]) => `${n} ${n === 1 ? s : pl}`);

  modal('Excluir ' + nomeCompleto(p), `
    <p class="dica" style="color:var(--erro)">Isto apaga o paciente e tudo dele.
      Não tem desfazer.</p>
    ${quanto.length ? `<p style="font-size:13.5px;margin:0 0 10px">
      Vai embora junto: <b>${quanto.join(', ')}</b>.</p>` : ''}
    <p style="font-size:13px;color:var(--txt-2);margin:0 0 12px">
      É a mesma pessoa em dois cadastros? Então <b>Unificar cadastros</b> é melhor:
      junta o histórico e a busca continua achando pelo nome e pelo COD antigos.</p>
    <label>Para confirmar, escreva <b>DELETAR</b></label>
    <input id="exNome" autocomplete="off" placeholder="DELETAR"
      style="text-transform:uppercase;letter-spacing:.5px">`, `
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
    <button class="btn ghost" onclick="fecharModal(true);telaUnificar()">Unificar em vez disso</button>
    <button class="btn" id="exOk" disabled
      style="background:var(--erro);border-color:var(--erro);color:#fff">Apagar</button>`,
  { empilhar: true });

  const campo = $('#exNome'), bt = $('#exOk');
  const igual = () => campo.value.trim().toUpperCase() === 'DELETAR';
  campo.oninput = () => { bt.disabled = !igual(); };
  campo.focus();
  bt.onclick = async () => {
    bt.disabled = true;
    try {
      await api('/pacientes/' + id, { method: 'DELETE', body: { confirmar: campo.value } });
      fecharModal(true); fecharModal(true);      // fecha a confirmação e a ficha
      toast('Paciente excluído');
      CACHE.pacientes = null;
      if (TELA === 'pacientes') carregarPacientes(true); else telaHome();
    } catch (e) { bt.disabled = false; toast(e.message); }
  };
}

/* Clicar na hora mostra quem mais está naquele fuso. Serve para agrupar as
   calls do dia: se já vai falar com um de Orlando às 10h de lá, fala com os
   outros na sequência. */
/* Mudar a situação sem abrir a ficha. Ele encerra vários seguidos nessa
   limpeza, então grava na hora e oferece desfazer — perguntar "tem certeza"
   sessenta vezes seguidas seria pior que o erro que evitaria. */
async function mudarSituacao(pacienteId, novo, alvo) {
  const antes = alvo ? alvo.dataset.antes : null;
  let r;
  try {
    r = await api(`/pacientes/${pacienteId}/status`, { method: 'POST', body: { status: novo } });
  } catch (e) {
    if (alvo && antes) alvo.value = antes;
    return toast(e.message);
  }
  if (alvo) {
    alvo.className = `sit-sel tag ${novo}`;
    alvo.dataset.antes = novo;
    const linha = alvo.closest('tr');
    if (linha) { linha.classList.add('mudou'); setTimeout(() => linha.classList.remove('mudou'), 1200); }
  }
  CACHE.pacientes = null;
  toast(`${r.de} → ${novo}`, {
    acao: 'desfazer',
    aoClicar: async () => {
      try {
        await api(`/pacientes/${pacienteId}/status`, { method: 'POST', body: { status: r.de } });
      } catch (e) { return toast(e.message); }
      if (alvo) { alvo.value = r.de; alvo.className = `sit-sel tag ${r.de}`; alvo.dataset.antes = r.de; }
      CACHE.pacientes = null;
      toast('Desfeito');
    },
  });
}

async function verFuso(fuso) {
  if (!fuso) return;
  const rotulo = (FUSOS_COMUNS.find(([k]) => k === fuso) || [, fuso])[1];
  modal(`Quem está em ${rotulo}`, `
    <p class="dica">Agora são <b>${horaNoFuso(fuso)}</b> lá.</p>
    <label style="display:flex;gap:8px;align-items:center;cursor:pointer;font-weight:600;
      margin:0 0 10px"><input type="checkbox" id="fzAtivos" checked style="width:auto">
      <span>Mostrar só os ativos</span></label>
    <div id="fzLista"><p class="vazio">carregando…</p></div>`, `
    <button class="btn ghost" onclick="fecharModal()">Fechar</button>`, { empilhar: true });

  /* A lista serve para decidir a quem falar agora, então abre nos ativos. Mas
     ele também procura aqui quem já foi paciente naquela cidade, e aí o filtro
     tem de sair do caminho. */
  async function pintar() {
    const soAtivos = $('#fzAtivos').checked;
    const alvo = $('#fzLista');
    alvo.innerHTML = '<p class="vazio">carregando…</p>';
    let l = [];
    try {
      l = (await api('/pacientes?fuso=' + encodeURIComponent(fuso)
        + (soAtivos ? '&status=ativo' : '') + '&limite=300')).pacientes || [];
    } catch (e) { alvo.innerHTML = `<p class="vazio">${esc(e.message)}</p>`; return; }
    if (!l.length) {
      alvo.innerHTML = `<p class="vazio">Nenhum paciente${
        soAtivos ? ' ativo' : ''} neste fuso.</p>`;
      return;
    }
    /* A coluna do plano é o que faz ele decidir. Ativo com plano que acabou há
       meses é quase sempre alguém que ele encerrou e não registrou — e sem
       isso na tela ele teria de abrir ficha por ficha para descobrir. */
    const venceu = (p) => {
      const f = String(p.data_final || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return { txt: 'sem contrato', velho: true };
      const d = Math.round((new Date(f) - new Date(hojeISO())) / 86400000);
      if (d >= 0) return { txt: `até ${dataBR(f)}`, velho: false };
      const meses = Math.floor(Math.abs(d) / 30);
      return { txt: meses >= 1 ? `acabou há ${meses} ${meses === 1 ? 'mês' : 'meses'}`
        : `acabou há ${Math.abs(d)} dia${Math.abs(d) === 1 ? '' : 's'}`, velho: true };
    };

    alvo.innerHTML = `
      <p class="dica" style="margin-top:0">${l.length} paciente${l.length === 1 ? '' : 's'}${
  soAtivos ? ' ativo' + (l.length === 1 ? '' : 's') : ''}.
        A situação muda aqui mesmo, sem abrir a ficha.</p>
      <div class="det-lista"><table><thead><tr>
        <th>Paciente</th><th>Cidade</th><th>Plano</th><th>Situação</th><th></th>
      </tr></thead><tbody>${l.map((p) => {
    const v = venceu(p);
    return `<tr data-pac="${p.id}">
        <td>${nomeCompleto(p)}</td>
        <td>${esc(p.cidade || p.pais || '—')}</td>
        <td><small class="${v.velho ? 'venceu' : ''}">${esc(v.txt)}</small></td>
        <td><select class="sit-sel tag ${p.status}" data-pac="${p.id}"
          data-antes="${esc(p.status || '')}"
          onchange="mudarSituacao(${p.id},this.value,this)">
          ${STATUS.map((s) => `<option${s === p.status ? ' selected' : ''}>${s}</option>`).join('')}
        </select></td>
        <td style="text-align:right"><button class="btn mini ghost"
          onclick="fecharModal(true);abrirPaciente(${p.id})">Ficha</button></td>
      </tr>`;
  }).join('')}</tbody></table></div>`;
  }
  $('#fzAtivos').onchange = pintar;
  pintar();
}

/* ---------- parabéns, com o texto à vista antes de sair ----------
   A mensagem padrão fica em Configurações e dá para mudar aqui na hora. Nada
   é enviado sozinho: parabéns automático se reconhece de longe e o efeito vira
   o contrário do pretendido. */
const FRASE_ANIVER_PADRAO = 'Parabéns, {nome}! Muita saúde e um ano excelente '
  + 'pra você. Tamo junto nessa jornada!';

async function felicitar(pacienteId) {
  if (!CACHE.settings) {
    try { CACHE.settings = (await api('/settings')).settings; } catch { CACHE.settings = {}; }
  }
  let p;
  try { p = (await api('/pacientes/' + pacienteId)).paciente; } catch (e) { return toast(e.message); }

  const primeiro = String(p.apelido || p.nome || '').trim().split(/\s+/)[0] || '';
  const base = (CACHE.settings.frase_aniversario || FRASE_ANIVER_PADRAO)
    .replace(/\{nome\}/g, primeiro);

  modal('Parabéns para ' + nomeCompleto(p), `
    <p class="dica">Confira o texto antes de mandar. Para mudar o padrão:
      Configurações → Listas e textos.</p>
    <label>Mensagem</label>
    <textarea id="anMsg" style="min-height:96px">${esc(base)}</textarea>
    <div style="margin-top:12px"><label>WhatsApp</label>
      <input id="anTel" value="${esc(p.telefone || '')}" placeholder="+55 51 99999-9999"></div>`, `
    <button class="btn ghost" onclick="fecharModal()">Fechar</button>
    <button class="btn ghost mini" id="anCopiar">Copiar</button>
    <button class="btn zap" id="anZap">Mandar no WhatsApp</button>`, { empilhar: true });

  $('#anCopiar').onclick = () => {
    navigator.clipboard.writeText($('#anMsg').value); toast('Mensagem copiada');
  };
  $('#anZap').onclick = () => {
    const t = $('#anTel').value.trim();
    if (!t) return toast('Sem telefone no cadastro — escreva o número.');
    zap(t, $('#anMsg').value);
    fecharModal(true);
  };
}

/* ---------- link único do formulário ----------
   Antes a entrada era o pré-cadastro: o Luca registrava a venda na call com um
   rótulo provisório ("Keke - Amiga Gessy") e mandava um link só daquele
   paciente. O rótulo acabava virando o nome na ficha e ninguém sabia quem era
   a pessoa de verdade, além de render cadastro duplicado.

   Agora é um link só, fixo, para qualquer pessoa: ela preenche, o cadastro
   nasce com o nome que ela mesma escreveu, e a venda é registrada na ficha
   depois (botão de contrato), onde dá para conferir com quem se está falando. */
async function linkFormulario() {
  if (!CACHE.settings) {
    try { CACHE.settings = (await api('/settings')).settings; } catch { CACHE.settings = {}; }
  }
  // respeita o domínio próprio configurado (form.lucaternes.com.br)
  const dom = String((CACHE.settings || {}).form_dominio || '').trim().replace(/\/+$/, '');
  const url = dom
    ? (/^https?:\/\//.test(dom) ? dom : 'https://' + dom)
    : location.origin + '/form/';
  modal('Link do formulário', `
    <p class="dica">Este link é fixo e serve para qualquer pessoa. Quem preencher
      entra como cadastro novo, com o nome que ela mesma escrever, e aparece em
      <b>Formulário novo</b> na tela inicial esperando o seu ok.</p>
    <label>Link</label>
    <input id="lfLink" readonly onclick="this.select()" value="${esc(url)}"
      style="font-family:ui-monospace,monospace;font-size:12.5px">
    <label style="margin-top:12px">Mensagem de envio</label>
    <textarea id="lfMsg" style="min-height:92px"></textarea>
    <small style="display:block;color:var(--txt-2);margin-top:4px">
      Dá para editar aqui antes de mandar. Para mudar o texto padrão:
      Configurações → Listas e textos.</small>
    <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">
      <button class="btn ghost mini" id="lfCopiarLink">Copiar o link</button>
      <button class="btn ghost mini" id="lfCopiarMsg">Copiar a mensagem</button>
      <a class="btn ghost mini" href="${esc(url)}" target="_blank" rel="noopener"
        style="text-decoration:none">Abrir o formulário</a>
    </div>
    <div style="margin-top:14px">
      <label>Mandar no WhatsApp para</label>
      <input id="lfTel" placeholder="+55 51 99999-9999">
      <button class="btn zap mini" id="lfZap" style="margin-top:8px">Mandar no WhatsApp</button>
    </div>`, `
    <button class="btn ghost" onclick="fecharModal()">Fechar</button>`);

  const base = (CACHE.settings && CACHE.settings.form_frase_envio) || FRASE_ENVIO_PADRAO;
  $('#lfMsg').value = base.replace('{link}', url);
  $('#lfCopiarLink').onclick = () => {
    navigator.clipboard.writeText(url); toast('Link copiado');
  };
  $('#lfCopiarMsg').onclick = () => {
    navigator.clipboard.writeText($('#lfMsg').value); toast('Mensagem copiada');
  };
  $('#lfZap').onclick = () => {
    const t = $('#lfTel').value.trim();
    if (!t) return toast('Escreva o número.');
    zap(t, $('#lfMsg').value);
  };
}

const FRASE_ENVIO_PADRAO = 'Oi! Que bom ter você comigo. Preenche essa ficha '
  + 'pra mim que é por ela que eu monto o seu plano: {link}';

/* Ele fechou, pagou e não preencheu. Isto reaproveita o link que já existe
   e abre o WhatsApp com a cobrança pronta. */
async function reenviarFicha(pacienteId) {
  try {
    const r = await api(`/pacientes/${pacienteId}/anamnese-link`, { method: 'POST', body: {} });
    const p = (await api('/pacientes/' + pacienteId)).paciente;
    mostrarLinkPreCadastro({ ...r, paciente_id: pacienteId, cod: p.cod, reenvio: true },
      p.nome, p.telefone);
  } catch (e) { toast(e.message); }
}

function mostrarLinkPreCadastro(r, nome, telefone) {
  // sem nome de verdade, cumprimentar pelo rótulo provisório seria "Oi Sem!"
  const bruto = String(nome || '').trim();
  const primeiro = (r.sem_nome || /^sem nome/i.test(bruto)) ? '' : bruto.split(/\s+/)[0];
  modal(r.reenvio ? 'Mandar o formulário de novo' : 'Pronto — agora mande o formulário', `
    <p style="font-size:13.5px;color:var(--txt-2);margin:0 0 14px">
      ${r.reenvio
        ? `<b>${esc(nome)}</b>${r.cod ? ` (COD ${esc(r.cod)})` : ''} ainda não respondeu.
           Este é o mesmo link de antes — continua valendo.`
        : r.sem_nome
          ? `Venda registrada no <b>COD ${esc(r.cod)}</b>, com o contrato e as parcelas
             criados. O nome entra sozinho quando ele responder o formulário.`
          : `<b>${esc(nome)}</b> entrou como paciente ativo${r.cod ? ` (COD ${esc(r.cod)})` : ''},
             com o contrato e as parcelas já criados. Falta só a ficha dele.`}</p>
    <label>Link do formulário</label>
    <input id="pcLink" readonly onclick="this.select()" value="${esc(r.link)}"
      style="font-family:ui-monospace,monospace;font-size:12.5px">
    <p style="font-size:12.5px;color:var(--txt-2);margin:8px 0 0">
      É só deste paciente e vale até ser respondido. O que ele responder cai
      direto nesta ficha — e o plano não aparece lá, fica só com você.</p>
    <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">
      <button class="btn ghost mini" onclick="navigator.clipboard.writeText($('#pcLink').value);toast('Link copiado')">Copiar</button>
      <a class="btn ghost mini" href="${esc(r.link)}" target="_blank" rel="noopener" style="text-decoration:none">Abrir</a>
      <button class="btn zap mini" id="pcZap">Mandar no WhatsApp</button>
    </div>`, `
    <button class="btn ghost" onclick="fecharModal(true);if(TELA==='home')telaHome();else if(TELA==='pacientes')carregarPacientes(true)">Fechar</button>
    <button class="btn ouro" onclick="fecharModal(true);abrirPaciente(${r.paciente_id})">Abrir a ficha</button>`);
  $('#pcZap').onclick = () => zap(telefone,
    `Oi${primeiro ? ' ' + primeiro : ''}! Que bom ter você comigo. Preenche essa ficha pra mim que é por ela que eu monto o seu plano: ${r.link}`);
}

/* ---------- detalhe de um card ----------
   O card dá o total; o Luca precisa saber de quem é. Clicar abre a lista
   das pessoas por trás do número, com atalho para a ficha e para cobrar. */
const verCard = (card, extra = '') =>
  `class="kpi clicavel" tabindex="0" role="button" title="Ver quem compõe este número"
   onclick="verDetalhe('${card}'${extra})" onkeydown="if(event.key==='Enter'||event.key===' ')
   {event.preventDefault();verDetalhe('${card}'${extra})}"`.replace(/\s+/g, ' ');

async function verDetalhe(card, de, ate) {
  const q = ['card=' + encodeURIComponent(card)];
  if (de) q.push('de=' + de);
  if (ate) q.push('ate=' + ate);
  let d;
  try { d = await api('/detalhe?' + q.join('&')); } catch (e) { return toast(e.message); }
  const l = d.linhas || [];

  const soma = l.reduce((t, x) => t + Number(x.valor || 0), 0);
  const mesmaMoeda = [...new Set(l.map((x) => x.moeda).filter(Boolean))];
  const rodape = card === 'ativos' ? `${l.length} paciente${l.length === 1 ? '' : 's'}`
    : `${l.length} linha${l.length === 1 ? '' : 's'}` +
      (mesmaMoeda.length === 1 ? ` · ${money(soma, mesmaMoeda[0])}` : '');

  const linha = (x) => {
    const quando = x.quando ? dataBR(x.quando) : '';
    const det = [x.detalhe && ROTULO_ETAPA[x.detalhe] ? ROTULO_ETAPA[x.detalhe] : x.detalhe,
      x.qtd > 1 ? x.qtd + ' pagamentos' : '',
      x.moedas && x.moedas !== 'BRL' ? 'em ' + x.moedas.split(',').join(' e ') : '']
      .filter(Boolean).join(' · ');
    return `
      <tr>
        <td>${nomeCompleto(x)}${det ? `<br><small style="color:var(--txt-2)">${esc(det)}</small>` : ''}</td>
        <td style="white-space:nowrap">${quando}</td>
        <td style="text-align:right;white-space:nowrap">
          ${x.valor != null && x.valor !== '' ? `<b class="sigiloso">${money(x.valor, x.moeda || 'BRL')}</b>` : '—'}</td>
        <td style="text-align:right;white-space:nowrap">
          <button class="btn mini ghost" onclick="fecharModal(true);abrirPaciente(${x.paciente_id})">Ficha</button>
          ${x.pagamento_id
            ? `<button class="btn mini ghost" onclick='fecharModal(true);corrigirPagamento(${
                x.paciente_id},${JSON.stringify({ id: x.pagamento_id, data: x.quando,
                valor: x.valor, moeda: x.moeda, forma: x.detalhe })
                .replace(/'/g, '&#39;')})'>Editar</button>
               <button class="btn mini ghost" style="color:var(--erro)"
                onclick="excluirPagamento(${x.pagamento_id})">Excluir</button>`
            : x.parcela_id ? `<button class="btn mini" onclick="fecharModal(true);abrirPagamento(${x.paciente_id},${x.parcela_id},${x.valor},'${x.moeda}',null,'${esc(x.quando || '')}')">Receber</button>` : ''}
        </td>
      </tr>`;
  };

  modal(d.titulo || 'Detalhe', `
    ${d.nota ? `<p class="dica">${esc(d.nota)}</p>` : ''}
    ${!l.length ? '<p class="vazio">Nada aqui no momento.</p>' : `
      <div class="det-lista"><table><thead><tr>
        <th>Paciente</th><th>Data</th><th style="text-align:right">Valor</th><th></th>
      </tr></thead><tbody>${l.map(linha).join('')}</tbody></table></div>
      <p class="dica" style="margin:10px 0 0">${rodape}</p>`}`, `
    <button class="btn ghost" onclick="fecharModal()">Fechar</button>`);
}

/* ==========================================================
   FUNIL — leads novos e renovações
   ========================================================== */
const ROTULO_ETAPA = {
  novo: 'Chegou no direct', call_agendada: 'Call agendada', follow_up: 'Follow-up',
  fechou: 'Fechou', perdido: 'Perdido',
  a_abordar: 'A abordar', abordado: 'Abordado', renovou: 'Renovou', saiu: 'Não renovou',
};
const COR_ETAPA = {
  novo: 'lead', call_agendada: 'hoje', follow_up: 'parceria', fechou: 'ativo', perdido: 'devendo',
  a_abordar: 'lead', abordado: 'hoje', renovou: 'ativo', saiu: 'devendo',
};
let FUNIL_TIPO = 'novo';

async function telaFunil() {
  $('#tela').innerHTML = '<p class="vazio">Carregando…</p>';
  await api('/funil/sincronizar', { method: 'POST', body: {} }).catch(() => {});
  const d = await api('/funil?tipo=' + FUNIL_TIPO);
  CACHE.motivos = d.motivos;
  const h = hojeISO();

  const abertas = d.etapas.filter((e) => !['fechou', 'perdido', 'renovou', 'saiu'].includes(e));
  const porEtapa = {};
  d.etapas.forEach((e) => { porEtapa[e] = []; });
  d.negociacoes.forEach((n) => { (porEtapa[n.etapa] = porEtapa[n.etapa] || []).push(n); });

  const ganhou = FUNIL_TIPO === 'novo' ? 'fechou' : 'renovou';
  const perdeu = FUNIL_TIPO === 'novo' ? 'perdido' : 'saiu';
  const emAberto = abertas.reduce((s, e) => s + porEtapa[e].length, 0);
  const valorAberto = abertas.reduce((s, e) =>
    s + porEtapa[e].reduce((a, n) => a + Number(n.valor_previsto || 0), 0), 0);
  const decididas = porEtapa[ganhou].length + porEtapa[perdeu].length;
  const taxa = decididas ? Math.round((porEtapa[ganhou].length / decididas) * 100) : null;
  const atrasados = d.negociacoes.filter((n) => n.atrasado).length;

  const card = (n) => `
    <div class="card" style="padding:11px;margin-bottom:8px;${n.atrasado ? 'border-color:var(--erro)' : ''}"
         onclick="abrirNegociacao(${n.id})">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
        ${n.cod ? `<span class="cod">${esc(n.cod)}</span>` : ''}
        <b style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(n.nome)}</b>
        ${n.valor_previsto ? `<span style="font-size:12.5px;font-weight:650">${money(n.valor_previsto, n.moeda)}</span>` : ''}
      </div>
      ${n.apelido ? `<div class="apelido" style="margin-bottom:3px">“${esc(n.apelido)}”</div>` : ''}
      <div style="font-size:12px;color:var(--txt-2);line-height:1.5">
        ${n.call_em && n.etapa === 'call_agendada' ? `Call ${dataBR(n.call_em)} ${horaBR(n.call_em)}<br>` : ''}
        ${n.proximo_contato ? `<span style="color:${n.atrasado ? 'var(--erro)' : 'var(--alerta)'};font-weight:650">
          Retomar ${dataBR(n.proximo_contato)}${n.atrasado ? ` (${Math.abs(n.dias_contato)}d atraso)` : ''}</span><br>` : ''}
        ${n.data_final ? `Plano ${esc(n.plano_anterior || '')} termina ${dataBR(n.data_final)}<br>` : ''}
        ${n.origem ? esc(n.origem) : ''}${n.objetivo ? ' · ' + esc(n.objetivo) : ''}
        ${n.motivo ? `<br><span style="color:var(--erro)">${esc(n.motivo)}</span>` : ''}
      </div>
    </div>`;

  const coluna = (e) => `
    <div style="min-width:0">
      <div style="display:flex;align-items:center;gap:7px;margin-bottom:9px;padding-bottom:7px;
                  border-bottom:2px solid var(--linha)">
        <b style="font-size:13px">${ROTULO_ETAPA[e]}</b>
        <span class="tag ${COR_ETAPA[e]}">${porEtapa[e].length}</span>
      </div>
      ${porEtapa[e].length ? porEtapa[e].map(card).join('')
        : '<p style="font-size:12.5px;color:var(--txt-2);padding:10px 0">—</p>'}
    </div>`;

  $('#tela').innerHTML = `
    <div class="topo">
      <div><h1>Funil</h1><p>${emAberto} em aberto${valorAberto ? ' · ' + money(valorAberto, 'BRL') + ' previstos' : ''}${atrasados ? ` · <b style="color:var(--erro)">${atrasados} com follow-up atrasado</b>` : ''}</p></div>
      <div class="dir">
        <button class="btn ghost" onclick="relatorioFunil()">Por que perde</button>
        <button class="btn ouro" onclick="novoLead()">+ Lead</button>
      </div>
    </div>

    <div class="abas" id="abasFunil">
      <button class="${FUNIL_TIPO === 'novo' ? 'on' : ''}" onclick="FUNIL_TIPO='novo';telaFunil()">Leads novos</button>
      <button class="${FUNIL_TIPO === 'renovacao' ? 'on' : ''}" onclick="FUNIL_TIPO='renovacao';telaFunil()">Renovações</button>
    </div>

    <div class="grid g3" style="margin-bottom:16px">
      <div class="kpi"><span>Em aberto</span><b>${emAberto}</b>
        <small style="color:var(--txt-2)">${money(valorAberto, 'BRL')} previstos</small></div>
      <div class="kpi"><span>Taxa de fechamento</span><b>${taxa != null ? taxa + '%' : '—'}</b>
        <small style="color:var(--txt-2)">${porEtapa[ganhou].length} ganhas · ${porEtapa[perdeu].length} perdidas</small></div>
      <div class="kpi"><span>Follow-up atrasado</span>
        <b style="color:${atrasados ? 'var(--erro)' : 'var(--txt)'}">${atrasados}</b>
        <small style="color:var(--txt-2)">passou da data combinada</small></div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(${abertas.length},minmax(210px,1fr));gap:14px;overflow-x:auto;padding-bottom:8px">
      ${abertas.map(coluna).join('')}
    </div>

    <div class="grid g2" style="margin-top:20px">
      <div class="card"><h3>${ROTULO_ETAPA[ganhou]} <span class="tag ativo">${porEtapa[ganhou].length}</span></h3>
        ${porEtapa[ganhou].slice(0, 12).map((n) => `<div class="linha-aviso">
          <div class="txt"><b>${nomeCompleto(n)}</b>
            <small>${n.fechado_em ? dataBR(n.fechado_em) : ''}${n.valor_previsto ? ' · ' + money(n.valor_previsto, n.moeda) : ''}</small></div>
          <button class="btn mini ghost" onclick="abrirPaciente(${n.paciente_id})">Ficha</button>
        </div>`).join('') || '<p class="vazio">—</p>'}</div>
      <div class="card"><h3>${ROTULO_ETAPA[perdeu]} <span class="tag devendo">${porEtapa[perdeu].length}</span></h3>
        ${porEtapa[perdeu].slice(0, 12).map((n) => `<div class="linha-aviso">
          <div class="txt"><b>${nomeCompleto(n)}</b>
            <small>${n.fechado_em ? dataBR(n.fechado_em) : ''}${n.motivo ? ' · ' + esc(n.motivo) : ''}</small></div>
          <button class="btn mini ghost" onclick="abrirNegociacao(${n.id})">Reabrir</button>
        </div>`).join('') || '<p class="vazio">—</p>'}</div>
    </div>`;
}

/* ---------- novo lead ---------- */
async function novoLead() {
  if (!PLANOS.length) PLANOS = (await api('/planos')).planos;
  const origens = ['Direct', 'Indicação', 'Formulário', 'Anúncio', 'Outro'];
  const corpo = `
    <div class="grid g2">
      <div><label>Nome *</label><input id="nlNome"></div>
      <div><label>Apelido interno</label><input id="nlApelido"></div>
      <div><label>WhatsApp (com DDI)</label><input id="nlTel" placeholder="+55 51 99999-9999"></div>
      <div><label>Instagram</label><input id="nlInsta"></div>
      <div><label>País</label><select id="nlPais">
        <option>Brasil</option><option value="US">Estados Unidos</option><option value="Outro">Outro</option></select></div>
      <div><label>Como chegou</label><select id="nlOrigem">${origens.map((o) => `<option>${o}</option>`).join('')}</select></div>
      <div><label>Plano de interesse</label><select id="nlPlano">
        <option value="">—</option>
        ${PLANOS.filter((p) => p.ativo).map((p) => `<option value="${p.id}" data-brl="${p.preco_brl}" data-usd="${p.preco_usd}">${esc(p.codigo)} — ${esc(p.nome)}</option>`).join('')}
      </select></div>
      <div><label>Valor previsto</label><input id="nlValor" type="number" step="0.01"></div>
      <div><label>Call agendada para</label><input id="nlCall" type="datetime-local"></div>
      <div><label>Objetivo</label><select id="nlObj">
        <option value="">—</option>${OBJETIVOS.map((o) => `<option>${o}</option>`).join('')}</select></div>
    </div>
    <div style="margin-top:10px"><label>Observações da conversa</label><textarea id="nlObs"></textarea></div>
    <p style="font-size:12.5px;color:var(--txt-2);margin:10px 0 0">
      Com data de call preenchida o lead já entra em "Call agendada". Sem data, fica em "Chegou no direct".</p>`;

  modal('Novo lead', corpo, `
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
    <button class="btn ouro" id="salvarLead">Criar</button>`);

  $('#nlPlano').onchange = () => {
    const op = $('#nlPlano').selectedOptions[0];
    if (!op || !op.value) return;
    const usd = $('#nlPais').value === 'US';
    const v = usd ? op.dataset.usd : op.dataset.brl;
    if (Number(v) > 0) $('#nlValor').value = v;
  };

  $('#salvarLead').onclick = async () => {
    const nome = $('#nlNome').value.trim();
    if (!nome) return toast('Informe o nome.');
    try {
      await api('/funil', { method: 'POST', body: {
        nome, apelido: $('#nlApelido').value.trim(), telefone: $('#nlTel').value.trim(),
        instagram: $('#nlInsta').value.trim(), pais: $('#nlPais').value,
        objetivo: $('#nlObj').value, origem: $('#nlOrigem').value,
        plano_id: $('#nlPlano').value || null, valor_previsto: $('#nlValor').value,
        moeda: $('#nlPais').value === 'US' ? 'USD' : 'BRL',
        call_em: $('#nlCall').value || null, obs: $('#nlObs').value.trim(),
      } });
      fecharModal(); toast('Lead criado');
      CACHE.pacientes = null;
      TELA === 'funil' ? telaFunil() : telaHome();
    } catch (e) { toast(e.message); }
  };
}

/* ---------- abrir / mover uma negociação ---------- */
async function abrirNegociacao(id) {
  const d = await api('/funil?tipo=' + FUNIL_TIPO);
  const n = d.negociacoes.find((x) => x.id === id);
  if (!n) return toast('Negociação não encontrada.');
  CACHE.motivos = d.motivos;

  const corpo = `
    <div class="card" style="margin-bottom:12px">
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <span class="tag ${COR_ETAPA[n.etapa]}">${ROTULO_ETAPA[n.etapa]}</span>
        ${n.valor_previsto ? `<b>${money(n.valor_previsto, n.moeda)}</b>` : ''}
        ${n.origem ? `<span class="tag">${esc(n.origem)}</span>` : ''}
        ${n.telefone ? `<button class="btn zap mini" style="margin-left:auto"
          onclick="waEnviar(${n.paciente_id},'followup_venda',{plano:'${esc(n.plano_anterior || '')}',
            data_fim:'${dataBR(n.data_final)}'})">WhatsApp</button>` : ''}
      </div>
      ${n.objetivo ? `<div style="margin-top:8px"><label>Objetivo</label><div>${esc(n.objetivo)}</div></div>` : ''}
      ${n.data_final ? `<div style="margin-top:8px"><label>Plano atual</label>
        <div>${esc(n.plano_anterior || '—')} · termina ${dataBR(n.data_final)}</div></div>` : ''}
      ${n.obs ? `<div style="margin-top:8px"><label>Observações</label><div>${esc(n.obs)}</div></div>` : ''}
    </div>
    <div class="grid g2">
      <div><label>Etapa</label><select id="ngEtapa">
        ${d.etapas.map((e) => `<option value="${e}"${n.etapa === e ? ' selected' : ''}>${ROTULO_ETAPA[e]}</option>`).join('')}
      </select></div>
      <div id="wrapCall"><label>Call em</label>
        <input id="ngCall" type="datetime-local" value="${esc((n.call_em || '').slice(0, 16))}"></div>
      <div id="wrapProx"><label>Retomar em</label>
        <input id="ngProx" type="date" value="${esc(n.proximo_contato || '')}"></div>
      <div id="wrapMotivo"><label>Motivo</label><select id="ngMotivo">
        <option value="">—</option>
        ${d.motivos.map((m) => `<option${n.motivo === m.nome ? ' selected' : ''}>${esc(m.nome)}</option>`).join('')}
      </select></div>
      <div><label>Valor previsto</label>
        <input id="ngValor" type="number" step="0.01" value="${n.valor_previsto || ''}"></div>
      <div><label>Moeda</label><select id="ngMoeda">
        ${MOEDAS.map((m) => `<option${n.moeda === m ? ' selected' : ''}>${m}</option>`).join('')}</select></div>
    </div>
    <small id="ngDica" style="display:block;color:var(--txt-2);margin-top:6px"></small>
    <div style="margin-top:10px"><label>Anotação desta conversa</label>
      <textarea id="ngNota" placeholder="o que ficou combinado"></textarea></div>`;

  modal(nomeCompleto(n), corpo, `
    <button class="btn perigo" onclick="excluirNegociacao(${n.id})">Excluir</button>
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
    <button class="btn" id="ngSalvar">Salvar</button>
    <button class="btn ouro" id="ngFechar">Fechou a venda</button>`);

  /* As duas datas ficam sempre à vista. Antes cada uma só aparecia na etapa
     dela, e corrigir "a data para chamar" de um lead que já tinha mudado de
     etapa era impossível: o campo existia e estava escondido. O que a etapa
     muda é qual delas o sistema exige, não qual ele pode editar. */
  const ajusta = () => {
    const e = $('#ngEtapa').value;
    $('#wrapMotivo').style.display = ['perdido', 'saiu'].includes(e) ? '' : 'none';
    const dica = $('#ngDica');
    if (dica) {
      dica.textContent = e === 'call_agendada'
        ? 'Nesta etapa a data da call é obrigatória.'
        : e === 'follow_up' ? 'Nesta etapa a data para retomar é obrigatória.'
        : 'Nesta etapa nenhuma data é obrigatória — mas as duas podem ser corrigidas.';
    }
  };
  $('#ngEtapa').onchange = ajusta; ajusta();

  $('#ngSalvar').onclick = async () => {
    const etapa = $('#ngEtapa').value;
    if (etapa === 'follow_up' && !$('#ngProx').value)
      return toast('Informe a data combinada para retomar.');
    if (etapa === 'call_agendada' && !$('#ngCall').value)
      return toast('Informe a data e a hora da call.');
    if (['perdido', 'saiu'].includes(etapa) && !$('#ngMotivo').value)
      return toast('Escolha o motivo.');
    try {
      await api('/funil/' + n.id, { method: 'PUT', body: {
        etapa, call_em: $('#ngCall').value || null, proximo_contato: $('#ngProx').value || null,
        motivo: $('#ngMotivo').value || null, valor_previsto: $('#ngValor').value,
        moeda: $('#ngMoeda').value,
        interacao: $('#ngNota').value.trim()
          ? { tipo: 'call', obs: $('#ngNota').value.trim(), resultado: etapa } : null,
      } });
      fecharModal(); toast('Atualizado');
      CACHE.pacientes = null;
      TELA === 'funil' ? telaFunil() : telaHome();
    } catch (e) { toast(e.message); }
  };

  $('#ngFechar').onclick = () => fecharVenda(n);
}

/* ---------- atalho da Home: resultado da call ---------- */
async function resultadoCall(id) {
  const tipos = ['novo', 'renovacao'];
  for (const t of tipos) {
    const d = await api('/funil?tipo=' + t);
    if (d.negociacoes.some((x) => x.id === id)) { FUNIL_TIPO = t; break; }
  }
  abrirNegociacao(id);
}

/* ---------- fechar a venda vira contrato ---------- */
async function fecharVenda(n) {
  if (!PLANOS.length) PLANOS = (await api('/planos')).planos;
  const corpo = `
    <p style="margin:0 0 14px;color:var(--txt-2);font-size:13.5px">
      Isso cria o contrato de <b>${esc(n.nome)}</b>, gera as parcelas e move para
      ${n.tipo === 'renovacao' ? 'renovado' : 'cliente ativo'}.</p>
    <div class="grid g2">
      <div><label>Plano</label><select id="fvPlano">
        <option value="">— escolher —</option>
        ${PLANOS.filter((p) => p.ativo).map((p) => `<option value="${p.id}" data-dias="${p.dias}" data-brl="${p.preco_brl}" data-usd="${p.preco_usd}"${n.plano_id === p.id ? ' selected' : ''}>${esc(p.codigo)} — ${esc(p.nome)}</option>`).join('')}
      </select></div>
      <div><label>Forma de pagamento</label><select id="fvForma">
        ${opcoesForma(n.moeda || MOEDA_PADRAO)}</select></div>
      <div><label>Início</label><input id="fvIni" type="date" value="${hojeISO()}"></div>
      <div><label>Término</label><input id="fvFim" type="date"></div>
      <div><label>Moeda</label><select id="fvMoeda">
        ${opcoesMoeda(n.moeda)}</select></div>
      <div><label>Valor total</label>
        <input id="fvValor" type="number" step="0.01" value="${n.valor_previsto || ''}"></div>
      <div><label>Parcelas</label><input id="fvParc" type="number" min="1" value="1"></div>
    </div>`;

  modal('Fechar venda', corpo, `
    <button class="btn ghost" onclick="abrirNegociacao(${n.id})">Voltar</button>
    <button class="btn ouro" id="fvOk">Criar contrato</button>`);

  const sinc = () => {
    const op = $('#fvPlano').selectedOptions[0];
    if (!op || !op.value) return;
    const ini = $('#fvIni').value || hojeISO();
    const dd = new Date(ini + 'T12:00:00Z');
    dd.setUTCDate(dd.getUTCDate() + Number(op.dataset.dias || 30));
    $('#fvFim').value = dd.toISOString().slice(0, 10);
    const v = $('#fvMoeda').value === 'USD' ? op.dataset.usd : op.dataset.brl;
    if (Number(v) > 0 && !$('#fvValor').value) $('#fvValor').value = v;
  };
  $('#fvPlano').onchange = sinc; $('#fvIni').onchange = sinc;
  let fvFormaNaMao = false;
  $('#fvMoeda').onchange = () => {
    if (!fvFormaNaMao) $('#fvForma').value = formaPadrao($('#fvMoeda').value);
    sinc();
  };
  $('#fvForma').onchange = () => {
    fvFormaNaMao = true;
    const m = { pix: 'BRL', asaas: 'BRL', infinity: 'BRL', zelle: 'USD', paypal: 'USD' }[$('#fvForma').value];
    if (m) { $('#fvMoeda').value = m; sinc(); }
  };
  sinc();

  $('#fvOk').onclick = async () => {
    try {
      await api(`/funil/${n.id}/fechar`, { method: 'POST', body: {
        plano_id: $('#fvPlano').value || null, data_inicial: $('#fvIni').value,
        data_final: $('#fvFim').value, valor_cobrado: $('#fvValor').value,
        moeda: $('#fvMoeda').value, forma: $('#fvForma').value, qtd_parcelas: $('#fvParc').value,
      } });
      fecharModal(); toast('Contrato criado');
      CACHE.pacientes = null;
      TELA === 'funil' ? telaFunil() : telaHome();
    } catch (e) { toast(e.message); }
  };
}

async function excluirNegociacao(id) {
  if (!confirm('Excluir esta negociação? O cadastro da pessoa continua.')) return;
  await api('/funil/' + id, { method: 'DELETE' });
  fecharModal(); toast('Excluída'); telaFunil();
}

/* ---------- relatório de perdas ---------- */
async function relatorioFunil() {
  const r = await api('/funil/relatorio');
  const tot = r.por_motivo.reduce((s, x) => s + x.qtd, 0);
  const corpo = `
    <p style="margin:0 0 14px;color:var(--txt-2);font-size:13.5px">
      Desde ${dataBR(r.de)}.</p>
    <h3 style="margin-bottom:8px">Por que perde</h3>
    ${!tot ? '<p class="vazio">Nenhuma perda registrada ainda.</p>' :
      r.por_motivo.map((m) => `
        <div style="margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;font-size:13.5px">
            <b>${esc(m.motivo || 'sem motivo')}</b>
            <span>${m.qtd} · ${Math.round((m.qtd / tot) * 100)}%</span></div>
          <div class="barra-peso"><i style="width:${(m.qtd / tot) * 100}%;background:var(--erro)"></i></div>
          <small style="color:var(--txt-2)">${m.tipo === 'renovacao' ? 'renovação' : 'lead novo'}${m.valor ? ' · ' + money(m.valor, 'BRL') + ' perdidos' : ''}</small>
        </div>`).join('')}

    <h3 style="margin:20px 0 8px">Conversão</h3>
    ${!r.conversao.length ? '<p class="vazio">—</p>' : `<table><thead><tr>
      <th>Tipo</th><th>Ganhou</th><th>Perdeu</th><th>Taxa</th><th>Valor ganho</th></tr></thead><tbody>
      ${r.conversao.map((c) => {
        const t = c.ganhou + c.perdeu;
        return `<tr><td>${c.tipo === 'renovacao' ? 'Renovação' : 'Lead novo'}</td>
          <td>${c.ganhou}</td><td>${c.perdeu}</td>
          <td><b>${t ? Math.round((c.ganhou / t) * 100) : 0}%</b></td>
          <td>${money(c.valor_ganho, 'BRL')}</td></tr>`;
      }).join('')}</tbody></table>`}

    <h3 style="margin:20px 0 8px">De onde vêm os leads</h3>
    ${!r.por_origem.length ? '<p class="vazio">—</p>' : `<table><thead><tr>
      <th>Origem</th><th>Leads</th><th>Fechou</th><th>Taxa</th></tr></thead><tbody>
      ${r.por_origem.map((o) => `<tr><td>${esc(o.origem || '—')}</td><td>${o.qtd}</td>
        <td>${o.fechou}</td><td><b>${o.qtd ? Math.round((o.fechou / o.qtd) * 100) : 0}%</b></td></tr>`).join('')}
      </tbody></table>`}`;
  modal('Por que perde', corpo);
}

/* ==========================================================
   PACIENTES — separados pelo que exige ação, não por uma lista só
   ========================================================== */
let FILTRO = { q: '', objetivo: '', pais: '', plano: '', entrada: '' };
/* Ordem da lista. Cada opção é um jeito de procurar: pelo COD ele acha quem
   entrou primeiro, pelo nome ele acha quem lembra de cabeça, pela entrada ele
   vê a safra do mês. */
let ORDEM = 'nome-asc';
const ORDENS = [
  ['nome-asc', 'Nome (A → Z)'],
  ['nome-desc', 'Nome (Z → A)'],
  ['entrada-desc', 'Entrada (mais recente)'],
  ['entrada-asc', 'Entrada (mais antiga)'],
  ['cod-asc', 'COD (menor)'],
  ['cod-desc', 'COD (maior)'],
];

/* Mês de entrada = início do primeiro contrato; quem nunca fechou conta
   pela data de cadastro. "Recentes" são os últimos 60 dias. */
const MES_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const mesLegivel = (ym) => {
  const [a, m] = String(ym).split('-');
  return `${MES_PT[Number(m) - 1]}/${a}`;
};
function mesesDeEntrada(lista) {
  const c = {};
  lista.forEach((p) => {
    const m = String(p.entrada || '').slice(0, 7);
    if (m.length === 7) c[m] = (c[m] || 0) + 1;
  });
  return Object.keys(c).sort().reverse().map((m) => ({ mes: m, qtd: c[m] }));
}
function pintarMesesEntrada() {
  const sel = $('#fEntrada');
  if (!sel) return;
  const meses = mesesDeEntrada(CACHE.pacientes || []);
  sel.innerHTML = `<option value="">Qualquer data</option>
    <option value="recentes">Recentes (últimos 60 dias)</option>
    ${meses.map((m) => `<option value="${m.mes}">${mesLegivel(m.mes)} (${m.qtd})</option>`).join('')}`;
  sel.value = FILTRO.entrada || '';
}

const diasDesde = (iso) => Math.max(0, Math.round(
  (new Date(hojeISO() + 'T12:00:00Z') - new Date(String(iso).slice(0, 10) + 'T12:00:00Z')) / 86400000));

function entrouNosUltimos(p, dias) {
  if (!p.entrada) return false;
  const limite = new Date(hojeISO() + 'T12:00:00Z');
  limite.setUTCDate(limite.getUTCDate() - dias);
  return String(p.entrada).slice(0, 10) >= limite.toISOString().slice(0, 10);
}
let SEGMENTO = 'acompanhamento';

// Cada segmento é uma pergunta de negócio, não um status de banco.
const SEGMENTOS = [
  ['acompanhamento', 'Em acompanhamento', 'Plano ativo e pagamento em dia.',
    (p) => p.status === 'ativo' && !p.parcelas_abertas && !venceEm(p, 30)],
  ['renovacao', 'Renovação chegando', 'Plano termina nos próximos 30 dias.',
    (p) => p.status === 'ativo' && venceEm(p, 30)],
  ['devendo', 'Devendo', 'Tem parcela em aberto.',
    (p) => p.status === 'devendo' || (p.status === 'ativo' && p.parcelas_abertas > 0)],
  ['leads', 'Leads', 'Ainda não fecharam.', (p) => p.status === 'lead'],
  ['inativos', 'Inativos', 'Encerrados e parcerias.',
    (p) => p.status === 'encerrado' || p.status === 'parceria'],
];

function venceEm(p, dias) {
  if (!p.data_final) return false;
  const d = diasAte(p.data_final);
  return d !== null && d <= dias;
}
function diasAte(data) {
  if (!data) return null;
  const a = new Date(String(data).slice(0, 10) + 'T12:00:00Z');
  const b = new Date(hojeISO() + 'T12:00:00Z');
  return isNaN(a) ? null : Math.round((a - b) / 86400000);
}
const semFicha = (p) => {
  if (!p.ultima_consulta) return null;
  return -diasAte(p.ultima_consulta);
};

async function telaPacientes() {
  $('#tela').innerHTML = `
    <div class="topo">
      <div><h1>Pacientes</h1><p id="pacContagem">Carregando…</p></div>
      <div class="dir">
        <button class="btn ghost" onclick="abrirCalculadora()">Calculadora</button>
        <button class="btn ghost" onclick="carregarPacientes(true)">Atualizar</button>
        <button class="btn ouro" onclick="abrirPaciente()">+ Paciente</button>
      </div>
    </div>
    <div id="pacSegmentos" class="grid" style="grid-template-columns:repeat(5,1fr);gap:10px;margin-bottom:16px"></div>
    <div class="filtros">
      <div class="busca"><label>Buscar por código, nome ou apelido</label>
        <input id="fQ" placeholder="ex.: 142, Mariana, Mari do Jonas" value="${esc(FILTRO.q)}"></div>
      <div><label>Objetivo</label><select id="fObj">
        <option value="">Todos</option>
        ${OBJETIVOS.map((o) => `<option${FILTRO.objetivo === o ? ' selected' : ''}>${o}</option>`).join('')}
      </select></div>
      <div><label>País</label><select id="fPais">
        <option value="">Todos</option>
        ${PAISES.map((x) => `<option${FILTRO.pais === x ? ' selected' : ''}>${esc(x)}</option>`).join('')}
      </select></div>
      <div><label>Plano</label><select id="fPlano">
        <option value="">Todos</option>
        <option value="__sem"${FILTRO.plano === '__sem' ? ' selected' : ''}>— sem plano cadastrado</option>
        ${PLANOS.map((p) => `<option value="${esc(p.codigo)}"${FILTRO.plano === p.codigo ? ' selected' : ''}>${esc(p.codigo)}</option>`).join('')}
      </select></div>
      <div><label>Entrada</label><select id="fEntrada">
        <option value="">Qualquer data</option>
        <option value="recentes"${FILTRO.entrada === 'recentes' ? ' selected' : ''}>Recentes (últimos 60 dias)</option>
        ${mesesDeEntrada(CACHE.pacientes || []).map((m) =>
          `<option value="${m.mes}"${FILTRO.entrada === m.mes ? ' selected' : ''}>${mesLegivel(m.mes)} (${m.qtd})</option>`).join('')}
      </select></div>
      <div><label>Ordenar por</label><select id="fOrdem">
        ${ORDENS.map(([k, r]) => `<option value="${k}"${ORDEM === k ? ' selected' : ''}>${r}</option>`).join('')}
      </select></div>
      <button class="btn ghost" onclick="FILTRO={q:'',objetivo:'',pais:'',plano:'',entrada:''};ORDEM='nome-asc';telaPacientes()">Limpar</button>
    </div>
    <div id="semDono"></div>
    <div class="card" style="padding:0;overflow:auto"><div id="tabelaPac"></div></div>`;

  avisarSemDono();
  $('#fQ').oninput = () => { FILTRO.q = $('#fQ').value; pintarPacientes(); };
  $('#fObj').onchange = () => { FILTRO.objetivo = $('#fObj').value; pintarPacientes(); };
  $('#fPais').onchange = () => { FILTRO.pais = $('#fPais').value; pintarPacientes(); };
  $('#fPlano').onchange = () => { FILTRO.plano = $('#fPlano').value; pintarPacientes(); };
  $('#fEntrada').onchange = () => { FILTRO.entrada = $('#fEntrada').value; pintarPacientes(); };
  $('#fOrdem').onchange = () => { ORDEM = $('#fOrdem').value; pintarPacientes(); };
  carregarPacientes();
}

/* ---------- fichas de formulário sem dono ----------
   Resposta que não achou paciente nenhum na importação. Fica aqui, visível,
   em vez de desaparecer no banco ou ser pendurada na pessoa errada. */
async function avisarSemDono() {
  let r;
  try { r = await api('/anamneses/sem-dono'); } catch { return; }
  CACHE.semDono = r.linhas || [];
  const n = CACHE.semDono.length;
  const alvo = $('#semDono');
  if (!alvo) return;
  alvo.innerHTML = !n ? '' : `
    <div class="aviso-leve">
      <span><b>${n} ficha${n > 1 ? 's' : ''} de formulário sem dono.</b>
        ${n > 1 ? 'São respostas' : 'É uma resposta'} que não bateu com nenhum
        paciente — provavelmente lead que não fechou, ou do formulário dos EUA.</span>
      <button class="btn ghost mini" onclick="abrirSemDono()">Ver e ligar</button>
    </div>`;
}

function abrirSemDono() {
  const lista = CACHE.semDono || [];
  modal('Fichas sem dono', `
    <p class="dica">Cada linha é uma resposta de formulário que não achou
      paciente. Escolha de quem é, ou descarte se não for de ninguém.</p>
    <div id="sdLista" class="sd-lista">${lista.map(linhaSemDono).join('')}</div>`, `
    <button class="btn ghost" onclick="fecharModal()">Fechar</button>`);
}

function linhaSemDono(a) {
  const pacs = (CACHE.pacientes || []);
  return `
    <div class="sd-item" data-id="${a.id}">
      <div>
        <b>${esc(a.nome)}</b>
        <small>${[a.email, a.telefone, a.respondido_em ? dataBR(a.respondido_em) : '',
          a.origem ? 'form ' + a.origem : ''].filter(Boolean).map(esc).join(' · ')}</small>
      </div>
      <div class="sd-acao">
        <select id="sdP${a.id}">
          <option value="">Escolher paciente…</option>
          ${pacs.map((p) => `<option value="${p.id}">${esc(p.nome)}${p.cod ? ' · ' + esc(p.cod) : ''}</option>`).join('')}
        </select>
        <button class="btn ouro mini" onclick="ligarSemDono(${a.id})">Ligar</button>
        <button class="btn ghost mini" onclick="descartarSemDono(${a.id})" title="Descartar">×</button>
      </div>
    </div>`;
}

async function ligarSemDono(id) {
  const pid = $('#sdP' + id).value;
  if (!pid) return toast('Escolha o paciente primeiro.');
  let r;
  try { r = await api(`/anamneses/${id}/ligar`, { method: 'POST', body: { paciente_id: Number(pid) } }); }
  catch (e) { return toast(e.message); }
  toast(`Ficha ligada a ${r.paciente}` + (r.completou ? ' — cadastro completado.' : '.'));
  tirarSemDono(id);
  CACHE.pacientes = null;
  carregarPacientes(true);
}

async function descartarSemDono(id) {
  const a = (CACHE.semDono || []).find((x) => x.id === id);
  if (!confirm(`Descartar a ficha de ${a ? a.nome : 'quem respondeu'}? Não dá para desfazer.`)) return;
  try { await api('/anamneses/' + id, { method: 'DELETE' }); } catch (e) { return toast(e.message); }
  tirarSemDono(id);
}

function tirarSemDono(id) {
  CACHE.semDono = (CACHE.semDono || []).filter((x) => x.id !== id);
  const li = $(`#sdLista .sd-item[data-id="${id}"]`);
  if (li) li.remove();
  if (!CACHE.semDono.length) { fecharModal(true); }
  avisarSemDono();
}

async function carregarPacientes(forcar) {
  if (!CACHE.pacientes || forcar) {
    if ($('#tabelaPac')) $('#tabelaPac').innerHTML = '<p class="vazio">Carregando…</p>';
    CACHE.pacientes = (await api('/pacientes')).pacientes;
    PAISES = [...new Set([...PAISES_BASE, ...CACHE.pacientes.map((x) => x.pais).filter(Boolean)])].sort();
    if (!PLANOS.length) PLANOS = (await api('/planos')).planos;
  }
  pintarMesesEntrada();
  pintarPacientes();
}

/* O COD é texto no banco (tem "100", "100-US", "A12"): comparar como texto
   põe o 1000 antes do 2. Separa o número do resto e compara cada parte. */
function compCod(a, b) {
  const parte = (v) => {
    const m = String(v == null ? '' : v).trim().match(/^(\d*)(.*)$/);
    return [m[1] === '' ? Infinity : Number(m[1]), m[2].toLowerCase()];
  };
  const [na, ra] = parte(a), [nb, rb] = parte(b);
  return na - nb || ra.localeCompare(rb, 'pt-BR');
}

function ordenarPacientes(lista) {
  const [campo, dir] = ORDEM.split('-');
  const sinal = dir === 'desc' ? -1 : 1;
  const porNome = (a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR',
    { sensitivity: 'base' });
  return [...lista].sort((a, b) => {
    if (campo === 'cod') return sinal * compCod(a.cod, b.cod) || porNome(a, b);
    if (campo === 'entrada') {
      // quem não tem data vai para o fim nos dois sentidos: é falta de dado,
      // não uma data muito antiga nem muito nova
      const ea = a.entrada || '', eb = b.entrada || '';
      if (!ea !== !eb) return ea ? -1 : 1;
      return sinal * String(ea).localeCompare(String(eb)) || porNome(a, b);
    }
    return sinal * porNome(a, b);
  });
}

function pintarPacientes() {
  if (!$('#tabelaPac')) return;
  const base = CACHE.pacientes || [];
  const f = FILTRO;
  const q = f.q.trim().toLowerCase();

  // busca e filtro de entrada atravessam os segmentos: "quem entrou em
  // agosto" é uma pergunta sobre a base toda, não sobre o segmento aberto
  const buscando = q.length > 0 || !!f.entrada;

  const passaFiltro = (x) => {
    if (f.pais && x.pais !== f.pais) return false;
    if (f.objetivo && !(x.objetivo || '').includes(f.objetivo)) return false;
    if (f.entrada === 'recentes' && !entrouNosUltimos(x, 60)) return false;
    if (f.entrada && f.entrada !== 'recentes'
        && String(x.entrada || '').slice(0, 7) !== f.entrada) return false;
    /* "Sem plano cadastrado" é o traço na coluna Plano: ou ninguém lançou o
       contrato, ou o contrato ficou solto de plano. É por aqui que ele acha
       quem fechou e não teve o dinheiro lançado. */
    if (f.plano === '__sem') { if (x.plano_atual) return false; }
    else if (f.plano && x.plano_atual !== f.plano) return false;
    if (!q) return true;
    /* Só número é busca por COD. Procurando "201" ele quer o COD 201, e vinham
       junto todos os telefones que tivessem 201 em qualquer posição — o COD
       certo ficava perdido no meio. O COD casa pelo começo ("20" acha 201 e
       205), e o telefone só é procurado quando ele digita letra ou "+". */
    if (/^\d+$/.test(q)) {
      return [x.cod, x.cods_antigos].some((v) =>
        String(v || '').toLowerCase().split(/[,;\s]+/).some((c) => c.startsWith(q)));
    }
    return [x.nome, x.apelido, x.cod, x.email, x.telefone, x.nomes_antigos, x.cods_antigos]
      .some((v) => (v || '').toString().toLowerCase().includes(q));
  };

  const filtrados = base.filter(passaFiltro);
  const seg = {};
  SEGMENTOS.forEach(([k, , , teste]) => { seg[k] = filtrados.filter(teste); });

  $('#pacSegmentos').innerHTML = SEGMENTOS.map(([k, rot, ajuda]) => `
    <button class="kpi" style="text-align:left;cursor:pointer;border-width:${SEGMENTO === k && !buscando ? '2px' : '1px'};
      border-color:${SEGMENTO === k && !buscando ? 'var(--ouro)' : 'var(--linha)'};font:inherit"
      onclick="SEGMENTO='${k}';FILTRO.q='';if($('#fQ'))$('#fQ').value='';pintarPacientes()">
      <span>${rot}</span><b>${seg[k].length}</b>
      <small style="color:var(--txt-2);display:block;font-size:11.5px;line-height:1.35">${ajuda}</small>
    </button>`).join('');

  const lista = ordenarPacientes(buscando ? filtrados : seg[SEGMENTO]);
  const rotulo = SEGMENTOS.find(([k]) => k === SEGMENTO);
  const porFiltroEntrada = f.entrada === 'recentes' ? 'entraram nos últimos 60 dias'
    : f.entrada ? `entraram em ${mesLegivel(f.entrada)}` : '';
  $('#pacContagem').textContent = porFiltroEntrada
    ? `${lista.length} ${porFiltroEntrada}${q ? ' e batem com a busca' : ''}`
    : buscando
      ? `${lista.length} encontrado${lista.length === 1 ? '' : 's'} em toda a base`
      : `${lista.length} · ${rotulo[1].toLowerCase()} · ${base.length} no total`;

  // a coluna que mais importa muda com o segmento — e com o filtro de entrada
  const porEntrada = !!FILTRO.entrada;
  const colDestaque = porEntrada ? 'Entrou'
    : { acompanhamento: 'Última ficha', renovacao: 'Termina em',
        devendo: 'Em aberto', leads: 'Entrou', inativos: 'Terminou' }[buscando ? 'acompanhamento' : SEGMENTO];

  const celDestaque = (x) => {
    if (porEntrada || (!buscando && SEGMENTO === 'leads')) {
      if (!x.entrada) return '—';
      const d = diasDesde(x.entrada);
      return `${dataBR(x.entrada)}<br><small style="color:var(--txt-2)">há ${d} dia${d === 1 ? '' : 's'}</small>`;
    }
    if (buscando || SEGMENTO === 'acompanhamento') {
      const d = semFicha(x);
      if (d === null) return '<small style="color:var(--erro)">nenhuma ficha</small>';
      return `${dataBR(x.ultima_consulta)}<br><small style="color:${d > 20 ? 'var(--alerta)' : 'var(--txt-2)'}">há ${d} dias</small>`;
    }
    if (SEGMENTO === 'renovacao') {
      const d = diasAte(x.data_final);
      return `<b style="color:${d <= 7 ? 'var(--erro)' : 'var(--alerta)'}">${d} dias</b><br>
        <small style="color:var(--txt-2)">${dataBR(x.data_final)}</small>`;
    }
    if (SEGMENTO === 'devendo')
      return `<span class="tag devendo">${x.parcelas_abertas} parcela${x.parcelas_abertas === 1 ? '' : 's'}</span>`;
    return dataBR(x.data_final);
  };

  const acao = (x) => {
    if (!buscando && SEGMENTO === 'renovacao')
      return `<button class="btn mini" onclick="irPara('funil')">Ver funil</button>`;
    if (!buscando && SEGMENTO === 'devendo')
      return `<button class="btn mini zap" onclick="waEnviar(${x.id},'cobranca_manual',{})">Cobrar</button>`;
    if (!buscando && SEGMENTO === 'leads')
      return `<button class="btn mini zap" onclick="waEnviar(${x.id},'followup_venda',{})">WhatsApp</button>`;
    if (!buscando && SEGMENTO === 'inativos')
      return `<button class="btn mini zap" onclick="waEnviar(${x.id},'pedir_retorno',{})">Reativar</button>`;
    return `<button class="btn mini" onclick="abrirConsulta(${x.id})">+ Consulta</button>`;
  };

  $('#tabelaPac').innerHTML = !lista.length
    ? `<p class="vazio">${buscando ? 'Ninguém encontrado com esse termo.' : 'Nenhum paciente aqui.'}</p>`
    : `<table><thead><tr>
        <th>Paciente</th><th>Objetivo</th><th>Plano</th><th>${colDestaque}</th>
        ${buscando ? '<th>Situação</th>' : ''}<th></th></tr></thead><tbody>
      ${lista.slice(0, 400).map((x) => `<tr>
        <td>${nomeCompleto(x)}<br><small style="color:var(--txt-2)">${esc(x.pais || '')}${x.telefone ? ' · ' + esc(x.telefone) : ''}</small></td>
        <td><small>${esc(x.objetivo || '—')}</small></td>
        <td>${x.plano_atual ? `<span class="cod">${esc(x.plano_atual)}</span>` : '—'}</td>
        <td>${celDestaque(x)}</td>
        ${buscando ? `<td><span class="tag ${x.status}">${x.status}</span></td>` : ''}
        <td style="white-space:nowrap">
          <button class="btn mini ghost" onclick="abrirPaciente(${x.id})">Ficha</button>
          ${acao(x)}
        </td></tr>`).join('')}
      </tbody></table>
      ${lista.length > 400 ? `<p class="vazio">Mostrando 400 de ${lista.length}. Use a busca ou os filtros.</p>` : ''}`;
}

/* ---------- modal genérico ---------- */
/* Pilha de modais: abrir a calculadora por cima da ficha não pode jogar
   fora o que ele já preencheu. O modal de baixo fica escondido no DOM,
   com os campos intactos, e volta inteiro quando o de cima fecha.
   A trava avisa antes de fechar qualquer tela com coisa não salva. */
const PILHA_MODAL = [];

function modal(titulo, corpo, pe = '', opt = {}) {
  if (opt.empilhar) {
    const atual = $('#modalAtual');
    if (atual) { atual.removeAttribute('id'); atual.classList.add('hide'); PILHA_MODAL.push(atual); }
  } else {
    const atual = $('#modalAtual');
    if (atual) atual.remove();
    while (PILHA_MODAL.length) PILHA_MODAL.pop().remove();
  }
  const el = document.createElement('div');
  el.className = 'modal'; el.id = 'modalAtual';
  el.innerHTML = `<div class="modal-box">
      <div class="modal-topo"><h3>${titulo}</h3><button class="x" onclick="fecharModal()">×</button></div>
      <div class="modal-corpo">${corpo}</div>
      ${pe ? `<div class="modal-pe">${pe}</div>` : ''}
    </div>`;
  /* Em tela de trabalho longo (ficha de consulta), clicar fora não fecha.
     O aviso do navegador é fácil de aceitar sem ler, e já custou call
     inteira: a saída tem que ser por Cancelar ou Salvar, de propósito. */
  if (!opt.fundoNaoFecha) el.onclick = (e) => { if (e.target === el) fecharModal(); };
  document.body.appendChild(el);
  return el;
}

// a tela registra o que considera "perdido" se fechar agora
function travarModal(aviso) {
  const m = $('#modalAtual');
  if (m) m._trava = aviso;
}

/* Tranca a tela comparando tudo que está nos campos com o estado inicial.
   Devolve a função para chamar depois de salvar, que libera o fechamento. */
function travarSeMexer(mensagem) {
  const m = $('#modalAtual');
  if (!m) return () => {};
  const ler = () => JSON.stringify($$('input,select,textarea', m).map((e) =>
    (e.type === 'checkbox' || e.type === 'radio') ? (e.checked ? 1 : 0) : e.value));
  let base = ler();
  m._trava = () => (ler() === base ? null : mensagem);
  return () => { base = ler(); m._trava = null; };
}

const AVISO_SAIR = (o) =>
  `Você preencheu ${o} e ainda não salvou.\n\nSair agora perde o que foi digitado. Quer sair mesmo assim?`;
function destravarModal() {
  const m = $('#modalAtual');
  if (m) m._trava = null;
}

// devolve false quando ele desistiu de fechar
function fecharModal(forcar) {
  const m = $('#modalAtual');
  if (!m) return true;
  if (!forcar && typeof m._trava === 'function') {
    const aviso = m._trava();
    if (aviso && !confirm(aviso)) return false;
  }
  m.remove();
  const anterior = PILHA_MODAL.pop();
  if (anterior) { anterior.id = 'modalAtual'; anterior.classList.remove('hide'); }
  return true;
}

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharModal(); });

/* ---------- ficha do paciente ---------- */
/* Energia do paciente na visão geral: TMB e gasto da última ficha, a dieta
   prescrita agora e o saldo entre as duas. A dieta se edita aqui mesmo —
   ele mexe no plano alimentar sem precisar abrir uma consulta. */
/* ---------- alertas alimentares ----------
   O que não pode passar batido: alergia, intolerância, o que ele não come.
   Fica em vermelho ao lado do nome, na ficha do paciente e na de consulta. */
function faixaAlertas(alertas, pacienteId) {
  const l = (alertas || []).filter((a) => a && a.texto);
  if (!l.length) {
    return pacienteId ? `<button class="alerta-add" onclick="editarAlertas(${pacienteId})"
      title="Anotar alergia, intolerância ou alimento que ele não come">+ alerta alimentar</button>` : '';
  }
  /* Cada alergia é clicável e abre já no texto dela, e o "+" inclui sem passar
     pela tela cheia: é na hora da consulta que o Luca descobre a alergia, e
     parar para navegar faz ele deixar para depois — e depois não volta. */
  return `<div class="alertas">
    ${l.map((a, i) => `<span class="alerta${pacienteId ? ' editavel' : ''}"
      title="${esc(a.pergunta || 'anotado por você')}${pacienteId ? ' — clique para editar' : ''}">
      <i aria-hidden="true">!</i>${pacienteId
        ? `<b onclick="editarAlertas(${pacienteId},${i})">${esc(a.texto)}</b>
           <u class="alerta-x" title="Dispensar este alerta"
             onclick="event.stopPropagation();dispensarAlerta(${pacienteId},${
               JSON.stringify(a.texto).replace(/"/g, '&quot;')})">×</u>`
        : esc(a.texto)}</span>`).join('')}
    ${pacienteId ? `<button class="alerta-add" onclick="editarAlertas(${pacienteId},'novo')"
      title="Incluir outra alergia">+ incluir</button>` : ''}
  </div>`;
}

/* ---------- editar e apagar parcela ----------
   O paciente troca de plano antes de pagar, ou desiste. Até aqui só dava para
   apagar o contrato inteiro e refazer — e o histórico ia junto. */
async function editarParcela(pacienteId, parcelaId) {
  let d, x;
  try {
    d = await api('/pacientes/' + pacienteId);
    x = (d.parcelas || []).find((v) => String(v.id) === String(parcelaId));
  } catch (e) { return toast(e.message); }
  if (!x) return toast('Parcela não encontrada.');
  const recebido = (d.pagamentos || []).filter((g) => String(g.parcela_id) === String(parcelaId));

  modal(`Parcela ${x.numero}/${x.total}`, `
    ${recebido.length ? `<p class="dica" style="color:var(--alerta)">
      Esta parcela já tem ${recebido.length} recebimento${recebido.length === 1 ? '' : 's'}
      lançado${recebido.length === 1 ? '' : 's'}. Mudar o valor devido não mexe no que
      já entrou — só recalcula se a parcela fecha.</p>` : ''}
    <div class="grid g2">
      <div><label>Valor devido</label>
        <input id="epValor" type="number" step="0.01" value="${Number(x.valor || 0).toFixed(2)}"></div>
      <div><label>Moeda</label><select id="epMoeda">${MOEDAS.map((m) =>
        `<option${m === x.moeda ? ' selected' : ''}>${m}</option>`).join('')}</select></div>
      <div><label>Vence em</label>
        <input id="epVenc" type="date" value="${esc((x.vencimento || '').slice(0, 10))}"></div>
      <div><label>Situação agora</label>
        <div style="padding:9px 0;font-weight:650">${esc(x.status || '')}${
          Number(x.pago) > 0 ? ` · recebido ${money(x.pago, x.moeda)}` : ''}</div></div>
    </div>`, `
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
    <button class="btn ghost" id="epApagar"
      style="color:var(--erro);border-color:var(--erro)">Excluir parcela</button>
    <button class="btn ouro" id="epOk">Salvar</button>`, { empilhar: true });

  $('#epOk').onclick = async () => {
    try {
      await api('/parcelas/' + parcelaId, { method: 'PUT', body: {
        valor: $('#epValor').value, moeda: $('#epMoeda').value, vencimento: $('#epVenc').value } });
    } catch (e) { return toast(e.message); }
    fecharModal(true); toast('Parcela atualizada');
    CACHE.pacientes = null; abrirPaciente(pacienteId, 'financeiro');
  };

  $('#epApagar').onclick = async () => {
    const aviso = recebido.length
      ? `Apagar esta parcela apaga junto ${recebido.length} recebimento${
        recebido.length === 1 ? '' : 's'} já lançado${recebido.length === 1 ? '' : 's'}. `
        + 'Esse dinheiro sai do faturamento. Continuar?'
      : 'Apagar esta parcela? As outras do contrato são renumeradas.';
    if (!confirm(aviso)) return;
    try {
      await api('/parcelas/' + parcelaId,
        { method: 'DELETE', body: { apagar_pagamentos: recebido.length ? 1 : 0 } });
    } catch (e) { return toast(e.message); }
    fecharModal(true); toast('Parcela excluída');
    CACHE.pacientes = null; abrirPaciente(pacienteId, 'financeiro');
  };
}

async function excluirContrato(pacienteId, contratoId) {
  if (!confirm('Apagar este contrato? Vão junto as parcelas dele e os '
    + 'recebimentos já lançados. Não tem desfazer.')) return;
  try { await api('/contratos/' + contratoId, { method: 'DELETE' }); }
  catch (e) { return toast(e.message); }
  toast('Contrato excluído');
  CACHE.pacientes = null;
  abrirPaciente(pacienteId, 'financeiro');
}

/* O alerta que vem do formulário se refazia a cada abertura da ficha: apagar o
   texto não adiantava, ele voltava. Dispensar guarda a decisão no cadastro. */
async function dispensarAlerta(pacienteId, texto) {
  try {
    await api(`/pacientes/${pacienteId}/alerta`, { method: 'POST', body: { texto } });
  } catch (e) { return toast(e.message); }
  CACHE.pacientes = null;
  toast('Alerta dispensado', {
    acao: 'desfazer',
    aoClicar: async () => {
      try {
        await api(`/pacientes/${pacienteId}/alerta`,
          { method: 'POST', body: { texto, voltar: 1 } });
      } catch (e) { return toast(e.message); }
      CACHE.pacientes = null;
      abrirPaciente(pacienteId);
    },
  });
  abrirPaciente(pacienteId);
}

/* `foco` é qual alergia ele clicou: o índice na faixa, ou 'novo' para incluir.
   A resposta do formulário nunca é alterada aqui — clicar numa dela copia o
   texto para este campo, que passa a ser a versão do Luca. */
async function editarAlertas(pacienteId, foco) {
  let p, lista = [];
  try {
    const d = await api('/pacientes/' + pacienteId);
    p = d.paciente; lista = (d.alertas || []).filter((a) => a && a.texto);
  } catch (e) { return toast(e.message); }

  const linhas = String(p.alertas || '').split('\n').map((x) => x.trim()).filter(Boolean);
  let marcar = null;
  if (foco === 'novo') {
    linhas.push('');
    marcar = linhas.length - 1;
  } else if (Number.isInteger(Number(foco)) && lista[Number(foco)]) {
    const a = lista[Number(foco)];
    const igual = (x) => x.toLowerCase().trim() === String(a.texto).toLowerCase().trim();
    const onde = linhas.findIndex(igual);
    if (onde >= 0) marcar = onde;
    else { linhas.push(String(a.texto)); marcar = linhas.length - 1; }
  }
  const texto = linhas.join('\n');

  modal('Alertas alimentares', `
    <p class="dica">Um por linha. Aparecem em vermelho no topo da ficha e da
      consulta, junto com o que o paciente respondeu no formulário.</p>
    <textarea id="alTexto" style="min-height:110px"
      placeholder="alergia a frutos do mar&#10;não come lactose&#10;detesta beterraba">${esc(texto)}</textarea>`, `
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
    <button class="btn ouro" id="alSalvar">Salvar</button>`, { empilhar: true });

  // abre com o cursor na linha que ele clicou, não no fim de tudo
  const cx = $('#alTexto');
  cx.focus();
  if (marcar === null) cx.setSelectionRange(texto.length, texto.length);
  else {
    const antes = linhas.slice(0, marcar).join('\n');
    const ini = marcar === 0 ? 0 : antes.length + 1;
    cx.setSelectionRange(ini, ini + linhas[marcar].length);
  }
  const liberar = travarSeMexer(AVISO_SAIR('os alertas'));
  $('#alSalvar').onclick = async () => {
    try {
      await api('/pacientes/' + pacienteId, { method: 'PUT',
        body: { ...p, alertas: $('#alTexto').value } });
    } catch (e) { return toast(e.message); }
    liberar();
    fecharModal(true);
    toast('Alertas salvos');
    CACHE.pacientes = null;
    abrirPaciente(pacienteId);
  };
}

/* Calcula TMB e gasto a partir do próprio cadastro, sem depender de ficha de
   consulta. A maioria dos pacientes nunca teve ficha com TMB gravado, e sem
   isso a tela ficava em branco justamente onde o número importa. */
function energiaDoCadastro(p, pesoKg) {
  const kg = Number(pesoKg) || null;
  const cm = Number(p.altura_cm) || null;
  const idade = idadePor(p.nascimento);
  if (!kg || !cm || !idade) {
    return { falta: [!kg && 'peso', !cm && 'altura', !idade && 'nascimento'].filter(Boolean) };
  }
  const fs = fatores(p.sexo || 'F');
  const f = (fs[Math.min(1, fs.length - 1)] || {}).fator || 1.55;
  const tmb = tmbHarrisBenedict(p.sexo || 'F', kg, cm, idade);
  return { tmb, get: tmb * f, fator: f, idade, kg, semSexo: !p.sexo };
}

/* Último gasto energético calculado para a tela, venha da ficha de consulta
   ou do cadastro. O campo de dieta precisa dele para dizer o saldo, e antes
   ele só olhava a ficha: com TMB vindo do cadastro, o saldo dizia "sem gasto
   energético" com o gasto escrito logo acima. */
let GET_DA_TELA = null;
let FALTA_PRA_ENERGIA = [];

function blocoEnergia(p, ficha, pesoAtual) {
  let tmb = ficha && ficha.tmb ? Number(ficha.tmb) : null;
  let get = ficha && ficha.get_kcal ? Number(ficha.get_kcal) : null;
  let estimado = null;
  if (!tmb && !get) {
    const e = energiaDoCadastro(p, pesoAtual ?? p.peso_inicial_kg);
    if (e.tmb) { tmb = e.tmb; get = e.get; estimado = e; }
    else estimado = e;
  }
  GET_DA_TELA = get;
  FALTA_PRA_ENERGIA = (estimado && estimado.falta) || [];
  const s = saldoCalorico(p.dieta_kcal, get);
  const quando = ficha && ficha.data ? ` · da ficha de ${dataBR(ficha.data)}` : '';
  return `
    <div class="kpi-tmb" style="margin-bottom:12px">
      <div><span>Metabolismo basal (TMB)</span><b>${tmb ? fmtKcal(tmb) : '—'}</b></div>
      <div><span>Gasto energético total</span><b>${get ? fmtKcal(get) : '—'}</b></div>
      <div><span>Calorias da dieta</span>
        <b style="display:flex;align-items:center;gap:8px">
          <input id="pDieta" type="number" step="1" min="0" value="${p.dieta_kcal ?? ''}"
                 placeholder="—" style="width:120px;font-size:19px;font-weight:650;padding:4px 8px">
          <small style="font-size:12px;color:var(--txt-2);font-weight:400">kcal/dia</small>
          <button class="btn mini ouro hide" id="pDietaSalvar">Salvar</button>
        </b></div>
      <div class="saldo" id="pBlocoSaldo" data-tipo="${s ? s.tipo : ''}">
        <span>Saldo calórico</span>
        <b id="pSaldo">${s ? `<i>${SETA_SALDO[s.tipo]}</i> ${esc(saldoLegivel(s))}` : '—'}</b>
        <small id="pSaldoDet">${esc(s ? saldoDetalhe(s)
          : get ? 'Preencha as calorias da dieta.'
          : semGastoAinda())}</small>
      </div>
      <div class="obs"><span>${
        estimado && estimado.tmb
          ? `Estimado pelo cadastro: ${estimado.kg} kg, ${p.altura_cm} cm, ${estimado.idade} anos`
            + ` · Harris-Benedict × ${estimado.fator}`
            + (estimado.semSexo ? ' · <b style="color:var(--alerta)">sem o sexo no cadastro, usou a tabela feminina</b>' : '')
          : estimado && estimado.falta && estimado.falta.length
            ? `Falta ${estimado.falta.join(', ')} no cadastro para calcular.`
          : tmb || get
            ? `Calculado na última consulta${quando}. Peso novo muda esses números.`
            : 'Os números aparecem assim que o cadastro tiver peso, altura e nascimento'
              + ' — ou quando houver uma ficha de consulta com peso.'}</span></div>
    </div>`;
}

/* Liga o campo de dieta da visão geral: salva no cadastro e repinta o saldo
   sem fechar a ficha, porque ele ajusta isso várias vezes seguidas. */
/* Diz o que falta e onde resolver, em vez de mandar para a ficha de consulta
   mesmo quando é o cadastro que está incompleto. */
function semGastoAinda() {
  if (FALTA_PRA_ENERGIA.length) {
    return `Falta ${FALTA_PRA_ENERGIA.join(' e ')} no cadastro para calcular o gasto.`;
  }
  return 'Sem gasto energético ainda — preencha peso e altura no cadastro ou numa ficha de consulta.';
}

function ligarDietaPaciente(p, ficha) {
  const campo = $('#pDieta');
  if (!campo) return;
  const get = GET_DA_TELA ?? (ficha && ficha.get_kcal ? Number(ficha.get_kcal) : null);
  const botao = $('#pDietaSalvar');
  const original = String(p.dieta_kcal ?? '');

  const repintar = () => {
    const s = saldoCalorico(campo.value, get);
    $('#pBlocoSaldo').dataset.tipo = s ? s.tipo : '';
    $('#pSaldo').innerHTML = s ? `<i>${SETA_SALDO[s.tipo]}</i> ${esc(saldoLegivel(s))}` : '—';
    $('#pSaldoDet').textContent = s ? saldoDetalhe(s)
      : get ? 'Preencha as calorias da dieta.'
      : semGastoAinda();
    botao.classList.toggle('hide', String(campo.value) === original);
  };
  campo.oninput = repintar;
  campo.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); botao.click(); } };
  botao.onclick = async () => {
    try {
      await api('/pacientes/' + p.id, { method: 'PUT',
        body: { ...p, dieta_kcal: campo.value === '' ? null : campo.value } });
    } catch (e) { return toast(e.message); }
    p.dieta_kcal = campo.value === '' ? null : Number(campo.value);
    toast('Calorias da dieta salvas');
    botao.classList.add('hide');
    CACHE.pacientes = null;
  };
}

async function abrirPaciente(id, aba) {
  if (!id) return formPaciente(null);
  await carregarObjetivos();
  const d = await api('/pacientes/' + id);
  const p = d.paciente;
  const pesos = d.consultas.filter((c) => c.peso_kg).reverse();
  // a última ficha é de onde vêm TMB e gasto; a dieta de agora fica no cadastro
  const ultimaFicha = d.consultas.find((c) => c.tmb || c.get_kcal) || d.consultas[0] || null;
  const primeiro = pesos[0]?.peso_kg, ultimo = pesos[pesos.length - 1]?.peso_kg;
  const dif = primeiro && ultimo ? (ultimo - primeiro) : null;

  const corpo = `
    ${tiraDoPaciente(p, ultimo)}
    ${faixaAlertas(d.alertas, p.id)}

    <div class="abas" id="abasPac">
      <button class="on" data-a="visao">Visão geral</button>
      <button data-a="consultas">Consultas (${d.consultas.length})</button>
      <button data-a="financeiro">Financeiro</button>
      <button data-a="anexos">Planos e anexos${d.anexos && d.anexos.length ? ` (${d.anexos.length})` : ''}</button>
      <button data-a="inbody">InBody${p.inbody_ativo ? '' : ' <small>off</small>'}</button>
      <button data-a="anamnese">Anamnese</button>
    </div>

    <div data-p="visao">
      <div class="grid g2" style="margin-bottom:12px">
        <div class="kpi"><span>Situação</span><b style="font-size:19px"><span class="tag ${p.status}">${p.status}</span></b></div>
        <div class="kpi"><span>Evolução de peso</span>
          <b style="font-size:19px">${ultimo ? soKg(ultimo) : '—'}
            ${dif != null ? `<small style="color:${dif < 0 ? 'var(--ok)' : 'var(--alerta)'};font-size:13px"> ${dif > 0 ? '+' : ''}${dif.toFixed(1)} kg</small>` : ''}</b>
          ${ultimo ? `<small style="color:var(--txt-2)">${soLb(ultimo)}${
            dif != null ? ` · ${dif > 0 ? '+' : ''}${(dif * LB_POR_KG).toFixed(1)} lb` : ''}</small>` : ''}</div>
      </div>

      ${blocoEnergia(p, ultimaFicha, ultimo ?? p.peso_inicial_kg)}
      ${blocoEvolucao(p, pesos)}
      <div class="card" style="margin-bottom:12px">
        <div class="grid g2" style="gap:8px">
          ${[['Código', p.cod], ['Apelido', p.apelido], ['País', p.pais], ['Telefone', p.telefone],
             ['E-mail', p.email], ['Instagram', p.instagram], ['Objetivo', p.objetivo],
             ['Indicado por', p.indicacao],
             ['Nascimento', p.nascimento ? `${dataBR(p.nascimento)} (${idadePor(p.nascimento) || '?'} anos)` : ''],
             ['Sexo', p.sexo === 'M' ? 'Masculino' : p.sexo === 'F' ? 'Feminino' : ''],
             ['Altura', p.altura_cm ? p.altura_cm + ' cm' : ''],
             ['Peso inicial', p.peso_inicial_kg
               ? `${fmtPeso(p.peso_inicial_kg)}${p.inicio_em ? ' · desde ' + dataBR(p.inicio_em) : ''}`
               : ''],
             ['Profissão', p.profissao]]
            .map(([k, v]) => `<div><label>${k}</label><div>${esc(v || '—')}</div></div>`).join('')}
        </div>
        ${p.obs ? `<div style="margin-top:10px"><label>Observações</label><div>${esc(p.obs)}</div></div>` : ''}
        ${p.cods_antigos || p.nomes_antigos ? `<div style="margin-top:10px">
          <label>Cadastros unidos neste</label>
          <div class="dica" style="margin:2px 0 0">${
            [p.cods_antigos ? 'COD ' + esc(p.cods_antigos) : '',
              p.nomes_antigos ? esc(p.nomes_antigos) : ''].filter(Boolean).join(' · ')
          }</div></div>` : ''}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn" onclick="abrirConsulta(${p.id})">+ Ficha de consulta</button>
        <button class="btn ouro" onclick="abrirCalculadora(${p.id})">Calcular metabolismo</button>
        <button class="btn ghost" onclick="formPaciente(${p.id},1)">Editar cadastro</button>
        <button class="btn ghost" onclick="abrirContrato(${p.id})">+ Contrato</button>
        <button class="btn ghost" onclick="excluirPaciente(${p.id})"
          style="color:var(--erro);border-color:var(--erro);margin-left:auto"
          title="Apaga o paciente e tudo dele. Para a mesma pessoa em dois cadastros, use Unificar.">Excluir paciente</button>
        <button class="btn zap" onclick="waEnviar(${p.id})">WhatsApp</button>
        <button class="btn ghost" onclick="linkAnamnese(${p.id})">Mandar anamnese</button>
      </div>
    </div>

    <div data-p="consultas" class="hide">
      ${!d.consultas.length ? '<p class="vazio">Nenhuma ficha registrada ainda.</p>' :
        `<table><thead><tr><th>Data</th><th>Peso</th><th>Observações</th><th></th></tr></thead><tbody>
        ${d.consultas.map((c) => `<tr>
          <td><b>${dataBR(c.data)}</b></td>
          <td>${c.peso_kg ? c.peso_kg + ' kg' : '—'}${c.peso_lbs ? ` <small style="color:var(--txt-2)">/ ${c.peso_lbs} lbs</small>` : ''}</td>
          <td><small>${esc((c.observacoes || '').slice(0, 90))}</small></td>
          <td><button class="btn mini ghost" onclick="abrirConsulta(${p.id},${c.id})">Abrir</button></td>
        </tr>`).join('')}</tbody></table>`}
      <button class="btn" style="margin-top:12px" onclick="abrirConsulta(${p.id})">+ Nova ficha</button>
    </div>

    <div data-p="financeiro" class="hide">
      ${!d.contratos.length ? '<p class="vazio">Nenhum contrato cadastrado.</p>' :
        d.contratos.map((c) => `<div class="card" style="margin-bottom:10px">
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
            <span class="cod">${esc(c.codigo_plano || '—')}</span>
            <b>${money(c.valor_cobrado, c.moeda)}</b>
            <span class="tag">${esc(c.forma || '—')} ${c.qtd_parcelas}x</span>
            <span class="tag ${c.status === 'ativo' ? 'ativo' : 'encerrado'}">${c.status}</span>
            <small style="color:var(--txt-2);margin-left:auto">${dataBR(c.data_inicial)} → ${dataBR(c.data_final)}</small>
            <button class="btn mini ghost" title="Apagar este contrato e as parcelas dele"
              onclick="excluirContrato(${p.id},${c.id})"
              style="color:var(--erro);border-color:var(--erro)">Excluir</button>
          </div></div>`).join('')}
      ${!d.parcelas.length ? '' : `<table style="margin-top:8px"><thead><tr>
          <th>Parcela</th><th>Valor</th><th>Vence</th><th>Situação</th><th></th></tr></thead><tbody>
        ${d.parcelas.map((x) => `<tr>
          <td>${x.numero}/${x.total}</td>
          <td>${money(x.valor, x.moeda)}${x.pago ? ` <small style="color:var(--ok)">pago ${money(x.pago, x.moeda)}</small>` : ''}</td>
          <td>${dataBR(x.vencimento)}</td>
          <td><span class="tag ${x.status === 'paga' ? 'ativo' : x.vencimento < hojeISO() ? 'devendo' : ''}">${x.status}</span></td>
          <td style="text-align:right;white-space:nowrap">
            ${x.status !== 'paga' ? `<button class="btn mini" onclick="abrirPagamento(${p.id},${x.id},${x.valor - x.pago},'${x.moeda}',null,'${
              esc(x.vencimento || '')}')">Receber</button>` : ''}
            <button class="btn mini ghost" title="Mudar valor, vencimento ou moeda da parcela"
              onclick="editarParcela(${p.id},${x.id})">Ajustar</button></td>
        </tr>`).join('')}</tbody></table>`}

      ${!(d.pagamentos || []).length ? '' : `
        <label style="margin-top:14px;display:block">Pagamentos lançados</label>
        <table style="margin-top:4px"><thead><tr>
          <th>Data</th><th>Valor</th><th>Forma</th><th></th></tr></thead><tbody>
        ${d.pagamentos.map((g) => `<tr>
          <td>${dataBR(g.data)}</td>
          <td>${money(g.valor, g.moeda)}${Number(g.desconto) > 0
            ? ` <small style="color:var(--txt-2)">+ ${money(g.desconto, g.moeda)} de desconto</small>` : ''}
            ${g.moeda !== 'BRL' && g.valor_brl
              ? `<br><small style="color:var(--txt-2)">${money(g.valor_brl, 'BRL')}</small>` : ''}</td>
          <td>${esc(g.forma || '—')}${g.obs
            ? `<br><small style="color:var(--txt-2)">${esc(g.obs)}</small>` : ''}</td>
          <td style="text-align:right;white-space:nowrap">
            <button class="btn mini ghost" onclick='corrigirPagamento(${p.id},${
              JSON.stringify(g).replace(/'/g, "&#39;")})'>Editar</button>
          </td></tr>`).join('')}
        </tbody></table>`}

      <button class="btn ghost" style="margin-top:12px" onclick="abrirContrato(${p.id})">+ Contrato</button>
    </div>

    <div data-p="anexos" class="hide">
      ${blocoAnexos(p.id, d.anexos || [])}
    </div>

    <div data-p="inbody" class="hide">
      ${blocoInbody(p.id, p)}
    </div>

    <div data-p="anamnese" class="hide">
      ${!d.anamnese ? '<p class="vazio">Nenhuma anamnese vinculada a este paciente.</p>'
        : blocoAnamnese(d.anamnese, p, ultimo ?? p.peso_inicial_kg)}
    </div>`;

  modal(nomeCompleto(p), corpo);
  ligarDietaPaciente(p, ultimaFicha);
  $$('#abasPac button').forEach((b) => {
    b.onclick = () => {
      $$('#abasPac button').forEach((x) => x.classList.toggle('on', x === b));
      $$('[data-p]').forEach((x) => x.classList.toggle('hide', x.dataset.p !== b.dataset.a));
      // o InBody só vai ao banco quando ele abre a aba
      if (b.dataset.a === 'inbody' && p.inbody_ativo) pintarInbody(p.id);
    };
  });
  if (aba) {
    const alvo = $(`#abasPac button[data-a="${aba}"]`);
    if (alvo) alvo.click();
  }
}

/* ---------- campo que cresce sozinho ----------
   Na ficha de consulta ele vai escrevendo a refeição e o texto passava da
   altura da caixa: sobrava arrastar o risquinho do canto a cada bloco, no meio
   da call. Agora a caixa acompanha o que está sendo escrito. */
function crescerSozinho(el) {
  if (!el || el.dataset.cresce) return;
  el.dataset.cresce = '1';
  el.style.overflowY = 'hidden';
  const ajustar = () => {
    el.style.height = 'auto';
    el.style.height = Math.max(el.scrollHeight, 62) + 'px';
  };
  el.addEventListener('input', ajustar);
  ajustar();
}

function crescerTodos(raiz) {
  $$('textarea.cresce', raiz || document).forEach(crescerSozinho);
}

/* ---------- evolução do peso, pesagem por pesagem ----------
   O KPI só dizia o peso de agora e a diferença total. Para conversar com o
   paciente ele precisa da linha do tempo: cada pesagem com a data e quanto
   mexeu desde a anterior. O peso inicial do cadastro abre a lista, porque é
   dali que a pessoa partiu mesmo sem consulta registrada. */
function blocoEvolucao(p, pesos) {
  const linhas = [];
  if (Number(p.peso_inicial_kg) > 0) {
    linhas.push({ data: p.inicio_em, kg: Number(p.peso_inicial_kg), rot: 'início' });
  }
  (pesos || []).forEach((c) => linhas.push({ data: c.data, kg: Number(c.peso_kg) }));
  if (linhas.length < 2) return '';

  const primeiro = linhas[0].kg;
  return `<div class="card" style="margin-bottom:12px">
    <label>Evolução do peso</label>
    <table class="evo"><thead><tr>
      <th>Data</th><th>Peso</th><th>Desde a anterior</th><th>Desde o início</th>
    </tr></thead><tbody>
      ${linhas.map((l, i) => {
        const ant = i ? linhas[i - 1].kg : null;
        const dAnt = ant == null ? null : Math.round((l.kg - ant) * 10) / 10;
        const dIni = i ? Math.round((l.kg - primeiro) * 10) / 10 : null;
        const cor = (v) => (v === 0 ? '' : v < 0 ? 'baixou' : 'subiu');
        const sinal = (v) => `${v > 0 ? '+' : ''}${v.toLocaleString('pt-BR',
          { maximumFractionDigits: 1 })}`;
        return `<tr>
          <td>${l.data ? dataBR(l.data) : '—'}${l.rot
            ? ` <small style="color:var(--txt-2)">${l.rot}</small>` : ''}</td>
          <td><b>${soKg(l.kg)}</b> <small style="color:var(--txt-2)">${soLb(l.kg)}</small></td>
          <td class="${dAnt == null ? '' : cor(dAnt)}">${dAnt == null ? '—'
            : `${sinal(dAnt)} kg <small>${sinal(Math.round(dAnt * LB_POR_KG * 10) / 10)} lb</small>`}</td>
          <td class="${dIni == null ? '' : cor(dIni)}">${dIni == null ? '—'
            : `${sinal(dIni)} kg <small>${sinal(Math.round(dIni * LB_POR_KG * 10) / 10)} lb</small>`}</td>
        </tr>`;
      }).join('')}
    </tbody></table></div>`;
}

/* ---------- a tira de cima das fichas ----------
   Idade, altura, peso e o horário de onde a pessoa mora. Tudo que ele olha
   antes de falar: a idade entra no plano do WebDiet, o peso vai nas duas
   unidades, e o horário evita ligar às 6 da manhã para quem mora nos EUA. */
function tiraDoPaciente(p, pesoAtual) {
  const idade = idadePor(p.nascimento);
  const hora = p.fuso ? horaNoFuso(p.fuso) : null;
  const kg = pesoAtual ?? p.peso_inicial_kg;
  const itens = [
    idade ? `<b>${idade} anos</b>` : '<span class="tira-falta">sem nascimento</span>',
    p.altura_cm ? `<b>${p.altura_cm} cm</b> <small>${emPesInch(p.altura_cm)}</small>`
      : '<span class="tira-falta">sem altura</span>',
    kg ? `<b>${soKg(kg)}</b> <small>${soLb(kg)}</small>`
      : '<span class="tira-falta">sem peso</span>',
    // TMB e gasto ficam aqui também: é o número que ele usa para montar o
    // plano, e ir buscar noutra aba quebrava o ritmo da consulta
    (() => {
      const e = energiaDoCadastro(p, kg);
      if (!e || !e.tmb) return '';
      return `<span title="Harris-Benedict pelo cadastro${
        e.fator ? ` · fator de atividade ${e.fator}` : ''}${
        e.semSexo ? ' · sexo não informado: calculado como feminino' : ''}">
        <b>${Math.round(e.tmb)}</b> <small>TMB${e.semSexo ? '*' : ''}</small>${
  e.get ? ` <i>·</i> <b>${Math.round(e.get)}</b> <small>GET${e.semSexo ? '*' : ''}</small>` : ''}</span>`;
    })(),
    hora && hora !== '—'
      // a cidade clica junto com a hora: é nela que ele pensa, não no fuso
      ? `<span class="tira-hora" title="Ver os pacientes deste fuso"
          onclick="verFuso('${esc(p.fuso)}')"><small>${esc(p.cidade || p.fuso)}</small>
          <b>${hora}</b></span>`
      : '',
  ].filter(Boolean);
  return `<div class="tira-pac">${itens.join('<i>·</i>')}</div>`;
}

/* ---------- a resposta da anamnese, pronta para montar o WebDiet ----------
   No WebDiet ele digita idade, peso e altura em unidade americana. Os três
   ficam no topo, já convertidos, para ele não precisar converter na mão nem
   caçar o valor no meio das 40 respostas. */
const POL_POR_CM = 1 / 2.54;
function emPesInch(cm) {
  const t = Number(cm) * POL_POR_CM;
  if (!t) return '—';
  const pes = Math.floor(t / 12);
  return `${pes}' ${(t - pes * 12).toFixed(1)}"`;
}
/* A resposta do formulário guarda a data como o Google mandou (2004-02-10 ou
   com hora junto). Na tela sai no formato que ele lê. */
function dataResposta(v) {
  const s = String(v == null ? '' : v).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return s;
  return `${m[3]}/${m[2]}/${m[1]}`;
}
const PARECE_DATA = /^\d{4}-\d{2}-\d{2}([T ]|$)/;

function blocoAnamnese(a, p, pesoKg) {
  const dados = (() => { try { return JSON.parse(a.dados || '{}'); } catch { return {}; } })();
  const idade = idadePor(p.nascimento);
  const kg = Number(pesoKg) || null;
  const cm = Number(p.altura_cm) || null;
  /* TMB e gasto no mesmo quadro: é daqui que ele tira o número para montar o
     plano, e estava só na aba de consulta — abrir outra aba no meio da leitura
     da anamnese fazia ele perder onde estava. */
  const e = energiaDoCadastro(p, kg);
  const temEn = e && e.tmb;
  return `
    <div class="kpi-tmb" style="margin-bottom:12px">
      <div><span>Idade</span><b>${idade ? idade + ' anos' : '—'}</b></div>
      <div><span>Peso</span><b>${kg ? `${kg} kg` : '—'}
        <small style="font-size:12px;color:var(--txt-2);font-weight:400">
          ${kg ? ` · ${(kg / KG_POR_LB).toFixed(1)} lbs` : ''}</small></b></div>
      <div><span>Altura</span><b>${cm ? `${cm} cm` : '—'}
        <small style="font-size:12px;color:var(--txt-2);font-weight:400">
          ${cm ? ` · ${emPesInch(cm)}` : ''}</small></b></div>
      <div><span>TMB${temEn && e.semSexo ? '*' : ''}</span><b>${
  temEn ? Math.round(e.tmb) + ' kcal' : '—'}</b></div>
      <div><span>GET${temEn && e.semSexo ? '*' : ''}</span><b>${
  temEn && e.get ? Math.round(e.get) + ' kcal' : '—'}
        <small style="font-size:12px;color:var(--txt-2);font-weight:400">
          ${temEn && e.fator ? ` · fator ${e.fator}` : ''}</small></b></div>
      <div class="obs"><span>Formulário enviado em
        <b>${a.respondido_em ? dataBR(a.respondido_em) : '—'}</b> · origem ${esc(a.origem || '—')}
        ${a.criado_em || a.created_at ? ` · registrado em ${dataBR(String(a.criado_em || a.created_at).slice(0, 10))}` : ''}
        ${temEn && e.semSexo ? ' · <b>*sexo não informado</b>: TMB calculado como feminino' : ''}
        ${!temEn ? ' · sem TMB: falta ' + esc((FALTA_PRA_ENERGIA || []).join(', ') || 'peso, altura ou nascimento') : ''}</span></div>
    </div>
    <div class="card">
      <div id="anaCabeca" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;
        margin-bottom:8px">
        <button class="btn ghost mini" id="anaTraduzir"
          onclick="traduzirAnamnese(${a.id},${p.id})">Ver em português</button>
        <small id="anaTradNota" style="color:var(--txt-2);font-size:12.5px"></small>
      </div>
      <div id="anaRespostas">${listaRespostas(dados, traducaoDe(a))}</div>
    </div>`;
}

const traducaoDe = (a) => {
  try { return JSON.parse((a && a.traducao) || '{}'); } catch { return {}; }
};

/* A tradução é pedida uma vez e fica gravada: não muda, e refazer a cada
   abertura da ficha deixaria a tela esperando à toa. */
async function traduzirAnamnese(anamneseId, pacienteId) {
  const bt = $('#anaTraduzir'), nota = $('#anaTradNota');
  if (!bt) return;
  bt.disabled = true; bt.textContent = 'traduzindo…';
  nota.textContent = '';
  let r;
  try { r = await api(`/anamneses/${anamneseId}/traduzir`, { method: 'POST', body: {} }); }
  catch (e) {
    bt.disabled = false; bt.textContent = 'Ver em português';
    return modal('Tradutor não conectado', `<p style="font-size:14px;line-height:1.6">
      ${esc(e.message)}</p>`, '<button class="btn ghost" onclick="fecharModal()">Fechar</button>',
    { empilhar: true });
  }
  let dados = {};
  try {
    const d = await api('/pacientes/' + pacienteId);
    dados = JSON.parse((d.anamnese && d.anamnese.dados) || '{}');
  } catch { dados = {}; }
  $('#anaRespostas').innerHTML = listaRespostas(dados, r.traducao || {});
  bt.disabled = false;
  bt.textContent = 'Traduzir de novo';
  nota.textContent = r.novas
    ? `${r.novas} resposta${r.novas === 1 ? '' : 's'} traduzida${r.novas === 1 ? '' : 's'}`
      + (r.faltam ? ` · ${r.faltam} ficaram de fora (limite por vez)` : '')
      + (r.parcial ? ' · o tradutor parou no meio, clique de novo' : '')
    : 'já estava traduzida';
}

/* As respostas em si. Fica separado porque a tradução repinta só esta parte. */
function listaRespostas(dados, traducao) {
  return Object.entries(dados)
    .filter(([, v]) => v !== null && v !== '' && String(v) !== 'nan')
    .map(([k, v]) => {
      const txt = PARECE_DATA.test(String(v)) ? dataResposta(v) : String(v);
      const pt = traducao && traducao[k];
      return `<div style="padding:7px 0;border-bottom:1px solid var(--linha)">
        <label style="margin:0">${esc(k)}</label>
        <div>${esc(txt)}${emOncas(txt)}</div>
        ${pt && pt !== txt ? `<div class="resp-pt">${esc(pt)}</div>` : ''}</div>`;
    }).join('');
}

/* ---------- líquido em onças ----------
   Metade dos pacientes mora nos EUA e mede em copo e onça. A resposta vem em
   litro ou ml e ele tinha de abrir a calculadora para dizer quanto é. Sai ao
   lado da resposta, sem substituir o que a pessoa escreveu. */
function emOncas(txt) {
  const s = String(txt || '');
  // só o que é mesmo volume: "2 litros", "500ml", "1,5 L"
  const m = s.match(/(\d+(?:[.,]\d+)?)\s*(litros?|litro|l|ml|mls|mililitros?)\b/i);
  if (!m) return '';
  const n = Number(String(m[1]).replace(',', '.'));
  if (!(n > 0)) return '';
  const unidade = m[2].toLowerCase();
  const ml = /^(ml|mls|mililitro|mililitros)$/.test(unidade) ? n : n * 1000;
  if (ml < 30 || ml > 20000) return '';      // fora disso não é copo d'água
  const oz = ml / ML_POR_OZ;
  const cups = oz / 8;
  return ` <small class="em-oz" title="Padrão dos EUA: 1 fl oz = 29,5735 ml">≈ ${
    oz.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} fl oz${
    cups >= 1 ? ` · ${cups.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} cups` : ''}</small>`;
}

/* ---------- link do formulário de anamnese para um paciente ---------- */
async function linkAnamnese(pacienteId) {
  try {
    const r = await api(`/pacientes/${pacienteId}/anamnese-link`, { method: 'POST', body: {} });
    const p = (await api('/pacientes/' + pacienteId)).paciente;
    modal('Mandar o formulário de anamnese', `
      <p style="font-size:13.5px;color:var(--txt-2);margin:0 0 12px">
        Esse link é só deste paciente: a resposta cai direto na ficha dele,
        sem criar cadastro novo. Vale até ser respondido.</p>
      <label>Link</label>
      <input id="laLink" readonly onclick="this.select()" value="${esc(r.link)}"
        style="font-family:ui-monospace,monospace;font-size:12.5px">
      <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
        <button class="btn ghost mini" onclick="navigator.clipboard.writeText($('#laLink').value);toast('Link copiado')">Copiar</button>
        <a class="btn ghost mini" href="${esc(r.link)}" target="_blank" rel="noopener" style="text-decoration:none">Abrir</a>
        <button class="btn zap mini" id="laZap">Mandar no WhatsApp</button>
      </div>`, `
      <button class="btn ghost" onclick="abrirPaciente(${pacienteId})">Voltar à ficha</button>`);
    $('#laZap').onclick = () => zap(p.telefone,
      `Oi ${String(p.nome || '').trim().split(/\s+/)[0]}! Preenche esse formulário pra mim antes da nossa conversa: ${r.link}`);
  } catch (e) { toast(e.message); }
}

/* ---------- cadastro / edição de paciente ---------- */
async function formPaciente(id, voltarPraFicha) {
  let p = { status: 'ativo', pais: 'Brasil' };
  if (id) p = (await api('/pacientes/' + id)).paciente;
  const objs = String(p.objetivo || '').split(',').map((s) => s.trim()).filter(Boolean);
  /* O objetivo que veio da anamnese nem sempre é uma das quatro caixinhas —
     tem "Emagrecimento/ Definição muscular" e tem resposta em inglês. Sem
     entrar na lista, a caixinha não existia e salvar apagava o valor. */
  const listaObjs = [...new Set([...objs, ...OBJETIVOS])];

  const corpo = `
    <div class="grid g2">
      <div><label>Código (COD do formulário)</label><input id="pCod" value="${esc(p.cod || '')}"></div>
      <div><label>Situação</label><select id="pStatus">
        ${STATUS.map((s) => `<option value="${s}"${p.status === s ? ' selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}</select></div>
      <div><label>Nome completo *</label><input id="pNome" value="${esc(p.nome || '')}"></div>
      <div><label>Apelido interno</label><input id="pApelido" placeholder="como o Luca lembra dele" value="${esc(p.apelido || '')}"></div>
      <div><label>País</label><input id="pPais" list="listaPaises" value="${esc(p.pais || 'Brasil')}">
        <datalist id="listaPaises">${PAISES.map((x) => `<option value="${esc(x)}">`).join('')}</datalist></div>
      <div><label>Cidade</label><input id="pCidade" placeholder="ex.: San Diego, CA" value="${esc(p.cidade || '')}">
        <small id="pFusoAviso" style="display:block;font-size:12px;color:var(--txt-2);margin-top:4px">${
          p.fuso ? 'Fuso: ' + esc(p.fuso) : 'O fuso sai da cidade — é o horário que o WhatsApp respeita.'}</small>
        <input type="hidden" id="pFuso" value="${esc(p.fuso || '')}"></div>
      <div><label>Sexo</label><select id="pSexo">
        <option value=""${!p.sexo ? ' selected' : ''}>—</option>
        <option value="F"${p.sexo === 'F' ? ' selected' : ''}>Feminino</option>
        <option value="M"${p.sexo === 'M' ? ' selected' : ''}>Masculino</option></select></div>
      ${campoAltura('pAltura', 'pAltPes', 'pAltPol', p.altura_cm || null)}
      <div><label>WhatsApp (com DDI)</label><input id="pTel" placeholder="+55 51 99999-9999" value="${esc(p.telefone || '')}"></div>
      <div><label>E-mail</label><input id="pEmail" type="email" value="${esc(p.email || '')}"></div>
      <div><label>Instagram</label><input id="pInsta" value="${esc(p.instagram || '')}"></div>
      <div><label>Data de nascimento</label><input id="pNasc" type="date" value="${esc(p.nascimento || '')}"></div>
      <div><label>Profissão</label><input id="pProf" value="${esc(p.profissao || '')}"></div>
      ${campoPeso('pPesoIni', 'pPesoIniLb', p.peso_inicial_kg ?? null, 'Peso inicial')}
      <div><label>Início do processo</label>
        <input id="pInicio" type="date" value="${esc(p.inicio_em || '')}">
        <small style="display:block;font-size:12px;color:var(--txt-2);margin-top:4px">
          A data de onde a evolução de peso parte.</small></div>
    </div>

    <div class="kpi-tmb" id="pBlocoTmbNovo" style="margin-top:12px">
      <div><span>Metabolismo basal (TMB)</span><b id="pTmbNovo">—</b></div>
      <div><span>Gasto energético total</span><b id="pGetNovo">—</b></div>
      <div class="obs"><span id="pTmbNovoNota">Preencha sexo, altura, nascimento e peso inicial.</span></div>
    </div>
    <div style="margin-top:10px"><label>Objetivo</label>
      <div style="display:flex;gap:12px;flex-wrap:wrap">
        ${listaObjs.map((o) => `<label style="display:flex;gap:6px;align-items:center;font-weight:500;color:var(--txt)">
          <input type="checkbox" class="objChk" value="${esc(o)}" style="width:auto"${objs.includes(o) ? ' checked' : ''}> ${esc(o)}</label>`).join('')}
      </div></div>
    <div class="grid g2" style="margin-top:10px">
      <div><label>Indicado por</label><input id="pInd" value="${esc(p.indicacao || '')}"></div>
      <div><label>CPF</label><input id="pCpf" value="${esc(p.cpf || '')}"></div>
    </div>
    <div style="margin-top:10px"><label>Endereço</label><input id="pEnd" value="${esc(p.endereco || '')}"></div>
    <div style="margin-top:10px"><label>Alergia, intolerância, o que não come</label>
      <textarea id="pAlertas" placeholder="uma por linha — aparece em vermelho na ficha e na consulta"
        >${esc(p.alertas || '')}</textarea>
      <small style="display:block;font-size:12px;color:var(--txt-2);margin-top:4px">
        O que vier da anamnese continua aparecendo junto. Aqui é o que você mesmo anota.</small></div>
    <div style="margin-top:10px"><label>Observações</label><textarea id="pObs">${esc(p.obs || '')}</textarea></div>`;

  modal(id ? 'Editar paciente' : 'Novo paciente', corpo, `
    ${id ? `<button class="btn perigo" onclick="excluirPaciente(${id})">Excluir</button>` : ''}
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
    <button class="btn ouro" id="salvarPac">Salvar</button>`);

  /* TMB e gasto já no cadastro: ele vê o número enquanto digita e percebe na
     hora quando falta sexo ou nascimento, em vez de descobrir na consulta. */
  const pintarTmbCadastro = () => {
    const sim = { sexo: $('#pSexo').value, altura_cm: $('#pAltura').value,
      nascimento: $('#pNasc').value };
    const e = energiaDoCadastro(sim, $('#pPesoIni').value);
    $('#pTmbNovo').textContent = e.tmb ? fmtKcal(e.tmb) : '—';
    $('#pGetNovo').textContent = e.get ? fmtKcal(e.get) : '—';
    $('#pTmbNovoNota').innerHTML = e.tmb
      ? `${e.kg} kg, ${sim.altura_cm} cm, ${e.idade} anos · Harris-Benedict × ${e.fator}`
        + (e.semSexo ? ' · <b style="color:var(--alerta)">sem o sexo, usou a tabela feminina</b>' : '')
      : `Falta ${(e.falta || []).join(', ')} para calcular.`;
  };
  ligarAltura('pAltura', 'pAltPes', 'pAltPol', pintarTmbCadastro);
  ligarPeso('pPesoIni', 'pPesoIniLb', pintarTmbCadastro);
  $('#pSexo').onchange = pintarTmbCadastro;
  $('#pNasc').onchange = pintarTmbCadastro;
  pintarTmbCadastro();
  ligarCidadeFuso('pCidade', 'pPais', 'pFuso', 'pFusoAviso');
  const liberar = travarSeMexer(AVISO_SAIR('o cadastro'));

  $('#salvarPac').onclick = async () => {
    const body = {
      cod: $('#pCod').value.trim(), nome: $('#pNome').value.trim(), apelido: $('#pApelido').value.trim(),
      pais: $('#pPais').value, cidade: $('#pCidade').value.trim(), fuso: $('#pFuso').value || null,
      telefone: $('#pTel').value.trim(), email: $('#pEmail').value.trim(),
      instagram: $('#pInsta').value.trim(), nascimento: $('#pNasc').value, profissao: $('#pProf').value.trim(),
      objetivo: $$('.objChk').filter((c) => c.checked).map((c) => c.value).join(', '),
      indicacao: $('#pInd').value.trim(), cpf: $('#pCpf').value.trim(),
      endereco: $('#pEnd').value.trim(), obs: $('#pObs').value.trim(), status: $('#pStatus').value,
      sexo: $('#pSexo').value || null, altura_cm: $('#pAltura').value || null,
      alertas: $('#pAlertas').value,
      peso_inicial_kg: $('#pPesoIni').value || null,
      inicio_em: $('#pInicio').value || null,
    };
    if (!body.nome) return toast('Informe o nome.');
    try {
      if (id) await api('/pacientes/' + id, { method: 'PUT', body });
      else await api('/pacientes', { method: 'POST', body });
      liberar(); fecharModal(true); toast('Paciente salvo');
      CACHE.pacientes = null;
      /* Veio da ficha: reabre a ficha com o dado novo. Antes caía na lista e
         parecia que não tinha salvado, porque a tela mostrava o valor velho. */
      if (voltarPraFicha && id) { abrirPaciente(id); return; }
      if (TELA === 'pacientes') carregarPacientes(true); else telaHome();
    } catch (e) { toast(e.message); }
  };
}

/* Excluir paciente mora lá em cima, junto do resto do que apaga de verdade.
   A versão que existia aqui era um confirm() simples contra uma rota que nem
   existia no servidor: parecia funcionar e não apagava nada. */

/* ==========================================================
   ANEXOS — o plano de dieta que o Luca monta em outro sistema
   entra aqui com data e observação, e o histórico fica na ficha.
   ========================================================== */
const TIPOS_ANEXO = [['dieta', 'Plano de dieta'], ['treino', 'Plano de treino'],
  ['exame', 'Exame'], ['foto', 'Foto'], ['outro', 'Outro']];
const rotuloTipo = (t) => (TIPOS_ANEXO.find(([k]) => k === t) || [, t])[1];
const tamanhoLegivel = (b) => !b ? '—'
  : b < 1024 ? b + ' B'
  : b < 1048576 ? (b / 1024).toFixed(0) + ' KB'
  : (b / 1048576).toFixed(1) + ' MB';

function blocoAnexos(pacienteId, anexos) {
  const porTipo = {};
  anexos.forEach((a) => { (porTipo[a.tipo] = porTipo[a.tipo] || []).push(a); });
  // o mais recente de cada tipo é o que vale hoje
  const atual = {};
  Object.entries(porTipo).forEach(([t, lista]) => { atual[t] = lista[0].id; });

  const linha = (a) => `
    <div class="linha-aviso">
      <span class="tag ${atual[a.tipo] === a.id ? 'ativo' : ''}" style="min-width:74px;text-align:center">
        ${atual[a.tipo] === a.id ? 'atual' : dataBR(a.data_ref).slice(0, 5)}</span>
      <div class="txt">
        <b>${esc(a.titulo || a.arquivo_nome)}</b>
        <small>${dataBR(a.data_ref)} · ${esc(a.arquivo_nome)} · ${tamanhoLegivel(a.tamanho)}
          ${a.obs ? `<br><span style="color:var(--txt)">${esc(a.obs)}</span>` : ''}</small>
      </div>
      <button class="btn mini ghost" onclick="abrirAnexo(${a.id})">Abrir</button>
      <button class="btn mini ghost" onclick="editarAnexo(${a.id},${pacienteId})">Editar</button>
      <button class="btn mini perigo" onclick="excluirAnexo(${a.id},${pacienteId})">Excluir</button>
    </div>`;

  // o que ele abre toda hora é o plano de agora; anexar é eventual, fica recolhido
  return `
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px">
      <button class="btn ouro" onclick="mostrarEnvioAnexo()" id="axAbrir">+ Anexar arquivo</button>
      <small style="color:var(--txt-2)">Cada troca de dieta entra como um anexo novo — o antigo não some.</small>
    </div>

    <div class="card hide" id="axForm" style="margin-bottom:12px">
      <h3>Anexar arquivo</h3>
      <p style="font-size:12.5px;color:var(--txt-2);margin:2px 0 12px">
        O plano que você monta no outro sistema fica guardado aqui, com data.</p>
      <div class="grid g2">
        <div><label>Tipo</label><select id="axTipo">
          ${TIPOS_ANEXO.map(([k, r]) => `<option value="${k}">${r}</option>`).join('')}</select></div>
        <div><label>Data do plano</label><input id="axData" type="date" value="${hojeISO()}"></div>
      </div>
      <div style="margin-top:10px"><label>Título</label>
        <input id="axTitulo" placeholder="ex.: Dieta fase 2 — corte"></div>
      <div style="margin-top:10px"><label>Observação</label>
        <textarea id="axObs" placeholder="o que mudou em relação ao anterior"></textarea></div>
      <div style="margin-top:10px"><label>Arquivo (até 25 MB)</label>
        <input id="axArquivo" type="file"></div>
      <div style="display:flex;gap:8px;margin-top:12px">
        <button class="btn ouro" onclick="enviarAnexo(${pacienteId})" id="axEnviar">Anexar</button>
        <button class="btn ghost" onclick="mostrarEnvioAnexo(false)">Cancelar</button>
      </div>
      <div id="axStatus" style="margin-top:10px;font-size:13px"></div>
    </div>

    ${!anexos.length ? '<p class="vazio">Nenhum arquivo anexado ainda.</p>' :
      TIPOS_ANEXO.filter(([k]) => porTipo[k]).map(([k, r]) => `
        <div class="card" style="margin-bottom:12px">
          <h3>${r} <span class="tag">${porTipo[k].length}</span></h3>
          ${porTipo[k].map(linha).join('')}
        </div>`).join('')}`;
}

function mostrarEnvioAnexo(abrir = true) {
  $('#axForm').classList.toggle('hide', !abrir);
  $('#axAbrir').classList.toggle('hide', abrir);
  if (abrir) $('#axTitulo').focus();
}

async function enviarAnexo(pacienteId) {
  const arq = $('#axArquivo').files[0];
  const st = $('#axStatus'), btn = $('#axEnviar');
  if (!arq) return toast('Escolha um arquivo.');
  if (arq.size > 25 * 1024 * 1024) return toast('Arquivo acima de 25 MB.');

  const fd = new FormData();
  fd.append('arquivo', arq);
  fd.append('paciente_id', pacienteId);
  fd.append('tipo', $('#axTipo').value);
  fd.append('data_ref', $('#axData').value || hojeISO());
  fd.append('titulo', $('#axTitulo').value);
  fd.append('obs', $('#axObs').value);

  btn.disabled = true; st.textContent = 'Enviando…';
  try {
    const r = await fetch('/api/anexos', {
      method: 'POST', headers: { authorization: 'Bearer ' + TOKEN }, body: fd });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'erro ao enviar');
    toast('Arquivo anexado');
    fecharModal(); abrirPaciente(pacienteId, 'anexos');
  } catch (e) {
    st.innerHTML = `<b style="color:var(--erro)">${esc(e.message)}</b>`;
    btn.disabled = false;
  }
}

// baixa com o token da sessão e abre numa aba; link direto não carrega cabeçalho
async function abrirAnexo(id) {
  toast('Abrindo…');
  try {
    const r = await fetch(`/api/anexos/${id}/arquivo`, { headers: { authorization: 'Bearer ' + TOKEN } });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'não consegui abrir');
    const url = URL.createObjectURL(await r.blob());
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { toast(e.message); }
}

async function editarAnexo(id, pacienteId) {
  const { anexos } = await api('/anexos?paciente_id=' + pacienteId);
  const a = anexos.find((x) => x.id === id);
  if (!a) return toast('Anexo não encontrado.');
  modal('Editar anexo', `
    <div class="grid g2">
      <div><label>Tipo</label><select id="edTipo">
        ${TIPOS_ANEXO.map(([k, r]) => `<option value="${k}"${a.tipo === k ? ' selected' : ''}>${r}</option>`).join('')}
      </select></div>
      <div><label>Data do plano</label><input id="edData" type="date" value="${esc(a.data_ref || '')}"></div>
    </div>
    <div style="margin-top:10px"><label>Título</label>
      <input id="edTitulo" value="${esc(a.titulo || '')}"></div>
    <div style="margin-top:10px"><label>Observação</label>
      <textarea id="edObs">${esc(a.obs || '')}</textarea></div>
    <p style="font-size:12.5px;color:var(--txt-2);margin:10px 0 0">
      Arquivo: ${esc(a.arquivo_nome)} · ${tamanhoLegivel(a.tamanho)}.
      Para trocar o arquivo, anexe um novo — o histórico fica.</p>`, `
    <button class="btn ghost" onclick="if(fecharModal())abrirPaciente(${pacienteId})">Cancelar</button>
    <button class="btn ouro" id="edSalvar">Salvar</button>`);
  $('#edSalvar').onclick = async () => {
    await api('/anexos/' + id, { method: 'PUT', body: {
      tipo: $('#edTipo').value, data_ref: $('#edData').value,
      titulo: $('#edTitulo').value, obs: $('#edObs').value } });
    toast('Anexo atualizado'); abrirPaciente(pacienteId);
  };
}

async function excluirAnexo(id, pacienteId) {
  if (!confirm('Excluir este anexo? O arquivo sai do armazenamento e não volta.')) return;
  await api('/anexos/' + id, { method: 'DELETE' });
  toast('Anexo excluído'); abrirPaciente(pacienteId);
}

/* ==========================================================
   FICHA DE CONSULTA — o caderno
   Refeições viraram lista: ele acrescenta as que quiser e põe
   horário em cada uma. O objetivo e a TMB ficam à vista, e a
   TMB recalcula sozinha ao digitar o peso — inclusive porque
   a idade usada é a do DIA DA CONSULTA, então o metabolismo
   muda sozinho quando o paciente faz aniversário.
   ========================================================== */
const REFEICOES_PADRAO = ['Café da manhã', 'Lanche (manhã)', 'Almoço',
  'Lanche (tarde)', 'Jantar', 'Ceia'];

// fichas antigas guardavam 6 colunas fixas; viram lista sem perder nada
/* A ficha do dia é uma lista só: treino e refeições, na ordem em que ele
   arrastou, cada um com hora. Fichas antigas não têm essa lista — então o
   treino da coluna e as refeições fixas viram itens aqui. */
function blocosDaFicha(c) {
  let itens = null;
  if (c && c.refeicoes) {
    try {
      const l = JSON.parse(c.refeicoes);
      if (Array.isArray(l) && l.length) itens = l.map((r) => ({ tipo: 'refeicao', ...r }));
    } catch { /* json torto: cai para as colunas antigas */ }
  }
  if (!itens) {
    const velhas = [['Café da manhã', 'cafe'], ['Lanche (manhã)', 'lanche_manha'],
      ['Almoço', 'almoco'], ['Lanche (tarde)', 'lanche_tarde'],
      ['Jantar', 'jantar'], ['Ceia', 'ceia']];
    itens = (c && velhas.some(([, k]) => c[k]))
      ? velhas.map(([nome, k]) => ({ tipo: 'refeicao', nome, hora: '', texto: c[k] || '' }))
      : REFEICOES_PADRAO.map((nome) => ({ tipo: 'refeicao', nome, hora: '', texto: '' }));
  }
  if (!itens.some((r) => r.tipo === 'treino')) {
    itens.unshift({ tipo: 'treino', nome: 'Treino', hora: '', texto: (c && c.treino) || '' });
  }
  return itens;
}

let REF_ATUAIS = [];

function linhaRefeicao(r, i) {
  const treino = r.tipo === 'treino';
  return `
    <div class="refeicao${treino ? ' e-treino' : ''}" data-ord data-tipo="${treino ? 'treino' : 'refeicao'}" data-ref="${i}">
      <div class="rot">
        <span class="ord-pega" title="Arraste para mudar a ordem">⋮⋮</span>
        <button type="button" class="refFeito${r.feito ? ' on' : ''}"
          title="Marcar quando esta parte já estiver no WebDiet"
          aria-pressed="${r.feito ? 'true' : 'false'}"></button>
        <input class="refNome" value="${esc(r.nome)}" placeholder="${treino ? 'treino' : 'nome da refeição'}">
        <input class="refHora" type="time" value="${esc(r.hora || '')}" title="Horário">
        <button type="button" class="btn mini ghost refTirar" title="Remover">×</button>
      </div>
      <textarea class="refTexto cresce">${esc(r.texto || '')}</textarea>
    </div>`;
}

function pintarRefeicoes() {
  const lista = $('#refLista');
  lista.innerHTML = REF_ATUAIS.map(linhaRefeicao).join('');
  $$('#refLista .refTirar').forEach((b, i) => {
    b.onclick = () => { lerRefeicoes(); REF_ATUAIS.splice(i, 1); pintarRefeicoes(); };
  });
  /* Clicar na bolinha marca que aquela parte já foi para o WebDiet. Não
     repinta a lista: repintar perderia o que ele está digitando ao lado. */
  $$('#refLista .refFeito').forEach((b) => {
    b.onclick = () => {
      const on = b.classList.toggle('on');
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    };
  });
  listaOrdenavel(lista, lerRefeicoes);
  crescerTodos(lista);
}

function lerRefeicoes() {
  // lê a ordem do DOM, que é o que ele acabou de arrastar
  REF_ATUAIS = $$('#refLista .refeicao').map((el) => ({
    tipo: el.dataset.tipo === 'treino' ? 'treino' : 'refeicao',
    nome: $('.refNome', el).value.trim(),
    hora: $('.refHora', el).value,
    texto: $('.refTexto', el).value,
    feito: $('.refFeito', el).classList.contains('on') ? 1 : 0,
  }));
}

function adicionarRefeicao(tipo) {
  lerRefeicoes();
  REF_ATUAIS.push({ tipo: tipo === 'treino' ? 'treino' : 'refeicao',
    nome: tipo === 'treino' ? 'Treino' : '', hora: '', texto: '' });
  pintarRefeicoes();
  const alvo = tipo === 'treino' ? $$('#refLista .refTexto').pop() : $$('#refLista .refNome').pop();
  if (alvo) alvo.focus();
}

/* Arrastar pela pega para reordenar. Move o elemento de verdade em vez de
   repintar a lista — repintar perderia o que ele digitou e o cursor. */
function listaOrdenavel(container, aoTerminar) {
  let item = null, ultimoY = 0;

  /* Move/solta ficam no documento, não na pega: arrastar move o próprio nó no
     DOM, e mover um nó solta a captura do ponteiro — o pointerup deixava de
     chegar na pega e a ordem nova nunca era salva. */
  const mover = (ev) => {
    if (!item) return;
    if (Math.abs(ev.clientY - ultimoY) < 2) return;   // tremida de mão não conta
    const descendo = ev.clientY > ultimoY;
    ultimoY = ev.clientY;
    const sob = document.elementFromPoint(ev.clientX, ev.clientY);
    const alvo = sob && sob.closest ? sob.closest('[data-ord]') : null;
    if (!alvo || alvo === item || alvo.parentNode !== container) return;
    // troca assim que encosta no vizinho, pelo sentido em que ele está indo:
    // esperar passar da metade parecia travado com campos altos
    container.insertBefore(item, descendo ? alvo.nextSibling : alvo);
  };

  const soltar = () => {
    if (!item) return;
    item.classList.remove('ord-mov');
    container.classList.remove('ord-ativo');
    item = null;
    document.removeEventListener('pointermove', mover, true);
    document.removeEventListener('pointerup', soltar, true);
    document.removeEventListener('pointercancel', soltar, true);
    if (aoTerminar) aoTerminar();
  };

  $$('.ord-pega', container).forEach((pega) => {
    pega.style.touchAction = 'none';
    pega.onpointerdown = (ev) => {
      const alvo = pega.closest('[data-ord]');
      if (!alvo) return;
      ev.preventDefault();
      item = alvo;
      ultimoY = ev.clientY;
      item.classList.add('ord-mov');
      container.classList.add('ord-ativo');
      document.addEventListener('pointermove', mover, true);
      document.addEventListener('pointerup', soltar, true);
      document.addEventListener('pointercancel', soltar, true);
    };
  });
}

async function abrirConsulta(pacienteId, consultaId) {
  await carregarObjetivos();
  if (!CACHE.settings) CACHE.settings = (await api('/settings')).settings;
  const d = await api('/pacientes/' + pacienteId);
  const p = d.paciente;
  const c = consultaId ? d.consultas.find((x) => x.id === consultaId) || {} : {};
  REF_ATUAIS = blocosDaFicha(consultaId ? c : null);

  const dataFicha = c.data || hojeISO();
  /* As três pesagens que importam na consulta: de onde ele partiu, onde
     estava da última vez e onde está hoje. Editando uma ficha antiga, a
     "última" é a de antes dela, não a mais recente de todas. */
  const comPeso = d.consultas.filter((x) => x.peso_kg && x.id !== consultaId);
  /* Na primeira consulta não existe pesagem anterior, mas o peso inicial pode
     estar no cadastro — foi a própria pessoa que informou no formulário. Sem
     isto a caixa ficava vazia justamente na consulta que mais importa. */
  const doCadastro = Number(p.peso_inicial_kg) > 0
    ? { peso_kg: Number(p.peso_inicial_kg), data: p.inicio_em || null, doCadastro: true }
    : null;
  const inicial = comPeso[comPeso.length - 1] || doCadastro;   // da mais nova para a mais velha
  const anterior = comPeso.find((x) => x.data <= dataFicha) || comPeso[0] || doCadastro;
  const mesmaDoInicio = !!inicial && !!anterior
    && (inicial === anterior || (inicial.id && inicial.id === anterior.id));
  const objetivoAtual = c.objetivo || p.objetivo || '';
  const listaObj = [...new Set([...OBJETIVOS, ...String(objetivoAtual).split(',').map((s) => s.trim())])]
    .filter(Boolean);
  /* A tabela de fatores é diferente por sexo (homem Leve=1.56, mulher 1.55).
     Uma ficha gravada antes de o sexo ser preenchido guarda um fator que não
     existe na tabela nova — e aí nenhuma opção ficava marcada, o navegador
     mostrava a primeira (Sedentário) e o GET despencava. Quando o valor
     gravado não está na tabela, ele entra como opção própria. */
  const fs = fatores(p.sexo || 'F');
  const fatorAtual = Number(c.fator_atividade)
    || (fs[Math.min(1, fs.length - 1)] || {}).fator || 1.55;
  const listaFatores = fs.some((f) => f.fator === fatorAtual)
    ? fs
    : [...fs, { nome: 'Gravado nesta ficha', fator: fatorAtual }]
      .sort((a, b) => a.fator - b.fator);

  const corpo = `
    <div class="caderno">
      <div class="cab">
        <div><label>Nome</label>
          <div style="font-size:17px;font-weight:650">${esc(p.nome)}
            ${p.apelido ? `<span class="apelido">“${esc(p.apelido)}”</span>` : ''}</div>
          <div style="margin-top:4px">${p.cod ? `<span class="cod">COD ${esc(p.cod)}</span>` : ''}</div>
          ${tiraDoPaciente(p, c.peso_kg ?? null)}
          ${faixaAlertas(d.alertas, null)}
        </div>
        <div><label>Data</label><input id="cData" type="date" value="${esc(dataFicha)}"></div>
      </div>

      <div class="pesos">
        <div class="pes-ref">
          <span>Peso inicial</span>
          <b>${inicial ? fmtPeso(inicial.peso_kg) : '—'}</b>
          <small>${!inicial ? 'esta é a primeira pesagem'
            : inicial.doCadastro
              ? (inicial.data ? dataBR(inicial.data) + ' · do cadastro' : 'do cadastro')
              : dataBR(inicial.data)}</small>
        </div>
        <div class="pes-ref">
          <span>${mesmaDoInicio ? 'Também a última' : 'Última consulta'}</span>
          <b>${anterior ? fmtPeso(anterior.peso_kg) : '—'}</b>
          <small>${!anterior ? 'sem consulta anterior'
            : anterior.doCadastro
              ? (anterior.data ? dataBR(anterior.data) + ' · do cadastro' : 'do cadastro')
              : dataBR(anterior.data)}</small>
        </div>
        <div class="pes-hoje">
          <span>Peso de hoje</span>
          <div class="grid g2" style="gap:8px">
            ${campoPeso('cKg', 'cLbs', c.peso_kg ?? null)}
          </div>
        </div>
      </div>
      <p class="pes-linha" id="cDelta"></p>

      <div class="grid g2" style="margin:0 0 4px">
        ${campoAltura('cAltCm', 'cAltPes', 'cAltPol', p.altura_cm ?? null)}
      </div>
      <p style="margin:0 0 12px;font-size:12px;color:var(--txt-2)">
        A altura vem do cadastro. Corrigindo aqui, o cadastro é corrigido junto ao salvar.</p>

      <div class="grid g2" style="margin-bottom:12px">
        <div><label>Objetivo de agora</label>
          <select id="cObjetivo">
            <option value="">— sem objetivo definido —</option>
            ${listaObj.map((o) => `<option${o === objetivoAtual ? ' selected' : ''}>${esc(o)}</option>`).join('')}
          </select>
          <small style="display:block;font-size:12px;color:var(--txt-2);margin-top:4px">
            Trocar aqui atualiza o objetivo do paciente.</small></div>
        <div><label>Nível de atividade</label>
          <select id="cFator">${listaFatores.map((f) => `<option value="${f.fator}"${
            fatorAtual === f.fator ? ' selected' : ''}>${esc(f.nome)} (${f.fator})</option>`).join('')}
          </select>
          ${p.sexo ? '' : `<small style="display:block;font-size:12px;color:var(--alerta);margin-top:4px">
            Sem o sexo no cadastro, a tabela usada é a feminina — e o TMB sai errado para homem.</small>`}</div>
      </div>

      <div class="kpi-tmb" id="cBlocoTmb">
        <div><span>Metabolismo basal (TMB)</span><b id="cTmbFicha">—</b></div>
        <div><span>Gasto energético total</span><b id="cGetFicha">—</b></div>
        <div class="obs"><span id="cTmbNota"></span></div>
      </div>

      <div class="grid g2" style="margin-top:12px">
        <div><label>Calorias da dieta (kcal/dia)</label>
          <input id="cDieta" type="number" step="1" min="0"
                 value="${c.dieta_kcal ?? p.dieta_kcal ?? ''}">
          <small style="display:block;font-size:12px;color:var(--txt-2);margin-top:4px">
            O que a dieta que você montou entrega por dia.</small></div>
        <div class="saldo" id="cBlocoSaldo">
          <span>Saldo calórico</span>
          <b id="cSaldo">—</b>
          <small id="cSaldoDet"></small>
        </div>
      </div>

      <div id="refLista" style="margin-top:14px"></div>
      <p style="margin:6px 0 0;font-size:12px;color:var(--txt-2)">
        Arraste pelo ⋮⋮ para mudar a ordem do dia.</p>

      <div style="padding-top:14px"><label>Observações</label>
        <textarea id="cObs" class="cresce" style="min-height:80px">${esc(c.observacoes || '')}</textarea></div>
    </div>`;

  modal(consultaId ? 'Ficha de consulta' : 'Nova ficha de consulta', corpo, `
    ${consultaId ? `<button class="btn perigo" onclick="excluirConsulta(${consultaId},${pacienteId})">Excluir</button>` : ''}
    <button class="btn ghost" onclick="adicionarRefeicao('treino')">+ Treino</button>
    <button class="btn ghost" onclick="adicionarRefeicao()">+ Refeição</button>
    <button class="btn ghost" onclick="calculadoraDaFicha(${pacienteId})">Calculadora</button>
    <button class="btn ghost" onclick="window.print()">Imprimir</button>
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
    <button class="btn ouro" id="salvarCons">Salvar ficha</button>`, { fundoNaoFecha: true });

  pintarRefeicoes();
  crescerSozinho($('#cObs'));

  const kg = $('#cKg'), lbs = $('#cLbs');
  let ULTIMO = { tmb: null, get: null };

  const liberar = travarSeMexer(AVISO_SAIR('a ficha'));

  /* A diferença em kg e em %, contra a última consulta e contra o início.
     Perder ou ganhar peso não é bom nem ruim sozinho — quem diz isso é o
     objetivo —, então vai seta e palavra, e a cor só separa os sentidos. */
  function pintarDiferenca() {
    const alvo = $('#cDelta');
    if (!alvo) return;
    const v = Number(kg.value);
    if (!anterior && !inicial) {
      alvo.innerHTML = '<span class="pes-nada">Primeira pesagem deste paciente.</span>';
      return;
    }
    if (!v) {
      alvo.innerHTML = '<span class="pes-nada">Preencha o peso de hoje para ver a diferença.</span>';
      return;
    }
    const pedaco = (base, rot) => {
      if (!base) return '';
      const dd = Math.round((v - base.peso_kg) * 10) / 10;
      if (dd === 0) return `<span class="dif igual">= mesmo peso ${rot}</span>`;
      const pct = base.peso_kg ? Math.abs(dd / base.peso_kg) * 100 : 0;
      return `<span class="dif ${dd < 0 ? 'baixou' : 'subiu'}">${dd < 0 ? '▼' : '▲'}
        <b>${fmtPeso(Math.abs(dd))}</b>
        <i>${pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</i>
        ${rot}</span>`;
    };
    alvo.innerHTML = [pedaco(anterior, 'desde a última'),
      mesmaDoInicio ? '' : pedaco(inicial, 'desde o início')].filter(Boolean).join('');
  }

  function recalcular() {
    pintarDiferenca();
    // idade na DATA DA FICHA: o metabolismo muda sozinho no aniversário
    const idade = idadePor(p.nascimento, $('#cData').value || hojeISO());
    const alturaAgora = Number($('#cAltCm').value) || 0;
    const tmb = tmbHarrisBenedict(p.sexo || 'F', Number(kg.value), alturaAgora, idade);
    const fator = Number($('#cFator').value) || 0;
    const get = tmb != null && fator ? tmb * fator : null;
    ULTIMO = { tmb, get, fator };

    $('#cTmbFicha').textContent = tmb == null ? '—' : fmtKcal(kcal(tmb));
    $('#cGetFicha').textContent = get == null ? '—' : fmtKcal(kcal(get));

    // o que falta pode estar no cadastro ou aqui na ficha: o aviso diz onde
    const noCadastro = [];
    if (!p.sexo) noCadastro.push('sexo');
    if (!idade) noCadastro.push('data de nascimento');
    const semAltura = !alturaAgora;
    const semPeso = !Number(kg.value);
    $('#cTmbNota').innerHTML = noCadastro.length
      ? `Falta <b>${noCadastro.join(', ')}</b> no cadastro do paciente.
         <a href="#" onclick="event.preventDefault();if(fecharModal())formPaciente(${p.id})">Completar agora</a>`
      : semAltura ? 'Preencha a altura acima e a TMB aparece aqui.'
      : semPeso ? 'Preencha o peso acima e a TMB aparece aqui.'
      : `${idade} anos na data da ficha · Harris-Benedict × ${fator}` +
        (anterior && anterior.tmb ? ` · na ficha anterior era ${fmtKcal(kcal(anterior.tmb))}` : '');
    $('#cBlocoTmb').classList.toggle('incompleto', noCadastro.length > 0 || semPeso || semAltura);
    pintarSaldo();
  }

  function pintarSaldo() {
    const s = saldoCalorico($('#cDieta').value, ULTIMO.get ? kcal(ULTIMO.get) : 0);
    const bloco = $('#cBlocoSaldo');
    bloco.dataset.tipo = s ? s.tipo : '';
    $('#cSaldo').innerHTML = !s ? '—'
      : `<i>${SETA_SALDO[s.tipo]}</i> ${esc(saldoLegivel(s))}`;
    $('#cSaldoDet').textContent = s ? saldoDetalhe(s)
      : (Number($('#cDieta').value) > 0
        ? 'Falta o gasto energético — preencha peso e altura acima.'
        : 'Preencha as calorias da dieta ao lado.');
  }

  ligarPeso('cKg', 'cLbs', recalcular);
  ligarAltura('cAltCm', 'cAltPes', 'cAltPol', recalcular);
  $('#cData').onchange = recalcular;
  $('#cFator').onchange = recalcular;
  $('#cDieta').oninput = pintarSaldo;
  recalcular();

  $('#salvarCons').onclick = async () => {
    lerRefeicoes();
    if (!(await confirmarAlertas(d.alertas, REF_ATUAIS))) return;
    const body = {
      paciente_id: pacienteId, data: $('#cData').value || hojeISO(),
      peso_kg: kg.value, peso_lbs: lbs.value,
      altura_cm: $('#cAltCm').value || null,
      observacoes: $('#cObs').value,
      refeicoes: REF_ATUAIS.filter((r) => r.nome),
      objetivo: $('#cObjetivo').value || null,
      tmb: ULTIMO.tmb ? kcal(ULTIMO.tmb) : null,
      get_kcal: ULTIMO.get ? kcal(ULTIMO.get) : null,
      fator_atividade: ULTIMO.fator || null,
      dieta_kcal: $('#cDieta').value === '' ? null : $('#cDieta').value,
    };
    try {
      if (consultaId) await api('/consultas/' + consultaId, { method: 'PUT', body });
      else await api('/consultas', { method: 'POST', body });
      liberar();
      // o detalhe sai do formulário antes de fechar: depois o campo não existe
      const quem = `${nomeCompleto(p).replace(/<[^>]*>/g, '')} · ${dataBR($('#cData').value)}`;
      fecharModal(true);
      salvou('Ficha de consulta salva', quem);
      CACHE.pacientes = null;   // a altura pode ter mudado o cadastro
      if (TELA === 'pacientes') carregarPacientes(true); else if (TELA === 'home') telaHome();
    } catch (e) { toast(e.message); }
  };
}

/* ---------- a conferida da alergia antes de salvar o plano ----------
   O plano sai daqui para o WebDiet e vai para a mão do paciente. Mandar um
   alimento que ele não come é o erro mais caro desta tela, e é fácil: a
   alergia está escrita no topo e ainda assim passa. Então o sistema procura
   cada alerta dentro do que foi montado, mostra o que achou, e só libera o
   salvar depois do visto. Não é para julgar — às vezes o alimento aparece
   porque está escrito "sem lactose" —, é para ele olhar antes de mandar. */
const PALAVRA_BOBA = /^(com|sem|para|pela|pelo|que|uma|uns|dos|das|nao|não|mais|menos|leve|forte|muito|pouco|grau|tipo|evitar|alergia|intoler[aâ]ncia|restri[cç][aã]o|alimentar|derivados?)$/i;

function acheiNoPlano(alerta, texto) {
  const palavras = semAcento(alerta).split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !PALAVRA_BOBA.test(w));
  return palavras.filter((w) => texto.includes(w));
}

function confirmarAlertas(alertas, refeicoes) {
  const l = (alertas || []).filter((a) => a && a.texto);
  if (!l.length) return Promise.resolve(true);

  const texto = semAcento((refeicoes || []).map((r) => `${r.nome} ${r.texto || ''}`).join(' '));
  const achados = l.map((a) => ({ texto: a.texto, hits: acheiNoPlano(a.texto, texto) }));
  const algum = achados.some((a) => a.hits.length);

  return new Promise((resolve) => {
    modal(algum ? 'Confira antes de salvar' : 'Conferida de alergia', `
      ${algum ? `<p class="dica" style="color:var(--erro)">
        O plano tem palavra que aparece no alerta deste paciente. Pode ser
        coincidência — confira antes de mandar para o WebDiet.</p>`
        : '<p class="dica">Este paciente tem alerta alimentar. Dá uma olhada antes de salvar.</p>'}
      <ul style="margin:4px 0 12px;padding-left:18px;font-size:13.5px;line-height:1.8">
        ${achados.map((a) => `<li>${esc(a.texto)}${a.hits.length
          ? ` <b style="color:var(--erro)">— achei "${esc(a.hits.join('", "'))}" no plano</b>`
          : ' <small style="color:var(--ok)">— não achei no plano</small>'}</li>`).join('')}
      </ul>
      <label style="display:flex;gap:8px;align-items:flex-start;cursor:pointer;font-weight:600">
        <input type="checkbox" id="caOk" style="width:auto;margin-top:3px">
        <span>Conferi: o plano não tem esses alimentos</span></label>`, `
      <button class="btn ghost" id="caVoltar">Voltar e corrigir</button>
      <button class="btn ouro" id="caSalvar" disabled>Salvar ficha</button>`,
    { empilhar: true, fundoNaoFecha: true });

    const chk = $('#caOk'), bt = $('#caSalvar');
    chk.onchange = () => { bt.disabled = !chk.checked; };
    $('#caVoltar').onclick = () => { fecharModal(true); resolve(false); };
    bt.onclick = () => { fecharModal(true); resolve(true); };
  });
}

// Abre por cima da ficha, com o peso que ele acabou de digitar. Fechando,
// a ficha volta exatamente como estava, e o nível de atividade pode voltar junto.
function calculadoraDaFicha(pacienteId) {
  abrirCalculadora(pacienteId, {
    empilhar: true,
    peso: $('#cKg') ? $('#cKg').value : '',
    fator: $('#cFator') ? $('#cFator').value : '',
    data: $('#cData') ? $('#cData').value : '',
    dieta: $('#cDieta') ? $('#cDieta').value : '',
  });
}

async function excluirConsulta(id, pid) {
  if (!confirm('Excluir esta ficha?')) return;
  await api('/consultas/' + id, { method: 'DELETE' });
  destravarModal(); fecharModal(true); toast('Ficha excluída'); abrirPaciente(pid);
}

/* ==========================================================
   CONTRATO e PAGAMENTO
   ========================================================== */
async function abrirContrato(pacienteId) {
  const corpo = `
    <div class="grid g2">
      <div><label>Plano</label><select id="kPlano">
        <option value="">— escolher —</option>
        ${(() => {
          /* Os favoritos primeiro, no próprio grupo. São 39 planos no catálogo
             e ele vende meia dúzia: rolar a lista inteira toda venda é tempo
             perdido. O resto continua ali embaixo, para a venda fora do comum. */
          const ativos = PLANOS.filter((p) => p.ativo);
          const linha = (p) => `<option value="${p.id}" data-dias="${p.dias}"
            data-brl="${p.preco_brl}" data-usd="${p.preco_usd}"
            >${esc(p.codigo)} — ${esc(p.nome)}</option>`;
          const fav = ativos.filter((p) => p.favorito);
          const resto = ativos.filter((p) => !p.favorito);
          if (!fav.length) return ativos.map(linha).join('');
          return `<optgroup label="★ Favoritos">${fav.map(linha).join('')}</optgroup>`
            + (resto.length ? `<optgroup label="Demais planos">${resto.map(linha).join('')}</optgroup>` : '');
        })()}
      </select></div>
      <div><label>Forma de pagamento</label><select id="kForma">
        ${opcoesForma(MOEDA_PADRAO)}</select></div>
      <div><label>Início</label><input id="kIni" type="date" value="${hojeISO()}"></div>
      <div><label>Término</label><input id="kFim" type="date"></div>
      <div><label>Moeda</label><select id="kMoeda">${opcoesMoeda()}</select></div>
      <div><label>Valor total cobrado</label><input id="kValor" type="number" step="0.01"></div>
      <div><label>Desconto do app</label><input id="kDesc" type="number" step="0.01" placeholder="0,00">
        <small style="display:block;font-size:12px;color:var(--txt-2);margin-top:4px">
          O que o app retém. Sai do valor das parcelas.</small></div>
      <div><label>Parcelas</label><input id="kParc" type="number" min="1" value="1"></div>
      <div><label>Equivalente a receber</label>
        <input id="kLiquido" readonly tabindex="-1"
          style="font-weight:650;background:var(--fundo-2);cursor:default"></div>
    </div>
    <div class="card" style="margin-top:12px;padding:12px 14px;background:var(--areia)">
      <label style="display:flex;gap:9px;align-items:center;cursor:pointer;font-weight:650">
        <input type="checkbox" id="kPago" style="width:auto">
        <span>Já recebi este valor</span></label>
      <div id="kPagoCx" style="display:none;margin-top:10px">
        <div id="kPagoModo" class="hide" style="margin-bottom:10px">
          <label style="display:flex;gap:8px;align-items:center;cursor:pointer;font-weight:500">
            <input type="radio" name="kPagoQuando" id="kPagoUmDia" value="dia" checked
              style="width:auto"><span>Recebi tudo numa data só</span></label>
          <label style="display:flex;gap:8px;align-items:center;cursor:pointer;font-weight:500">
            <input type="radio" name="kPagoQuando" id="kPagoVenc" value="venc"
              style="width:auto"><span>Cada parcela no próprio vencimento</span></label>
        </div>
        <div class="grid g2">
          <div><label>Recebido em</label><input id="kPagoEm" type="date"></div>
          <div id="kPagoDica" style="font-size:12.5px;color:var(--txt-2);padding-top:26px"></div>
        </div>
      </div>
    </div>
    <div style="margin-top:10px"><label>Observações</label><input id="kObs"></div>
    <p style="font-size:12.5px;color:var(--txt-2);margin:10px 0 0">
      As parcelas são geradas automaticamente com vencimento a cada 30 dias a partir do início.</p>`;

  modal('Novo contrato', corpo, `
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
    <button class="btn ouro" id="salvarCon">Criar contrato</button>`);

  const sincroniza = () => {
    const op = $('#kPlano').selectedOptions[0];
    if (!op || !op.value) return;
    const ini = $('#kIni').value || hojeISO();
    const d = new Date(ini + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + Number(op.dataset.dias || 30));
    $('#kFim').value = d.toISOString().slice(0, 10);
    const m = $('#kMoeda').value;
    const preco = m === 'USD' ? op.dataset.usd : op.dataset.brl;
    if (Number(preco) > 0) $('#kValor').value = preco;
  };
  /* Mostra na hora quanto sobra depois do desconto do app, e quanto fica em
     cada parcela — é esse número que ele confere contra o extrato. */
  const pintarLiquido = () => {
    const v = Number($('#kValor').value) || 0;
    const d = Number($('#kDesc').value) || 0;
    const q = Math.max(1, Number($('#kParc').value) || 1);
    const liq = Math.max(0, v - d);
    const m = $('#kMoeda').value === 'USD' ? 'US$' : $('#kMoeda').value === 'BRL' ? 'R$' : '';
    $('#kLiquido').value = !v ? ''
      : `${m} ${liq.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
        + (q > 1 ? `  (${q}× ${m} ${(liq / q).toLocaleString('pt-BR',
          { minimumFractionDigits: 2, maximumFractionDigits: 2 })})` : '');
  };
  $('#kPlano').onchange = () => { sincroniza(); pintarLiquido(); };
  $('#kIni').onchange = sincroniza;
  $('#kForma').onchange = () => {
    const m = { pix: 'BRL', asaas: 'BRL', infinity: 'BRL', zelle: 'USD', paypal: 'USD' }[$('#kForma').value];
    if (m) { $('#kMoeda').value = m; sincroniza(); }
    pintarLiquido();
  };
  /* Trocar a moeda troca a forma junto, enquanto ele não escolher uma à mão:
     dólar é zelle, real é pix. Depois que ele mexe na forma, o CRM não mexe
     mais — senão desfaz a escolha dele toda vez que o plano recalcula. */
  let formaNaMao = false;
  $('#kForma').addEventListener('change', () => { formaNaMao = true; });
  $('#kMoeda').onchange = () => {
    if (!formaNaMao) $('#kForma').value = formaPadrao($('#kMoeda').value);
    sincroniza(); pintarLiquido();
  };
  ['kValor', 'kDesc', 'kParc'].forEach((k) => { $('#' + k).oninput = pintarLiquido; });
  pintarLiquido();

  /* Lançando o histórico, o contrato já foi recebido. A data do recebimento
     começa no início do contrato — é o que ele tem na planilha — e é ela que
     define a cotação do dólar daquele dia. Parcelado, cada parcela entra no
     próprio vencimento, senão o faturamento do mês fica todo num mês só. */
  /* Era um link que trocava o texto e limpava a data. Escolhendo parcelamento,
     o texto se refazia e o campo da data sumia do caminho: não dava para
     corrigir o dia depois. Agora a escolha é um par de opções e o campo da
     data fica sempre na tela, sempre editável. */
  let pagoNaMao = false;
  const pintarPago = () => {
    const on = $('#kPago').checked;
    $('#kPagoCx').style.display = on ? '' : 'none';
    if (!on) return;
    const q = Math.max(1, Number($('#kParc').value) || 1);
    $('#kPagoModo').classList.toggle('hide', q < 2);
    const porVencimento = q > 1 && $('#kPagoVenc').checked;
    $('#kPagoEm').disabled = porVencimento;
    if (!porVencimento && !$('#kPagoEm').value) {
      $('#kPagoEm').value = $('#kIni').value || hojeISO();
    }
    $('#kPagoDica').textContent = porVencimento
      ? `Cada uma das ${q} parcelas entra no dia em que vence.`
      : q > 1
        ? `As ${q} parcelas entram como recebidas nesta data.`
        : 'A parcela entra como recebida nesta data. É esta data que define a cotação.';
  };
  $('#kPago').onchange = pintarPago;
  $('#kPagoEm').addEventListener('input', () => { pagoNaMao = true; });
  $('#kPagoUmDia').onchange = pintarPago;
  $('#kPagoVenc').onchange = pintarPago;
  // mudar o início acompanha a data do recebimento, até ele digitar uma data
  $('#kIni').addEventListener('change', () => {
    if ($('#kPago').checked && !pagoNaMao) $('#kPagoEm').value = $('#kIni').value;
    pintarPago();
  });
  $('#kParc').addEventListener('input', () => { if ($('#kPago').checked) pintarPago(); });

  $('#salvarCon').onclick = async () => {
    try {
      const r = await api('/contratos', { method: 'POST', body: {
        paciente_id: pacienteId, plano_id: $('#kPlano').value || null,
        data_inicial: $('#kIni').value, data_final: $('#kFim').value,
        valor_cobrado: $('#kValor').value, moeda: $('#kMoeda').value, forma: $('#kForma').value,
        desconto: $('#kDesc').value || null,
        ja_pago: $('#kPago').checked ? 1 : 0,
        // sem data, o servidor lança cada parcela no próprio vencimento
        pago_em: $('#kPago').checked && !$('#kPagoEm').disabled
          ? ($('#kPagoEm').value || null) : null,
        qtd_parcelas: $('#kParc').value, obs: $('#kObs').value } });
      fecharModal();
      const n = Number(r && r.parcelas_pagas) || 0;
      if (n) salvou('Contrato criado e recebido', `${n} parcela${n === 1 ? '' : 's'} lançada${n === 1 ? '' : 's'} como paga${n === 1 ? '' : 's'}`);
      else toast('Contrato criado');
      abrirPaciente(pacienteId);
    } catch (e) { toast(e.message); }
  };
}

/* Tirar uma entrada da lista do mês. A parcela é recalculada no servidor a
   partir do que sobrou, então ela volta a contar como aberta sozinha. */
async function excluirPagamento(id) {
  if (!confirm('Excluir esta entrada? A parcela volta a contar como aberta.')) return;
  try { await api('/pagamentos/' + id, { method: 'DELETE' }); }
  catch (e) { return toast(e.message); }
  toast('Entrada excluída');
  fecharModal(true);
  if (TELA === 'financeiro') telaFinanceiro(); else if (TELA === 'home') telaHome();
}

/* Abre a correção de um pagamento já lançado. A parcela dele é o que manda na
   conta de "fecha a parcela?", então vem junto quando existe. */
async function corrigirPagamento(pacienteId, pg) {
  let devido = 0, moeda = pg.moeda || 'BRL';
  if (pg.parcela_id) {
    try {
      const d = await api('/pacientes/' + pacienteId);
      const x = (d.parcelas || []).find((y) => y.id === pg.parcela_id);
      if (x) { devido = Number(x.valor || 0); moeda = x.moeda || moeda; }
    } catch { /* sem a parcela a tela ainda corrige o pagamento */ }
  }
  abrirPagamento(pacienteId, pg.parcela_id || null, devido, moeda, pg);
}

/* A data abre no vencimento da parcela quando ele já passou, não em hoje.
   Lançando histórico, a data de hoje puxava a cotação de hoje e o valor em
   real saía errado — US$ 300 de março convertidos pelo dólar de dezembro.
   Vencimento no futuro é adiantamento: aí hoje é o dia certo. */
function dataPadraoRecebimento(vencimento) {
  const v = String(vencimento || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return hojeISO();
  return v < hojeISO() ? v : hojeISO();
}

/* ---------- registrar e corrigir pagamento ----------
   `pg` vindo preenchido abre em modo de correção: o Luca lança no dia e
   descobre depois que a data, o valor ou a forma estavam errados, e refazer
   do zero obrigava a apagar e lançar de novo.

   O desconto é do app: abate a parcela para ela fechar, mas não entra como
   recebido. Faturamento é o que entrou na conta; o resto é desconto. */
async function abrirPagamento(pacienteId, parcelaId, valor, moeda, pg, vencimento) {
  const editando = !!(pg && pg.id);
  const corpo = `
    <div class="grid g2">
      <div><label>Data do recebimento</label><input id="gData" type="date"
        value="${esc(editando ? (pg.data || '').slice(0, 10) : dataPadraoRecebimento(vencimento))}"></div>
      <div><label>Forma</label><select id="gForma">${(() => {
        /* O pix vinha marcado só por ser o primeiro da lista, e a maior parte
           do que ele recebe é em dólar, por zelle. Agora o padrão é zelle, e
           só cai em pix quando a cobrança é em real. Corrigindo, vale o que
           estava gravado. */
        const padrao = editando ? pg.forma
          : ((editando ? pg.moeda : moeda) === 'BRL' ? 'pix' : 'zelle');
        return FORMAS.map((f) =>
          `<option${f === padrao ? ' selected' : ''}>${f}</option>`).join('');
      })()}</select></div>
      <div><label>Valor recebido</label><input id="gValor" type="number" step="0.01"
        value="${Number((editando ? pg.valor : valor) || 0).toFixed(2)}"></div>
      <div><label>Moeda</label><select id="gMoeda">${MOEDAS.map((m) =>
        `<option${m === (editando ? pg.moeda : moeda) ? ' selected' : ''}>${m}</option>`).join('')}</select></div>
      <div><label>Desconto do app</label><input id="gDesc" type="number" step="0.01" min="0"
        value="${editando && pg.desconto ? Number(pg.desconto).toFixed(2) : ''}"
        placeholder="0,00"></div>
      <div><label>Cotação usada (R$)</label><input id="gCot" type="number" step="0.0001"></div>
      <div><label>Equivale a</label><div id="gBrl" style="padding:9px 0;font-weight:650">—</div></div>
      <div><label>Fecha a parcela?</label><div id="gFecha" style="padding:9px 0;font-size:13px">—</div></div>
    </div>
    <p id="gAviso" style="font-size:13px;color:var(--erro);font-weight:600;margin:8px 0 0"></p>
    <p style="font-size:12.5px;color:var(--txt-2);margin:8px 0 0">
      A cotação vem do câmbio do dia. Se a plataforma converteu com outra taxa, corrija aqui —
      o painel passa a bater com o extrato. O desconto abate a parcela sem contar como recebido.</p>
    <div style="margin-top:10px"><label>Observação</label>
      <input id="gObs" value="${esc(editando ? (pg.obs || '') : '')}"></div>`;

  modal(editando ? 'Corrigir pagamento' : 'Registrar pagamento', corpo, `
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
    ${editando ? `<button class="btn ghost" id="apagarPg"
      style="color:var(--erro);border-color:var(--erro)">Excluir</button>` : ''}
    <button class="btn ouro" id="salvarPg">${editando ? 'Salvar' : 'Registrar'}</button>`,
  { empilhar: true });

  // na correção a cotação gravada é a que vale, não a de hoje
  async function buscarCotacao(primeira) {
    const m = $('#gMoeda').value;
    $('#gAviso').textContent = '';
    if (primeira && editando && Number(pg.cotacao) > 0) {
      $('#gCot').value = Number(pg.cotacao).toFixed(4); calc(); return;
    }
    if (m === 'BRL') { $('#gCot').value = 1; calc(); return; }
    $('#gCot').value = ''; $('#gBrl').textContent = 'buscando câmbio…';
    let r = null;
    try { r = await api(`/cotacao?moeda=${m}&dia=${$('#gData').value}`); } catch { r = null; }
    // taxa zero entraria como 1:1 e registraria US$ 250 como R$ 250
    if (r && Number(r.taxa) > 0) $('#gCot').value = Number(r.taxa).toFixed(4);
    else {
      $('#gCot').value = '';
      $('#gAviso').textContent =
        `Não consegui a cotação de ${m} nesse dia. Digite a taxa que a plataforma usou.`;
    }
    calc();
  }
  const calc = () => {
    const v = Number($('#gValor').value || 0) * Number($('#gCot').value || 0);
    $('#gBrl').textContent = v ? money(v, 'BRL') : '—';
    const alvo = $('#gFecha');
    if (!alvo) return;
    const devido = Number(valor || 0);
    if (!parcelaId || !(devido > 0)) { alvo.textContent = '—'; return; }
    const cobre = Number($('#gValor').value || 0) + Number($('#gDesc').value || 0);
    const falta = Math.round((devido - cobre) * 100) / 100;
    alvo.innerHTML = falta <= 0.009
      ? '<b style="color:var(--ok)">Sim, a parcela fecha</b>'
      : `<b style="color:var(--alerta)">Não — fica faltando ${esc(money(falta, $('#gMoeda').value))}</b>`;
  };
  $('#gMoeda').onchange = () => buscarCotacao(false);
  $('#gData').onchange = () => buscarCotacao(false);
  $('#gValor').oninput = calc; $('#gCot').oninput = calc; $('#gDesc').oninput = calc;
  buscarCotacao(true);

  const depois = () => {
    if (TELA === 'home') telaHome();
    else if (TELA === 'financeiro') telaFinanceiro();
    else if (TELA === 'pacientes') carregarPacientes(true);
  };

  if (editando) $('#apagarPg').onclick = async () => {
    if (!confirm('Excluir este pagamento? A parcela volta a contar como aberta.')) return;
    try {
      await api('/pagamentos/' + pg.id, { method: 'DELETE' });
      fecharModal(true); toast('Pagamento excluído'); depois();
      if (pacienteId && TELA !== 'financeiro') abrirPaciente(pacienteId, 'financeiro');
    } catch (e) { toast(e.message); }
  };

  $('#salvarPg').onclick = async () => {
    if ($('#gMoeda').value !== 'BRL' && !(Number($('#gCot').value) > 0)) {
      $('#gCot').focus();
      return toast('Informe a cotação usada — sem ela o valor em reais sai errado.');
    }
    const body = {
      paciente_id: pacienteId, parcela_id: parcelaId, data: $('#gData').value,
      valor: $('#gValor').value, moeda: $('#gMoeda').value, cotacao: $('#gCot').value,
      desconto: $('#gDesc').value, forma: $('#gForma').value, obs: $('#gObs').value };
    try {
      if (editando) await api('/pagamentos/' + pg.id, { method: 'PUT', body });
      else await api('/pagamentos', { method: 'POST', body });
      fecharModal(true); toast(editando ? 'Pagamento corrigido' : 'Pagamento registrado');
      depois();
      if (pacienteId && TELA !== 'financeiro') abrirPaciente(pacienteId, 'financeiro');
    } catch (e) { toast(e.message); }
  };
}

/* ==========================================================
   AGENDA
   ========================================================== */
let MES = new Date();
const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

async function telaAgenda() {
  // a lista de tipos sai de Configurações, então precisa estar carregada
  if (!CACHE.settings) {
    try { CACHE.settings = (await api('/settings')).settings; } catch { CACHE.settings = {}; }
  }
  const ini = new Date(MES.getFullYear(), MES.getMonth(), 1);
  const fim = new Date(MES.getFullYear(), MES.getMonth() + 1, 0);
  const iso = (d) => d.toLocaleDateString('sv-SE');
  const { compromissos } = await api(`/compromissos?de=${iso(ini)}&ate=${iso(fim)}`);

  const porDia = {};
  compromissos.forEach((c) => { (porDia[c.inicio.slice(0, 10)] ||= []).push(c); });

  /* Cabeçalho e dias na MESMA grade: eram duas grades irmãs, e bastava um
     título comprido esticar uma coluna para as duas se desencontrarem. */
  const hoje = hojeISO();
  const diaDaSemanaHoje = MES.getFullYear() === new Date().getFullYear()
    && MES.getMonth() === new Date().getMonth() ? new Date().getDay() : -1;

  const cels = DIAS_SEMANA.map((d, i) =>
    `<div class="ag-cab${i === diaDaSemanaHoje ? ' hoje' : ''}">${d}</div>`);

  const primeiroDiaSemana = ini.getDay();
  for (let i = 0; i < primeiroDiaSemana; i++) cels.push('<div class="ag-vazio"></div>');

  for (let d = 1; d <= fim.getDate(); d++) {
    const dia = iso(new Date(MES.getFullYear(), MES.getMonth(), d));
    const evs = porDia[dia] || [];
    const eHoje = dia === hoje;
    const ds = new Date(MES.getFullYear(), MES.getMonth(), d).getDay();
    cels.push(`<div class="ag-dia${eHoje ? ' hoje' : ''}${ds === 0 || ds === 6 ? ' fds' : ''}"
        ondblclick="abrirCompromisso(null,'${dia}')">
      <div class="ag-num">${d}<small>${DIAS_SEMANA[ds]}</small></div>
      ${evs.map((e) => {
        const cor = CORES_COMPROMISSO[e.status] || CORES_COMPROMISSO.marcado;
        const quem = e.paciente_apelido || e.paciente_nome;
        const arroba = perfilInsta(e.paciente_instagram);
        /* Em coluna de 150px cada caractere conta: se o título já traz o nome
           do paciente, repetir só comia o espaço e cortava os dois. */
        const repete = quem && semAcento(e.titulo).includes(semAcento(quem));
        return `<div class="ag-ev" onclick="abrirCompromisso(${e.id})"
          title="${esc(e.titulo)}${quem ? ' · ' + esc(quem) : ''}"
          style="background:${cor.bg};color:${cor.txt};border-left-color:${cor.borda}">
          <b>${horaBR(e.inicio)}</b> ${esc(e.titulo)}${quem && !repete ? ` · <b>${esc(quem)}</b>` : ''}</div>
          ${arroba ? `<a class="ag-insta" href="${arroba.url}" target="_blank" rel="noopener"
            onclick="event.stopPropagation()" title="Abrir o Instagram de ${esc(quem || '')}"
            >↗ ${esc(arroba.arroba)}</a>` : ''}`;
      }).join('')}
    </div>`);
  }
  // completa a última semana para a grade não terminar picotada
  while ((cels.length - 7) % 7) cels.push('<div class="ag-vazio"></div>');

  $('#tela').innerHTML = `
    <div class="topo">
      <div><h1>Agenda</h1>
        <p style="display:flex;gap:14px;flex-wrap:wrap;align-items:center">
          ${STATUS_COMPROMISSO.map((s) => `<span style="display:inline-flex;align-items:center;gap:5px">
            <i style="width:10px;height:10px;border-radius:3px;background:${CORES_COMPROMISSO[s].borda};display:inline-block"></i>
            ${ROTULO_COMPROMISSO[s]}</span>`).join('')}
          <span style="color:var(--txt-2)">· dois cliques num dia criam um compromisso</span>
        </p></div>
      <div class="dir">
        <button class="btn ghost" onclick="MES=new Date(MES.getFullYear(),MES.getMonth()-1,1);telaAgenda()">←</button>
        <b style="align-self:center;min-width:150px;text-align:center;text-transform:capitalize">
          ${MES.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</b>
        <button class="btn ghost" onclick="MES=new Date(MES.getFullYear(),MES.getMonth()+1,1);telaAgenda()">→</button>
        <button class="btn ghost" onclick="MES=new Date();telaAgenda()">Hoje</button>
        <button class="btn ouro" onclick="abrirCompromisso()">+ Compromisso</button>
      </div>
    </div>
    <div class="ag-grade">${cels.join('')}</div>`;
}

/* ---------- escolher paciente digitando ----------
   O <select> do navegador só procura pelo começo do texto, que aqui é o COD:
   digitar "mari" não achava ninguém. Isto procura por COD, nome e apelido,
   em qualquer pedaço, e sem acento atrapalhar. */
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function rotuloPaciente(p) {
  return (p.cod ? p.cod + ' · ' : '') + p.nome + (p.apelido ? ' (' + p.apelido + ')' : '');
}

function buscaPaciente(base, selecionadoId, opt = {}) {
  const lista = CACHE.pacientes || [];
  const sel = lista.find((p) => String(p.id) === String(selecionadoId));
  return `
    <div class="bp" id="${base}Caixa">
      <input id="${base}Busca" autocomplete="off" spellcheck="false"
             placeholder="${esc(opt.placeholder || 'COD, nome ou apelido')}"
             value="${esc(sel ? rotuloPaciente(sel) : '')}">
      <input type="hidden" id="${base}" value="${sel ? sel.id : ''}">
      <button type="button" class="bp-x${sel ? '' : ' hide'}" id="${base}Limpar"
              title="Tirar o paciente">×</button>
      <div class="bp-lista hide" id="${base}Lista"></div>
    </div>`;
}

function ligarBuscaPaciente(base, aoEscolher) {
  const campo = $('#' + base + 'Busca'), oculto = $('#' + base),
    caixa = $('#' + base + 'Lista'), limpar = $('#' + base + 'Limpar');
  if (!campo) return;
  let marcado = -1, vistos = [];

  const fechar = () => { caixa.classList.add('hide'); marcado = -1; };
  const escolher = (p) => {
    oculto.value = p ? p.id : '';
    campo.value = p ? rotuloPaciente(p) : '';
    limpar.classList.toggle('hide', !p);
    fechar();
    aoEscolher && aoEscolher(p);
  };

  const procurar = (txt) => {
    const t = semAcento(txt).trim();
    const todos = CACHE.pacientes || [];
    if (!t) return todos.slice(0, 40);
    // o COD bate exato primeiro: "100" tem que trazer o 100 antes do 1001
    const pontos = (p) => {
      const cod = String(p.cod || '');
      if (semAcento(cod) === t) return 0;
      if (semAcento(cod).startsWith(t)) return 1;
      if (semAcento(p.nome).startsWith(t)) return 2;
      if (semAcento(p.apelido).startsWith(t)) return 3;
      return 4;
    };
    /* Cadastro unido: o nome e o COD velhos continuam achando a pessoa,
       porque é por eles que o Luca lembra de muita gente. */
    const procurado = (p) => semAcento(rotuloPaciente(p)
      + ' ' + (p.cods_antigos || '') + ' ' + (p.nomes_antigos || ''));
    return todos
      .filter((p) => procurado(p).includes(t))
      .sort((a, b) => pontos(a) - pontos(b) || String(a.nome).localeCompare(String(b.nome)))
      .slice(0, 40);
  };

  const pintar = () => {
    // com alguém já escolhido, o campo mostra o rótulo inteiro: filtrar por
    // ele traria só essa pessoa, então a lista abre inteira para ele trocar
    vistos = procurar(oculto.value ? '' : campo.value);
    if (!vistos.length) {
      caixa.innerHTML = '<div class="bp-vazio">Ninguém com esse COD, nome ou apelido.</div>';
    } else {
      caixa.innerHTML = vistos.map((p, i) => `
        <div class="bp-item${i === marcado ? ' on' : ''}" data-i="${i}">
          ${p.cod ? `<span class="cod">${esc(p.cod)}</span> ` : ''}<b>${esc(p.nome)}</b>
          ${p.apelido ? `<span class="apelido">“${esc(p.apelido)}”</span>` : ''}
        </div>`).join('');
      $$('.bp-item', caixa).forEach((el) => {
        el.onmousedown = (ev) => { ev.preventDefault(); escolher(vistos[Number(el.dataset.i)]); };
      });
    }
    caixa.classList.remove('hide');
  };

  campo.oninput = () => { oculto.value = ''; limpar.classList.add('hide'); marcado = -1; pintar(); };
  campo.onfocus = () => { campo.select(); pintar(); };
  campo.onblur = () => setTimeout(fechar, 120);
  campo.onkeydown = (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (caixa.classList.contains('hide')) return pintar();
      marcado = Math.max(0, Math.min(vistos.length - 1, marcado + (ev.key === 'ArrowDown' ? 1 : -1)));
      pintar();
      const alvo = $('.bp-item.on', caixa);
      if (alvo) alvo.scrollIntoView({ block: 'nearest' });
    } else if (ev.key === 'Enter') {
      if (!caixa.classList.contains('hide') && vistos[marcado]) {
        ev.preventDefault(); escolher(vistos[marcado]);
      }
    } else if (ev.key === 'Escape') {
      if (!caixa.classList.contains('hide')) { ev.stopPropagation(); fechar(); }
    }
  };
  limpar.onclick = () => { escolher(null); campo.focus(); };
}

async function abrirCompromisso(id, dia) {
  if (!CACHE.pacientes) CACHE.pacientes = (await api('/pacientes')).pacientes;
  const pacientes = CACHE.pacientes;
  let c = { tipo: 'consulta', inicio: (dia || hojeISO()) + 'T09:00' };
  if (id) {
    const { compromissos } = await api('/compromissos?de=1900-01-01&ate=2999-12-31');
    c = compromissos.find((x) => x.id === id) || c;
  }
  const corpo = `
    <div class="grid g2">
      <div><label>Título *</label><input id="mTit" value="${esc(c.titulo || '')}"></div>
      <div><label>Tipo</label><select id="mTipo">
        ${(() => {
          const l = tiposCompromisso();
          // tipo gravado que já saiu da lista continua aparecendo, senão o
          // navegador marcaria o primeiro e mudaria o compromisso calado
          const extra = c.tipo && !l.some((x) => x.chave === c.tipo)
            ? [{ chave: c.tipo, rot: c.tipo + ' (fora da lista)' }] : [];
          return [...l, ...extra].map((x) => `<option value="${esc(x.chave)}"${
            c.tipo === x.chave ? ' selected' : ''}>${esc(x.rot)}</option>`).join('');
        })()}
      </select></div>
      <div><label>Paciente</label>
        ${buscaPaciente('mPac', c.paciente_id)}
        <small style="display:block;font-size:12px;color:var(--txt-2);margin-top:4px">
          Digite o COD, o nome ou o apelido.</small></div>
      <div><label>Data e hora</label><input id="mIni" type="datetime-local" value="${esc((c.inicio || '').slice(0, 16))}">
        <small id="mDiaSemana" style="display:block;font-size:12.5px;font-weight:600;
          color:var(--navy-3);margin-top:4px"></small></div>
      <div><label>Local / link</label><input id="mLocal" value="${esc(c.local || '')}"></div>
      <div><label>Situação</label><select id="mSt">
        ${STATUS_COMPROMISSO.map((s) => `<option value="${s}"${c.status === s ? ' selected' : ''}>${ROTULO_COMPROMISSO[s]}</option>`).join('')}</select></div>
    </div>
    <!-- as pendências abriam numa segunda janela depois de salvar: eram dois
         cliques a mais toda vez que ele concluía um atendimento. Agora elas
         aparecem aqui mesmo, no instante em que ele marca "realizado". -->
    <div id="mPend" class="card hide" style="margin-top:12px;padding:12px 14px;background:var(--areia)">
      <b style="font-size:13.5px">O que já saiu para o paciente?</b>
      <p style="font-size:12.5px;color:var(--txt-2);margin:4px 0 8px">
        O que ficar desmarcado vira pendência na agenda, com a cor dela.</p>
      <label style="display:flex;gap:9px;align-items:center;cursor:pointer;font-weight:600;padding:3px 0">
        <input type="checkbox" id="pdPlano" style="width:auto"><span>Plano alimentar enviado</span></label>
      <label style="display:flex;gap:9px;align-items:center;cursor:pointer;font-weight:600;padding:3px 0">
        <input type="checkbox" id="pdTreino" style="width:auto"><span>Treino enviado</span></label>
      <small id="pdResumo" style="display:block;margin-top:6px;font-weight:650"></small>
    </div>
    <div style="margin-top:10px"><label>Observações</label><textarea id="mObs">${esc(c.obs || '')}</textarea></div>`;

  modal(id ? 'Compromisso' : 'Novo compromisso', corpo, `
    ${id ? `<button class="btn perigo" onclick="excluirCompromisso(${id})">Excluir</button>` : ''}
    <button class="btn ghost hide" id="compFicha">Abrir ficha do paciente</button>
    <button class="btn ouro" id="compVendeu">Vendeu!</button>
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
    <button class="btn ouro" id="salvarComp">Salvar</button>`);

  /* As pendências aparecem junto com "realizado" e somem quando ele muda de
     ideia. Quem já estava concluído abre com as duas marcadas: concluído sem
     pendência é exatamente isso. */
  const pintarPend = () => {
    const feito = $('#mSt').value === 'feito';
    $('#mPend').classList.toggle('hide', !feito);
    if (!feito) return;
    const p = $('#pdPlano').checked, t = $('#pdTreino').checked;
    $('#pdResumo').innerHTML = p && t
      ? '<span style="color:var(--ok)">Fica verde: nada pendente.</span>'
      : `Vai ficar como <b>${esc(ROTULO_COMPROMISSO[statusPelasPendencias()])}</b>.`;
  };
  if (c.status === 'feito') { $('#pdPlano').checked = true; $('#pdTreino').checked = true; }
  $('#mSt').addEventListener('change', pintarPend);
  $('#pdPlano').onchange = pintarPend;
  $('#pdTreino').onchange = pintarPend;
  pintarPend();

  // o atalho da ficha segue quem está escolhido agora, não quem estava ao abrir
  const ajustarFicha = (pid) => {
    const b = $('#compFicha');
    if (!b) return;
    b.classList.toggle('hide', !pid);
    b.onclick = () => { if (fecharModal()) abrirPaciente(Number(pid)); };
  };
  /* O dia da semana da data escolhida. Ele marca pensando em "quinta de
     manhã", não em "15/10" — ver o nome do dia evita marcar no sábado. */
  const mostrarDiaSemana = () => {
    const v = $('#mIni').value;
    const alvo = $('#mDiaSemana');
    if (!alvo) return;
    if (!v || v.length < 10) { alvo.textContent = ''; return; }
    const d = new Date(v.slice(0, 10) + 'T12:00:00');
    if (isNaN(d)) { alvo.textContent = ''; return; }
    const nome = d.toLocaleDateString('pt-BR', { weekday: 'long' });
    const hoje = hojeISO();
    const quando = v.slice(0, 10) === hoje ? ' · hoje'
      : v.slice(0, 10) === addDiasISO(hoje, 1) ? ' · amanhã'
      : v.slice(0, 10) < hoje ? ' · já passou' : '';
    alvo.textContent = nome.charAt(0).toUpperCase() + nome.slice(1) + quando;
    alvo.style.color = v.slice(0, 10) < hoje ? 'var(--erro)' : 'var(--navy-3)';
  };
  $('#mIni').oninput = mostrarDiaSemana;
  $('#mIni').onchange = mostrarDiaSemana;
  mostrarDiaSemana();

  ligarBuscaPaciente('mPac', (p) => ajustarFicha(p && p.id));
  ajustarFicha(c.paciente_id);
  const liberarComp = travarSeMexer(AVISO_SAIR('o compromisso'));

  /* Fechou na call. Com paciente na agenda, vai direto para o contrato dele.
     Sem paciente, não existe ficha ainda — e agora a ficha nasce do formulário
     que a própria pessoa preenche, então o que ele manda é o link. */
  $('#compVendeu').onclick = () => {
    const pid = $('#mPac').value;
    // a trava segue valendo: se ele mexeu no compromisso e não salvou, é
    // perguntado antes de sair — perder isso calado seria pior
    if (!fecharModal()) return;
    if (pid) abrirContrato(Number(pid));
    else linkFormulario();
  };

  $('#salvarComp').onclick = async () => {
    const body = { titulo: $('#mTit').value.trim(), tipo: $('#mTipo').value,
      paciente_id: $('#mPac').value || null, inicio: $('#mIni').value,
      local: $('#mLocal').value, obs: $('#mObs').value, status: $('#mSt').value };
    if (!body.titulo || !body.inicio) return toast('Informe título e data.');
    /* Marcar como realizado passa pela conferência do que saiu: verde só
       quando o plano alimentar e o treino foram enviados. O que faltar vira a
       pendência com a cor dela, e o compromisso continua aparecendo. As
       caixinhas estão no próprio formulário, não numa segunda janela. */
    if (body.status === 'feito') body.status = statusPelasPendencias();
    try {
      if (id) await api('/compromissos/' + id, { method: 'PUT', body });
      else await api('/compromissos', { method: 'POST', body });
      liberarComp();
      fecharModal(true); toast('Compromisso salvo');
      TELA === 'agenda' ? telaAgenda() : telaHome();
    } catch (e) { toast(e.message); }
  };
}
/* Entregar é plano alimentar E treino, e era aí que furava: ele terminava a
   dieta, marcava como realizado, a agenda ficava verde e o treino ficava para
   trás sem nenhum aviso. Verde só quando os dois saíram; o que faltar vira a
   pendência com a cor dela.

   Isto era uma segunda janela depois de salvar. Virou um par de caixinhas
   dentro do próprio compromisso: a resposta é a mesma, sem os dois cliques. */
function statusPelasPendencias() {
  const p = $('#pdPlano') && $('#pdPlano').checked;
  const t = $('#pdTreino') && $('#pdTreino').checked;
  return p && t ? 'feito' : p ? 'treino' : t ? 'plano' : 'plano_treino';
}

async function excluirCompromisso(id) {
  if (!confirm('Excluir este compromisso?')) return;
  await api('/compromissos/' + id, { method: 'DELETE' });
  fecharModal(true); toast('Excluído'); telaAgenda();
}

/* ==========================================================
   CALCULADORA — TMB, gasto energético e conversões
   Harris-Benedict, as mesmas constantes da planilha do Luca:
     mulher: 655 + 9,6×peso + 1,9×altura − 4,7×idade
     homem:   66 + 13,7×peso + 5×altura   − 6,8×idade
   ========================================================== */
const KG_POR_LB = 0.45359237;

function tmbHarrisBenedict(sexo, pesoKg, alturaCm, idade) {
  if (!(pesoKg > 0) || !(alturaCm > 0) || !(idade > 0)) return null;
  return sexo === 'M'
    ? 66 + (13.7 * pesoKg) + (5 * alturaCm) - (6.8 * idade)
    : 655 + (9.6 * pesoKg) + (1.9 * alturaCm) - (4.7 * idade);
}

function idadePor(nascimento, ref) {
  if (!nascimento) return null;
  const n = new Date(nascimento + 'T12:00:00Z');
  const r = new Date((ref || hojeISO()) + 'T12:00:00Z');
  if (isNaN(n)) return null;
  let a = r.getUTCFullYear() - n.getUTCFullYear();
  const m = r.getUTCMonth() - n.getUTCMonth();
  if (m < 0 || (m === 0 && r.getUTCDate() < n.getUTCDate())) a--;
  return a > 0 ? a : null;
}

function fatores(sexo) {
  const cru = (CACHE.settings || {})[sexo === 'M' ? 'fatores_m' : 'fatores_f']
    || (sexo === 'M' ? 'Sedentário:1.40|Leve:1.56|Moderado:1.78|Intenso:2.10'
                     : 'Sedentário:1.40|Leve:1.55|Moderado:1.70|Intenso:2.00');
  return cru.split('|').map((p) => {
    const [nome, v] = p.split(':');
    return { nome: (nome || '').trim(), fator: Number(v) || 1 };
  }).filter((f) => f.nome);
}

/* ---------- conversores reaproveitados em todas as telas ----------
   Ele atende em países com unidades diferentes: onde houver peso ou
   altura, os dois sistemas aparecem lado a lado e um preenche o outro. */
function campoPeso(idKg, idLb, valorKg, rot = 'Peso') {
  const lb = valorKg ? (Number(valorKg) / KG_POR_LB).toFixed(2) : '';
  return `<div><label>${rot} (kg)</label><input id="${idKg}" type="number" step="0.01" value="${valorKg ?? ''}"></div>
          <div><label>${rot} (lb)</label><input id="${idLb}" type="number" step="0.01" value="${lb}"></div>`;
}
function campoAltura(idCm, idPes, idPol, valorCm, rot = 'Altura') {
  let pes = '', pol = '';
  if (valorCm) { const t = Number(valorCm) / 2.54; pes = Math.floor(t / 12); pol = (t - pes * 12).toFixed(1); }
  return `<div><label>${rot} (cm)</label><input id="${idCm}" type="number" step="0.1" value="${valorCm ?? ''}"></div>
          <div><label>${rot} (pés / polegadas)</label>
            <div style="display:flex;gap:6px">
              <input id="${idPes}" type="number" step="1" placeholder="pés" value="${pes}">
              <input id="${idPol}" type="number" step="0.1" placeholder="pol" value="${pol}">
            </div></div>`;
}
function ligarPeso(idKg, idLb, aoMudar) {
  const kg = $('#' + idKg), lb = $('#' + idLb);
  if (!kg || !lb) return;
  kg.oninput = () => { const v = Number(kg.value); lb.value = v ? (v / KG_POR_LB).toFixed(2) : ''; aoMudar && aoMudar(); };
  lb.oninput = () => { const v = Number(lb.value); kg.value = v ? (v * KG_POR_LB).toFixed(2) : ''; aoMudar && aoMudar(); };
}
function ligarAltura(idCm, idPes, idPol, aoMudar) {
  const cm = $('#' + idCm), pes = $('#' + idPes), pol = $('#' + idPol);
  if (!cm || !pes || !pol) return;
  cm.oninput = () => {
    const v = Number(cm.value);
    if (v) { const t = v / 2.54; pes.value = Math.floor(t / 12); pol.value = (t - Math.floor(t / 12) * 12).toFixed(1); }
    else { pes.value = ''; pol.value = ''; }
    aoMudar && aoMudar();
  };
  const daImperial = () => {
    const p = Number(pes.value) || 0, i = Number(pol.value) || 0;
    cm.value = (p || i) ? ((p * 12 + i) * 2.54).toFixed(1) : '';
    aoMudar && aoMudar();
  };
  pes.oninput = daImperial; pol.oninput = daImperial;
}

/* ---------- saldo calórico ----------
   A dieta que o Luca montou contra o gasto do paciente. Abaixo do gasto é
   déficit, acima é superávit; a porcentagem é sobre o gasto, que é a
   referência do corpo. Nem déficit nem superávit é bom ou ruim por si: o que
   diz isso é o objetivo, então a tela mostra o fato, sem julgar. */
function saldoCalorico(dietaKcal, getKcal) {
  const d = Number(dietaKcal) || 0;
  const g = Number(getKcal) || 0;
  if (!(d > 0) || !(g > 0)) return null;
  const saldo = d - g;                         // negativo = come menos que gasta
  const pct = Math.abs(saldo) / g * 100;
  const tipo = Math.abs(saldo) < 1 ? 'manutencao' : (saldo < 0 ? 'deficit' : 'superavit');
  return { saldo, pct, tipo, dieta: d, get: g };
}
const ROTULO_SALDO = { deficit: 'Déficit', superavit: 'Superávit', manutencao: 'Manutenção' };
const SETA_SALDO = { deficit: '▼', superavit: '▲', manutencao: '=' };

// "600 kcal de déficit · 30% abaixo do gasto"
function saldoLegivel(s) {
  if (!s) return '—';
  if (s.tipo === 'manutencao') return 'Mantém o gasto';
  return `${fmtKcal(Math.abs(Math.round(s.saldo * 100) / 100))} de ${ROTULO_SALDO[s.tipo].toLowerCase()}`;
}
function saldoDetalhe(s) {
  if (!s) return '';
  if (s.tipo === 'manutencao') return 'A dieta entrega o mesmo que o corpo gasta.';
  const pct = s.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  return `${pct}% ${s.tipo === 'deficit' ? 'abaixo' : 'acima'} do gasto energético.`;
}

/* "92,4 kg · 203,7 lb" — sem casa decimal quando é redondo, que é como ele
   escreve. As duas unidades sempre juntas: metade dos pacientes mora nos EUA
   e o plano do WebDiet vai em libra, então converter na mão era passo fixo. */
const LB_POR_KG = 2.20462;
const soKg = (v) => (v == null || v === '' ? '—'
  : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' kg');
const soLb = (v) => (v == null || v === '' ? '—'
  : (Number(v) * LB_POR_KG).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' lb');
const fmtPeso = (v) => (v == null || v === '' ? '—' : `${soKg(v)} · ${soLb(v)}`);

const kcal = (v) => Math.round(v * 100) / 100;
const fmtKcal = (v) => v == null ? '—'
  : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' kcal';

async function abrirCalculadora(pacienteId, de = {}) {
  if (!CACHE.settings) CACHE.settings = (await api('/settings')).settings;

  let p = null, ultima = null;
  if (pacienteId) {
    const d = await api('/pacientes/' + pacienteId);
    p = d.paciente;
    ultima = (d.consultas || []).find((c) => c.peso_kg);
  }
  const sexo0 = (p && p.sexo) || 'F';
  // vindo da ficha, a idade é a da data daquela consulta
  const idade0 = p ? idadePor(p.nascimento, de.data || undefined) : null;
  /* O peso inicial do cadastro também serve: paciente recém-cadastrado ainda
     não tem ficha de consulta, e sem peso nenhum o TMB não sai. */
  const pesoSalvo = ultima ? ultima.peso_kg : (Number(p && p.peso_inicial_kg) || null);
  const peso0 = Number(de.peso) > 0 ? Number(de.peso) : pesoSalvo;
  const alt0 = p && p.altura_cm ? p.altura_cm : null;

  const corpo = `
    ${p ? `<div class="card" id="kCabecalho"
      style="margin-bottom:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      ${resumoCalc(p, idade0, alt0, peso0, ultima, de)}
    </div>` : ''}

    <div class="grid g2">
      <div><label>Sexo</label><select id="kSexo">
        <option value="F"${sexo0 === 'F' ? ' selected' : ''}>Feminino</option>
        <option value="M"${sexo0 === 'M' ? ' selected' : ''}>Masculino</option></select></div>
      <div><label>Idade (anos)</label><input id="kIdade" type="number" min="1" max="120" value="${idade0 || ''}"></div>
      ${campoPeso('kKg', 'kLb', peso0)}
      ${campoAltura('kCm', 'kPes', 'kPol', alt0)}
      <div style="grid-column:1/-1"><label>Nível de atividade</label>
        <select id="kNivel"></select></div>
    </div>

    <div class="grid g2" style="margin-top:14px">
      <div class="kpi"><span>Taxa de metabolismo basal</span>
        <b id="kTmb" style="font-size:25px">—</b>
        <small style="color:var(--txt-2)">energia em repouso absoluto</small></div>
      <div class="kpi" style="border-color:var(--ouro);border-width:2px">
        <span>Gasto energético total</span>
        <b id="kGet" style="font-size:25px">—</b>
        <small id="kGetSub" style="color:var(--txt-2)">TMB × fator de atividade</small></div>
    </div>

    <div class="grid g2" style="margin-top:12px">
      <div><label>Calorias da dieta (kcal/dia)</label>
        <input id="kDieta" type="number" step="1" min="0" value="${
          de.dieta != null && de.dieta !== '' ? esc(de.dieta) : (p && p.dieta_kcal) || ''}">
        <small style="display:block;font-size:12px;color:var(--txt-2);margin-top:4px">
          O que a dieta montada entrega por dia.</small></div>
      <div class="saldo" id="kBlocoSaldo">
        <span>Saldo calórico</span>
        <b id="kSaldo">—</b>
        <small id="kSaldoDet">Preencha as calorias da dieta ao lado.</small>
      </div>
    </div>

    <div id="kAjuste" class="card hide" style="margin-top:12px">
      <label>Ajuste para o objetivo</label>
      <div class="viz-barras" style="margin-top:6px"></div>
    </div>

    <p style="font-size:12px;color:var(--txt-2);margin:14px 0 0;line-height:1.6">
      Harris-Benedict, as mesmas constantes da planilha.
      Mulher: 655 + 9,6×peso + 1,9×altura − 4,7×idade ·
      Homem: 66 + 13,7×peso + 5×altura − 6,8×idade.
      Os fatores de atividade ficam em Configurações.
    </p>`;

  modal('Calculadora de metabolismo', corpo, `
    ${p ? `<button class="btn ghost" id="kSalvar">Salvar no cadastro</button>` : ''}
    ${de.empilhar ? '<button class="btn ouro" id="kUsar">Usar na ficha</button>' : ''}
    <button class="btn ghost" onclick="fecharModal()">${de.empilhar ? 'Voltar à ficha' : 'Fechar'}</button>`,
    { empilhar: !!de.empilhar });

  const el = (id) => $('#' + id);

  function montaNiveis() {
    const fs = fatores(el('kSexo').value);
    const atual = el('kNivel').value;
    el('kNivel').innerHTML = fs.map((f) =>
      `<option value="${f.fator}"${String(f.fator) === atual ? ' selected' : ''}>${esc(f.nome)} (${f.fator})</option>`).join('');
    if (!atual) el('kNivel').selectedIndex = Math.min(1, fs.length - 1);
  }

  function calcular() {
    const sexo = el('kSexo').value;
    const tmb = tmbHarrisBenedict(sexo, Number(el('kKg').value), Number(el('kCm').value), Number(el('kIdade').value));
    const fator = Number(el('kNivel').value) || 0;
    el('kTmb').textContent = tmb == null ? '—' : fmtKcal(kcal(tmb));
    const get = tmb != null && fator ? kcal(tmb * fator) : null;
    el('kGet').textContent = get == null ? '—' : fmtKcal(get);
    el('kGetSub').textContent = get == null ? 'TMB × fator de atividade'
      : `${fmtKcal(kcal(tmb))} × ${fator}`;

    pintarSaldoCalc(get);

    const box = $('#kAjuste');
    if (get == null) { box.classList.add('hide'); return; }
    box.classList.remove('hide');
    const linhas = [
      ['Déficit 20% (emagrecimento)', get * 0.8],
      ['Déficit 10%', get * 0.9],
      ['Manutenção', get],
      ['Superávit 10%', get * 1.1],
      ['Superávit 20% (ganho)', get * 1.2],
    ];
    box.querySelector('.viz-barras').innerHTML = linhas.map(([rot, v], i) => `
      <div class="viz-linha">
        <span class="viz-rot">${rot}</span>
        <span class="viz-trilho"><i style="width:${(v / (get * 1.2)) * 100}%;
          background:${i === 2 ? '#C9A227' : '#1E4062'}"></i></span>
        <b class="viz-val">${fmtKcal(kcal(v))}</b>
      </div>`).join('');
  }

  /* Mesma conta da ficha de consulta: dieta menos gasto, em kcal e em %. */
  function pintarSaldoCalc(get) {
    const sa = saldoCalorico($('#kDieta').value, get);
    $('#kBlocoSaldo').dataset.tipo = sa ? sa.tipo : '';
    $('#kSaldo').innerHTML = sa ? `<i>${SETA_SALDO[sa.tipo]}</i> ${esc(saldoLegivel(sa))}` : '—';
    $('#kSaldoDet').textContent = sa ? saldoDetalhe(sa)
      : get ? 'Preencha as calorias da dieta ao lado.'
      : 'Falta o gasto energético — preencha peso, altura e idade.';
  }

  ligarPeso('kKg', 'kLb', calcular);
  ligarAltura('kCm', 'kPes', 'kPol', calcular);
  el('kDieta').oninput = calcular;
  el('kIdade').oninput = calcular;
  el('kNivel').onchange = calcular;
  el('kSexo').onchange = () => { montaNiveis(); calcular(); };

  montaNiveis();
  calcular();
  // vindo da ficha, começa no nível que já estava escolhido lá
  if (de.fator && [...el('kNivel').options].some((o) => o.value === String(de.fator))) {
    el('kNivel').value = String(de.fator); calcular();
  }

  // devolve peso e nível para a ficha e volta para ela
  if (de.empilhar) $('#kUsar').onclick = () => {
    const peso = el('kKg').value, nivel = el('kNivel').value, dieta = el('kDieta').value;
    if (!fecharModal()) return;
    const kg = $('#cKg'), fator = $('#cFator'), cd = $('#cDieta');
    if (kg && peso) { kg.value = peso; kg.dispatchEvent(new Event('input')); }
    if (fator && [...fator.options].some((o) => o.value === nivel)) {
      fator.value = nivel; fator.dispatchEvent(new Event('change'));
    }
    // ele costuma achar a caloria da dieta aqui, olhando o ajuste por objetivo
    if (cd && cd.value !== dieta) { cd.value = dieta; cd.dispatchEvent(new Event('input')); }
    toast('Peso, nível e calorias levados para a ficha');
  };

  /* O botão diz "Salvar no cadastro", então salva o que está na tela — antes
     guardava só sexo e altura e jogava fora justamente o peso, que é o dado
     que faz o TMB aparecer na ficha. O peso vira peso inicial só quando o
     cadastro ainda não tem um: peso inicial é o ponto zero do processo, não
     a pesagem de hoje (essa é ficha de consulta). */
  if (p) $('#kSalvar').onclick = async () => {
    const kg = Number(el('kKg').value) || null;
    const cm = Number(el('kCm').value) || null;
    const dieta = el('kDieta').value === '' ? null : Number(el('kDieta').value);
    const viraInicial = kg && !Number(p.peso_inicial_kg);
    try {
      await api('/pacientes/' + p.id, { method: 'PUT', body: {
        ...p, sexo: el('kSexo').value, altura_cm: cm, dieta_kcal: dieta,
        peso_inicial_kg: viraInicial ? kg : (p.peso_inicial_kg || null),
        inicio_em: viraInicial && !p.inicio_em ? hojeISO() : (p.inicio_em || null) } });

      const salvos = ['sexo'];
      if (cm) salvos.push('altura');
      if (viraInicial) salvos.push('peso inicial');
      if (dieta) salvos.push('calorias da dieta');
      toast('Salvo no cadastro: ' + salvos.join(', '));

      CACHE.pacientes = null;
      // o cabeçalho ainda dizia "sem peso registrado" depois de salvar
      Object.assign(p, { sexo: el('kSexo').value, altura_cm: cm, dieta_kcal: dieta,
        peso_inicial_kg: viraInicial ? kg : p.peso_inicial_kg,
        inicio_em: viraInicial && !p.inicio_em ? hojeISO() : p.inicio_em });
      const cab = $('#kCabecalho');
      if (cab) cab.innerHTML = resumoCalc(p, idade0, cm, kg, ultima, de);
      if (TELA === 'pacientes') CACHE.pacientes = null;
    } catch (e) { toast(e.message); }
  };

  /* Não some com o que ele acabou de digitar sem avisar: se o modal recusar
     fechar (guarda de alteração), o clique antes não fazia nada e ele ficava
     sem entender. */
  window.irParaCadastro = (id) => {
    if (fecharModal()) { formPaciente(id, 1); return; }
    toast('Feche ou salve a calculadora primeiro');
  };
}

/* A linha de cima da calculadora: idade, altura e peso que o sistema já tem.
   Fica numa função só porque precisa ser repintada depois de salvar. */
function resumoCalc(p, idade, cm, kg, ultima, de = {}) {
  const alt = cm || p.altura_cm;
  const pesoFicha = Number(de.peso) > 0 ? Number(de.peso) : null;
  const pesoUlt = ultima ? ultima.peso_kg : null;
  const ini = Number(p.peso_inicial_kg) || null;
  const peso = pesoFicha
    ? `${pesoFicha} kg (digitado na ficha)`
    : pesoUlt ? `${pesoUlt} kg (ficha de ${dataBR(ultima.data)})`
    : ini ? `${ini} kg (peso inicial)`
    : '<b style="color:var(--erro)">sem peso registrado</b>';
  return `
    <div style="flex:1;min-width:0"><b>${esc(p.nome)}</b>${p.apelido
      ? ` <span class="apelido">“${esc(p.apelido)}”</span>` : ''}
      <div style="font-size:12.5px;color:var(--txt-2)">
        ${idade ? idade + ' anos' : '<b style="color:var(--erro)">sem data de nascimento</b>'} ·
        ${alt ? alt + ' cm' : '<b style="color:var(--erro)">sem altura</b>'} ·
        ${peso}
      </div></div>
    <button class="btn ghost mini" onclick="irParaCadastro(${p.id})">Completar cadastro</button>`;
}

/* ==========================================================
   FINANCEIRO
   ========================================================== */
let PERIODO = { chave: '30d', de: null, ate: null };

function faixaPeriodo(chave) {
  const h = hojeISO();
  const d = new Date(h + 'T12:00:00Z');
  const iso = (x) => x.toISOString().slice(0, 10);
  const menos = (n) => { const y = new Date(h + 'T12:00:00Z'); y.setUTCDate(y.getUTCDate() - n); return iso(y); };
  if (chave === 'hoje') return { de: h, ate: h, rotulo: 'Hoje' };
  if (chave === 'semana') {
    const dia = d.getUTCDay();               // 0=domingo
    const ini = new Date(d); ini.setUTCDate(d.getUTCDate() - dia);
    return { de: iso(ini), ate: h, rotulo: 'Esta semana' };
  }
  if (chave === 'mes') return { de: h.slice(0, 8) + '01', ate: h, rotulo: 'Este mês' };
  if (chave === '30d') return { de: menos(29), ate: h, rotulo: 'Últimos 30 dias' };
  return { de: PERIODO.de || menos(29), ate: PERIODO.ate || h, rotulo: 'Personalizado' };
}

/* ---------- gráficos em SVG, sem biblioteca ---------- */
const VIZ = { serie: '#1E4062', destaque: '#C9A227', grade: '#E2E7EE', eixo: '#5A6B7D' };

// colunas ao longo do tempo. Uma série só: sem legenda, rótulo direto no maior.
function colunas(dados, { altura = 190, formato = (v) => money(v, 'BRL') } = {}) {
  if (!dados.length || dados.every((d) => !d.valor))
    return '<p class="vazio">Nenhuma entrada neste período.</p>';
  const L = 52, R = 10, T = 22, B = 30;
  const larg = 640, alt = altura;
  const iw = larg - L - R, ih = alt - T - B;
  const max = Math.max(...dados.map((d) => d.valor));
  const passo = Math.pow(10, Math.floor(Math.log10(max || 1)));
  const topo = Math.ceil(max / passo) * passo || 1;
  const banda = iw / dados.length;
  const gl = 24 > banda ? banda * 0.72 : Math.min(24, banda * 0.72);  // marca fina, nunca preenche a banda
  const iMax = dados.findIndex((d) => d.valor === max);
  const ticks = [0, topo / 2, topo];

  return `<svg viewBox="0 0 ${larg} ${alt}" class="viz" role="img"
      aria-label="Entradas por período" preserveAspectRatio="xMidYMid meet">
    ${ticks.map((t) => {
      const y = T + ih - (t / topo) * ih;
      return `<line x1="${L}" y1="${y}" x2="${larg - R}" y2="${y}" stroke="${VIZ.grade}" stroke-width="1"/>
        <text x="${L - 7}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="${VIZ.eixo}">${
          t >= 1000 ? (t / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + 'k' : Math.round(t)}</text>`;
    }).join('')}
    ${dados.map((d, i) => {
      const hgt = topo ? (d.valor / topo) * ih : 0;
      const x = L + i * banda + (banda - gl) / 2;
      const y = T + ih - hgt;
      const cor = i === iMax ? VIZ.destaque : VIZ.serie;
      return `<g class="viz-col"><title>${esc(d.rotuloLongo || d.rotulo)}: ${formato(d.valor)}</title>
        <rect x="${L + i * banda}" y="${T}" width="${banda}" height="${ih}" fill="transparent"/>
        <rect x="${x}" y="${y}" width="${gl}" height="${Math.max(hgt, d.valor ? 2 : 0)}"
              rx="4" fill="${cor}"/>
        ${hgt > 0 ? `<rect x="${x}" y="${T + ih - Math.min(hgt, 4)}" width="${gl}" height="${Math.min(hgt, 4)}" fill="${cor}"/>` : ''}
      </g>`;
    }).join('')}
    ${max ? (() => {
      const hgt = (max / topo) * ih;
      const x = L + iMax * banda + banda / 2;
      return `<text x="${x}" y="${T + ih - hgt - 7}" text-anchor="middle" font-size="11"
        font-weight="700" fill="var(--txt)">${formato(max)}</text>`;
    })() : ''}
    <line x1="${L}" y1="${T + ih}" x2="${larg - R}" y2="${T + ih}" stroke="${VIZ.grade}" stroke-width="1"/>
    ${(() => {
      const pular = dados.length > 16 ? Math.ceil(dados.length / 8) : 1;
      const ult = dados.length - 1;
      return dados.map((d, i) => {
        // mostra o último só se não encostar no anterior já rotulado
        const rotulado = i % pular === 0;
        const ultimoCabe = i === ult && (ult % pular !== 0) && (ult - Math.floor(ult / pular) * pular) >= pular / 2;
        if (!rotulado && !ultimoCabe) return '';
        return `<text x="${L + i * banda + banda / 2}" y="${alt - 10}" text-anchor="middle"
          font-size="10.5" fill="${VIZ.eixo}">${esc(d.rotulo)}</text>`;
      }).join('');
    })()}
  </svg>`;
}

// barras horizontais: magnitude com nomes longos
function barras(dados, { formato = (v) => money(v, 'BRL'), max: maxIn } = {}) {
  if (!dados.length) return '<p class="vazio">Sem dados no período.</p>';
  const max = maxIn || Math.max(...dados.map((d) => d.valor), 1);
  return `<div class="viz-barras">${dados.map((d, i) => `
    <div class="viz-linha" title="${esc(d.rotulo)}: ${formato(d.valor)}">
      <span class="viz-rot">${esc(d.rotulo)}</span>
      <span class="viz-trilho"><i style="width:${Math.max((d.valor / max) * 100, d.valor ? 1.5 : 0)}%;
        background:${i === 0 ? VIZ.destaque : VIZ.serie}"></i></span>
      <b class="viz-val">${formato(d.valor)}</b>
    </div>`).join('')}</div>`;
}

async function telaFinanceiro() {
  const f = faixaPeriodo(PERIODO.chave);
  $('#tela').innerHTML = '<p class="vazio">Carregando…</p>';
  const d = await api(`/financeiro?de=${f.de}&ate=${f.ate}`);

  const total = Number(d.total.total || 0);
  const ant = Number(d.anterior.total || 0);
  const varia = ant ? Math.round(((total - ant) / ant) * 100) : null;
  const receber = d.a_receber.reduce((s, r) => s + Number(r.total || 0) * (r.moeda === 'BRL' ? 1 : 0), 0);
  const ticket = d.total.qtd ? total / d.total.qtd : 0;

  // série: rótulo curto no eixo, completo no tooltip
  const serie = d.serie.map((s) => ({
    rotulo: d.granularidade === 'dia' ? s.rotulo.slice(8, 10) : s.rotulo.slice(5, 7) + '/' + s.rotulo.slice(2, 4),
    rotuloLongo: d.granularidade === 'dia' ? dataBR(s.rotulo) : s.rotulo.split('-').reverse().join('/'),
    valor: Number(s.total_brl || 0),
  }));

  // tendência longa, sempre mensal
  const tend = d.por_mes.map((m) => ({
    rotulo: m.mes.slice(5, 7) + '/' + m.mes.slice(2, 4),
    rotuloLongo: m.mes.split('-').reverse().join('/'),
    valor: Number(m.total_brl || 0),
  }));

  const chips = [['hoje', 'Hoje'], ['semana', 'Esta semana'], ['mes', 'Este mês'],
    ['30d', 'Últimos 30 dias'], ['custom', 'Personalizado']];

  $('#tela').innerHTML = `
    <div class="topo">
      <div><h1>Financeiro</h1>
        <p>${f.rotulo} · ${dataBR(f.de)} a ${dataBR(f.ate)} · valores convertidos pela cotação do dia de cada entrada</p></div>
    </div>

    <div class="filtros" style="align-items:center">
      ${chips.map(([k, r]) => `<button class="btn ${PERIODO.chave === k ? '' : 'ghost'} mini"
        onclick="trocarPeriodo('${k}')">${r}</button>`).join('')}
      <span id="wrapCustom" class="${PERIODO.chave === 'custom' ? '' : 'hide'}"
            style="display:flex;gap:8px;align-items:flex-end;margin-left:6px">
        <span><label>De</label><input id="pDe" type="date" value="${f.de}"></span>
        <span><label>Até</label><input id="pAte" type="date" value="${f.ate}"></span>
        <button class="btn mini" onclick="aplicarCustom()">Aplicar</button>
      </span>
    </div>

    <div class="grid g4" style="margin-bottom:16px">
      <div ${verCard('recebido', `,'${f.de}','${f.ate}'`)}><span>Recebido no período</span>
        <b style="font-size:27px" class="sigiloso">${money(total, 'BRL')}</b>
        <small class="sigiloso" style="color:${varia == null ? 'var(--txt-2)' : varia >= 0 ? 'var(--ok)' : 'var(--erro)'}">
          ${varia == null ? 'sem base para comparar' : `${varia >= 0 ? '+' : ''}${varia}% vs período anterior`}</small></div>
      <div ${verCard('entradas', `,'${f.de}','${f.ate}'`)}><span>Entradas</span><b>${d.total.qtd || 0}</b>
        <small style="color:var(--txt-2)">${d.total.pessoas || 0} pessoas · média <span class="sigiloso">${money(ticket, 'BRL')}</span></small></div>
      <div ${verCard('a_receber')}><span>A receber</span>
        <b style="font-size:17px;line-height:1.4" class="sigiloso">${d.a_receber.map((r) => money(r.total, r.moeda)).join('<br>') || '—'}</b>
        <small style="color:var(--txt-2)">${d.a_receber.reduce((s, r) => s + r.qtd, 0)} parcelas em aberto</small></div>
      <div ${verCard('vencido')}><span>Vencido</span>
        <b style="color:${d.atrasado.qtd ? 'var(--erro)' : 'var(--txt)'}">${d.atrasado.qtd || 0}</b>
        <small style="color:var(--txt-2)">parcelas passaram da data</small></div>
    </div>

    <div class="card" style="margin-bottom:14px">
      <h3>Entradas ${d.granularidade === 'dia' ? 'por dia' : 'por mês'}</h3>
      <p style="font-size:12.5px;color:var(--txt-2);margin:2px 0 10px">
        Em reais, somando todas as moedas. Passe o mouse para ver cada barra.</p>
      <div class="sigiloso">${colunas(serie)}</div>
    </div>

    <div id="anual"></div>

    <div class="grid g2" style="margin-bottom:14px">
      <div class="card"><h3>Por moeda</h3>
        <p style="font-size:12.5px;color:var(--txt-2);margin:2px 0 10px">No período escolhido.</p>
        <div class="sigiloso">${!d.por_moeda.length ? '<p class="vazio">Sem entradas.</p>' :
          d.por_moeda.map((m) => `<div class="linha-aviso">
            <span class="tag">${m.moeda}</span>
            <div class="txt"><b>${money(m.total, m.moeda)}</b>
              <small>${m.qtd} entrada${m.qtd === 1 ? '' : 's'}${m.moeda !== 'BRL' ? ' · ' + money(m.total_brl, 'BRL') + ' convertidos' : ''}</small></div>
          </div>`).join('')}</div>
      </div>
      <div class="card"><h3>Por forma de pagamento</h3>
        <p style="font-size:12.5px;color:var(--txt-2);margin:2px 0 10px">Em reais convertidos.</p>
        <div class="sigiloso">${barras(d.por_forma.map((x) => ({ rotulo: x.forma, valor: Number(x.total_brl || 0) })))}</div>
      </div>
    </div>

    <div class="grid g2" style="margin-bottom:14px">
      <div class="card"><h3>Por plano</h3>
        <p style="font-size:12.5px;color:var(--txt-2);margin:2px 0 10px">O que cada plano trouxe no período.</p>
        <div class="sigiloso">${barras(d.por_plano.map((x) => ({ rotulo: x.plano, valor: Number(x.total_brl || 0) })))}</div>
      </div>
      <div class="card"><h3>Por país</h3>
        <p style="font-size:12.5px;color:var(--txt-2);margin:2px 0 10px">Onde está o faturamento.</p>
        <div class="sigiloso">${barras(d.por_pais.map((x) => ({ rotulo: x.pais, valor: Number(x.total_brl || 0) })))}</div>
      </div>
    </div>

    <div class="card" style="margin-bottom:14px">
      <h3>Tendência dos últimos ${tend.length} meses</h3>
      <p style="font-size:12.5px;color:var(--txt-2);margin:2px 0 10px">
        Independe do filtro acima — serve para ver o movimento do negócio.</p>
      <div class="sigiloso">${colunas(tend, { altura: 200 })}</div>
    </div>

    <div class="card" style="padding:0;overflow:auto">
      <h3 style="padding:16px 16px 4px">Tabela do período</h3>
      <p style="font-size:12.5px;color:var(--txt-2);margin:0;padding:0 16px 10px">
        Os mesmos números dos gráficos, para conferir.</p>
      <div class="sigiloso">${!serie.length ? '<p class="vazio">Sem entradas no período.</p>' :
        `<table><thead><tr><th>${d.granularidade === 'dia' ? 'Dia' : 'Mês'}</th>
          <th>Entradas</th><th>Total em reais</th></tr></thead><tbody>
        ${d.serie.map((s) => `<tr><td>${d.granularidade === 'dia' ? dataBR(s.rotulo) : s.rotulo.split('-').reverse().join('/')}</td>
          <td>${s.qtd}</td><td><b>${money(s.total_brl, 'BRL')}</b></td></tr>`).join('')}
        </tbody><tfoot><tr style="border-top:2px solid var(--linha)">
          <td><b>Total</b></td><td><b>${d.total.qtd}</b></td><td><b>${money(total, 'BRL')}</b></td>
        </tr></tfoot></table>`}</div>
    </div>`;

  pintarAnual();
}

/* ---------- faturamento ano a ano ----------
   Os cartões de cima respondem o período escolhido. Esta tabela responde a
   pergunta que o período não alcança: como este dezembro está contra o
   dezembro passado, e o ano contra o ano. Uma linha por ano, doze colunas.
   A seta de cada mês compara com o mesmo mês do ano anterior — é a comparação
   que faz sentido num negócio com sazonalidade (janeiro e setembro enchem). */
const MES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun',
  'jul', 'ago', 'set', 'out', 'nov', 'dez'];

async function pintarAnual() {
  const alvo = $('#anual');
  if (!alvo) return;
  let d;
  try { d = await api('/financeiro/anual'); } catch { return; }
  const anos = d.anos || [];
  if (!anos.length) return;

  // o maior mês de todos dá a escala da barrinha dentro da célula
  const pico = Math.max(...anos.flatMap((a) => a.meses.map((m) => (m ? m.total : 0))), 1);
  const anterior = (ano, i) => {
    const a = anos.find((x) => Number(x.ano) === Number(ano) - 1);
    return a && a.meses[i] ? a.meses[i].total : null;
  };

  const seta = (atual, ant) => {
    if (!(ant > 0) || !(atual > 0)) return '';
    const v = Math.round(((atual - ant) / ant) * 100);
    if (Math.abs(v) < 1) return '';
    return `<i class="an-var ${v >= 0 ? 'sobe' : 'cai'}">${v >= 0 ? '▲' : '▼'}${Math.abs(v)}%</i>`;
  };

  alvo.innerHTML = `
    <div class="card" style="margin-bottom:14px">
      <h3>Faturamento ano a ano</h3>
      <p style="font-size:12.5px;color:var(--txt-2);margin:2px 0 12px">
        Em reais, pela cotação do dia de cada entrada. A seta compara com o
        mesmo mês do ano anterior. Independe do período escolhido acima.</p>
      <div class="rolar-lado sigiloso"><table class="anual"><thead><tr>
        <th>Ano</th>${MES_CURTO.map((m) => `<th>${m}</th>`).join('')}
        <th class="an-tot">Ano</th></tr></thead><tbody>
        ${anos.map((a) => `<tr>
          <th>${esc(a.ano)}${a.parcial ? '<small>parcial</small>' : ''}</th>
          ${a.meses.map((m, i) => {
    if (!m || !m.total) return '<td class="an-zero">—</td>';
    const ant = anterior(a.ano, i);
    return `<td title="${m.qtd} entrada${m.qtd === 1 ? '' : 's'} · ${m.pessoas} pessoa${
      m.pessoas === 1 ? '' : 's'}">
            <b>${curto(m.total)}</b>${seta(m.total, ant)}
            <span class="an-barra" style="width:${Math.round((m.total / pico) * 100)}%"></span></td>`;
  }).join('')}
          <td class="an-tot"><b>${curto(a.total)}</b>${
  a.variacao == null ? '' : `<i class="an-var ${a.variacao >= 0 ? 'sobe' : 'cai'}">${
    a.variacao >= 0 ? '▲' : '▼'}${Math.abs(a.variacao)}%</i>`}</td>
        </tr>`).join('')}
      </tbody></table></div>
      ${anos.length > 1 && anos[0].parcial && anos[0].variacao_ate_mes != null ? `
        <p style="font-size:13px;margin:12px 0 0">
          Até ${MES_CURTO[d.mes_atual - 1]}, ${anos[0].ano} está
          <b style="color:${anos[0].variacao_ate_mes >= 0 ? 'var(--ok)' : 'var(--erro)'}">${
  anos[0].variacao_ate_mes >= 0 ? '+' : ''}${anos[0].variacao_ate_mes}%</b>
          contra o mesmo pedaço de ${anos[1].ano}
          (${money(anos[0].ate_mes, 'BRL')} contra ${money(anos[1].ate_mes, 'BRL')}).</p>` : ''}
    </div>`;
}

/* Número curto para caber na célula: 12.480 vira 12,5 mil. */
function curto(v) {
  const n = Number(v) || 0;
  if (n >= 1000000) return (n / 1000000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi';
  if (n >= 1000) return (n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil';
  return n.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
}

function trocarPeriodo(k) {
  PERIODO.chave = k;
  if (k === 'custom') {
    const f = faixaPeriodo('30d');
    PERIODO.de = PERIODO.de || f.de; PERIODO.ate = PERIODO.ate || f.ate;
  }
  telaFinanceiro();
}
function aplicarCustom() {
  PERIODO.de = $('#pDe').value; PERIODO.ate = $('#pAte').value;
  if (!PERIODO.de || !PERIODO.ate) return toast('Escolha as duas datas.');
  if (PERIODO.de > PERIODO.ate) return toast('A data inicial tem que vir antes da final.');
  telaFinanceiro();
}

/* ==========================================================
   PLANOS
   ========================================================== */
async function telaPlanos() {
  $('#tela').innerHTML = '<p class="vazio">Carregando…</p>';
  const [pl, d] = await Promise.all([api('/planos'), api('/planos/desempenho')]);
  PLANOS = pl.planos;

  const porCod = (lista, campo) => {
    const o = {};
    (lista || []).forEach((x) => { o[x.plano] = (o[x.plano] || 0) + Number(x[campo] || 0); });
    return o;
  };
  const ativos = porCod(d.ativos, 'qtd');
  const vendidos = porCod(d.vendas, 'qtd');
  const recebido = porCod(d.recebido, 'total_brl');
  const renov = {};
  (d.renovacao || []).forEach((r) => { renov[r.plano] = r; });

  // favorito primeiro já vem do servidor; aqui é só o filtro da tela
  const listaPlanos = SO_FAVORITOS ? PLANOS.filter((x) => x.favorito) : PLANOS;
  const semPreco = PLANOS.filter((p) => p.ativo && !p.preco_brl && !p.preco_usd);
  const maxRec = Math.max(1, ...Object.values(recebido));
  const totalRec = Object.values(recebido).reduce((a, b) => a + b, 0);
  const totalAtivos = Object.values(ativos).reduce((a, b) => a + b, 0);

  // ranking do que realmente traz dinheiro
  const ranking = [...PLANOS]
    .map((p) => ({ p, rec: recebido[p.codigo] || 0, at: ativos[p.codigo] || 0, vend: vendidos[p.codigo] || 0 }))
    .filter((x) => x.rec || x.at || x.vend)
    .sort((a, b) => b.rec - a.rec);

  $('#tela').innerHTML = `
    <div class="topo">
      <div><h1>Planos</h1><p>O que cada plano cobra, o que entrega e quanto traz</p></div>
      <div class="dir">
        <button class="btn ${SO_FAVORITOS ? '' : 'ghost'}" id="plFav"
          onclick="SO_FAVORITOS=!SO_FAVORITOS;telaPlanos()">★ Só favoritos</button>
        <button class="btn ouro" onclick="formPlano()">+ Plano</button>
      </div>
    </div>

    ${semPreco.length ? `<div class="card" style="background:#FBF0D6;border-color:#E4C25C;margin-bottom:14px">
      <b>${semPreco.length} plano${semPreco.length === 1 ? '' : 's'} sem preço:</b>
      ${semPreco.map((p) => `<span class="cod" style="margin-left:5px">${esc(p.codigo)}</span>`).join('')}
      <div style="font-size:13px;margin-top:6px">Enquanto o preço não estiver aqui, todo contrato novo
      exige digitar o valor na mão.</div>
    </div>` : ''}

    <div class="grid g3" style="margin-bottom:16px">
      <div class="kpi"><span>Contratos ativos</span><b>${totalAtivos}</b>
        <small style="color:var(--txt-2)">em ${Object.keys(ativos).length} planos diferentes</small></div>
      <div class="kpi"><span>Recebido em 12 meses</span><b style="font-size:21px">${money(totalRec, 'BRL')}</b>
        <small style="color:var(--txt-2)">somando todas as moedas</small></div>
      <div class="kpi"><span>Plano que mais traz</span>
        <b style="font-size:21px">${ranking[0] ? esc(ranking[0].p.codigo) : '—'}</b>
        <small style="color:var(--txt-2)">${ranking[0] ? money(ranking[0].rec, 'BRL') + ' em 12 meses' : 'sem dados ainda'}</small></div>
    </div>

    <div class="card" style="margin-bottom:14px">
      <h3>Quanto cada plano trouxe</h3>
      <p style="font-size:12.5px;color:var(--txt-2);margin:2px 0 12px">
        Últimos 12 meses, em reais convertidos. É o que separa o plano que vende do plano que fatura.</p>
      ${!ranking.length ? '<p class="vazio">Nenhum contrato registrado ainda.</p>' :
        `<div class="viz-barras">${ranking.map((x, i) => `
          <div class="viz-linha">
            <span class="viz-rot">${esc(x.p.codigo)}</span>
            <span class="viz-trilho"><i style="width:${Math.max((x.rec / maxRec) * 100, x.rec ? 1.5 : 0)}%;
              background:${i === 0 ? '#C9A227' : '#1E4062'}"></i></span>
            <b class="viz-val">${money(x.rec, 'BRL')}</b>
          </div>`).join('')}</div>`}
    </div>

    <div class="card" style="padding:0;overflow:auto">
      <h3 style="padding:16px 16px 4px">Cadastro</h3>
      <p style="font-size:12.5px;color:var(--txt-2);margin:0;padding:0 16px 10px">
        O preço entra sozinho no contrato e continua editável caso a caso.</p>
      ${!listaPlanos.length ? '<p class="vazio">Nenhum plano favorito ainda. Clique na estrela de um plano para marcá-lo.</p>' : `
      <table><thead><tr>
        <th>Plano</th><th>Duração</th><th>Preço BR</th><th>Preço EUA</th>
        <th>Inclui</th><th>Ativos</th><th>Vendidos 12m</th><th>Renovação</th><th></th></tr></thead><tbody>
      ${listaPlanos.map((p) => {
        const r = renov[p.codigo];
        const totRen = r ? r.renovou + r.saiu : 0;
        return `<tr style="${p.ativo ? '' : 'opacity:.5'}">
        <td><button class="estrela${p.favorito ? ' on' : ''}" onclick="alternarFavorito(${p.id})"
            title="${p.favorito ? 'Tirar dos favoritos' : 'Marcar como favorito'}"
            aria-pressed="${p.favorito ? 'true' : 'false'}"
            aria-label="${p.favorito ? 'Favorito' : 'Marcar favorito'}">${p.favorito ? '★' : '☆'}</button>
          <span class="cod">${esc(p.codigo)}</span> <b>${esc(p.nome)}</b>
          ${p.regras ? `<br><small style="color:var(--txt-2)">${esc(p.regras.slice(0, 64))}</small>` : ''}
          <br><small style="color:var(--txt-2)">${{ dieta: 'Dieta', treino: 'Treino',
            dieta_treino: 'Dieta + Treino', le: 'Low Energy', outro: 'Outro' }[p.tipo] || p.tipo}</small></td>
        <td>${p.dias} dias</td>
        <td>${p.preco_brl ? money(p.preco_brl, 'BRL') : '<small style="color:var(--erro)">definir</small>'}</td>
        <td>${p.preco_usd ? money(p.preco_usd, 'USD') : '<small style="color:var(--erro)">definir</small>'}</td>
        <td><small>${p.consultas ? p.consultas + ' consulta' + (p.consultas === 1 ? '' : 's') : '—'}
          ${p.follow_up_dias ? `<br>follow-up a cada ${p.follow_up_dias}d` : ''}</small></td>
        <td>${ativos[p.codigo] ? `<b>${ativos[p.codigo]}</b>` : '—'}</td>
        <td>${vendidos[p.codigo] || '—'}</td>
        <td>${totRen ? `<b>${Math.round((r.renovou / totRen) * 100)}%</b>
          <br><small style="color:var(--txt-2)">${r.renovou} de ${totRen}</small>` : '—'}</td>
        <td><button class="btn mini ghost" onclick="formPlano(${p.id})">Editar</button></td>
      </tr>`; }).join('')}</tbody></table>`}
    </div>`;
}

let SO_FAVORITOS = false;

/* Marca e desmarca na hora, sem recarregar a tela inteira: ele clica em
   vários seguidos e esperar o recarregamento a cada clique é ruim. */
async function alternarFavorito(id) {
  const p = PLANOS.find((x) => x.id === id);
  if (!p) return;
  const novo = p.favorito ? 0 : 1;
  const bt = event && event.currentTarget;
  if (bt) { bt.classList.toggle('on', !!novo); bt.textContent = novo ? '★' : '☆'; }
  try { await api(`/planos/${id}/favorito`, { method: 'POST', body: { favorito: novo } }); }
  catch (e) {
    if (bt) { bt.classList.toggle('on', !novo); bt.textContent = p.favorito ? '★' : '☆'; }
    return toast(e.message);
  }
  p.favorito = novo;
}

function formPlano(id) {
  const p = id ? PLANOS.find((x) => x.id === id) : { tipo: 'dieta', dias: 30, ativo: 1 };
  const corpo = `
    <div class="grid g2">
      <div><label>Código *</label><input id="lCod" value="${esc(p.codigo || '')}" placeholder="90DT"></div>
      <div><label>Nome *</label><input id="lNome" value="${esc(p.nome || '')}" placeholder="Dieta + Treino 90 dias"></div>
      <div><label>Tipo</label><select id="lTipo">
        ${[['dieta', 'Dieta'], ['treino', 'Treino'], ['dieta_treino', 'Dieta + Treino'], ['le', 'Low Energy'], ['outro', 'Outro']]
          .map(([v, r]) => `<option value="${v}"${p.tipo === v ? ' selected' : ''}>${r}</option>`).join('')}</select></div>
      <div><label>Duração (dias)</label><input id="lDias" type="number" value="${p.dias || 30}"></div>
      <div><label>Preço Brasil (R$)</label><input id="lBrl" type="number" step="0.01" value="${p.preco_brl || ''}"></div>
      <div><label>Preço EUA (US$)</label><input id="lUsd" type="number" step="0.01" value="${p.preco_usd || ''}"></div>
      <div><label>Consultas incluídas</label><input id="lCons" type="number" value="${p.consultas || 0}"></div>
      <div><label>Follow-up a cada (dias)</label><input id="lFu" type="number" value="${p.follow_up_dias || 0}"></div>
    </div>
    <div style="margin-top:10px"><label>Regras do plano</label>
      <textarea id="lRegras" placeholder="O que está incluído, como funciona o acompanhamento, condições de renovação…">${esc(p.regras || '')}</textarea></div>
    <div style="margin-top:10px;display:flex;gap:18px">
      <label style="display:flex;gap:6px;align-items:center;font-weight:500;color:var(--txt)">
        <input type="checkbox" id="lRenova" style="width:auto"${p.renova_auto ? ' checked' : ''}> Renova automático</label>
      <label style="display:flex;gap:6px;align-items:center;font-weight:500;color:var(--txt)">
        <input type="checkbox" id="lAtivo" style="width:auto"${p.ativo !== 0 ? ' checked' : ''}> Ativo</label>
    </div>`;

  modal(id ? 'Editar plano' : 'Novo plano', corpo, `
    ${id ? `<button class="btn perigo" onclick="excluirPlano(${id})">Excluir</button>` : ''}
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
    <button class="btn ouro" id="salvarPl">Salvar</button>`);

  $('#salvarPl').onclick = async () => {
    const body = { codigo: $('#lCod').value.trim(), nome: $('#lNome').value.trim(), tipo: $('#lTipo').value,
      dias: $('#lDias').value, preco_brl: $('#lBrl').value, preco_usd: $('#lUsd').value,
      consultas: $('#lCons').value, follow_up_dias: $('#lFu').value,
      renova_auto: $('#lRenova').checked ? 1 : 0, ativo: $('#lAtivo').checked ? 1 : 0,
      regras: $('#lRegras').value };
    if (!body.codigo || !body.nome) return toast('Informe código e nome.');
    try {
      if (id) await api('/planos/' + id, { method: 'PUT', body });
      else await api('/planos', { method: 'POST', body });
      fecharModal(); toast('Plano salvo'); telaPlanos();
    } catch (e) { toast(e.message); }
  };
}
async function excluirPlano(id) {
  if (!confirm('Excluir este plano? Contratos já criados não são afetados.')) return;
  await api('/planos/' + id, { method: 'DELETE' });
  fecharModal(); toast('Plano excluído'); telaPlanos();
}

/* ==========================================================
   WHATSAPP — conexão, modelos, fila e histórico
   ========================================================== */
let WA_ABA = 'fila';
const WA_EVENTOS = [
  ['', 'Nenhum (só com clique)'],
  ['call', 'Antes da call agendada'],
  ['parcela_previa', 'Parcela — dias antes do vencimento'],
  ['parcela_hoje', 'Parcela — no dia do vencimento'],
  ['parcela_atraso', 'Parcela — dias depois de vencer'],
  ['renovacao', 'Plano terminando'],
  ['checkin', 'Check-in diário dos ativos'],
];
const WA_VARS = ['primeiro_nome', 'nome', 'apelido', 'cod', 'plano', 'valor',
  'parcela', 'vencimento', 'data_call', 'hora_call', 'data_fim', 'dias'];

const dataHora = (s) => !s ? '—'
  : `${String(s).slice(8, 10)}/${String(s).slice(5, 7)} ${String(s).slice(11, 16)}`;

async function telaWhatsapp() {
  $('#tela').innerHTML = '<p class="vazio">Carregando…</p>';
  const [cfg, st, tpl, fila] = await Promise.all([
    api('/whatsapp/config'), api('/whatsapp/status').catch(() => ({ estado: 'sem resposta' })),
    api('/whatsapp/templates'), api('/whatsapp/fila?status=agendado'),
  ]);
  CACHE.waTemplates = tpl.templates;

  const cont = {}; (fila.contagem || []).forEach((c) => { cont[c.status] = c.c; });
  const bd = $('#bdWa');
  if (cont.erro) { bd.textContent = cont.erro; bd.classList.remove('hide'); } else bd.classList.add('hide');

  const conectado = st.conectado;
  const corEstado = conectado ? 'ativo' : st.configurado ? 'devendo' : '';

  $('#tela').innerHTML = `
    <div class="topo">
      <div><h1>WhatsApp</h1><p>Mensagens automáticas e de um clique pela sua Evolution API</p></div>
      <div class="dir">
        <span class="tag ${corEstado}" style="align-self:center;padding:7px 12px">
          ${conectado ? 'Conectado' : esc(st.estado || 'desconectado')}</span>
        <button class="btn ghost" onclick="telaWhatsapp()">Atualizar</button>
      </div>
    </div>

    <div class="abas" id="abasWa">
      ${[['fila', `Fila${cont.agendado ? ' (' + cont.agendado + ')' : ''}`],
         ['modelos', 'Modelos'],
         ['historico', 'Histórico'],
         ['conexao', 'Conexão e automações']]
        .map(([k, r]) => `<button class="${WA_ABA === k ? 'on' : ''}" onclick="WA_ABA='${k}';telaWhatsapp()">${r}</button>`).join('')}
    </div>

    <div id="waCorpo"></div>`;

  ({ fila: waFila, modelos: waModelos, historico: waHistorico, conexao: waConexao }[WA_ABA])(cfg, st, tpl, fila);
}

/* ---------- fila ---------- */
function waFila(cfg, st, tpl, fila) {
  const itens = fila.fila || [];
  const agora = new Date().toISOString().slice(0, 19).replace('T', ' ');
  $('#waCorpo').innerHTML = `
    ${!cfg.ativo ? `<div class="card" style="background:#FBF0D6;border-color:#E4C25C;margin-bottom:14px">
      <b>As automações estão desligadas.</b> Nada sai sozinho até você ligar em
      <a href="#" onclick="WA_ABA='conexao';telaWhatsapp();return false">Conexão e automações</a>.
    </div>` : ''}
    <p style="font-size:13px;color:var(--txt-2);margin:0 0 12px">
      O que está agendado para sair. Dá para editar o texto, adiar, cancelar ou mandar agora.
      Quem não for tocado sai no horário.</p>
    <div class="card" style="padding:0;overflow:auto">
      ${!itens.length ? '<p class="vazio">Nada na fila.</p>' :
        `<table><thead><tr><th>Sai em</th><th>Paciente</th><th>Mensagem</th><th>Modelo</th><th></th></tr></thead><tbody>
        ${itens.map((f) => `<tr>
          <td style="white-space:nowrap"><b>${dataHora(f.agendado_para)}</b>
            ${f.agendado_para <= agora ? '<br><small style="color:var(--alerta)">no próximo ciclo</small>' : ''}</td>
          <td>${f.nome ? nomeCompleto(f) : esc(f.telefone)}<br>
            <small style="color:var(--txt-2)">${esc(f.pais || '')}</small></td>
          <td><small>${esc((f.mensagem || '').slice(0, 110))}${(f.mensagem || '').length > 110 ? '…' : ''}</small></td>
          <td><small>${esc(f.template_chave || '—')}</small></td>
          <td style="white-space:nowrap">
            <button class="btn mini ghost" onclick="waEditarItem(${f.id})">Editar</button>
            <button class="btn mini zap" onclick="waEnviarAgora(${f.id})">Enviar</button>
            <button class="btn mini perigo" onclick="waCancelar(${f.id})">Cancelar</button>
          </td></tr>`).join('')}</tbody></table>`}
    </div>`;
}

async function waEditarItem(id) {
  const { fila } = await api('/whatsapp/fila?status=agendado');
  const f = fila.find((x) => x.id === id);
  if (!f) return toast('Item não encontrado.');
  modal('Ajustar mensagem', `
    <div><label>Paciente</label><div>${f.nome ? nomeCompleto(f) : esc(f.telefone)}</div></div>
    <div style="margin-top:10px"><label>Sai em (horário de Brasília)</label>
      <input id="waQuando" type="datetime-local" value="${esc((f.agendado_para || '').replace(' ', 'T').slice(0, 16))}"></div>
    <div style="margin-top:10px"><label>Mensagem</label>
      <textarea id="waMsg" style="min-height:120px">${esc(f.mensagem)}</textarea></div>`, `
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
    <button class="btn ouro" id="waSalvarItem">Salvar</button>`);
  $('#waSalvarItem').onclick = async () => {
    await api('/whatsapp/fila/' + id, { method: 'PUT', body: {
      mensagem: $('#waMsg').value, agendado_para: $('#waQuando').value.replace('T', ' ') + ':00' } });
    fecharModal(); toast('Atualizado'); telaWhatsapp();
  };
}
async function waCancelar(id) {
  if (!confirm('Cancelar esta mensagem? Ela não será enviada.')) return;
  await api('/whatsapp/fila/' + id, { method: 'DELETE' });
  toast('Cancelada'); telaWhatsapp();
}
async function waEnviarAgora(id) {
  try { await api(`/whatsapp/fila/${id}/enviar`, { method: 'POST', body: {} });
    toast('Enviada'); telaWhatsapp();
  } catch (e) { toast(e.message); }
}

/* ---------- modelos ---------- */
function waModelos(cfg, st, tpl) {
  const ts = tpl.templates;
  const bloco = (modo, titulo, ajuda) => `
    <div class="card" style="margin-bottom:14px;padding:0;overflow:auto">
      <div style="padding:16px 16px 4px"><h3>${titulo}</h3>
        <p style="font-size:12.5px;color:var(--txt-2);margin:2px 0 8px">${ajuda}</p></div>
      <table><thead><tr><th>Modelo</th><th>Quando</th><th>Texto</th><th></th></tr></thead><tbody>
      ${ts.filter((t) => t.modo === modo).map((t) => `<tr style="${t.ativo ? '' : 'opacity:.5'}">
        <td><b>${esc(t.nome)}</b><br><span class="cod">${esc(t.chave)}</span></td>
        <td><small>${modo === 'auto'
          ? `${(WA_EVENTOS.find((e) => e[0] === t.evento) || [, '—'])[1]}
             ${t.antecedencia_h ? `<br>${t.antecedencia_h >= 24 ? Math.round(t.antecedencia_h / 24) + ' dias' : t.antecedencia_h + 'h'} antes` : ''}
             ${t.hora_envio ? `<br>às ${esc(t.hora_envio)} do paciente` : ''}`
          : 'no clique'}</small></td>
        <td><small>${esc((t.corpo || '').slice(0, 90))}${(t.corpo || '').length > 90 ? '…' : ''}</small></td>
        <td><button class="btn mini ghost" onclick="waFormTemplate(${t.id})">Editar</button></td>
      </tr>`).join('') || '<tr><td colspan="4" class="vazio">Nenhum modelo.</td></tr>'}
      </tbody></table>
    </div>`;

  $('#waCorpo').innerHTML = `
    <div style="display:flex;justify-content:flex-end;margin-bottom:12px">
      <button class="btn ouro" onclick="waFormTemplate()">+ Modelo</button>
    </div>
    ${bloco('auto', 'Automáticos', 'Saem sozinhos quando o evento acontece, no horário local do paciente.')}
    ${bloco('semi', 'De um clique', 'Ficam disponíveis nos botões do sistema. Você revisa antes de enviar.')}
    <div class="card">
      <h3>Variáveis</h3>
      <p style="font-size:12.5px;color:var(--txt-2);margin:2px 0 10px">
        Escreva entre chaves no texto do modelo. O sistema troca pelo dado do paciente na hora de enviar.</p>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        ${WA_VARS.map((v) => `<span class="cod">{${v}}</span>`).join('')}
      </div>
    </div>`;
}

function waFormTemplate(id) {
  const t = id ? CACHE.waTemplates.find((x) => x.id === id) : { modo: 'semi', ativo: 1, hora_envio: '09:00' };
  modal(id ? 'Editar modelo' : 'Novo modelo', `
    <div class="grid g2">
      <div><label>Nome *</label><input id="wtNome" value="${esc(t.nome || '')}"></div>
      <div><label>Chave</label><input id="wtChave" value="${esc(t.chave || '')}" ${id ? 'disabled' : ''}
        placeholder="sem espaços, ex: aviso_exame"></div>
      <div><label>Quando envia</label><select id="wtModo">
        <option value="semi"${t.modo === 'semi' ? ' selected' : ''}>Só quando eu clicar</option>
        <option value="auto"${t.modo === 'auto' ? ' selected' : ''}>Sozinho, por evento</option>
      </select></div>
      <div id="wrapEvento"><label>Evento</label><select id="wtEvento">
        ${WA_EVENTOS.map(([v, r]) => `<option value="${v}"${t.evento === v ? ' selected' : ''}>${r}</option>`).join('')}
      </select></div>
      <div id="wrapAnt"><label>Antecedência</label>
        <input id="wtAnt" type="number" step="0.5" value="${t.antecedencia_h || 0}">
        <small style="color:var(--txt-2)">em horas — 72 = 3 dias</small></div>
      <div id="wrapHora"><label>Hora no fuso do paciente</label>
        <input id="wtHora" type="time" value="${esc(t.hora_envio || '09:00')}"></div>
    </div>
    <div style="margin-top:10px"><label>Texto</label>
      <textarea id="wtCorpo" style="min-height:110px">${esc(t.corpo || '')}</textarea>
      <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:7px">
        ${WA_VARS.map((v) => `<button type="button" class="btn mini ghost"
          onclick="waInserirVar('{${v}}')">{${v}}</button>`).join('')}
      </div></div>
    <label style="display:flex;gap:6px;align-items:center;font-weight:500;color:var(--txt);margin-top:12px">
      <input type="checkbox" id="wtAtivo" style="width:auto"${t.ativo !== 0 ? ' checked' : ''}> Ativo</label>`, `
    ${id ? `<button class="btn perigo" onclick="waExcluirTemplate(${id})">Excluir</button>` : ''}
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
    <button class="btn ouro" id="wtSalvar">Salvar</button>`);

  const ajusta = () => {
    const auto = $('#wtModo').value === 'auto';
    ['wrapEvento', 'wrapAnt', 'wrapHora'].forEach((w) => { $('#' + w).style.display = auto ? '' : 'none'; });
  };
  $('#wtModo').onchange = ajusta; ajusta();

  $('#wtSalvar').onclick = async () => {
    const body = {
      nome: $('#wtNome').value.trim(),
      chave: (id ? t.chave : $('#wtChave').value.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_')),
      modo: $('#wtModo').value, evento: $('#wtEvento').value || null,
      corpo: $('#wtCorpo').value, antecedencia_h: $('#wtAnt').value,
      hora_envio: $('#wtHora').value, ativo: $('#wtAtivo').checked ? 1 : 0,
    };
    if (!body.nome || !body.corpo || !body.chave) return toast('Preencha nome, chave e texto.');
    try {
      if (id) await api('/whatsapp/templates/' + id, { method: 'PUT', body });
      else await api('/whatsapp/templates', { method: 'POST', body });
      fecharModal(); toast('Modelo salvo'); telaWhatsapp();
    } catch (e) { toast(e.message); }
  };
}
function waInserirVar(v) {
  const c = $('#wtCorpo'); const i = c.selectionStart ?? c.value.length;
  c.value = c.value.slice(0, i) + v + c.value.slice(c.selectionEnd ?? i);
  c.focus(); c.selectionStart = c.selectionEnd = i + v.length;
}
async function waExcluirTemplate(id) {
  if (!confirm('Excluir este modelo?')) return;
  await api('/whatsapp/templates/' + id, { method: 'DELETE' });
  fecharModal(); toast('Excluído'); telaWhatsapp();
}

/* ---------- histórico ---------- */
async function waHistorico() {
  $('#waCorpo').innerHTML = '<p class="vazio">Carregando…</p>';
  const { fila } = await api('/whatsapp/fila?status=todos');
  const enviados = fila.filter((f) => f.status !== 'agendado');
  $('#waCorpo').innerHTML = `
    <div class="card" style="padding:0;overflow:auto">
      ${!enviados.length ? '<p class="vazio">Nenhuma mensagem enviada ainda.</p>' :
        `<table><thead><tr><th>Quando</th><th>Paciente</th><th>Mensagem</th><th>Situação</th></tr></thead><tbody>
        ${enviados.slice(0, 200).map((f) => `<tr>
          <td style="white-space:nowrap">${dataHora(f.enviado_em || f.agendado_para)}</td>
          <td>${f.nome ? nomeCompleto(f) : esc(f.telefone)}</td>
          <td><small>${esc((f.mensagem || '').slice(0, 100))}</small>
            ${f.erro ? `<br><small style="color:var(--erro)">${esc(f.erro)}</small>` : ''}</td>
          <td><span class="tag ${f.status === 'enviado' ? 'ativo' : f.status === 'erro' ? 'devendo' : ''}">
            ${f.status}</span>${f.modo === 'semi' ? '<br><small style="color:var(--txt-2)">no clique</small>' : ''}</td>
        </tr>`).join('')}</tbody></table>`}
    </div>`;
}

/* ---------- conexão ---------- */
function waConexao(cfg, st) {
  $('#waCorpo').innerHTML = `
    <div class="grid g2">
      <div class="card">
        <h3>Evolution API</h3>
        ${(() => {
          const f = cfg.fonte || {};
          const vars = cfg.nomes_variaveis || {};
          const daVar = (k) => f[k] && f[k] !== 'banco' && f[k] !== 'vazio';
          const marca = (k) => daVar(k)
            ? `<span class="tag ativo" style="margin-left:6px">variável ${esc(vars[k] || '')}</span>`
            : f[k] === 'banco' ? '<span class="tag" style="margin-left:6px">salvo no banco</span>' : '';
          const campo = (k, id, rot, valor, ph, tipo) => `
            <div style="margin-top:10px">
              <label>${rot}${marca(k)}</label>
              <input id="${id}" ${tipo ? `type="${tipo}"` : ''} value="${esc(daVar(k) ? '' : valor)}"
                placeholder="${esc(daVar(k) ? 'definido pela variável de ambiente' : ph)}"
                ${daVar(k) ? 'disabled' : ''}>
            </div>`;
          return `
            ${campo('wa_url', 'waUrl', 'URL do servidor', cfg.url || '', 'https://evo.seudominio.com.br')}
            ${campo('wa_apikey', 'waKey', 'Chave da API', '',
              cfg.tem_apikey ? cfg.apikey_dica : 'cole a apikey', 'password')}
            ${campo('wa_instancia', 'waInst', 'Nome da instância', cfg.instancia || '', 'luca')}
            ${['wa_url', 'wa_apikey', 'wa_instancia'].every(daVar)
              ? `<p style="font-size:12.5px;color:var(--ok);margin-top:10px">
                   Tudo vindo das variáveis do Pages. Nada de credencial no banco.</p>`
              : `<button class="btn ouro" style="margin-top:12px" id="waSalvarCfg">Salvar</button>`}
            <button class="btn ghost" style="margin-top:12px" id="waQr">Conectar / ver QR</button>`;
        })()}
        <div id="waQrBox" style="margin-top:12px"></div>
        <p style="font-size:12.5px;color:var(--txt-2);margin-top:12px">
          Situação agora: <b>${esc(st.estado || '—')}</b>.</p>
        <details style="margin-top:10px">
          <summary style="font-size:12.5px;color:var(--txt-2);cursor:pointer">
            Onde colocar as variáveis</summary>
          <p style="font-size:12.5px;color:var(--txt-2);margin:8px 0 0;line-height:1.7">
            Cloudflare → seu projeto Pages → <b>Settings → Variables and Secrets</b>,
            em <b>Production</b>. Marque cada uma como <b>Secret</b>:<br>
            <code>EVOLUTION_URL</code> · <code>EVOLUTION_APIKEY</code> ·
            <code>EVOLUTION_INSTANCIA</code> · <code>CRON_TOKEN</code><br>
            Depois faça um novo deploy — variável só entra em vigor no deploy seguinte.
            O que estiver em variável manda; o banco é só reserva.</p>
        </details>
      </div>

      <div class="card">
        <h3>Automações</h3>
        <label style="display:flex;gap:8px;align-items:center;font-weight:600;color:var(--txt);margin-top:10px">
          <input type="checkbox" id="waAtivo" style="width:auto"${cfg.ativo ? ' checked' : ''}>
          Ligar o envio automático</label>
        <p style="font-size:12.5px;color:var(--txt-2);margin:6px 0 12px">
          Desligado, nada sai sozinho — os modelos de um clique continuam funcionando.</p>

        <div class="grid g2">
          <div><label>Não enviar antes de</label><input id="waJanIni" type="time" value="${esc(cfg.janela_ini)}"></div>
          <div><label>Nem depois de</label><input id="waJanFim" type="time" value="${esc(cfg.janela_fim)}"></div>
        </div>

        <div style="margin-top:12px"><label>Fuso por país</label>
          <textarea id="waFusos" style="min-height:110px;font-family:ui-monospace,monospace;font-size:12px">${
            esc((cfg.fusos_pais || '').split('|').join('\n'))}</textarea>
          <small style="color:var(--txt-2)">Um por linha: <code>País:Fuso</code>.
            É o que faz a mensagem chegar às 9h de cada paciente, não às 9h daqui.</small></div>

        <button class="btn ouro" style="margin-top:12px" id="waSalvarAuto">Salvar</button>

        <hr style="border:0;border-top:1px solid var(--linha);margin:18px 0">
        <h3>Disparador</h3>
        <p style="font-size:12.5px;color:var(--txt-2);margin:6px 0 10px">
          O Pages não tem agendador próprio. Crie um Worker com o arquivo
          <code>worker-cron/index.js</code>, cole o token abaixo nele e marque
          um cron de 15 em 15 minutos (<code>*/15 * * * *</code>).</p>
        <label>Token do disparador${
          cfg.fonte && cfg.fonte.wa_token_cron && !['banco', 'vazio'].includes(cfg.fonte.wa_token_cron)
            ? '<span class="tag ativo" style="margin-left:6px">variável CRON_TOKEN</span>' : ''}</label>
        <input value="${esc(cfg.token_cron || 'salve a configuração para gerar')}" readonly
          onclick="this.select()" style="font-family:ui-monospace,monospace;font-size:12px">
        <button class="btn ghost mini" style="margin-top:10px" id="waTestar">Rodar agora (teste)</button>
        <div id="waTesteRes" style="margin-top:10px;font-size:13px"></div>
      </div>
    </div>`;

  const val = (id) => { const e = $('#' + id); return e && !e.disabled ? e.value : ''; };
  if ($('#waSalvarCfg')) $('#waSalvarCfg').onclick = async () => {
    await api('/whatsapp/config', { method: 'PUT', body: {
      url: val('waUrl'), apikey: val('waKey'), instancia: val('waInst'),
      ativo: cfg.ativo, janela_ini: cfg.janela_ini, janela_fim: cfg.janela_fim } });
    toast('Conexão salva'); telaWhatsapp();
  };
  $('#waSalvarAuto').onclick = async () => {
    await api('/whatsapp/config', { method: 'PUT', body: {
      url: cfg.url, instancia: cfg.instancia, ativo: $('#waAtivo').checked,
      janela_ini: $('#waJanIni').value, janela_fim: $('#waJanFim').value,
      fusos_pais: $('#waFusos').value.split('\n').map((l) => l.trim()).filter(Boolean).join('|') } });
    toast('Automações salvas'); telaWhatsapp();
  };
  $('#waQr').onclick = async () => {
    const box = $('#waQrBox'); box.innerHTML = 'Pedindo o QR…';
    try {
      const r = await api('/whatsapp/conectar', { method: 'POST', body: {} });
      box.innerHTML = r.qr
        ? `<img src="${r.qr}" alt="QR code" style="width:100%;max-width:260px;border-radius:10px">
           <p style="font-size:12.5px;color:var(--txt-2)">Abra o WhatsApp do Luca →
             Aparelhos conectados → Conectar aparelho.</p>`
        : `<p style="font-size:13px;color:var(--txt-2)">Sem QR — normalmente é porque já está conectado.</p>`;
    } catch (e) { box.innerHTML = `<b style="color:var(--erro)">${esc(e.message)}</b>`; }
  };
  $('#waTestar').onclick = async () => {
    const r = $('#waTesteRes'); r.textContent = 'Rodando…';
    try {
      const j = await api('/whatsapp/agendar', { method: 'POST', body: {} });
      r.innerHTML = `<b style="color:var(--ok)">Fila montada.</b> ${j.criadas || 0} mensagens agendadas${
        j.motivo ? ' · ' + esc(j.motivo) : ''}`;
      WA_ABA = 'fila'; setTimeout(telaWhatsapp, 900);
    } catch (e) { r.innerHTML = `<b style="color:var(--erro)">${esc(e.message)}</b>`; }
  };
}

/* ---------- envio de um clique, usado pelas outras telas ---------- */
async function waEnviar(pacienteId, chave, ctx, aposEnviar) {
  if (!CACHE.waTemplates) CACHE.waTemplates = (await api('/whatsapp/templates')).templates;
  const semi = CACHE.waTemplates.filter((t) => t.ativo && t.modo === 'semi');
  const inicial = chave || (semi[0] && semi[0].chave);
  if (!inicial) return toast('Nenhum modelo de um clique cadastrado.');

  const previa = async (ch) => {
    try { return (await api('/whatsapp/previa', { method: 'POST',
      body: { template_chave: ch, paciente_id: pacienteId, ctx: ctx || {} } })).mensagem;
    } catch { return ''; }
  };

  modal('Enviar no WhatsApp', `
    <div><label>Modelo</label><select id="weTpl">
      ${semi.map((t) => `<option value="${esc(t.chave)}"${t.chave === inicial ? ' selected' : ''}>${esc(t.nome)}</option>`).join('')}
    </select></div>
    <div style="margin-top:10px"><label>Mensagem</label>
      <textarea id="weMsg" style="min-height:130px">carregando…</textarea></div>
    <p style="font-size:12.5px;color:var(--txt-2);margin:8px 0 0">
      Vai pelo WhatsApp conectado na Evolution e fica registrado no histórico.</p>`, `
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
    <button class="btn zap" id="weOk">Enviar</button>`);

  $('#weMsg').value = await previa(inicial);
  $('#weTpl').onchange = async () => { $('#weMsg').value = await previa($('#weTpl').value); };
  $('#weOk').onclick = async () => {
    const btn = $('#weOk'); btn.disabled = true;
    try {
      await api('/whatsapp/enviar', { method: 'POST', body: {
        paciente_id: pacienteId, mensagem: $('#weMsg').value,
        template_chave: $('#weTpl').value, ...(ctx && ctx.ref ? ctx.ref : {}) } });
      fecharModal(); toast('Mensagem enviada');
      aposEnviar && aposEnviar();
    } catch (e) { toast(e.message); btn.disabled = false; }
  };
}

/* ==========================================================
   CONFIGURAÇÕES + IMPORTAÇÃO
   ========================================================== */
async function telaConfig() {
  const { settings } = await api('/settings');
  $('#tela').innerHTML = `
    <div class="topo"><div><h1>Configurações</h1>
      <p>Ajustes gerais e importação de dados · versão do sistema
        <b id="cfVersao">${esc(versaoDoApp())}</b></p></div></div>

    <div class="grid g2">
      <div class="card">
        <h3>Alertas</h3>
        <div style="margin-top:10px"><label>Avisar follow-up depois de (dias sem ficha)</label>
          <input id="sFu" type="number" value="${esc(settings.followup_dias_alerta || 10)}"></div>
        <div style="margin-top:10px"><label>Avisar plano vencendo com (dias de antecedência)</label>
          <input id="sVenc" type="number" value="${esc(settings.vencimento_alerta_dias || 30)}"></div>
        <button class="btn ouro" style="margin-top:12px" id="salvarCfg">Salvar</button>

        <hr style="border:0;border-top:1px solid var(--linha);margin:18px 0">
        <h3>Câmbio</h3>
        <p style="font-size:13px;color:var(--txt-2);margin:6px 0 10px">
          Baixa a cotação de fechamento de cada dia dos últimos 2 anos (USD, GBP e EUR).
          Cada pagamento passa a usar a taxa da data em que entrou.</p>
        <button class="btn" id="btnCambio">Atualizar histórico de câmbio</button>
        <div id="cambioRes" style="margin-top:10px;font-size:13px"></div>

        <hr style="border:0;border-top:1px solid var(--linha);margin:18px 0">
        <h3>Fatores de atividade</h3>
        <p style="font-size:13px;color:var(--txt-2);margin:6px 0 10px">
          Multiplicam a TMB para chegar ao gasto energético total.
          Um por linha, no formato <code>Nome:fator</code>.</p>
        <div style="margin-bottom:10px"><label>Feminino</label>
          <textarea id="sFatF" style="min-height:92px;font-family:ui-monospace,monospace;font-size:12.5px">${
            esc((settings.fatores_f || 'Sedentário:1.40|Leve:1.55|Moderado:1.70|Intenso:2.00').split('|').join('\n'))}</textarea></div>
        <div><label>Masculino</label>
          <textarea id="sFatM" style="min-height:92px;font-family:ui-monospace,monospace;font-size:12.5px">${
            esc((settings.fatores_m || 'Sedentário:1.40|Leve:1.56|Moderado:1.78|Intenso:2.10').split('|').join('\n'))}</textarea></div>
        <button class="btn ouro" style="margin-top:12px" id="salvarFat">Salvar fatores</button>

        <hr style="border:0;border-top:1px solid var(--linha);margin:18px 0">
        <h3>Listas e textos</h3>
        <p style="font-size:13px;color:var(--txt-2);margin:6px 0 10px">
          O que o sistema usa em vários lugares e você pode mudar sem mexer no código.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn ghost" onclick="telaObjetivos()">Objetivos</button>
          <button class="btn ghost" onclick="telaPerguntas()">Perguntas do formulário</button>
          <button class="btn ghost" onclick="telaInbodyTextos()">Textos do InBody</button>
        </div>

        <div style="margin-top:14px"><label>Tipos de compromisso da agenda</label>
          <textarea id="cfTipos" style="min-height:104px;font-family:ui-monospace,monospace;font-size:12px"
            placeholder="${esc(TIPOS_COMPROMISSO_PADRAO.split('|').join('\n'))}">${
            esc(String(settings.tipos_compromisso || TIPOS_COMPROMISSO_PADRAO).split('|').join('\n'))}</textarea>
          <small style="display:block;color:var(--txt-2);margin-top:4px">
            Um por linha, no formato <code>chave:Rótulo</code>. A chave é interna
            (só letras, números e _); o rótulo é o que aparece na agenda. Crie os
            que precisar — compromisso de outra empresa entra na mesma agenda.</small>
          <button class="btn ouro mini" style="margin-top:10px" id="cfSalvarTipos">Salvar tipos</button>
        </div>

        <div style="margin-top:14px"><label>Mensagem de aniversário</label>
          <textarea id="cfAniver" style="min-height:76px"
            placeholder="${esc(FRASE_ANIVER_PADRAO)}">${esc(settings.frase_aniversario || '')}</textarea>
          <small style="display:block;color:var(--txt-2);margin-top:4px">
            Use <b>{nome}</b> para o primeiro nome (ou o apelido, quando tem).
            Aparece pronta no bloco de aniversários e ainda dá para editar na hora.
            Nada é enviado sozinho.</small>
          <button class="btn ouro mini" style="margin-top:10px" id="cfSalvarAniver">Salvar mensagem</button>
        </div>
      </div>

      <div class="card">
        <h3>Formulário de anamnese</h3>
        <p style="font-size:13px;color:var(--txt-2);margin:6px 0 10px">
          Substitui os dois Google Forms. Quem preencher entra como lead no funil,
          com a anamnese já anexada à ficha e um código gerado na hora.
          A página se adapta sozinha: português ou inglês.</p>
        <label>Endereço do formulário</label>
        <input id="fmDominio" value="${esc(settings.form_dominio || '')}"
          placeholder="https://form.lucaternes.com.br" style="font-family:ui-monospace,monospace;font-size:12.5px">
        <small style="display:block;font-size:12px;color:var(--txt-2);margin-top:4px">
          É o que vai nos links que você manda. Em branco, usa o endereço do próprio CRM.</small>
        <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
          <button class="btn ghost mini" id="fmCopiar">Copiar link</button>
          <a class="btn ghost mini" href="/form" target="_blank" style="text-decoration:none">Abrir</a>
          <button class="btn mini" onclick="telaPerguntas()">Editar as perguntas</button>
        </div>

        <div style="display:flex;gap:7px;margin:16px 0 10px;flex-wrap:wrap">
          ${[['', '🇧🇷', 'Português'], ['_en', '🇺🇸', 'English'], ['_es', '🇪🇸', 'Español']]
            .map(([sf, b, n], k) => `<button class="btn mini ${k ? 'ghost' : 'ouro'}" data-sf="${sf}"
              onclick="trocarIdiomaTextos('${sf}')">${b} ${n}</button>`).join('')}
        </div>
        ${[['', 'Português'], ['_en', 'English'], ['_es', 'Español']].map(([sf], k) => `
          <div data-textos="${sf}" class="${k ? 'hide' : ''}">
            <div><label>Título da página</label>
              <input id="fmTitulo${sf}" value="${esc(settings['form_titulo' + sf] || '')}"></div>
            <div style="margin-top:10px"><label>Texto de abertura</label>
              <textarea id="fmIntro${sf}">${esc(settings['form_intro' + sf] || '')}</textarea></div>
            <div style="margin-top:10px"><label>Mensagem depois de enviar</label>
              <textarea id="fmObrigado${sf}">${esc(settings['form_agradecimento' + sf] || '')}</textarea></div>
          </div>`).join('')}
        <div style="margin-top:14px">
          <label>Mensagem ao mandar o formulário</label>
          <textarea id="fmFrase" style="min-height:80px"
            placeholder="${esc(FRASE_ENVIO_PADRAO)}">${esc(settings.form_frase_envio || '')}</textarea>
          <small style="display:block;color:var(--txt-2);margin-top:4px">
            Use <b>{link}</b> onde o link deve entrar. É o texto que aparece
            pronto em "Link do formulário", e ainda dá para editar na hora.</small>
        </div>
        <button class="btn ouro" style="margin-top:12px" id="salvarForm">Salvar textos</button>
      </div>

      <div class="card">
        <h3>Backup e cadastros repetidos</h3>
        <p style="font-size:13px;color:var(--txt-2);margin:6px 0 12px">
          O backup traz as tabelas de dados num arquivo só. Senha e token de
          sessão nunca saem nele.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn" id="btnBackup">Baixar backup do banco</button>
          <button class="btn ghost" onclick="telaUnificar()">Unificar cadastros</button>
        </div>
        <div id="backupRes" style="font-size:13px;margin-top:10px;color:var(--txt-2)"></div>
      </div>

      <div class="card zona-perigo">
        <h3>Zerar o financeiro</h3>
        <p style="font-size:13px;color:var(--txt-2);margin:6px 0 10px">
          Apaga <b>contratos, parcelas e pagamentos</b> de todos os pacientes,
          para lançar o financeiro na mão a partir do zero. <b>Não apaga</b>
          paciente, consulta, anamnese, plano nem agenda.</p>
        <p style="font-size:13px;color:var(--erro);font-weight:600;margin:0 0 12px">
          Não tem desfazer. Baixe o backup acima antes.</p>
        <button class="btn" id="btnZerar"
          style="background:var(--erro);border-color:var(--erro);color:#fff">Zerar o financeiro</button>
        <div id="zerarRes" style="font-size:13px;margin-top:10px;color:var(--txt-2)"></div>
      </div>

      <div class="card">
        <h3>Importar dados</h3>
        <p style="font-size:13px;color:var(--txt-2);margin:6px 0 12px">
          Escolha o arquivo JSON da planilha atual ou das respostas do formulário.
          Arquivos grandes são enviados em blocos automaticamente.</p>
        <div style="background:#FBF0D6;color:#8A6D12;padding:10px 12px;border-radius:9px;font-size:13px;margin-bottom:12px">
          Antes de importar a planilha pela primeira vez, clique em
          <b>Atualizar histórico de câmbio</b> abaixo. Sem isso a conversão dos
          pagamentos antigos em dólar fica errada e a importação demora muito.
        </div>
        <label>Tipo</label>
        <select id="impTipo" style="margin-bottom:10px">
          <option value="pacientes">Pacientes e contratos (planilha)</option>
          <option value="anamneses">Anamneses (formulário)</option>
        </select>
        <label>Arquivo .json</label>
        <input type="file" id="impArquivo" accept=".json,application/json" style="margin-bottom:10px">
        <details style="margin-bottom:10px">
          <summary style="font-size:13px;color:var(--txt-2);cursor:pointer">ou colar o conteúdo</summary>
          <textarea id="impJson" style="min-height:100px;margin-top:8px;font-family:ui-monospace,monospace;font-size:12px"
            placeholder='{"linhas":[ … ]}'></textarea>
        </details>
        <button class="btn" id="btnImportar">Importar</button>
        <div id="impBarra" class="barra-peso hide" style="margin-top:10px"><i style="width:0"></i></div>
        <div id="impResultado" style="margin-top:10px;font-size:13px"></div>
      </div>
    </div>`;

  $('#salvarCfg').onclick = async () => {
    await api('/settings', { method: 'PUT', body: {
      followup_dias_alerta: $('#sFu').value, vencimento_alerta_dias: $('#sVenc').value } });
    toast('Configurações salvas');
  };

  const linkDoForm = () => {
    const d = ($('#fmDominio').value || '').trim().replace(/\/+$/, '');
    if (!d) return location.origin + '/form';
    return /^https?:\/\//.test(d) ? d : 'https://' + d;
  };
  $('#fmCopiar').onclick = () => {
    navigator.clipboard.writeText(linkDoForm());
    toast('Link copiado: ' + linkDoForm());
  };
  $('#salvarForm').onclick = async () => {
    const body = { form_dominio: ($('#fmDominio').value || '').trim(),
      form_frase_envio: $('#fmFrase').value.trim() };
    ['', '_en', '_es'].forEach((sf) => {
      body['form_titulo' + sf] = $('#fmTitulo' + sf).value;
      body['form_intro' + sf] = $('#fmIntro' + sf).value;
      body['form_agradecimento' + sf] = $('#fmObrigado' + sf).value;
    });
    await api('/settings', { method: 'PUT', body });
    CACHE.settings = null;   // a frase nova tem que aparecer no próximo envio
    toast('Formulário salvo');
  };

  $('#salvarFat').onclick = async () => {
    const junta = (id) => $('#' + id).value.split('\n').map((l) => l.trim()).filter(Boolean).join('|');
    const f = junta('sFatF'), m = junta('sFatM');
    const valido = (s) => s.split('|').every((p) => /^[^:]+:\s*\d+([.,]\d+)?$/.test(p));
    if (!valido(f) || !valido(m)) return toast('Use o formato Nome:fator, um por linha.');
    await api('/settings', { method: 'PUT', body: { fatores_f: f.replace(/,/g, '.'), fatores_m: m.replace(/,/g, '.') } });
    CACHE.settings = null; toast('Fatores salvos');
  };

  $('#btnCambio').onclick = async () => {
    const r = $('#cambioRes'), b = $('#btnCambio');
    b.disabled = true; r.textContent = 'Baixando as séries… pode levar 1 minuto.';
    try {
      const j = await api('/cotacoes/sincronizar', { method: 'POST', body: {} });
      r.innerHTML = `<b style="color:var(--ok)">Pronto.</b> ` +
        Object.entries(j.gravadas).map(([m, q]) => `${m}: ${q} dias`).join(' · ');
    } catch (e) { r.innerHTML = `<b style="color:var(--erro)">Erro:</b> ${esc(e.message)}`; }
    finally { b.disabled = false; }
  };

  $('#btnImportar').onclick = async () => {
    const res = $('#impResultado');
    const barra = $('#impBarra');
    const btn = $('#btnImportar');
    try {
      const arq = $('#impArquivo').files[0];
      const texto = arq ? await arq.text() : $('#impJson').value;
      if (!texto.trim()) return toast('Escolha um arquivo ou cole o conteúdo.');
      const dados = JSON.parse(texto);
      const linhas = Array.isArray(dados) ? dados : (dados.linhas || []);
      if (!linhas.length) throw new Error('Nenhuma linha encontrada no arquivo.');

      btn.disabled = true;
      barra.classList.remove('hide');
      const BLOCO = 40, totais = {};
      for (let i = 0; i < linhas.length; i += BLOCO) {
        res.textContent = `Enviando ${Math.min(i + BLOCO, linhas.length)} de ${linhas.length}…`;
        barra.firstElementChild.style.width = ((i / linhas.length) * 100) + '%';
        const r = await api('/importar/' + $('#impTipo').value,
          { method: 'POST', body: { linhas: linhas.slice(i, i + BLOCO) } });
        Object.entries(r).forEach(([k, v]) => {
          if (k !== 'ok') totais[k] = (totais[k] || 0) + Number(v || 0);
        });
      }
      barra.firstElementChild.style.width = '100%';
      res.innerHTML = `<b style="color:var(--ok)">Pronto.</b> ${linhas.length} linhas · ` +
        Object.entries(totais).map(([k, v]) => `${k}: ${v}`).join(' · ');
      CACHE.pacientes = null;   // lista precisa ser relida depois de importar
      PLANOS = (await api('/planos')).planos;
    } catch (e) {
      res.innerHTML = `<b style="color:var(--erro)">Erro:</b> ${esc(e.message)}`;
    } finally { btn.disabled = false; }
  };

  /* O arquivo é montado aqui no navegador a partir do JSON da API: assim o
     download leva o token da sessão junto e não existe endereço público de
     backup. Sem estar logado, ninguém baixa. */
  $('#cfSalvarTipos').onclick = async () => {
    const l = $('#cfTipos').value.split('\n').map((x) => x.trim()).filter(Boolean);
    if (!l.length) return toast('Deixe pelo menos um tipo.');
    try {
      await api('/settings', { method: 'PUT', body: { tipos_compromisso: l.join('|') } });
      CACHE.settings = null;   // a agenda precisa ler a lista nova
      toast('Tipos salvos');
    } catch (e) { toast(e.message); }
  };

  $('#cfSalvarAniver').onclick = async () => {
    try {
      await api('/settings', { method: 'PUT',
        body: { frase_aniversario: $('#cfAniver').value.trim() } });
      CACHE.settings = null;
      toast('Mensagem salva');
    } catch (e) { toast(e.message); }
  };

  $('#btnBackup').onclick = async () => {
    const bt = $('#btnBackup'); const res = $('#backupRes');
    bt.disabled = true; res.textContent = 'Montando o arquivo…';
    try {
      const d = await api('/exportar');
      const nome = `crm-luca-backup-${hojeISO()}.json`;
      const blob = new Blob([JSON.stringify(d, null, 1)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = nome;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      const total = Object.values(d.contagem || {}).reduce((s, n) => s + n, 0);
      res.innerHTML = `<b style="color:var(--ok)">Baixado:</b> ${esc(nome)} · `
        + `${total} registros em ${Object.keys(d.contagem || {}).length} tabelas`
        + (d.tabelas_faltando && d.tabelas_faltando.length
          ? ` · <span style="color:var(--alerta)">sem ${d.tabelas_faltando.join(', ')}</span>` : '');
    } catch (e) {
      res.innerHTML = `<b style="color:var(--erro)">Erro:</b> ${esc(e.message)}`;
    } finally { bt.disabled = false; }
  };

  /* Pede a palavra digitada em vez de um "tem certeza?". Não tem desfazer, e
     um clique de confirmação é fácil de dar sem ler — já custou call inteira
     em outra tela deste sistema. */
  $('#btnZerar').onclick = () => {
    modal('Zerar o financeiro', `
      <p class="dica" style="color:var(--erro)">Isto apaga <b>contratos, parcelas e
        pagamentos</b> de todos os pacientes. Não tem desfazer.</p>
      <p style="font-size:13px;margin:0 0 12px">Ficam intactos: paciente, consulta,
        anamnese, plano e agenda.</p>
      <label>Para confirmar, escreva <b>ZERAR</b></label>
      <input id="zrPalavra" placeholder="ZERAR" autocomplete="off">`, `
      <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
      <button class="btn" id="zrOk" disabled
        style="background:var(--erro);border-color:var(--erro);color:#fff">Zerar agora</button>`,
    { empilhar: true });

    const campo = $('#zrPalavra'), bt = $('#zrOk');
    campo.oninput = () => { bt.disabled = campo.value.trim().toUpperCase() !== 'ZERAR'; };
    campo.focus();
    bt.onclick = async () => {
      bt.disabled = true;
      try {
        const r = await api('/financeiro/zerar', { method: 'POST', body: { confirmar: 'ZERAR' } });
        fecharModal(true);
        const a = r.apagados || {};
        $('#zerarRes').innerHTML = `<b style="color:var(--ok)">Zerado:</b> `
          + `${a.contratos || 0} contratos, ${a.parcelas || 0} parcelas e `
          + `${a.pagamentos || 0} pagamentos apagados.`;
        toast('Financeiro zerado');
      } catch (e) {
        bt.disabled = false;
        toast(e.message);
      }
    };
  };
}

/* ==========================================================
   UNIFICAR CADASTROS
   Nada vem marcado de propósito. Na base real existem mãe e filha com o
   mesmo CPF, telefone e e-mail, e existe o mesmo COD em formulários
   diferentes: prova forte não é garantia de ser a mesma pessoa.
   ========================================================== */
let UNIAO = { grupos: [], escolhidos: new Set(), previa: {} };
const ROTULO_PROVA = { cpf: 'mesmo CPF', email: 'mesmo e-mail',
  telefone: 'mesmo telefone', cod_pais: 'mesmo COD e país' };
const ROTULO_CAMPO = { nome: 'Nome', apelido: 'Apelido', email: 'E-mail',
  telefone: 'Telefone', instagram: 'Instagram', nascimento: 'Nascimento', cpf: 'CPF',
  profissao: 'Profissão', endereco: 'Endereço', cidade: 'Cidade', pais: 'País',
  objetivo: 'Objetivo', sexo: 'Sexo', altura_cm: 'Altura', indicacao: 'Indicado por',
  status: 'Situação', obs: 'Observações', alertas: 'Alergias' };

async function telaUnificar() {
  TELA = 'unificar';
  $('#tela').innerHTML = '<p class="vazio">Procurando cadastros repetidos…</p>';
  let d;
  try { d = await api('/unificar/sugestoes'); } catch (e) { return toast(e.message); }
  UNIAO = { grupos: d.grupos || [], escolhidos: new Set(), previa: {} };

  $('#tela').innerHTML = `
    <div class="topo">
      <div><h1>Unificar cadastros</h1>
        <p>${d.cadastros_envolvidos} cadastros parecem ser ${UNIAO.grupos.length} pessoas,
          de ${d.total_pacientes} no total${d.com_atencao
            ? ` · <b style="color:var(--erro)">${d.com_atencao} pedem atenção</b>` : ''}</p></div>
      <div class="dir">
        <button class="btn ghost" onclick="telaConfig()">Voltar</button>
        <button class="btn ouro" id="unAplicar">Unir os marcados</button>
      </div>
    </div>

    <div class="aviso-banco">
      <div><b>Antes de unir, baixe um backup.</b> A união move contratos, pagamentos,
      consultas e anexos para um cadastro só e apaga os outros. Fica tudo registrado
      e dá para conferir depois, mas o backup é o que permite voltar atrás de verdade.</div>
      <button class="btn ghost mini" onclick="telaConfig()">Ir para o backup</button>
    </div>

    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;align-items:center">
      <button class="btn ghost mini" onclick="marcarUniao('seguros')">Marcar os sem aviso</button>
      <button class="btn ghost mini" onclick="marcarUniao('todos')">Marcar todos</button>
      <button class="btn ghost mini" onclick="marcarUniao('nenhum')">Desmarcar todos</button>
      <span id="unContagem" style="font-size:13px;color:var(--txt-2)"></span>
    </div>
    <div id="unLista"></div>`;

  $('#unAplicar').onclick = aplicarUniao;
  pintarUniao();
}

function pintarUniao() {
  const alvo = $('#unLista');
  if (!UNIAO.grupos.length) {
    alvo.innerHTML = '<p class="vazio">Nenhum cadastro repetido encontrado. Está tudo único.</p>';
    $('#unContagem').textContent = '';
    $('#unAplicar').disabled = true;
    return;
  }
  alvo.innerHTML = UNIAO.grupos.map((g, i) => cartaoUniao(g, i)).join('');
  const n = UNIAO.escolhidos.size;
  $('#unContagem').textContent = `${n} de ${UNIAO.grupos.length} marcados`;
  $('#unAplicar').disabled = !n;
}

function cartaoUniao(g, i) {
  const marcado = UNIAO.escolhidos.has(i);
  const mantido = g.pacientes.find((x) => x.id === g.mantido_id) || g.pacientes[0];
  const prev = UNIAO.previa[i];
  return `
    <div class="card un-grupo${marcado ? ' on' : ''}" data-g="${i}"
         style="margin-bottom:10px;border-left:4px solid ${g.atencao ? 'var(--erro)' : 'var(--ok)'}">
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:8px">
        <label style="display:flex;gap:7px;align-items:center;margin:0;font-weight:600">
          <input type="checkbox" class="unChk" style="width:auto"${marcado ? ' checked' : ''}
            onchange="marcarGrupo(${i},this.checked)">
          ${esc(mantido.nome)}</label>
        <span style="display:flex;gap:5px;flex-wrap:wrap">
          ${g.provas.map((pv) => `<span class="tag ${pv.tipo === 'cod_pais' ? '' : 'ativo'}">${
            ROTULO_PROVA[pv.tipo] || pv.tipo}</span>`).join('')}
          ${g.atencao ? '<span class="tag devendo">confira</span>' : ''}
        </span>
        <button class="btn mini ghost" style="margin-left:auto"
          onclick="verDivergencias(${i})">${prev ? 'Rever campos' : 'Conferir campos'}</button>
      </div>
      ${g.atencao ? `<div class="alertas" style="margin:0 0 10px">
        <span class="alerta"><i aria-hidden="true">!</i>${esc(g.motivo_atencao)}</span></div>` : ''}
      <table><thead><tr>
        <th></th><th>COD</th><th>Nome</th><th>E-mail</th><th>Telefone</th><th>País</th><th>Situação</th>
      </tr></thead><tbody>
        ${g.pacientes.map((x) => `<tr>
          <td>${x.id === g.mantido_id
            ? '<span class="tag ativo">fica</span>' : '<span class="tag">vira este</span>'}</td>
          <td>${x.cod ? `<span class="cod">${esc(x.cod)}</span>` : '—'}</td>
          <td>${esc(x.nome)}${x.apelido ? ` <span class="apelido">“${esc(x.apelido)}”</span>` : ''}</td>
          <td><small>${esc(x.email || '—')}</small></td>
          <td><small>${esc(x.telefone || '—')}</small></td>
          <td><small>${esc(x.pais || '—')}</small></td>
          <td><span class="tag ${esc(x.status || '')}">${esc(x.status || '—')}</span></td>
        </tr>`).join('')}
      </tbody></table>
      ${prev ? previaUniao(prev, i) : ''}
    </div>`;
}

function previaUniao(prev, i) {
  const m = Object.entries(prev.move || {});
  const nomeTab = (c) => ({ contratos: 'contratos', parcelas: 'parcelas', pagamentos: 'pagamentos',
    consultas: 'consultas', anamneses: 'anamneses', anexos: 'anexos',
    compromissos: 'compromissos', negociacoes: 'negociações', interacoes: 'interações',
    inbody: 'medições InBody', wa_fila: 'mensagens' }[c] || c);
  const div = prev.divergencias || [];
  return `
    <div style="border-top:1px solid var(--linha);margin-top:10px;padding-top:10px">
      <p class="dica" style="margin:0 0 8px">
        ${m.length ? `Vai juntar num cadastro só: ${m.map(([c, n]) => `<b>${n}</b> ${nomeTab(c)}`).join(' · ')}.`
          : 'Nenhum registro para mover.'}</p>
      ${!div.length ? '<p class="dica" style="margin:0">Os cadastros não se contradizem em nenhum campo.</p>'
        : div.map((dv) => `
        <div style="margin-bottom:10px">
          <label>${ROTULO_CAMPO[dv.campo] || dv.campo}</label>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${dv.opcoes.map((o, k) => `
              <label style="display:flex;gap:6px;align-items:flex-start;margin:0;font-weight:400;
                     border:1px solid var(--linha);border-radius:8px;padding:7px 10px;cursor:pointer">
                <input type="radio" name="un${i}_${dv.campo}" value="${esc(o.valor)}"
                  style="width:auto;margin-top:3px"${k === 0 ? ' checked' : ''}
                  onchange="escolherCampo(${i},'${dv.campo}',this.value)">
                <span><b>${esc(o.valor)}</b><br>
                  <small style="color:var(--txt-2)">de ${esc(o.de_nome)}${
                    o.de_cod ? ' · COD ' + esc(o.de_cod) : ''}</small></span>
              </label>`).join('')}
          </div>
        </div>`).join('')}
    </div>`;
}

function marcarGrupo(i, on) {
  if (on) UNIAO.escolhidos.add(i); else UNIAO.escolhidos.delete(i);
  const el = $(`.un-grupo[data-g="${i}"]`);
  if (el) el.classList.toggle('on', on);
  const n = UNIAO.escolhidos.size;
  $('#unContagem').textContent = `${n} de ${UNIAO.grupos.length} marcados`;
  $('#unAplicar').disabled = !n;
}

function marcarUniao(quais) {
  UNIAO.escolhidos = new Set();
  UNIAO.grupos.forEach((g, i) => {
    if (quais === 'todos' || (quais === 'seguros' && !g.atencao)) UNIAO.escolhidos.add(i);
  });
  pintarUniao();
}

/* A prévia vai ao servidor contar o que será movido e achar as divergências —
   não dá para adivinhar isso da lista, que só traz o resumo de cada cadastro. */
async function verDivergencias(i) {
  const g = UNIAO.grupos[i];
  let r;
  try {
    r = await api('/unificar/previa', { method: 'POST',
      body: { grupos: [{ ids: g.pacientes.map((x) => x.id), mantido_id: g.mantido_id }] } });
  } catch (e) { return toast(e.message); }
  UNIAO.previa[i] = (r.grupos || [])[0] || { move: {}, divergencias: [] };
  (UNIAO.previa[i].divergencias || []).forEach((dv) => {
    UNIAO.escolhidos.add(i);
    escolherCampo(i, dv.campo, dv.opcoes[0].valor);
  });
  pintarUniao();
}

function escolherCampo(i, campo, valor) {
  UNIAO.grupos[i].escolhas = UNIAO.grupos[i].escolhas || {};
  UNIAO.grupos[i].escolhas[campo] = valor;
}

async function aplicarUniao() {
  const grupos = [...UNIAO.escolhidos].map((i) => ({
    ids: UNIAO.grupos[i].pacientes.map((x) => x.id),
    mantido_id: UNIAO.grupos[i].mantido_id,
    escolhas: UNIAO.grupos[i].escolhas || {},
  }));
  if (!grupos.length) return toast('Marque pelo menos um grupo.');
  const pessoas = grupos.reduce((t, g) => t + g.ids.length, 0);
  if (!confirm(`Unir ${grupos.length} grupo${grupos.length > 1 ? 's' : ''}, `
    + `juntando ${pessoas} cadastros.\n\nVocê baixou o backup?`)) return;

  $('#unAplicar').disabled = true;
  let r;
  try { r = await api('/unificar', { method: 'POST', body: { grupos } }); }
  catch (e) { $('#unAplicar').disabled = false; return toast(e.message); }

  CACHE.pacientes = null;
  modal('Cadastros unidos', `
    <p style="font-size:14px;margin:0 0 12px">
      <b>${r.grupos}</b> pessoas ficaram com cadastro único.
      <b>${r.cadastros_absorvidos}</b> cadastros repetidos foram absorvidos e
      <b>${r.registros_movidos}</b> registros passaram para o cadastro que ficou.</p>
    <p class="dica">Lote <code>${esc(r.lote)}</code> — fica registrado no banco,
      com quem absorveu quem.</p>
    <table><tbody>
      ${(r.detalhe || []).map((x) => `<tr>
        <td><b>${esc(x.nome)}</b></td>
        <td><small>absorveu ${x.absorvidos.map(esc).join(', ')}</small></td>
      </tr>`).join('')}
    </tbody></table>`, `
    <button class="btn ouro" onclick="fecharModal(true);telaUnificar()">Continuar</button>`);
}

/* ---------- boot ---------- */
if (TOKEN) {
  api('/me').then(({ usuario }) => { EU = usuario; entrarApp(); })
    .catch(() => { localStorage.removeItem('crm_token'); TOKEN = ''; bootLogin(); });
} else bootLogin();

/* ==========================================================
   DIAGNÓSTICO DO BANCO
   Sem terminal, a única forma de ele saber que falta rodar uma
   migração é o próprio sistema dizer, em cima da tela.
   ========================================================== */
async function conferirBanco() {
  let d;
  try { d = await api('/diagnostico'); } catch { return; }
  const faixa = $('#avisoBanco');
  if (!faixa) return;
  if (d.ok) { faixa.classList.add('hide'); return; }
  const quais = d.pendentes.map((x) => x.migracao).join(', ');
  faixa.classList.remove('hide');
  faixa.innerHTML = `
    <div>
      <b>Falta atualizar o banco.</b>
      Rode ${d.pendentes.length === 1 ? 'a migração' : 'as migrações'}
      <b>${esc(quais)}</b> no console do D1, nessa ordem.
      Até lá, ${d.pendentes.map((x) => x.o_que).join(' · ')} ${
        d.pendentes.length === 1 ? 'não funciona' : 'não funcionam'}.
    </div>
    <button class="btn mini ghost" onclick="detalheBanco()">O que falta</button>
    <button class="btn mini ghost" onclick="this.parentElement.classList.add('hide')">Fechar</button>`;
  CACHE.diagnostico = d;
}

function detalheBanco() {
  const d = CACHE.diagnostico;
  if (!d) return;
  modal('O que falta no banco', `
    <p style="font-size:13.5px;color:var(--txt-2);margin:0 0 14px">
      Abra o banco <code>crm-luca</code> no Cloudflare → D1 → Console,
      cole o conteúdo de cada arquivo e execute, nesta ordem.</p>
    ${d.pendentes.map((x) => `
      <div class="card" style="margin-bottom:10px;padding:13px 15px">
        <div style="display:flex;gap:10px;align-items:center;margin-bottom:6px">
          <span class="cod">${esc(x.migracao)}</span>
          <b style="font-size:13.5px">${esc(x.o_que)}</b>
        </div>
        <small style="color:var(--txt-2)">
          ${x.tabelas.length ? 'Tabelas que faltam: <b>' + x.tabelas.map(esc).join(', ') + '</b>. ' : ''}
          ${x.colunas.length ? 'Campos que faltam: <b>' + x.colunas.map(esc).join(', ') + '</b>.' : ''}
        </small>
      </div>`).join('')}
    ${d.r2 ? '' : `<div class="card" style="padding:13px 15px;background:#FBF0D6;border-color:#E6D6A8">
      <b style="font-size:13.5px">Armazenamento de arquivos não conectado</b>
      <small style="display:block;color:#8A6D12;margin-top:4px">
        Em Settings → Functions → R2 bucket bindings, crie o binding
        <b>ARQUIVOS</b> apontando para o bucket. Sem ele a aba
        "Planos e anexos" não recebe arquivo.</small></div>`}`, `
    <button class="btn ghost" onclick="fecharModal()">Fechar</button>
    <button class="btn ouro" onclick="fecharModal();conferirBanco();toast('Conferido')">Conferir de novo</button>`);
}

/* ==========================================================
   CIDADE → FUSO · INSTAGRAM · POST-IT
   ========================================================== */

// "@fulano", "instagram.com/fulano" ou "fulano" viram o mesmo link
function perfilInsta(valor) {
  const bruto = String(valor || '').trim();
  if (!bruto) return null;
  const usuario = bruto
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
    .replace(/^@/, '').replace(/[/?].*$/, '').trim();
  if (!usuario || /\s/.test(usuario)) return null;
  return { arroba: '@' + usuario, usuario, url: 'https://instagram.com/' + usuario };
}

// a cidade manda no fuso; digitou, o sistema busca e mostra o que achou
function ligarCidadeFuso(idCidade, idPais, idFuso, idAviso) {
  const cidade = $('#' + idCidade), pais = $('#' + idPais);
  const campoFuso = $('#' + idFuso), aviso = $('#' + idAviso);
  if (!cidade || !campoFuso) return;
  let pendente;
  const buscar = async () => {
    const v = cidade.value.trim();
    if (!v) { campoFuso.value = ''; if (aviso) aviso.textContent = 'O fuso sai da cidade — é o horário que o WhatsApp respeita.'; return; }
    try {
      const r = await api(`/fusos?lugar=${encodeURIComponent(v)}&pais=${encodeURIComponent(pais ? pais.value : '')}`);
      if (!campoFuso.value || !r.ambiguo) campoFuso.value = r.fuso || '';
      if (!aviso) return;
      /* Cidade que existe em mais de um fuso (Manchester na Inglaterra e em
         New Hampshire): antes o sistema escolhia a primeira e o paciente
         recebia mensagem na hora errada sem ninguém saber. Agora ele escolhe. */
      if (r.ambiguo) {
        aviso.innerHTML = `<b style="color:var(--alerta)">Essa cidade existe em
          ${r.opcoes.length} fusos.</b> Escolha o certo:
          <select id="${idFuso}Opcoes" style="margin-top:6px;font-size:12.5px">
            ${r.opcoes.map((o) => `<option value="${esc(o.fuso)}"${
              o.fuso === campoFuso.value ? ' selected' : ''}>${esc(o.fuso)} · agora ${
              horaNoFuso(o.fuso)}</option>`).join('')}
          </select>`;
        const sel = $('#' + idFuso + 'Opcoes');
        if (sel) {
          if (!r.opcoes.some((o) => o.fuso === campoFuso.value)) campoFuso.value = sel.value;
          sel.onchange = () => { campoFuso.value = sel.value; };
        }
        return;
      }
      aviso.textContent = r.fuso
        ? `Fuso: ${r.fuso} · agora são ${horaNoFuso(r.fuso)} lá`
        : 'Não reconheci essa cidade — vai usar o fuso do país.';
    } catch { /* sem rede: salva sem fuso e o país resolve */ }
  };
  cidade.oninput = () => { clearTimeout(pendente); pendente = setTimeout(buscar, 450); };
  if (pais) pais.onchange = buscar;
}

function horaNoFuso(fuso) {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: fuso, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
  } catch { return '—'; }
}

/* ---------- relógios da coluna da esquerda ----------
   Os mesmos lugares da tela de Conversores. Ele atende em oito países e
   precisa saber a hora de lá antes de mandar mensagem ou marcar call —
   então o relógio fica à vista o tempo todo, não só quando ele procura. */
const LUGARES_RELOGIO = ['America/Sao_Paulo', 'America/New_York', 'America/Chicago',
  'America/Denver', 'America/Los_Angeles', 'Europe/Lisbon', 'Europe/London', 'Europe/Prague'];
let RELOGIO_TIMER = null;

function iniciarRelogios() {
  pintarRelogiosMenu();
  clearInterval(RELOGIO_TIMER);
  // de 20 em 20s para o minuto virar sem atraso visível, sem gastar à toa
  RELOGIO_TIMER = setInterval(pintarRelogiosMenu, 20000);
}

function pintarRelogiosMenu() {
  const alvo = $('#relogios');
  if (!alvo) return;
  const agora = new Date();
  const meu = Intl.DateTimeFormat().resolvedOptions().timeZone;
  alvo.innerHTML = LUGARES_RELOGIO.map((f) => {
    const p = partesNoFuso(agora, f);
    const hora = p.hour === '24' ? '00' : p.hour;
    const h = Number(hora);
    const dormindo = h < 8 || h >= 21;          // fora da janela de falar com gente
    const rotulo = (FUSOS_COMUNS.find(([k]) => k === f) || [, f])[1];
    const dia = DIA_SEMANA[p.weekday] || '';
    const hoje = partesNoFuso(agora, meu);
    const outroDia = p.day !== hoje.day;
    // o relógio é o atalho natural para "quem está nessa hora agora"
    return `<div class="${f === meu ? 'aqui' : ''}${dormindo ? ' dormindo' : ''}"
      onclick="verFuso('${f}')" title="Ver os pacientes deste fuso">
      <span class="rl-lugar">${esc(rotulo)}</span>
      <span class="rl-hora">${hora}:${p.minute}${
        outroDia ? `<small>${dia} ${p.day}</small>` : dormindo ? '<small>🌙</small>' : ''}</span>
    </div>`;
  }).join('');
}

/* ==========================================================
   LEMBRETE DE COMPROMISSO
   Uma hora antes, a tela avisa com som e não sai sozinha: o Luca precisa
   dar ciente ou adiar. Quem lembra do que foi avisado é o navegador deste
   computador — adiar numa máquina não cala o aviso na outra, e isso é o
   certo: ele pode estar atendendo em outro lugar.
   ========================================================== */
const LEMBRETE_MIN = 60;          // quanto antes o aviso aparece
let LEMBRETES = { timer: null, naTela: null, tocando: null };

function lembretesVistos() {
  try { return JSON.parse(localStorage.getItem('crm_lembretes') || '{}'); }
  catch { return {}; }
}
function guardarLembrete(id, ate) {
  const o = lembretesVistos();
  o[id] = ate;
  // limpa o que já passou, senão o registro cresce para sempre
  const agora = Date.now();
  Object.keys(o).forEach((k) => { if (o[k] < agora - 86400000) delete o[k]; });
  try { localStorage.setItem('crm_lembretes', JSON.stringify(o)); } catch { /* ignora */ }
}

function iniciarLembretes() {
  clearInterval(LEMBRETES.timer);
  verLembretes();
  LEMBRETES.timer = setInterval(verLembretes, 30000);
}

async function verLembretes() {
  if (!TOKEN || LEMBRETES.naTela) return;          // já tem um na tela: um de cada vez
  const h = hojeISO();
  let lista;
  try {
    lista = (await api(`/compromissos?de=${h}&ate=${addDiasISO(h, 1)}`)).compromissos || [];
  } catch { return; }

  const agora = Date.now();
  const vistos = lembretesVistos();
  const candidato = lista
    .filter((c) => c.status === 'marcado' && c.inicio)
    .map((c) => ({ ...c, quando: new Date(c.inicio).getTime() }))
    .filter((c) => {
      if (!c.quando) return false;
      if (c.quando < agora - 5 * 60000) return false;          // já passou faz tempo
      if (c.quando - agora > LEMBRETE_MIN * 60000) return false; // ainda falta muito
      return !(vistos[c.id] > agora);                           // adiado ou com ciente
    })
    .sort((a, b) => a.quando - b.quando)[0];

  if (candidato) mostrarLembrete(candidato);
}

function mostrarLembrete(c) {
  LEMBRETES.naTela = c.id;
  const faltam = Math.round((new Date(c.inicio).getTime() - Date.now()) / 60000);
  const quem = c.paciente_apelido || c.paciente_nome;
  const arroba = perfilInsta(c.paciente_instagram);

  const tela = document.createElement('div');
  tela.className = 'lembrete';
  tela.id = 'lembreteAtual';
  tela.innerHTML = `
    <div class="lb-caixa" role="alertdialog" aria-labelledby="lbTit">
      <div class="lb-sino" aria-hidden="true">🔔</div>
      <p class="lb-quando">${faltam <= 0 ? 'Começa agora' : `Em ${faltam} minuto${faltam === 1 ? '' : 's'}`}</p>
      <h2 id="lbTit">${esc(c.titulo)}</h2>
      <p class="lb-info">
        <b>${horaBR(c.inicio)}</b> · ${dataBR(c.inicio)}
        ${quem ? ` · ${esc(quem)}` : ''}${c.local ? ` · ${esc(c.local)}` : ''}</p>
      ${arroba ? `<p class="lb-info"><a href="${arroba.url}" target="_blank" rel="noopener">↗ ${esc(arroba.arroba)}</a></p>` : ''}
      ${c.obs ? `<p class="lb-obs">${esc(c.obs)}</p>` : ''}
      <div class="lb-botoes">
        <button class="btn ghost" onclick="adiarLembrete(15)">Lembrar em 15 min</button>
        <button class="btn ghost" onclick="adiarLembrete(30)">Lembrar em 30 min</button>
        <button class="btn ouro" id="lbOk">Ciente</button>
      </div>
      ${c.paciente_id ? `<button class="lb-ficha" onclick="abrirFichaDoLembrete(${c.paciente_id})">Abrir a ficha do paciente</button>` : ''}
    </div>`;
  document.body.appendChild(tela);
  requestAnimationFrame(() => tela.classList.add('entrou'));
  $('#lbOk').focus();
  $('#lbOk').onclick = () => fecharLembrete(c.inicio);
  tocarAviso();
}

/* Som feito na hora, sem arquivo: três toques curtos que dá para ouvir da
   cozinha sem assustar quem está na sala. Repete até ele dar ciente, mas
   com intervalo grande — alarme insistente vira ruído e ele desliga o som. */
function tocarAviso() {
  const toque = () => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      if (ctx.state === 'suspended') ctx.resume();
      [0, 0.18, 0.36].forEach((atraso, i) => {
        const osc = ctx.createOscillator();
        const vol = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = [880, 1046.5, 1318.5][i];
        vol.gain.setValueAtTime(0.0001, ctx.currentTime + atraso);
        vol.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + atraso + 0.02);
        vol.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + atraso + 0.16);
        osc.connect(vol).connect(ctx.destination);
        osc.start(ctx.currentTime + atraso);
        osc.stop(ctx.currentTime + atraso + 0.2);
      });
      setTimeout(() => ctx.close().catch(() => {}), 1200);
    } catch (e) { /* navegador sem permissão de som: o popup já avisa */ }
  };
  toque();
  clearInterval(LEMBRETES.tocando);
  LEMBRETES.tocando = setInterval(toque, 20000);
}

function pararAviso() {
  clearInterval(LEMBRETES.tocando);
  LEMBRETES.tocando = null;
}

function tirarLembreteDaTela() {
  pararAviso();
  const t = $('#lembreteAtual');
  if (t) { t.classList.remove('entrou'); setTimeout(() => t.remove(), 180); }
  LEMBRETES.naTela = null;
}

// ciente: não avisa mais desse compromisso
function fecharLembrete(inicio) {
  guardarLembrete(LEMBRETES.naTela, new Date(inicio).getTime() + 86400000);
  tirarLembreteDaTela();
}

function adiarLembrete(min) {
  guardarLembrete(LEMBRETES.naTela, Date.now() + min * 60000);
  toast(`Aviso adiado para daqui a ${min} minutos`);
  tirarLembreteDaTela();
}

function abrirFichaDoLembrete(pid) {
  // some agora para ele ver a ficha, e volta em 10 min se o horário não chegou
  guardarLembrete(LEMBRETES.naTela, Date.now() + 10 * 60000);
  tirarLembreteDaTela();
  abrirPaciente(pid);
}

/* ---------- tarefas: a listinha que acompanha o Luca em todas as telas ---------- */
let TAREFAS = { abertas: [], feitas: [], total_feitas: 0 };
let MOSTRAR_FEITAS = false;

function iniciarTarefas() {
  const caixa = $('#tarefas');
  if (!caixa) return;
  caixa.classList.remove('hide');
  if (localStorage.getItem('crm_tarefas_min') === '1') caixa.classList.add('min');
  $('#tfMin').onclick = (ev) => { ev.stopPropagation(); alternarTarefas(); };
  arrastavel(caixa, $('#tfCabecalho'), () => {
    if (caixa.classList.contains('min')) alternarTarefas();
  });
  posicionarTarefas();
  addEventListener('resize', posicionarTarefas);
  $('#tfNova').onkeydown = (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); criarTarefa(); }
    if (ev.key === 'Escape') { $('#tfNova').value = ''; fecharQuando(); }
  };
  $('#tfAdd').onclick = criarTarefa;
  $('#tfQuando').onclick = (ev) => { ev.preventDefault(); alternarQuando(); };
  carregarTarefas();
}

/* Arrastar pelo cabeçalho, sem sair da janela. Mover e clicar saem do mesmo
   gesto, então só vira arrasto depois de 4px — abaixo disso é clique. */
function arrastavel(caixa, puxador, aoClicar) {
  let x0, y0, ex, ey, arrastou;
  puxador.style.touchAction = 'none';
  puxador.onpointerdown = (ev) => {
    if (ev.target.closest('button') && ev.target !== puxador) return;
    const r = caixa.getBoundingClientRect();
    x0 = ev.clientX; y0 = ev.clientY; ex = r.left; ey = r.top; arrastou = false;
    puxador.setPointerCapture(ev.pointerId);
    caixa.classList.add('arrastando');
  };
  puxador.onpointermove = (ev) => {
    if (x0 === undefined) return;
    const dx = ev.clientX - x0, dy = ev.clientY - y0;
    if (!arrastou && Math.abs(dx) + Math.abs(dy) < 4) return;
    arrastou = true;
    colocarTarefas(ex + dx, ey + dy);
  };
  const soltar = (ev) => {
    if (x0 === undefined) return;
    x0 = undefined;
    caixa.classList.remove('arrastando');
    try { puxador.releasePointerCapture(ev.pointerId); } catch { /* já soltou */ }
    if (arrastou) {
      const r = caixa.getBoundingClientRect();
      localStorage.setItem('crm_tarefas_pos', JSON.stringify({ x: r.left, y: r.top }));
    } else if (aoClicar) aoClicar();
  };
  puxador.onpointerup = soltar;
  puxador.onpointercancel = soltar;
}

// nunca deixa a caixa escapar da janela — nem ao arrastar, nem ao redimensionar
function colocarTarefas(x, y) {
  const caixa = $('#tarefas');
  if (!caixa) return;
  const r = caixa.getBoundingClientRect();
  const margem = 8;
  const maxX = Math.max(margem, innerWidth - r.width - margem);
  const maxY = Math.max(margem, innerHeight - r.height - margem);
  caixa.style.left = Math.min(Math.max(margem, x), maxX) + 'px';
  caixa.style.top = Math.min(Math.max(margem, y), maxY) + 'px';
  caixa.style.right = 'auto';
  caixa.style.bottom = 'auto';
}

function posicionarTarefas() {
  const caixa = $('#tarefas');
  if (!caixa) return;
  let pos = null;
  try { pos = JSON.parse(localStorage.getItem('crm_tarefas_pos') || 'null'); } catch { pos = null; }
  if (!pos) return;                       // sem posição salva, fica no canto do CSS
  colocarTarefas(pos.x, pos.y);
}

function alternarTarefas() {
  const caixa = $('#tarefas');
  caixa.classList.toggle('min');
  localStorage.setItem('crm_tarefas_min', caixa.classList.contains('min') ? '1' : '0');
  requestAnimationFrame(posicionarTarefas);
  if (!caixa.classList.contains('min')) $('#tfNova').focus();
}

function alternarQuando(abrir) {
  const bloco = $('#tfQuandoCampos');
  const mostrar = abrir === undefined ? bloco.classList.contains('hide') : abrir;
  bloco.classList.toggle('hide', !mostrar);
  $('#tfQuando').classList.toggle('on', mostrar);
  if (mostrar && !$('#tfData').value) $('#tfData').value = hojeISO();
}
function fecharQuando() {
  $('#tfQuandoCampos').classList.add('hide');
  $('#tfQuando').classList.remove('on');
  $('#tfData').value = ''; $('#tfHora').value = '';
}

async function carregarTarefas() {
  try { TAREFAS = await api('/tarefas'); } catch { return; }
  pintarTarefas();
}

/* "hoje 14:00", "amanhã", "atrasado · 05/10" — o que ele precisa ler de relance */
function quandoLegivel(t) {
  if (!t.data) return null;
  const hoje = hojeISO();
  const amanha = addDiasISO(hoje, 1);
  const hora = t.hora ? ' ' + t.hora : '';
  if (t.data < hoje) return { txt: 'atrasado · ' + dataBR(t.data).slice(0, 5) + hora, classe: 'atrasado' };
  if (t.data === hoje) return { txt: 'hoje' + hora, classe: 'hoje' };
  if (t.data === amanha) return { txt: 'amanhã' + hora, classe: '' };
  return { txt: dataBR(t.data).slice(0, 5) + hora, classe: '' };
}
function addDiasISO(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function pintarTarefas() {
  const hoje = hojeISO();
  const abertas = TAREFAS.abertas;
  const paraHoje = abertas.filter((t) => t.data && t.data <= hoje).length;

  $('#tfContador').innerHTML = !abertas.length ? 'tudo feito'
    : `${abertas.length} aberta${abertas.length > 1 ? 's' : ''}` +
      (paraHoje ? ` · <b class="urgente">${paraHoje} pra hoje</b>` : '');
  $('#tarefas').classList.toggle('cheio', paraHoje > 0);

  const linha = (t) => {
    const q = quandoLegivel(t);
    // só a lista das abertas se arrasta: reordenar o que já foi feito não serve
    return `
      <li class="tf-item${t.feita ? ' feita' : ''}" data-id="${t.id}"${t.feita ? '' : ' data-ord'}>
        ${t.feita ? '' : '<span class="ord-pega" title="Arraste para mudar a ordem">⋮⋮</span>'}
        <button class="tf-check" onclick="marcarTarefa(${t.id},${t.feita ? 0 : 1})"
          aria-label="${t.feita ? 'Reabrir' : 'Concluir'} ${esc(t.texto)}">${t.feita ? '✓' : ''}</button>
        <div class="tf-txt">
          <span onclick="editarTarefa(${t.id})">${esc(t.texto)}</span>
          ${q ? `<small class="tf-quando ${q.classe}">${q.txt}</small>` : ''}
        </div>
        <button class="tf-x" onclick="excluirTarefa(${t.id})" title="Excluir">×</button>
      </li>`;
  };

  $('#tfLista').innerHTML = !abertas.length
    ? '<li class="tf-vazio">Nenhuma tarefa aberta.</li>'
    : abertas.map(linha).join('');
  listaOrdenavel($('#tfLista'), salvarOrdemTarefas);
  $('#tfPorData').classList.toggle('hide', abertas.length < 2);

  const feitas = TAREFAS.feitas;
  $('#tfFeitasCab').classList.toggle('hide', !TAREFAS.total_feitas);
  $('#tfFeitasQtd').textContent = TAREFAS.total_feitas;
  $('#tfFeitasSeta').textContent = MOSTRAR_FEITAS ? '▾' : '▸';
  $('#tfFeitas').classList.toggle('hide', !MOSTRAR_FEITAS || !feitas.length);
  $('#tfFeitas').innerHTML = feitas.map(linha).join('');
  $('#tfLimpar').classList.toggle('hide', !MOSTRAR_FEITAS || !TAREFAS.total_feitas);
}

/* Guarda a ordem que ele arrastou. A lista é curta, então manda os ids
   inteiros: é mais simples e não erra se dois arrastes vierem juntos. */
async function salvarOrdemTarefas() {
  const ids = $$('#tfLista .tf-item[data-id]').map((el) => Number(el.dataset.id));
  if (!ids.length) return;
  TAREFAS.abertas = ids.map((id) => TAREFAS.abertas.find((t) => t.id === id))
    .filter(Boolean);
  try { await api('/tarefas/ordem', { method: 'POST', body: { ids } }); }
  catch (e) { toast(e.message); carregarTarefas(); }
}

async function ordenarTarefasPorData() {
  try { await api('/tarefas/por-data', { method: 'POST', body: {} }); }
  catch (e) { return toast(e.message); }
  toast('Tarefas na ordem da agenda');
  carregarTarefas();
}

function alternarFeitas() { MOSTRAR_FEITAS = !MOSTRAR_FEITAS; pintarTarefas(); }

async function criarTarefa() {
  const texto = $('#tfNova').value.trim();
  if (!texto) return $('#tfNova').focus();
  const body = { texto, data: $('#tfData').value || null, hora: $('#tfHora').value || null };
  $('#tfNova').value = '';
  fecharQuando();
  try { await api('/tarefas', { method: 'POST', body }); } catch (e) { return toast(e.message); }
  await carregarTarefas();
  $('#tfNova').focus();
}

// risca, espera o olho acompanhar, e só então tira da lista
async function marcarTarefa(id, feita) {
  const li = $(`#tarefas .tf-item[data-id="${id}"]`);
  if (li && feita) li.classList.add('riscando');
  try { await api('/tarefas/' + id, { method: 'PUT', body: { feita } }); }
  catch (e) { if (li) li.classList.remove('riscando'); return toast(e.message); }
  setTimeout(carregarTarefas, feita ? 420 : 0);
}

async function excluirTarefa(id) {
  await api('/tarefas/' + id, { method: 'DELETE' });
  carregarTarefas();
}

async function limparFeitas() {
  if (!confirm(`Apagar as ${TAREFAS.total_feitas} tarefas concluídas? Não dá para desfazer.`)) return;
  const r = await api('/tarefas/limpar', { method: 'POST', body: {} });
  toast(`${r.apagadas} concluída${r.apagadas > 1 ? 's' : ''} apagada${r.apagadas > 1 ? 's' : ''}`);
  carregarTarefas();
}

function editarTarefa(id) {
  const t = [...TAREFAS.abertas, ...TAREFAS.feitas].find((x) => x.id === id);
  if (!t) return;
  modal('Tarefa', `
    <div><label>O que é</label><input id="edTfTexto" value="${esc(t.texto)}"></div>
    <div class="grid g2" style="margin-top:10px">
      <div><label>Dia</label><input id="edTfData" type="date" value="${esc(t.data || '')}"></div>
      <div><label>Hora</label><input id="edTfHora" type="time" value="${esc(t.hora || '')}"></div>
    </div>
    <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
      <button class="btn ghost mini" onclick="$('#edTfData').value='${hojeISO()}'">Hoje</button>
      <button class="btn ghost mini" onclick="$('#edTfData').value='${addDiasISO(hojeISO(), 1)}'">Amanhã</button>
      <button class="btn ghost mini" onclick="$('#edTfData').value='${addDiasISO(hojeISO(), 7)}'">Semana que vem</button>
      <button class="btn ghost mini" onclick="$('#edTfData').value='';$('#edTfHora').value=''">Sem data</button>
    </div>`, `
    <button class="btn perigo" onclick="fecharModal(true);excluirTarefa(${id})">Excluir</button>
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
    <button class="btn ouro" id="edTfSalvar">Salvar</button>`);
  const liberar = travarSeMexer(AVISO_SAIR('a tarefa'));
  $('#edTfSalvar').onclick = async () => {
    const texto = $('#edTfTexto').value.trim();
    if (!texto) return toast('A tarefa precisa de um texto.');
    await api('/tarefas/' + id, { method: 'PUT', body: {
      texto, data: $('#edTfData').value || null, hora: $('#edTfHora').value || null } });
    liberar(); fecharModal(true); carregarTarefas();
  };
}

/* ==========================================================
   CONVERSORES — fuso, peso, altura e dólar numa tela só
   ========================================================== */
const FUSOS_COMUNS = [
  ['America/Sao_Paulo', 'Brasília / São Paulo'], ['America/Manaus', 'Manaus'],
  ['America/Rio_Branco', 'Rio Branco'], ['America/New_York', 'Nova York / Miami (leste EUA)'],
  ['America/Chicago', 'Chicago / Texas (centro EUA)'], ['America/Denver', 'Denver (montanha)'],
  ['America/Phoenix', 'Phoenix (sem horário de verão)'], ['America/Los_Angeles', 'Los Angeles (oeste EUA)'],
  ['America/Anchorage', 'Anchorage'], ['Pacific/Honolulu', 'Honolulu'],
  ['America/Toronto', 'Toronto / Montreal'], ['America/Vancouver', 'Vancouver'],
  ['America/Bogota', 'Bogotá'], ['America/Mexico_City', 'Cidade do México'],
  ['America/Argentina/Buenos_Aires', 'Buenos Aires'], ['Europe/Lisbon', 'Lisboa / Porto'],
  ['Europe/London', 'Londres'], ['Europe/Madrid', 'Madri / Barcelona'],
  ['Europe/Paris', 'Paris'], ['Europe/Berlin', 'Berlim'], ['Europe/Rome', 'Roma'],
  ['Europe/Zurich', 'Zurique'], ['Europe/Luxembourg', 'Luxemburgo'], ['Europe/Prague', 'Praga'],
  ['Europe/Dublin', 'Dublin'], ['Asia/Dubai', 'Dubai'], ['Asia/Tokyo', 'Tóquio'],
  ['Australia/Sydney', 'Sydney'],
];

function partesNoFuso(d, fuso) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' });
  const o = {};
  f.formatToParts(d).forEach((p) => { o[p.type] = p.value; });
  return o;
}
// diferença real entre dois fusos no instante dado (respeita horário de verão)
function difHoras(fusoA, fusoB, quando) {
  const iso = (f) => {
    const p = partesNoFuso(quando, f);
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour === 24 ? 0 : +p.hour, +p.minute);
  };
  return (iso(fusoB) - iso(fusoA)) / 3600000;
}
const DIA_SEMANA = { Mon: 'seg', Tue: 'ter', Wed: 'qua', Thu: 'qui', Fri: 'sex', Sat: 'sáb', Sun: 'dom' };
const nomeFuso = (f) => (FUSOS_COMUNS.find(([k]) => k === f) || [, String(f || '').split('/').pop().replace(/_/g, ' ')])[1];

async function telaConversores() {
  if (!CACHE.pacientes) CACHE.pacientes = (await api('/pacientes')).pacientes;
  const meu = (CACHE.settings && CACHE.settings.fuso) || 'America/Sao_Paulo';
  const comPaciente = CACHE.pacientes.filter((p) => p.fuso || p.cidade);

  $('#tela').innerHTML = `
    <div class="topo"><div><h1>Conversores</h1>
      <p>Fuso, peso, altura e dólar — o que muda de país para país</p></div></div>

    <div class="grid g2">
      <div class="card">
        <h3>Horário em outro fuso</h3>
        <p style="font-size:13px;color:var(--txt-2);margin:6px 0 12px">
          Escolha o paciente ou o fuso e veja que horas são lá quando for aqui.</p>
        <div class="grid g2">
          <div><label>Paciente</label><select id="fzPac">
            <option value="">— escolher fuso à mão —</option>
            ${comPaciente.map((p) => `<option value="${esc(p.fuso || '')}" data-cid="${esc(p.cidade || '')}">
              ${p.cod ? esc(p.cod) + ' · ' : ''}${esc(p.apelido || p.nome)}${p.cidade ? ' — ' + esc(p.cidade) : ''}</option>`).join('')}
          </select></div>
          <div><label>Fuso do paciente</label><select id="fzDestino">
            ${FUSOS_COMUNS.map(([f, r]) => `<option value="${f}">${esc(r)}</option>`).join('')}
          </select></div>
          <div><label>Aqui (${esc(nomeFuso(meu))})</label>
            <input id="fzHora" type="datetime-local"></div>
          <div><label>Lá</label><div class="kpi" style="padding:9px 12px">
            <b id="fzSaida" style="font-size:21px">—</b>
            <small id="fzSaidaSub" style="color:var(--txt-2)"></small></div></div>
        </div>
        <button class="btn ghost mini" style="margin-top:10px" id="fzAgora">Usar agora</button>
      </div>

      <div class="card">
        <h3>Relógio dos países que ele atende</h3>
        <p style="font-size:13px;color:var(--txt-2);margin:6px 0 12px">
          Antes de mandar mensagem, olhe aqui se não é madrugada do outro lado.</p>
        <div id="fzRelogios" class="viz-barras relogios"></div>
      </div>

      <div class="card">
        <h3>Peso</h3>
        <div class="grid g2" style="margin-top:10px">${campoPeso('cvKg', 'cvLb', null)}</div>
        <p style="font-size:12.5px;color:var(--txt-2);margin:10px 0 0">1 kg = 2,20462 lb · 1 lb = 0,45359 kg</p>
      </div>

      <div class="card">
        <h3>Altura</h3>
        <div class="grid g2" style="margin-top:10px">${campoAltura('cvCm', 'cvPes', 'cvPol', null)}</div>
        <p style="font-size:12.5px;color:var(--txt-2);margin:10px 0 0">1 pol = 2,54 cm · 1 pé = 30,48 cm</p>
      </div>

      <div class="card">
        <h3>Volume</h3>
        <div class="grid g2" style="margin-top:10px">
          <div><label>Litros</label><input id="cvL" type="number" step="0.01"></div>
          <div><label>Onças líquidas (fl oz)</label><input id="cvOz" type="number" step="0.01"></div>
          <div><label>Mililitros</label><input id="cvMl" type="number" step="1"></div>
          <div><label>Copos americanos (cup)</label><input id="cvCup" type="number" step="0.01"></div>
        </div>
        <p style="font-size:12.5px;color:var(--txt-2);margin:10px 0 0">
          Padrão dos EUA: 1 fl oz = 29,5735 ml · 1 cup = 8 fl oz = 236,588 ml</p>
      </div>

      <div class="card" style="grid-column:1/-1">
        <h3>Moeda <button class="btn ghost mini" id="cvAtualizar"
          style="float:right;margin-top:-2px">Atualizar cotação</button></h3>
        <p style="font-size:13px;color:var(--txt-2);margin:6px 0 12px" id="cvCotacaoNota">Buscando a cotação de agora…</p>
        <div class="grid g2">
          <div><label>Moeda</label><select id="cvMoeda">
            ${['USD', 'EUR', 'GBP', 'CAD', 'CHF', 'AUD', 'ARS', 'JPY'].map((m) => `<option value="${m}">${m}</option>`).join('')}</select></div>
          <div><label>Cotação (R$)</label><input id="cvTaxa" type="number" step="0.0001"></div>
          <div><label>Valor em <span id="cvRotEstr">USD</span></label><input id="cvEstr" type="number" step="0.01"></div>
          <div><label>Valor em BRL</label><input id="cvBrl" type="number" step="0.01"></div>
        </div>
      </div>
    </div>`;

  const agora = () => {
    const d = new Date();
    const p = partesNoFuso(d, meu);
    return `${p.year}-${p.month}-${p.day}T${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
  };
  $('#fzHora').value = agora();
  $('#fzAgora').onclick = () => { $('#fzHora').value = agora(); converterFuso(meu); };
  $('#fzPac').onchange = () => {
    const v = $('#fzPac').value;
    if (v) {
      if (![...$('#fzDestino').options].some((o) => o.value === v)) {
        $('#fzDestino').insertAdjacentHTML('afterbegin', `<option value="${esc(v)}">${esc(v)}</option>`);
      }
      $('#fzDestino').value = v;
    }
    converterFuso(meu);
  };
  $('#fzDestino').onchange = () => converterFuso(meu);
  $('#fzHora').oninput = () => converterFuso(meu);
  converterFuso(meu);
  pintarRelogios(meu);
  setInterval(() => { if (TELA === 'conversores') pintarRelogios(meu); }, 30000);

  ligarPeso('cvKg', 'cvLb');
  ligarAltura('cvCm', 'cvPes', 'cvPol');
  ligarVolume();
  ligarMoeda();
}

function converterFuso(meu) {
  const destino = $('#fzDestino').value;
  const v = $('#fzHora').value;
  if (!v || !destino) return;
  // monta o instante real: o que ele digitou é horário DELE
  const [data, hora] = v.split('T');
  const [a, m, d] = data.split('-').map(Number);
  const [hh, mm] = hora.split(':').map(Number);
  let palpite = Date.UTC(a, m - 1, d, hh, mm);
  for (let i = 0; i < 3; i++) {
    const p = partesNoFuso(new Date(palpite), meu);
    const obtido = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour === 24 ? 0 : +p.hour, +p.minute);
    palpite += Date.UTC(a, m - 1, d, hh, mm) - obtido;
  }
  const quando = new Date(palpite);
  const p = partesNoFuso(quando, destino);
  const dif = difHoras(meu, destino, quando);
  const mesmoDia = `${p.year}-${p.month}-${p.day}` === data;
  $('#fzSaida').textContent = `${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
  $('#fzSaidaSub').textContent =
    `${DIA_SEMANA[p.weekday] || p.weekday} ${p.day}/${p.month}${mesmoDia ? '' : ' (outro dia)'} · ` +
    (dif === 0 ? 'mesmo horário' : `${dif > 0 ? '+' : ''}${dif}h em relação a você`);
}

function pintarRelogios(meu) {
  const alvo = $('#fzRelogios');
  if (!alvo) return;
  const agora = new Date();
  const lista = ['America/Sao_Paulo', 'America/New_York', 'America/Chicago', 'America/Denver',
    'America/Los_Angeles', 'Europe/Lisbon', 'Europe/London', 'Europe/Prague'];
  alvo.innerHTML = lista.map((f) => {
    const p = partesNoFuso(agora, f);
    const h = Number(p.hour === '24' ? 0 : p.hour);
    const dormindo = h < 8 || h >= 21;
    const rotulo = (FUSOS_COMUNS.find(([k]) => k === f) || [, f])[1];
    return `<div class="viz-linha">
      <span class="viz-rot">${esc(rotulo)}${f === meu ? ' <b>(você)</b>' : ''}</span>
      <span class="viz-trilho"><i style="width:${(h / 24) * 100}%;background:${dormindo ? '#8FA3B8' : '#1E4062'}"></i></span>
      <b class="viz-val" style="color:${dormindo ? 'var(--alerta)' : 'var(--txt)'}">
        ${p.hour === '24' ? '00' : p.hour}:${p.minute}${dormindo ? ' 🌙' : ''}</b>
    </div>`;
  }).join('');
}

/* Volume: ele monta dieta para paciente nos EUA, que mede água e líquidos em
   fl oz e cup. Qualquer campo preenche os outros três. */
const ML_POR_OZ = 29.5735295625;
const ML_POR_CUP = ML_POR_OZ * 8;

function ligarVolume() {
  const l = $('#cvL'), oz = $('#cvOz'), ml = $('#cvMl'), cup = $('#cvCup');
  if (!l) return;
  const limpar = () => { [l, oz, ml, cup].forEach((c) => { c.value = ''; }); };
  const daMl = (v, menos) => {
    if (!(v > 0)) return limpar();
    const n = (c, x, casas) => { if (c !== menos) c.value = Number(x.toFixed(casas)); };
    n(ml, v, 0); n(l, v / 1000, 3); n(oz, v / ML_POR_OZ, 2); n(cup, v / ML_POR_CUP, 2);
  };
  l.oninput = () => daMl(Number(l.value) * 1000, l);
  ml.oninput = () => daMl(Number(ml.value), ml);
  oz.oninput = () => daMl(Number(oz.value) * ML_POR_OZ, oz);
  cup.oninput = () => daMl(Number(cup.value) * ML_POR_CUP, cup);
}

let CV_RELOGIO = null;

async function ligarMoeda() {
  const taxa = $('#cvTaxa'), estr = $('#cvEstr'), brl = $('#cvBrl'), moeda = $('#cvMoeda');
  // sem taxa, limpar o lado convertido é mais honesto que deixar um número
  // que não corresponde a nada
  const estrangeiraSemTaxa = () => { brl.value = ''; };

  const buscar = async (porBotao) => {
    $('#cvRotEstr').textContent = moeda.value;
    if (porBotao) $('#cvCotacaoNota').textContent = 'Buscando…';
    let r;
    try { r = await api(`/cotacao?moeda=${moeda.value}&vivo=1`); }
    catch { r = null; }

    // taxa 0 não é cotação, é falta de cotação: campo vazio e aviso claro,
    // nunca "R$ 0,0000", que faria qualquer conversão dar zero
    if (!r || !(Number(r.taxa) > 0)) {
      taxa.value = '';
      estrangeiraSemTaxa();
      $('#cvCotacaoNota').innerHTML =
        `<b style="color:var(--erro)">Não consegui a cotação de ${moeda.value} agora.</b>
         Digite a taxa à mão aqui ao lado que a conversão volta a funcionar.`;
      return;
    }

    taxa.value = Number(r.taxa).toFixed(4);
    const emBR = Number(r.taxa).toLocaleString('pt-BR',
      { minimumFractionDigits: 4, maximumFractionDigits: 4 });
    const fonte = r.fonte ? ` · fonte: ${esc(r.fonte)}` : '';
    /* De quando é a cotação importa: ele fecha preço em cima disso. O Banco
       Central publica em dia útil, então num sábado o número mais recente é o
       de sexta — dizer "de agora" ali seria mentira. */
    const deHoje = r.dia === hojeISO();
    const quando = deHoje
      ? `cotação de hoje${r.hora ? `, das ${r.hora}` : ''}`
      : `cotação de ${dataBR(r.dia)}${r.hora ? `, das ${r.hora}` : ''} — a mais recente publicada`;
    $('#cvCotacaoNota').innerHTML = r.ao_vivo
      ? `<b>1 ${moeda.value} = R$ ${emBR}</b> · ${quando}${fonte}. Dá para corrigir à mão.`
      : `<b>1 ${moeda.value} = R$ ${emBR}</b> · ${r.dia ? `última conhecida, de ${dataBR(r.dia)}` : 'guardada no sistema'} —
         não consegui falar com nenhuma fonte agora${fonte}. Dá para corrigir à mão.`;
    daEstrangeira();
  };

  const daEstrangeira = () => {
    const t = Number(taxa.value) || 0;
    if (estr.value !== '' && t) brl.value = (Number(estr.value) * t).toFixed(2);
  };
  const daBrl = () => {
    const t = Number(taxa.value) || 0;
    if (brl.value !== '' && t) estr.value = (Number(brl.value) / t).toFixed(2);
  };
  estr.oninput = daEstrangeira;
  brl.oninput = daBrl;
  taxa.oninput = daEstrangeira;
  moeda.onchange = () => buscar();
  $('#cvAtualizar').onclick = () => buscar(true);
  // deixar a tela aberta a manhã inteira não pode congelar a cotação
  clearInterval(CV_RELOGIO);
  CV_RELOGIO = setInterval(() => {
    if ($('#cvTaxa')) buscar(); else clearInterval(CV_RELOGIO);
  }, 300000);
  await buscar();
}

/* ==========================================================
   INBODY — a planilha de medições e a tela de apresentação
   A entrada é a mesma planilha que ele preenche hoje; os cinco
   gráficos saem dela. A apresentação abre por cima de tudo,
   porque é o que ele vira para o paciente no atendimento.
   ========================================================== */
const INBODY_METRICAS = [
  { campo: 'peso', rot: 'Peso', unidade: 'kg', bom: 'baixo', cfg: 'inbody_texto_peso',
    titulo: 'Peso' },
  { campo: 'massa_muscular', rot: 'Massa Muscular Esquelética', unidade: 'kg', bom: 'alto',
    cfg: 'inbody_texto_musculo', titulo: 'Massa Muscular Esquelética' },
  { campo: 'gordura_kg', rot: 'Massa de Gordura Corporal', unidade: 'kg', bom: 'baixo',
    cfg: 'inbody_texto_gordura', titulo: 'Massa de Gordura Corporal' },
  { campo: 'gordura_pct', rot: '% de Gordura Corporal', unidade: '%', bom: 'baixo',
    cfg: 'inbody_texto_percentual', titulo: '% de Gordura Corporal' },
  { campo: 'gordura_visceral', rot: 'Nível de Gordura Visceral', unidade: '', bom: 'baixo',
    cfg: 'inbody_texto_visceral', titulo: 'Nível de Gordura Visceral' },
];
const INBODY_MAX = 12;
const nnum = (v) => (v == null || v === '' ? null : Number(v));
const fmtNum = (v, casas = 1) => (v == null ? '—'
  : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: casas }));
const dataCurta = (d) => String(d || '').slice(0, 10).split('-').reverse().slice(0, 2).join('.');

let INBODY = null;

async function carregarInbody(pacienteId) {
  INBODY = await api('/inbody?paciente_id=' + pacienteId);
  return INBODY;
}

function blocoInbody(pacienteId, p) {
  const ligado = p.inbody_ativo === 1;
  if (!ligado) {
    return `
      <div class="card" style="text-align:center;padding:34px 20px">
        <h3 style="margin-bottom:6px">InBody desligado para este paciente</h3>
        <p style="font-size:13.5px;color:var(--txt-2);max-width:460px;margin:0 auto 18px">
          Ligue para registrar as medições da balança (peso, massa muscular, gordura e
          gordura visceral) e abrir a tela de evolução que você mostra no atendimento.</p>
        <button class="btn ouro" onclick="ligarInbody(${pacienteId})">Ativar o InBody</button>
      </div>`;
  }
  return `<div id="inbodyArea"><p class="vazio">Carregando medições…</p></div>`;
}

async function ligarInbody(pacienteId) {
  await api('/inbody/config', { method: 'PUT', body: { paciente_id: pacienteId, inbody_ativo: 1 } });
  toast('InBody ativado');
  abrirPaciente(pacienteId, 'inbody');
}

async function pintarInbody(pacienteId) {
  const alvo = $('#inbodyArea');
  if (!alvo) return;
  const d = await carregarInbody(pacienteId);
  const m = d.medicoes;
  const cab = d.cabecalho;

  const linha = (x) => `
    <tr>
      <td><b>${dataBR(x.data)}</b>${x.hora ? `<small style="color:var(--txt-2)"> ${esc(x.hora)}</small>` : ''}
        ${x.obs ? `<br><small style="color:var(--txt-2)">${esc(x.obs)}</small>` : ''}</td>
      <td>${fmtNum(x.peso)}</td>
      <td>${fmtNum(x.massa_muscular)}</td>
      <td>${fmtNum(x.gordura_kg)}</td>
      <td>${fmtNum(x.gordura_pct)}</td>
      <td>${fmtNum(x.gordura_visceral, 0)}</td>
      <td style="white-space:nowrap;text-align:right">
        <button class="btn mini ghost" onclick="formMedicao(${pacienteId},${x.id})">Editar</button>
        <button class="btn mini perigo" onclick="excluirMedicao(${pacienteId},${x.id})">×</button></td>
    </tr>`;

  alvo.innerHTML = `
    <div class="card" style="margin-bottom:12px">
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
        <h3 style="margin:0;flex:1">Entrada de dados <span class="tag">${m.length}/${INBODY_MAX}</span></h3>
        <button class="btn ghost mini" onclick="configInbody(${pacienteId})">Cabeçalho</button>
        <button class="btn mini" onclick="formMedicao(${pacienteId})"
          ${m.length >= INBODY_MAX ? 'disabled title="Chegou nas 12 consultas"' : ''}>+ Medição</button>
        <button class="btn ouro mini" onclick="apresentarInbody(${pacienteId})"
          ${!m.length ? 'disabled title="Sem medição não há o que mostrar"' : ''}>▶ Apresentar</button>
      </div>
      <div class="inbody-cab">
        ${[['ID e Nome', cab.id_nome], ['Altura', cab.altura_cm ? cab.altura_cm + ' cm' : '—'],
           ['Idade', idadePor(cab.nascimento) ? idadePor(cab.nascimento) + ' anos' : '—'],
           ['Sexo', cab.sexo === 'M' ? 'M' : cab.sexo === 'F' ? 'F' : '—'],
           ['Peso Inicial', cab.peso_inicial ? fmtNum(cab.peso_inicial) + ' kg' : '—'],
           ['Data Inicial', cab.data_inicial ? dataBR(cab.data_inicial) : '—'],
           ['Plano', cab.plano || '—'], ['Modelo', cab.modelo]]
          .map(([k, v]) => `<div><label>${k}</label><div>${esc(v)}</div></div>`).join('')}
      </div>
      ${!m.length ? '<p class="vazio" style="margin-top:14px">Nenhuma medição registrada ainda.</p>' : `
      <div style="overflow:auto;margin-top:14px">
        <table><thead><tr>
          <th>Data</th><th>Peso</th><th>Músculo</th><th>Gordura</th>
          <th>% Gord.</th><th>Visceral</th><th></th>
        </tr></thead><tbody>${m.map(linha).join('')}</tbody></table>
      </div>`}
    </div>
    ${m.length >= 2 ? `<div class="card">
      <h3>Variação desde a primeira medição</h3>
      <div class="viz-barras" style="margin-top:10px">
        ${INBODY_METRICAS.map((me) => {
          const vals = m.map((x) => nnum(x[me.campo])).filter((v) => v != null);
          if (vals.length < 2) return '';
          const dif = vals[vals.length - 1] - vals[0];
          const melhorou = me.bom === 'alto' ? dif > 0 : dif < 0;
          return `<div class="viz-linha">
            <span class="viz-rot">${esc(me.rot)}</span>
            <span class="viz-trilho"><i style="width:${Math.min(100, Math.abs(dif / vals[0]) * 400)}%;
              background:${dif === 0 ? '#8FA3B8' : melhorou ? '#117A5B' : '#A32015'}"></i></span>
            <b class="viz-val" style="color:${dif === 0 ? 'var(--txt-2)' : melhorou ? '#117A5B' : '#A32015'}">
              ${dif > 0 ? '▲ ' : dif < 0 ? '▼ ' : ''}${fmtNum(Math.abs(dif))} ${esc(me.unidade)}</b>
          </div>`;
        }).join('')}
      </div></div>` : ''}`;
}

function formMedicao(pacienteId, id) {
  const x = id ? (INBODY.medicoes.find((v) => v.id === id) || {}) : {};
  modal(id ? 'Editar medição' : 'Nova medição', `
    <div class="grid g2">
      <div><label>Data *</label><input id="ibData" type="date" value="${esc(x.data || hojeISO())}"></div>
      <div><label>Hora</label><input id="ibHora" type="time" value="${esc(x.hora || '')}"></div>
      <div><label>Peso (kg)</label><input id="ibPeso" type="number" step="0.1" value="${x.peso ?? ''}"></div>
      <div><label>Massa muscular (kg)</label><input id="ibMM" type="number" step="0.1" value="${x.massa_muscular ?? ''}"></div>
      <div><label>Gordura (kg)</label><input id="ibGK" type="number" step="0.1" value="${x.gordura_kg ?? ''}"></div>
      <div><label>% de gordura</label><input id="ibGP" type="number" step="0.1" value="${x.gordura_pct ?? ''}"></div>
      <div><label>Gordura visceral</label><input id="ibGV" type="number" step="1" value="${x.gordura_visceral ?? ''}"></div>
      <div><label>Observação</label><input id="ibObs" placeholder="ex.: Calça Jeans*" value="${esc(x.obs || '')}"></div>
    </div>
    <p style="font-size:12.5px;color:var(--txt-2);margin:12px 0 0">
      Campo em branco fica em branco no gráfico — não vira zero.</p>`, `
    <button class="btn ghost" onclick="if(fecharModal())abrirPaciente(${pacienteId})">Cancelar</button>
    <button class="btn ouro" id="ibSalvar">Salvar</button>`);

  const liberar = travarSeMexer(AVISO_SAIR('a medição'));
  $('#ibSalvar').onclick = async () => {
    const body = { paciente_id: pacienteId, data: $('#ibData').value, hora: $('#ibHora').value,
      peso: $('#ibPeso').value, massa_muscular: $('#ibMM').value, gordura_kg: $('#ibGK').value,
      gordura_pct: $('#ibGP').value, gordura_visceral: $('#ibGV').value, obs: $('#ibObs').value };
    if (!body.data) return toast('Informe a data.');
    try {
      if (id) await api('/inbody/' + id, { method: 'PUT', body });
      else await api('/inbody', { method: 'POST', body });
      liberar(); toast('Medição salva'); abrirPaciente(pacienteId, 'inbody');
    } catch (e) { toast(e.message); }
  };
}

async function excluirMedicao(pacienteId, id) {
  if (!confirm('Excluir esta medição?')) return;
  await api('/inbody/' + id, { method: 'DELETE' });
  toast('Medição excluída'); abrirPaciente(pacienteId, 'inbody');
}

function configInbody(pacienteId) {
  const p = INBODY.paciente, cfg = INBODY.config;
  modal('Cabeçalho do InBody', `
    <div class="grid g2">
      <div><label>Plano (como aparece na tela)</label>
        <input id="ibPlano" placeholder="ex.: Anual L." value="${esc(p.inbody_plano || '')}"></div>
      <div><label>Modelo do aparelho</label>
        <input id="ibModelo" placeholder="${esc(cfg.inbody_modelo || 'H30')}" value="${esc(p.inbody_modelo || '')}"></div>
    </div>
    <p style="font-size:12.5px;color:var(--txt-2);margin:12px 0 0">
      Em branco, o plano vem do contrato ativo e o modelo vem de Configurações.</p>`, `
    <button class="btn perigo" id="ibDesligar">Desligar o InBody</button>
    <button class="btn ghost" onclick="if(fecharModal())abrirPaciente(${pacienteId})">Cancelar</button>
    <button class="btn ouro" id="ibSalvarCab">Salvar</button>`);
  $('#ibSalvarCab').onclick = async () => {
    await api('/inbody/config', { method: 'PUT', body: { paciente_id: pacienteId,
      inbody_ativo: 1, inbody_plano: $('#ibPlano').value, inbody_modelo: $('#ibModelo').value } });
    toast('Cabeçalho salvo'); abrirPaciente(pacienteId, 'inbody');
  };
  $('#ibDesligar').onclick = async () => {
    if (!confirm('Desligar o InBody deste paciente? As medições continuam guardadas.')) return;
    await api('/inbody/config', { method: 'PUT', body: { paciente_id: pacienteId, inbody_ativo: 0 } });
    toast('InBody desligado'); abrirPaciente(pacienteId, 'inbody');
  };
}

/* ---------- a tela que ele vira para o paciente ---------- */
function serieSvg(pontos, largura, altura) {
  const vals = pontos.map((p) => p.v).filter((v) => v != null);
  if (vals.length < 1) return null;
  const min = Math.min(...vals), max = Math.max(...vals);
  // folga em cima e embaixo para a linha não encostar na borda
  const folga = (max - min) || Math.max(Math.abs(max) * 0.1, 1);
  const lo = min - folga * 0.35, hi = max + folga * 0.35;
  const px = (i) => pontos.length === 1 ? largura / 2
    : (i / (pontos.length - 1)) * (largura - 2) + 1;
  const py = (v) => altura - ((v - lo) / (hi - lo)) * altura;
  const comValor = pontos.map((p, i) => ({ ...p, i })).filter((p) => p.v != null);
  const d = comValor.map((p, k) => `${k ? 'L' : 'M'}${px(p.i).toFixed(1)},${py(p.v).toFixed(1)}`).join(' ');
  return { d, pontos: comValor.map((p) => ({ x: px(p.i), y: py(p.v), v: p.v, data: p.data })),
    min, max, lo, hi };
}

function cartaoInbody(me, medicoes, cfg, indice) {
  const L = 760, A = 128;
  const pontos = medicoes.map((m) => ({ v: nnum(m[me.campo]), data: m.data }));
  const s = serieSvg(pontos, L, A);
  const vals = pontos.map((p) => p.v).filter((v) => v != null);
  const primeiro = vals[0], ultimo = vals[vals.length - 1];
  const dif = (primeiro != null && ultimo != null && vals.length > 1) ? ultimo - primeiro : null;
  const melhorou = dif == null ? null : (me.bom === 'alto' ? dif > 0 : dif < 0);
  const cor = dif == null || dif === 0 ? '#5A6B7D' : melhorou ? '#117A5B' : '#A32015';
  const seta = dif == null || dif === 0 ? '' : dif > 0 ? '▲' : '▼';

  const grade = [0, 0.25, 0.5, 0.75, 1].map((f) =>
    `<line x1="0" y1="${(f * A).toFixed(1)}" x2="${L}" y2="${(f * A).toFixed(1)}"
       stroke="#E2E7EE" stroke-width="1"/>`).join('');

  return `
    <section class="ib-linha" style="--atraso:${indice * 0.14}s">
      <div class="ib-rot">
        <h3>${esc(me.titulo)}${me.unidade ? ` <span>(${esc(me.unidade)})</span>` : ''}</h3>
        <div class="ib-agora">${fmtNum(ultimo)}<i>${esc(me.unidade)}</i></div>
        ${dif == null ? '' : `<div class="ib-delta" style="color:${cor}">
          ${seta} ${fmtNum(Math.abs(dif))} ${esc(me.unidade)}
          <small>${dif === 0 ? 'sem mudança' : melhorou ? 'melhorou' : 'piorou'} desde o início</small></div>`}
      </div>
      <div class="ib-grafico">
        <svg viewBox="0 0 ${L} ${A}" preserveAspectRatio="none" role="img"
             aria-label="${esc(me.titulo)}: de ${fmtNum(primeiro)} a ${fmtNum(ultimo)} ${esc(me.unidade)}">
          ${grade}
          ${!s ? '' : `
            <path class="ib-traco" d="${s.d}" fill="none" stroke="#1E4062" stroke-width="2.5"
                  stroke-linecap="round" stroke-linejoin="round"/>
            ${s.pontos.map((p, k) => `
              <circle class="ib-ponto" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}"
                r="${k === s.pontos.length - 1 ? 7 : 5}"
                fill="${k === s.pontos.length - 1 ? '#C9A227' : '#1E4062'}"
                stroke="#fff" stroke-width="2.5" style="--n:${k}">
                <title>${dataBR(p.data)}: ${fmtNum(p.v)} ${esc(me.unidade)}</title></circle>`).join('')}
            <text class="ib-valor" x="${Math.min(L - 4, s.pontos[s.pontos.length - 1].x + 12).toFixed(1)}"
              y="${Math.max(14, s.pontos[s.pontos.length - 1].y - 12).toFixed(1)}"
              text-anchor="${s.pontos[s.pontos.length - 1].x > L - 90 ? 'end' : 'start'}"
              fill="#12202F" font-size="17" font-weight="700">${fmtNum(ultimo)}</text>
            <text class="ib-valor" x="${Math.max(4, s.pontos[0].x - 6).toFixed(1)}"
              y="${Math.max(14, s.pontos[0].y - 12).toFixed(1)}"
              fill="#5A6B7D" font-size="14">${fmtNum(primeiro)}</text>`}
        </svg>
      </div>
      <div class="ib-texto">
        <b>${esc(me.titulo)}:</b>
        <p>${esc(cfg[me.cfg] || '')}</p>
      </div>
    </section>`;
}

async function apresentarInbody(pacienteId) {
  const d = INBODY && INBODY.paciente && INBODY.paciente.id === pacienteId
    ? INBODY : await carregarInbody(pacienteId);
  const m = d.medicoes.slice(-INBODY_MAX);
  if (!m.length) return toast('Nenhuma medição para mostrar.');
  const cab = d.cabecalho, cfg = d.config;
  const idade = idadePor(cab.nascimento);

  const tela = document.createElement('div');
  tela.id = 'inbodyShow';
  tela.className = 'ib-show';
  tela.innerHTML = `
    <button class="ib-imprimir" onclick="imprimirInbody()"
            title="Imprimir ou salvar em PDF">Salvar em PDF</button>
    <button class="ib-sair" onclick="fecharApresentacao()" title="Fechar (Esc)">✕</button>
    <div class="ib-pagina">
      <header class="ib-topo">
        <div class="ib-marca"><img src="/img/logo.png" alt="" width="20" height="38">
          <span>LUCA<i>|</i>TERNES</span></div>
        <div class="ib-selo">InBody</div>
      </header>
      <div class="ib-faixa"></div>

      <div class="ib-cab">
        ${[['ID e Nome', cab.id_nome], ['Altura', cab.altura_cm ? cab.altura_cm + ' cm' : '—'],
           ['Idade', idade ? idade + ' anos' : '—'],
           ['Sexo', cab.sexo === 'M' ? 'M' : cab.sexo === 'F' ? 'F' : '—'],
           ['Peso Inicial', cab.peso_inicial ? fmtNum(cab.peso_inicial) + ' kg' : '—'],
           ['Data Inicial', cab.data_inicial ? dataBR(cab.data_inicial) : '—'],
           ['Plano', cab.plano || '—'], ['Última', cab.data_ultima ? dataBR(cab.data_ultima) : '—']]
          .map(([k, v]) => `<div><label>${esc(k)}</label><b>${esc(v)}</b></div>`).join('')}
      </div>

      <div class="ib-corpo">
        ${INBODY_METRICAS.map((me, i) => cartaoInbody(me, m, cfg, i)).join('')}
        <div class="ib-datas" style="--atraso:${INBODY_METRICAS.length * 0.14}s">
          <div class="ib-rot"></div>
          <div class="ib-grafico ib-eixo">
            ${m.map((x, i) => `<span style="left:${
              m.length === 1 ? 50 : (i / (m.length - 1)) * 100}%">${dataCurta(x.data)}</span>`).join('')}
          </div>
          <div class="ib-texto"></div>
        </div>
      </div>

      <footer class="ib-rodape">${esc(cfg.inbody_rodape || '')} ${
        cab.modelo ? '- InBody ' + esc(cab.modelo) : ''}</footer>
    </div>`;
  document.body.appendChild(tela);
  document.body.classList.add('apresentando');
  requestAnimationFrame(() => tela.classList.add('entrou'));
  document.addEventListener('keydown', teclaApresentacao);
}

/* Imprimir é o jeito de virar PDF sem servidor: no diálogo ele escolhe
   "Salvar como PDF". A folha vai deitada e sem animação, pelo CSS de print. */
function imprimirInbody() {
  const t = $('#inbodyShow');
  if (!t) return;
  t.classList.add('entrou');     // garante a folha no lugar antes de medir
  setTimeout(() => window.print(), 80);
}

function teclaApresentacao(ev) {
  if (ev.key === 'Escape') fecharApresentacao();
}
function fecharApresentacao() {
  const t = $('#inbodyShow');
  if (!t) return;
  document.removeEventListener('keydown', teclaApresentacao);
  t.classList.remove('entrou');
  document.body.classList.remove('apresentando');
  setTimeout(() => t.remove(), 260);
}

/* ==========================================================
   CONFIGURAÇÕES — objetivos, perguntas do formulário e InBody
   ========================================================== */
const IDIOMAS_FORM = [['pt', '🇧🇷', 'Português'], ['en', '🇺🇸', 'English'], ['es', '🇪🇸', 'Español']];
let IDIOMA_EDITOR = 'pt';

/* ---------- objetivos ---------- */
async function telaObjetivos() {
  const lista = await carregarObjetivos(true);
  modal('Objetivos', `
    <p style="font-size:13.5px;color:var(--txt-2);margin:0 0 14px">
      Essa lista aparece no cadastro do paciente, na ficha de consulta, no filtro
      de pacientes e no formulário público. Renomear aqui renomeia nas fichas também.</p>
    <table><thead><tr><th>Objetivo</th><th>English</th><th>Español</th><th>Na lista</th><th></th></tr></thead>
      <tbody id="objCorpo">
      ${lista.map((o) => `<tr data-id="${o.id}">
        <td><input class="oNome" value="${esc(o.nome)}"></td>
        <td><input class="oEn" value="${esc(o.nome_en || '')}"></td>
        <td><input class="oEs" value="${esc(o.nome_es || '')}"></td>
        <td style="text-align:center"><input type="checkbox" class="oAtivo" style="width:auto"${o.ativo ? ' checked' : ''}></td>
        <td><button class="btn mini perigo" onclick="excluirObjetivo(${o.id})">×</button></td>
      </tr>`).join('')}
      </tbody></table>
    <div class="grid g2" style="margin-top:14px;align-items:end">
      <div><label>Novo objetivo</label><input id="objNovo" placeholder="ex.: Performance esportiva"></div>
      <div style="display:flex;gap:8px">
        <input id="objNovoEn" placeholder="English"><input id="objNovoEs" placeholder="Español">
        <button class="btn" id="objAdd" style="flex:none">Adicionar</button></div>
    </div>`, `
    <button class="btn ghost" onclick="fecharModal()">Fechar</button>
    <button class="btn ouro" id="objSalvar">Salvar alterações</button>`);

  $('#objAdd').onclick = async () => {
    const nome = $('#objNovo').value.trim();
    if (!nome) return toast('Escreva o nome do objetivo.');
    try {
      await api('/objetivos', { method: 'POST', body: { nome,
        nome_en: $('#objNovoEn').value.trim(), nome_es: $('#objNovoEs').value.trim() } });
      toast('Objetivo criado'); telaObjetivos();
    } catch (e) { toast(e.message); }
  };
  $('#objSalvar').onclick = async () => {
    for (const tr of $$('#objCorpo tr')) {
      await api('/objetivos/' + tr.dataset.id, { method: 'PUT', body: {
        nome: $('.oNome', tr).value.trim(), nome_en: $('.oEn', tr).value.trim(),
        nome_es: $('.oEs', tr).value.trim(), ativo: $('.oAtivo', tr).checked ? 1 : 0 } });
    }
    await carregarObjetivos(true);
    fecharModal(); toast('Objetivos salvos');
  };
}

async function excluirObjetivo(id) {
  if (!confirm('Tirar este objetivo da lista?')) return;
  try {
    const r = await api('/objetivos/' + id, { method: 'DELETE' });
    toast(r.desativado
      ? `Está em uso por ${r.pacientes} paciente(s): foi desativado, não apagado.`
      : 'Objetivo removido');
    telaObjetivos();
  } catch (e) { toast(e.message); }
}

/* ---------- perguntas do formulário ---------- */
const TIPOS_CAMPO = [['texto', 'Texto curto'], ['longo', 'Texto longo'], ['email', 'E-mail'],
  ['tel', 'Telefone'], ['numero', 'Número'], ['data', 'Data'], ['hora', 'Hora'],
  ['radio', 'Escolha única (botões)'], ['select', 'Escolha única (lista)'],
  ['pais', 'País'], ['objetivo', 'Objetivo'], ['plano', 'Plano'],
  ['peso', 'Peso (kg e lb)'], ['altura', 'Altura (cm e pés)']];
const CHAVES_FIXAS = ['nome', 'email', 'telefone', 'pais'];
let FORM_DADOS = null;

async function telaPerguntas() {
  FORM_DADOS = await api('/form/campos');
  pintarPerguntas();
}

function pintarPerguntas() {
  const { blocos, campos } = FORM_DADOS;
  const i = IDIOMA_EDITOR;
  const comOpcoes = (c) => c.tipo === 'radio' || c.tipo === 'select';

  const linhaCampo = (c) => `
    <div class="card" style="margin-bottom:8px;padding:12px 14px" data-ord
         data-chave="${esc(c.chave)}">
      <div style="display:flex;gap:10px;align-items:center;margin-bottom:8px;flex-wrap:wrap">
        <span class="ord-pega" title="Arraste para mudar a ordem">⋮⋮</span>
        <span class="cod">${esc(c.chave)}</span>
        <select class="cTipo" style="width:auto;flex:none;font-size:12.5px;padding:5px 8px"
          ${CHAVES_FIXAS.includes(c.chave) ? 'disabled' : ''}>
          ${TIPOS_CAMPO.map(([k, r]) => `<option value="${k}"${c.tipo === k ? ' selected' : ''}>${r}</option>`).join('')}
        </select>
        <label style="display:flex;gap:5px;align-items:center;font-weight:500;font-size:12.5px;margin:0">
          <input type="checkbox" class="cObrig" style="width:auto"${c.obrigatorio ? ' checked' : ''}> obrigatória</label>
        <label style="display:flex;gap:5px;align-items:center;font-weight:500;font-size:12.5px;margin:0">
          <input type="checkbox" class="cAtivo" style="width:auto"${c.ativo ? ' checked' : ''}> no formulário</label>
        <span style="margin-left:auto;display:flex;gap:5px">
          ${CHAVES_FIXAS.includes(c.chave) ? ''
            : `<button class="btn mini perigo" onclick="excluirPergunta(${c.id},'${esc(c.chave)}')">×</button>`}
        </span>
      </div>
      <input class="cRot" value="${esc(c[`rot_${i}`] || '')}" placeholder="a pergunta como o paciente lê">
      <input class="cDica" style="margin-top:6px;font-size:13px"
        value="${esc(c[`dica_${i}`] || '')}" placeholder="dica abaixo do campo (opcional)">
      ${comOpcoes(c) ? `<input class="cOpcoes" style="margin-top:6px;font-size:13px"
        value="${esc(c[`opcoes_${i}`] || '')}" placeholder="opções separadas por |">` : ''}
    </div>`;

  modal('Perguntas do formulário', `
    <div style="display:flex;gap:7px;margin-bottom:14px;flex-wrap:wrap;align-items:center">
      ${IDIOMAS_FORM.map(([k, b, n]) => `<button class="btn mini ${k === i ? 'ouro' : 'ghost'}"
        onclick="trocarIdiomaEditor('${k}')">${b} ${n}</button>`).join('')}
      <small style="color:var(--txt-2);margin-left:auto">
        Você está editando o texto em ${IDIOMAS_FORM.find(([k]) => k === i)[2]}.
        Sem tradução, o paciente vê o português.</small>
    </div>
    ${blocos.map((b) => `
      <div style="margin-bottom:18px">
        <div style="display:flex;gap:10px;align-items:center;margin-bottom:8px" data-bloco="${esc(b.chave)}">
          <input class="bTitulo" value="${esc(b[`titulo_${i}`] || '')}"
            style="font-weight:700;font-size:15px" placeholder="nome do bloco">
          <label style="display:flex;gap:5px;align-items:center;font-weight:500;font-size:12.5px;margin:0;white-space:nowrap">
            <input type="checkbox" class="bAtivo" style="width:auto"${b.ativo ? ' checked' : ''}> mostrar</label>
        </div>
        <input class="bAjuda" data-bloco-ajuda="${esc(b.chave)}" style="margin-bottom:10px;font-size:13px"
          value="${esc(b[`ajuda_${i}`] || '')}" placeholder="linha de apoio do bloco">
        <div class="pg-lista" data-lista="${esc(b.chave)}">${
          campos.filter((c) => c.bloco_chave === b.chave).map(linhaCampo).join('')
          || '<p class="vazio">Nenhuma pergunta neste bloco.</p>'}</div>
        <button class="btn ghost mini" onclick="novaPergunta('${esc(b.chave)}')">+ Pergunta neste bloco</button>
      </div>`).join('')}

    <!-- Fica colado no rodapé enquanto a lista rola: a ideia de pergunta nova
         vem lendo as outras, e ter que rolar até o fim faz a ideia passar. -->
    <div class="pg-rodape">
      <select id="pgBlocoNovo" style="flex:1;min-width:0">
        ${blocos.map((b) => `<option value="${esc(b.chave)}">${
          esc(b[`titulo_${i}`] || b.chave)}</option>`).join('')}
      </select>
      <button class="btn ouro mini" id="pgIncluir">+ Incluir pergunta</button>
    </div>`, `
    <button class="btn ghost" onclick="fecharModal()">Fechar</button>
    <a class="btn ghost" href="/form" target="_blank" rel="noopener" style="text-decoration:none">Ver o formulário</a>
    <button class="btn ouro" id="pgSalvar">Salvar perguntas</button>`);

  $('#pgSalvar').onclick = salvarPerguntas;
  $('#pgIncluir').onclick = () => novaPergunta($('#pgBlocoNovo').value);
  /* Arrastar pela pega, como nas refeições e nas tarefas. A seta antiga subia
     uma posição por clique e repintava a lista inteira — para mover uma
     pergunta cinco lugares ele clicava cinco vezes e se perdia. */
  $$('.pg-lista').forEach((lista) => listaOrdenavel(lista, () => ordemDasPerguntas(lista)));
}

/* Lê a ordem que ficou no bloco e renumera só as perguntas dele, mantendo a
   faixa de posições que o bloco já ocupava. */
function ordemDasPerguntas(lista) {
  const chaves = $$('[data-chave]', lista).map((el) => el.dataset.chave);
  const doBloco = chaves
    .map((k) => FORM_DADOS.campos.find((c) => c.chave === k))
    .filter(Boolean);
  const posicoes = doBloco.map((c) => c.posicao).sort((a, b) => a - b);
  doBloco.forEach((c, i) => { c.posicao = posicoes[i]; });
  FORM_DADOS.campos.sort((a, b) => a.posicao - b.posicao);
}

// lê a tela de volta para o objeto antes de qualquer ação que redesenhe
function lerPerguntas() {
  const i = IDIOMA_EDITOR;
  $$('[data-bloco]').forEach((el) => {
    const b = FORM_DADOS.blocos.find((x) => x.chave === el.dataset.bloco);
    if (!b) return;
    b[`titulo_${i}`] = $('.bTitulo', el).value;
    b.ativo = $('.bAtivo', el).checked ? 1 : 0;
  });
  $$('[data-bloco-ajuda]').forEach((el) => {
    const b = FORM_DADOS.blocos.find((x) => x.chave === el.dataset.blocoAjuda);
    if (b) b[`ajuda_${i}`] = el.value;
  });
  $$('[data-chave]').forEach((el) => {
    const c = FORM_DADOS.campos.find((x) => x.chave === el.dataset.chave);
    if (!c) return;
    c[`rot_${i}`] = $('.cRot', el).value;
    c[`dica_${i}`] = $('.cDica', el).value;
    const op = $('.cOpcoes', el);
    if (op) c[`opcoes_${i}`] = op.value;
    c.tipo = $('.cTipo', el).value;
    c.obrigatorio = $('.cObrig', el).checked ? 1 : 0;
    c.ativo = $('.cAtivo', el).checked ? 1 : 0;
  });
}

// guarda o que está na tela antes de redesenhar em outro idioma
function trocarIdiomaEditor(idioma) {
  lerPerguntas();
  IDIOMA_EDITOR = idioma;
  pintarPerguntas();
}

function moverPergunta(chave, passo) {
  lerPerguntas();
  const c = FORM_DADOS.campos.find((x) => x.chave === chave);
  const irmas = FORM_DADOS.campos.filter((x) => x.bloco_chave === c.bloco_chave);
  const i = irmas.indexOf(c), j = i + passo;
  if (j < 0 || j >= irmas.length) return;
  const posI = c.posicao, posJ = irmas[j].posicao;
  c.posicao = posJ; irmas[j].posicao = posI;
  FORM_DADOS.campos.sort((a, b) => a.posicao - b.posicao);
  pintarPerguntas();
}

async function salvarPerguntas() {
  lerPerguntas();
  try {
    await api('/form/campos', { method: 'PUT', body:
      { blocos: FORM_DADOS.blocos, campos: FORM_DADOS.campos } });
    fecharModal(); toast('Perguntas salvas');
  } catch (e) { toast(e.message); }
}

function novaPergunta(bloco) {
  lerPerguntas();
  modal('Nova pergunta', `
    <div class="grid g2">
      <div><label>Identificador</label><input id="npChave" placeholder="ex.: sono_qualidade">
        <small style="display:block;font-size:12px;color:var(--txt-2);margin-top:4px">
          Só letras, números e _. É o nome interno, o paciente não vê.</small></div>
      <div><label>Tipo</label><select id="npTipo">
        ${TIPOS_CAMPO.map(([k, r]) => `<option value="${k}">${r}</option>`).join('')}</select></div>
    </div>
    ${IDIOMAS_FORM.map(([k, b, n]) => `
      <div style="margin-top:10px"><label>${b} Pergunta em ${n}${k === 'pt' ? ' *' : ''}</label>
        <input id="npRot_${k}"></div>`).join('')}
    <div style="margin-top:10px"><label>Opções (só para escolha única), separadas por |</label>
      ${IDIOMAS_FORM.map(([k, b]) => `<input id="npOp_${k}" style="margin-top:5px;font-size:13px"
        placeholder="${b} ex.: Sim|Não">`).join('')}</div>`, `
    <button class="btn ghost" onclick="pintarPerguntas()">Cancelar</button>
    <button class="btn ouro" id="npSalvar">Criar pergunta</button>`);

  $('#npSalvar').onclick = async () => {
    const body = { bloco_chave: bloco, chave: $('#npChave').value, tipo: $('#npTipo').value };
    IDIOMAS_FORM.forEach(([k]) => {
      body['rot_' + k] = $('#npRot_' + k).value.trim();
      body['opcoes_' + k] = $('#npOp_' + k).value.trim();
    });
    if (!body.chave.trim()) return toast('Informe o identificador.');
    if (!body.rot_pt) return toast('Escreva a pergunta em português.');
    try {
      await api('/form/campos', { method: 'POST', body });
      toast('Pergunta criada'); telaPerguntas();
    } catch (e) { toast(e.message); }
  };
}

async function excluirPergunta(id, chave) {
  if (!confirm(`Excluir a pergunta "${chave}" do formulário?`)) return;
  try {
    await api('/form/campos/' + id, { method: 'DELETE' });
    toast('Pergunta excluída'); telaPerguntas();
  } catch (e) { toast(e.message); }
}

/* ---------- textos do InBody ---------- */
async function telaInbodyTextos() {
  const { settings } = await api('/settings');
  const campos = [
    ['inbody_modelo', 'Modelo do aparelho (padrão)', 'H30', 0],
    ['inbody_texto_peso', 'Explicação — Peso', '', 1],
    ['inbody_texto_musculo', 'Explicação — Massa muscular esquelética', '', 1],
    ['inbody_texto_gordura', 'Explicação — Massa de gordura corporal', '', 1],
    ['inbody_texto_percentual', 'Explicação — % de gordura corporal', '', 1],
    ['inbody_texto_visceral', 'Explicação — Gordura visceral', '', 1],
    ['inbody_rodape', 'Rodapé da apresentação', '', 1],
  ];
  modal('InBody — textos da apresentação', `
    <p style="font-size:13.5px;color:var(--txt-2);margin:0 0 14px">
      É o que aparece ao lado de cada gráfico quando você vira a tela para o paciente.</p>
    ${campos.map(([k, rot, ph, longo]) => `
      <div style="margin-bottom:11px"><label>${rot}</label>
        ${longo ? `<textarea id="ib_${k}" style="min-height:62px">${esc(settings[k] || '')}</textarea>`
                : `<input id="ib_${k}" placeholder="${ph}" value="${esc(settings[k] || '')}">`}</div>`).join('')}`, `
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>
    <button class="btn ouro" id="ibTxtSalvar">Salvar textos</button>`);
  $('#ibTxtSalvar').onclick = async () => {
    const body = {};
    campos.forEach(([k]) => { body[k] = $('#ib_' + k).value; });
    await api('/settings', { method: 'PUT', body });
    CACHE.settings = null;
    fecharModal(); toast('Textos do InBody salvos');
  };
}

// alterna os três conjuntos de textos do formulário em Configurações
function trocarIdiomaTextos(sufixo) {
  $$('[data-textos]').forEach((d) => d.classList.toggle('hide', d.dataset.textos !== sufixo));
  $$('[data-sf]').forEach((b) => {
    const atual = b.dataset.sf === sufixo;
    b.classList.toggle('ouro', atual);
    b.classList.toggle('ghost', !atual);
  });
}
