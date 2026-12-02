'use strict';
/* Campo SPDA — app offline de coleta de dados para laudos SPDA (Elétrica Ponte) */

const APP_VERSAO = '1.1.0';

const CONFIG_PADRAO = {
  empresa: { nome: 'Elétrica Ponte Ltda', cnpj: '07.289.113/0001-06' },
  responsavel: {
    nome: 'Alexandre Cristiano Palhares Klink',
    titulo: 'Tecnólogo em Automação Industrial',
    crea: 'CREA-SP 5070932346'
  },
  refAterramento: 10,      // Ω
  refContinuidade: 200,    // mΩ
  equipamentos: {
    terrometro: {
      nome: 'Terrômetro digital (medidor de resistividade do solo)',
      marca: 'Instrum', modelo: 'TMD 20 KW', serie: 'IN 121111-29047',
      certificado: '03140/2026', calibracao: '2026-03-12', validade: '2027-03-12'
    },
    milliohmimetro: {
      nome: 'Milliohmímetro digital',
      marca: 'Instrum', modelo: 'MILLI-OHM 1', serie: 'IN 121111-29038',
      certificado: '03139/2026', calibracao: '2026-03-12', validade: '2027-03-12'
    }
  }
};

const FOTOS_ATERRAMENTO = [
  ['aterramento', 'Ponto de aterramento'],
  ['leitura', 'Leitura no terrômetro'],
  ['local', 'Vista do local']
];

/* ================= IndexedDB ================= */
let _db = null;
function abrirDB() {
  if (_db) return Promise.resolve(_db);
  return new Promise((res, rej) => {
    const r = indexedDB.open('campo-spda', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('inspecoes', { keyPath: 'id' });
      const p = d.createObjectStore('pontos', { keyPath: 'id' });
      p.createIndex('inspId', 'inspId');
      const f = d.createObjectStore('fotos', { keyPath: 'id' });
      f.createIndex('pontoId', 'pontoId');
      d.createObjectStore('config', { keyPath: 'chave' });
    };
    r.onsuccess = () => { _db = r.result; res(_db); };
    r.onerror = () => rej(r.error);
  });
}
async function op(store, modo, fn) {
  const d = await abrirDB();
  return new Promise((res, rej) => {
    const t = d.transaction(store, modo);
    const s = t.objectStore(store);
    let out;
    const req = fn(s);
    if (req) req.onsuccess = () => { out = req.result; };
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('Transação abortada'));
  });
}
const db = {
  get: (s, id) => op(s, 'readonly', st => st.get(id)),
  put: (s, obj) => op(s, 'readwrite', st => st.put(obj)),
  del: (s, id) => op(s, 'readwrite', st => st.delete(id)),
  all: (s) => op(s, 'readonly', st => st.getAll()),
  por: (s, idx, v) => op(s, 'readonly', st => st.index(idx).getAll(v))
};

/* ================= Utilidades ================= */
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtData(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}
function fmtDataHora(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
function slug(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'sem-nome';
}
function num(v) {
  if (v === '' || v == null) return null;
  const n = parseFloat(String(v).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
function fmtNum(n, casas = 2) {
  if (n == null) return '—';
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: casas });
}
function debounce(fn, ms) {
  let t = null;
  const f = (...a) => { clearTimeout(t); t = setTimeout(() => { t = null; fn(...a); }, ms); };
  // Grava na hora só se houver alteração pendente.
  f.agora = async (...a) => { if (t === null) return; clearTimeout(t); t = null; return fn(...a); };
  return f;
}
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, ms);
}
function confirmar(msg, textoSim = 'Confirmar') {
  return new Promise(res => {
    $('#modalMsg').textContent = msg;
    $('#modalSim').textContent = textoSim;
    $('#modal').hidden = false;
    const fim = v => { $('#modal').hidden = true; $('#modalSim').onclick = $('#modalNao').onclick = null; res(v); };
    $('#modalSim').onclick = () => fim(true);
    $('#modalNao').onclick = () => fim(false);
  });
}

/* ================= Configuração ================= */
async function getConfig() {
  const c = await db.get('config', 'geral');
  const v = c?.valor || {};
  return {
    ...CONFIG_PADRAO, ...v,
    empresa: { ...CONFIG_PADRAO.empresa, ...(v.empresa || {}) },
    responsavel: { ...CONFIG_PADRAO.responsavel, ...(v.responsavel || {}) },
    equipamentos: {
      terrometro: { ...CONFIG_PADRAO.equipamentos.terrometro, ...(v.equipamentos?.terrometro || {}) },
      milliohmimetro: { ...CONFIG_PADRAO.equipamentos.milliohmimetro, ...(v.equipamentos?.milliohmimetro || {}) }
    }
  };
}
const salvarConfig = (valor) => db.put('config', { chave: 'geral', valor });

/* ================= Fotos ================= */
let _urls = [];
function urlDe(blob) { const u = URL.createObjectURL(blob); _urls.push(u); return u; }
function liberarUrls() { _urls.forEach(u => URL.revokeObjectURL(u)); _urls = []; }

function carregarImg(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    const u = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(u); res(img); };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Não foi possível ler a foto')); };
    img.src = u;
  });
}
async function comprimirFoto(file) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) { src = await carregarImg(file); }
  const w0 = src.width, h0 = src.height;
  const k = Math.min(1, 1920 / Math.max(w0, h0));
  const w = Math.round(w0 * k), h = Math.round(h0 * k);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  cv.getContext('2d').drawImage(src, 0, 0, w, h);
  if (src.close) src.close();
  const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.85));
  return { blob: blob || file, w, h };
}
function escolherArquivo(comCaptura) {
  return new Promise(res => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    if (comCaptura) inp.setAttribute('capture', 'environment');
    inp.onchange = () => res(inp.files[0] || null);
    inp.click();
  });
}

