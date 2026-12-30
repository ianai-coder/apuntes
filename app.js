'use strict';
const VERSION = '5.0';
const W = 1000, H = 1414; // tamaño interno de cada hoja
const COLORES = ['#1c2333', '#1f5fd1', '#d12f2f', '#1d8a4b', '#8b3fc4', '#e07b00'];
const LIBRE = { id: 'libre', nombre: 'Apuntes libres', color: '#8a8f9c' };
const app = document.getElementById('app'), dlg = document.getElementById('dlg');

/* ---------- base de datos (todo queda en la tablet) ---------- */
let db;
function abrirDB() {
  return new Promise((ok, mal) => {
    const r = indexedDB.open('apuntesU', 3);
    r.onupgradeneeded = e => {
      if (e.oldVersion < 1) {
        r.result.createObjectStore('materias', { keyPath: 'id' });
        r.result.createObjectStore('apuntes', { keyPath: 'id' });
      }
      if (e.oldVersion < 2) r.result.createObjectStore('audio', { keyPath: 'id' }); // trozos de las grabaciones
      r.result.createObjectStore('eventos', { keyPath: 'id' });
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
  const ahora = claseAhora(activas);
  app.innerHTML = cabecera('Apuntes U', false) + menu('') + `<main>
    <button class="pri grande" id="btnHoy">✏️ Apuntes de hoy</button>
    ${ahora ? `<button class="grande" id="ahora" style="border-left:10px solid ${ahora.m.color}">Según tu horario: ${esc(ahora.m.nombre)} (${ahora.c.i} a ${ahora.c.f})</button>` : ''}
    ${deHoy.length ? `<h2>Hoy, ${fechaLarga(hoy())}</h2>` + deHoy.map(a => `<div class="fila"><button data-a="${a.id}">${esc(mapa[a.materiaId]?.nombre)}: ${esc(a.titulo || 'sin título')} (${a.paginas.length} pág.)</button></div>`).join('') : ''}
    <h2>Mis materias</h2>
    <div class="rejilla">${activas.map(tarjeta).join('')}${tarjeta(LIBRE)}
      <button class="tarjeta" id="nueva"><b>＋ Agregar materia</b></button></div>
    ${viejas.length ? '<h2>Semestres anteriores (archivadas)</h2><div class="rejilla">' + viejas.map(tarjeta).join('') + '</div>' : ''}
    <h2>Respaldo</h2>
    <button id="exportar">Guardar respaldo</button> <button id="importar">Restaurar respaldo</button>
    <p class="vacio">Todo se guarda solo en esta tablet. Haz un respaldo cada semana (guarda apuntes y transcripciones, no los audios). Versión ${VERSION}</p></main>`;
  app.querySelector('#btnHoy').onclick = elegirMateria;
  ponerMenu();
  if (ahora) app.querySelector('#ahora').onclick = () => abrirHoy(ahora.m.id);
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
    dlg.close(); abrirHoy(b.dataset.e);
  });
}
async function abrirHoy(id) {
  await salvarYa();
  let a = (await todos('apuntes')).filter(x => x.materiaId === id && x.fecha === hoy()).sort((x, y) => x.creado - y.creado).pop();
  if (!a) a = await nuevoApunte(id);
  ir('a/' + a.id);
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

/* ---------- menú, calendario, horario y eventos ---------- */
const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const diaSemana = f => (new Date(f + 'T12:00').getDay() + 6) % 7; // 0 = lunes
const menu = activo => `<nav>${[['', '🏠 Inicio'], ['cal', '📅 Calendario'], ['horario', '🕒 Horario'], ['eventos', '📌 Eventos'], ['drive', '☁️ Sincronizar']].map(([h, t]) => `<button data-ir="${h}" class="${h === activo ? 'on' : ''}">${t}</button>`).join('')}</nav>`;
function ponerMenu() { app.querySelectorAll('[data-ir]').forEach(b => b.onclick = () => ir(b.dataset.ir)); }
const porNombre = async () => (await todos('materias')).sort((a, b) => a.nombre.localeCompare(b.nombre));
const clasesDe = (materias, dia) => materias.filter(m => !m.archivada).flatMap(m => (m.clases || []).filter(c => c.d === dia).map(c => ({ m, c }))).sort((a, b) => a.c.i.localeCompare(b.c.i));
function claseAhora(materias) {
  const t = new Date().toTimeString().slice(0, 5);
  return clasesDe(materias, diaSemana(hoy())).find(x => x.c.i <= t && t < x.c.f);
}
const detalleClase = ({ m, c }) => [m.profe, m.codigo, c.aula].filter(Boolean).join(' · ');

async function verHorario() {
  const materias = await porNombre();
  app.innerHTML = cabecera('Mi horario', true) + menu('horario') + `<main>
    <button class="pri grande" id="nueva">＋ Agregar clase al horario</button>
    <div class="semana">${DIAS.map((d, i) => `<div><h2>${d}</h2>${clasesDe(materias, i).map(x => `<button class="tarjeta clase" style="--c:${x.m.color}" data-c="${x.m.id}|${x.m.clases.indexOf(x.c)}"><b>${esc(x.m.nombre)}</b><small>${x.c.i} a ${x.c.f}</small><small>${esc(detalleClase(x))}</small></button>`).join('') || '<p class="vacio">Libre</p>'}</div>`).join('')}</div></main>`;
  ponerAtras(); ponerMenu();
  const activas = materias.filter(m => !m.archivada);
  app.querySelector('#nueva').onclick = () => activas.length ? editarClase(activas) : aviso('Primero agrega tus materias en Inicio');
  app.querySelectorAll('[data-c]').forEach(b => b.onclick = () => {
    const [id, n] = b.dataset.c.split('|');
    editarClase(activas, activas.find(m => m.id === id), +n);
  });
}
function editarClase(materias, m, n) {
  const c = m ? m.clases[n] : { d: 0, i: '07:00', f: '08:00', aula: '' };
  modal(`<form><h2>${m ? 'Editar' : 'Nueva'} clase</h2>
    <label>Materia<select name="m">${materias.map(x => `<option value="${x.id}" ${x.id === m?.id ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('')}</select></label>
    <label>Día<select name="d">${DIAS.map((d, i) => `<option value="${i}" ${i === c.d ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
    <label>Empieza<input type="time" name="i" value="${c.i}" required></label><label>Termina<input type="time" name="f" value="${c.f}" required></label>
    <label>Salón (opcional)<input name="aula" value="${esc(c.aula)}"></label>
    <div class="botones">${m ? '<button type="button" id="quitarClase">Quitar</button>' : ''}<button type="button" data-cerrar>Cancelar</button><button class="pri">Guardar</button></div></form>`);
  const sacar = async () => { if (m) await guardar('materias', { ...m, clases: m.clases.filter((_, i) => i !== n) }); };
  dlg.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (f.f <= f.i) return aviso('La hora final debe ser después del inicio');
    await sacar();
    const destino = await leer('materias', f.m);
    await guardar('materias', { ...destino, clases: [...(destino.clases || []), { d: +f.d, i: f.i, f: f.f, aula: f.aula }] });
    dlg.close(); pintar();
  };
  if (m) dlg.querySelector('#quitarClase').onclick = async () => { await sacar(); dlg.close(); pintar(); };
}

const faltan = f => Math.round((new Date(f + 'T12:00') - new Date(hoy() + 'T12:00')) / 86400000);
function tarjetaEvento(v, mapa) {
  const m = mapa[v.materiaId], n = faltan(v.fecha);
  return `<button class="tarjeta evento" style="--c:${m?.color || '#8a8f9c'}" data-v="${v.id}"><b>${esc(v.titulo)}</b>
    <small>${fechaLarga(v.fecha)}${v.hora ? ', ' + v.hora : ''} · ${n === 0 ? 'HOY' : n === 1 ? 'mañana' : n > 1 ? 'faltan ' + n + ' días' : 'ya pasó'}</small>
    <small>${esc([m?.nombre, v.profe].filter(Boolean).join(' · '))}</small>
    <small>${v.dicho ? 'Dicho el ' + fechaLarga(v.dicho) : ''}</small>${v.nota ? `<small>${esc(v.nota)}</small>` : ''}</button>`;
}
async function editarEvento(v, base = {}) {
  const materias = (await porNombre()).filter(m => !m.archivada || m.id === v?.materiaId);
  const d = v || { id: uid(), titulo: '', fecha: hoy(), hora: '', materiaId: '', profe: '', dicho: hoy(), nota: '', ...base };
  const campo = (k, t, tipo = 'text', extra = '') => `<label>${t}<input type="${tipo}" name="${k}" value="${esc(d[k])}" ${extra}></label>`;
  modal(`<form><h2>${v ? 'Editar' : 'Nuevo'} evento</h2>${campo('titulo', '¿Qué es?', 'text', 'required')}${campo('fecha', 'Fecha del evento', 'date', 'required')}${campo('hora', 'Hora (opcional)', 'time')}
    <label>Materia<select name="materiaId"><option value="">Ninguna</option>${materias.map(m => `<option value="${m.id}" ${m.id === d.materiaId ? 'selected' : ''}>${esc(m.nombre)}</option>`).join('')}</select></label>
    ${campo('profe', 'Profe (opcional)')}${campo('dicho', 'Día en que se dijo', 'date')}${campo('nota', 'Detalle (opcional)')}
    <div class="botones">${v ? '<button type="button" id="quitarEv">Eliminar</button>' : ''}<button type="button" data-cerrar>Cancelar</button><button class="pri">Guardar</button></div></form>`);
  const sel = dlg.querySelector('[name=materiaId]'), profe = dlg.querySelector('[name=profe]');
  sel.onchange = () => { profe.value = materias.find(m => m.id === sel.value)?.profe || ''; };
  dlg.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    await guardar('eventos', { ...d, ...Object.fromEntries(new FormData(e.target)) });
    dlg.close(); aviso('Evento guardado'); if (!E) pintar();
  };
  if (v?.id.startsWith('cal_')) { // viene de Google Calendar
    dlg.querySelector('h2').textContent = 'Evento de Google Calendar';
    dlg.querySelector('h2').insertAdjacentHTML('afterend', '<p class="vacio">Para cambiarlo o borrarlo, hazlo en Calendar o pídeselo a Zapia.</p>');
    dlg.querySelectorAll('input,select').forEach(x => x.disabled = true);
    dlg.querySelector('#quitarEv').remove(); dlg.querySelector('.botones .pri').remove();
    return;
  }
  if (v) dlg.querySelector('#quitarEv').onclick = () => confirmar('¿Eliminar este evento?', async () => { await quitar('eventos', v.id); pintar(); });
}
function tocarEventos(lista) { app.querySelectorAll('[data-v]').forEach(b => b.onclick = () => editarEvento(lista.find(v => v.id === b.dataset.v))); }
const ordenar = l => l.sort((a, b) => (a.fecha + (a.hora || '')).localeCompare(b.fecha + (b.hora || '')));

async function verEventos() {
  const lista = ordenar(await todos('eventos'));
  const mapa = Object.fromEntries((await porNombre()).map(m => [m.id, m]));
  const vienen = lista.filter(v => v.fecha >= hoy()), pasados = lista.filter(v => v.fecha < hoy()).reverse();
  app.innerHTML = cabecera('Eventos próximos', true) + menu('eventos') + `<main>
    <button class="pri grande" id="nuevo">＋ Agregar evento</button>
    <p><button id="pegar">Pegar avisos de Zapia</button></p>
    <div class="rejilla">${vienen.map(v => tarjetaEvento(v, mapa)).join('') || '<p class="vacio">No hay eventos próximos.</p>'}</div>
    ${pasados.length ? '<details><summary>Eventos pasados</summary><div class="rejilla">' + pasados.map(v => tarjetaEvento(v, mapa)).join('') + '</div></details>' : ''}</main>`;
  ponerAtras(); ponerMenu(); tocarEventos(lista);
  app.querySelector('#nuevo').onclick = () => editarEvento();
  app.querySelector('#pegar').onclick = pegarAvisos;
}

async function verCalendario(dia) {
  dia = /^\d{4}-\d\d-\d\d$/.test(dia) ? dia : hoy();
  const materias = await porNombre(), mapa = Object.fromEntries([...materias, LIBRE].map(m => [m.id, m]));
  const apuntes = await todos('apuntes'), eventos = ordenar(await todos('eventos'));
  const [a, m] = dia.split('-').map(Number);
  const iso = d => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  const primero = iso(new Date(Date.UTC(a, m - 1, 1))), dias = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const celdas = '<span></span>'.repeat(diaSemana(primero)) + Array.from({ length: dias }, (_, i) => {
    const f = dia.slice(0, 8) + String(i + 1).padStart(2, '0');
    const na = apuntes.some(x => x.fecha === f), ne = eventos.some(x => x.fecha === f);
    return `<button data-d="${f}" class="${f === dia ? 'on' : ''} ${f === hoy() ? 'hoy' : ''}">${i + 1}<small>${na ? '📝' : ''}${ne ? '📌' : ''}</small></button>`;
  }).join('');
  const delDia = apuntes.filter(x => x.fecha === dia).sort((x, y) => x.creado - y.creado), evs = eventos.filter(x => x.fecha === dia);
  const clases = clasesDe(materias, diaSemana(dia));
  app.innerHTML = cabecera('Calendario', true) + menu('cal') + `<main>
    <div class="mes"><button data-mes="-1">◀</button><b>${new Date(dia + 'T12:00').toLocaleDateString('es-PA', { month: 'long', year: 'numeric' })}</b><button data-mes="1">▶</button></div>
    <div class="cal">${DIAS.map(d => `<i>${d.slice(0, 3)}</i>`).join('')}${celdas}</div>
    <h2>${fechaLarga(dia)}</h2>
    ${delDia.map(x => `<div class="fila"><button data-a="${x.id}">📝 ${esc(mapa[x.materiaId]?.nombre)}: ${esc(x.titulo || 'sin título')} (${x.paginas.length} pág.${x.grabaciones?.length ? ', 🎙 ' + x.grabaciones.length : ''})</button></div>`).join('') || '<p class="vacio">Sin apuntes este día.</p>'}
    <div class="rejilla">${evs.map(v => tarjetaEvento(v, mapa)).join('')}</div>
    ${clases.length ? '<p class="vacio">Clases según tu horario: ' + clases.map(x => esc(x.m.nombre) + ' ' + x.c.i).join(', ') + '</p>' : ''}
    <button id="nuevoEv">＋ Evento este día</button></main>`;
  ponerAtras(); ponerMenu(); tocarEventos(eventos);
  const ver = f => location.replace('#cal/' + f);
  app.querySelectorAll('[data-d]').forEach(b => b.onclick = () => ver(b.dataset.d));
  app.querySelectorAll('[data-mes]').forEach(b => b.onclick = () => ver(iso(new Date(Date.UTC(a, m - 1 + +b.dataset.mes, 1)))));
  app.querySelectorAll('[data-a]').forEach(b => b.onclick = () => ir('a/' + b.dataset.a));
  app.querySelector('#nuevoEv').onclick = () => editarEvento(null, { fecha: dia });
}

/* ---------- enviar a Drive ---------- */
const pendiente = a => (a.modificado || a.creado) > (a.enviado || 0);
const tieneAlgo = a => a.paginas.some(p => p.length) || a.grabaciones?.some(g => g.transcripcion) || a.titulo;
function cargarImagen(src) { return new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = src; }); }
async function dibujarPagina(objetos, estilo, encabezado) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  x.strokeStyle = '#cddcf2'; x.lineWidth = 1;
  const raya = (a, b, d, e) => { x.beginPath(); x.moveTo(a, b); x.lineTo(d, e); x.stroke(); };
  if (estilo !== 'blanco') for (let y = 40; y < H; y += 40) raya(0, y, W, y);
  if (estilo === 'cuadros') for (let i = 40; i < W; i += 40) raya(i, 0, i, H);
  for (const o of objetos) if (o.t === 'i') x.drawImage(await cargarImagen(o.src), o.x, o.y, o.w, o.h);
  x.lineCap = x.lineJoin = 'round';
  for (const o of objetos) if (o.t === 's') trazo(x, o);
  x.textBaseline = 'middle';
  for (const o of objetos) if (o.t === 't') {
    x.font = `${o.size}px system-ui, sans-serif`; x.fillStyle = o.color;
    let y = o.y + 5 + o.size * .675;
    const linea = l => { x.fillText(l, o.x + 5, y); y += o.size * 1.35; };
    for (const parrafo of o.text.split('\n')) {
      let l = '';
      for (let palabra of parrafo.split(/(?<= )/)) {
        if (l && x.measureText(l + palabra.trimEnd()).width > o.w - 10) { linea(l); l = ''; }
        while (palabra.length > 1 && x.measureText(palabra.trimEnd()).width > o.w - 10) {
          let n = palabra.length - 1;
          while (n > 1 && x.measureText(palabra.slice(0, n)).width > o.w - 10) n--;
          linea(palabra.slice(0, n)); palabra = palabra.slice(n);
        }
        l += palabra;
      }
      linea(l);
    }
  }
  x.font = '18px system-ui, sans-serif'; x.fillStyle = '#5b6478';
  x.fillText(encabezado, 12, H - 14);
  return new Uint8Array(await (await new Promise(ok => c.toBlob(ok, 'image/jpeg', .8))).arrayBuffer());
}
function crearPDF(imagenes, nombre) { // un PDF con una imagen por página
  const enc = new TextEncoder(), partes = [], pos = [];
  let largo = 0;
  const pon = d => { const b = typeof d === 'string' ? enc.encode(d) : d; partes.push(b); largo += b.length; };
  const obj = (n, cuerpo, datos) => {
    pos[n] = largo; pon(`${n} 0 obj\n${cuerpo}\n`);
    if (datos) { pon('stream\n'); pon(datos); pon('\nendstream\n'); }
    pon('endobj\n');
  };
  pon('%PDF-1.4\n');
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${imagenes.length}/Kids[${imagenes.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  imagenes.forEach((img, i) => {
    const n = 3 + i * 3, dibujo = 'q 595 0 0 842 0 0 cm /I Do Q';
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</I ${n + 2} 0 R>>>>/Contents ${n + 1} 0 R>>`);
    obj(n + 1, `<</Length ${dibujo.length}>>`, dibujo);
    obj(n + 2, `<</Type/XObject/Subtype/Image/Width ${W}/Height ${H}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${img.length}>>`, img);
  });
  const xref = largo, total = 3 + imagenes.length * 3;
  pon(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let n = 1; n < total; n++) pon(String(pos[n]).padStart(10, '0') + ' 00000 n \n');
  pon(`trailer\n<</Size ${total}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`);
  return new File(partes, nombre, { type: 'application/pdf' });
}
async function escribirApunte(a, mapa, txt, paginas) {
  const m = mapa[a.materiaId] || { nombre: 'Materia borrada' };
  txt.push('', '==========', `MATERIA: ${m.nombre}`, `FECHA DE LA CLASE: ${a.fecha} (${fechaLarga(a.fecha)})`);
  if (m.profe) txt.push(`PROFE: ${m.profe}`);
  if (m.codigo) txt.push(`CÓDIGO: ${m.codigo}`);
  if (a.titulo) txt.push(`TEMA: ${a.titulo}`);
  for (let i = 0; i < a.paginas.length; i++) {
    const p = a.paginas[i];
    if (!p.length) continue;
    paginas.push(await dibujarPagina(p, a.estilo, `${m.nombre} · ${a.fecha} · página ${i + 1}`));
    txt.push('', `-- Página ${i + 1} del apunte (página ${paginas.length} del PDF) --`);
    p.filter(o => o.t === 't' && o.text.trim()).sort((a, b) => a.y - b.y || a.x - b.x).forEach(o => txt.push(o.text));
  }
  for (const g of a.grabaciones || []) if (g.transcripcion.trim()) txt.push('', `-- TRANSCRIPCIÓN AUTOMÁTICA (puede tener errores): ${g.nombre} --`, g.transcripcion);
}
async function archivosDe(a, mapa) {
  const nombre = `${mapa[a.materiaId]?.nombre || 'Materia borrada'} ${a.fecha} ${a.id.slice(-5)}`.replace(/[^\p{L}\p{N} ._-]/gu, ' ');
  const txt = [`APUNTES U. Lo escrito a mano y los dibujos solo se ven en el PDF "${nombre}.pdf".`], paginas = [];
  await escribirApunte(a, mapa, txt, paginas);
  const archivos = [new File(['\ufeff' + txt.join('\n')], nombre + '.txt', { type: 'text/plain' })];
  if (paginas.length) archivos.push(crearPDF(paginas, nombre + '.pdf'));
  return archivos;
}
async function prepararEnvio(todo) {
  const cuando = Date.now();
  const mapa = Object.fromEntries([...await porNombre(), LIBRE].map(m => [m.id, m]));
  const lista = (await todos('apuntes')).filter(a => tieneAlgo(a) && (todo || pendiente(a))).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.creado - b.creado);
  const eventos = ordenar(await todos('eventos'));
  const d = new Date(), base = `Apuntes U ${hoy()} ${String(d.getHours()).padStart(2, '0')}h${String(d.getMinutes()).padStart(2, '0')}`;
  const txt = [`APUNTES U. Enviado el ${fechaLarga(hoy())}.`, `Lo escrito a mano y los dibujos solo se ven en el PDF "${base}.pdf".`], paginas = [];
  for (const a of lista) await escribirApunte(a, mapa, txt, paginas);
  if (eventos.length) {
    txt.push('', '==========', 'EVENTOS GUARDADOS EN LA APP (fecha | evento | materia | profe | día en que se dijo)');
    for (const v of eventos) txt.push([v.fecha, v.titulo, mapa[v.materiaId]?.nombre || '', v.profe, v.dicho].join(' | ') + (v.nota ? ` (${v.nota})` : ''));
  }
  const archivos = [new File(['\ufeff' + txt.join('\n')], base + '.txt', { type: 'text/plain' })];
  if (paginas.length) archivos.push(crearPDF(paginas, base + '.pdf'));
  return { archivos, lista, cuando, eventos: eventos.length };
}
async function verDrive() {
  const n = (await todos('apuntes')).filter(a => tieneAlgo(a) && pendiente(a)).length;
  app.innerHTML = cabecera('Sincronizar', true) + menu('drive') + `<main>
    <p>Apuntes nuevos o cambiados sin enviar: <b>${n}</b></p>
    <button class="pri grande" id="preparar">1. Preparar archivos</button>
    <p><button id="prepararTodo">Preparar todo otra vez</button></p>
    <div id="listo"></div>
    <p class="vacio">Necesitas internet para subirlos. En el menú de compartir elige Drive, la cuenta de la U y la carpeta Apuntes U / Por ordenar. Los audios no se envían.</p></main>`;
  app.querySelector('main').insertAdjacentHTML('afterbegin', `<h2>Automático</h2>
    <p class="vacio" id="estadoSync">${esc(estadoSync || (enlace() ? 'Puente conectado. Se sincroniza solo cuando hay internet.' : 'Sin conectar.'))}</p>
    <p>${enlace() ? '<button class="pri" id="syncYa">Sincronizar ahora</button> ' : ''}<button id="puente">${enlace() ? 'Cambiar puente' : 'Conectar puente'}</button></p><h2>A mano</h2>`);
  app.querySelector('#puente').onclick = conectarPuente;
  if (enlace()) app.querySelector('#syncYa').onclick = () => sincronizar(true);
  ponerAtras(); ponerMenu();
  const armar = async todo => {
    const caja = app.querySelector('#listo');
    caja.textContent = 'Preparando…';
    try {
      const p = await prepararEnvio(todo);
      if (!p.lista.length && !p.eventos) return caja.textContent = 'No hay nada para enviar.';
      const marcar = async () => {
        for (const x of p.lista) { const a = await leer('apuntes', x.id); if (a) { a.enviado = p.cuando; await guardar('apuntes', a); } }
        await verDrive(); aviso('Marcado como enviado');
      };
      caja.innerHTML = `<p>${p.archivos.map(f => `${esc(f.name)} (${(f.size / 1048576).toFixed(1)} MB)`).join('<br>')}</p>
        <button class="pri grande" id="compartir">2. Compartir a Drive</button>
        <button id="bajarlos">Descargar los archivos</button> <button id="yaSubi">Ya los subí a Drive</button>`;
      caja.querySelector('#compartir').onclick = async () => {
        if (!navigator.canShare?.({ files: p.archivos })) return aviso('No se puede compartir aquí. Usa Descargar.');
        try { await navigator.share({ files: p.archivos }); confirmar('¿Se subieron bien a Drive?', marcar); }
        catch (e) { if (e.name !== 'AbortError') aviso('No se pudo compartir. Usa Descargar.'); }
      };
      caja.querySelector('#bajarlos').onclick = () => { p.archivos.forEach(descargar); aviso('Guardados en Descargas'); };
      caja.querySelector('#yaSubi').onclick = marcar;
    } catch { caja.textContent = 'No se pudieron preparar los archivos.'; }
  };
  app.querySelector('#preparar').onclick = () => armar(false);
  app.querySelector('#prepararTodo').onclick = () => armar(true);
}

/* ---------- sincronización automática (puente en tu cuenta de Google) ---------- */
const enlace = () => { try { return JSON.parse(localStorage.getItem('enlace')) || null; } catch { return null; } };
let sincronizando = false, ultimaSync = 0, estadoSync = '';
const aBase64 = f => new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = mal; r.readAsDataURL(f); });
async function llamar(cfg, cuerpo) {
  const r = await fetch(cfg.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ clave: cfg.clave, ...cuerpo }), signal: AbortSignal.timeout(120000) });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'sin respuesta');
  return j;
}
function campoDe(texto, nombre) {
  const m = new RegExp('^\\s*' + nombre + '\\s*:\\s*(.+)$', 'im').exec(texto);
  return m ? m[1].trim() : '';
}
async function recibirEventos(lista) {
  const materias = await porNombre(), mios = await todos('eventos');
  const clave = v => v.fecha + simple(v.titulo);
  const locales = new Set(mios.filter(v => !v.id.startsWith('cal_')).map(clave));
  const nuevos = lista.filter(v => !locales.has(clave(v))).map(v => {
    const texto = v.detalle.replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '');
    const nombre = campoDe(texto, 'Materia'), m = materias.find(m => simple(m.nombre) === simple(nombre));
    const dicho = campoDe(texto, 'Dicho');
    return { id: 'cal_' + v.id, titulo: v.titulo, fecha: v.fecha, hora: v.hora, materiaId: m?.id || '', profe: campoDe(texto, 'Profe'), dicho: /^\d{4}-\d\d-\d\d$/.test(dicho) ? dicho : '', nota: m ? '' : texto.trim().slice(0, 300) };
  });
  const ids = new Set(nuevos.map(v => v.id));
  const desde = new Date(Date.now() - 55 * 86400000).toISOString().slice(0, 10);
  for (const v of mios) if (v.id.startsWith('cal_') && !ids.has(v.id) && v.fecha >= desde) await quitar('eventos', v.id);
  for (const v of nuevos) await guardar('eventos', v);
}
async function sincronizar(manual) {
  const cfg = enlace();
  if (!cfg) return manual && aviso('Primero conecta el puente');
  if (sincronizando || (!manual && (R || Date.now() - ultimaSync < 5 * 60000))) return;
  if (!navigator.onLine) return manual && aviso('No hay internet');
  sincronizando = true;
  const decir = t => { estadoSync = t; const e = document.getElementById('estadoSync'); if (e) e.textContent = t; };
  try {
    decir('Sincronizando…');
    const mapa = Object.fromEntries([...await porNombre(), LIBRE].map(m => [m.id, m]));
    const lista = (await todos('apuntes')).filter(a => tieneAlgo(a) && pendiente(a));
    let n = 0;
    for (const x of lista) {
      if (E?.apunte.id === x.id) continue; // el apunte abierto se envía al salir de él
      const cuando = Date.now();
      const archivos = [];
      for (const f of await archivosDe(x, mapa)) archivos.push({ nombre: f.name, tipo: f.type, datos: await aBase64(f) });
      await llamar(cfg, { archivos });
      const a = await leer('apuntes', x.id);
      if (a && E?.apunte.id !== a.id) { a.enviado = cuando; await guardar('apuntes', a); }
      n++;
    }
    const r = await llamar(cfg, { eventos: true });
    await recibirEventos(r.eventos);
    ultimaSync = Date.now();
    decir(`Sincronizado a las ${new Date().toTimeString().slice(0, 5)}: ${n} apunte(s) enviado(s), ${r.eventos.length} evento(s) del calendario.`);
    const vista = location.hash.slice(1).split('/')[0];
    if (!dlg.open && ['', 'eventos', 'cal', 'drive'].includes(vista)) await pintar();
    if (manual) aviso('Sincronizado');
  } catch (e) {
    ultimaSync = Date.now();
    decir(e.message === 'clave' ? 'La clave no coincide con la del puente.' : 'No se pudo sincronizar. Se intentará otra vez.');
    if (manual) aviso(estadoSync);
  } finally { sincronizando = false; }
}
addEventListener('online', () => { ultimaSync = 0; sincronizar(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });
addEventListener('hashchange', () => setTimeout(sincronizar, 1500));
function conectarPuente() {
  const c = enlace() || { url: '', clave: '' };
  modal(`<form><h2>Conectar el puente</h2><label>Dirección (termina en /exec)<input name="url" value="${esc(c.url)}" required></label><label>Clave<input name="clave" value="${esc(c.clave)}" required></label>
    <div class="botones">${enlace() ? '<button type="button" id="desconectar">Desconectar</button>' : ''}<button type="button" data-cerrar>Cancelar</button><button class="pri">Probar y guardar</button></div></form>`);
  if (enlace()) dlg.querySelector('#desconectar').onclick = () => { localStorage.removeItem('enlace'); dlg.close(); pintar(); };
  dlg.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const cfg = Object.fromEntries(new FormData(e.target));
    cfg.url = cfg.url.trim(); cfg.clave = cfg.clave.trim();
    if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(cfg.url)) return aviso('La dirección debe ser la de script.google.com y terminar en /exec');
    aviso('Probando…');
    try {
      await llamar(cfg, {});
      localStorage.setItem('enlace', JSON.stringify(cfg));
      dlg.close(); aviso('Puente conectado'); ultimaSync = 0; sincronizar(true);
    } catch (err) { aviso(err.message === 'clave' ? 'La clave no coincide' : 'No se pudo conectar. Revisa la dirección y el internet.'); }
  };
}

/* ---------- pegar avisos de Zapia ---------- */
const simple = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
function leerAvisos(texto) {
  const fecha = s => {
    let m = /^(\d{4})-(\d\d?)-(\d\d?)$/.exec(s), a, me, d;
    if (m) [, a, me, d] = m;
    else if ((m = /^(\d\d?)\/(\d\d?)\/(\d{4})$/.exec(s))) [, d, me, a] = m;
    else return '';
    const f = `${a}-${me.padStart(2, '0')}-${d.padStart(2, '0')}`, x = new Date(f + 'T12:00Z');
    return !isNaN(x) && x.toISOString().startsWith(f) ? f : '';
  };
  return texto.split('\n').map(l => {
    const c = l.replace(/^[\s*•>|-]+(?=\S)/, '').replace(/\|\s*$/, '').split(/\t|\|/).map(s => s.replace(/\*/g, '').trim());
    return { fecha: fecha(c[0] || ''), titulo: c[1], materia: c[2] || '', profe: c[3] || '', dicho: fecha(c[4] || ''), nota: c[5] || '' };
  }).filter(v => v.fecha && v.titulo);
}
function pegarAvisos() {
  modal(`<h2>Pegar avisos de Zapia</h2><p class="vacio">Una línea por evento:<br>2027-03-15 | Feria científica | Microbiología | Profe | 2027-03-01</p>
    <textarea id="pegado"></textarea><div class="botones"><button data-cerrar>Cancelar</button><button class="pri" id="agregarAvisos">Agregar</button></div>`);
  dlg.querySelector('#agregarAvisos').onclick = async () => {
    const nuevos = leerAvisos(dlg.querySelector('#pegado').value);
    if (!nuevos.length) return aviso('No encontré líneas con fecha y evento');
    const materias = await porNombre(), ya = new Set((await todos('eventos')).map(v => v.fecha + simple(v.titulo)));
    let n = 0;
    for (const v of nuevos) {
      if (ya.has(v.fecha + simple(v.titulo))) continue;
      ya.add(v.fecha + simple(v.titulo));
      const m = materias.find(m => simple(m.nombre) === simple(v.materia));
      await guardar('eventos', { id: uid(), titulo: v.titulo, fecha: v.fecha, hora: '', materiaId: m?.id || '', profe: v.profe, dicho: v.dicho, nota: [m ? '' : v.materia, v.nota].filter(Boolean).join(' · ') });
      n++;
    }
    dlg.close(); await pintar(); aviso(`${n} evento(s) agregado(s), ${nuevos.length - n} repetido(s)`);
  };
}

/* ---------- respaldo ---------- */
async function exportar() {
  const datos = { app: 'apuntesU', materias: await todos('materias'), apuntes: await todos('apuntes'), eventos: await todos('eventos') };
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
      for (const v of d.eventos || []) await guardar('eventos', v);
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
  a.modificado = Date.now();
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
const pref = { herr: 'lapiz', color: COLORES[0], grosor: 3, dedo: false, letra: 28 };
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
  E.apunte.modificado = Date.now();
  try { await guardar('apuntes', E.apunte); }
  catch { E.sucio = true; aviso('No se pudo guardar. Revisa el espacio de la tablet.'); }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) salvarYa(); });
addEventListener('pagehide', salvarYa);

async function editor(id) {
  const apunte = await leer('apuntes', id);
  if (!apunte) return ir('');
  const m = await materia(apunte.materiaId);
  E = { apunte, pag: 0, hist: [], zoom: 1, sel: null, grupo: [], imgs: new Map(), sucio: false };
  const bh = (h, t) => `<button data-h="${h}">${t}</button>`;
  app.innerHTML = cabecera(m.nombre, true, '<button id="evento">📌 Evento</button><button id="grabar">🎙 Grabar</button><button id="verGrab"></button><button id="cambiar">Guardar y cambiar materia</button>') + `
    <div id="barra">
      ${bh('lapiz', '✏️ Lápiz')}${bh('resaltar', '🖍 Resaltar')}${bh('borrar', '🧽 Borrar')}${bh('texto', '⌨️ Texto')}${bh('mover', '✋ Mover')}${bh('varios', '⬚ Seleccionar')}
      <button id="imagen">🖼 Imagen</button><span class="sep"></span>
      <button id="deshacer" title="Deshacer">↶</button><button id="rehacer" title="Rehacer">↷</button><button id="quitarSel">🗑 Quitar</button><span class="sep"></span>
      ${COLORES.map(c => `<button class="color" data-c="${c}" style="background:${c}" aria-label="color"></button>`).join('')}
      <button id="letraMenos">A−</button><span id="letra"></span><button id="letraMas">A＋</button>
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
  $('#evento').onclick = () => editarEvento(null, apunte.materiaId === 'libre' ? {} : { materiaId: apunte.materiaId, profe: m.profe || '', dicho: apunte.fecha });
  $('#verGrab').onclick = verGrabaciones;
  marcarGrabar();
  $('#cambiar').onclick = async () => { detener(); await salvarYa(); aviso('Guardado'); elegirMateria(); };
  app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => { document.activeElement?.blur(); pref.herr = b.dataset.h; E.sel = null; E.grupo = []; dibujarTodo(); });
  for (const [id, paso] of [['#letraMenos', -4], ['#letraMas', 4]]) {
    $(id).onpointerdown = e => e.preventDefault(); // no cerrar el cuadro que se está escribiendo
    $(id).onclick = () => cambiarLetra(paso);
  }
  app.querySelectorAll('[data-c]').forEach(b => b.onclick = () => {
    pref.color = b.dataset.c;
    cambiarTextos(o => ({ ...o, color: pref.color }));
  });
  $('#grosor').value = pref.grosor; $('#grosor').onchange = e => pref.grosor = +e.target.value;
  $('#estilo').value = apunte.estilo; $('#estilo').onchange = e => { apunte.estilo = e.target.value; cambiado(); medir(); };
  $('#dedo').onclick = () => { pref.dedo = !pref.dedo; botones(); };
  $('#mas').onclick = () => { E.zoom = Math.min(3, E.zoom * 1.25); medir(); };
  $('#menos').onclick = () => { E.zoom = Math.max(.5, E.zoom / 1.25); medir(); };
  $('#imagen').onclick = () => document.getElementById('fImg').click();
  $('#deshacer').onclick = () => saltar('atras', 'adelante');
  $('#rehacer').onclick = () => saltar('adelante', 'atras');
  $('#quitarSel').onclick = () => {
    const fuera = elegidos();
    if (!fuera.length) return;
    recordar(); ponerObjs(objs().filter(o => !fuera.includes(o))); E.sel = null; E.grupo = []; cambiado(); dibujarTodo();
  };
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
  E.pag = n; E.sel = null; E.grupo = [];
  document.getElementById('vista').scrollTop = 0;
  dibujarTodo();
}
function saltar(de, a) {
  const h = historia();
  if (!h[de].length) return;
  h[a].push(objs().slice()); ponerObjs(h[de].pop());
  E.sel = null; E.grupo = []; cambiado(); dibujarTodo();
}
const elegidos = () => (E.grupo.length ? E.grupo : E.sel ? [E.sel] : []).filter(o => objs().includes(o));
function cambiarTextos(fn) {
  const textos = elegidos().filter(o => o.t === 't');
  if (!textos.length) return botones();
  recordar();
  for (const o of textos) { const n = fn(o); reemplazar(o, n); recolocar(n); }
  cambiado(); marco();
}
function cambiarLetra(paso) {
  const texto = elegidos().find(o => o.t === 't');
  pref.letra = Math.max(16, Math.min(96, (texto ? texto.size : pref.letra) + paso));
  cambiarTextos(o => ({ ...o, size: pref.letra }));
}
function reemplazar(viejo, nuevo) {
  ponerObjs(objs().map(o => o === viejo ? nuevo : o));
  if (E.sel === viejo) E.sel = nuevo;
  E.grupo = E.grupo.map(o => o === viejo ? nuevo : o);
  document.querySelectorAll('.caja').forEach(d => { if (d.obj === viejo) d.obj = nuevo; });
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
function colocar(d) {
  const v = d.obj, t = d.firstChild;
  Object.assign(d.style, { left: v.x * E.k + 'px', top: v.y * E.k + 'px', width: v.w + 'px', transform: `scale(${E.k})`, color: v.color, fontSize: v.size + 'px' });
  t.style.height = 'auto';
  t.style.height = Math.max(t.scrollHeight, v.h || 0) + 'px';
}
function recolocar(o) { document.querySelectorAll('.caja').forEach(d => { if (d.obj === o) colocar(d); }); }
function crearCaja(h, o) {
  const d = document.createElement('div'), t = document.createElement('textarea');
  d.className = 'caja'; d.obj = o;
  t.value = o.text; t.rows = 1; t.readOnly = pref.herr !== 'texto';
  d.append(t); h.append(d);
  colocar(d);
  t.onfocus = () => { d.antes = objs().slice(); E.sel = d.obj; marco(); botones(); };
  t.oninput = () => {
    if (d.antes) { recordar(d.antes); d.antes = null; }
    reemplazar(d.obj, { ...d.obj, text: t.value });
    colocar(d); marco(); cambiado();
  };
  t.onblur = () => {
    if (!t.value.trim() && objs().includes(d.obj)) {
      ponerObjs(objs().filter(x => x !== d.obj)); if (E.sel === d.obj) E.sel = null;
      d.remove(); marco(); cambiado();
    }
  };
  return t;
}
function limites(o) {
  if (o.t === 'i') return o;
  if (o.t === 't') {
    const d = [...document.querySelectorAll('.caja')].find(d => d.obj === o);
    return { x: o.x, y: o.y, w: o.w, h: d ? d.offsetHeight : Math.max(o.h || 0, o.size * 2) };
  }
}
function contorno(o) { // rectángulo que encierra cualquier objeto, también un trazo
  if (o.t !== 's') return limites(o);
  const xs = o.p.filter((_, i) => i % 3 === 0), ys = o.p.filter((_, i) => i % 3 === 1);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
function unir(lista) {
  const c = lista.map(contorno);
  const x = Math.min(...c.map(b => b.x)), y = Math.min(...c.map(b => b.y));
  return { x, y, w: Math.max(...c.map(b => b.x + b.w)) - x, h: Math.max(...c.map(b => b.y + b.h)) - y };
}
function rectangulo(clase, b) {
  const m = document.createElement('div');
  m.className = clase;
  Object.assign(m.style, { left: b.x * E.k + 'px', top: b.y * E.k + 'px', width: b.w * E.k + 'px', height: b.h * E.k + 'px' });
  document.getElementById('hoja').append(m);
  return m;
}
function marco() {
  document.querySelectorAll('.marco').forEach(m => m.remove());
  if (E.grupo.length) return void rectangulo('marco grupo', unir(E.grupo));
  const o = E.sel;
  if (!o || !objs().includes(o) || !['mover', 'texto'].includes(pref.herr)) return;
  if (o.t === 's') { if (pref.herr === 'mover') rectangulo('marco', contorno(o)); return; }
  rectangulo('marco', limites(o)).innerHTML = ['no', 'ne', 'so', 'se'].map(e => `<i data-e="${e}" class="${e}"></i>`).join('');
}
function botones() {
  if (!E || !document.getElementById('barra')) return;
  app.querySelectorAll('[data-h]').forEach(b => b.classList.toggle('on', b.dataset.h === pref.herr));
  app.querySelectorAll('[data-c]').forEach(b => b.classList.toggle('on', b.dataset.c === pref.color));
  document.getElementById('dedo').classList.toggle('on', pref.dedo);
  document.getElementById('deshacer').disabled = !historia().atras.length;
  document.getElementById('rehacer').disabled = !historia().adelante.length;
  document.getElementById('quitarSel').disabled = !elegidos().length;
  document.getElementById('letra').textContent = elegidos().find(o => o.t === 't')?.size || pref.letra;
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
    const esquina = e.target.dataset?.e;
    if (esquina && E.sel && !act) { // agarrar una de las 4 esquinas
      e.preventDefault(); e.stopPropagation(); dedos.clear();
      vista.setPointerCapture(e.pointerId);
      const [x, y] = punto(e);
      act = { id: e.pointerId, tipo: 'tam', esquina, o: E.sel, b: { ...limites(E.sel) }, x, y, antes: objs().slice(), pen: e.pointerType === 'pen', touch: e.pointerType === 'touch' };
      return;
    }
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
    if (!hoja.contains(e.target) && !['mover', 'varios'].includes(pref.herr)) return;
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
    } else if (herr === 'varios') varios(e, x, y);
    else mover(e, x, y);
    if (act) { act.pen = e.pointerType === 'pen'; act.touch = e.pointerType === 'touch'; }
  });

  function cancelar() {
    if (!act) return;
    if (act.antes) ponerObjs(act.antes);
    act = null; E.sel = null; E.grupo = []; dibujarTodo();
  }
  function varios(e, x, y) {
    const b = E.grupo.length && unir(E.grupo);
    if (b && x >= b.x - 15 && x <= b.x + b.w + 15 && y >= b.y - 15 && y <= b.y + b.h + 15)
      act = { id: e.pointerId, tipo: 'grupo', lista: E.grupo.slice(), b, x, y, antes: objs().slice() };
    else {
      E.grupo = []; E.sel = null; marco(); botones();
      act = { id: e.pointerId, tipo: 'rect', x, y, x2: x, y2: y };
    }
  }

  function borrarEn(x, y) {
    const sobre = o => { const l = limites(o); return x >= l.x - 8 && x <= l.x + l.w + 8 && y >= l.y - 8 && y <= l.y + l.h + 8; };
    const fuera = objs().filter(o => (o.t === 's' && toca(o, x, y, 12)) || (o.t === 't' && sobre(o)));
    if (!fuera.length) return;
    ponerObjs(objs().filter(o => !fuera.includes(o))); act.hubo = true;
    if (fuera.some(o => o.t === 't')) dibujarTodo(); else pintarLienzo();
  }
  function mover(e, x, y) {
    const dentro = o => { const l = limites(o); return l ? x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h : toca(o, x, y, 14); };
    const orden = [...objs().filter(o => o.t === 'i'), ...objs().filter(o => o.t === 's'), ...objs().filter(o => o.t === 't')];
    E.sel = orden.reverse().find(dentro) || null;
    dibujarTodo();
    if (E.sel) act = { id: e.pointerId, tipo: 'mover', lista: [E.sel], b: { ...contorno(E.sel) }, x, y, antes: objs().slice() };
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
    const [x, y] = punto(e);
    if (act.tipo === 'rect' || act.tipo === 'texto') {
      act.x2 = x; act.y2 = y;
      document.querySelector('.guia')?.remove();
      rectangulo('guia', { x: Math.min(act.x, x), y: Math.min(act.y, y), w: Math.abs(x - act.x), h: Math.abs(y - act.y) });
    } else if (act.tipo === 'mover' || act.tipo === 'grupo') {
      const c = act.b;
      const dx = Math.max(-c.x, Math.min(W - c.x - c.w, x - act.x)), dy = Math.max(-c.y, Math.min(H - c.y - c.h, y - act.y));
      const base = act.lista, ahora = act.actual || base;
      act.actual = base.map((o, i) => {
        const n = o.t === 's' ? { ...o, p: o.p.map((v, j) => j % 3 === 0 ? v + dx : j % 3 === 1 ? v + dy : v) } : { ...o, x: o.x + dx, y: o.y + dy };
        reemplazar(ahora[i], n); recolocar(n);
        return n;
      });
      pintarLienzo(); marco();
    } else if (act.tipo === 'tam') {
      const { o, b: c, esquina } = act;
      const izq = esquina[1] === 'o', arriba = esquina[0] === 'n';
      const dx = x - act.x, dy = y - act.y;
      const anchoMax = izq ? c.x + c.w : W - c.x, altoMax = arriba ? c.y + c.h : H - c.y;
      let w = Math.max(o.t === 'i' ? 60 : 100, Math.min(anchoMax, c.w + (izq ? -dx : dx)));
      let h;
      if (o.t === 'i') { w = Math.min(w, altoMax * c.w / c.h); h = c.h * w / c.w; }
      else h = Math.max(45, Math.min(altoMax, c.h + (arriba ? -dy : dy)));
      const n = { ...o, w, h, x: izq ? c.x + c.w - w : c.x, y: arriba ? c.y + c.h - h : c.y };
      reemplazar(act.actual || o, n); act.actual = n;
      recolocar(n); pintarLienzo(); marco();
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
        else if (pref.herr === 'varios') { E.grupo = []; marco(); botones(); }
      }
      return;
    }
    if (!act || e.pointerId !== act.id) return;
    const a = act; act = null;
    if (a.tipo === 'trazo') { recordar(); ponerObjs([...objs(), a.s]); pintarLienzo(); cambiado(); }
    else if (a.tipo === 'borrar' && a.hubo) { recordar(a.antes); E.sel = null; cambiado(); }
    else if (['mover', 'grupo', 'tam'].includes(a.tipo) && a.actual) {
      recordar(a.antes); cambiado();
      document.querySelectorAll('.caja').forEach(d => d.antes = null);
    }
    else if (a.tipo === 'rect') {
      document.querySelector('.guia')?.remove();
      const x1 = Math.min(a.x, a.x2), x2 = Math.max(a.x, a.x2), y1 = Math.min(a.y, a.y2), y2 = Math.max(a.y, a.y2);
      const toma = o => {
        if (o.t === 's') { for (let i = 0; i < o.p.length; i += 3) if (o.p[i] >= x1 && o.p[i] <= x2 && o.p[i + 1] >= y1 && o.p[i + 1] <= y2) return true; return false; }
        const l = limites(o);
        if (o.t === 't') return l.x < x2 && l.x + l.w > x1 && l.y < y2 && l.y + l.h > y1;
        const cx = l.x + l.w / 2, cy = l.y + l.h / 2;
        return cx >= x1 && cx <= x2 && cy >= y1 && cy <= y2;
      };
      E.grupo = objs().filter(toma); marco(); botones();
    }
    else if (a.tipo === 'texto') {
      document.querySelector('.guia')?.remove();
      if (e.type !== 'pointerup') return;
      const w = Math.abs((a.x2 ?? a.x) - a.x), h = Math.abs((a.y2 ?? a.y) - a.y);
      if (w > 60 && h > 30) nuevaCaja(Math.min(a.x, a.x2), Math.min(a.y, a.y2), w, h);
      else nuevaCaja(a.x, a.y);
    }
  };
  // evita que el "clic fantasma" del dedo cierre el cuadro de texto recién creado
  vista.addEventListener('touchend', e => { if (e.target.tagName !== 'TEXTAREA' && e.cancelable) e.preventDefault(); }, { passive: false });
  vista.addEventListener('pointerup', fin);
  vista.addEventListener('pointercancel', fin);

  function nuevaCaja(x, y, ancho, alto) {
    const w = ancho ? Math.max(100, Math.min(ancho, W - x)) : Math.max(190, Math.min(500, W - x - 10));
    const o = { t: 't', x: ancho ? x : Math.min(x, W - 200), y: Math.max(0, ancho ? y : y - 20), w, h: alto || 0, size: pref.letra, color: pref.color, text: '' };
    E.grupo = [];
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
  else if (vista === 'cal') await verCalendario(id);
  else if (vista === 'horario') await verHorario();
  else if (vista === 'eventos') await verEventos();
  else if (vista === 'drive') await verDrive();
  else await inicio();
}
addEventListener('hashchange', () => { if (dlg.open) dlg.close(); pintar(); });

(async () => {
  db = await abrirDB();
  navigator.storage?.persist?.();
  await pintar();
  sincronizar();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})().catch(e => { app.textContent = 'No se pudo abrir la app: ' + e; });
