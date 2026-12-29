'use strict';
const VERSION = '2.0';
const W = 1000, H = 1414; // tamaño interno de cada hoja
const COLORES = ['#1c2333', '#1f5fd1', '#d12f2f', '#1d8a4b', '#8b3fc4', '#e07b00'];
const LIBRE = { id: 'libre', nombre: 'Apuntes libres', color: '#8a8f9c' };
const app = document.getElementById('app'), dlg = document.getElementById('dlg');

/* ---------- base de datos (todo queda en la tablet) ---------- */
let db;
function abrirDB() {
  return new Promise((ok, mal) => {
    const r = indexedDB.open('apuntesU', 2);
    r.onupgradeneeded = e => {
      if (e.oldVersion < 1) {
        r.result.createObjectStore('materias', { keyPath: 'id' });
        r.result.createObjectStore('apuntes', { keyPath: 'id' });
      }
      r.result.createObjectStore('audio', { keyPath: 'id' }); // trozos de las grabaciones
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => mal(r.error);
  });
}
function tx(almacen, modo, fn) {
  return new Promise((ok, mal) => {
    const t = db.transaction(almacen, modo), r = fn(t.objectStore(almacen));
    t.oncomplete = () => ok(r && r.result);
    t.onerror = t.onabort = () => mal(t.error);
  });
}
const todos = a => tx(a, 'readonly', s => s.getAll());
const leer = (a, id) => tx(a, 'readonly', s => s.get(id));
const guardar = (a, v) => tx(a, 'readwrite', s => s.put(v));
const quitar = (a, id) => tx(a, 'readwrite', s => s.delete(id));

/* ---------- utilidades ---------- */
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const hoy = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const fechaLarga = f => new Date(f + 'T12:00').toLocaleDateString('es-PA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let tAviso;
function aviso(m) {
  const a = document.getElementById('aviso');
  a.textContent = m; a.className = 'ver';
  clearTimeout(tAviso); tAviso = setTimeout(() => a.className = '', 3000);
}
async function materia(id) { return id === 'libre' ? LIBRE : (await leer('materias', id)) || { id, nombre: 'Materia borrada', color: '#888' }; }
function modal(html) {
  dlg.innerHTML = html;
  if (!dlg.open) dlg.showModal();
  dlg.querySelectorAll('[data-cerrar]').forEach(b => b.onclick = () => dlg.close());
}
function confirmar(texto, si) {
  modal(`<p>${esc(texto)}</p><div class="botones"><button data-cerrar>Cancelar</button><button class="pri" id="si">Sí</button></div>`);
  dlg.querySelector('#si').onclick = () => { dlg.close(); si(); };
}

/* ---------- pantallas ---------- */
const ir = h => { location.hash = h; };
const cabecera = (titulo, atras, extra = '') => `<header>${atras ? '<button id="atras">← Inicio</button>' : ''}<h1>${esc(titulo)}</h1>${extra}</header>`;
function ponerAtras() { const b = document.getElementById('atras'); if (b) b.onclick = () => ir(''); }

async function inicio() {
  const materias = (await todos('materias')).sort((a, b) => a.nombre.localeCompare(b.nombre));
  const apuntes = await todos('apuntes');
  const activas = materias.filter(m => !m.archivada), viejas = materias.filter(m => m.archivada);
  const deHoy = apuntes.filter(a => a.fecha === hoy());
  const mapa = Object.fromEntries([...materias, LIBRE].map(m => [m.id, m]));
  const tarjeta = m => `<button class="tarjeta" style="--c:${m.color}" data-m="${m.id}"><b>${esc(m.nombre)}</b>
    <small>${esc([m.codigo, m.profe, m.horario].filter(Boolean).join(' · '))}</small>
    <small>${apuntes.filter(a => a.materiaId === m.id).length} apunte(s)</small></button>`;
  app.innerHTML = cabecera('Apuntes U', false) + `<main>
    <button class="pri grande" id="btnHoy">✏️ Apuntes de hoy</button>
    ${deHoy.length ? `<h2>Hoy, ${fechaLarga(hoy())}</h2>` + deHoy.map(a => `<div class="fila"><button data-a="${a.id}">${esc(mapa[a.materiaId]?.nombre)}: ${esc(a.titulo || 'sin título')} (${a.paginas.length} pág.)</button></div>`).join('') : ''}
    <h2>Mis materias</h2>
    <div class="rejilla">${activas.map(tarjeta).join('')}${tarjeta(LIBRE)}
      <button class="tarjeta" id="nueva"><b>＋ Agregar materia</b></button></div>
    ${viejas.length ? '<h2>Semestres anteriores (archivadas)</h2><div class="rejilla">' + viejas.map(tarjeta).join('') + '</div>' : ''}
    <h2>Respaldo</h2>
    <button id="exportar">Guardar respaldo</button> <button id="importar">Restaurar respaldo</button>
    <p class="vacio">Todo se guarda solo en esta tablet. Haz un respaldo cada semana (guarda apuntes y transcripciones, no los audios). Versión ${VERSION}</p></main>`;
  app.querySelector('#btnHoy').onclick = elegirMateria;
  app.querySelector('#nueva').onclick = () => editarMateria();
  app.querySelectorAll('[data-m]').forEach(b => b.onclick = () => ir('m/' + b.dataset.m));
  app.querySelectorAll('[data-a]').forEach(b => b.onclick = () => ir('a/' + b.dataset.a));
  app.querySelector('#exportar').onclick = exportar;
  app.querySelector('#importar').onclick = () => document.getElementById('fResp').click();
}

async function elegirMateria() {
  const lista = (await todos('materias')).filter(m => !m.archivada).concat(LIBRE);
  modal(`<h2>¿De qué vas a tomar apuntes?</h2><div class="lista">${lista.map(m => `<button style="--c:${m.color}" data-e="${m.id}">${esc(m.nombre)}</button>`).join('')}</div>
    <div class="botones"><button id="otra">＋ Agregar materia</button><button data-cerrar>Cancelar</button></div>`);
  dlg.querySelector('#otra').onclick = () => editarMateria();
  dlg.querySelectorAll('[data-e]').forEach(b => b.onclick = async () => {
    await salvarYa();
    const id = b.dataset.e;
    let a = (await todos('apuntes')).filter(x => x.materiaId === id && x.fecha === hoy()).pop();
    if (!a) a = await nuevoApunte(id);
    dlg.close(); ir('a/' + a.id);
  });
}
async function nuevoApunte(materiaId) {
  const a = { id: uid(), materiaId, fecha: hoy(), creado: Date.now(), titulo: '', estilo: 'rayas', paginas: [[]] };
  await guardar('apuntes', a);
  return a;
}

function editarMateria(m) {
  const d = m || { id: uid(), color: COLORES[1 + Math.floor(Math.random() * 5)] };
  const campo = (k, t) => `<label>${t}<input name="${k}" value="${esc(d[k])}"></label>`;
  modal(`<form><h2>${m ? 'Editar' : 'Nueva'} materia</h2>${campo('nombre', 'Nombre')}${campo('profe', 'Profe (opcional)')}${campo('codigo', 'Código (opcional)')}${campo('horario', 'Horario (opcional)')}
    <div class="botones"><button type="button" data-cerrar>Cancelar</button><button class="pri">Guardar</button></div></form>`);
  dlg.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (!f.nombre.trim()) return aviso('Ponle un nombre');
    await guardar('materias', { ...d, ...f });
    dlg.close(); pintar();
  };
}

async function verMateria(id) {
  const m = await materia(id);
  const lista = (await todos('apuntes')).filter(a => a.materiaId === id).sort((a, b) => b.creado - a.creado);
  app.innerHTML = cabecera(m.nombre, true) + `<main>
    <button class="pri grande" id="nuevo">＋ Nuevo apunte</button>
    ${lista.map(a => `<div class="fila"><button data-a="${a.id}"><b>${esc(a.titulo || 'Sin título')}</b><br>${fechaLarga(a.fecha)} · ${a.paginas.length} pág.${a.grabaciones?.length ? ' · 🎙 ' + a.grabaciones.length : ''}</button><button data-x="${a.id}">🗑</button></div>`).join('') || '<p class="vacio">Todavía no hay apuntes.</p>'}
    ${id === 'libre' ? '' : `<h2>Materia</h2><button id="editar">Editar datos</button> <button id="archivar">${m.archivada ? 'Volver a activar' : 'Archivar'}</button> <button id="borrar">Eliminar</button>`}</main>`;
  ponerAtras();
  app.querySelector('#nuevo').onclick = async () => ir('a/' + (await nuevoApunte(id)).id);
  app.querySelectorAll('[data-a]').forEach(b => b.onclick = () => ir('a/' + b.dataset.a));
  app.querySelectorAll('[data-x]').forEach(b => b.onclick = () => confirmar('¿Eliminar este apunte? No se puede recuperar.', async () => { await eliminarApunte(b.dataset.x); pintar(); }));
  if (id === 'libre') return;
  app.querySelector('#editar').onclick = () => editarMateria(m);
  app.querySelector('#archivar').onclick = async () => { await guardar('materias', { ...m, archivada: !m.archivada }); ir(''); };
  app.querySelector('#borrar').onclick = () => lista.length
    ? aviso('Tiene apuntes. Archívala, o elimina primero sus apuntes.')
    : confirmar('¿Eliminar la materia?', async () => { await quitar('materias', id); ir(''); });
}

/* ---------- respaldo ---------- */
async function exportar() {
  const datos = { app: 'apuntesU', materias: await todos('materias'), apuntes: await todos('apuntes') };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(datos)], { type: 'application/json' }));
  a.download = `Respaldo Apuntes U ${hoy()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  aviso('Respaldo guardado en Descargas');
}
document.getElementById('fResp').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (d.app !== 'apuntesU') throw 0;
    confirmar('Se agregarán los datos del respaldo. Si un apunte ya existe, se reemplaza por la copia del respaldo.', async () => {
      for (const m of d.materias) await guardar('materias', m);
      for (const a of d.apuntes) await guardar('apuntes', a);
      pintar(); aviso('Respaldo restaurado');
    });
  } catch { aviso('Ese archivo no es un respaldo válido'); }
};

/* ---------- grabaciones ---------- */
const LIMITE = 29 * 60 + 55; // un poco menos de 30 min, para el plan gratis de TurboScribe
let R = null, iniciando = false; // grabación en curso
const rango = id => IDBKeyRange.bound(id + '_', id + '_\uffff');
const trozosDe = id => tx('audio', 'readonly', s => s.getAll(rango(id)));
const borrarAudio = id => tx('audio', 'readwrite', s => s.delete(rango(id)));
const reloj = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0');
async function conApunte(id, fn) {
  const abierto = E && E.apunte.id === id;
  const a = abierto ? E.apunte : await leer('apuntes', id);
  if (!a) return;
  a.grabaciones = a.grabaciones || [];
  fn(a);
  await guardar('apuntes', a);
  marcarGrabar();
}
async function grabar() {
  if (R) return detener();
  if (iniciando || !E) return;
  iniciando = true;
  const apunteId = E.apunte.id;
  let flujo;
  try {
    flujo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
    const mime = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(flujo, { mimeType: mime, audioBitsPerSecond: 48000 });
    const m = await materia((await leer('apuntes', apunteId))?.materiaId || E.apunte.materiaId);
    const d = new Date(), dia = d.toLocaleDateString('es-PA', { weekday: 'long' });
    const hora = String(d.getHours()).padStart(2, '0') + 'h' + String(d.getMinutes()).padStart(2, '0');
    const g = { id: uid(), mime: rec.mimeType || mime, seg: 0, hayAudio: true, transcripcion: '' };
    await conApunte(apunteId, a => {
      g.nombre = `${m.nombre} ${dia} ${hoy()} ${hora} parte ${a.grabaciones.length + 1}`.replace(/[^\p{L}\p{N} ._-]/gu, ' ');
      a.grabaciones.push(g);
    });
    const yo = R = { rec, apunteId, id: g.id, inicio: Date.now(), materia: m.nombre, n: 0, cola: Promise.resolve() };
    rec.ondataavailable = e => {
      if (e.data.size) {
        const trozo = { id: g.id + '_' + String(yo.n++).padStart(5, '0'), datos: e.data };
        yo.cola = yo.cola.then(() => guardar('audio', trozo)).catch(() => { aviso('No se pudo guardar el audio. Revisa el espacio.'); detener(); });
      }
      revisarTiempo();
    };
    rec.onstop = async () => {
      flujo.getTracks().forEach(t => t.stop());
      clearInterval(yo.reloj); yo.pantalla?.release().catch(() => {});
      if (R === yo) R = null;
      await yo.cola;
      const seg = Math.min(LIMITE, Math.round((Date.now() - yo.inicio) / 1000));
      await conApunte(apunteId, a => { const x = a.grabaciones.find(x => x.id === g.id); if (x) x.seg = seg; });
      document.getElementById('grabando')?.remove();
      aviso(seg >= LIMITE ? 'Se cumplieron los 30 minutos. Toca Grabar para seguir.' : 'Grabación guardada');
      if (seg >= LIMITE) navigator.vibrate?.([300, 150, 300]);
    };
    flujo.getAudioTracks()[0].onended = () => { detener(); aviso('El micrófono se cortó. La grabación se guardó.'); };
    rec.start(5000);
    yo.reloj = setInterval(revisarTiempo, 1000);
    despierta();
    revisarTiempo();
  } catch (err) {
    flujo?.getTracks().forEach(t => t.stop());
    aviso(err?.name === 'NotAllowedError' ? 'Permite el micrófono para poder grabar' : 'No se pudo iniciar la grabación');
  } finally { iniciando = false; }
}
function detener() { if (R && R.rec.state !== 'inactive') R.rec.stop(); }
function revisarTiempo() {
  if (!R) return;
  const s = (Date.now() - R.inicio) / 1000;
  if (s >= LIMITE) return detener();
  let p = document.getElementById('grabando');
  if (!p) { p = document.createElement('button'); p.id = 'grabando'; p.onclick = detener; document.body.append(p); }
  p.textContent = `🔴 ${R.materia} ${reloj(s)} · Detener`;
  marcarGrabar();
}
async function despierta() { // mantiene la pantalla encendida mientras graba
  try { if (R) R.pantalla = await navigator.wakeLock?.request('screen'); } catch {}
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) despierta(); });
function marcarGrabar() {
  const b = document.getElementById('grabar'), l = document.getElementById('verGrab');
  if (b) b.textContent = R ? '⏹ Detener' : '🎙 Grabar';
  if (l && E) l.textContent = `📄 Grabaciones (${(E.apunte.grabaciones || []).length})`;
}

async function archivoDe(g) {
  const t = await trozosDe(g.id);
  if (!t.length) return null;
  const tipo = g.mime.split(';')[0];
  return new File(t.map(x => x.datos), g.nombre + (tipo === 'audio/mp4' ? '.m4a' : '.webm'), { type: tipo });
}
function descargar(f) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(f); a.download = f.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
async function verGrabaciones() {
  const id = E.apunte.id;
  const lista = E.apunte.grabaciones || [];
  const archivos = await Promise.all(lista.map(g => archivoDe(g)));
  modal(`<h2>Grabaciones y transcripciones</h2>${lista.map((g, i) => {
    const activa = R?.id === g.id;
    return `<section data-g="${g.id}"><b>${esc(g.nombre)}</b><br><small>${activa ? 'Grabando ahora' : archivos[i] ? (g.seg ? reloj(g.seg) + ' · ' : '') + (archivos[i].size / 1048576).toFixed(1) + ' MB' : 'Sin audio'}</small>
      ${!activa && archivos[i] ? `<div class="acciones"><button data-q="oir">▶ Escuchar</button><button data-q="bajar">⬇ Descargar</button><button data-q="borrar">Borrar audio</button></div>` : ''}
      <textarea placeholder="Pega aquí la transcripción">${esc(g.transcripcion)}</textarea>
      ${!activa ? '<button data-q="quitar">Eliminar todo (audio y texto)</button>' : ''}</section>`;
  }).join('') || '<p class="vacio">Todavía no hay grabaciones en este apunte.</p>'}
    <div class="botones"><button id="sinAudio">＋ Transcripción sin audio</button><button class="pri" data-cerrar>Listo</button></div>`);
  dlg.querySelector('#sinAudio').onclick = async () => {
    await conApunte(id, a => a.grabaciones.push({ id: uid(), nombre: `Transcripción ${a.grabaciones.length + 1}`, mime: '', seg: 0, hayAudio: false, transcripcion: '' }));
    verGrabaciones();
  };
  dlg.querySelectorAll('section').forEach((sec, i) => {
    const g = lista[i];
    sec.querySelector('textarea').oninput = e => { g.transcripcion = e.target.value; E.sucio = true; clearTimeout(E.t); E.t = setTimeout(salvarYa, 500); };
    sec.querySelectorAll('[data-q]').forEach(b => b.onclick = async () => {
      const q = b.dataset.q;
      if (q === 'bajar') { descargar(archivos[i]); aviso('Audio guardado en Descargas'); }
      else if (q === 'oir') {
        const au = document.createElement('audio');
        au.controls = true; au.autoplay = true; au.src = URL.createObjectURL(archivos[i]);
        b.replaceWith(au);
      } else if (q === 'borrar') confirmar('¿Borrar el audio? La transcripción se conserva.', async () => {
        await borrarAudio(g.id); await conApunte(id, () => { g.hayAudio = false; }); verGrabaciones();
      });
      else confirmar('¿Eliminar esta grabación y su transcripción?', async () => {
        await borrarAudio(g.id); await conApunte(id, a => { a.grabaciones = a.grabaciones.filter(x => x.id !== g.id); }); verGrabaciones();
      });
    });
  });
}
async function eliminarApunte(id) {
  if (R?.apunteId === id) detener();
  const a = await leer('apuntes', id);
  for (const g of a?.grabaciones || []) await borrarAudio(g.id);
  await quitar('apuntes', id);
}

/* ---------- editor ---------- */
let E = null; // estado del apunte abierto
const pref = { herr: 'lapiz', color: COLORES[0], grosor: 3, dedo: false };
const objs = () => E.apunte.paginas[E.pag];
function ponerObjs(v) { E.apunte.paginas[E.pag] = v; }
const historia = () => E.hist[E.pag] || (E.hist[E.pag] = { atras: [], adelante: [] });
function recordar(antes = objs().slice()) {
  const h = historia();
  h.atras.push(antes); if (h.atras.length > 100) h.atras.shift();
  h.adelante = [];
}
function cambiado() { E.sucio = true; clearTimeout(E.t); E.t = setTimeout(salvarYa, 500); botones(); }
async function salvarYa() {
  if (!E || !E.sucio) return;
  clearTimeout(E.t); E.sucio = false;
  try { await guardar('apuntes', E.apunte); }
  catch { E.sucio = true; aviso('No se pudo guardar. Revisa el espacio de la tablet.'); }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) salvarYa(); });
addEventListener('pagehide', salvarYa);

async function editor(id) {
  const apunte = await leer('apuntes', id);
  if (!apunte) return ir('');
  const m = await materia(apunte.materiaId);
  E = { apunte, pag: 0, hist: [], zoom: 1, sel: null, imgs: new Map(), sucio: false };
  const bh = (h, t) => `<button data-h="${h}">${t}</button>`;
  app.innerHTML = cabecera(m.nombre, true, '<button id="grabar">🎙 Grabar</button><button id="verGrab"></button><button id="cambiar">Guardar y cambiar materia</button>') + `
    <div id="barra">
      ${bh('lapiz', '✏️ Lápiz')}${bh('resaltar', '🖍 Resaltar')}${bh('borrar', '🧽 Borrar')}${bh('texto', '⌨️ Texto')}${bh('mover', '✋ Mover')}
      <button id="imagen">🖼 Imagen</button><span class="sep"></span>
      <button id="deshacer" title="Deshacer">↶</button><button id="rehacer" title="Rehacer">↷</button><button id="quitarSel">🗑 Quitar</button><span class="sep"></span>
      ${COLORES.map(c => `<button class="color" data-c="${c}" style="background:${c}" aria-label="color"></button>`).join('')}
      <select id="grosor"><option value="1.8">Fino</option><option value="3">Medio</option><option value="6">Grueso</option></select>
      <select id="estilo"><option value="blanco">Blanca</option><option value="rayas">Rayas</option><option value="cuadros">Cuadros</option></select>
      <button id="dedo">☝️ Dibujar con dedo</button>
      <button id="menos">−</button><button id="mas">＋</button>
    </div>
    <div id="zona"><div id="vista"><div id="hoja"><canvas id="lienzo"></canvas></div></div><div id="riel"><div id="pulgar"></div></div></div>
    <div id="pie"><input id="titulo" placeholder="Título o tema (opcional)" style="padding:10px;border:1px solid #c9d1e0;border-radius:8px">
      <button id="ant">◀</button><span id="num"></span><button id="sig">▶</button><button id="agregar">＋ Página</button><button id="quitarPag">Quitar página</button></div>`;
  ponerAtras();
  const $ = s => app.querySelector(s);
  $('#titulo').value = apunte.titulo;
  $('#titulo').oninput = e => { apunte.titulo = e.target.value; cambiado(); };
  $('#grabar').onclick = grabar;
  $('#verGrab').onclick = verGrabaciones;
  marcarGrabar();
  $('#cambiar').onclick = async () => { detener(); await salvarYa(); aviso('Guardado'); elegirMateria(); };
  app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => { pref.herr = b.dataset.h; E.sel = null; dibujarTodo(); });
  app.querySelectorAll('[data-c]').forEach(b => b.onclick = () => {
    pref.color = b.dataset.c;
    const o = E.sel;
    if (o && o.t === 't') { recordar(); reemplazar(o, { ...o, color: pref.color }); cambiado(); dibujarTodo(); } else botones();
  });
  $('#grosor').value = pref.grosor; $('#grosor').onchange = e => pref.grosor = +e.target.value;
  $('#estilo').value = apunte.estilo; $('#estilo').onchange = e => { apunte.estilo = e.target.value; cambiado(); medir(); };
  $('#dedo').onclick = () => { pref.dedo = !pref.dedo; botones(); };
  $('#mas').onclick = () => { E.zoom = Math.min(3, E.zoom * 1.25); medir(); };
  $('#menos').onclick = () => { E.zoom = Math.max(.5, E.zoom / 1.25); medir(); };
  $('#imagen').onclick = () => document.getElementById('fImg').click();
  $('#deshacer').onclick = () => saltar('atras', 'adelante');
  $('#rehacer').onclick = () => saltar('adelante', 'atras');
  $('#quitarSel').onclick = () => { if (!E.sel) return; recordar(); ponerObjs(objs().filter(o => o !== E.sel)); E.sel = null; cambiado(); dibujarTodo(); };
  $('#ant').onclick = () => irPagina(E.pag - 1);
  $('#sig').onclick = () => irPagina(E.pag + 1);
  $('#agregar').onclick = () => { apunte.paginas.splice(E.pag + 1, 0, []); E.hist.splice(E.pag + 1, 0, undefined); cambiado(); irPagina(E.pag + 1); };
  $('#quitarPag').onclick = () => confirmar('¿Quitar esta página y todo lo que tiene?', () => {
    if (apunte.paginas.length === 1) { recordar(); ponerObjs([]); }
    else { apunte.paginas.splice(E.pag, 1); E.hist.splice(E.pag, 1); }
    cambiado(); irPagina(Math.min(E.pag, apunte.paginas.length - 1));
  });
  gestos($('#vista'), $('#hoja'));
  barraLateral($('#vista'), $('#riel'));
  medir();
}
function irPagina(n) {
  if (n < 0 || n >= E.apunte.paginas.length) return;
  E.pag = n; E.sel = null;
  document.getElementById('vista').scrollTop = 0;
  dibujarTodo();
}
function saltar(de, a) {
  const h = historia();
  if (!h[de].length) return;
  h[a].push(objs().slice()); ponerObjs(h[de].pop());
  E.sel = null; cambiado(); dibujarTodo();
}
function reemplazar(viejo, nuevo) {
  ponerObjs(objs().map(o => o === viejo ? nuevo : o));
  if (E.sel === viejo) E.sel = nuevo;
}

function medir() {
  const v = document.getElementById('vista'), h = document.getElementById('hoja');
  if (!v || !E) return;
  const ancho = Math.min(v.clientWidth - 28, 1100) * E.zoom;
  E.k = ancho / W;
  h.style.width = ancho + 'px'; h.style.height = H * E.k + 'px';
  h.style.setProperty('--r', 40 * E.k + 'px');
  h.className = E.apunte.estilo;
  const c = document.getElementById('lienzo');
  E.dpr = Math.min(devicePixelRatio || 1, 2, 4096 / (H * E.k));
  c.width = ancho * E.dpr; c.height = H * E.k * E.dpr;
  dibujarTodo();
  moverPulgar();
}
function moverPulgar() {
  const v = document.getElementById('vista'), r = document.getElementById('riel'), p = document.getElementById('pulgar');
  if (!v || !r) return;
  const alto = Math.max(60, r.clientHeight * Math.min(1, v.clientHeight / v.scrollHeight));
  p.style.height = alto + 'px';
  p.style.top = (r.clientHeight - alto) * v.scrollTop / Math.max(1, v.scrollHeight - v.clientHeight) + 'px';
}
function barraLateral(v, r) {
  const ir = e => {
    const c = r.getBoundingClientRect(), alto = document.getElementById('pulgar').offsetHeight;
    const u = Math.max(0, Math.min(1, (e.clientY - c.top - alto / 2) / Math.max(1, c.height - alto)));
    v.scrollTop = u * (v.scrollHeight - v.clientHeight);
  };
  r.onpointerdown = e => { r.setPointerCapture(e.pointerId); document.activeElement?.blur(); ir(e); };
  r.onpointermove = e => { if (r.hasPointerCapture(e.pointerId)) ir(e); };
  v.onscroll = moverPulgar;
}
addEventListener('resize', () => { if (E) medir(); });

function ctx() {
  const c = document.getElementById('lienzo').getContext('2d');
  c.setTransform(E.k * E.dpr, 0, 0, E.k * E.dpr, 0, 0);
  c.lineCap = c.lineJoin = 'round';
  return c;
}
function trazo(c, s) {
  const p = s.p;
  c.strokeStyle = s.c;
  c.globalAlpha = s.h ? .35 : 1;
  if (s.h) {
    c.lineWidth = s.w; c.beginPath(); c.moveTo(p[0], p[1]);
    for (let i = 3; i < p.length; i += 3) c.lineTo(p[i], p[i + 1]);
    if (p.length === 3) c.lineTo(p[0] + .1, p[1]);
    c.stroke();
  } else {
    for (let i = p.length > 3 ? 3 : 0; i < p.length; i += 3) {
      const j = i ? i - 3 : 0;
      c.lineWidth = s.w * (.5 + p[i + 2]);
      c.beginPath(); c.moveTo(p[j], p[j + 1]); c.lineTo(p[i] + .05, p[i + 1]); c.stroke();
    }
  }
  c.globalAlpha = 1;
}
function imagenDe(o) {
  let im = E.imgs.get(o.src);
  if (!im) { im = new Image(); im.onload = () => { if (E) pintarLienzo(); }; im.src = o.src; E.imgs.set(o.src, im); }
  return im;
}
function pintarLienzo() {
  const c = ctx();
  c.clearRect(0, 0, W, H);
  for (const o of objs()) if (o.t === 'i') { const im = imagenDe(o); if (im.complete && im.naturalWidth) c.drawImage(im, o.x, o.y, o.w, o.h); }
  for (const o of objs()) if (o.t === 's') trazo(c, o);
}
function dibujarTodo() {
  pintarLienzo();
  const h = document.getElementById('hoja');
  h.querySelectorAll('.caja,.marco').forEach(e => e.remove());
  h.classList.toggle('editable', pref.herr === 'texto' || pref.herr === 'mover');
  objs().filter(o => o.t === 't').forEach(o => crearCaja(h, o));
  marco();
  botones();
}
function crearCaja(h, o) {
  const d = document.createElement('div'), t = document.createElement('textarea');
  d.className = 'caja';
  const colocar = v => Object.assign(d.style, { left: v.x * E.k + 'px', top: v.y * E.k + 'px', width: v.w + 'px', transform: `scale(${E.k})`, color: v.color, fontSize: v.size + 'px' });
  colocar(o);
  t.value = o.text; t.rows = 1; t.readOnly = pref.herr !== 'texto';
  d.append(t); h.append(d);
  const ajustar = () => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };
  ajustar();
  let actual = o, antes = null;
  t.onfocus = () => { antes = objs().slice(); E.sel = actual; botones(); };
  t.oninput = () => {
    if (antes) { recordar(antes); antes = null; }
    const n = { ...actual, text: t.value };
    reemplazar(actual, n); actual = n; E.sel = n;
    ajustar(); cambiado();
  };
  t.onblur = () => {
    if (!t.value.trim() && objs().includes(actual)) { ponerObjs(objs().filter(x => x !== actual)); if (E.sel === actual) E.sel = null; d.remove(); cambiado(); }
  };
  return t;
}
function limites(o) {
  if (o.t === 'i') return o;
  if (o.t === 't') {
    const d = [...document.querySelectorAll('.caja')][objs().filter(x => x.t === 't').indexOf(o)];
    return { x: o.x, y: o.y, w: o.w, h: d ? d.offsetHeight : o.size * 2 };
  }
}
function marco() {
  document.querySelector('.marco')?.remove();
  if (pref.herr !== 'mover' || !E.sel) return;
  const b = limites(E.sel); if (!b) return;
  const m = document.createElement('div');
  m.className = 'marco'; m.innerHTML = '<i></i>';
  Object.assign(m.style, { left: b.x * E.k + 'px', top: b.y * E.k + 'px', width: b.w * E.k + 'px', height: b.h * E.k + 'px' });
  document.getElementById('hoja').append(m);
}
function botones() {
  if (!E || !document.getElementById('barra')) return;
  app.querySelectorAll('[data-h]').forEach(b => b.classList.toggle('on', b.dataset.h === pref.herr));
  app.querySelectorAll('[data-c]').forEach(b => b.classList.toggle('on', b.dataset.c === pref.color));
  document.getElementById('dedo').classList.toggle('on', pref.dedo);
  document.getElementById('deshacer').disabled = !historia().atras.length;
  document.getElementById('rehacer').disabled = !historia().adelante.length;
  document.getElementById('quitarSel').disabled = !E.sel;
  document.getElementById('num').textContent = `Página ${E.pag + 1} de ${E.apunte.paginas.length}`;
}

/* Distancia de un punto a un trazo, para el borrador */
function toca(s, x, y, r) {
  const p = s.p;
  for (let i = 0; i < p.length; i += 3) {
    const j = i + 3 < p.length ? i + 3 : i;
    const dx = p[j] - p[i], dy = p[j + 1] - p[i + 1], l = dx * dx + dy * dy;
    const u = l ? Math.max(0, Math.min(1, ((x - p[i]) * dx + (y - p[i + 1]) * dy) / l)) : 0;
    if (Math.hypot(x - p[i] - u * dx, y - p[i + 1] - u * dy) <= r + s.w / 2) return true;
  }
  return false;
}

/* El lápiz (o mouse) escribe; el dedo desplaza y con dos dedos hace zoom */
function gestos(vista, hoja) {
  const dedos = new Map();
  let act = null, pellizco = 0;
  const punto = e => { const r = hoja.getBoundingClientRect(); return [(e.clientX - r.left) / E.k, (e.clientY - r.top) / E.k]; };
  const r1 = n => Math.round(n * 10) / 10;

  vista.addEventListener('pointerdown', e => {
    const enTexto = e.target.tagName === 'TEXTAREA';
    if (e.pointerType === 'touch') {
      if (act?.pen) return; // la palma apoyada mientras escribe el lápiz
      if (e.isPrimary) dedos.clear();
      dedos.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, movio: false, caja: enTexto, dentro: hoja.contains(e.target) });
      try { vista.setPointerCapture(e.pointerId); } catch {}
      if (!pref.dedo) return; // un toque sin arrastrar se atiende al levantar el dedo
      if (dedos.size > 1) { cancelar(); return; }
    } else {
      dedos.clear();
      if (act?.touch) cancelar(); // el lápiz manda sobre el dedo
    }
    if (act) return;
    if (pref.herr === 'texto' && enTexto) return;
    if (!hoja.contains(e.target) && pref.herr !== 'mover') return;
    e.preventDefault();
    document.activeElement?.blur();
    vista.setPointerCapture(e.pointerId);
    const [x, y] = punto(e);
    const boton = e.buttons & 32 || e.button === 5; // borrador del lápiz
    const herr = boton ? 'borrar' : pref.herr;
    if (herr === 'lapiz' || herr === 'resaltar') {
      const h = herr === 'resaltar';
      act = { id: e.pointerId, tipo: 'trazo', s: { t: 's', c: pref.color, w: h ? pref.grosor * 8 : pref.grosor, h, p: [r1(x), r1(y), e.pressure || .5] } };
    } else if (herr === 'borrar') {
      act = { id: e.pointerId, tipo: 'borrar', antes: objs().slice(), hubo: false };
      borrarEn(x, y);
    } else if (herr === 'texto') {
      act = { id: e.pointerId, tipo: 'texto', x, y };
    } else mover(e, x, y);
    if (act) { act.pen = e.pointerType === 'pen'; act.touch = e.pointerType === 'touch'; }
  });

  function cancelar() {
    if (!act) return;
    if (act.antes) ponerObjs(act.antes);
    act = null; E.sel = null; dibujarTodo();
  }

  function borrarEn(x, y) {
    const sobre = o => { const l = limites(o); return x >= l.x - 8 && x <= l.x + l.w + 8 && y >= l.y - 8 && y <= l.y + l.h + 8; };
    const fuera = objs().filter(o => (o.t === 's' && toca(o, x, y, 12)) || (o.t === 't' && sobre(o)));
    if (!fuera.length) return;
    ponerObjs(objs().filter(o => !fuera.includes(o))); act.hubo = true;
    if (fuera.some(o => o.t === 't')) dibujarTodo(); else pintarLienzo();
  }
  function mover(e, x, y) {
    const b = E.sel && limites(E.sel);
    if (b && Math.hypot(x - b.x - b.w, y - b.y - b.h) < 24 / E.k) {
      act = { id: e.pointerId, tipo: 'tam', o: E.sel, x, y, antes: objs().slice() };
      return;
    }
    const dentro = o => { const l = limites(o); return l ? x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h : toca(o, x, y, 14); };
    const orden = [...objs().filter(o => o.t === 'i'), ...objs().filter(o => o.t === 's'), ...objs().filter(o => o.t === 't')];
    E.sel = orden.reverse().find(dentro) || null;
    dibujarTodo();
    if (E.sel) act = { id: e.pointerId, tipo: 'mover', o: E.sel, x, y, alto: limites(E.sel)?.h || 0, antes: objs().slice() };
  }

  vista.addEventListener('pointermove', e => {
    const d = dedos.get(e.pointerId);
    if (d && act?.id !== e.pointerId) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 8) d.movio = true;
      if (d.movio) { vista.scrollLeft -= (e.clientX - d.x) / dedos.size; vista.scrollTop -= (e.clientY - d.y) / dedos.size; }
      d.x = e.clientX; d.y = e.clientY;
      if (dedos.size === 2) {
        const [a, b] = [...dedos.values()], dist = Math.hypot(a.x - b.x, a.y - b.y);
        a.movio = b.movio = true;
        if (!pellizco) pellizco = dist;
        else if (Math.abs(dist / pellizco - 1) > .08) {
          E.zoom = Math.max(.5, Math.min(3, E.zoom * dist / pellizco));
          pellizco = dist; document.activeElement?.blur(); medir();
        }
      }
      return;
    }
    if (!act || e.pointerId !== act.id) return;
    const eventos = e.getCoalescedEvents?.();
    for (const ev of eventos && eventos.length ? eventos : [e]) {
      const [x, y] = punto(ev);
      if (act.tipo === 'trazo') {
        const s = act.s, n = s.p.length;
        s.p.push(r1(x), r1(y), ev.pressure || .5);
        if (!s.h) trazo(ctx(), { ...s, p: s.p.slice(n - 3) });
      } else if (act.tipo === 'borrar') borrarEn(x, y);
    }
    if (act.tipo === 'trazo' && act.s.h) { pintarLienzo(); trazo(ctx(), act.s); }
    if (act.tipo === 'mover' || act.tipo === 'tam') {
      const [x, y] = punto(e), dx = x - act.x, dy = y - act.y, o = act.o, alto = act.alto;
      let n;
      if (act.tipo === 'mover') n = o.t === 's' ? { ...o, p: o.p.map((v, i) => i % 3 === 0 ? v + dx : i % 3 === 1 ? v + dy : v) } : { ...o, x: Math.max(0, Math.min(W - o.w, o.x + dx)), y: Math.max(0, Math.min(H - alto, o.y + dy)) };
      else if (o.t === 'i') { const w = Math.max(60, Math.min(o.w + dx, W - o.x, (H - o.y) * o.w / o.h)); n = { ...o, w, h: o.h * w / o.w }; }
      else if (o.t === 't') n = { ...o, w: Math.max(100, o.w + dx), size: Math.max(14, Math.min(80, o.size + dy / 6)) };
      else return;
      reemplazar(act.actual || o, n); act.actual = n;
      dibujarTodo();
    }
  });

  const fin = e => {
    const d = dedos.get(e.pointerId);
    if (d) { dedos.delete(e.pointerId); pellizco = 0; }
    if (d && act?.id !== e.pointerId) {
      if (!pref.dedo && !d.movio && e.type === 'pointerup' && !d.caja && d.dentro) {
        const [x, y] = punto(e);
        if (pref.herr === 'texto') nuevaCaja(x, y);
        else if (pref.herr === 'mover') { act = null; mover(e, x, y); act = null; }
      }
      return;
    }
    if (!act || e.pointerId !== act.id) return;
    const a = act; act = null;
    if (a.tipo === 'trazo') { recordar(); ponerObjs([...objs(), a.s]); pintarLienzo(); cambiado(); }
    else if (a.tipo === 'borrar' && a.hubo) { recordar(a.antes); E.sel = null; cambiado(); }
    else if ((a.tipo === 'mover' || a.tipo === 'tam') && a.actual) { recordar(a.antes); cambiado(); }
    else if (a.tipo === 'texto' && e.type === 'pointerup') nuevaCaja(a.x, a.y);
  };
  // evita que el "clic fantasma" del dedo cierre el cuadro de texto recién creado
  vista.addEventListener('touchend', e => { if (e.target.tagName !== 'TEXTAREA' && e.cancelable) e.preventDefault(); }, { passive: false });
  vista.addEventListener('pointerup', fin);
  vista.addEventListener('pointercancel', fin);

  function nuevaCaja(x, y) {
    const w = Math.min(500, W - x - 10);
    const o = { t: 't', x: Math.min(x, W - 200), y: Math.max(0, y - 20), w: Math.max(190, w), size: 28, color: pref.color, text: '' };
    const antes = objs().slice();
    ponerObjs([...antes, o]);
    const t = crearCaja(hoja, o);
    t.focus();
    // la creación se registra al escribir la primera letra
    botones();
  }
}

document.getElementById('fImg').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f || !E) return;
  try {
    const bm = await createImageBitmap(f);
    const k = Math.min(1, 1600 / Math.max(bm.width, bm.height));
    const c = document.createElement('canvas');
    c.width = bm.width * k; c.height = bm.height * k;
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(bm, 0, 0, c.width, c.height);
    const escala = Math.min(600 / c.width, 700 / c.height);
    const v = document.getElementById('vista');
    const o = { t: 'i', x: 100, y: Math.min(v.scrollTop / E.k + 60, H - c.height * escala), w: c.width * escala, h: c.height * escala, src: c.toDataURL('image/jpeg', .85) };
    recordar(); ponerObjs([...objs(), o]);
    pref.herr = 'mover'; E.sel = o; cambiado(); dibujarTodo();
  } catch { aviso('No se pudo abrir esa imagen'); }
};

/* ---------- navegación ---------- */
async function pintar() {
  await salvarYa();
  E = null;
  const [vista, id] = location.hash.slice(1).split('/');
  if (vista === 'm') await verMateria(id);
  else if (vista === 'a') await editor(id);
  else await inicio();
}
addEventListener('hashchange', () => { if (dlg.open) dlg.close(); pintar(); });

(async () => {
  db = await abrirDB();
  navigator.storage?.persist?.();
  await pintar();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})().catch(e => { app.textContent = 'No se pudo abrir la app: ' + e; });