/* Câmera dentro do app: abre sempre a traseira e lembra a última câmera escolhida */
const cam = { stream: null, cameras: [], idx: -1 };
function pararCamera() {
  if (cam.stream) cam.stream.getTracks().forEach(t => t.stop());
  cam.stream = null;
}
async function ligarCamera(deviceId) {
  pararCamera();
  const base = { width: { ideal: 1920 }, height: { ideal: 1440 } };
  const video = deviceId ? { ...base, deviceId: { exact: deviceId } } : { ...base, facingMode: { ideal: 'environment' } };
  cam.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
  const v = $('#camVideo');
  v.srcObject = cam.stream;
  await v.play().catch(() => {});
  try {
    const todos = await navigator.mediaDevices.enumerateDevices();
    cam.cameras = todos.filter(d => d.kind === 'videoinput');
    const atual = cam.stream.getVideoTracks()[0].getSettings().deviceId;
    cam.idx = cam.cameras.findIndex(c => c.deviceId === atual);
    // Se mesmo assim abriu a frontal, procura uma traseira pelo nome
    const s = cam.stream.getVideoTracks()[0].getSettings();
    if (!deviceId && s.facingMode === 'user') {
      const tras = cam.cameras.find(c => /back|rear|tras|environment/i.test(c.label));
      if (tras) return ligarCamera(tras.deviceId);
    }
    if (atual) localStorage.setItem('campoSpdaCamera', atual);
  } catch (e) { /* ignora */ }
  $('#camTrocar').hidden = cam.cameras.length < 2;
}
function abrirCamera(rotulo) {
  if (!navigator.mediaDevices?.getUserMedia) return escolherArquivo(true);
  return new Promise(async res => {
    const el = $('#camera');
    $('#camRotulo').textContent = rotulo || '';
    el.hidden = false;
    let fim = false;
    const sair = (val) => {
      if (fim) return; fim = true;
      pararCamera(); el.hidden = true;
      $('#camDisparo').onclick = $('#camFechar').onclick = $('#camGaleria').onclick = $('#camTrocar').onclick = null;
      res(val);
    };
    $('#camFechar').onclick = () => sair(null);
    $('#camGaleria').onclick = async () => { pararCamera(); el.hidden = true; const f = await escolherArquivo(false); sair(f); };
    $('#camTrocar').onclick = async () => {
      if (cam.cameras.length < 2) return;
      const prox = cam.cameras[(cam.idx + 1) % cam.cameras.length];
      try { await ligarCamera(prox.deviceId); } catch (e) { toast('Não foi possível trocar de câmera'); }
    };
    $('#camDisparo').onclick = async () => {
      const v = $('#camVideo');
      if (!v.videoWidth) return;
      const cv = document.createElement('canvas');
      cv.width = v.videoWidth; cv.height = v.videoHeight;
      cv.getContext('2d').drawImage(v, 0, 0);
      const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.92));
      sair(blob);
    };
    try {
      const salva = localStorage.getItem('campoSpdaCamera');
      try { await ligarCamera(salva || undefined); }
      catch (e) { if (salva) { localStorage.removeItem('campoSpdaCamera'); await ligarCamera(); } else throw e; }
    } catch (e) {
      // Sem permissão ou sem suporte: usa a câmera do sistema
      el.hidden = true; fim = true; pararCamera();
      res(await escolherArquivo(true));
    }
  });
}

/* Visualizar, salvar e compartilhar fotos */
async function compartilharArquivos(arquivos, titulo) {
  try {
    if (navigator.canShare && navigator.canShare({ files: arquivos })) {
      await navigator.share({ files: arquivos, title: titulo });
      return true;
    }
  } catch (e) {
    if (e.name === 'AbortError') return true;
  }
  for (const f of arquivos) baixar(f, f.name);
  return true;
}
function abrirVisor(blob, nome, aoRefazer) {
  liberarUrlVisor();
  const u = URL.createObjectURL(blob);
  abrirVisor._u = u;
  $('#visorImg').src = u;
  $('#visor').hidden = false;
  const fechar = () => { $('#visor').hidden = true; liberarUrlVisor(); };
  $('#visorFechar').onclick = fechar;
  $('#visorCompartilhar').onclick = () => compartilharArquivos([new File([blob], nome, { type: 'image/jpeg' })], nome);
  $('#visorRefazer').hidden = !aoRefazer;
  $('#visorRefazer').onclick = () => { fechar(); aoRefazer(); };
}
function liberarUrlVisor() { if (abrirVisor._u) { URL.revokeObjectURL(abrirVisor._u); abrirVisor._u = null; } }
async function novaFoto(pontoId, tipo, file) {
  const { blob, w, h } = await comprimirFoto(file);
  const foto = { id: uid(), pontoId, tipo, blob, w, h, tiradaEm: Date.now() };
  await db.put('fotos', foto);
  return foto.id;
}

/* ================= GPS ================= */
function pegarGPS() {
  return new Promise((res, rej) => {
    if (!('geolocation' in navigator)) return rej(new Error('GPS indisponível neste aparelho'));
    navigator.geolocation.getCurrentPosition(
      p => res({ lat: p.coords.latitude, lng: p.coords.longitude, precisao: Math.round(p.coords.accuracy), em: Date.now() }),
      e => rej(new Error(e.code === 1 ? 'Permissão de localização negada' : 'Não foi possível obter a localização')),
      { enableHighAccuracy: true, timeout: 45000, maximumAge: 60000 }
    );
  });
}

/* ================= ZIP (sem compressão) ================= */
const CRC_T = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(u8) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function zipCriar(arquivos) {
  const enc = new TextEncoder();
  const d = new Date();
  const hora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const data = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const partes = [], central = [];
  let offset = 0;
  for (const a of arquivos) {
    const nome = enc.encode(a.nome);
    const dados = a.dados;
    const crc = crc32(dados);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(8, 0, true); lh.setUint16(10, hora, true); lh.setUint16(12, data, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, dados.length, true); lh.setUint32(22, dados.length, true);
    lh.setUint16(26, nome.length, true); lh.setUint16(28, 0, true);
    partes.push(lh.buffer, nome, dados);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, hora, true);
    ch.setUint16(14, data, true); ch.setUint32(16, crc, true); ch.setUint32(20, dados.length, true);
    ch.setUint32(24, dados.length, true); ch.setUint16(28, nome.length, true);
    ch.setUint32(42, offset, true);
    central.push(ch.buffer, nome);
    offset += 30 + nome.length + dados.length;
  }
  const tamCentral = central.reduce((s, p) => s + p.byteLength, 0);
  const fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true);
  fim.setUint16(8, arquivos.length, true); fim.setUint16(10, arquivos.length, true);
  fim.setUint32(12, tamCentral, true); fim.setUint32(16, offset, true);
  return new Blob([...partes, ...central, fim.buffer], { type: 'application/zip' });
}
function zipLer(buf) {
  const v = new DataView(buf);
  const dec = new TextDecoder();
  let e = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
  }
  if (e < 0) throw new Error('Arquivo ZIP inválido');
  const n = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  const out = [];
  for (let k = 0; k < n; k++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP corrompido');
    const metodo = v.getUint16(p + 10, true);
    const tam = v.getUint32(p + 20, true);
    const ln = v.getUint16(p + 28, true), lx = v.getUint16(p + 30, true), lc = v.getUint16(p + 32, true);
    const loc = v.getUint32(p + 42, true);
    const nome = dec.decode(new Uint8Array(buf, p + 46, ln));
    const inicio = loc + 30 + v.getUint16(loc + 26, true) + v.getUint16(loc + 28, true);
    if (metodo !== 0) throw new Error('Este ZIP não foi gerado pelo app (compactado)');
    out.push({ nome, dados: new Uint8Array(buf, inicio, tam) });
    p += 46 + ln + lx + lc;
  }
  return out;
}

/* ================= Backup / exportação ================= */
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
async function salvarArquivo(blob, nome) {
  // No iPhone/iPad não existe pasta Downloads automática: abre o menu "Salvar em Arquivos"
  if (IOS && navigator.canShare) {
    const f = new File([blob], nome, { type: blob.type || 'application/zip' });
    if (navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f], title: nome }); return; }
      catch (e) { if (e.name === 'AbortError') throw new Error('Backup cancelado — toque de novo e escolha "Salvar em Arquivos"'); }
    }
  }
  baixar(blob, nome);
}
function baixar(blob, nome) {
  const a = document.createElement('a');
  const u = URL.createObjectURL(blob);
  a.href = u; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}
function limparInsp(insp) {
  const { backupEm, ...resto } = insp;
  return resto;
}
async function montarPacote(insp, pontos) {
  const cfg = await getConfig();
  const enc = new TextEncoder();
  const arquivos = [];
  const pontosJson = [];
  for (const p of pontos.sort((a, b) => a.ordem - b.ordem)) {
    const pasta = `fotos/${String(p.ordem).padStart(2, '0')}_${slug(p.nome)}`;
    const fotos = (await db.por('fotos', 'pontoId', p.id)).sort((a, b) => a.tiradaEm - b.tiradaEm);
    const mapa = {};
    const usados = {};
    for (const f of fotos) {
      let base = f.tipo;
      if (p.tipo === 'descidas' && f.tipo === 'medicao') {
        const idx = (p.medicoes || []).findIndex(m => m.fotoId === f.id);
        base = idx >= 0 ? `medicao-${String(idx + 1).padStart(2, '0')}` : 'medicao-avulsa';
      }
      usados[base] = (usados[base] || 0) + 1;
      const nome = `${pasta}/${base}${usados[base] > 1 ? '-' + usados[base] : ''}.jpg`;
      mapa[f.id] = { arquivo: nome, tipo: f.tipo, tiradaEm: new Date(f.tiradaEm).toISOString(), largura: f.w, altura: f.h };
      arquivos.push({ nome, dados: new Uint8Array(await f.blob.arrayBuffer()) });
    }
    const { backupEm, ...dados } = p;
    pontosJson.push({ ...dados, resultado: resultadoPonto(p, cfg), fotosArquivos: mapa });
  }
  const json = {
    formato: 'campo-spda', versaoApp: APP_VERSAO, exportadoEm: new Date().toISOString(),
    inspecao: limparInsp(insp),
    empresa: cfg.empresa, responsavel: cfg.responsavel, equipamentos: cfg.equipamentos,
    referencias: { aterramentoOhm: cfg.refAterramento, continuidadeMiliOhm: cfg.refContinuidade },
    pontos: pontosJson
  };
  arquivos.unshift({ nome: 'inspecao.json', dados: enc.encode(JSON.stringify(json, null, 2)) });
  return zipCriar(arquivos);
}
async function marcarBackup(insp, pontos) {
  const agora = Date.now();
  insp.backupEm = agora;
  await db.put('inspecoes', insp);
  for (const p of pontos) { p.backupEm = agora; await db.put('pontos', p); }
}
async function backupPonto(pontoId) {
  const p = await db.get('pontos', pontoId);
  const insp = await db.get('inspecoes', p.inspId);
  const blob = await montarPacote(insp, [p]);
  await salvarArquivo(blob, `SPDA_${slug(insp.contratante)}_${insp.data || 'sem-data'}_ponto-${p.ordem}-${slug(p.nome)}.zip`);
  p.backupEm = Date.now();
  await db.put('pontos', p);
  if ((insp.atualizadoEm || 0) > (insp.backupEm || 0)) { insp.backupEm = Date.now(); await db.put('inspecoes', insp); }
}
async function exportarInspecao(inspId) {
  const insp = await db.get('inspecoes', inspId);
  const pontos = await db.por('pontos', 'inspId', inspId);
  const blob = await montarPacote(insp, pontos);
  await salvarArquivo(blob, `SPDA_${slug(insp.contratante)}_${insp.data || 'sem-data'}_completo.zip`);
  await marcarBackup(insp, pontos);
}
async function importarZip(file) {
  const itens = zipLer(await file.arrayBuffer());
  const jsonItem = itens.find(i => i.nome === 'inspecao.json');
  if (!jsonItem) throw new Error('ZIP sem inspecao.json — não é um backup do app');
  const json = JSON.parse(new TextDecoder().decode(jsonItem.dados));
  if (json.formato !== 'campo-spda') throw new Error('Formato de backup desconhecido');
  const porNome = Object.fromEntries(itens.map(i => [i.nome, i.dados]));
  const atual = await db.get('inspecoes', json.inspecao.id);
  if (!atual || (json.inspecao.atualizadoEm || 0) >= (atual.atualizadoEm || 0)) {
    await db.put('inspecoes', { ...(atual || {}), ...json.inspecao, backupEm: Date.now() });
  }
  let novos = 0;
  for (const p of json.pontos) {
    const existe = await db.get('pontos', p.id);
    if (existe && (existe.atualizadoEm || 0) > (p.atualizadoEm || 0)) continue;
    const { resultado, fotosArquivos, ...ponto } = p;
    for (const [fid, meta] of Object.entries(fotosArquivos || {})) {
      const dados = porNome[meta.arquivo];
      if (!dados) continue;
      await db.put('fotos', {
        id: fid, pontoId: p.id, tipo: meta.tipo, w: meta.largura, h: meta.altura,
        tiradaEm: Date.parse(meta.tiradaEm) || Date.now(),
        blob: new Blob([dados.slice()], { type: 'image/jpeg' })
      });
    }
    await db.put('pontos', { ...ponto, backupEm: Date.now() });
    novos++;
  }
  return { insp: json.inspecao, pontos: novos };
}

/* ================= Regras de resultado ================= */
function mediaDescidas(p) {
  const vals = (p.medicoes || []).map(m => m.valor).filter(v => v != null);
  if (!vals.length) return null;
  return vals.reduce((s, v) => s + v, 0) / vals.length;
}
function resultadoPonto(p, cfg) {
  if (p.tipo === 'aterramento') {
    if (p.resistencia == null) return { status: 'pendente', valor: null, unidade: 'Ω', referencia: cfg.refAterramento };
    return { status: p.resistencia <= cfg.refAterramento ? 'conforme' : 'nao_conforme', valor: p.resistencia, unidade: 'Ω', referencia: cfg.refAterramento };
  }
  const m = mediaDescidas(p);
  if (m == null) return { status: 'pendente', valor: null, unidade: 'mΩ', referencia: cfg.refContinuidade };
  const n = (p.medicoes || []).filter(x => x.valor != null).length;
  return { status: m <= cfg.refContinuidade ? 'conforme' : 'nao_conforme', valor: Math.round(m * 1000) / 1000, unidade: 'mΩ', referencia: cfg.refContinuidade, medicoes: n };
}
function tagResultado(r) {
  if (r.status === 'pendente') return '<span class="tag neutro">Sem medição</span>';
  if (r.status === 'conforme') return `<span class="tag ok">Conforme · ${fmtNum(r.valor)} ${r.unidade}</span>`;
  return `<span class="tag erro">Não conforme · ${fmtNum(r.valor)} ${r.unidade}</span>`;
}
const semBackup = (o) => (o.atualizadoEm || 0) > (o.backupEm || 0);

/* ================= Interface ================= */
const view = () => $('#view');
function cabecalho(titulo, sub, voltar) {
  $('#titulo').textContent = titulo;
  $('#subtitulo').textContent = sub || 'Elétrica Ponte';
  const b = $('#btnVoltar');
  b.hidden = !voltar;
  document.querySelector('.topbar').classList.toggle('interno', !!voltar);
  b.onclick = () => { location.hash = voltar; };
}
function atualizarRede() {
  const p = $('#statusRede');
  p.textContent = navigator.onLine ? 'Online' : 'Offline';
  p.className = 'pill ' + (navigator.onLine ? 'on' : 'off');
}
async function atualizarAviso() {
  const insps = await db.all('inspecoes');
  const pontos = await db.all('pontos');
  const n = pontos.filter(semBackup).length + insps.filter(i => semBackup(i) && !pontos.some(p => p.inspId === i.id && semBackup(p))).length;
  const b = $('#avisoPendente');
  if (n > 0) {
    b.hidden = false;
    b.className = 'banner';
    b.textContent = `⚠ ${n} ${n === 1 ? 'item com alteração' : 'itens com alterações'} sem cópia de segurança — toque em "Concluir ponto" ou "Exportar inspeção".`;
  } else {
    b.hidden = true;
  }
}

/* ---------- Tela inicial ---------- */
async function telaInicio() {
  cabecalho('Campo SPDA', 'Elétrica Ponte', null);
  const insps = (await db.all('inspecoes')).sort((a, b) => (b.data || '').localeCompare(a.data || '') || b.criadoEm - a.criadoEm);
  const pontos = await db.all('pontos');
  let html = `<div class="acoes"><button class="btn amarelo" id="novaInsp">+ Nova inspeção</button></div>`;
  if (!insps.length) {
    html += `<div class="card vazio-lista">Nenhuma inspeção ainda.<br>Toque em <b>+ Nova inspeção</b> para começar.</div>`;
  } else {
    html += '<h2>Inspeções</h2>';
    for (const i of insps) {
      const ps = pontos.filter(p => p.inspId === i.id);
      const pend = ps.filter(semBackup).length + (semBackup(i) ? 1 : 0);
      html += `<div class="card lista-item" data-id="${i.id}">
        <div class="info">
          <div class="t">${esc(i.contratante || 'Sem contratante')}</div>
          <div class="s">${esc(i.localInspecao || '')} · ${fmtData(i.data)}</div>
          <div><span class="tag neutro">${ps.length} ${ps.length === 1 ? 'ponto' : 'pontos'}</span>
          ${pend ? '<span class="tag aviso">Sem backup</span>' : (ps.length ? '<span class="tag ok">Backup em dia</span>' : '')}</div>
        </div><div style="font-size:26px;color:#a7b3c1">›</div></div>`;
    }
  }
  view().innerHTML = html;
  $('#novaInsp').onclick = async () => {
    const agora = Date.now();
    const insp = { id: uid(), contratante: '', cnpj: '', enderecoContratante: '', localInspecao: '', data: hoje(), slugSite: '', senhaSite: '', art: '', obs: '', criadoEm: agora, atualizadoEm: agora };
    await db.put('inspecoes', insp);
    location.hash = `#/insp/${insp.id}`;
  };
  $$('.lista-item').forEach(el => el.onclick = () => { location.hash = `#/insp/${el.dataset.id}`; });
}

/* ---------- Tela da inspeção ---------- */
async function telaInspecao(id) {
  const insp = await db.get('inspecoes', id);
  if (!insp) { location.hash = '#/'; return; }
  const cfg = await getConfig();
  cabecalho(insp.contratante || 'Nova inspeção', fmtData(insp.data), '#/');
  const pontos = (await db.por('pontos', 'inspId', id)).sort((a, b) => a.ordem - b.ordem);
  const anteriores = (await db.all('inspecoes')).filter(i => i.id !== id && i.contratante);
  const clientes = {};
  anteriores.forEach(i => { clientes[i.contratante] = i; });

  const avisosEquip = [];
  for (const [k, e] of Object.entries(cfg.equipamentos)) {
    if (e.validade && insp.data && insp.data > e.validade) avisosEquip.push(`${k === 'terrometro' ? 'Terrômetro' : 'Milliohmímetro'}: calibração vencida em ${fmtData(e.validade)}`);
  }

  let lista = '';
  if (!pontos.length) lista = `<div class="card vazio-lista">Nenhum ponto medido ainda.</div>`;
  for (const p of pontos) {
    const r = resultadoPonto(p, cfg);
    const nf = p.tipo === 'aterramento' ? Object.values(p.fotos || {}).filter(Boolean).length + (p.extras || []).length
      : (p.medicoes || []).filter(m => m.fotoId).length;
    lista += `<div class="card lista-item" data-id="${p.id}">
      <div class="info">
        <div class="t">${p.ordem}. ${esc(p.nome || 'Sem nome')}</div>
        <div class="s">${p.tipo === 'aterramento' ? 'Aterramento (terrômetro)' : `Descidas / continuidade · ${(p.medicoes || []).length} medições`} · ${nf} foto${nf === 1 ? '' : 's'}${p.gps ? ' · 📍' : ''}</div>
        <div>${tagResultado(r)}${semBackup(p) ? '<span class="tag aviso">Sem backup</span>' : ''}</div>
      </div><div style="font-size:26px;color:#a7b3c1">›</div></div>`;
  }

  view().innerHTML = `
    ${avisosEquip.length ? `<div class="card" style="background:var(--erro-bg);color:var(--erro);font-weight:700">⚠ ${avisosEquip.map(esc).join('<br>⚠ ')}</div>` : ''}
    <h2>Pontos medidos</h2>
    <div class="acoes">
      <button class="btn amarelo" id="addAterr">+ Aterramento</button>
      <button class="btn amarelo" id="addDesc">+ Descidas (continuidade)</button>
    </div>
    ${lista}
    <h2>Dados da inspeção</h2>
    <div class="card" id="formInsp">
      <label>Contratante (razão social)</label>
      <input name="contratante" list="listaClientes" value="${esc(insp.contratante)}" autocomplete="off">
      <datalist id="listaClientes">${Object.keys(clientes).map(c => `<option value="${esc(c)}">`).join('')}</datalist>
      <div class="grid2">
        <div><label>CNPJ</label><input name="cnpj" inputmode="numeric" value="${esc(insp.cnpj)}"></div>
        <div><label>Data da inspeção</label><input name="data" type="date" value="${esc(insp.data)}"></div>
      </div>
      <label>Endereço do contratante</label>
      <input name="enderecoContratante" value="${esc(insp.enderecoContratante)}">
      <label>Local da inspeção (endereço da obra)</label>
      <input name="localInspecao" value="${esc(insp.localInspecao)}">
      <div class="grid2">
        <div><label>Página no site (eletricaponte.com.br/spda/…)</label><input name="slugSite" value="${esc(insp.slugSite)}" placeholder="ex.: spe-48"></div>
        <div><label>Senha do site</label><input name="senhaSite" value="${esc(insp.senhaSite)}" autocapitalize="characters"></div>
      </div>
      <label>Nº da ART (pode preencher depois)</label>
      <input name="art" inputmode="numeric" value="${esc(insp.art)}">
      <label>Observações gerais</label>
      <textarea name="obs">${esc(insp.obs)}</textarea>
      <div class="dica">Tudo é salvo automaticamente no aparelho enquanto você digita.</div>
    </div>
    <div class="acoes">
      <button class="btn" id="exportar">⬇ Exportar inspeção completa (ZIP)</button>
    </div>
    <div class="dica" style="margin-bottom:14px">O ZIP vai para a pasta Downloads do tablet. É esse arquivo que você sobe no Drive (pasta da obra) para gerar o laudo.</div>
    <div class="acoes"><button class="btn ghost" id="excluirInsp" style="color:var(--erro)">Excluir inspeção</button></div>
  `;

  const salvar = debounce(async () => {
    insp.atualizadoEm = Date.now();
    await db.put('inspecoes', insp);
    cabecalho(insp.contratante || 'Nova inspeção', fmtData(insp.data), '#/');
    atualizarAviso();
  }, 400);
  $$('#formInsp [name]').forEach(el => {
    el.addEventListener('input', () => { insp[el.name] = el.value.trim(); salvar(); });
    el.addEventListener('change', () => {
      insp[el.name] = el.value.trim();
      if (el.name === 'contratante' && clientes[el.value]) {
        const c = clientes[el.value];
        for (const k of ['cnpj', 'enderecoContratante', 'localInspecao', 'slugSite', 'senhaSite']) {
          const campo = $(`#formInsp [name="${k}"]`);
          if (!campo.value && c[k]) { campo.value = c[k]; insp[k] = c[k]; }
        }
      }
      salvar.agora();
    });
  });
  window._salvarPendente = () => salvar.agora();

  const novoPonto = async (tipo) => {
    await salvar.agora();
    const agora = Date.now();
    const ordem = pontos.reduce((m, p) => Math.max(m, p.ordem), 0) + 1;
    const p = tipo === 'aterramento'
      ? { id: uid(), inspId: id, tipo, ordem, nome: '', resistencia: null, fotos: {}, extras: [], gps: null, obs: '', criadoEm: agora, atualizadoEm: agora }
      : { id: uid(), inspId: id, tipo, ordem, nome: '', medicoes: [], fotos: {}, extras: [], gps: null, obs: '', criadoEm: agora, atualizadoEm: agora };
    await db.put('pontos', p);
    location.hash = `#/ponto/${p.id}`;
  };
  $('#addAterr').onclick = () => novoPonto('aterramento');
  $('#addDesc').onclick = () => novoPonto('descidas');
  $$('.lista-item').forEach(el => el.onclick = () => { location.hash = `#/ponto/${el.dataset.id}`; });
  $('#exportar').onclick = async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true; b.textContent = 'Gerando ZIP…';
    try {
      await salvar.agora();
      await exportarInspecao(id);
      toast(IOS ? 'ZIP salvo ✓' : 'ZIP salvo em Downloads ✓');
      telaInspecao(id);
    } catch (e) { toast('Erro ao exportar: ' + e.message, 5000); b.disabled = false; }
    atualizarAviso();
  };
  $('#excluirInsp').onclick = async () => {
    if (!await confirmar(`Excluir a inspeção "${insp.contratante || 'sem nome'}" e todos os ${pontos.length} pontos e fotos? Isso não pode ser desfeito.`, 'Excluir')) return;
    for (const p of pontos) await excluirPontoDados(p.id);
    await db.del('inspecoes', id);
    toast('Inspeção excluída');
    location.hash = '#/';
  };
}

async function excluirPontoDados(pid) {
  const fotos = await db.por('fotos', 'pontoId', pid);
  for (const f of fotos) await db.del('fotos', f.id);
  await db.del('pontos', pid);
}

/* ---------- Tela do ponto ---------- */
async function telaPonto(pid) {
  const p = await db.get('pontos', pid);
  if (!p) { location.hash = '#/'; return; }
  const insp = await db.get('inspecoes', p.inspId);
  const cfg = await getConfig();
  const voltar = `#/insp/${p.inspId}`;
  cabecalho(`${p.ordem}. ${p.nome || (p.tipo === 'aterramento' ? 'Ponto de aterramento' : 'Descidas')}`, insp?.contratante || '', voltar);

  const salvarPonto = async () => { p.atualizadoEm = Date.now(); await db.put('pontos', p); atualizarAviso(); };
  const salvar = debounce(salvarPonto, 400);
  window._salvarPendente = () => salvar.agora();

  const fotoBlob = async (fid) => { if (!fid) return null; const f = await db.get('fotos', fid); return f?.blob || null; };

  async function slotFoto(chave, rotulo, fid) {
    const b = await fotoBlob(fid);
    return `<div class="foto-slot ${b ? 'tem' : ''}" data-slot="${chave}">
      <div class="rotulo">${esc(rotulo)}</div>
      ${b ? `<img src="${urlDe(b)}" alt="${esc(rotulo)}">` : '<div class="vazio">📷</div>'}
      <div class="linha">
        <button class="btn ${b ? 'ghost' : ''}" data-foto="${chave}">${b ? 'Refazer' : 'Tirar foto'}</button>
        ${b ? `<button class="btn ghost" data-delfoto="${chave}" style="color:var(--erro);flex:0 0 52px">✕</button>` : ''}
      </div></div>`;
  }

  async function render() {
    liberarUrls();
    const r = resultadoPonto(p, cfg);
    let medidaHtml = '';
    if (p.tipo === 'aterramento') {
      const slots = [];
      for (const [k, rot] of FOTOS_ATERRAMENTO) slots.push(await slotFoto(k, rot, p.fotos?.[k]));
      for (let i = 0; i < (p.extras || []).length; i++) slots.push(await slotFoto('extra:' + i, `Foto extra ${i + 1}`, p.extras[i]));
      medidaHtml = `
        <div class="card">
          <label>Resistência de aterramento (Ω)</label>
          <input id="resist" class="valor-grande" inputmode="decimal" placeholder="0,00" value="${p.resistencia != null ? String(p.resistencia).replace('.', ',') : ''}">
          <div id="res" class="resultado ${r.status === 'conforme' ? 'ok' : r.status === 'nao_conforme' ? 'erro' : ''}">${r.status === 'pendente' ? '' : r.status === 'conforme' ? `CONFORME (≤ ${fmtNum(cfg.refAterramento)} Ω)` : `NÃO CONFORME (> ${fmtNum(cfg.refAterramento)} Ω)`}</div>
        </div>
        <h2>Fotos</h2>
        <div class="fotos">${slots.join('')}</div>
        <div class="acoes"><button class="btn ghost" id="addExtra">+ Foto extra</button></div>`;
    } else {
      let linhas = '';
      for (let i = 0; i < p.medicoes.length; i++) {
        const m = p.medicoes[i];
        const b = await fotoBlob(m.fotoId);
        linhas += `<div class="medicao" data-i="${i}">
          <div class="n">${i + 1}</div>
          <input inputmode="decimal" data-val="${i}" placeholder="mΩ" value="${m.valor != null ? String(m.valor).replace('.', ',') : ''}">
          ${b ? `<img src="${urlDe(b)}" data-fotomed="${i}" alt="Medição ${i + 1}">` : `<div class="sem-foto" data-fotomed="${i}">📷</div>`}
          <button class="x" data-delmed="${i}" aria-label="Remover">✕</button>
        </div>`;
      }
      const slotLocal = await slotFoto('local', 'Vista geral (opcional)', p.fotos?.local);
      medidaHtml = `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
            <b>Medições de continuidade (mΩ)</b>
            <span class="tag neutro">${p.medicoes.length} descida${p.medicoes.length === 1 ? '' : 's'}</span>
          </div>
          ${linhas || '<div class="vazio-lista">Toque em "+ Medição" para cada descida medida.</div>'}
          <div class="acoes"><button class="btn amarelo" id="addMed">+ Medição (com foto)</button></div>
          <div class="valor-grande" id="media">${r.valor != null ? `Média: ${fmtNum(r.valor, 3)} mΩ` : ''}</div>
          <div id="res" class="resultado ${r.status === 'conforme' ? 'ok' : r.status === 'nao_conforme' ? 'erro' : ''}">${r.status === 'pendente' ? '' : r.status === 'conforme' ? `CONFORME (≤ ${fmtNum(cfg.refContinuidade)} mΩ)` : `NÃO CONFORME (> ${fmtNum(cfg.refContinuidade)} mΩ)`}</div>
        </div>
        <h2>Foto geral</h2>
        <div class="fotos">${slotLocal}</div>`;
    }

    view().innerHTML = `
      <div class="card">
        <label>${p.tipo === 'aterramento' ? 'Nome do ponto (ex.: Grua Torre A, Betoneira 1)' : 'Nome da área (ex.: Torre B)'}</label>
        <input id="nome" value="${esc(p.nome)}" autocomplete="off">
      </div>
      ${medidaHtml}
      <h2>Localização</h2>
      <div class="card">
        <div class="gps" id="gpsInfo">${p.gps ? `📍 <b>${p.gps.lat.toFixed(6)}, ${p.gps.lng.toFixed(6)}</b> · precisão ±${p.gps.precisao} m · ${fmtDataHora(p.gps.em)}` : 'Sem localização ainda.'}</div>
        <div class="acoes"><button class="btn ghost" id="btnGps">${p.gps ? 'Atualizar localização' : 'Pegar localização'}</button></div>
      </div>
      <h2>Observações</h2>
      <div class="card"><textarea id="obs" placeholder="Irregularidades, ação recomendada…">${esc(p.obs)}</textarea></div>
      <div class="acoes">
        <button class="btn ghost" id="compartilharFotos">↗ Salvar / compartilhar fotos do ponto</button>
      </div>
      <div class="acoes"><button class="btn block" id="concluir">✓ Concluir ponto (salva backup)</button></div>
      <div class="acoes"><button class="btn ghost" id="excluir" style="color:var(--erro)">Excluir ponto</button></div>
    `;
    ligar();
  }

  function atualizarResultado() {
    const r = resultadoPonto(p, cfg);
    const el = $('#res');
    el.className = 'resultado ' + (r.status === 'conforme' ? 'ok' : r.status === 'nao_conforme' ? 'erro' : '');
    const ref = p.tipo === 'aterramento' ? `${fmtNum(cfg.refAterramento)} Ω` : `${fmtNum(cfg.refContinuidade)} mΩ`;
    el.textContent = r.status === 'pendente' ? '' : r.status === 'conforme' ? `CONFORME (≤ ${ref})` : `NÃO CONFORME (> ${ref})`;
    if ($('#media')) $('#media').textContent = r.valor != null ? `Média: ${fmtNum(r.valor, 3)} mΩ` : '';
  }

  const rotuloDe = (chave) => chave.startsWith('extra:') ? `Foto extra ${+chave.split(':')[1] + 1}`
    : (FOTOS_ATERRAMENTO.find(([k]) => k === chave)?.[1] || 'Vista geral');
  const nomeArq = (sufixo) => `${slug(insp?.contratante)}_${String(p.ordem).padStart(2, '0')}-${slug(p.nome)}_${sufixo}.jpg`;
  async function tirar(chave) {
    const file = await abrirCamera(`${p.nome || 'Ponto'} · ${rotuloDe(chave)}`);
    if (!file) return;
    toast('Salvando foto…', 1200);
    try {
      if (chave.startsWith('extra:')) {
        const i = +chave.split(':')[1];
        const antiga = p.extras[i];
        p.extras[i] = await novaFoto(p.id, 'extra', file);
        if (antiga) await db.del('fotos', antiga);
      } else {
        const antiga = p.fotos?.[chave];
        p.fotos = p.fotos || {};
        p.fotos[chave] = await novaFoto(p.id, chave, file);
        if (antiga) await db.del('fotos', antiga);
      }
      await salvarPonto();
      if (!p.gps) gps(true);
      render();
    } catch (e) { toast('Erro ao salvar foto: ' + e.message, 5000); }
  }

  async function gps(silencioso) {
    const info = $('#gpsInfo');
    if (info && !silencioso) info.textContent = 'Buscando satélites… (pode levar até 45 s sem internet)';
    try {
      p.gps = await pegarGPS();
      await salvarPonto();
      if ($('#gpsInfo')) {
        $('#gpsInfo').innerHTML = `📍 <b>${p.gps.lat.toFixed(6)}, ${p.gps.lng.toFixed(6)}</b> · precisão ±${p.gps.precisao} m · ${fmtDataHora(p.gps.em)}`;
        $('#btnGps').textContent = 'Atualizar localização';
      }
    } catch (e) {
      if (!silencioso) { toast(e.message, 4000); if (info) info.textContent = p.gps ? 'Mantida a localização anterior.' : 'Sem localização. Tente de novo em área aberta.'; }
    }
  }

  function ligar() {
    $('#nome').addEventListener('input', e => {
      p.nome = e.target.value.trim(); salvar();
      $('#titulo').textContent = `${p.ordem}. ${p.nome || (p.tipo === 'aterramento' ? 'Ponto de aterramento' : 'Descidas')}`;
    });
    $('#obs').addEventListener('input', e => { p.obs = e.target.value; salvar(); });
    if ($('#resist')) $('#resist').addEventListener('input', e => { p.resistencia = num(e.target.value); atualizarResultado(); salvar(); });
    $$('[data-val]').forEach(el => el.addEventListener('input', () => {
      p.medicoes[+el.dataset.val].valor = num(el.value); atualizarResultado(); salvar();
    }));
    $$('[data-foto]').forEach(el => el.onclick = () => tirar(el.dataset.foto));
    $$('[data-delfoto]').forEach(el => el.onclick = async () => {
      if (!await confirmar('Apagar esta foto?', 'Apagar')) return;
      const k = el.dataset.delfoto;
      if (k.startsWith('extra:')) {
        const i = +k.split(':')[1];
        await db.del('fotos', p.extras[i]);
        p.extras.splice(i, 1);
      } else {
        await db.del('fotos', p.fotos[k]);
        delete p.fotos[k];
      }
      await salvarPonto(); render();
    });
    $$('.foto-slot img').forEach(img => img.onclick = async () => {
      const chave = img.closest('.foto-slot').dataset.slot;
      const fid = chave.startsWith('extra:') ? p.extras[+chave.split(':')[1]] : p.fotos?.[chave];
      const b = await fotoBlob(fid);
      if (b) abrirVisor(b, nomeArq(slug(rotuloDe(chave))), () => tirar(chave));
    });
    $('#compartilharFotos').onclick = async () => {
      const fotos = (await db.por('fotos', 'pontoId', p.id)).sort((a, b) => a.tiradaEm - b.tiradaEm);
      if (!fotos.length) return toast('Este ponto ainda não tem fotos');
      const arquivos = fotos.map((f, i) => {
        let suf = f.tipo;
        if (f.tipo === 'medicao') { const k = p.medicoes.findIndex(m => m.fotoId === f.id); suf = `medicao-${String(k + 1).padStart(2, '0')}`; }
        return new File([f.blob], nomeArq(`${suf}${f.tipo === 'extra' ? '-' + (i + 1) : ''}`), { type: 'image/jpeg' });
      });
      await compartilharArquivos(arquivos, p.nome || 'Fotos');
    };
    if ($('#addExtra')) $('#addExtra').onclick = async () => {
      const file = await abrirCamera(`${p.nome || 'Ponto'} · Foto extra`);
      if (!file) return;
      p.extras = p.extras || [];
      p.extras.push(await novaFoto(p.id, 'extra', file));
      await salvarPonto(); render();
    };
    if ($('#addMed')) $('#addMed').onclick = async () => {
      await salvar.agora();
      const file = await abrirCamera(`${p.nome || 'Descidas'} · Medição ${p.medicoes.length + 1}`);
      const m = { id: uid(), valor: null, fotoId: null };
      if (file) m.fotoId = await novaFoto(p.id, 'medicao', file);
      p.medicoes.push(m);
      await salvarPonto();
      if (!p.gps) gps(true);
      await render();
      const inp = $(`[data-val="${p.medicoes.length - 1}"]`);
      if (inp) { inp.focus(); inp.scrollIntoView({ block: 'center' }); }
    };
    $$('[data-fotomed]').forEach(el => el.onclick = async () => {
      const i = +el.dataset.fotomed;
      const refazer = async () => {
        const file = await abrirCamera(`${p.nome || 'Descidas'} · Medição ${i + 1}`);
        if (!file) return;
        const antiga = p.medicoes[i].fotoId;
        p.medicoes[i].fotoId = await novaFoto(p.id, 'medicao', file);
        if (antiga) await db.del('fotos', antiga);
        await salvarPonto(); render();
      };
      const b = await fotoBlob(p.medicoes[i].fotoId);
      if (b) abrirVisor(b, nomeArq(`medicao-${String(i + 1).padStart(2, '0')}`), refazer);
      else refazer();
    });
    $$('[data-delmed]').forEach(el => el.onclick = async () => {
      const i = +el.dataset.delmed;
      if (!await confirmar(`Remover a medição ${i + 1}${p.medicoes[i].fotoId ? ' e a foto dela' : ''}?`, 'Remover')) return;
      const [m] = p.medicoes.splice(i, 1);
      if (m.fotoId) await db.del('fotos', m.fotoId);
      await salvarPonto(); render();
    });
    $('#btnGps').onclick = () => gps(false);
    $('#concluir').onclick = async (ev) => {
      const b = ev.currentTarget;
      await salvar.agora();
      const faltas = [];
      if (!p.nome) faltas.push('nome');
      if (p.tipo === 'aterramento') {
        if (p.resistencia == null) faltas.push('resistência');
        FOTOS_ATERRAMENTO.forEach(([k, rot]) => { if (!p.fotos?.[k]) faltas.push(`foto "${rot}"`); });
      } else {
        if (!p.medicoes.length) faltas.push('medições');
        if (p.medicoes.some(m => m.valor == null)) faltas.push('valor em alguma medição');
        if (p.medicoes.some(m => !m.fotoId)) faltas.push('foto em alguma medição');
      }
      if (faltas.length && !await confirmar(`Ainda falta: ${faltas.join(', ')}. Concluir mesmo assim?`, 'Concluir')) return;
      b.disabled = true; b.textContent = 'Salvando backup…';
      try {
        await backupPonto(p.id);
        toast(IOS ? 'Backup salvo ✓' : 'Backup salvo em Downloads ✓');
        location.hash = voltar;
      } catch (e) { toast('Erro no backup: ' + e.message, 5000); b.disabled = false; b.textContent = '✓ Concluir ponto (salva backup)'; }
      atualizarAviso();
    };
    $('#excluir').onclick = async () => {
      if (!await confirmar(`Excluir o ponto "${p.nome || 'sem nome'}" e as fotos dele?`, 'Excluir')) return;
      await excluirPontoDados(p.id);
      atualizarAviso();
      location.hash = voltar;
    };
  }

  await render();
  if (!p.gps) gps(true);
}

/* ---------- Configurações ---------- */
async function telaConfig() {
  cabecalho('Configurações', `Versão ${APP_VERSAO}`, '#/');
  const cfg = await getConfig();
  let persist = 'não suportado';
  let uso = '';
  try {
    if (navigator.storage?.persisted) persist = (await navigator.storage.persisted()) ? 'protegido ✓' : 'NÃO protegido';
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      uso = `${fmtNum(e.usage / 1048576, 1)} MB usados de ${fmtNum(e.quota / 1073741824, 1)} GB disponíveis`;
    }
  } catch (e) { /* ignora */ }

  const equip = (k, e) => `
    <div class="card" data-equip="${k}">
      <b>${esc(e.nome)}</b>
      <div class="grid2">
        <div><label>Marca</label><input name="marca" value="${esc(e.marca)}"></div>
        <div><label>Modelo</label><input name="modelo" value="${esc(e.modelo)}"></div>
        <div><label>Nº de série</label><input name="serie" value="${esc(e.serie)}"></div>
        <div><label>Certificado de calibração nº</label><input name="certificado" value="${esc(e.certificado)}"></div>
        <div><label>Data da calibração</label><input type="date" name="calibracao" value="${esc(e.calibracao)}"></div>
        <div><label>Validade</label><input type="date" name="validade" value="${esc(e.validade)}"></div>
      </div>
    </div>`;

  view().innerHTML = `
    <h2>Armazenamento</h2>
    <div class="card">
      <div>Dados no aparelho: <b>${esc(persist)}</b></div>
      <div class="dica">${esc(uso)}</div>
      <div class="dica">"Protegido" significa que o Android não apaga os dados sozinho, nem com pouco espaço.</div>
      <div class="acoes">
        <button class="btn ghost" id="importar">⬆ Restaurar backup (ZIP)</button>
      </div>
      <div class="dica">Use se os dados do app forem apagados: escolha os ZIPs da pasta Downloads.</div>
    </div>
    <h2>Responsável técnico</h2>
    <div class="card" id="formResp">
      <label>Nome</label><input name="nome" value="${esc(cfg.responsavel.nome)}">
      <div class="grid2">
        <div><label>Título</label><input name="titulo" value="${esc(cfg.responsavel.titulo)}"></div>
        <div><label>CREA</label><input name="crea" value="${esc(cfg.responsavel.crea)}"></div>
      </div>
    </div>
    <h2>Valores de referência</h2>
    <div class="card grid2" id="formRef">
      <div><label>Aterramento (Ω, máximo)</label><input name="refAterramento" inputmode="decimal" value="${String(cfg.refAterramento).replace('.', ',')}"></div>
      <div><label>Continuidade das descidas (mΩ, máximo)</label><input name="refContinuidade" inputmode="decimal" value="${String(cfg.refContinuidade).replace('.', ',')}"></div>
    </div>
    <h2>Equipamentos</h2>
    ${equip('terrometro', cfg.equipamentos.terrometro)}
    ${equip('milliohmimetro', cfg.equipamentos.milliohmimetro)}
    <div class="dica">Alterações salvas automaticamente.</div>
  `;

  const salvar = debounce(async () => {
    const c = await getConfig();
    $$('#formResp [name]').forEach(el => { c.responsavel[el.name] = el.value.trim(); });
    $$('#formRef [name]').forEach(el => { const v = num(el.value); if (v != null) c[el.name] = v; });
    $$('[data-equip]').forEach(card => {
      $$('[name]', card).forEach(el => { c.equipamentos[card.dataset.equip][el.name] = el.value.trim(); });
    });
    await salvarConfig(c);
  }, 400);
  window._salvarPendente = () => salvar.agora();
  $$('#view input').forEach(el => el.addEventListener('input', salvar));
  $('#importar').onclick = () => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.zip,application/zip'; inp.multiple = true;
    inp.onchange = async () => {
      let ok = 0;
      for (const f of inp.files) {
        try { const r = await importarZip(f); ok += r.pontos; }
        catch (e) { toast(`${f.name}: ${e.message}`, 5000); }
      }
      if (ok) toast(`${ok} ponto${ok === 1 ? '' : 's'} restaurado${ok === 1 ? '' : 's'} ✓`);
      atualizarAviso();
    };
    inp.click();
  };
}

/* ================= Roteamento ================= */
async function rotear() {
  if (window._salvarPendente) { try { await window._salvarPendente(); } catch (e) { /* */ } window._salvarPendente = null; }
  liberarUrls();
  window.scrollTo(0, 0);
  const h = location.hash || '#/';
  let m;
  try {
    if ((m = h.match(/^#\/insp\/(.+)$/))) await telaInspecao(m[1]);
    else if ((m = h.match(/^#\/ponto\/(.+)$/))) await telaPonto(m[1]);
    else if (h === '#/config') await telaConfig();
    else await telaInicio();
  } catch (e) {
    console.error(e);
    view().innerHTML = `<div class="card" style="color:var(--erro)">Erro: ${esc(e.message)}</div>`;
  }
  atualizarAviso();
}

async function iniciar() {
  atualizarRede();
  window.addEventListener('online', atualizarRede);
  window.addEventListener('offline', atualizarRede);
  window.addEventListener('hashchange', rotear);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && window._salvarPendente) window._salvarPendente();
  });
  $('#btnConfig').onclick = () => { location.hash = '#/config'; };
  $('#avisoPendente').onclick = () => { location.hash = '#/'; };
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch (e) { /* ignora */ }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW', e));
  }
  await rotear();
}
iniciar();
